// Shared types for Qodex Bot

export interface DetectorOptions {
  config: BotConfig;
  workingDirectory: string;
  githubToken: string;
  cooldownStorePath?: string;
  diagnostics?: import("@qodex/common/diagnostics").Diagnostics;
}

export interface BotConfig {
  githubApp: {
    appId: string;
    privateKey: string;
    installationId: string;
  };
  repositories: string[];
  schedules: {
    detector: string; // cron expression
    executor: string; // cron expression
  };
  cooldownDays: number; // 7-14 days
  dryRunDefault: boolean;
  allowedEcosystems: string[];
  registries: {
    npm?: string;
    github?: string;
  };
}

export interface DetectorResult {
  timestamp: string;
  repository: string;
  updates: DetectorUpdate[];
  errors: string[];
}

export interface DetectorUpdate {
  packageIdentity: {
    name: string;
    version: string;
    ecosystem: string;
  };
  currentVersion: string;
  latestVersion: string;
  updateType: "patch" | "minor" | "major" | "security";
  repository?: string;
  severity?: "critical" | "high" | "moderate" | "low";
  advisoryIds?: string[];
  registrySource: string;
}

export interface ExecutorInput {
  repository: string;
  updates: DetectorUpdate[];
  dryRun: boolean;
  githubToken: string;
}

export interface ExecutorResult {
  success: boolean;
  prNumber?: number;
  prUrl?: string;
  branchName: string;
  appliedUpdates: DetectorUpdate[];
  failedUpdates: Array<{ update: DetectorUpdate; error: string }>;
  error?: string;
}

export interface GatekeeperOptions {
  config: BotConfig;
  githubToken: string;
  owner: string;
  repo: string;
  diagnostics?: import("@qodex/common/diagnostics").Diagnostics;
}

export interface GatekeeperCheck {
  prNumber: number;
  repository: string;
  checks: {
    ciPassed: boolean;
    testsPassed: boolean;
    lintPassed: boolean;
    securityScanPassed: boolean;
    humanReviewed: boolean;
    approvedBy: string[];
  };
  decision: "approve" | "request_changes" | "pending";
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  component: "detector" | "executor" | "gatekeeper";
  action: string;
  repository: string;
  details: Record<string, unknown>;
  userId?: string;
  prNumber?: number;
  hash: string; // SHA256 of the entry for tamper evidence
}

export interface CooldownEntry {
  packageName: string;
  repository: string;
  lastUpdate: string;
  version: string;
  nextEligibleDate: string;
}

export interface ExecutorOptionsExtended {
  githubToken: string;
  repository: string;
  owner: string;
  repo: string;
  baseBranch: string;
  workingDirectory?: string;
  dryRun?: boolean;
  frozenLockfile?: boolean;
  stopOnError?: boolean;
  timeoutMs?: number;
  cancellationToken?: unknown;
  isolatedWorkspace?: boolean;
  planId?: string;
}
