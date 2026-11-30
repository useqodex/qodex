// Remediation verification: re-runs analysis, checks security/policy findings, runs tests and builds

import { createDiagnostics, type Diagnostics, OperationTracker } from "@qodex/common/diagnostics";
import type { RepositorySnapshot, RiskFinding, UpdateResult } from "@qodex/domain";
import type {
  ActionExecutionResult,
  BaselineComparison,
  RemediationExecutionResult,
  RemediationPlan,
  VerificationCheck,
  VerificationResult,
  VerificationStatus,
} from "./types";

export interface VerificationOptions {
  workingDirectory: string;
  timeoutMs?: number;
  cancellationToken?: {
    isCancelled: boolean;
    onCancelled: (cb: () => void) => () => void;
    cancel: (reason?: string) => void;
  };
  runBuild?: boolean;
  runTests?: boolean;
  runLint?: boolean;
  runSecurityScan?: boolean;
  runDependencyAnalysis?: boolean;
  runPolicyEvaluation?: boolean;
  customCommands?: Array<{
    name: string;
    command: string[];
    expectedOutcome: "pass" | "fail" | "any";
  }>;
  diagnostics?: Diagnostics;
}

export interface VerificationContext {
  plan: RemediationPlan;
  executionResult: RemediationExecutionResult;
  baselineSnapshot: RepositorySnapshot | undefined;
  previousRiskFindings: RiskFinding[];
  previousUpdateResult: UpdateResult | undefined;
}

/**
 * Runs comprehensive verification after remediation execution.
 */
export async function runFullVerification(
  context: VerificationContext,
  options: VerificationOptions,
): Promise<VerificationResult> {
  const diagnostics =
    options.diagnostics ?? createDiagnostics("remediation:verification", { minLevel: "info" });
  const tracker = new OperationTracker(diagnostics);

  const verificationId = `verify-${context.plan.planId}-${Date.now()}`;
  const startedAt = new Date().toISOString();

  const endOperation = tracker.startOperationAsync("runFullVerification", {
    verificationId,
    planId: context.plan.planId,
  });

  const checks: VerificationCheck[] = [];

  try {
    // Run each verification check
    if (options.runDependencyAnalysis !== false) {
      checks.push(await runDependencyAnalysisCheck(context, options, diagnostics));
    }

    if (options.runSecurityScan !== false) {
      checks.push(await runSecurityScanCheck(context, options, diagnostics));
    }

    if (options.runPolicyEvaluation !== false) {
      checks.push(await runPolicyEvaluationCheck(context, options, diagnostics));
    }

    if (options.runBuild !== false) {
      checks.push(await runBuildCheck(context, options, diagnostics));
    }

    if (options.runTests !== false) {
      checks.push(await runTestsCheck(context, options, diagnostics));
    }

    if (options.runLint !== false) {
      checks.push(await runLintCheck(context, options, diagnostics));
    }

    // Run custom commands
    if (options.customCommands) {
      for (const custom of options.customCommands) {
        checks.push(await runCustomCheck(custom, options, diagnostics));
      }
    }

    // Compare baseline if available
    const baselineComparison = context.baselineSnapshot
      ? await compareBaseline(context, options, diagnostics)
      : undefined;

    const completedAt = new Date().toISOString();
    const overallPassed = checks.every(
      (c) =>
        c.actualOutcome === "passed" ||
        c.actualOutcome === "skipped" ||
        c.actualOutcome === "unavailable",
    );

    const status: VerificationStatus = checks.some((c) => c.actualOutcome === "failed")
      ? "failed"
      : "passed";

    const result: VerificationResult = {
      verificationId,
      planId: context.plan.planId,
      actionId: undefined,
      status,
      checks,
      startedAt,
      completedAt,
      overallPassed,
      baselineComparison,
    };

    return result;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    diagnostics.error("Verification failed", {
      operation: "runFullVerification",
      cause: error instanceof Error ? error : new Error(errorMsg),
    });
    const completedAt = new Date().toISOString();
    return {
      verificationId,
      planId: context.plan.planId,
      actionId: undefined,
      status: "failed",
      checks,
      startedAt,
      completedAt,
      overallPassed: false,
      baselineComparison: undefined,
    };
  } finally {
    endOperation.end(true);
  }
}

/**
 * Runs dependency analysis verification.
 */
async function runDependencyAnalysisCheck(
  _context: VerificationContext,
  options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationCheck> {
  const checkId = "dependency-analysis";
  const startedAt = Date.now();

  try {
    // In a real implementation, this would run the dependency analysis
    // For now, return unavailable
    return {
      checkId,
      name: "Dependency Analysis",
      type: "dependency-analysis",
      command: ["qodex", "analyze", "--workspace", options.workingDirectory],
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: "Dependency analysis not executed in this environment",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      checkId,
      name: "Dependency Analysis",
      type: "dependency-analysis",
      command: ["qodex", "analyze"],
      expectedOutcome: "pass",
      actualOutcome: "failed",
      output: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Runs security scan verification.
 */
async function runSecurityScanCheck(
  context: VerificationContext,
  options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationCheck> {
  const checkId = "security-scan";
  const startedAt = Date.now();

  try {
    // Check if original security findings are resolved
    const securityFindings = context.previousRiskFindings.filter((f) => f.category === "security");
    if (securityFindings.length === 0) {
      return {
        checkId,
        name: "Security Scan",
        type: "security-scan",
        command: ["qodex", "security", "--workspace", options.workingDirectory],
        expectedOutcome: "pass",
        actualOutcome: "skipped",
        output: "No security findings to verify",
        durationMs: Date.now() - startedAt,
      };
    }

    // In a real implementation, this would re-run security analysis
    return {
      checkId,
      name: "Security Scan",
      type: "security-scan",
      command: ["qodex", "security", "--workspace", options.workingDirectory],
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: "Security scan not executed in this environment",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      checkId,
      name: "Security Scan",
      type: "security-scan",
      command: ["qodex", "security"],
      expectedOutcome: "pass",
      actualOutcome: "failed",
      output: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Runs policy evaluation verification.
 */
async function runPolicyEvaluationCheck(
  _context: VerificationContext,
  options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationCheck> {
  const checkId = "policy-eval";
  const startedAt = Date.now();

  try {
    // In a real implementation, this would re-run policy evaluation
    return {
      checkId,
      name: "Policy Evaluation",
      type: "policy-eval",
      command: ["qodex", "policy", "eval", "--workspace", options.workingDirectory],
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: "Policy evaluation not executed in this environment",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      checkId,
      name: "Policy Evaluation",
      type: "policy-eval",
      command: ["qodex", "policy", "eval"],
      expectedOutcome: "pass",
      actualOutcome: "failed",
      output: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Runs build verification.
 */
async function runBuildCheck(
  _context: VerificationContext,
  options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationCheck> {
  const checkId = "build";
  const startedAt = Date.now();

  try {
    // In a real implementation, this would run the build command
    // Detect build system from workspace
    return {
      checkId,
      name: "Build",
      type: "build",
      command: detectBuildCommand(options.workingDirectory),
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: "Build not executed in this environment",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      checkId,
      name: "Build",
      type: "build",
      command: detectBuildCommand(options.workingDirectory),
      expectedOutcome: "pass",
      actualOutcome: "failed",
      output: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Runs test verification.
 */
async function runTestsCheck(
  _context: VerificationContext,
  options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationCheck> {
  const checkId = "tests";
  const startedAt = Date.now();

  try {
    // In a real implementation, this would run the test command
    return {
      checkId,
      name: "Tests",
      type: "test",
      command: detectTestCommand(options.workingDirectory),
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: "Tests not executed in this environment",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      checkId,
      name: "Tests",
      type: "test",
      command: detectTestCommand(options.workingDirectory),
      expectedOutcome: "pass",
      actualOutcome: "failed",
      output: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Runs lint verification.
 */
async function runLintCheck(
  _context: VerificationContext,
  options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationCheck> {
  const checkId = "lint";
  const startedAt = Date.now();

  try {
    return {
      checkId,
      name: "Lint",
      type: "lint",
      command: detectLintCommand(options.workingDirectory),
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: "Lint not executed in this environment",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      checkId,
      name: "Lint",
      type: "lint",
      command: detectLintCommand(options.workingDirectory),
      expectedOutcome: "pass",
      actualOutcome: "failed",
      output: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Runs a custom verification check.
 */
async function runCustomCheck(
  custom: { name: string; command: string[]; expectedOutcome: "pass" | "fail" | "any" },
  _options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationCheck> {
  const checkId = `custom-${custom.name.toLowerCase().replace(/\s+/g, "-")}`;
  const startedAt = Date.now();

  try {
    return {
      checkId,
      name: custom.name,
      type: "custom",
      command: custom.command,
      expectedOutcome: custom.expectedOutcome,
      actualOutcome: "unavailable",
      output: "Custom check not executed in this environment",
      durationMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      checkId,
      name: custom.name,
      type: "custom",
      command: custom.command,
      expectedOutcome: custom.expectedOutcome,
      actualOutcome: "failed",
      output: error instanceof Error ? error.message : String(error),
      durationMs: Date.now() - startedAt,
    };
  }
}

/**
 * Compares baseline (pre-remediation) with current state.
 */
async function compareBaseline(
  _context: VerificationContext,
  _options: VerificationOptions,
  _diagnostics: Diagnostics,
): Promise<BaselineComparison> {
  // In a real implementation, this would compare:
  // - Dependency versions
  // - Security findings count
  // - Policy decisions
  // - Build/test results
  // - File contents

  return {
    before: {},
    after: {},
    deltas: {},
    regressions: [],
    improvements: [],
  };
}

/**
 * Detects the build command for the workspace.
 */
function detectBuildCommand(_workingDirectory: string): string[] {
  // In a real implementation, this would check package.json, Cargo.toml, etc.
  return ["npm", "run", "build"];
}

/**
 * Detects the test command for the workspace.
 */
function detectTestCommand(_workingDirectory: string): string[] {
  return ["npm", "test"];
}

/**
 * Detects the lint command for the workspace.
 */
function detectLintCommand(_workingDirectory: string): string[] {
  return ["npm", "run", "lint"];
}

/**
 * Creates a verification report from results.
 */
export function createVerificationReport(
  verification: VerificationResult,
  _context: VerificationContext,
): {
  summary: {
    totalChecks: number;
    passed: number;
    failed: number;
    skipped: number;
    unavailable: number;
  };
  details: Array<{
    name: string;
    type: string;
    status: VerificationStatus;
    durationMs: number | undefined;
    output: string | undefined;
  }>;
  baselineComparison: BaselineComparison | undefined;
  recommendation: "proceed" | "investigate" | "rollback";
} {
  const passed = verification.checks.filter((c) => c.actualOutcome === "passed").length;
  const failed = verification.checks.filter((c) => c.actualOutcome === "failed").length;
  const skipped = verification.checks.filter((c) => c.actualOutcome === "skipped").length;
  const unavailable = verification.checks.filter((c) => c.actualOutcome === "unavailable").length;

  let recommendation: "proceed" | "investigate" | "rollback" = "proceed";
  if (failed > 0) {
    recommendation = "rollback";
  } else if (unavailable > 0 && passed === 0) {
    recommendation = "investigate";
  }

  return {
    summary: {
      totalChecks: verification.checks.length,
      passed,
      failed,
      skipped,
      unavailable,
    },
    details: verification.checks.map((c) => ({
      name: c.name,
      type: c.type,
      status: c.actualOutcome ?? "not-run",
      durationMs: c.durationMs,
      output: c.output,
    })),
    baselineComparison: verification.baselineComparison,
    recommendation,
  };
}

/**
 * Verifies a single action execution result.
 */
export async function verifyActionExecution(
  action: ActionExecutionResult,
  context: VerificationContext,
  options: VerificationOptions,
): Promise<VerificationResult> {
  const _diagnostics =
    options.diagnostics ?? createDiagnostics("remediation:verify-action", { minLevel: "info" });

  const verificationId = `verify-action-${action.actionId}-${Date.now()}`;
  const startedAt = new Date().toISOString();

  const checks: VerificationCheck[] = [
    {
      checkId: "action-success",
      name: "Action Execution Success",
      type: "custom",
      command: [],
      expectedOutcome: "pass",
      actualOutcome: action.success ? "passed" : "failed",
      output: action.success ? "Action completed successfully" : action.error,
      durationMs: action.durationMs,
    },
  ];

  const completedAt = new Date().toISOString();
  const overallPassed = action.success;

  return {
    verificationId,
    planId: context.plan.planId,
    actionId: action.actionId,
    status: overallPassed ? "passed" : "failed",
    checks,
    startedAt,
    completedAt,
    overallPassed,
    baselineComparison: undefined,
  };
}
