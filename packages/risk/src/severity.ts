// Severity normalization and changelog/breaking-change analysis

import type { SeverityRating } from "./advisory";

/**
 * Normalized severity levels across all providers.
 */
export type NormalizedSeverity = "critical" | "high" | "moderate" | "low" | "none";

const cvssV3Thresholds = [
  { min: 9.0, max: 10.0, level: "critical" as NormalizedSeverity },
  { min: 7.0, max: 8.9, level: "high" as NormalizedSeverity },
  { min: 4.0, max: 6.9, level: "moderate" as NormalizedSeverity },
  { min: 0.1, max: 3.9, level: "low" as NormalizedSeverity },
  { min: 0.0, max: 0.0, level: "none" as NormalizedSeverity },
];

const cvssV4Thresholds = [
  { min: 9.0, max: 10.0, level: "critical" as NormalizedSeverity },
  { min: 7.0, max: 8.9, level: "high" as NormalizedSeverity },
  { min: 4.0, max: 6.9, level: "moderate" as NormalizedSeverity },
  { min: 0.1, max: 3.9, level: "low" as NormalizedSeverity },
  { min: 0.0, max: 0.0, level: "none" as NormalizedSeverity },
];

const githubThresholds = {
  CRITICAL: "critical",
  HIGH: "high",
  MODERATE: "moderate",
  LOW: "low",
} as const;

const nvdThresholds = {
  CRITICAL: "critical",
  HIGH: "high",
  MEDIUM: "moderate",
  LOW: "low",
  NONE: "none",
} as const;

/**
 * Normalizes an array of severity ratings to the highest level.
 */
export function normalizeSeverity(ratings: SeverityRating[]): NormalizedSeverity {
  if (ratings.length === 0) return "none";

  let maxLevel: NormalizedSeverity = "none";

  for (const rating of ratings) {
    const level = normalizeSingle(rating);
    if (compareSeverity(level, maxLevel) > 0) {
      maxLevel = level;
    }
  }

  return maxLevel;
}

function normalizeSingle(rating: SeverityRating): NormalizedSeverity {
  const system = rating.system.toUpperCase();

  // CVSS v3.x
  if (system === "CVSS_V3" || system === "CVSS_V3.1" || system.startsWith("CVSS_V3")) {
    if (rating.score !== undefined) {
      return lookupThreshold(rating.score, cvssV3Thresholds);
    }
    if (rating.label) {
      return normalizeLabel(rating.label);
    }
  }

  // CVSS v4.x
  if (system === "CVSS_V4" || system === "CVSS_V4.0" || system.startsWith("CVSS_V4")) {
    if (rating.score !== undefined) {
      return lookupThreshold(rating.score, cvssV4Thresholds);
    }
    if (rating.label) {
      return normalizeLabel(rating.label);
    }
  }

  // GitHub severity
  if (system === "GITHUB" || system === "GITHUB_SECURITY_ADVISORY") {
    if (rating.label) {
      return githubThresholds[rating.label as keyof typeof githubThresholds] ?? "none";
    }
  }

  // NVD severity
  if (system === "NVD" || system === "NVD_CVSS_V3" || system === "NVD_CVSS_V2") {
    if (rating.label) {
      return nvdThresholds[rating.label as keyof typeof nvdThresholds] ?? "none";
    }
  }

  // Generic label-based normalization
  if (rating.label) {
    return normalizeLabel(rating.label);
  }

  // Fallback to score if available
  if (rating.score !== undefined) {
    return lookupThreshold(rating.score, cvssV3Thresholds);
  }

  return "none";
}

function normalizeLabel(label: string): NormalizedSeverity {
  const upper = label.toUpperCase();
  if (upper === "CRITICAL") return "critical";
  if (upper === "HIGH") return "high";
  if (upper === "MEDIUM" || upper === "MODERATE") return "moderate";
  if (upper === "LOW") return "low";
  if (upper === "NONE" || upper === "NEGLIGIBLE") return "none";
  return "none";
}

function lookupThreshold(
  score: number,
  thresholds: Array<{ min: number; max: number; level: NormalizedSeverity }>,
): NormalizedSeverity {
  for (const t of thresholds) {
    if (score >= t.min && score <= t.max) {
      return t.level;
    }
  }
  return "none";
}

function compareSeverity(a: NormalizedSeverity, b: NormalizedSeverity): number {
  const order: NormalizedSeverity[] = ["none", "low", "moderate", "high", "critical"];
  return order.indexOf(a) - order.indexOf(b);
}

/**
 * Changelog metadata for a version.
 */
export interface ChangelogMetadata {
  version: string;
  releaseDate: string;
  changes: ChangelogEntry[];
  breakingChanges: BreakingChangeSignal[];
  deprecations: DeprecationSignal[];
  securityFixes: SecurityFixSignal[];
}

/**
 * A single changelog entry.
 */
export interface ChangelogEntry {
  type: "added" | "changed" | "deprecated" | "removed" | "fixed" | "security";
  description: string;
  scope?: string;
  commitHash?: string;
  prNumber?: number;
}

/**
 * Signal indicating a breaking change.
 */
export interface BreakingChangeSignal {
  type:
    | "api_removal"
    | "signature_change"
    | "behavior_change"
    | "config_change"
    | "dependency_change";
  description: string;
  affectedSymbols?: string[];
  migrationHint?: string;
  severity: "major" | "minor" | "patch";
}

/**
 * Signal indicating a deprecation.
 */
export interface DeprecationSignal {
  symbol: string;
  message: string;
  sinceVersion: string;
  removalVersion?: string;
  alternative?: string;
}

/**
 * Signal indicating a security fix.
 */
export interface SecurityFixSignal {
  cveIds: string[];
  ghsaIds: string[];
  description: string;
  fixedInVersion: string;
  severity: NormalizedSeverity;
}

/**
 * Changelog fetcher interface.
 */
export interface ChangelogFetcher {
  fetch(packageName: string, version: string, ecosystem: string): Promise<ChangelogMetadata | null>;
}

/**
 * GitHub releases fetcher for changelog data.
 */
export class GitHubChangelogFetcher implements ChangelogFetcher {
  async fetch(
    packageName: string,
    version: string,
    ecosystem: string,
  ): Promise<ChangelogMetadata | null> {
    void packageName;
    void version;
    void ecosystem;
    // This would fetch from GitHub releases API
    // For now, return null as we don't have GitHub token configured
    return null;
  }
}

/**
 * Analyzes changelog entries for breaking change signals.
 */
export function analyzeBreakingChanges(metadata: ChangelogMetadata): BreakingChangeSignal[] {
  const signals: BreakingChangeSignal[] = [];

  for (const entry of metadata.changes) {
    if (entry.type === "removed") {
      signals.push({
        type: "api_removal",
        description: entry.description,
        severity: "major",
      });
    } else if (entry.type === "changed") {
      // Check for known breaking change patterns
      const lower = entry.description.toLowerCase();
      if (
        lower.includes("breaking") ||
        lower.includes("incompatible") ||
        lower.includes("signature") ||
        lower.includes("rename") ||
        lower.includes("remove")
      ) {
        signals.push({
          type: "signature_change",
          description: entry.description,
          severity: assessSeverity(entry.description),
        });
      }
    }
  }

  return signals;
}

/**
 * Analyzes changelog for deprecation signals.
 */
export function analyzeDeprecations(metadata: ChangelogMetadata): DeprecationSignal[] {
  const signals: DeprecationSignal[] = [];

  for (const entry of metadata.changes) {
    if (entry.type === "deprecated") {
      // Parse deprecation message for details
      const match = entry.description.match(/deprecat(?:ed|ion).*?([a-zA-Z_$][\w$.]*)/i);
      const symbol = match?.[1] ?? entry.description;

      signals.push({
        symbol,
        message: entry.description,
        sinceVersion: metadata.version,
      });
    }
  }

  return signals;
}

/**
 * Analyzes changelog for security fix signals.
 */
export function analyzeSecurityFixes(metadata: ChangelogMetadata): SecurityFixSignal[] {
  const signals: SecurityFixSignal[] = [];

  for (const entry of metadata.changes) {
    if (entry.type === "security" || entry.type === "fixed") {
      const cveMatches = entry.description.match(/CVE-\d{4}-\d+/g) ?? [];
      const ghsaMatches = entry.description.match(/GHSA-[a-z0-9-]+/g) ?? [];

      if (cveMatches.length > 0 || ghsaMatches.length > 0) {
        signals.push({
          cveIds: cveMatches,
          ghsaIds: ghsaMatches,
          description: entry.description,
          fixedInVersion: metadata.version,
          severity: inferSeverity(entry.description),
        });
      }
    }
  }

  return signals;
}

function assessSeverity(description: string): "major" | "minor" | "patch" {
  const lower = description.toLowerCase();
  if (lower.includes("major") || lower.includes("breaking") || lower.includes("incompatible")) {
    return "major";
  }
  if (lower.includes("deprecat")) {
    return "minor";
  }
  return "patch";
}

function inferSeverity(description: string): NormalizedSeverity {
  const lower = description.toLowerCase();
  if (lower.includes("critical") || lower.includes("rce") || lower.includes("remote code")) {
    return "critical";
  }
  if (lower.includes("high") || lower.includes("sql injection") || lower.includes("xss")) {
    return "high";
  }
  if (lower.includes("moderate") || lower.includes("medium") || lower.includes("dos")) {
    return "moderate";
  }
  return "low";
}

/**
 * Breaking change detector for version upgrades.
 */
export async function detectBreakingChanges(
  packageName: string,
  fromVersion: string,
  toVersion: string,
  ecosystem: string,
  fetcher: ChangelogFetcher,
): Promise<BreakingChangeSignal[]> {
  void fromVersion;
  const signals: BreakingChangeSignal[] = [];

  // Fetch changelogs for versions in range
  // In practice, this would fetch all versions between from and to
  const toMetadata = await fetcher.fetch(packageName, toVersion, ecosystem);
  if (toMetadata) {
    signals.push(...analyzeBreakingChanges(toMetadata));
  }

  return signals;
}
