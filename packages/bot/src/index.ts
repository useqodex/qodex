// Qodex Bot: Main entry point
// Orchestrates Detector, Executor, and Gatekeeper

import { readFile, writeFile } from "node:fs/promises";
import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import { Detector, type DetectorOptions, type DetectorResult, runDetector } from "./detector";
import { type ExecutorInput, type ExecutorResult, runExecutor } from "./executor";
import { type GatekeeperCheck, runGatekeeper } from "./gatekeeper";
import type { BotConfig } from "./shared/types";

export interface BotOrchestratorOptions {
  config: BotConfig;
  workingDirectory: string;
  githubToken: string;
  owner: string;
  repo: string;
  baseBranch: string;
  diagnostics?: Diagnostics;
}

export class BotOrchestrator {
  private config: BotConfig;
  private workingDirectory: string;
  private githubToken: string;
  private owner: string;
  private repo: string;
  private baseBranch: string;
  private diagnostics: Diagnostics;

  constructor(options: BotOrchestratorOptions) {
    this.config = options.config;
    this.workingDirectory = options.workingDirectory;
    this.githubToken = options.githubToken;
    this.owner = options.owner;
    this.repo = options.repo;
    this.baseBranch = options.baseBranch;
    this.diagnostics =
      options.diagnostics ?? createDiagnostics("bot:orchestrator", { minLevel: "info" });
  }

  async runDetector(): Promise<DetectorResult> {
    this.diagnostics.info("Running detector phase");

    const detectorOptions: DetectorOptions = {
      config: this.config,
      workingDirectory: this.workingDirectory,
      githubToken: this.githubToken,
      diagnostics: this.diagnostics,
    };

    return runDetector(detectorOptions);
  }

  async runExecutor(input: ExecutorInput): Promise<ExecutorResult> {
    this.diagnostics.info("Running executor phase", {
      metadata: { updates: input.updates.length },
    });

    const executorOptions = {
      githubToken: this.githubToken,
      repository: `${this.owner}/${this.repo}`,
      owner: this.owner,
      repo: this.repo,
      baseBranch: this.baseBranch,
      workingDirectory: this.workingDirectory,
      diagnostics: this.diagnostics,
    };

    return runExecutor({ ...executorOptions, config: this.config, input });
  }

  async runGatekeeper(prNumber: number): Promise<GatekeeperCheck> {
    this.diagnostics.info("Running gatekeeper phase", { metadata: { prNumber } });

    const gatekeeperOptions = {
      githubToken: this.githubToken,
      owner: this.owner,
      repo: this.repo,
      diagnostics: this.diagnostics,
    };

    return runGatekeeper({ ...gatekeeperOptions, config: this.config }, prNumber);
  }

  async runFullCycle(): Promise<{
    detector: DetectorResult;
    executor?: ExecutorResult;
    gatekeeper?: GatekeeperCheck;
  }> {
    this.diagnostics.info("Starting full bot cycle");

    // Phase 1: Detector
    const detectorResult = await this.runDetector();

    if (detectorResult.updates.length === 0) {
      this.diagnostics.info("No updates found, cycle complete");
      return { detector: detectorResult };
    }

    // Phase 2: Executor (dry-run by default)
    const executorInput: ExecutorInput = {
      repository: `${this.owner}/${this.repo}`,
      updates: detectorResult.updates,
      dryRun: this.config.dryRunDefault,
      githubToken: this.githubToken,
    };

    const executorResult = await this.runExecutor(executorInput);

    if (!executorResult.success) {
      this.diagnostics.error("Executor failed", { metadata: { error: executorResult.error } });
      return { detector: detectorResult, executor: executorResult };
    }

    if (!this.config.dryRunDefault && executorResult.appliedUpdates.length > 0) {
      const detector = new Detector({
        config: this.config,
        workingDirectory: this.workingDirectory,
        githubToken: this.githubToken,
        diagnostics: this.diagnostics,
      });
      await detector.updateCooldowns(executorResult.appliedUpdates);
    }

    // Phase 3: Gatekeeper (if PR was created)
    let gatekeeperResult: GatekeeperCheck | undefined;
    if (executorResult.prNumber) {
      gatekeeperResult = await this.runGatekeeper(executorResult.prNumber);
    }

    const result: {
      detector: DetectorResult;
      executor: ExecutorResult;
      gatekeeper?: GatekeeperCheck;
    } = {
      detector: detectorResult,
      executor: executorResult,
    };
    if (gatekeeperResult) {
      result.gatekeeper = gatekeeperResult;
    }
    return result;
  }
}

export async function loadConfig(configPath: string): Promise<BotConfig> {
  const content = await readFile(configPath, "utf-8");
  return JSON.parse(content);
}

export async function saveConfig(config: BotConfig, configPath: string): Promise<void> {
  await writeFile(configPath, JSON.stringify(config, null, 2), "utf-8");
}

export function createDefaultConfig(): BotConfig {
  return {
    githubApp: {
      appId: process.env.QODEX_APP_ID || "",
      privateKey: process.env.QODEX_PRIVATE_KEY || "",
      installationId: process.env.QODEX_INSTALLATION_ID || "",
    },
    repositories: ["."],
    schedules: {
      detector: "0 */6 * * *", // Every 6 hours
      executor: "0 3 * * 0", // Weekly on Sunday 3 AM
    },
    cooldownDays: 7,
    dryRunDefault: true,
    allowedEcosystems: ["npm", "pnpm", "yarn", "python", "rust", "go", "java"],
    registries: {
      npm: "https://registry.npmjs.org",
      github: "https://npm.pkg.github.com",
    },
  };
}

export async function runBot(configPath?: string): Promise<void> {
  const diagnostics = createDiagnostics("bot:main", { minLevel: "info" });

  let config: BotConfig;
  if (configPath) {
    config = await loadConfig(configPath);
  } else {
    config = createDefaultConfig();
  }

  const workingDirectory = process.cwd();
  const githubToken = process.env.GITHUB_TOKEN || process.env.GITHUB_APP_TOKEN || "";

  if (!githubToken) {
    throw new Error("GITHUB_TOKEN or GITHUB_APP_TOKEN environment variable is required");
  }

  // Parse repository from environment or git remote
  let owner = process.env.GITHUB_REPOSITORY_OWNER || "";
  let repo = process.env.GITHUB_REPOSITORY_NAME || "";
  const baseBranch = process.env.GITHUB_BASE_REF || "main";

  if (!owner || !repo) {
    // Try to get from git remote
    try {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const execFileAsync = promisify(execFile);
      const { stdout } = await execFileAsync("git", ["config", "--get", "remote.origin.url"], {
        cwd: workingDirectory,
      });
      const match = stdout.match(/github\.com[:/]([^/]+)\/([^/]+?)(?:\.git)?$/);
      const parsedOwner = match?.[1];
      const parsedRepo = match?.[2];
      if (parsedOwner && parsedRepo) {
        owner = parsedOwner;
        repo = parsedRepo;
      }
    } catch {
      // Ignore error
    }
  }

  if (!owner || !repo) {
    throw new Error(
      "Could not determine repository owner/name. Set GITHUB_REPOSITORY_OWNER and GITHUB_REPOSITORY_NAME",
    );
  }

  const orchestrator = new BotOrchestrator({
    config,
    workingDirectory,
    githubToken,
    owner,
    repo,
    baseBranch,
    diagnostics,
  });

  await orchestrator.runFullCycle();
}

// CLI entry point
if (import.meta.url === `file://${process.argv[1]}`) {
  const configPath = process.argv[2];
  runBot(configPath).catch((error) => {
    console.error("Bot failed:", error);
    process.exit(1);
  });
}
