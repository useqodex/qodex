import { buildReviewReport, type ReviewReportData, renderCLI } from "@qodex/reporting";
import type {
  BreakingChangeSummary,
  InlineComment,
  PRSummary,
  ReviewCategory,
  ReviewConfig,
  ReviewContext,
  ReviewFinding,
  ReviewResult,
  ReviewSeverity,
  TestImpactSummary,
} from "./types";
import { defaultReviewConfig } from "./types";

export function generatePRSummary(
  findings: ReviewFinding[],
  context: ReviewContext,
  config: ReviewConfig = defaultReviewConfig,
): PRSummary {
  const findingsBySeverity: Record<ReviewSeverity, number> = {
    critical: 0,
    high: 0,
    medium: 0,
    low: 0,
    info: 0,
  };

  const findingsByCategory: Record<ReviewCategory, number> = {
    dependency: 0,
    manifest: 0,
    lockfile: 0,
    compatibility: 0,
    security: 0,
    regression: 0,
    style: 0,
    performance: 0,
  };

  for (const finding of findings) {
    findingsBySeverity[finding.severity]++;
    findingsByCategory[finding.category]++;
  }

  const breakingChanges: BreakingChangeSummary[] = findings
    .filter(
      (f) =>
        f.category === "compatibility" &&
        (f.ruleId === "breaking-change" ||
          f.ruleId === "peer-dep-unsatisfied" ||
          f.ruleId === "peer-dep-conflict"),
    )
    .map((f) => ({
      symbol: (f.metadata?.symbol as string) || (f.metadata?.packageName as string) || "unknown",
      filePath: f.filePath || "unknown",
      changeType: (f.metadata?.changeType as string) || f.ruleId || "unknown",
      severity: f.severity,
    }));

  const testImpacts: TestImpactSummary[] = findings
    .filter((f) => f.category === "regression" && f.ruleId === "test-impact")
    .map((f) => ({
      testFile: (f.metadata?.testFile as string) || f.filePath || "unknown",
      riskLevel: (f.metadata?.riskLevel as "high" | "medium" | "low") || "low",
      impactedSources: (f.metadata?.impactedSourceFiles as string[]) || [],
    }));

  const riskScore = calculateRiskScore(findings, context);
  const recommendation = determineRecommendation(findings, config);

  return {
    totalFindings: findings.length,
    findingsBySeverity,
    findingsByCategory,
    breakingChanges,
    testImpacts,
    riskScore,
    recommendation,
  };
}

function calculateRiskScore(findings: ReviewFinding[], context: ReviewContext): number {
  let score = 0;

  const severityWeights = { critical: 25, high: 15, medium: 8, low: 3, info: 1 };
  for (const finding of findings) {
    score += severityWeights[finding.severity] || 0;
  }

  if (context.codeImpactAnalysis) {
    score += context.codeImpactAnalysis.packageImpacts.length * 5;
    score +=
      context.codeImpactAnalysis.packageImpacts.flatMap(
        (pi: { breakingChanges: unknown[] }) => pi.breakingChanges,
      ).length * 10;
  }

  if (context.riskFindings.length > 0) {
    score += context.riskFindings.filter((r) => r.severity === "critical").length * 20;
    score += context.riskFindings.filter((r) => r.severity === "high").length * 10;
  }

  if (context.ciFindings.length > 0) {
    score +=
      context.ciFindings.filter((c) => c.classification === "infrastructure_failure").length * 5;
    score += context.ciFindings.filter((c) => c.classification === "flaky_failure").length * 3;
  }

  return Math.min(score, 100);
}

function determineRecommendation(
  findings: ReviewFinding[],
  config: ReviewConfig,
): "approve" | "request-changes" | "investigate" {
  const criticalCount = findings.filter((f) => f.severity === "critical").length;
  const highCount = findings.filter((f) => f.severity === "high").length;

  if (config.failOnCritical && criticalCount > 0) return "request-changes";
  if (config.failOnHigh && highCount > 0) return "request-changes";
  if (criticalCount > 0 || highCount > 2) return "request-changes";
  if (highCount > 0 || findings.length > 10) return "investigate";

  return "approve";
}

export function createReviewResult(
  context: ReviewContext,
  findings: ReviewFinding[],
  inlineComments: InlineComment[],
  config: ReviewConfig = defaultReviewConfig,
): ReviewResult {
  const summary = generatePRSummary(findings, context, config);

  return {
    reviewId: `review-${context.baseCommit}-${context.headCommit}-${Date.now()}`,
    context,
    findings,
    summary,
    inlineComments,
    createdAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    status:
      summary.recommendation === "approve"
        ? "approved"
        : summary.recommendation === "request-changes"
          ? "changes-requested"
          : "pending",
  };
}

export function formatPRSummaryMarkdown(summary: PRSummary): string {
  const reportData: ReviewReportData = {
    totalFindings: summary.totalFindings,
    findingsBySeverity: summary.findingsBySeverity,
    findingsByCategory: summary.findingsByCategory,
    breakingChanges: summary.breakingChanges,
    testImpacts: summary.testImpacts,
    riskScore: summary.riskScore,
    recommendation: summary.recommendation,
    findings: summary.totalFindings > 0 ? [] : [],
    execution: {
      version: "0.1.0",
      mode: "review",
      startTime: new Date().toISOString(),
      durationMs: 0,
    },
  };

  const report = buildReviewReport(reportData);
  return renderCLI(report, { useColor: false, verbose: true });
}

export function formatPRSummaryJSON(summary: PRSummary): string {
  return JSON.stringify(summary, null, 2);
}
