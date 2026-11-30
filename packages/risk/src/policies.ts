// Risk policies, offline cache, and deprecated package analysis

import type { DependencyRecord, RiskCategory, RiskSeverity } from "@qodex/domain";
import type { AdvisoryCache, AdvisoryCacheEntry } from "./advisory";
import type { RiskAnalysisResult, RiskConfig, RiskFinding, RiskWeights } from "./risk";
import { RiskEngine, defaultRiskConfig } from "./risk";
import { parseSemVer, compareSemVer } from "@qodex/registry";

/**
 * Risk policy defines how findings are evaluated and filtered.
 */
export interface RiskPolicy {
  /** Policy identifier. */
  id: string;
  /** Human-readable name. */
  name: string;
  /** Description of what this policy covers. */
  description: string;
  /** Minimum severity to include findings. */
  minSeverity: RiskSeverity;
  /** Categories to include. */
  categories: RiskCategory[];
  /** Package patterns to include (glob patterns). */
  includePatterns?: string[];
  /** Package patterns to exclude (glob patterns). */
  excludePatterns?: string[];
  /** Whether to fail CI on findings matching this policy. */
  failOnMatch: boolean;
  /** Custom weight overrides for this policy. */
  weightOverrides?: Partial<RiskWeights>;
}

/**
 * Default risk policies.
 */
export const defaultPolicies: RiskPolicy[] = [
  {
    id: "critical-vulns",
    name: "Critical Vulnerabilities",
    description: "Fail on any critical severity vulnerability",
    minSeverity: "critical",
    categories: ["security"],
    failOnMatch: true,
  },
  {
    id: "high-vulns",
    name: "High Vulnerabilities",
    description: "Warn on high severity vulnerabilities",
    minSeverity: "high",
    categories: ["security"],
    failOnMatch: false,
  },
  {
    id: "deprecated-packages",
    name: "Deprecated Packages",
    description: "Warn on deprecated packages",
    minSeverity: "moderate",
    categories: ["package-health"],
    failOnMatch: false,
  },
  {
    id: "unmaintained-packages",
    name: "Unmaintained Packages",
    description: "Warn on packages with no updates in 2+ years",
    minSeverity: "low",
    categories: ["package-health"],
    failOnMatch: false,
  },
];

/**
 * Policy evaluator applies policies to findings.
 */
export class PolicyEvaluator {
  private policies: RiskPolicy[];

  constructor(policies: RiskPolicy[] = defaultPolicies) {
    this.policies = policies;
  }

  /**
   * Evaluates findings against policies.
   * Returns findings that match at least one policy.
   */
  evaluate(findings: RiskFinding[]): PolicyEvaluationResult {
    const matched: Array<{ finding: RiskFinding; policy: RiskPolicy }> = [];
    const unmatched: RiskFinding[] = [];

    for (const finding of findings) {
      const matchingPolicies = this.policies.filter((p) => this.matchesPolicy(finding, p));
      if (matchingPolicies.length > 0) {
        for (const policy of matchingPolicies) {
          matched.push({ finding, policy });
        }
      } else {
        unmatched.push(finding);
      }
    }

    const shouldFail = matched.some((m) => m.policy.failOnMatch);

    return {
      matched,
      unmatched,
      shouldFail,
      policiesApplied: this.policies.map((p) => p.id),
    };
  }

  private matchesPolicy(finding: RiskFinding, policy: RiskPolicy): boolean {
    // Check severity
    const severityOrder: RiskSeverity[] = ["very-low", "low", "moderate", "high", "critical"];
    const findingIdx = severityOrder.indexOf(finding.severity);
    const policyIdx = severityOrder.indexOf(policy.minSeverity);
    if (findingIdx < policyIdx) return false;

    // Check category
    if (!policy.categories.includes(finding.category)) return false;

    // Check include patterns
    if (policy.includePatterns && policy.includePatterns.length > 0) {
      const pkgName = finding.packageIdentity.name;
      const matchesInclude = policy.includePatterns.some((pattern) =>
        this.matchGlob(pattern, pkgName),
      );
      if (!matchesInclude) return false;
    }

    // Check exclude patterns
    if (policy.excludePatterns && policy.excludePatterns.length > 0) {
      const pkgName = finding.packageIdentity.name;
      const matchesExclude = policy.excludePatterns.some((pattern) =>
        this.matchGlob(pattern, pkgName),
      );
      if (matchesExclude) return false;
    }

    return true;
  }

  private matchGlob(pattern: string, str: string): boolean {
    // Simple glob matching - convert to regex with proper escaping
    // Escape special regex characters except * and ?
    const escaped = pattern
      .replace(/[.+^${}()|[\]\\]/g, "\\$&") // Escape regex special chars
      .replace(/\*/g, ".*") // * matches anything
      .replace(/\?/g, "."); // ? matches single char
    const regex = new RegExp(`^${escaped}$`);
    return regex.test(str);
  }

  /**
   * Adds a custom policy.
   */
  addPolicy(policy: RiskPolicy): void {
    this.policies.push(policy);
  }

  /**
   * Removes a policy by ID.
   */
  removePolicy(id: string): void {
    this.policies = this.policies.filter((p) => p.id !== id);
  }

  /**
   * Gets all policies.
   */
  getPolicies(): RiskPolicy[] {
    return [...this.policies];
  }
}

/**
 * Result of policy evaluation.
 */
export interface PolicyEvaluationResult {
  /** Findings that matched at least one policy. */
  matched: Array<{ finding: RiskFinding; policy: RiskPolicy }>;
  /** Findings that didn't match any policy. */
  unmatched: RiskFinding[];
  /** Whether any matching policy has failOnMatch=true. */
  shouldFail: boolean;
  /** IDs of policies that were applied. */
  policiesApplied: string[];
}

/**
 * In-memory advisory cache implementation.
 */
export class MemoryAdvisoryCache implements AdvisoryCache {
  private store = new Map<string, AdvisoryCacheEntry>();
  private maxSize: number;
  private ttlMs: number;

  constructor(maxSize = 10000, ttlHours = 24) {
    this.maxSize = maxSize;
    this.ttlMs = ttlHours * 60 * 60 * 1000;
  }

  get(key: string): AdvisoryCacheEntry | undefined {
    const entry = this.store.get(key);
    if (!entry) return undefined;

    // Check TTL
    const age = Date.now() - new Date(entry.fetchedAt).getTime();
    if (age > this.ttlMs) {
      this.store.delete(key);
      return undefined;
    }

    return entry;
  }

  set(key: string, entry: AdvisoryCacheEntry): void {
    // Evict oldest if at capacity
    if (this.store.size >= this.maxSize) {
      const firstKey = this.store.keys().next().value;
      if (firstKey) this.store.delete(firstKey);
    }

    this.store.set(key, entry);
  }

  delete(key: string): void {
    this.store.delete(key);
  }

  clear(): void {
    this.store.clear();
  }

  /** Returns cache statistics. */
  stats(): { size: number; maxSize: number; hitRate: number } {
    return {
      size: this.store.size,
      maxSize: this.maxSize,
      hitRate: 0, // Would need to track hits/misses
    };
  }
}

/**
 * File-based advisory cache for persistence across runs.
 */
export class FileAdvisoryCache implements AdvisoryCache {
  private memoryCache = new MemoryAdvisoryCache();

  get(key: string): AdvisoryCacheEntry | undefined {
    return this.memoryCache.get(key);
  }

  set(key: string, entry: AdvisoryCacheEntry): void {
    this.memoryCache.set(key, entry);
    // In a real implementation, this would write to disk
  }

  delete(key: string): void {
    this.memoryCache.delete(key);
  }

  clear(): void {
    this.memoryCache.clear();
  }

  /** Loads cache from disk. */
  async load(): Promise<void> {
    // Implementation would read from cacheDir
  }

  /** Saves cache to disk. */
  async save(): Promise<void> {
    // Implementation would write to cacheDir
  }
}

/**
 * Deprecated package analyzer.
 */
export class DeprecatedPackageAnalyzer {
  private deprecatedPackages = new Map<string, DeprecatedPackageInfo>();

  /**
   * Adds a known deprecated package.
   */
  addDeprecated(info: DeprecatedPackageInfo): void {
    this.deprecatedPackages.set(info.name.toLowerCase(), info);
  }

  /**
   * Checks if a package is deprecated.
   */
  check(record: DependencyRecord): DeprecatedCheckResult | null {
    const info = this.deprecatedPackages.get(record.identity.name.toLowerCase());
    if (!info) return null;

    const isDeprecatedVersion = info.versions
      ? info.versions.some((v) => this.versionMatches(record.resolvedVersion ?? "", v))
      : true;

    if (!isDeprecatedVersion) return null;

    const result: DeprecatedCheckResult = {
      packageName: record.identity.name,
      deprecatedVersion: info.versions?.join(", ") ?? "all",
      message: info.message,
    };
    if (info.alternative !== undefined) result.alternative = info.alternative;
    if (info.deprecatedDate !== undefined) result.deprecatedDate = info.deprecatedDate;
    return result;
  }

  /**
   * Creates a risk finding for a deprecated package.
   */
  createFinding(
    record: DependencyRecord,
    checkResult: DeprecatedCheckResult,
    repositorySnapshot: string,
  ): RiskFinding {
    return {
      findingId: `deprecated-${record.identity.name}`,
      category: "package-health",
      severity: "moderate",
      score: 40,
      confidence: "confirmed",
      packageIdentity: record.identity,
      evidence: [
        {
          evidenceId: `ev-deprecated-${record.identity.name}`,
          evidenceType: "deprecation_notice",
          source: "npm",
          sourceReference: `https://www.npmjs.com/package/${record.identity.name}`,
          repositorySnapshot,
          observedAt: new Date().toISOString(),
          contentDigest: "",
          excerpt: checkResult.message,
          metadata: {
            deprecatedVersion: checkResult.deprecatedVersion,
            alternative: checkResult.alternative,
            deprecatedDate: checkResult.deprecatedDate,
          },
        },
      ],
      sources: ["npm-deprecation"],
      affectedFiles: [],
      recommendation: checkResult.alternative
        ? `Migrate from ${record.identity.name} to ${checkResult.alternative}. ${checkResult.message}`
        : `Package ${record.identity.name} is deprecated: ${checkResult.message}. Consider alternatives.`,
      ruleId: "deprecated-package",
    };
  }

  private versionMatches(version: string, pattern: string): boolean {
    if (pattern === "*" || pattern === "all") return true;

    // Handle version ranges using semver comparison
    if (
      pattern.startsWith("<=") ||
      pattern.startsWith(">=") ||
      pattern.startsWith("<") ||
      pattern.startsWith(">")
    ) {
      const parsedVersion = parseSemVer(version);
      if (!parsedVersion) return false;

      // Parse the pattern to extract operator and target version
      let operator: string;
      let targetVersionStr: string;

      if (pattern.startsWith("<=")) {
        operator = "<=";
        targetVersionStr = pattern.slice(2);
      } else if (pattern.startsWith(">=")) {
        operator = ">=";
        targetVersionStr = pattern.slice(2);
      } else if (pattern.startsWith("<")) {
        operator = "<";
        targetVersionStr = pattern.slice(1);
      } else if (pattern.startsWith(">")) {
        operator = ">";
        targetVersionStr = pattern.slice(1);
      } else {
        return false;
      }

      const parsedTarget = parseSemVer(targetVersionStr);
      if (!parsedTarget) return false;

      const cmp = compareSemVer(parsedVersion, parsedTarget);

      switch (operator) {
        case "<=":
          return cmp <= 0;
        case ">=":
          return cmp >= 0;
        case "<":
          return cmp < 0;
        case ">":
          return cmp > 0;
        default:
          return false;
      }
    }

    // Exact version match
    return version === pattern;
  }
}

/**
 * Information about a deprecated package.
 */
export interface DeprecatedPackageInfo {
  name: string;
  versions?: string[];
  message: string;
  alternative?: string;
  deprecatedDate?: string;
}

/**
 * Result of a deprecation check.
 */
export interface DeprecatedCheckResult {
  packageName: string;
  deprecatedVersion: string;
  message: string;
  alternative?: string;
  deprecatedDate?: string;
}

/**
 * Unmaintained package analyzer.
 */
export class UnmaintainedPackageAnalyzer {
  private readonly unmaintainedThresholdDays = 730; // 2 years

  /**
   * Checks if a package appears unmaintained based on version age.
   */
  check(record: DependencyRecord, latestVersionDate?: string): UnmaintainedCheckResult | null {
    if (!latestVersionDate) return null;

    const latestDate = new Date(latestVersionDate);
    const now = new Date();
    const daysSinceUpdate = Math.floor(
      (now.getTime() - latestDate.getTime()) / (1000 * 60 * 60 * 24),
    );

    if (daysSinceUpdate < this.unmaintainedThresholdDays) return null;

    return {
      packageName: record.identity.name,
      currentVersion: record.resolvedVersion ?? "unknown",
      lastReleaseDate: latestVersionDate,
      daysSinceUpdate,
    };
  }

  /**
   * Creates a risk finding for an unmaintained package.
   */
  createFinding(
    record: DependencyRecord,
    checkResult: UnmaintainedCheckResult,
    repositorySnapshot: string,
  ): RiskFinding {
    return {
      findingId: `unmaintained-${record.identity.name}`,
      category: "package-health",
      severity: checkResult.daysSinceUpdate > 1460 ? "moderate" : "low", // 4 years = moderate
      score: checkResult.daysSinceUpdate > 1460 ? 35 : 20,
      confidence: "medium_confidence",
      packageIdentity: record.identity,
      evidence: [
        {
          evidenceId: `ev-unmaintained-${record.identity.name}`,
          evidenceType: "maintenance_status",
          source: "registry",
          sourceReference: `https://www.npmjs.com/package/${record.identity.name}`,
          repositorySnapshot,
          observedAt: new Date().toISOString(),
          contentDigest: "",
          excerpt: `Last release was ${checkResult.daysSinceUpdate} days ago (${checkResult.lastReleaseDate})`,
          metadata: {
            lastReleaseDate: checkResult.lastReleaseDate,
            daysSinceUpdate: checkResult.daysSinceUpdate,
            currentVersion: checkResult.currentVersion,
          },
        },
      ],
      sources: ["registry-metadata"],
      affectedFiles: [],
      recommendation: `Package ${record.identity.name} has not been updated in ${checkResult.daysSinceUpdate} days. Consider evaluating alternatives or forking.`,
      ruleId: "unmaintained-package",
    };
  }
}

/**
 * Result of an unmaintained check.
 */
export interface UnmaintainedCheckResult {
  packageName: string;
  currentVersion: string;
  lastReleaseDate: string;
  daysSinceUpdate: number;
}

/**
 * Enhanced risk engine with policy support.
 */
export interface EnhancedRiskConfig extends RiskConfig {
  policies: RiskPolicy[];
  deprecatedAnalyzer?: DeprecatedPackageAnalyzer;
  unmaintainedAnalyzer?: UnmaintainedPackageAnalyzer;
  cache?: AdvisoryCache;
}

export function defaultEnhancedRiskConfig(): EnhancedRiskConfig {
  return {
    ...defaultRiskConfig(),
    policies: defaultPolicies,
    deprecatedAnalyzer: new DeprecatedPackageAnalyzer(),
    unmaintainedAnalyzer: new UnmaintainedPackageAnalyzer(),
    cache: new MemoryAdvisoryCache(),
  };
}

/**
 * Enhanced risk engine with policies and additional analyzers.
 */
export class EnhancedRiskEngine {
  private config: EnhancedRiskConfig;
  private policyEvaluator: PolicyEvaluator;
  private riskEngine: RiskEngine;

  constructor(config: EnhancedRiskConfig = defaultEnhancedRiskConfig()) {
    this.config = config;
    this.policyEvaluator = new PolicyEvaluator(config.policies);
    this.riskEngine = new RiskEngine(config);
  }

  /**
   * Analyzes with full policy evaluation.
   */
  async analyzeWithPolicies(
    records: DependencyRecord[],
    repositorySnapshot: string,
    repositorySnapshotData: unknown, // RepositorySnapshot
  ): Promise<{
    baseResult: RiskAnalysisResult;
    policyResult: PolicyEvaluationResult;
    allFindings: RiskFinding[];
  }> {
    void repositorySnapshotData;
    // Call the base risk engine to get vulnerability findings
    const baseResult = await this.riskEngine.analyze(records, repositorySnapshotData as any);

    const policyResult = this.policyEvaluator.evaluate(baseResult.findings);
    const allFindings = [...baseResult.findings];

    // Add deprecation findings
    if (this.config.deprecatedAnalyzer) {
      for (const record of records) {
        const check = this.config.deprecatedAnalyzer.check(record);
        if (check) {
          allFindings.push(
            this.config.deprecatedAnalyzer.createFinding(record, check, repositorySnapshot),
          );
        }
      }
    }

    // Add unmaintained findings
    if (this.config.unmaintainedAnalyzer) {
      for (const record of records) {
        // Would need latest version date from registry
        const check = this.config.unmaintainedAnalyzer.check(record, undefined);
        if (check) {
          allFindings.push(
            this.config.unmaintainedAnalyzer.createFinding(record, check, repositorySnapshot),
          );
        }
      }
    }

    return { baseResult, policyResult, allFindings };
  }
}
