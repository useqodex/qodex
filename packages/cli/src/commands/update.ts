import type {
  Conflict,
  DependencyRecord,
  Eligibility,
  Exclusion,
  ReleaseChannel,
  RepositorySnapshot,
  UpdateCandidate,
  UpdateEntry,
  UpdateGroup,
  UpdateType,
} from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import {
  defaultStrategyConfig,
  executeUpdatePlan,
  filterCandidates,
  generateUpdatePlan,
  resolveTargetVersion,
  type StrategyConfig,
  summarizePlan,
  type UpdateStrategy,
} from "@qodex/updates";
import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

interface UpdateOptions {
  format: OutputFormat | undefined;
  strategy: UpdateStrategy | undefined;
  includePrereleases: boolean;
  excludeDeprecated: boolean;
  excludePackages: string[];
  targetPackage: string | undefined;
  targetVersion: string | undefined;
  dryRun: boolean;
  startPath: string;
}

function parseUpdateArgs(args: string[], dryRun: boolean): UpdateOptions {
  const options: UpdateOptions = {
    format: undefined,
    strategy: undefined,
    includePrereleases: false,
    excludeDeprecated: true,
    excludePackages: [],
    targetPackage: undefined,
    targetVersion: undefined,
    dryRun,
    startPath: process.cwd(),
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (arg === "--format") {
      const next = args[i + 1];
      if (next === "json" || next === "markdown") {
        options.format = next;
        i++;
      }
    } else if (arg === "--strategy") {
      const next = args[i + 1];
      if (next) {
        options.strategy = next as UpdateStrategy;
        i++;
      }
    } else if (arg === "--include-prereleases") {
      options.includePrereleases = true;
    } else if (arg === "--no-exclude-deprecated") {
      options.excludeDeprecated = false;
    } else if (arg === "--exclude") {
      const next = args[i + 1];
      if (next) {
        options.excludePackages.push(next);
        i++;
      }
    } else if (arg === "--target-package") {
      const next = args[i + 1];
      if (next) {
        options.targetPackage = next;
        i++;
      }
    } else if (arg === "--target-version") {
      const next = args[i + 1];
      if (next) {
        options.targetVersion = next;
        i++;
      }
    } else if (!arg.startsWith("--")) {
      options.startPath = arg;
    }
  }

  return options;
}

class NpmRegistryClient {
  private cache = new Map<string, string[]>();
  private baseUrl = "https://registry.npmjs.org";

  async getAvailableVersions(packageName: string): Promise<string[]> {
    const cached = this.cache.get(packageName);
    if (cached) {
      return cached;
    }

    try {
      const response = await fetch(`${this.baseUrl}/${encodeURIComponent(packageName)}`, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(10000),
      });

      if (!response.ok) {
        if (response.status === 404) {
          return [];
        }
        throw new Error(`Registry request failed: ${response.status} ${response.statusText}`);
      }

      const data = (await response.json()) as {
        versions?: Record<string, unknown>;
        "dist-tags"?: Record<string, string>;
      };

      const versions = Object.keys(data.versions ?? {});

      this.cache.set(packageName, versions);
      return versions;
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new Error(`Registry request timeout for ${packageName}`);
      }
      throw error;
    }
  }
}

function mapStrategyToUpdateType(strategy: UpdateStrategy): UpdateType {
  switch (strategy) {
    case "patch":
      return "patch";
    case "minor":
      return "minor";
    case "major":
      return "major";
    case "security":
      return "security";
    case "latest":
      return "major";
    case "all":
      return "minor";
    case "package":
      return "patch";
    default:
      return "patch";
  }
}

function determineReleaseChannel(strategy: UpdateStrategy, updateType: UpdateType): ReleaseChannel {
  if (strategy === "latest" || updateType === "major") {
    return "tag";
  }
  return "stable";
}

function createRepositorySnapshot(
  repository: ReturnType<typeof discoverDependencies>["repository"],
): RepositorySnapshot {
  return {
    path: repository.path,
    digest: `sha256:${Date.now().toString(16)}`,
    capturedAt: new Date().toISOString(),
  };
}

async function fetchUpdateCandidates(
  records: DependencyRecord[],
  registryClient: NpmRegistryClient,
  strategyConfig: StrategyConfig,
  options: UpdateOptions,
): Promise<UpdateCandidate[]> {
  const candidates: UpdateCandidate[] = [];
  const now = new Date().toISOString();

  for (const record of records) {
    if (!record.resolvedVersion) {
      continue;
    }

    if (options.targetPackage && record.identity.name !== options.targetPackage) {
      continue;
    }

    if (options.excludePackages.includes(record.identity.name)) {
      continue;
    }

    try {
      const availableVersions = await registryClient.getAvailableVersions(record.identity.name);

      if (availableVersions.length === 0) {
        continue;
      }

      const targetVersion = resolveTargetVersion(
        record.resolvedVersion,
        availableVersions,
        strategyConfig.strategy,
        options.targetVersion,
      );

      if (!targetVersion || targetVersion === record.resolvedVersion) {
        continue;
      }

      const rawUpdateType =
        targetVersion.split(".")[0] !== record.resolvedVersion.split(".")[0]
          ? "major"
          : targetVersion.split(".")[1] !== record.resolvedVersion.split(".")[1]
            ? "minor"
            : "patch";

      const updateType = mapStrategyToUpdateType(rawUpdateType as UpdateStrategy);

      candidates.push({
        packageIdentity: record.identity,
        currentVersion: record.resolvedVersion,
        targetVersion,
        updateType,
        releaseChannel: determineReleaseChannel(strategyConfig.strategy, updateType),
        registrySource: record.identity.registry,
        releaseMetadata: {
          version: targetVersion,
          publishedAt: now,
          deprecated: false,
        },
        eligibility: "eligible" as Eligibility,
        exclusionReasons: [],
      });
    } catch {}
  }

  return candidates;
}

function renderUpdateMarkdown(data: {
  command: string;
  dryRun: boolean;
  strategy: string;
  planId: string;
  generatedAt: string;
  summary: {
    totalUpdates: number;
    byType: Record<string, number>;
    requiresApproval: number;
    conflicts: number;
    exclusions: number;
  };
  updates: UpdateEntry[];
  groups: UpdateGroup[];
  conflicts: Conflict[];
  exclusions: Exclusion[];
  warnings: string[];
  validationRequirements: string[];
  errors: string[];
}): string {
  const lines: string[] = [];
  lines.push(`# Dependency Update Plan`);
  lines.push(``);
  lines.push(`- Plan ID: ${data.planId}`);
  lines.push(`- Generated at: ${data.generatedAt}`);
  lines.push(`- Strategy: ${data.strategy}`);
  lines.push(`- Dry run: ${data.dryRun}`);
  lines.push(``);
  lines.push(`## Summary`);
  lines.push(`- Total updates: ${data.summary.totalUpdates}`);
  lines.push(`- Requires approval: ${data.summary.requiresApproval}`);
  lines.push(`- Conflicts: ${data.summary.conflicts}`);
  lines.push(`- Exclusions: ${data.summary.exclusions}`);
  lines.push(``);
  lines.push(`### By type`);
  for (const [type, count] of Object.entries(data.summary.byType)) {
    lines.push(`- ${type}: ${count}`);
  }
  lines.push(``);
  lines.push(`## Updates`);
  for (const update of data.updates) {
    const approvalMarker = update.requiresApproval ? " [REQUIRES APPROVAL]" : "";
    lines.push(
      `- ${update.packageIdentity.name}: ${update.fromVersion} -> ${update.toVersion} (${update.updateType})${approvalMarker}`,
    );
  }
  if (data.conflicts.length > 0) {
    lines.push(``);
    lines.push(`## Conflicts`);
    for (const conflict of data.conflicts) {
      lines.push(`- ${conflict.reason}`);
    }
  }
  if (data.exclusions.length > 0) {
    lines.push(``);
    lines.push(`## Exclusions`);
    for (const exclusion of data.exclusions) {
      lines.push(`- ${exclusion.packageIdentity.name}: ${exclusion.reason}`);
    }
  }
  if (data.warnings.length > 0) {
    lines.push(``);
    lines.push(`## Warnings`);
    for (const warning of data.warnings) {
      lines.push(`- ${warning}`);
    }
  }
  if (data.validationRequirements.length > 0) {
    lines.push(``);
    lines.push(`## Validation Requirements`);
    for (const req of data.validationRequirements) {
      lines.push(`- ${req}`);
    }
  }
  if (data.errors.length > 0) {
    lines.push(``);
    lines.push(`## Errors`);
    for (const error of data.errors) {
      lines.push(`- ${error}`);
    }
  }
  return lines.join("\n");
}

export async function cmdUpdate(
  args: string[],
  format: OutputFormat | undefined,
  dryRun: boolean,
  config: QodexConfig,
  progressEnabled: boolean,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const options = parseUpdateArgs(args, dryRun);
  const outputFormat = options.format ?? format;

  let discovery: ReturnType<typeof discoverDependencies>;
  try {
    discovery = discoverDependencies({ startPath: options.startPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: ExitCode.GeneralError,
      output: `update failed: ${message}`,
    };
  }

  const strategyConfig = defaultStrategyConfig();
  if (options.strategy) {
    strategyConfig.strategy = options.strategy;
  }
  strategyConfig.includePrereleases = options.includePrereleases;
  strategyConfig.excludeDeprecated = options.excludeDeprecated;
  strategyConfig.excludePackages = options.excludePackages;
  if (options.targetPackage) {
    strategyConfig.targetPackage = options.targetPackage;
  }
  if (options.targetVersion) {
    strategyConfig.targetVersion = options.targetVersion;
  }

  const snapshot = createRepositorySnapshot(discovery.repository);
  const registryClient = new NpmRegistryClient();

  const candidates = await fetchUpdateCandidates(
    discovery.records,
    registryClient,
    strategyConfig,
    options,
  );

  const filteredCandidates = filterCandidates(candidates, strategyConfig);

  const plan = generateUpdatePlan(filteredCandidates, snapshot, "0.1.0", undefined);

  let executionResult:
    | {
        success: boolean;
        appliedUpdates: Array<{
          packageIdentity: { name: string };
          fromVersion: string;
          toVersion: string;
        }>;
        failedUpdates: Array<{
          packageIdentity: { name: string };
          fromVersion: string;
          toVersion: string;
          error: string;
        }>;
        lockfileRegenerated: boolean;
        error: string | undefined;
      }
    | undefined;

  if (!dryRun && plan.updates.length > 0) {
    const executorOptions = {
      workingDirectory: options.startPath,
      dryRun: false,
      frozenLockfile: false,
    };
    const result = await executeUpdatePlan(plan, executorOptions);
    executionResult = {
      success: result.success,
      appliedUpdates: result.appliedUpdates,
      failedUpdates: result.failedUpdates,
      lockfileRegenerated: result.lockfileRegenerated,
      error: result.error,
    };
  }

  const outputData = {
    command: "update",
    strategy: strategyConfig.strategy,
    dryRun,
    planId: plan.planId,
    generatedAt: plan.generatedAt,
    summary: summarizePlan(plan),
    updates: plan.updates,
    groups: plan.groups,
    conflicts: plan.conflicts,
    exclusions: plan.exclusions,
    warnings: plan.warnings,
    validationRequirements: plan.validationRequirements,
    errors: discovery.errors,
    execution: executionResult,
  };

  const output =
    outputFormat === "json" ? formatJson(outputData) : renderUpdateMarkdown(outputData);

  let exitCode = discovery.errors.length > 0 ? ExitCode.ValidationError : ExitCode.Success;
  if (executionResult && !executionResult.success) {
    exitCode = ExitCode.GeneralError;
  }

  return {
    exitCode,
    output,
  };
}
