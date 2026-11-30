// Detector: Read-only dependency scanner
// Runs on schedule, outputs structured JSON report

import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import { discoverDependencies } from "@qodex/registry";
import {
  defaultStrategyConfig,
  filterCandidates,
  resolveTargetVersion,
  type UpdateStrategy,
} from "@qodex/updates";
import { defaultRiskConfig, RiskEngine } from "@qodex/risk";
import type { PackageIdentity, ReleaseChannel, ReleaseMetadata, UpdateType } from "@qodex/domain";
import type { BotConfig, DetectorResult, DetectorUpdate, CooldownEntry } from "./shared/types";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";

export interface DetectorOptions {
  config: BotConfig;
  workingDirectory: string;
  githubToken: string;
  diagnostics?: Diagnostics;
}

export class Detector {
  private config: BotConfig;
  private workingDirectory: string;
  private githubToken: string;
  private diagnostics: Diagnostics;
  private cooldownStore: Map<string, CooldownEntry> = new Map();
  private cooldownFile: string;

  constructor(options: DetectorOptions) {
    this.config = options.config;
    this.workingDirectory = options.workingDirectory;
    this.githubToken = options.githubToken;
    this.diagnostics = options.diagnostics ?? createDiagnostics("bot:detector", { minLevel: "info" });
    this.cooldownFile = join(tmpdir(), "qodex-bot-cooldown.json");
    this.loadCooldownStore();
  }

  private async loadCooldownStore(): Promise<void> {
    try {
      const data = await readFile(this.cooldownFile, "utf-8");
      const entries: CooldownEntry[] = JSON.parse(data);
      for (const entry of entries) {
        const key = `${entry.repository}:${entry.packageName}`;
        this.cooldownStore.set(key, entry);
      }
      this.diagnostics.info("Loaded cooldown store", { count: entries.length });
    } catch {
      this.diagnostics.info("No existing cooldown store, starting fresh");
    }
  }

  private async saveCooldownStore(): Promise<void> {
    const entries = Array.from(this.cooldownStore.values());
    await writeFile(this.cooldownFile, JSON.stringify(entries, null, 2), "utf-8");
  }

  private isInCooldown(packageName: string, repository: string): boolean {
    const key = `${repository}:${packageName}`;
    const entry = this.cooldownStore.get(key);
    if (!entry) return false;
    return new Date(entry.nextEligibleDate) > new Date();
  }

  private updateCooldown(packageName: string, repository: string, version: string): void {
    const key = `${repository}:${packageName}`;
    const now = new Date();
    const nextEligible = new Date(now);
    nextEligible.setDate(now.getDate() + this.config.cooldownDays);

    this.cooldownStore.set(key, {
      packageName,
      repository,
      lastUpdate: now.toISOString(),
      version,
      nextEligibleDate: nextEligible.toISOString(),
    });
  }

  async run(): Promise<DetectorResult> {
    const timestamp = new Date().toISOString();
    const results: DetectorUpdate[] = [];
    const errors: string[] = [];

    this.diagnostics.info("Starting detector scan", { repository: this.workingDirectory });

    for (const repo of this.config.repositories) {
      try {
        const repoPath = repo === "." ? this.workingDirectory : join(this.workingDirectory, repo);
        const repoUpdates = await this.scanRepository(repo, repoPath);
        results.push(...repoUpdates);
      } catch (error) {
        const msg = `Failed to scan ${repo}: ${error instanceof Error ? error.message : String(error)}`;
        this.diagnostics.error(msg);
        errors.push(msg);
      }
    }

    // Filter out packages in cooldown
    const filteredResults = results.filter((update) => {
      if (this.isInCooldown(update.packageIdentity.name, update.packageIdentity.name)) {
        this.diagnostics.info("Package in cooldown, skipping", {
          package: update.packageIdentity.name,
        });
        return false;
      }
      return true;
    });

    const result: DetectorResult = {
      timestamp,
      repository: this.workingDirectory,
      updates: filteredResults,
      errors,
    };

    // Save results to file for executor to pick up
    const outputFile = join(tmpdir(), `qodex-detector-${Date.now()}.json`);
    await writeFile(outputFile, JSON.stringify(result, null, 2), "utf-8");
    this.diagnostics.info("Detector results saved", { file: outputFile, updates: filteredResults.length });

    return result;
  }

  private async scanRepository(repoName: string, repoPath: string): Promise<DetectorUpdate[]> {
    // Discover dependencies
    const discoveryResult = discoverDependencies({ startPath: repoPath });

    if (discoveryResult.errors.length > 0) {
      for (const error of discoveryResult.errors) {
        this.diagnostics.warn(`Discovery error in ${repoName}: ${error}`);
      }
    }

    // Detect execution backend
    const backend = await this.detectBackend(repoPath);

    const updates: DetectorUpdate[] = [];

    for (const record of discoveryResult.records) {
      if (!record.resolvedVersion) continue;

      try {
        // Get available versions from registry
        // This is a simplified version - in production, use registry client
        const availableVersions = await this.getAvailableVersions(record.identity.name, backend);

        if (availableVersions.length === 0) continue;

        // Determine update strategy (default to compatible)
        const strategy = "compatible" as UpdateStrategy;
        const strategyConfig = defaultStrategyConfig();
        strategyConfig.strategy = strategy;
        strategyConfig.includePrereleases = false;
        strategyConfig.excludeDeprecated = true;

        const targetVersion = resolveTargetVersion(record.resolvedVersion, availableVersions, strategy);

        if (!targetVersion || targetVersion === record.resolvedVersion) continue;

        // Determine update type
        const updateType = this.determineUpdateType(record.resolvedVersion, targetVersion);

        // Check for security advisories (simplified)
        const severity = await this.checkSecuritySeverity(record.identity.name, record.resolvedVersion, targetVersion);

        // Check cooldown
        if (this.isInCooldown(record.identity.name, repoName)) {
          continue;
        }

        updates.push({
          packageIdentity: {
            name: record.identity.name,
            version: targetVersion,
            ecosystem: backend,
          },
          currentVersion: record.resolvedVersion,
          latestVersion: targetVersion,
          updateType,
          severity,
          advisoryIds: severity ? [`GHSA-${record.identity.name}-${targetVersion}`] : undefined,
          registrySource: "npm",
        });
      } catch (error) {
        this.diagnostics.warn(`Failed to process ${record.identity.name}: ${error}`);
      }
    }

    return updates;
  }

  private async detectBackend(workingDirectory: string): Promise<string> {
    const { detectExecutionBackend } = await import("@qodex/updates/backends");
    return detectExecutionBackend(workingDirectory);
  }

  private async getAvailableVersions(packageName: string, backend: string): Promise<string[]> {
    // Simplified - in production, use registry client
    // This would query npm registry, GitHub Packages, etc.
    return [];
  }

  private determineUpdateType(current: string, target: string): "patch" | "minor" | "major" | "security" {
    const currentParts = current.split(".").map(Number);
    const targetParts = target.split(".").map(Number);

    if (targetParts[0] > currentParts[0]) return "major";
    if (targetParts[1] > currentParts[1]) return "minor";
    return "patch";
  }

  private async checkSecuritySeverity(
    packageName: string,
    currentVersion: string,
    targetVersion: string
  ): Promise<"critical" | "high" | "moderate" | "low" | undefined> {
    // Simplified - in production, query OSV.dev or GitHub Advisory Database
    return undefined;
  }

  async updateCooldowns(appliedUpdates: DetectorUpdate[]): Promise<void> {
    for (const update of appliedUpdates) {
      this.updateCooldown(update.packageIdentity.name, update.packageIdentity.name, update.latestVersion);
    }
    await this.saveCooldownStore();
  }
}

export async function runDetector(options: DetectorOptions): Promise<DetectorResult> {
  const detector = new Detector(options);
  return detector.run();
}