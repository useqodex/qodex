import type { RepositorySnapshot } from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import { DEFAULT_POLICIES, defaultRiskConfig, PolicyEvaluator, RiskEngine } from "@qodex/risk";
import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdRisk(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const startPath = args[0] ?? process.cwd();

  // Discover dependencies
  let discoveryResult: ReturnType<typeof discoverDependencies>;
  try {
    discoveryResult = discoverDependencies({ startPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: ExitCode.GeneralError,
      output: `risk analysis failed: ${message}`,
    };
  }

  // Run risk analysis
  const riskConfig = defaultRiskConfig();
  const riskEngine = new RiskEngine(riskConfig);
  const analysisResult = await riskEngine.analyze(
    discoveryResult.records,
    createRepositorySnapshot(discoveryResult.repository),
  );

  // Evaluate policies
  const policyEvaluator = new PolicyEvaluator(DEFAULT_POLICIES);
  const policyResult = policyEvaluator.evaluate(analysisResult.findings);

  // Build output
  const outputData = {
    command: "risk",
    repository: discoveryResult.repository,
    summary: {
      scannedPackages: analysisResult.scannedPackages,
      advisoriesFound: analysisResult.advisoriesFound,
      totalFindings: analysisResult.findings.length,
      policyViolations: policyResult.matched.length,
      shouldFail: policyResult.shouldFail,
    },
    findings: analysisResult.findings,
    policyEvaluation: {
      matched: policyResult.matched.map((m: (typeof policyResult.matched)[0]) => ({
        findingId: m.finding.findingId,
        packageName: m.finding.packageIdentity.name,
        severity: m.finding.severity,
        policyId: m.policy.id,
        policyName: m.policy.name,
        failOnMatch: m.policy.failOnMatch,
      })),
      unmatchedCount: policyResult.unmatched.length,
      shouldFail: policyResult.shouldFail,
    },
    errors: [...analysisResult.errors, ...discoveryResult.errors],
  };

  const output = format === "json" ? formatJson(outputData) : renderRiskMarkdown(outputData);

  return {
    exitCode: policyResult.shouldFail ? ExitCode.ValidationError : ExitCode.Success,
    output,
  };
}

function createRepositorySnapshot(
  repository: ReturnType<typeof discoverDependencies>["repository"],
): RepositorySnapshot {
  return {
    path: repository.path,
    branch: "unknown",
    digest: "unknown",
    capturedAt: new Date().toISOString(),
  };
}

function renderRiskMarkdown(data: {
  command: string;
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: { enabled: boolean; patterns: string[] };
  };
  summary: {
    scannedPackages: number;
    advisoriesFound: number;
    totalFindings: number;
    policyViolations: number;
    shouldFail: boolean;
  };
  findings: Array<{
    findingId: string;
    category: string;
    severity: string;
    score: number;
    confidence: string;
    packageIdentity: { canonicalId: string; name: string };
    recommendation: string;
    ruleId: string;
  }>;
  policyEvaluation: {
    matched: Array<{
      findingId: string;
      packageName: string;
      severity: string;
      policyId: string;
      policyName: string;
      failOnMatch: boolean;
    }>;
    unmatchedCount: number;
    shouldFail: boolean;
  };
  errors: string[];
}): string {
  const lines: string[] = [];
  lines.push(`# Risk Analysis Results`);
  lines.push(``);
  lines.push(`## Repository`);
  lines.push(`- Path: ${data.repository.path}`);
  lines.push(`- Manifest: ${data.repository.packageJsonPath}`);
  lines.push(`- Lockfile: ${data.repository.packageLockPath ?? "none"}`);
  lines.push(`- Workspaces: ${data.repository.workspaces.enabled ? "enabled" : "disabled"}`);
  lines.push(``);
  lines.push(`## Summary`);
  lines.push(`- Scanned packages: ${data.summary.scannedPackages}`);
  lines.push(`- Advisories found: ${data.summary.advisoriesFound}`);
  lines.push(`- Total findings: ${data.summary.totalFindings}`);
  lines.push(`- Policy violations: ${data.summary.policyViolations}`);
  lines.push(`- CI should fail: ${data.summary.shouldFail ? "YES" : "NO"}`);
  lines.push(``);

  if (data.findings.length > 0) {
    lines.push(`## Findings`);
    for (const finding of data.findings) {
      lines.push(`### ${finding.findingId}`);
      lines.push(
        `- **Package**: ${finding.packageIdentity.name} (${finding.packageIdentity.canonicalId})`,
      );
      lines.push(`- **Category**: ${finding.category}`);
      lines.push(`- **Severity**: ${finding.severity} (score: ${finding.score})`);
      lines.push(`- **Confidence**: ${finding.confidence}`);
      lines.push(`- **Rule**: ${finding.ruleId}`);
      lines.push(`- **Recommendation**: ${finding.recommendation}`);
      lines.push(``);
    }
  } else {
    lines.push(`## Findings`);
    lines.push(`No risk findings detected.`);
    lines.push(``);
  }

  if (data.policyEvaluation.matched.length > 0) {
    lines.push(`## Policy Evaluation`);
    for (const match of data.policyEvaluation.matched) {
      const failMarker = match.failOnMatch ? " [FAIL]" : "";
      lines.push(`- **${match.policyName}** (${match.policyId})${failMarker}`);
      lines.push(`  - Finding: ${match.findingId}`);
      lines.push(`  - Package: ${match.packageName}`);
      lines.push(`  - Severity: ${match.severity}`);
      lines.push(``);
    }
    lines.push(`Unmatched findings: ${data.policyEvaluation.unmatchedCount}`);
  }

  if (data.errors.length > 0) {
    lines.push(`## Errors`);
    for (const error of data.errors) {
      lines.push(`- ${error}`);
    }
  }

  return lines.join("\n");
}
