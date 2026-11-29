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
import { DEFAULT_REVIEW_CONFIG } from "./types";

export function generatePRSummary(
  findings: ReviewFinding[],
  context: ReviewContext,
  config: ReviewConfig = DEFAULT_REVIEW_CONFIG,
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
      context.codeImpactAnalysis.packageImpacts.flatMap((pi) => pi.breakingChanges).length * 10;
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
  config: ReviewConfig = DEFAULT_REVIEW_CONFIG,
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
  const lines: string[] = [];

  lines.push("# 📋 Code Review Summary");
  lines.push("");

  lines.push("## Overview");
  lines.push("");
  lines.push(`- **Total Findings:** ${summary.totalFindings}`);
  lines.push(`- **Risk Score:** ${summary.riskScore}/100`);
  lines.push(`- **Recommendation:** ${summary.recommendation.toUpperCase()}`);
  lines.push("");

  lines.push("## Findings by Severity");
  lines.push("");
  lines.push("| Severity | Count |");
  lines.push("|----------|-------|");
  for (const [severity, count] of Object.entries(summary.findingsBySeverity)) {
    if (count > 0) {
      const emoji =
        severity === "critical"
          ? "🔴"
          : severity === "high"
            ? "🟠"
            : severity === "medium"
              ? "🟡"
              : severity === "low"
                ? "🟢"
                : "⚪";
      lines.push(`| ${emoji} ${severity.charAt(0).toUpperCase() + severity.slice(1)} | ${count} |`);
    }
  }
  lines.push("");

  lines.push("## Findings by Category");
  lines.push("");
  lines.push("| Category | Count |");
  lines.push("|----------|-------|");
  for (const [category, count] of Object.entries(summary.findingsByCategory)) {
    if (count > 0) {
      lines.push(`| ${category.charAt(0).toUpperCase() + category.slice(1)} | ${count} |`);
    }
  }
  lines.push("");

  if (summary.breakingChanges.length > 0) {
    lines.push("## ⚠️ Breaking Changes");
    lines.push("");
    lines.push("| Symbol | File | Change Type | Severity |");
    lines.push("|--------|------|-------------|----------|");
    for (const bc of summary.breakingChanges) {
      const emoji = bc.severity === "critical" ? "🔴" : bc.severity === "high" ? "🟠" : "🟡";
      lines.push(`| ${bc.symbol} | ${bc.filePath} | ${bc.changeType} | ${emoji} ${bc.severity} |`);
    }
    lines.push("");
  }

  if (summary.testImpacts.length > 0) {
    lines.push("## 🧪 Test Impacts");
    lines.push("");
    lines.push("| Test File | Risk Level | Impacted Sources |");
    lines.push("|-----------|------------|------------------|");
    for (const ti of summary.testImpacts) {
      const emoji = ti.riskLevel === "high" ? "🔴" : ti.riskLevel === "medium" ? "🟡" : "🟢";
      lines.push(
        `| ${ti.testFile} | ${emoji} ${ti.riskLevel} | ${ti.impactedSources.join(", ")} |`,
      );
    }
    lines.push("");
  }

  lines.push("---");
  lines.push("*Generated by Qodex Code Review Engine*");

  return lines.join("\n");
}

export function formatPRSummaryJSON(summary: PRSummary): string {
  return JSON.stringify(summary, null, 2);
}
