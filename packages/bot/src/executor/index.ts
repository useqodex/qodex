// Executor: Applies updates in isolated sandbox
// Creates PRs with changes, default dry-run

import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Octokit } from "@octokit/rest";
import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import type {
  DependencyRecord,
  FailedUpdate,
  UpdateEntry,
  UpdatePlan,
  UpdateResult,
  UpdateType,
} from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import {
  defaultStrategyConfig,
  type ExecutorOptions,
  executeUpdatePlan,
  resolveTargetVersion,
  type UpdateStrategy,
} from "@qodex/updates";
import type {
  BotConfig,
  DetectorUpdate,
  ExecutorInput,
  ExecutorOptionsExtended,
  ExecutorResult,
} from "../shared/types";

export type { ExecutorInput, ExecutorOptionsExtended, ExecutorResult } from "../shared/types";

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
    this.diagnostics =
      options.diagnostics ?? createDiagnostics("bot:executor", { minLevel: "info" });
    this.octokit = new Octokit({ auth: this.githubToken });
  }

  async run(input: ExecutorInput): Promise<ExecutorResult> {
    const dryRun = input.dryRun ?? this.config.dryRunDefault;

    this.diagnostics.info("Starting executor", {
      metadata: {
        repository: this.repository,
        updates: input.updates.length,
        dryRun,
      },
    });

    if (input.updates.length === 0) {
      return {
        success: true,
        branchName: "",
        appliedUpdates: [],
        failedUpdates: [],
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

      const result: UpdateResult = await executeUpdatePlan(plan, executorOptions);

      // Convert domain FailedUpdate to ExecutorResult format
      const convertFailedUpdates = (
        failed: FailedUpdate[],
      ): Array<{ update: DetectorUpdate; error: string }> =>
        failed.map((f) => ({
          update: {
            packageIdentity: {
              name: f.packageIdentity.name,
              version: f.toVersion,
              ecosystem: f.packageIdentity.ecosystem,
            },
            currentVersion: f.fromVersion,
            latestVersion: f.toVersion,
            updateType: "patch" as const,
            registrySource: "npm",
          },
          error: f.error,
        }));

      // Convert domain UpdateEntry to DetectorUpdate
      const convertAppliedUpdates = (applied: UpdateEntry[]): DetectorUpdate[] =>
        applied.map((a) => {
          const sourceUpdate = input.updates.find(
            (update) => update.packageIdentity.name === a.packageIdentity.name,
          );
          return {
            packageIdentity: {
              name: a.packageIdentity.name,
              version: a.toVersion,
              ecosystem: a.packageIdentity.ecosystem,
            },
            currentVersion: a.fromVersion,
            latestVersion: a.toVersion,
            updateType: (a.updateType === "compatible" ? "patch" : a.updateType) as
              | "patch"
              | "minor"
              | "major"
              | "security",
            registrySource: "npm",
            ...(sourceUpdate?.repository ? { repository: sourceUpdate.repository } : {}),
          };
        });

      if (!result.success && !dryRun) {
        const errorResult: ExecutorResult = {
          success: false,
          branchName: "",
          appliedUpdates: convertAppliedUpdates(result.appliedUpdates),
          failedUpdates: convertFailedUpdates(result.failedUpdates),
        };
        if (result.error) {
          errorResult.error = result.error;
        }
        return errorResult;
      }

      if (dryRun) {
        this.diagnostics.info("Dry run completed", {
          metadata: {
            wouldApply: result.appliedUpdates.length,
            wouldFail: result.failedUpdates.length,
          },
        });
        return {
          success: true,
          branchName: "dry-run",
          appliedUpdates: convertAppliedUpdates(result.appliedUpdates),
          failedUpdates: convertFailedUpdates(result.failedUpdates),
        };
      }

      // Create branch and commit changes
      const branchName = `qodex/dependency-updates-${Date.now()}`;
      await this.createBranchAndCommit(workspaceDir, branchName, result.appliedUpdates);

      // Push branch
      await this.pushBranch(workspaceDir, branchName);

      // Create PR
      const pr = await this.createPullRequest(branchName, result.appliedUpdates);

      return {
        success: true,
        prNumber: pr.number,
        prUrl: pr.html_url,
        branchName,
        appliedUpdates: convertAppliedUpdates(result.appliedUpdates),
        failedUpdates: convertFailedUpdates(result.failedUpdates),
      };
    } catch (error) {
      const msg = `Executor failed: ${error instanceof Error ? error.message : String(error)}`;
      this.diagnostics.error(msg, { metadata: { error: msg } });
      return {
        success: false,
        branchName: "",
        appliedUpdates: [],
        failedUpdates: input.updates.map((u: DetectorUpdate) => ({ update: u, error: msg })),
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

    const repoUrl = `https://github.com/${this.owner}/${this.repo}.git`;

    await execFileAsync(
      "git",
      ["clone", "--depth", "1", "--branch", this.baseBranch, repoUrl, "."],
      {
        cwd: workspaceDir,
        env: this.gitEnvironment(),
      },
    );

    // Configure git
    await execFileAsync("git", ["config", "user.name", "qodex-bot"], { cwd: workspaceDir });
    await execFileAsync("git", ["config", "user.email", "qodex@users.noreply.github.com"], {
      cwd: workspaceDir,
    });
  }

  private async createUpdatePlan(
    updates: DetectorUpdate[],
    workingDirectory: string,
  ): Promise<UpdatePlan> {
    const discoveryResult = discoverDependencies({ startPath: workingDirectory });
    const backend = await this.detectBackend(workingDirectory);

    const planUpdates: UpdateEntry[] = [];

    for (const update of updates) {
      // Find matching record
      const record = discoveryResult.records.find(
        (r: DependencyRecord) => r.identity.name === update.packageIdentity.name,
      );
      if (!record?.resolvedVersion) continue;

      const strategy = this.mapUpdateTypeToStrategy(update.updateType);
      const strategyConfig = defaultStrategyConfig();
      strategyConfig.strategy = strategy;
      strategyConfig.includePrereleases = false;
      strategyConfig.excludeDeprecated = true;

      const availableVersions = [update.latestVersion];
      const targetVersion = resolveTargetVersion(
        record.resolvedVersion,
        availableVersions,
        strategy,
      );

      if (!targetVersion || targetVersion === record.resolvedVersion) continue;

      planUpdates.push({
        executionBackend: backend as UpdateEntry["executionBackend"],
        packageIdentity: record.identity,
        fromVersion: record.resolvedVersion,
        toVersion: targetVersion,
        updateType: this.mapUpdateTypeToType(update.updateType),
        evidence: [],
        riskReferences: [],
        requiresApproval: false,
      });
    }

    return {
      planId: `plan-${Date.now()}`,
      schemaVersion: "1.0.0",
      engineVersion: "0.1.0",
      repositorySnapshot: {
        path: discoveryResult.repository.path,
        digest: `sha256-${Date.now()}`,
        capturedAt: new Date().toISOString(),
      },
      policyVersion: undefined,
      generatedAt: new Date().toISOString(),
      updates: planUpdates,
      groups: [],
      conflicts: [],
      exclusions: [],
      warnings: [],
      validationRequirements: [],
    };
  }

  private async detectBackend(workingDirectory: string): Promise<string> {
    const { detectExecutionBackend } = await import("@qodex/updates");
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
        return "latest";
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
    appliedUpdates: UpdateEntry[],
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

    const repoUrl = `https://github.com/${this.owner}/${this.repo}.git`;
    await execFileAsync("git", ["push", repoUrl, branchName], {
      cwd: workspaceDir,
      env: this.gitEnvironment(),
    });
  }

  private gitEnvironment(): NodeJS.ProcessEnv {
    const credentials = Buffer.from(`x-access-token:${this.githubToken}`).toString("base64");
    return {
      ...process.env,
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: "http.https://github.com/.extraheader",
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${credentials}`,
    };
  }

  private async createPullRequest(
    branchName: string,
    appliedUpdates: UpdateEntry[],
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
      lines.push(
        `- **${update.packageIdentity.name}**: \`${update.fromVersion}\` → \`${update.toVersion}\` (${update.updateType})`,
      );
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

export async function runExecutor(
  options: ExecutorOptionsExtended & {
    config: BotConfig;
    input: ExecutorInput;
    diagnostics?: Diagnostics;
  },
): Promise<ExecutorResult> {
  const executorOptions: ExecutorOptionsExtended = {
    githubToken: options.githubToken,
    repository: options.repository,
    owner: options.owner,
    repo: options.repo,
    baseBranch: options.baseBranch,
    workingDirectory: options.workingDirectory ?? process.cwd(),
  };
  if (options.dryRun !== undefined) executorOptions.dryRun = options.dryRun;
  if (options.frozenLockfile !== undefined) executorOptions.frozenLockfile = options.frozenLockfile;
  if (options.stopOnError !== undefined) executorOptions.stopOnError = options.stopOnError;
  if (options.timeoutMs !== undefined) executorOptions.timeoutMs = options.timeoutMs;
  if (options.cancellationToken !== undefined)
    executorOptions.cancellationToken = options.cancellationToken;
  if (options.isolatedWorkspace !== undefined)
    executorOptions.isolatedWorkspace = options.isolatedWorkspace;
  if (options.planId !== undefined) executorOptions.planId = options.planId;

  const constructorOptions: ExecutorOptionsExtended & {
    config: BotConfig;
    diagnostics?: Diagnostics;
  } = {
    ...executorOptions,
    config: options.config,
  };
  if (options.diagnostics) {
    constructorOptions.diagnostics = options.diagnostics;
  }
  const executor = new Executor(constructorOptions);
  return executor.run(options.input);
}
