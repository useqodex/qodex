// ---------------------------------------------------------------------------
// Update strategies and candidate filtering
// ---------------------------------------------------------------------------

import type { UpdateCandidate, UpdateType } from "@qodex/domain";
import { maxSatisfying } from "@qodex/version-intelligence";

/**
 * Supported update strategies.
 */
export type UpdateStrategy =
  | "patch"
  | "minor"
  | "major"
  | "security"
  | "latest"
  | "package"
  | "all";

/**
 * Strategy-specific configuration.
 */
export interface StrategyConfig {
  strategy: UpdateStrategy;
  targetPackage?: string;
  targetVersion?: string;
  includePrereleases: boolean;
  excludeDeprecated: boolean;
  excludePackages: string[];
}

/**
 * Default strategy configuration.
 */
export function defaultStrategyConfig(): StrategyConfig {
  return {
    strategy: "patch",
    includePrereleases: false,
    excludeDeprecated: true,
    excludePackages: [],
  };
}

/**
 * Determines the update type for a candidate based on the strategy and
 * the current vs target version.
 */
export function determineUpdateType(currentVersion: string, targetVersion: string): UpdateType {
  const current = parseVersionParts(currentVersion);
  const target = parseVersionParts(targetVersion);

  if (current.major !== target.major) {
    return "major";
  }
  if (current.minor !== target.minor) {
    return "minor";
  }
  if (current.patch !== target.patch) {
    return "patch";
  }
  return "patch";
}

function parseVersionParts(version: string): {
  major: number;
  minor: number;
  patch: number;
} {
  const match = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
  if (!match) {
    return { major: 0, minor: 0, patch: 0 };
  }
  return {
    major: parseInt(match[1] ?? "0", 10),
    minor: parseInt(match[2] ?? "0", 10),
    patch: parseInt(match[3] ?? "0", 10),
  };
}

/**
 * Determines the target version for a package based on the update strategy
 * and available versions.
 */
export function resolveTargetVersion(
  currentVersion: string,
  availableVersions: string[],
  strategy: UpdateStrategy,
  explicitTarget?: string,
): string | undefined {
  // Explicit target version takes precedence
  if (explicitTarget && availableVersions.includes(explicitTarget)) {
    return explicitTarget;
  }

  if (!currentVersion) {
    return undefined;
  }

  // Exclude the current version - you don't "update" to what you already have
  const candidateVersions = availableVersions.filter((v) => v !== currentVersion);
  const stableVersions = candidateVersions.filter((v) => !isPrereleaseVersion(v));

  switch (strategy) {
    case "patch":
      return maxSatisfying(stableVersions, `^${currentVersion}`);
    case "minor": {
      const parts = currentVersion.split(".");
      const major = parts[0] ?? "0";
      const minor = parts[1] ?? "0";
      return maxSatisfying(stableVersions, `${major}.${minor}.x`);
    }
    case "major": {
      const parts = currentVersion.split(".");
      const nextMajor = parseInt(parts[0] ?? "0", 10) + 1;
      return maxSatisfying(stableVersions, `${nextMajor}.x`);
    }
    case "latest":
      return stableVersions.length > 0 ? stableVersions[stableVersions.length - 1] : undefined;
    case "security":
      return maxSatisfying(stableVersions, `^${currentVersion}`);
    case "package":
      return explicitTarget;
    case "all":
      return maxSatisfying(stableVersions, `^${currentVersion}`);
    default:
      return maxSatisfying(stableVersions, `^${currentVersion}`);
  }
}

function isPrereleaseVersion(version: string): boolean {
  return version.includes("-");
}

/**
 * Filters update candidates based on strategy, eligibility, and exclusions.
 * Returns candidates that are eligible for update under the given strategy.
 */
export function filterCandidates(
  candidates: UpdateCandidate[],
  config: StrategyConfig,
): UpdateCandidate[] {
  return candidates.filter((candidate) => {
    // Skip excluded packages
    if (config.excludePackages.includes(candidate.packageIdentity.name)) {
      return false;
    }

    // Skip blocked packages
    if (candidate.eligibility === "blocked") {
      return false;
    }

    // Skip excluded versions if configured
    if (config.excludeDeprecated && candidate.releaseMetadata.deprecated) {
      return false;
    }

    // Skip prereleases unless explicitly included
    if (config.includePrereleases === false && isPrereleaseVersion(candidate.targetVersion)) {
      return false;
    }

    // Strategy-specific filtering
    if (config.strategy === "package" && config.targetPackage) {
      return candidate.packageIdentity.name === config.targetPackage;
    }

    return true;
  });
}

/**
 * Determines whether a candidate requires approval based on its update type
 * and risk.
 */
export function requiresApproval(candidate: UpdateCandidate): boolean {
  // Major updates always require approval
  if (candidate.updateType === "major") {
    return true;
  }

  // Security updates may require approval based on config
  if (candidate.updateType === "security") {
    return true;
  }

  return false;
}
