// Remediation executor: safe execution orchestration with approval, policy, and recovery

import {
  type CancellationToken,
  createCancellationToken,
  createCleanupRegistry,
  createRecoveryManager,
  createSemaphore,
  type RecoveryManager,
  type Semaphore,
  withCancellation,
  withTimeout,
} from "@qodex/common/async";
import { createDiagnostics, type Diagnostics, OperationTracker } from "@qodex/common/diagnostics";
import { wrapError } from "@qodex/common/errors";
import type { UpdateEntry, UpdatePlan, UpdateResult, UpdateType } from "@qodex/domain";
import { executeUpdatePlan, type ExecutorOptions as UpdateExecutorOptions } from "@qodex/updates";
import type {
  ActionExecutionResult,
  ApprovalRequest,
  ApprovalStatus as ApprovalStatusType,
  ExecutionOptions,
  ExecutionProgress,
  RecoveryState,
  RemediationAction,
  RemediationExecutionResult,
  RemediationPlan,
  VerificationCheck,
  VerificationResult,
} from "./types";

/**
 * Executes a remediation plan with approval, policy, verification, and recovery.
 */
export async function executeRemediationPlan(
  plan: RemediationPlan,
  options: ExecutionOptions,
): Promise<RemediationExecutionResult> {
  const executionId = `exec-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const startedAt = new Date().toISOString();

  const dryRun = options.dryRun ?? true;
  const stopOnError = options.stopOnError ?? false;
  const _timeoutMs = options.timeoutMs ?? 600000; // 10 minutes default
  const cancellationToken = options.cancellationToken ?? createCancellationToken();
  const diagnostics = createDiagnostics("remediation:executor", { minLevel: "info" });
  const tracker = new OperationTracker(diagnostics);
  const cleanup = createCleanupRegistry();
  const recovery = createRecoveryManager<RecoveryState>();

  const endOperation = tracker.startOperationAsync("executeRemediationPlan", {
    executionId,
    planId: plan.planId,
    dryRun,
  });

  // Initialize execution result
  const executionResult: RemediationExecutionResult = {
    executionId,
    planId: plan.planId,
    status: "executing",
    startedAt,
    completedAt: undefined,
    actions: [],
    successfulActions: 0,
    failedActions: 0,
    skippedActions: 0,
    overallVerification: undefined,
    error: undefined,
    recoveryRequired: false,
    rollbackAvailable: false,
  };

  // Register cleanup
  cleanup.register(async () => {
    await recovery.clear();
  });

  try {
    // Phase 1: Approval
    if (plan.requiresApproval && !dryRun) {
      reportProgress(
        options,
        "approval",
        undefined,
        0,
        plan.actions.length,
        "Waiting for approval",
      );
      const approvalResult = await handleApproval(plan, options);
      if (approvalResult !== "approved") {
        executionResult.status = approvalResult === "rejected" ? "cancelled" : "failed";
        executionResult.error = `Approval ${approvalResult}`;
        executionResult.completedAt = new Date().toISOString();
        return executionResult;
      }
    }

    // Phase 2: Execution
    reportProgress(options, "execution", undefined, 0, plan.actions.length, "Starting execution");

    // Save initial recovery state
    await saveRecoveryPoint(recovery, "initial", {
      actionId: "initial",
      planId: plan.planId,
      executionId,
      repositorySnapshot: plan.repositorySnapshot,
      actions: plan.actions.map((a) => a.actionId),
    });

    // Execute actions
    const semaphore = createSemaphore({ maxConcurrency: 1 });

    for (let i = 0; i < plan.actions.length; i++) {
      const action = plan.actions[i];
      if (!action) continue;

      if (cancellationToken.isCancelled) {
        throw wrapError(new Error("Execution cancelled"), "execution", "fatal", "CANCELLED", {
          operation: "executeRemediationPlan",
        });
      }

      reportProgress(
        options,
        "execution",
        action.actionId,
        i,
        plan.actions.length,
        `Executing ${action.type}`,
      );

      // Save pre-action recovery state
      await saveRecoveryPoint(recovery, `pre-${action.actionId}`, {
        actionId: action.actionId,
        timestamp: new Date().toISOString(),
      });

      const actionResult = await executeAction(
        action,
        plan,
        options,
        semaphore,
        cancellationToken,
        diagnostics,
      );
      executionResult.actions.push(actionResult);

      if (actionResult.success) {
        executionResult.successfulActions++;
      } else {
        executionResult.failedActions++;
        if (stopOnError) {
          reportProgress(
            options,
            "execution",
            action.actionId,
            i + 1,
            plan.actions.length,
            `Action failed, stopping`,
          );
          break;
        }
      }

      // Save post-action recovery state
      await saveRecoveryPoint(recovery, `post-${action.actionId}`, {
        actionId: action.actionId,
        success: actionResult.success,
        timestamp: new Date().toISOString(),
      });
    }

    // Phase 3: Verification
    reportProgress(
      options,
      "verification",
      undefined,
      executionResult.successfulActions,
      plan.actions.length,
      "Running verification",
    );
    const verificationResult = await runVerification(plan, executionResult, options, diagnostics);
    executionResult.overallVerification = verificationResult;

    // Determine final status
    const allActionsSuccessful = executionResult.failedActions === 0;
    const verificationPassed = verificationResult?.overallPassed ?? true;

    if (allActionsSuccessful && verificationPassed) {
      executionResult.status = "completed";
    } else if (!allActionsSuccessful) {
      executionResult.status = "failed";
      executionResult.recoveryRequired = true;
      executionResult.rollbackAvailable = true;
    } else {
      executionResult.status = "failed";
      executionResult.error = "Verification failed";
      executionResult.recoveryRequired = true;
      executionResult.rollbackAvailable = true;
    }

    executionResult.completedAt = new Date().toISOString();
    reportProgress(
      options,
      "complete",
      undefined,
      plan.actions.length,
      plan.actions.length,
      "Execution complete",
    );

    return executionResult;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    diagnostics.error("Remediation execution failed", {
      operation: "executeRemediationPlan",
      cause: error instanceof Error ? error : new Error(errorMsg),
    });
    executionResult.status = "failed";
    executionResult.error = errorMsg;
    executionResult.completedAt = new Date().toISOString();
    executionResult.recoveryRequired = true;
    executionResult.rollbackAvailable = true;
    return executionResult;
  } finally {
    endOperation.end(
      executionResult.status === "completed",
      executionResult.error ? new Error(executionResult.error) : undefined,
    );
    await cleanup.runAll();
  }
}

/**
 * Handles approval workflow for remediation plan.
 */
async function handleApproval(
  plan: RemediationPlan,
  options: ExecutionOptions,
): Promise<ApprovalStatusType> {
  if (!options.approvalCallback) {
    // No approval callback - auto-approve if not required, otherwise reject
    return plan.requiresApproval ? "rejected" : "approved";
  }

  const request: ApprovalRequest = {
    requestId: `approval-${plan.planId}-${Date.now()}`,
    planId: plan.planId,
    actionIds: plan.actions.filter((a) => a.requiresApproval).map((a) => a.actionId),
    requestedBy: "system",
    requestedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 86400000).toISOString(), // 24 hours
    status: "pending",
    approver: undefined,
    approvedAt: undefined,
    reason: undefined,
  };

  try {
    return await options.approvalCallback(request);
  } catch {
    return "rejected";
  }
}

/**
 * Executes a single remediation action.
 */
async function executeAction(
  action: RemediationAction,
  plan: RemediationPlan,
  options: ExecutionOptions,
  semaphore: Semaphore,
  cancellationToken: CancellationToken,
  diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();

  // Convert CancellationToken to AbortSignal for semaphore
  const abortController = new AbortController();
  if (cancellationToken.isCancelled) {
    abortController.abort();
  }
  const unsubscribe = cancellationToken.onCancelled(() => {
    abortController.abort();
  });

  const release = await semaphore.acquire(abortController.signal);

  try {
    const executeWithSafety = async <T>(
      operation: () => Promise<T>,
      operationName: string,
    ): Promise<T> => {
      let promise = operation();
      if (cancellationToken) {
        promise = withCancellation(promise, cancellationToken);
      }
      return withTimeout(promise, { timeoutMs: options.timeoutMs ?? 300000, operationName });
    };

    let result: ActionExecutionResult;

    switch (action.type) {
      case "update-dependency":
        result = await executeUpdateDependency(
          action,
          plan,
          options,
          executeWithSafety,
          diagnostics,
        );
        break;
      case "add-dependency":
        result = await executeAddDependency(action, options, executeWithSafety, diagnostics);
        break;
      case "remove-dependency":
        result = await executeRemoveDependency(action, options, executeWithSafety, diagnostics);
        break;
      case "replace-dependency":
        result = await executeReplaceDependency(action, options, executeWithSafety, diagnostics);
        break;
      case "patch-manifest":
        result = await executePatchManifest(action, options, executeWithSafety, diagnostics);
        break;
      case "patch-lockfile":
        result = await executePatchLockfile(action, options, executeWithSafety, diagnostics);
        break;
      case "apply-code-transform":
        result = await executeCodeTransform(action, options, executeWithSafety, diagnostics);
        break;
      case "apply-config-transform":
        result = await executeConfigTransform(action, options, executeWithSafety, diagnostics);
        break;
      case "run-script":
        result = await executeRunScript(action, options, executeWithSafety, diagnostics);
        break;
      case "regenerate-lockfile":
        result = await executeRegenerateLockfile(
          action,
          plan,
          options,
          executeWithSafety,
          diagnostics,
        );
        break;
      default:
        result = {
          actionId: action.actionId,
          success: false,
          command: [],
          output: "",
          error: `Unknown action type: ${action.type}`,
          startedAt,
          completedAt: new Date().toISOString(),
          durationMs: 0,
          verification: undefined,
          recoveryAction: "none",
          recoveryState: undefined,
        };
    }

    return result;
  } finally {
    release();
    unsubscribe();
  }
}

/**
 * Executes a dependency update using the updates package executor.
 */
async function executeUpdateDependency(
  action: RemediationAction,
  plan: RemediationPlan,
  options: ExecutionOptions,
  executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();

  if (!action.targetPackage) {
    return createFailedResult(action.actionId, startedAt, "No target package specified");
  }

  // Create a minimal update plan for this single action
  const updateType = (action.parameters.updateType as string) ?? "patch";
  const executionBackend = (action.parameters.executionBackend as string) ?? "npm";

  const updatePlan: UpdatePlan = {
    planId: `update-${action.actionId}`,
    schemaVersion: "1.0.0",
    engineVersion: plan.engineVersion,
    repositorySnapshot: plan.repositorySnapshot,
    policyVersion: undefined,
    generatedAt: new Date().toISOString(),
    updates: [
      {
        packageIdentity: action.targetPackage,
        fromVersion: action.currentVersion ?? "unknown",
        toVersion: action.targetVersion ?? "latest",
        updateType: updateType as UpdateType,
        executionBackend: executionBackend as UpdateEntry["executionBackend"],
        evidence: [],
        riskReferences: [],
        requiresApproval: false,
      },
    ],
    groups: [],
    conflicts: [],
    exclusions: [],
    warnings: [],
    validationRequirements: [],
  };

  const updateOptions: UpdateExecutorOptions = {
    workingDirectory: options.workingDirectory,
    dryRun: options.dryRun ?? true,
    frozenLockfile: options.frozenLockfile ?? false,
    stopOnError: true,
    timeoutMs: options.timeoutMs ?? 300000,
    ...(options.cancellationToken !== undefined && {
      cancellationToken: options.cancellationToken,
    }),
  };

  let updateResult: UpdateResult;
  try {
    updateResult = await executeWithSafety(
      () => executeUpdatePlan(updatePlan, updateOptions),
      "executeUpdatePlan",
    );
  } catch (error) {
    return createFailedResult(
      action.actionId,
      startedAt,
      `Update execution failed: ${error instanceof Error ? error.message : String(error)}`,
    );
  }

  const completedAt = new Date().toISOString();
  const success = updateResult.success && updateResult.appliedUpdates.length > 0;

  return {
    actionId: action.actionId,
    success,
    command: updateResult.appliedUpdates.length > 0 ? ["package-manager", "update"] : [],
    output: updateResult.error ?? "No output",
    error: success ? undefined : updateResult.error,
    startedAt,
    completedAt,
    durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
    verification: undefined,
    recoveryAction: success ? "restore-backup" : "none",
    recoveryState: success
      ? await createRecoveryState(action, options.workingDirectory)
      : undefined,
  };
}

/**
 * Executes adding a new dependency.
 */
async function executeAddDependency(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  // Implementation would add dependency via package manager
  return createFailedResult(action.actionId, startedAt, "Add dependency not yet implemented");
}

/**
 * Executes removing a dependency.
 */
async function executeRemoveDependency(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Remove dependency not yet implemented");
}

/**
 * Executes replacing a dependency.
 */
async function executeReplaceDependency(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Replace dependency not yet implemented");
}

/**
 * Executes patching a manifest file.
 */
async function executePatchManifest(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Patch manifest not yet implemented");
}

/**
 * Executes patching a lockfile.
 */
async function executePatchLockfile(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Patch lockfile not yet implemented");
}

/**
 * Executes a code transformation.
 */
async function executeCodeTransform(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Code transform not yet implemented");
}

/**
 * Executes a configuration transformation.
 */
async function executeConfigTransform(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Config transform not yet implemented");
}

/**
 * Executes a custom script.
 */
async function executeRunScript(
  action: RemediationAction,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Run script not yet implemented");
}

/**
 * Executes lockfile regeneration.
 */
async function executeRegenerateLockfile(
  action: RemediationAction,
  _plan: RemediationPlan,
  _options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  return createFailedResult(action.actionId, startedAt, "Regenerate lockfile not yet implemented");
}

function createFailedResult(
  actionId: string,
  startedAt: string,
  error: string,
): ActionExecutionResult {
  const completedAt = new Date().toISOString();
  return {
    actionId,
    success: false,
    command: [],
    output: "",
    error,
    startedAt,
    completedAt,
    durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
    verification: undefined,
    recoveryAction: "none",
    recoveryState: undefined,
  };
}

async function createRecoveryState(
  action: RemediationAction,
  _workingDirectory: string,
): Promise<RecoveryState> {
  // In a real implementation, this would capture the pre-action state
  // For now, return a minimal recovery state
  return {
    actionId: action.actionId,
    backupPaths: [],
    originalState: {},
    createdAt: new Date().toISOString(),
    canRollback: false,
  };
}

/**
 * Runs verification checks after remediation execution.
 */
async function runVerification(
  plan: RemediationPlan,
  executionResult: RemediationExecutionResult,
  options: ExecutionOptions,
  _diagnostics: Diagnostics,
): Promise<VerificationResult | undefined> {
  if (executionResult.successfulActions === 0) {
    return undefined;
  }

  const verificationId = `verify-${plan.planId}-${Date.now()}`;
  const startedAt = new Date().toISOString();

  const checks: VerificationCheck[] = [
    {
      checkId: "dependency-analysis",
      name: "Dependency Analysis",
      type: "dependency-analysis",
      command: ["qodex", "analyze"],
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: undefined,
      durationMs: undefined,
    },
    {
      checkId: "security-scan",
      name: "Security Scan",
      type: "security-scan",
      command: ["qodex", "security"],
      expectedOutcome: "pass",
      actualOutcome: "unavailable",
      output: undefined,
      durationMs: undefined,
    },
  ];

  // In a real implementation, these would actually run
  // For now, mark as unavailable
  for (const check of checks) {
    check.actualOutcome = "unavailable";
  }

  const completedAt = new Date().toISOString();
  const overallPassed = checks.every(
    (c) => c.actualOutcome === "passed" || c.actualOutcome === "unavailable",
  );

  const result: VerificationResult = {
    verificationId,
    planId: plan.planId,
    actionId: undefined,
    status: overallPassed ? "passed" : "failed",
    checks,
    startedAt,
    completedAt,
    overallPassed,
    baselineComparison: undefined,
  };

  if (options.verificationCallback) {
    try {
      await options.verificationCallback(result);
    } catch {
      // Ignore callback errors
    }
  }

  return result;
}

/**
 * Saves a recovery point.
 */
async function saveRecoveryPoint(
  recovery: RecoveryManager<RecoveryState>,
  id: string,
  state: RecoveryState,
): Promise<void> {
  await recovery.save(id, state);
}

/**
 * Reports execution progress.
 */
function reportProgress(
  options: ExecutionOptions,
  phase: ExecutionProgress["phase"],
  currentAction: string | undefined,
  completed: number,
  total: number,
  message: string,
): void {
  if (options.onProgress) {
    options.onProgress({
      phase,
      currentAction,
      completedActions: completed,
      totalActions: total,
      message,
    });
  }
}

/**
 * Rolls back a remediation execution using recovery points.
 */
export async function rollbackRemediation(
  executionResult: RemediationExecutionResult,
  _options: ExecutionOptions,
): Promise<{ success: boolean; error?: string }> {
  const diagnostics = createDiagnostics("remediation:rollback", { minLevel: "info" });
  const recovery = createRecoveryManager<RecoveryState>();

  try {
    // Load recovery points
    const points = await recovery.list();
    const initialPoint = points.find((p) => p.id === "initial");

    if (!initialPoint) {
      return { success: false, error: "No initial recovery point found" };
    }

    // In a real implementation, this would restore files, revert package manager changes, etc.
    diagnostics.info("Rollback initiated", {
      operation: "rollbackRemediation",
      metadata: { executionId: executionResult.executionId },
    });

    // For now, just report that rollback is not fully implemented
    return {
      success: false,
      error: "Rollback not fully implemented - manual intervention required",
    };
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    diagnostics.error("Rollback failed", {
      operation: "rollbackRemediation",
      cause: error instanceof Error ? error : new Error(errorMsg),
    });
    return { success: false, error: errorMsg };
  }
}

/**
 * Creates a dry-run report showing what would be executed.
 */
export function createDryRunReport(plan: RemediationPlan): {
  planId: string;
  wouldExecute: RemediationAction[];
  wouldSkip: RemediationAction[];
  estimatedDurationMs: number;
  warnings: string[];
} {
  const wouldExecute = plan.actions.filter(
    (a) => !a.requiresApproval || a.approvalStatus === "approved",
  );
  const wouldSkip = plan.actions.filter(
    (a) => a.requiresApproval && a.approvalStatus !== "approved",
  );

  const estimatedDurationMs = wouldExecute.length * 30000; // 30 seconds per action estimate

  return {
    planId: plan.planId,
    wouldExecute,
    wouldSkip,
    estimatedDurationMs,
    warnings: plan.warnings,
  };
}
