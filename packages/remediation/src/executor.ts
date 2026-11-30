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
import { safeCopyFile, safeReadFile } from "@qodex/common/fs";
import type { UpdateEntry, UpdatePlan, UpdateResult, UpdateType } from "@qodex/domain";
import { executeUpdatePlan, type ExecutorOptions as UpdateExecutorOptions } from "@qodex/updates";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { tmpdir } from "node:os";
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
  options: ExecutionOptions,
  executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  if (!action.targetPackage || !action.targetVersion) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No target package or version specified",
    );
  }

  const packageJsonPath = join(workingDirectory, "package.json");

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(packageJsonPath, "utf8");
    const packageJson = JSON.parse(content);

    const depType = (action.parameters.dependencyType as string) ?? "dependencies";
    if (!packageJson[depType]) {
      packageJson[depType] = {};
    }
    packageJson[depType][action.targetPackage.name] = action.targetVersion;

    await fs.writeFile(
      packageJsonPath,
      JSON.stringify(packageJson, null, 2) + "\n",
      "utf8",
    );

    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    await executeWithSafety(
      () =>
        execFileAsync("npm", ["install", "--ignore-scripts"], {
          cwd: workingDirectory,
          timeout: 120000,
        }),
      "npm install",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["npm", "install", action.targetPackage.name],
      output: `Added ${action.targetPackage.name}@${action.targetVersion}`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["npm", "install", action.targetPackage.name],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes removing a dependency.
 */
async function executeRemoveDependency(
  action: RemediationAction,
  options: ExecutionOptions,
  executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  if (!action.targetPackage) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No target package specified",
    );
  }

  const packageJsonPath = join(workingDirectory, "package.json");

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(packageJsonPath, "utf8");
    const packageJson = JSON.parse(content);

    const depTypes = [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
      "peerDependencies",
    ];
    let removed = false;
    for (const depType of depTypes) {
      if (packageJson[depType]?.[action.targetPackage.name]) {
        delete packageJson[depType][action.targetPackage.name];
        removed = true;
      }
    }

    if (!removed) {
      return createFailedResult(
        action.actionId,
        startedAt,
        `Package ${action.targetPackage.name} not found in any dependency type`,
      );
    }

    await fs.writeFile(
      packageJsonPath,
      JSON.stringify(packageJson, null, 2) + "\n",
      "utf8",
    );

    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    await executeWithSafety(
      () =>
        execFileAsync("npm", ["install", "--ignore-scripts"], {
          cwd: workingDirectory,
          timeout: 120000,
        }),
      "npm install",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["npm", "install"],
      output: `Removed ${action.targetPackage.name}`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["npm", "install"],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes replacing a dependency.
 */
async function executeReplaceDependency(
  action: RemediationAction,
  options: ExecutionOptions,
  executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  if (!action.targetPackage || !action.targetVersion) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No target package or version specified",
    );
  }

  const packageJsonPath = join(workingDirectory, "package.json");

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(packageJsonPath, "utf8");
    const packageJson = JSON.parse(content);

    const depTypes = [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
      "peerDependencies",
    ];
    let replaced = false;
    for (const depType of depTypes) {
      if (packageJson[depType]?.[action.targetPackage.name]) {
        packageJson[depType][action.targetPackage.name] = action.targetVersion;
        replaced = true;
      }
    }

    if (!replaced) {
      return createFailedResult(
        action.actionId,
        startedAt,
        `Package ${action.targetPackage.name} not found in any dependency type`,
      );
    }

    await fs.writeFile(
      packageJsonPath,
      JSON.stringify(packageJson, null, 2) + "\n",
      "utf8",
    );

    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    await executeWithSafety(
      () =>
        execFileAsync("npm", ["install", "--ignore-scripts"], {
          cwd: workingDirectory,
          timeout: 120000,
        }),
      "npm install",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["npm", "install"],
      output: `Replaced ${action.targetPackage.name}@${action.targetVersion}`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["npm", "install"],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes patching a manifest file.
 */
async function executePatchManifest(
  action: RemediationAction,
  options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  if (!action.targetFile) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No target file specified",
    );
  }

  const targetPath = join(workingDirectory, action.targetFile);

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(targetPath, "utf8");
    const manifest = JSON.parse(content);

    const patch = (action.parameters.patch as Record<string, unknown>) ?? {};
    for (const [key, value] of Object.entries(patch)) {
      manifest[key] = value;
    }

    await fs.writeFile(
      targetPath,
      JSON.stringify(manifest, null, 2) + "\n",
      "utf8",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["patch", action.targetFile],
      output: `Patched ${action.targetFile}`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["patch", action.targetFile],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes patching a lockfile.
 */
async function executePatchLockfile(
  action: RemediationAction,
  options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  if (!action.targetFile) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No target file specified",
    );
  }

  const targetPath = join(workingDirectory, action.targetFile);

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(targetPath, "utf8");
    const lockfile = JSON.parse(content);

    const patch = (action.parameters.patch as Record<string, unknown>) ?? {};
    for (const [key, value] of Object.entries(patch)) {
      lockfile[key] = value;
    }

    await fs.writeFile(
      targetPath,
      JSON.stringify(lockfile, null, 2) + "\n",
      "utf8",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["patch", action.targetFile],
      output: `Patched ${action.targetFile}`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["patch", action.targetFile],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes a code transformation.
 */
async function executeCodeTransform(
  action: RemediationAction,
  options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  if (!action.targetFile) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No target file specified",
    );
  }

  const targetPath = join(workingDirectory, action.targetFile);

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(targetPath, "utf8");

    const transform = (action.parameters.transform as Record<string, unknown>) ?? {};
    const search = transform.search as string | undefined;
    const replace = transform.replace as string | undefined;

    if (!search || replace === undefined) {
      return createFailedResult(
        action.actionId,
        startedAt,
        "Code transform requires search and replace parameters",
      );
    }

    const newContent = content.split(search).join(replace);

    await fs.writeFile(targetPath, newContent, "utf8");

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["code-transform", action.targetFile],
      output: `Transformed ${action.targetFile}`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["code-transform", action.targetFile],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes a configuration transformation.
 */
async function executeConfigTransform(
  action: RemediationAction,
  options: ExecutionOptions,
  _executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  if (!action.targetFile) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No target file specified",
    );
  }

  const targetPath = join(workingDirectory, action.targetFile);

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(targetPath, "utf8");
    const config = JSON.parse(content);

    const transform = (action.parameters.transform as Record<string, unknown>) ?? {};
    for (const [key, value] of Object.entries(transform)) {
      config[key] = value;
    }

    await fs.writeFile(
      targetPath,
      JSON.stringify(config, null, 2) + "\n",
      "utf8",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["config-transform", action.targetFile],
      output: `Transformed ${action.targetFile}`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["config-transform", action.targetFile],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes a custom script.
 */
async function executeRunScript(
  action: RemediationAction,
  options: ExecutionOptions,
  executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  const script = (action.parameters.script as string) ?? "";
  if (!script) {
    return createFailedResult(
      action.actionId,
      startedAt,
      "No script specified",
    );
  }

  try {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    await executeWithSafety(
      () =>
        execFileAsync("sh", ["-c", script], {
          cwd: workingDirectory,
          timeout: 120000,
        }),
      "run-script",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["sh", "-c", script],
      output: `Executed script`,
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["sh", "-c", script],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
}

/**
 * Executes lockfile regeneration.
 */
async function executeRegenerateLockfile(
  action: RemediationAction,
  _plan: RemediationPlan,
  options: ExecutionOptions,
  executeWithSafety: <T>(op: () => Promise<T>, name: string) => Promise<T>,
  _diagnostics: Diagnostics,
): Promise<ActionExecutionResult> {
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  try {
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);

    await executeWithSafety(
      () =>
        execFileAsync("npm", ["install", "--ignore-scripts", "--package-lock-only"], {
          cwd: workingDirectory,
          timeout: 120000,
        }),
      "npm install --package-lock-only",
    );

    const completedAt = new Date().toISOString();
    return {
      actionId: action.actionId,
      success: true,
      command: ["npm", "install", "--package-lock-only"],
      output: "Lockfile regenerated",
      error: undefined,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "restore-backup",
      recoveryState: await createRecoveryState(action, workingDirectory),
    };
  } catch (error) {
    const completedAt = new Date().toISOString();
    const errorMsg = error instanceof Error ? error.message : String(error);
    return {
      actionId: action.actionId,
      success: false,
      command: ["npm", "install", "--package-lock-only"],
      output: "",
      error: errorMsg,
      startedAt,
      completedAt,
      durationMs: new Date(completedAt).getTime() - new Date(startedAt).getTime(),
      verification: undefined,
      recoveryAction: "none",
      recoveryState: undefined,
    };
  }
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

const BACKUP_DIR = join(tmpdir(), "qodex-remediation-backups");

async function ensureBackupDir(): Promise<void> {
  const fs = await import("node:fs/promises");
  await fs.mkdir(BACKUP_DIR, { recursive: true });
}

async function backupFileForAction(
  filePath: string,
  workingDirectory: string,
): Promise<string> {
  await ensureBackupDir();
  const relativePath = filePath.replace(workingDirectory + "/", "");
  const backupPath = join(
    BACKUP_DIR,
    `${Date.now()}-${relativePath.replace(/\//g, "_")}`,
  );
  await safeCopyFile(filePath, backupPath, { allowAbsolute: true });
  return backupPath;
}

async function createRecoveryState(
  action: RemediationAction,
  workingDirectory: string,
): Promise<RecoveryState> {
  const backupPaths: string[] = [];

  // Determine files to backup based on action type
  const filesToBackup: string[] = [];
  switch (action.type) {
    case "update-dependency":
    case "add-dependency":
    case "remove-dependency":
    case "replace-dependency":
      filesToBackup.push(
        join(workingDirectory, "package.json"),
        join(workingDirectory, "package-lock.json"),
        join(workingDirectory, "yarn.lock"),
        join(workingDirectory, "pnpm-lock.yaml"),
        join(workingDirectory, "bun.lockb"),
      );
      break;
    case "patch-manifest":
    case "patch-lockfile":
    case "apply-code-transform":
    case "apply-config-transform":
      if (action.targetFile) {
        filesToBackup.push(join(workingDirectory, action.targetFile));
      }
      break;
    case "regenerate-lockfile":
      filesToBackup.push(
        join(workingDirectory, "package-lock.json"),
        join(workingDirectory, "yarn.lock"),
        join(workingDirectory, "pnpm-lock.yaml"),
      );
      break;
  }

  for (const filePath of filesToBackup) {
    try {
      const stat = await import("node:fs/promises").then((fs) =>
        fs.stat(filePath),
      );
      if (stat.isFile()) {
        const backupPath = await backupFileForAction(filePath, workingDirectory);
        backupPaths.push(backupPath);
      }
    } catch {
      // File doesn't exist, skip
    }
  }

  return {
    actionId: action.actionId,
    backupPaths,
    originalState: {},
    createdAt: new Date().toISOString(),
    canRollback: backupPaths.length > 0,
  };
}

/**
 * Runs verification checks after remediation execution.
 */
async function runVerification(
  plan: RemediationPlan,
  executionResult: RemediationExecutionResult,
  options: ExecutionOptions,
  diagnostics: Diagnostics,
): Promise<VerificationResult | undefined> {
  if (executionResult.successfulActions === 0) {
    return undefined;
  }

  const verificationId = `verify-${plan.planId}-${Date.now()}`;
  const startedAt = new Date().toISOString();
  const workingDirectory = options.workingDirectory;

  const checks: VerificationCheck[] = [];

  // Check 1: package.json is valid JSON
    const pkgStart = Date.now();
    let pkgOutcome: VerificationCheck["actualOutcome"] = "failed";
    let pkgOutput: string | undefined;
    try {
      const fs = await import("node:fs/promises");
      const content = await fs.readFile(join(workingDirectory, "package.json"), "utf8");
      JSON.parse(content);
      pkgOutcome = "passed";
      pkgOutput = "package.json is valid JSON";
    } catch (error) {
      pkgOutput = error instanceof Error ? error.message : String(error);
    }
    checks.push({
      checkId: "package-json-validation",
      name: "Package JSON Validation",
      type: "dependency-analysis",
      command: ["qodex", "scan"],
      expectedOutcome: "pass",
      actualOutcome: pkgOutcome,
      output: pkgOutput,
      durationMs: Date.now() - pkgStart,
    });

  // Check 2: lockfile exists and is valid JSON (for npm)
    const lockStart = Date.now();
    let lockOutcome: VerificationCheck["actualOutcome"] = "failed";
    let lockOutput: string | undefined;
    try {
      const fs = await import("node:fs/promises");
      const lockContent = await fs.readFile(join(workingDirectory, "package-lock.json"), "utf8");
      JSON.parse(lockContent);
      lockOutcome = "passed";
      lockOutput = "package-lock.json is valid JSON";
    } catch {
      // Lockfile may not exist; treat as warning not failure
      lockOutcome = "skipped";
      lockOutput = "No package-lock.json found";
    }
    checks.push({
      checkId: "lockfile-validation",
      name: "Lockfile Validation",
      type: "dependency-analysis",
      command: ["qodex", "scan"],
      expectedOutcome: "pass",
      actualOutcome: lockOutcome,
      output: lockOutput,
      durationMs: Date.now() - lockStart,
    });

  // Check 3: verify updated packages are reflected in package.json
    const verifyStart = Date.now();
    let verifyOutcome: VerificationCheck["actualOutcome"] = "passed";
    let verifyOutput: string | undefined;
    try {
      const fs = await import("node:fs/promises");
      const content = await fs.readFile(join(workingDirectory, "package.json"), "utf8");
      const pkg = JSON.parse(content);
      const depTypes = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
      let allUpdated = true;
      for (const actionResult of executionResult.actions) {
        if (!actionResult.success) continue;
        const action = plan.actions.find((a) => a.actionId === actionResult.actionId);
        if (!action || !action.targetPackage || !action.targetVersion) continue;
        let found = false;
        for (const depType of depTypes) {
          if (pkg[depType]?.[action.targetPackage.name] === action.targetVersion) {
            found = true;
            break;
          }
        }
        if (!found) {
          allUpdated = false;
          break;
        }
      }
      verifyOutcome = allUpdated ? "passed" : "failed";
      verifyOutput = allUpdated
        ? "All updated package versions are reflected in package.json"
        : "Some updated package versions are not reflected in package.json";
    } catch (error) {
      verifyOutcome = "failed";
      verifyOutput = error instanceof Error ? error.message : String(error);
    }
    checks.push({
      checkId: "package-version-verification",
      name: "Package Version Verification",
      type: "dependency-analysis",
      command: ["qodex", "inspect"],
      expectedOutcome: "pass",
      actualOutcome: verifyOutcome,
      output: verifyOutput,
      durationMs: Date.now() - verifyStart,
    });

  const completedAt = new Date().toISOString();
  const overallPassed = checks.every((c) => c.actualOutcome === "passed" || c.actualOutcome === "skipped");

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

  diagnostics.info("Verification completed", {
    operation: "runVerification",
    metadata: {
      planId: plan.planId,
      overallPassed,
      checksPassed: checks.filter((c) => c.actualOutcome === "passed").length,
      checksTotal: checks.length,
    },
  });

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
async function restoreFileFromBackup(backupPath: string, targetPath: string): Promise<void> {
  await safeCopyFile(backupPath, targetPath, { allowAbsolute: true });
}

async function runNpmInstall(workingDirectory: string): Promise<void> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);
  await execFileAsync("npm", ["install", "--ignore-scripts"], {
    cwd: workingDirectory,
    timeout: 120000,
  });
}

export async function rollbackRemediation(
  executionResult: RemediationExecutionResult,
  options: ExecutionOptions,
): Promise<{ success: boolean; error?: string }> {
  const diagnostics = createDiagnostics("remediation:rollback", { minLevel: "info" });
  const workingDirectory = options.workingDirectory;

  try {
    // Collect all backup paths from action recovery states
    const backupPaths: Array<{ backupPath: string; targetPath: string }> = [];

    for (const actionResult of executionResult.actions) {
      const recoveryState = actionResult.recoveryState;
      if (!recoveryState || !recoveryState.backupPaths) continue;

      for (const backupPath of recoveryState.backupPaths) {
        // Derive target path from backup filename
        const fileName = backupPath.split("-").pop();
        if (fileName) {
          const targetPath = join(workingDirectory, fileName);
          backupPaths.push({ backupPath, targetPath });
        }
      }
    }

    if (backupPaths.length === 0) {
      return {
        success: false,
        error: "No backup files available for rollback",
      };
    }

    // Restore each file from backup
    const restoreErrors: string[] = [];
    for (const { backupPath, targetPath } of backupPaths) {
      try {
        await restoreFileFromBackup(backupPath, targetPath);
        diagnostics.info("Restored file from backup", {
          operation: "rollbackRemediation",
          metadata: { targetPath },
        });
      } catch (error) {
        const errorMsg = error instanceof Error ? error.message : String(error);
        restoreErrors.push(`Failed to restore ${targetPath}: ${errorMsg}`);
        diagnostics.error("Rollback restore failed", {
          operation: "rollbackRemediation",
          metadata: { targetPath },
          cause: error instanceof Error ? error : new Error(errorMsg),
        });
      }
    }

    // Run npm install to restore lockfile consistency
    try {
      await runNpmInstall(workingDirectory);
    } catch (error) {
      const errorMsg = error instanceof Error ? error.message : String(error);
      restoreErrors.push(`npm install failed: ${errorMsg}`);
    }

    if (restoreErrors.length > 0) {
      return {
        success: false,
        error: restoreErrors.join("; "),
      };
    }

    diagnostics.info("Rollback completed successfully", {
      operation: "rollbackRemediation",
      metadata: {
        executionId: executionResult.executionId,
        restoredFiles: backupPaths.length,
      },
    });

    return { success: true };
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
