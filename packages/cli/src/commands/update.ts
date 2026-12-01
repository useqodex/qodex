import type { Diagnostics } from "@qodex/common/diagnostics";
import { validatePath } from "@qodex/common/fs";
import { computeObjectHash } from "@qodex/common/hash";
import type {
  DependencyRecord,
  Eligibility,
  ReleaseChannel,
  RepositorySnapshot,
  UpdateCandidate,
  UpdateType,
} from "@qodex/domain";
import { discoverDependencies, NpmRegistryClient, parseSemVer } from "@qodex/registry";
import { buildUpdateReport, renderCLI, type UpdateReportData } from "@qodex/reporting";
import {
  defaultStrategyConfig,
  executeUpdatePlan,
  filterCandidates,
  generateUpdatePlan,
  resolveTargetVersion,
  type StrategyConfig,
  summarizePlan,
  type UpdateStrategy,
  validateUpdatePlan,
} from "@qodex/updates";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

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
  const snapshotContent = {
    path: repository.path,
    packageJsonPath: repository.packageJsonPath,
    packageLockPath: repository.packageLockPath,
    pnpmLockPath: repository.pnpmLockPath,
    yarnLockPath: repository.yarnLockPath,
    detectedEcosystem: repository.detectedEcosystem,
  };
  return {
    path: repository.path,
    digest: computeObjectHash(snapshotContent),
    capturedAt: new Date().toISOString(),
  };
}

async function fetchUpdateCandidates(
  records: DependencyRecord[],
  registryClient: NpmRegistryClient,
  strategyConfig: StrategyConfig,
  options: UpdateOptions,
): Promise<{ candidates: UpdateCandidate[]; errors: Array<{ package: string; error: string }> }> {
  const candidates: UpdateCandidate[] = [];
  const now = new Date().toISOString();
  const errors: Array<{ package: string; error: string }> = [];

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
      const metadata = await registryClient.getPackageMetadata(record.identity.name);

      if (!metadata) {
        continue;
      }

      const availableVersions = Object.keys(metadata.versions ?? {});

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

      const currentParsed = parseSemVer(record.resolvedVersion);
      const targetParsed = parseSemVer(targetVersion);

      let rawUpdateType: UpdateStrategy = "patch";
      if (currentParsed && targetParsed) {
        if (targetParsed.major !== currentParsed.major) {
          rawUpdateType = "major";
        } else if (targetParsed.minor !== currentParsed.minor) {
          rawUpdateType = "minor";
        } else if (targetParsed.patch !== currentParsed.patch) {
          rawUpdateType = "patch";
        }
      }

      const updateType = mapStrategyToUpdateType(rawUpdateType);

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
    } catch (error) {
      errors.push({
        package: record.identity.name,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  return { candidates, errors };
}

export async function cmdUpdate(
  args: string[],
  format: OutputFormat | undefined,
  dryRun: boolean,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const options = parseUpdateArgs(args, dryRun);
  const outputFormat = options.format ?? format;
  const startTime = Date.now();

  // Validate and sanitize working directory
  let validatedStartPath: string;
  try {
    validatedStartPath = validatePath(options.startPath, {
      allowAbsolute: true,
      allowOutsideWorkspace: false,
      workspaceRoot: process.cwd(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("update failed: invalid start path", {
      operation: "update",
      cause: error instanceof Error ? error : new Error(message),
    });
    return {
      exitCode: ExitCode.ValidationError,
      output: `update failed: ${message}`,
    };
  }

  let discovery: ReturnType<typeof discoverDependencies>;
  try {
    discovery = discoverDependencies({ startPath: validatedStartPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("update failed", {
      operation: "update",
      cause: error instanceof Error ? error : new Error(message),
    });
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

  const { candidates, errors: fetchErrors } = await fetchUpdateCandidates(
    discovery.records,
    registryClient,
    strategyConfig,
    options,
  );

  if (fetchErrors.length > 0) {
    discovery.errors.push(
      ...fetchErrors.map((error) => `Failed to check updates for ${error.package}: ${error.error}`),
    );
  }

  const filteredCandidates = filterCandidates(candidates, strategyConfig);

  const plan = generateUpdatePlan(filteredCandidates, snapshot, "0.1.0", undefined);

  if (plan.updates.length === 0) {
    const reportData: UpdateReportData = {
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
      executionMeta: {
        version: "0.1.0",
        commitSha: "local",
        branch: "local",
        startTime: new Date(startTime).toISOString(),
        durationMs: Date.now() - startTime,
        mode: "update",
      },
    };
    const report = buildUpdateReport(reportData);
    const output =
      outputFormat === "json"
        ? formatJson(reportData)
        : renderCLI(report, { useColor: true, verbose: true });

    return {
      exitCode: discovery.errors.length > 0 ? ExitCode.ValidationError : ExitCode.Success,
      output,
    };
  }

  // Validate the update plan before execution
  const validation = validateUpdatePlan(plan);
  if (!validation.valid) {
    const errorMsg = `Update plan validation failed: ${validation.errors.join("; ")}`;
    const reportData: UpdateReportData = {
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
      errors: [...discovery.errors, errorMsg],
      executionMeta: {
        version: "0.1.0",
        commitSha: "local",
        branch: "local",
        startTime: new Date(startTime).toISOString(),
        durationMs: Date.now() - startTime,
        mode: "update",
      },
    };
    const report = buildUpdateReport(reportData);
    const output =
      outputFormat === "json"
        ? formatJson(reportData)
        : renderCLI(report, { useColor: true, verbose: true });
    return {
      exitCode: ExitCode.ValidationError,
      output,
    };
  }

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
        error?: string;
      }
    | undefined;

  if (!dryRun && plan.updates.length > 0) {
    const executorOptions = {
      workingDirectory: validatedStartPath,
      dryRun: false,
      frozenLockfile: false,
    };
    const result = await executeUpdatePlan(plan, executorOptions);
    executionResult = {
      success: result.success,
      appliedUpdates: result.appliedUpdates,
      failedUpdates: result.failedUpdates,
      lockfileRegenerated: result.lockfileRegenerated,
      ...(result.error !== undefined ? { error: result.error } : {}),
    };
  }

  const reportData: UpdateReportData = {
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
    ...(executionResult ? { execution: executionResult } : {}),
    executionMeta: {
      version: "0.1.0",
      commitSha: "local",
      branch: "local",
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
      mode: "update",
    },
  };

  const report = buildUpdateReport(reportData);

  const output =
    outputFormat === "json"
      ? formatJson(reportData)
      : renderCLI(report, { useColor: true, verbose: true });

  let exitCode = discovery.errors.length > 0 ? ExitCode.ValidationError : ExitCode.Success;
  if (executionResult && !executionResult.success) {
    exitCode = ExitCode.GeneralError;
  }

  return {
    exitCode,
    output,
  };
}
