// Executor: Applies updates in isolated sandbox
// Creates PRs with changes, default dry-run

import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import { executeUpdatePlan, type ExecutorOptions, type UpdatePlan, type UpdateEntry } from "@qodex/updates";
import { discoverDependencies } from "@qodex/registry";
import {
  defaultStrategyConfig,
  filterCandidates,
  resolveTargetVersion,
  type UpdateStrategy,
} from "@qodex/updates";
import type { PackageIdentity, ReleaseChannel, ReleaseMetadata, UpdateType } from "@qodex/domain";
import type { BotConfig, ExecutorInput, ExecutorResult, DetectorUpdate } from "./shared/types";
import { Octokit } from "@octokit/rest";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFile, writeFile, mkdir, rm } from "node:fs/promises";

export interface ExecutorOptionsExtended extends ExecutorOptions {
  githubToken: string;
  repository: string;
  owner: string;
  repo: string;
  baseBranch: string;
}

export class Executor {
  private config: BotConfig;
  private githubToken: string;
  private repository: string;
  private owner: string;
  private repo: string;
  private baseBranch: string;
  private diagnostics: Diagnostics;
  private octokit: Octokit;

  constructor(options: ExecutorOptionsExtended & { config: BotConfig; diagnostics?: Diagnostics }) {
    this.config = options.config;
    this.githubToken = options.githubToken;
    this.repository = options.repository;
    this.owner = options.owner;
    this.repo = options.repo;
    this.baseBranch = options.baseBranch;
    this.diagnostics = options.diagnostics ?? createDiagnostics("bot:executor", { minLevel: "info" });
    this.octokit = new Octokit({ auth: this.githubToken });
  }

  async run(input: ExecutorInput): Promise<ExecutorResult> {
    const dryRun = input.dryRun ?? this.config.dryRunDefault;

    this.diagnostics.info("Starting executor", {
      repository: this.repository,
      updates: input.updates.length,
      dryRun,
    });

    if (input.updates.length === 0) {
      return {
        success: true,
        branchName: "",
        appliedUpdates: [],
        failedUpdates: [],
        message: "No updates to apply",
      };
    }

    // Create isolated workspace
    const workspaceDir = join(tmpdir(), `qodex-executor-${Date.now()}`);
    await mkdir(workspaceDir, { recursive: true });

    try {
      // Clone repository
      await this.cloneRepository(workspaceDir);

      // Convert DetectorUpdates to UpdatePlan
      const plan = await this.createUpdatePlan(input.updates, workspaceDir);

      // Execute updates
      const executorOptions: ExecutorOptions = {
        workingDirectory: workspaceDir,
        dryRun,
        isolatedWorkspace: true,
        timeoutMs: 300000,
        frozenLockfile: true,
      };

      const result = await executeUpdatePlan(plan, executorOptions);

      if (!result.success && !dryRun) {
        return {
          success: false,
          branchName: "",
          appliedUpdates: result.appliedUpdates as any,
          failedUpdates: result.failedUpdates as any,
          error: result.error,
        };
      }

      if (dryRun) {
        this.diagnostics.info("Dry run completed", {
          wouldApply: result.appliedUpdates.length,
          wouldFail: result.failedUpdates.length,
        });
        return {
          success: true,
          branchName: "dry-run",
          appliedUpdates: result.appliedUpdates as any,
          failedUpdates: result.failedUpdates as any,
        };
      }

      // Create branch and commit changes
      const branchName = `qodex/dependency-updates-${Date.now()}`;
      await this.createBranchAndCommit(workspaceDir, branchName, result.appliedUpdates as any);

      // Push branch
      await this.pushBranch(workspaceDir, branchName);

      // Create PR
      const pr = await this.createPullRequest(branchName, result.appliedUpdates as any);

      return {
        success: true,
        prNumber: pr.number,
        prUrl: pr.html_url,
        branchName,
        appliedUpdates: result.appliedUpdates as any,
        failedUpdates: result.failedUpdates as any,
      };
    } catch (error) {
      const msg = `Executor failed: ${error instanceof Error ? error.message : String(error)}`;
      this.diagnostics.error(msg);
      return {
        success: false,
        branchName: "",
        appliedUpdates: [],
        failedUpdates: input.updates.map((u) => ({ update: u, error: msg })),
        error: msg,
      };
    } finally {
      // Cleanup
      await rm(workspaceDir, { recursive: true, force: true });
    }
  }

  private async cloneRepository(workspaceDir: string): Promise<void> {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    const repoUrl = `https://x-access-token:${this.githubToken}@github.com/${this.owner}/${this.repo}.git`;

    await execFileAsync("git", ["clone", "--depth", "1", "--branch", this.baseBranch, repoUrl, "."], {
      cwd: workspaceDir,
    });

    // Configure git
    await execFileAsync("git", ["config", "user.name", "qodex-bot"], { cwd: workspaceDir });
    await execFileAsync("git", ["config", "user.email", "qodex@users.noreply.github.com"], { cwd: workspaceDir });
  }

  private async createUpdatePlan(updates: DetectorUpdate[], workingDirectory: string): Promise<UpdatePlan> {
    const discoveryResult = discoverDependencies({ startPath: workingDirectory });
    const backend = await this.detectBackend(workingDirectory);

    const planUpdates: UpdateEntry[] = [];

    for (const update of updates) {
      // Find matching record
      const record = discoveryResult.records.find((r) => r.identity.name === update.packageIdentity.name);
      if (!record || !record.resolvedVersion) continue;

      const strategy = this.mapUpdateTypeToStrategy(update.updateType);
      const strategyConfig = defaultStrategyConfig();
      strategyConfig.strategy = strategy;
      strategyConfig.includePrereleases = false;
      strategyConfig.excludeDeprecated = true;

      const availableVersions = [update.latestVersion];
      const targetVersion = resolveTargetVersion(record.resolvedVersion, availableVersions, strategy);

      if (!targetVersion || targetVersion === record.resolvedVersion) continue;

      planUpdates.push({
        executionBackend: backend as any,
        packageIdentity: record.identity,
        fromVersion: record.resolvedVersion,
        toVersion: targetVersion,
        updateType: this.mapUpdateTypeToType(update.updateType),
        releaseChannel: "stable" as ReleaseChannel,
        registrySource: update.registrySource,
        releaseMetadata: {
          version: targetVersion,
          publishedAt: new Date().toISOString(),
          deprecated: false,
        },
        eligibility: "eligible",
        exclusionReasons: [],
      });
    }

    return {
      planId: `plan-${Date.now()}`,
      updates: planUpdates,
      generatedAt: new Date().toISOString(),
      strategy: "compatible",
      dryRun: false,
    };
  }

  private async detectBackend(workingDirectory: string): Promise<string> {
    const { detectExecutionBackend } = await import("@qodex/updates/backends");
    return detectExecutionBackend(workingDirectory);
  }

  private mapUpdateTypeToStrategy(type: string): UpdateStrategy {
    switch (type) {
      case "patch":
        return "patch";
      case "minor":
        return "minor";
      case "major":
        return "major";
      case "security":
        return "security";
      default:
        return "compatible";
    }
  }

  private mapUpdateTypeToType(type: string): UpdateType {
    switch (type) {
      case "patch":
        return "patch";
      case "minor":
        return "minor";
      case "major":
        return "major";
      case "security":
        return "security";
      default:
        return "compatible";
    }
  }

  private async createBranchAndCommit(
    workspaceDir: string,
    branchName: string,
    appliedUpdates: UpdateEntry[]
  ): Promise<void> {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    // Create branch
    await execFileAsync("git", ["checkout", "-b", branchName], { cwd: workspaceDir });

    // Add changes
    await execFileAsync("git", ["add", "-A"], { cwd: workspaceDir });

    // Commit
    const commitMessage = this.generateCommitMessage(appliedUpdates);
    await execFileAsync("git", ["commit", "-m", commitMessage], { cwd: workspaceDir });
  }

  private generateCommitMessage(appliedUpdates: UpdateEntry[]): string {
    const lines = ["chore(deps): update dependencies via Qodex Bot", ""];
    for (const update of appliedUpdates) {
      lines.push(`- ${update.packageIdentity.name}: ${update.fromVersion} → ${update.toVersion}`);
    }
    lines.push("", "Co-authored-by: Qodex Bot <qodex@users.noreply.github.com>");
    return lines.join("\n");
  }

  private async pushBranch(workspaceDir: string, branchName: string): Promise<void> {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    const repoUrl = `https://x-access-token:${this.githubToken}@github.com/${this.owner}/${this.repo}.git`;
    await execFileAsync("git", ["push", repoUrl, branchName], { cwd: workspaceDir });
  }

  private async createPullRequest(
    branchName: string,
    appliedUpdates: UpdateEntry[]
  ): Promise<{ number: number; html_url: string }> {
    const title = "chore(deps): update dependencies via Qodex Bot";
    const body = this.generatePRBody(appliedUpdates);

    const { data: pr } = await this.octokit.rest.pulls.create({
      owner: this.owner,
      repo: this.repo,
      title,
      head: branchName,
      base: this.baseBranch,
      body,
      draft: false,
    });

    // Add labels
    await this.octokit.rest.issues.addLabels({
      owner: this.owner,
      repo: this.repo,
      issue_number: pr.number,
      labels: ["bot:dependency", "needs-review"],
    });

    return { number: pr.number, html_url: pr.html_url };
  }

  private generatePRBody(appliedUpdates: UpdateEntry[]): string {
    const lines = [
      "This PR contains dependency updates applied by Qodex Bot.",
      "",
      "## Changes",
      "",
    ];

    for (const update of appliedUpdates) {
      lines.push(`- **${update.packageIdentity.name}**: \`${update.fromVersion}\` → \`${update.toVersion}\` (${update.updateType})`);
    }

    lines.push(
      "",
      "## Review Checklist",
      "",
      "- [ ] CI passes",
      "- [ ] Tests pass",
      "- [ ] No breaking changes",
      "- [ ] Lockfile updated correctly",
      "",
      "---",
      "*Generated by Qodex Bot*",
    );

    return lines.join("\n");
  }
}

export async function runExecutor(options: ExecutorOptionsExtended & { config: BotConfig; input: ExecutorInput }): Promise<ExecutorResult> {
  const executor = new Executor(options);
  return executor.run(options.input);
}