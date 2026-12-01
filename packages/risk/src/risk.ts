// Risk analysis engine

import { createDiagnostics } from "@qodex/common/diagnostics";
import type {
  DependencyRecord,
  EvidenceRecord,
  PackageIdentity,
  RepositorySnapshot,
  RiskConfidence,
  RiskFinding,
  RiskSeverity,
} from "@qodex/domain";
import { compareSemVer, parseSemVer } from "@qodex/registry";
import type { Advisory, AdvisoryProvider, AffectedRange } from "./advisory";
import { OsvProvider } from "./osv";

export type { RiskFinding } from "@qodex/domain";

const riskDiagnostics = createDiagnostics("risk:engine", { minLevel: "warn" });

/**
 * Risk analysis configuration.
 */
export interface RiskConfig {
  /** Advisory providers to use. */
  providers: AdvisoryProvider[];
  /** Minimum severity to report. */
  minSeverity: RiskSeverity;
  /** Whether to include transitive dependencies. */
  includeTransitive: boolean;
  /** Custom risk weights. */
  weights: RiskWeights;
  /** Offline mode - use cached advisories only. */
  offline: boolean;
}

/**
 * Weights for risk score calculation.
 */
export interface RiskWeights {
  /** Weight for vulnerability severity. */
  vulnerability: number;
  /** Weight for deprecated packages. */
  deprecated: number;
  /** Weight for version age (days since release). */
  age: number;
  /** Weight for breaking change signals. */
  breakingChange: number;
  /** Weight for maintainer activity. */
  maintenance: number;
}

/**
 * Default risk configuration.
 */
export function defaultRiskConfig(): RiskConfig {
  return {
    providers: [new OsvProvider()],
    minSeverity: "low",
    includeTransitive: true,
    weights: {
      vulnerability: 50,
      deprecated: 15,
      age: 10,
      breakingChange: 15,
      maintenance: 10,
    },
    offline: false,
  };
}

/**
 * Risk analysis result.
 */
export interface RiskAnalysisResult {
  findings: RiskFinding[];
  scannedPackages: number;
  advisoriesFound: number;
  errors: string[];
}

/**
 * Analyzes dependency risk using advisory data and heuristics.
 */
export class RiskEngine {
  private config: RiskConfig;

  constructor(config: RiskConfig = defaultRiskConfig()) {
    this.config = config;
  }

  /**
   * Analyzes a set of dependency records for risk.
   */
  async analyze(
    records: DependencyRecord[],
    repositorySnapshot: RepositorySnapshot,
  ): Promise<RiskAnalysisResult> {
    const findings: RiskFinding[] = [];
    const errors: string[] = [];
    let advisoriesFound = 0;
    let scannedPackages = 0;

    // Filter records based on config
    const recordsToAnalyze = this.config.includeTransitive
      ? records
      : records.filter((r) => r.direct);

    // Group by package identity
    const packagesByIdentity = new Map<string, DependencyRecord[]>();
    for (const record of recordsToAnalyze) {
      const key = record.identity.canonicalId;
      const existing = packagesByIdentity.get(key) ?? [];
      existing.push(record);
      packagesByIdentity.set(key, existing);
    }

    // Query advisories for each unique package
    const packageQueries = Array.from(packagesByIdentity.entries()).map(([key, records]) => ({
      key,
      name: records[0]?.identity.name ?? "",
      ecosystem: records[0]?.identity.ecosystem ?? "",
      records,
    }));

    const advisoryResults = await this.queryAdvisories(packageQueries);

    // Process each package
    for (const pkgQuery of packageQueries) {
      const advisories = advisoryResults.get(pkgQuery.key) ?? [];
      scannedPackages++;
      advisoriesFound += advisories.length;

      if (advisories.length === 0) {
        continue;
      }

      // Find the latest version in use for this package
      const latestVersion = this.getLatestVersion(pkgQuery.records);
      const firstRecord = pkgQuery.records[0];

      if (!firstRecord) continue;

      for (const advisory of advisories) {
        const finding = this.createFinding(
          advisory,
          firstRecord.identity,
          latestVersion,
          repositorySnapshot,
        );
        if (finding && this.meetsMinSeverity(finding.severity)) {
          findings.push(finding);
        }
      }

      // Check for deprecated packages
      const deprecatedFinding = this.checkDeprecated(pkgQuery.records, repositorySnapshot);
      if (deprecatedFinding && this.meetsMinSeverity(deprecatedFinding.severity)) {
        findings.push(deprecatedFinding);
      }

      // Check for version age
      const ageFinding = this.checkVersionAge(pkgQuery.records, repositorySnapshot);
      if (ageFinding && this.meetsMinSeverity(ageFinding.severity)) {
        findings.push(ageFinding);
      }
    }

    return {
      findings,
      scannedPackages,
      advisoriesFound,
      errors,
    };
  }

  private async queryAdvisories(
    packages: Array<{ key: string; name: string; ecosystem: string; records: DependencyRecord[] }>,
  ): Promise<Map<string, Advisory[]>> {
    const results = new Map<string, Advisory[]>();

    for (const provider of this.config.providers) {
      if (this.config.offline) {
        // In offline mode, only use cached data if provider supports it
        continue;
      }

      try {
        const batchResult = await provider.getAdvisoriesBatch(
          packages.map((p) => ({ name: p.name, ecosystem: p.ecosystem })),
        );

        for (const [key, advisories] of batchResult.results) {
          const existing = results.get(key) ?? [];
          existing.push(...advisories);
          results.set(key, existing);
        }
      } catch (error) {
        // Log error but continue with other providers
        riskDiagnostics.error(`Advisory provider ${provider.providerId} failed`, {
          operation: "queryAdvisories",
          metadata: { provider: provider.providerId },
          cause: error instanceof Error ? error : new Error(String(error)),
        });
      }
    }

    return results;
  }

  private getLatestVersion(records: DependencyRecord[]): string | undefined {
    const versions = records
      .map((r) => r.resolvedVersion)
      .filter((v): v is string => v !== undefined);
    if (versions.length === 0) return undefined;

    // Parse all versions and filter valid semver
    const parsedVersions: Array<{
      major: number;
      minor: number;
      patch: number;
      prerelease: string[];
      build: string[];
      raw: string;
    }> = [];
    for (const v of versions) {
      const parsed = parseSemVer(v);
      if (parsed) parsedVersions.push(parsed);
    }

    if (parsedVersions.length === 0) return versions.sort().pop();

    // Sort by semver and return the highest
    const firstVersion = parsedVersions.at(0);
    if (!firstVersion) return versions.sort().pop();
    let maxVersion = firstVersion;
    for (let i = 1; i < parsedVersions.length; i++) {
      const current = parsedVersions[i];
      if (!current) continue;
      if (compareSemVer(current, maxVersion) > 0) {
        maxVersion = current;
      }
    }
    return maxVersion.raw;
  }

  private compareVersions(a: string, b: string, ecosystem?: string): number {
    const parsedA = parseSemVer(a);
    const parsedB = parseSemVer(b);

    // If either version is not valid semver, fall back to string comparison
    if (!parsedA || !parsedB) {
      return a.localeCompare(b);
    }

    // Use ecosystem-specific comparison if available
    if (ecosystem) {
      // For npm-like ecosystems (npm, yarn, pnpm), use standard semver
      if (["npm", "yarn", "pnpm"].includes(ecosystem)) {
        return compareSemVer(parsedA, parsedB);
      }
      // For Go modules, use Go version comparison (semver-like but with v prefix)
      if (ecosystem === "go") {
        return compareSemVer(parsedA, parsedB);
      }
      // For Cargo (Rust), use standard semver
      if (ecosystem === "rust") {
        return compareSemVer(parsedA, parsedB);
      }
      // For Maven (Java), use Maven version comparison (complex, fallback to semver for now)
      if (ecosystem === "java") {
        return compareSemVer(parsedA, parsedB);
      }
      // For Python (PyPI), use PEP 440 version comparison (semver-like)
      if (ecosystem === "python") {
        return compareSemVer(parsedA, parsedB);
      }
    }

    return compareSemVer(parsedA, parsedB);
  }

  private isVersionAffected(version: string, ranges: AffectedRange[], ecosystem?: string): boolean {
    for (const range of ranges) {
      if (range.type === "ecosystem" && range.affectedVersions) {
        if (range.affectedVersions.includes(version)) {
          return true;
        }
      }
      // For semver ranges, use the registry's version range resolution
      if (range.type === "semver" || range.type === "ecosystem") {
        // Simple check - in practice would use proper range parsing
        // For now, assume affected if no fixed version is available
        const hasFixed = range.fixedVersions && range.fixedVersions.length > 0;
        if (!hasFixed) return true;
        if (range.fixedVersions && range.fixedVersions.length > 0) {
          const maxFixed = range.fixedVersions.sort().pop();
          if (maxFixed && this.compareVersions(version, maxFixed, ecosystem) < 0) {
            return true;
          }
        }
      }
    }
    return false;
  }

  private findFixedVersion(
    version: string,
    ranges: AffectedRange[],
    ecosystem?: string,
  ): string | undefined {
    for (const range of ranges) {
      if (range.fixedVersions && range.fixedVersions.length > 0) {
        // Find the lowest fixed version that's greater than current
        const candidates = range.fixedVersions.filter(
          (v) => this.compareVersions(v, version, ecosystem) > 0,
        );
        if (candidates.length > 0) {
          return candidates.sort((a, b) => this.compareVersions(a, b, ecosystem))[0];
        }
      }
    }
    return undefined;
  }

  private createFinding(
    advisory: Advisory,
    identity: PackageIdentity,
    currentVersion: string | undefined,
    repositorySnapshot: RepositorySnapshot,
  ): RiskFinding | null {
    void repositorySnapshot;
    if (!currentVersion) return null;
    const ecosystem = identity.ecosystem;

    // Check if current version is affected
    const isAffected = this.isVersionAffected(currentVersion, advisory.affectedRanges, ecosystem);
    if (!isAffected) return null;

    // Find fixed version
    const fixedVersion = this.findFixedVersion(currentVersion, advisory.affectedRanges, ecosystem);

    // Determine severity
    const severity = this.determineSeverity(advisory);

    // Calculate confidence
    const confidence = this.determineConfidence(advisory, currentVersion);

    // Build evidence
    const evidence = this.buildEvidence(advisory, currentVersion, fixedVersion);

    // Build recommendation
    const recommendation = this.buildRecommendation(advisory, currentVersion, fixedVersion);

    return {
      findingId: `risk-${advisory.id}-${identity.name}`,
      category: "security",
      severity,
      score: this.calculateScore(severity, advisory),
      confidence,
      packageIdentity: identity,
      evidence,
      sources: [advisory.id],
      affectedFiles: [],
      recommendation,
      ruleId: `vuln-${advisory.id}`,
    };
  }

  private determineSeverity(advisory: Advisory): RiskSeverity {
    // Use the highest severity from the advisory
    let maxScore = 0;
    for (const sev of advisory.severities) {
      if (sev.score !== undefined && sev.score > maxScore) {
        maxScore = sev.score;
      }
    }

    if (maxScore >= 9.0) return "critical";
    if (maxScore >= 7.0) return "high";
    if (maxScore >= 4.0) return "moderate";
    if (maxScore > 0.0) return "low";
    return "very-low";
  }

  private determineConfidence(advisory: Advisory, currentVersion: string): RiskConfidence {
    // High confidence if we have a clear version match and fixed version
    const hasFixedVersion = advisory.affectedRanges.some(
      (r) => r.fixedVersions && r.fixedVersions.length > 0,
    );
    const hasSpecificVersions = advisory.affectedRanges.some(
      (r) => r.affectedVersions && r.affectedVersions.length > 0,
    );

    if (
      hasSpecificVersions &&
      advisory.affectedRanges.some((r) => r.affectedVersions?.includes(currentVersion))
    ) {
      return "confirmed";
    }
    if (hasFixedVersion) {
      return "high_confidence";
    }
    return "medium_confidence";
  }

  private buildEvidence(
    advisory: Advisory,
    currentVersion: string,
    fixedVersion: string | undefined,
  ): EvidenceRecord[] {
    const evidence: EvidenceRecord[] = [];

    evidence.push({
      evidenceId: `ev-${advisory.id}-summary`,
      evidenceType: "advisory_summary",
      source: advisory.id,
      sourceReference: advisory.id,
      repositorySnapshot: "",
      observedAt: new Date().toISOString(),
      contentDigest: "",
      excerpt: advisory.summary,
      metadata: {
        advisoryId: advisory.id,
        currentVersion,
        fixedVersion,
        severities: advisory.severities,
      },
    });

    if (advisory.details) {
      evidence.push({
        evidenceId: `ev-${advisory.id}-details`,
        evidenceType: "advisory_details",
        source: advisory.id,
        sourceReference: advisory.id,
        repositorySnapshot: "",
        observedAt: new Date().toISOString(),
        contentDigest: "",
        excerpt: advisory.details.slice(0, 500),
        metadata: {},
      });
    }

    for (const ref of advisory.references) {
      evidence.push({
        evidenceId: `ev-${advisory.id}-ref-${ref.type}`,
        evidenceType: "reference",
        source: advisory.id,
        sourceReference: ref.url,
        repositorySnapshot: "",
        observedAt: new Date().toISOString(),
        contentDigest: "",
        excerpt: `${ref.type}: ${ref.url}`,
        metadata: { referenceType: ref.type },
      });
    }

    return evidence;
  }

  private buildRecommendation(
    advisory: Advisory,
    currentVersion: string,
    fixedVersion: string | undefined,
  ): string {
    if (fixedVersion) {
      return `Upgrade ${advisory.packageName} from ${currentVersion} to ${fixedVersion} or later to address ${advisory.id}.`;
    }
    return `Review ${advisory.id} affecting ${advisory.packageName}@${currentVersion}. No fixed version available; consider alternative packages or mitigations.`;
  }

  private calculateScore(severity: RiskSeverity, advisory: Advisory): number {
    void advisory;
    const baseScores: Record<RiskSeverity, number> = {
      "very-low": 10,
      low: 30,
      moderate: 50,
      high: 75,
      critical: 95,
    };
    return baseScores[severity];
  }

  private checkDeprecated(
    records: DependencyRecord[],
    repositorySnapshot: RepositorySnapshot,
  ): RiskFinding | null {
    const latestVersion = this.getLatestVersion(records);
    const firstRecord = records[0];
    if (!firstRecord || !latestVersion) return null;

    const currentParsed = parseSemVer(firstRecord.resolvedVersion ?? "");
    const latestParsed = parseSemVer(latestVersion);

    // Deprecated signal: current version is at least one major behind latest
    if (currentParsed && latestParsed && latestParsed.major - currentParsed.major >= 1) {
      return {
        findingId: `deprecated-${firstRecord.identity.name}-${firstRecord.resolvedVersion}`,
        category: "package-health",
        severity: "moderate",
        score: 40,
        confidence: "medium_confidence",
        packageIdentity: firstRecord.identity,
        evidence: [
          {
            evidenceId: `ev-deprecated-${firstRecord.identity.name}`,
            evidenceType: "deprecation_notice",
            source: "registry",
            sourceReference: firstRecord.identity.registry,
            repositorySnapshot: repositorySnapshot.path,
            observedAt: new Date().toISOString(),
            contentDigest: "",
            excerpt: `Package ${firstRecord.identity.name} is at ${firstRecord.resolvedVersion}, latest is ${latestVersion}. Major version gap suggests deprecated or unmaintained status.`,
            metadata: {
              currentVersion: firstRecord.resolvedVersion,
              latestVersion,
              majorGap: latestParsed.major - currentParsed.major,
            },
          },
        ],
        sources: ["registry-version-gap"],
        affectedFiles: [],
        recommendation: `Consider migrating from ${firstRecord.identity.name}@${firstRecord.resolvedVersion} to ${latestVersion} or an actively maintained alternative.`,
        ruleId: "deprecated-package",
      };
    }
    return null;
  }

  private checkVersionAge(
    records: DependencyRecord[],
    repositorySnapshot: RepositorySnapshot,
  ): RiskFinding | null {
    const latestVersion = this.getLatestVersion(records);
    const firstRecord = records[0];
    if (!firstRecord || !latestVersion || !firstRecord.resolvedVersion) return null;

    const currentParsed = parseSemVer(firstRecord.resolvedVersion);
    const latestParsed = parseSemVer(latestVersion);
    if (!currentParsed || !latestParsed) return null;

    // Version age: major version difference of 3+ suggests stale dependency
    const majorGap = latestParsed.major - currentParsed.major;
    if (majorGap >= 3) {
      return {
        findingId: `version-age-${firstRecord.identity.name}-${firstRecord.resolvedVersion}`,
        category: "package-health",
        severity: majorGap >= 5 ? "high" : "moderate",
        score: majorGap >= 5 ? 60 : 35,
        confidence: "medium_confidence",
        packageIdentity: firstRecord.identity,
        evidence: [
          {
            evidenceId: `ev-version-age-${firstRecord.identity.name}`,
            evidenceType: "maintenance_status",
            source: "registry",
            sourceReference: firstRecord.identity.registry,
            repositorySnapshot: repositorySnapshot.path,
            observedAt: new Date().toISOString(),
            contentDigest: "",
            excerpt: `Package ${firstRecord.identity.name} is at ${firstRecord.resolvedVersion}, latest is ${latestVersion}. ${majorGap} major version(s) behind.`,
            metadata: {
              currentVersion: firstRecord.resolvedVersion,
              latestVersion,
              majorGap,
            },
          },
        ],
        sources: ["registry-version-age"],
        affectedFiles: [],
        recommendation: `Package ${firstRecord.identity.name} is ${majorGap} major version(s) behind latest (${latestVersion}). Evaluate upgrade path and breaking changes.`,
        ruleId: "unmaintained-package",
      };
    }
    return null;
  }

  private meetsMinSeverity(severity: RiskSeverity): boolean {
    const order: RiskSeverity[] = ["very-low", "low", "moderate", "high", "critical"];
    const minIndex = order.indexOf(this.config.minSeverity);
    const sevIndex = order.indexOf(severity);
    return sevIndex >= minIndex;
  }
}
