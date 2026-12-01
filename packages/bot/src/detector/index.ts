// Detector: Read-only dependency scanner
// Runs on schedule, outputs structured JSON report

import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import {
  discoverDependencies,
  go,
  java,
  NpmRegistryClient,
  pnpm,
  python,
  type RegistryClient,
  rust,
  yarn,
} from "@qodex/registry";
import { resolveTargetVersion, type UpdateStrategy } from "@qodex/updates";
import type {
  BotConfig,
  CooldownEntry,
  DetectorOptions,
  DetectorResult,
  DetectorUpdate,
} from "../shared/types";

export type { DetectorOptions, DetectorResult, DetectorUpdate } from "../shared/types";

export class Detector {
  private config: BotConfig;
  private workingDirectory: string;
  private githubToken: string;
  private diagnostics: Diagnostics;
  private cooldownStore: Map<string, CooldownEntry> = new Map();
  private cooldownFile: string;
  private cooldownStoreLoad: Promise<void>;
  private registryClients = new Map<string, RegistryClient>();

  constructor(options: DetectorOptions) {
    this.config = options.config;
    this.workingDirectory = options.workingDirectory;
    this.githubToken = options.githubToken;
    this.diagnostics =
      options.diagnostics ?? createDiagnostics("bot:detector", { minLevel: "info" });
    this.cooldownFile = options.cooldownStorePath ?? join(tmpdir(), "qodex-bot-cooldown.json");
    this.cooldownStoreLoad = this.loadCooldownStore();
  }

  private async loadCooldownStore(): Promise<void> {
    try {
      const data = await readFile(this.cooldownFile, "utf-8");
      const entries: CooldownEntry[] = JSON.parse(data);
      for (const entry of entries) {
        const key = `${entry.repository}:${entry.packageName}`;
        this.cooldownStore.set(key, entry);
      }
      this.diagnostics.info("Loaded cooldown store", { metadata: { count: entries.length } });
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "ENOENT") {
        this.diagnostics.info("No existing cooldown store, starting fresh");
        return;
      }
      throw error;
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
    await this.cooldownStoreLoad;
    const timestamp = new Date().toISOString();
    const results: DetectorUpdate[] = [];
    const errors: string[] = [];

    this.diagnostics.info("Starting detector scan", {
      metadata: { repository: this.workingDirectory },
    });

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

    const result: DetectorResult = {
      timestamp,
      repository: this.workingDirectory,
      updates: results,
      errors,
    };

    // Save results to file for executor to pick up
    const outputFile = join(tmpdir(), `qodex-detector-${Date.now()}.json`);
    await writeFile(outputFile, JSON.stringify(result, null, 2), "utf-8");
    this.diagnostics.info("Detector results saved", {
      metadata: {
        file: outputFile,
        updates: results.length,
      },
    });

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
    const updates: DetectorUpdate[] = [];

    for (const record of discoveryResult.records) {
      if (!record.resolvedVersion) continue;

      try {
        if (!this.isEcosystemAllowed(record.identity.ecosystem)) continue;
        const registryClient = this.getRegistryClient(record.identity.ecosystem);
        const availableVersions = await this.getAvailableVersions(
          record.identity.name,
          record.identity.ecosystem,
        );

        if (availableVersions.length === 0) continue;

        const strategy: UpdateStrategy = "patch";
        const targetVersion = resolveTargetVersion(
          record.resolvedVersion,
          availableVersions,
          strategy,
        );

        if (!targetVersion || targetVersion === record.resolvedVersion) continue;

        // Determine update type
        const updateType = this.determineUpdateType(record.resolvedVersion, targetVersion);

        // Check for security advisories (simplified)
        const severity = await this.checkSecuritySeverity(
          record.identity.name,
          record.resolvedVersion,
          targetVersion,
        );

        // Check cooldown
        if (this.isInCooldown(record.identity.name, repoName)) {
          continue;
        }

        const updateEntry: DetectorUpdate = {
          packageIdentity: {
            name: record.identity.name,
            version: targetVersion,
            ecosystem: record.identity.ecosystem,
          },
          repository: repoName,
          currentVersion: record.resolvedVersion,
          latestVersion: targetVersion,
          updateType,
          registrySource: registryClient.registryId,
        };

        if (severity) {
          updateEntry.severity = severity;
          updateEntry.advisoryIds = [`GHSA-${record.identity.name}-${targetVersion}`];
        }

        updates.push(updateEntry);
      } catch (error) {
        this.diagnostics.warn(`Failed to process ${record.identity.name}: ${error}`);
      }
    }

    return updates;
  }

  private getRegistryClient(ecosystem: string): RegistryClient {
    const existing = this.registryClients.get(ecosystem);
    if (existing) return existing;

    let client: RegistryClient;
    switch (ecosystem) {
      case "npm":
        client = new NpmRegistryClient();
        break;
      case "pnpm":
        client = new pnpm.PnpmRegistryClient();
        break;
      case "yarn":
        client = new yarn.YarnRegistryClient();
        break;
      case "pypi":
      case "python":
        client = new python.PyPiRegistryClient();
        break;
      case "cargo":
      case "rust":
        client = new rust.CargoRegistryClient();
        break;
      case "go":
        client = new go.GoRegistryClient();
        break;
      case "maven":
      case "java":
        client = new java.MavenRegistryClient();
        break;
      default:
        throw new Error(`Unsupported package ecosystem: ${ecosystem}`);
    }

    this.registryClients.set(ecosystem, client);
    return client;
  }

  private async getAvailableVersions(packageName: string, ecosystem: string): Promise<string[]> {
    const metadata = await this.getRegistryClient(ecosystem).getPackageMetadata(packageName);
    return metadata ? Object.keys(metadata.versions) : [];
  }

  private determineUpdateType(
    current: string,
    target: string,
  ): "patch" | "minor" | "major" | "security" {
    const currentParts = current.split(".").map(Number);
    const targetParts = target.split(".").map(Number);

    const currentMajor = currentParts[0] ?? 0;
    const currentMinor = currentParts[1] ?? 0;
    const targetMajor = targetParts[0] ?? 0;
    const targetMinor = targetParts[1] ?? 0;

    if (targetMajor > currentMajor) return "major";
    if (targetMinor > currentMinor) return "minor";
    return "patch";
  }

  private async checkSecuritySeverity(
    _packageName: string,
    _currentVersion: string,
    _targetVersion: string,
  ): Promise<"critical" | "high" | "moderate" | "low" | undefined> {
    // Simplified - in production, query OSV.dev or GitHub Advisory Database
    return undefined;
  }

  async updateCooldowns(appliedUpdates: DetectorUpdate[]): Promise<void> {
    await this.cooldownStoreLoad;
    for (const update of appliedUpdates) {
      this.updateCooldown(
        update.packageIdentity.name,
        update.repository ?? ".",
        update.latestVersion,
      );
    }
    await this.saveCooldownStore();
  }

  private isEcosystemAllowed(ecosystem: string): boolean {
    const configEcosystem =
      ecosystem === "pypi"
        ? "python"
        : ecosystem === "cargo"
          ? "rust"
          : ecosystem === "maven"
            ? "java"
            : ecosystem;
    return (
      this.config.allowedEcosystems.includes(ecosystem) ||
      this.config.allowedEcosystems.includes(configEcosystem)
    );
  }
}

export async function runDetector(options: DetectorOptions): Promise<DetectorResult> {
  const detector = new Detector(options);
  return detector.run();
}
