import type {
  CompatibilityResult,
  EvidenceReference,
  ReviewCategory,
  ReviewContext,
  ReviewFinding,
  ReviewSeverity,
} from "./types";

function createFinding(
  base: {
    id: string;
    category: ReviewCategory;
    severity: ReviewSeverity;
    title: string;
    description: string;
    evidence: EvidenceReference[];
    ruleId: string;
    metadata: Record<string, unknown>;
    suggestion?: string;
  },
  options?: { filePath?: string; line?: number },
): ReviewFinding {
  const finding: ReviewFinding = { ...base };
  if (options?.filePath) finding.filePath = options.filePath;
  if (options?.line !== undefined) finding.line = options.line;
  return finding;
}

function makeOptions(filePath: string | undefined): { filePath?: string } | undefined {
  return filePath ? { filePath } : undefined;
}

export function reviewCompatibility(
  results: CompatibilityResult[],
  config: { enabled: boolean; maxFindings: number } = { enabled: true, maxFindings: 50 },
): ReviewFinding[] {
  if (!config.enabled) return [];

  const findings: ReviewFinding[] = [];

  for (const result of results) {
    if (findings.length >= config.maxFindings) break;

    if (!result.satisfied) {
      findings.push(
        createFinding({
          id: `compat-unsatisfied-${result.packageName}-${Date.now()}`,
          category: "compatibility",
          severity: "high",
          title: `Unsatisfied peer dependency: ${result.packageName}`,
          description: `Package ${result.packageName}@${result.currentVersion} requires ${result.requiredRange} but the installed version does not satisfy this range.`,
          evidence: [
            {
              evidenceId: `compat-${result.packageName}`,
              source: "compatibility-check",
              description: `Required: ${result.requiredRange}, Current: ${result.currentVersion}`,
            },
          ],
          suggestion:
            "Update the dependency to a version that satisfies the peer dependency requirement.",
          ruleId: "peer-dep-unsatisfied",
          metadata: {
            packageName: result.packageName,
            currentVersion: result.currentVersion,
            requiredRange: result.requiredRange,
          },
        }),
      );
    }

    for (const conflict of result.peerDependencies) {
      if (findings.length >= config.maxFindings) break;

      findings.push(
        createFinding({
          id: `compat-conflict-${conflict.packageName}-${Date.now()}`,
          category: "compatibility",
          severity: "high",
          title: `Peer dependency conflict: ${conflict.packageName}`,
          description: `${conflict.dependentPackage} requires ${conflict.packageName}@${conflict.requiredRange}${conflict.installedVersion ? ` but ${conflict.installedVersion} is installed` : " and it is not installed"}.`,
          evidence: [
            {
              evidenceId: `compat-conflict-${conflict.packageName}`,
              source: "peer-dependency-check",
              description: `Dependent: ${conflict.dependentPackage}, Required: ${conflict.requiredRange}, Installed: ${conflict.installedVersion || "none"}`,
            },
          ],
          suggestion: `Install ${conflict.packageName}@${conflict.requiredRange} or update ${conflict.dependentPackage} to a compatible version.`,
          ruleId: "peer-dep-conflict",
          metadata: {
            packageName: conflict.packageName,
            requiredRange: conflict.requiredRange,
            installedVersion: conflict.installedVersion,
            dependentPackage: conflict.dependentPackage,
          },
        }),
      );
    }
  }

  return findings;
}

export function reviewSecurity(
  advisories: Array<{
    packageName: string;
    version: string;
    advisories: Array<{
      id: string;
      source: string;
      severity: "critical" | "high" | "medium" | "low";
      title: string;
      description: string;
      affectedVersions: string;
      fixedVersions: string[];
      references: string[];
      publishedAt: string;
    }>;
  }>,
  config: {
    enabled?: boolean;
    maxFindings?: number;
    severityThreshold?: "critical" | "high" | "medium" | "low";
  } = {},
): ReviewFinding[] {
  const enabled = config.enabled ?? true;
  const maxFindings = config.maxFindings ?? 50;
  const severityThreshold = config.severityThreshold ?? "medium";
  if (!enabled) return [];

  const findings: ReviewFinding[] = [];
  const severityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
  const thresholdValue = severityOrder[severityThreshold];

  for (const pkg of advisories) {
    if (findings.length >= maxFindings) break;

    for (const advisory of pkg.advisories) {
      if (findings.length >= maxFindings) break;

      const advisorySeverityValue = severityOrder[advisory.severity];
      if (advisorySeverityValue < thresholdValue) continue;

      const severity: ReviewSeverity =
        advisory.severity === "critical"
          ? "critical"
          : advisory.severity === "high"
            ? "high"
            : advisory.severity === "medium"
              ? "medium"
              : "low";

      findings.push(
        createFinding({
          id: `security-${advisory.id}-${pkg.packageName}-${Date.now()}`,
          category: "security",
          severity,
          title: `Security advisory: ${advisory.title}`,
          description: `${pkg.packageName}@${pkg.version} is affected by ${advisory.id}: ${advisory.description}. Affected versions: ${advisory.affectedVersions}. Fixed versions: ${advisory.fixedVersions.join(", ") || "none"}.`,
          evidence: [
            {
              evidenceId: `security-${advisory.id}`,
              source: advisory.source,
              description: `${advisory.id}: ${advisory.title} (${advisory.severity})`,
            },
          ],
          suggestion:
            advisory.fixedVersions.length > 0
              ? `Update to ${advisory.fixedVersions[0]} or later.`
              : "No fix available. Consider alternative package or mitigation.",
          ruleId: "security-advisory",
          metadata: {
            packageName: pkg.packageName,
            version: pkg.version,
            advisoryId: advisory.id,
            advisorySource: advisory.source,
            fixedVersions: advisory.fixedVersions,
            references: advisory.references,
          },
        }),
      );
    }
  }

  return findings;
}

export function reviewRegression(
  signals: Array<{
    type: "test-failure" | "build-failure" | "performance-regression" | "flaky-test";
    description: string;
    confidence: number;
    affectedTests?: string[];
    affectedFiles?: string[];
    metadata?: Record<string, unknown>;
  }>,
  _context: ReviewContext,
  config: { enabled?: boolean; maxFindings?: number; confidenceThreshold?: number } = {},
): ReviewFinding[] {
  const enabled = config.enabled ?? true;
  const maxFindings = config.maxFindings ?? 50;
  const confidenceThreshold = config.confidenceThreshold ?? 0.7;
  if (!enabled) return [];

  const findings: ReviewFinding[] = [];

  for (const signal of signals) {
    if (findings.length >= maxFindings) break;
    if (signal.confidence < confidenceThreshold) continue;

    let severity: ReviewSeverity = "medium";
    if (signal.type === "build-failure") severity = "high";
    else if (signal.type === "test-failure") severity = "high";
    else if (signal.type === "performance-regression") severity = "medium";
    else if (signal.type === "flaky-test") severity = "low";

    const affectedFiles = signal.affectedFiles?.join(", ") || "unknown";
    const affectedTests = signal.affectedTests?.join(", ") || "unknown";

    findings.push(
      createFinding(
        {
          id: `regression-${signal.type}-${Date.now()}`,
          category: "regression",
          severity,
          title: `Regression detected: ${signal.type}`,
          description: `${signal.description}. Confidence: ${Math.round(signal.confidence * 100)}%. Affected files: ${affectedFiles}. Affected tests: ${affectedTests}.`,
          evidence: [
            {
              evidenceId: `regression-${signal.type}`,
              source: "ci-analysis",
              description: `${signal.type} (confidence: ${signal.confidence})`,
            },
          ],
          suggestion: getRegressionSuggestion(signal.type),
          ruleId: `regression-${signal.type}`,
          metadata: {
            regressionType: signal.type,
            confidence: signal.confidence,
            affectedTests: signal.affectedTests,
            affectedFiles: signal.affectedFiles,
            ...signal.metadata,
          },
        },
        makeOptions(signal.affectedFiles?.[0]),
      ),
    );
  }

  return findings;
}

function getRegressionSuggestion(type: string): string {
  switch (type) {
    case "test-failure":
      return "Investigate failing tests. Check if they are flaky or indicate real regressions.";
    case "build-failure":
      return "Check build logs for compilation errors or missing dependencies.";
    case "performance-regression":
      return "Profile the affected code paths to identify performance bottlenecks.";
    case "flaky-test":
      return "Quarantine flaky tests and investigate root cause.";
    default:
      return "Investigate the regression signal.";
  }
}

export function reviewCodeImpact(
  analysis: {
    breakingChanges: Array<{
      symbol: string;
      filePath: string;
      changeType: string;
      severity: string;
    }>;
    testImpacts: Array<{ testFile: string; riskLevel: string; impactedSourceFiles: string[] }>;
  },
  _context: ReviewContext,
  config: { enabled: boolean; maxFindings: number } = { enabled: true, maxFindings: 50 },
): ReviewFinding[] {
  if (!config.enabled || !analysis) return [];

  const findings: ReviewFinding[] = [];

  for (const breaking of analysis.breakingChanges) {
    if (findings.length >= config.maxFindings) break;

    const severity: ReviewSeverity =
      breaking.severity === "critical"
        ? "critical"
        : breaking.severity === "high"
          ? "high"
          : "medium";

    findings.push(
      createFinding(
        {
          id: `breaking-${breaking.symbol}-${Date.now()}`,
          category: "compatibility",
          severity,
          title: `Breaking change: ${breaking.symbol}`,
          description: `Exported ${breaking.changeType} "${breaking.symbol}" in ${breaking.filePath} was modified. This may break consumers.`,
          evidence: [
            {
              evidenceId: `breaking-${breaking.symbol}`,
              source: "code-impact-analysis",
              description: `Breaking change: ${breaking.changeType} in ${breaking.filePath}`,
            },
          ],
          suggestion:
            "Consider semantic versioning implications. Add deprecation warnings if possible.",
          ruleId: "breaking-change",
          metadata: {
            symbol: breaking.symbol,
            filePath: breaking.filePath,
            changeType: breaking.changeType,
            originalSeverity: breaking.severity,
          },
        },
        { filePath: breaking.filePath },
      ),
    );
  }

  for (const testImpact of analysis.testImpacts) {
    if (findings.length >= config.maxFindings) break;

    const severity: ReviewSeverity =
      testImpact.riskLevel === "high"
        ? "high"
        : testImpact.riskLevel === "medium"
          ? "medium"
          : "low";

    findings.push(
      createFinding(
        {
          id: `test-impact-${testImpact.testFile}-${Date.now()}`,
          category: "regression",
          severity,
          title: `Test impact: ${testImpact.testFile}`,
          description: `Test file ${testImpact.testFile} may be affected by changes to: ${testImpact.impactedSourceFiles.join(", ")}. Risk level: ${testImpact.riskLevel}.`,
          evidence: [
            {
              evidenceId: `test-impact-${testImpact.testFile}`,
              source: "code-impact-analysis",
              description: `Test impact: ${testImpact.testFile} (risk: ${testImpact.riskLevel})`,
            },
          ],
          suggestion: "Run affected tests to verify they still pass.",
          ruleId: "test-impact",
          metadata: {
            testFile: testImpact.testFile,
            riskLevel: testImpact.riskLevel,
            impactedSourceFiles: testImpact.impactedSourceFiles,
          },
        },
        { filePath: testImpact.testFile },
      ),
    );
  }

  return findings;
}
