// Remediation reporting: generates human-readable and machine-readable reports

import type {
  ActionExecutionResult,
  RecoveryGuidance,
  RemediationExecutionResult,
  RemediationPlan,
  RemediationReport,
  VerificationCheck,
  VerificationResult,
  VerificationStatus,
} from "./types";

/**
 * Generates a comprehensive remediation report.
 */
export function generateRemediationReport(
  plan: RemediationPlan,
  executionResult: RemediationExecutionResult | undefined,
  verificationResult: VerificationResult | undefined,
  recoveryGuidance: RecoveryGuidance | undefined,
): RemediationReport {
  const reportId = `report-${plan.planId}-${Date.now()}`;
  const generatedAt = new Date().toISOString();

  const actions = plan.actions.map((action) => {
    const executionAction = executionResult?.actions.find((a) => a.actionId === action.actionId);
    return {
      actionId: action.actionId,
      type: action.type,
      category: action.category,
      target: action.targetPackage?.name ?? action.targetFile ?? "unknown",
      status: executionAction ? mapActionStatus(executionAction) : "planned",
      verification: getVerificationStatus(action.actionId, verificationResult),
      error: executionAction?.error,
    };
  });

  const successful = actions.filter((a) => a.status === "completed").length;
  const failed = actions.filter((a) => a.status === "failed").length;
  const skipped = actions.filter((a) => a.status === "cancelled").length;
  const verified = actions.filter((a) => a.verification === "passed").length;
  const failedVerification = actions.filter((a) => a.verification === "failed").length;

  const recommendations = generateRecommendations(
    plan,
    executionResult,
    verificationResult,
    recoveryGuidance,
  );

  return {
    reportId,
    planId: plan.planId,
    executionId: executionResult?.executionId,
    generatedAt,
    summary: {
      totalActions: plan.actions.length,
      successful,
      failed,
      skipped,
      verified,
      failedVerification,
    },
    actions,
    verificationSummary: verificationResult,
    recoveryInfo: recoveryGuidance
      ? {
          recoveryRequired: recoveryGuidance.manualRecoveryActions.length > 0,
          rollbackAvailable: recoveryGuidance.canAutoRollback,
          rollbackPerformed: false,
          rollbackError: undefined,
        }
      : {
          recoveryRequired: false,
          rollbackAvailable: false,
          rollbackPerformed: false,
          rollbackError: undefined,
        },
    recommendations,
  };
}

function mapActionStatus(action: ActionExecutionResult): RemediationReport["actions"][0]["status"] {
  if (action.success) return "completed";
  return "failed";
}

function getVerificationStatus(
  actionId: string,
  verificationResult: VerificationResult | undefined,
): VerificationStatus {
  if (!verificationResult) return "not-run";
  if (verificationResult.actionId === actionId) {
    return verificationResult.status;
  }
  // For overall verification, check if any check failed
  if (verificationResult.overallPassed === false) return "failed";
  if (verificationResult.overallPassed === true) return "passed";
  return "not-run";
}

function generateRecommendations(
  plan: RemediationPlan,
  executionResult: RemediationExecutionResult | undefined,
  verificationResult: VerificationResult | undefined,
  recoveryGuidance: RecoveryGuidance | undefined,
): string[] {
  const recommendations: string[] = [];

  if (!executionResult) {
    recommendations.push("Execution has not been run yet");
    return recommendations;
  }

  if (executionResult.status === "completed" && verificationResult?.overallPassed) {
    recommendations.push("Remediation completed successfully with all verifications passing");
    return recommendations;
  }

  if (executionResult.failedActions > 0) {
    recommendations.push(
      `${executionResult.failedActions} action(s) failed - review errors and retry`,
    );
  }

  if (verificationResult && !verificationResult.overallPassed) {
    const failedChecks = verificationResult.checks.filter((c) => c.actualOutcome === "failed");
    if (failedChecks.length > 0) {
      recommendations.push(`Verification failed: ${failedChecks.map((c) => c.name).join(", ")}`);
      recommendations.push("Consider rolling back changes and investigating root cause");
    }
  }

  if (recoveryGuidance && recoveryGuidance.manualRecoveryActions.length > 0) {
    recommendations.push("Manual recovery steps required for some actions");
    for (const manual of recoveryGuidance.manualRecoveryActions) {
      recommendations.push(`  - ${manual.actionId}: ${manual.steps.join("; ")}`);
    }
  }

  if (plan.conflicts.length > 0) {
    const errorConflicts = plan.conflicts.filter((c) => c.severity === "error");
    if (errorConflicts.length > 0) {
      recommendations.push(`Resolve ${errorConflicts.length} conflict(s) before re-execution`);
    }
  }

  if (plan.warnings.length > 0) {
    recommendations.push(
      `Review ${plan.warnings.length} warning(s): ${plan.warnings.slice(0, 3).join("; ")}${plan.warnings.length > 3 ? "..." : ""}`,
    );
  }

  if (plan.requiresApproval && executionResult.status !== "completed") {
    recommendations.push("Approval required - ensure all approvers have reviewed the plan");
  }

  return recommendations;
}

/**
 * Generates a markdown report for human consumption.
 */
export function generateMarkdownReport(report: RemediationReport): string {
  const lines: string[] = [];

  lines.push(`# Remediation Report`);
  lines.push("");
  lines.push(`**Report ID:** ${report.reportId}`);
  lines.push(`**Plan ID:** ${report.planId}`);
  lines.push(`**Execution ID:** ${report.executionId ?? "N/A"}`);
  lines.push(`**Generated:** ${report.generatedAt}`);
  lines.push("");

  lines.push(`## Summary`);
  lines.push("");
  lines.push(`| Metric | Count |`);
  lines.push(`|--------|-------|`);
  lines.push(`| Total Actions | ${report.summary.totalActions} |`);
  lines.push(`| Successful | ${report.summary.successful} |`);
  lines.push(`| Failed | ${report.summary.failed} |`);
  lines.push(`| Skipped | ${report.summary.skipped} |`);
  lines.push(`| Verified | ${report.summary.verified} |`);
  lines.push(`| Failed Verification | ${report.summary.failedVerification} |`);
  lines.push("");

  lines.push(`## Actions`);
  lines.push("");
  lines.push(`| Action ID | Type | Category | Target | Status | Verification | Error |`);
  lines.push(`|-----------|------|----------|--------|--------|--------------|-------|`);

  for (const action of report.actions) {
    const error = action.error
      ? action.error.substring(0, 50) + (action.error.length > 50 ? "..." : "")
      : "";
    lines.push(
      `| ${action.actionId} | ${action.type} | ${action.category} | ${action.target} | ${action.status} | ${action.verification} | ${error} |`,
    );
  }
  lines.push("");

  if (report.verificationSummary) {
    lines.push(`## Verification Summary`);
    lines.push("");
    lines.push(`**Status:** ${report.verificationSummary.status}`);
    lines.push(`**Overall Passed:** ${report.verificationSummary.overallPassed ?? "N/A"}`);
    lines.push(`**Started:** ${report.verificationSummary.startedAt}`);
    lines.push(`**Completed:** ${report.verificationSummary.completedAt ?? "N/A"}`);
    lines.push("");

    lines.push(`### Checks`);
    lines.push("");
    lines.push(`| Check | Type | Expected | Actual | Duration |`);
    lines.push(`|-------|------|----------|--------|----------|`);

    for (const check of report.verificationSummary.checks) {
      lines.push(
        `| ${check.name} | ${check.type} | ${check.expectedOutcome} | ${check.actualOutcome ?? "not-run"} | ${check.durationMs ?? "N/A"}ms |`,
      );
    }
    lines.push("");

    if (report.verificationSummary.baselineComparison) {
      lines.push(`### Baseline Comparison`);
      lines.push("");
      const bc = report.verificationSummary.baselineComparison;
      if (bc.regressions.length > 0) {
        lines.push(`**Regressions:** ${bc.regressions.join(", ")}`);
      }
      if (bc.improvements.length > 0) {
        lines.push(`**Improvements:** ${bc.improvements.join(", ")}`);
      }
      lines.push("");
    }
  }

  if (report.recoveryInfo.recoveryRequired) {
    lines.push(`## Recovery Information`);
    lines.push("");
    lines.push(`**Recovery Required:** Yes`);
    lines.push(`**Rollback Available:** ${report.recoveryInfo.rollbackAvailable ? "Yes" : "No"}`);
    lines.push(`**Rollback Performed:** ${report.recoveryInfo.rollbackPerformed ? "Yes" : "No"}`);
    if (report.recoveryInfo.rollbackError) {
      lines.push(`**Rollback Error:** ${report.recoveryInfo.rollbackError}`);
    }
    lines.push("");
  }

  if (report.recommendations.length > 0) {
    lines.push(`## Recommendations`);
    lines.push("");
    for (const rec of report.recommendations) {
      lines.push(`- ${rec}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

/**
 * Generates a JSON report for machine consumption.
 */
export function generateJsonReport(report: RemediationReport): string {
  return JSON.stringify(report, null, 2);
}

/**
 * Generates a summary for PR comments or notifications.
 */
export function generateSummaryReport(report: RemediationReport): string {
  const { summary } = report;
  const status =
    summary.failed > 0 ? "❌ Failed" : summary.skipped > 0 ? "⚠️ Partial" : "✅ Success";

  let text = `${status} **Remediation Report**\n`;
  text += `Plan: ${report.planId}\n`;
  text += `Actions: ${summary.successful}/${summary.totalActions} successful`;

  if (summary.failed > 0) {
    text += `, ${summary.failed} failed`;
  }
  if (summary.skipped > 0) {
    text += `, ${summary.skipped} skipped`;
  }

  if (report.verificationSummary) {
    text += `\nVerification: ${report.verificationSummary.overallPassed ? "✅ Passed" : "❌ Failed"}`;
  }

  if (report.recoveryInfo.recoveryRequired) {
    text += `\n⚠️ Recovery required`;
  }

  return text;
}

/**
 * Creates a verification check result for a specific check type.
 */
export function createVerificationCheck(
  checkId: string,
  name: string,
  type: VerificationCheck["type"],
  command: string[],
  expectedOutcome: "pass" | "fail" | "any",
  actualOutcome: VerificationCheck["actualOutcome"],
  output: string | undefined,
  durationMs: number | undefined,
): VerificationCheck {
  return {
    checkId,
    name,
    type,
    command,
    expectedOutcome,
    actualOutcome,
    output,
    durationMs,
  };
}

/**
 * Aggregates multiple verification results.
 */
export function aggregateVerificationResults(results: VerificationResult[]): VerificationResult {
  if (results.length === 0) {
    throw new Error("No verification results to aggregate");
  }

  const first = results.at(0);
  if (!first) {
    throw new Error("No verification results to aggregate");
  }
  const allChecks = results.flatMap((r) => r.checks);
  const overallPassed = allChecks.every(
    (c) =>
      c.actualOutcome === "passed" ||
      c.actualOutcome === "skipped" ||
      c.actualOutcome === "unavailable",
  );

  return {
    verificationId: `aggregate-${first.planId}-${Date.now()}`,
    planId: first.planId,
    actionId: undefined,
    status: overallPassed ? "passed" : "failed",
    checks: allChecks,
    startedAt: first.startedAt,
    completedAt: new Date().toISOString(),
    overallPassed,
    baselineComparison: undefined,
  };
}
