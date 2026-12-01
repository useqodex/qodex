import type { Diagnostics } from "@qodex/common/diagnostics";
import { validatePath } from "@qodex/common/fs";
import { computeObjectHash } from "@qodex/common/hash";
import type { RepositorySnapshot, RiskSeverity } from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import type { Severity } from "@qodex/reporting";
import { buildRiskReport, type RiskReportData, renderCLI } from "@qodex/reporting";
import { defaultPolicies, defaultRiskConfig, PolicyEvaluator, RiskEngine } from "@qodex/risk";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

function mapRiskSeverity(severity: RiskSeverity): Severity {
  switch (severity) {
    case "critical":
      return "critical";
    case "high":
      return "high";
    case "moderate":
      return "moderate";
    case "low":
      return "low";
    case "very-low":
      return "info";
    default:
      return "info";
  }
}

export async function cmdRisk(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const rawStartPath = args[0] ?? process.cwd();
  const startTime = Date.now();

  // Validate and sanitize working directory
  let startPath: string;
  try {
    startPath = validatePath(rawStartPath, {
      allowAbsolute: true,
      allowOutsideWorkspace: false,
      workspaceRoot: process.cwd(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("risk analysis failed: invalid start path", {
      operation: "risk",
      cause: error instanceof Error ? error : new Error(message),
    });
    return {
      exitCode: ExitCode.ValidationError,
      output: `risk analysis failed: ${message}`,
    };
  }

  // Discover dependencies
  let discoveryResult: ReturnType<typeof discoverDependencies>;
  try {
    discoveryResult = discoverDependencies({ startPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("risk analysis failed", {
      operation: "risk",
      cause: error instanceof Error ? error : new Error(message),
    });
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
  const policyEvaluator = new PolicyEvaluator(defaultPolicies);
  const policyResult = policyEvaluator.evaluate(analysisResult.findings);

  // Build output - map findings to new severity type
  const mappedFindings = analysisResult.findings.map((f) => ({
    ...f,
    severity: mapRiskSeverity(f.severity),
  }));

  const reportData: RiskReportData = {
    repository: discoveryResult.repository,
    scannedPackages: analysisResult.scannedPackages,
    advisoriesFound: analysisResult.advisoriesFound,
    findings: mappedFindings,
    policyEvaluation: {
      matched: policyResult.matched.map((m: (typeof policyResult.matched)[0]) => ({
        findingId: m.finding.findingId,
        packageName: m.finding.packageIdentity.name,
        severity: mapRiskSeverity(m.finding.severity),
        policyId: m.policy.id,
        policyName: m.policy.name,
        failOnMatch: m.policy.failOnMatch,
      })),
      unmatchedCount: policyResult.unmatched.length,
      shouldFail: policyResult.shouldFail,
    },
    errors: [...analysisResult.errors, ...discoveryResult.errors],
    execution: {
      version: "0.1.0",
      commitSha: "local",
      branch: "local",
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
      mode: "risk",
    },
  };

  const report = buildRiskReport(reportData);

  const output =
    format === "json"
      ? formatJson(reportData)
      : renderCLI(report, { useColor: true, verbose: true });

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
    digest: computeObjectHash({
      path: repository.path,
      packageJsonPath: repository.packageJsonPath,
      packageLockPath: repository.packageLockPath,
      pnpmLockPath: repository.pnpmLockPath,
      yarnLockPath: repository.yarnLockPath,
    }),
    capturedAt: new Date().toISOString(),
  };
}
