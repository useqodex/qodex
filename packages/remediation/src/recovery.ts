// Remediation recovery: rollback, state restoration, and manual recovery guidance

import {
  createRecoveryManager,
  type RecoveryManager,
  type RecoveryPoint,
} from "@qodex/common/async";
import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import type {
  ActionExecutionResult,
  RecoveryState,
  RemediationAction,
  RemediationExecutionResult,
  RemediationPlan,
} from "./types";

export interface RecoveryOptions {
  workingDirectory: string;
  recoveryManager: RecoveryManager<RecoveryState>;
  diagnostics?: Diagnostics;
  preserveUserChanges?: boolean;
}

export interface RollbackResult {
  success: boolean;
  rolledBackActions: string[];
  failedRollbacks: Array<{ actionId: string; error: string }>;
  requiresManualIntervention: boolean;
  manualSteps: string[];
  error: string | undefined;
}

export interface RecoveryGuidance {
  canAutoRollback: boolean;
  autoRollbackActions: string[];
  manualRecoveryActions: Array<{
    actionId: string;
    actionType: string;
    target: string;
    steps: string[];
    risk: "low" | "medium" | "high" | "critical";
  }>;
  backupLocations: string[];
  warnings: string[];
}

/**
 * Attempts automatic rollback of a failed remediation execution.
 */
export async function attemptAutoRollback(
  executionResult: RemediationExecutionResult,
  plan: RemediationPlan,
  options: RecoveryOptions,
): Promise<RollbackResult> {
  const diagnostics =
    options.diagnostics ?? createDiagnostics("remediation:recovery", { minLevel: "info" });
  const { recoveryManager, workingDirectory } = options;

  const rolledBackActions: string[] = [];
  const failedRollbacks: Array<{ actionId: string; error: string }> = [];
  const manualSteps: string[] = [];

  try {
    // Get all recovery points
    const _points = await recoveryManager.list();

    // Find post-action recovery points for successful actions
    const successfulActions = executionResult.actions.filter((a) => a.success);

    for (const actionResult of successfulActions) {
      const action = plan.actions.find((a) => a.actionId === actionResult.actionId);
      if (!action) continue;

      // Try to load recovery point
      const recoveryPoint = await recoveryManager.loadById(`post-${action.actionId}`);
      if (!recoveryPoint?.state.canRollback) {
        // Cannot auto-rollback, add to manual steps
        manualSteps.push(...generateManualRollbackSteps(action, actionResult, workingDirectory));
        failedRollbacks.push({
          actionId: action.actionId,
          error: "No recoverable state available for automatic rollback",
        });
        continue;
      }

      // Attempt rollback based on action type
      const rollbackSuccess = await rollbackAction(
        action,
        actionResult,
        recoveryPoint.state,
        options,
      );

      if (rollbackSuccess) {
        rolledBackActions.push(action.actionId);
        diagnostics.info("Action rolled back", {
          operation: "attemptAutoRollback",
          metadata: { actionId: action.actionId },
        });
      } else {
        manualSteps.push(...generateManualRollbackSteps(action, actionResult, workingDirectory));
        failedRollbacks.push({
          actionId: action.actionId,
          error: "Automatic rollback failed",
        });
      }
    }

    // Try to restore initial state if needed
    const initialPoint = await recoveryManager.loadById("initial");
    if (initialPoint && rolledBackActions.length < successfulActions.length) {
      manualSteps.push("Consider restoring repository from backup or git checkout");
    }

    const requiresManualIntervention = failedRollbacks.length > 0 || manualSteps.length > 0;

    const result: RollbackResult = {
      success: failedRollbacks.length === 0,
      rolledBackActions,
      failedRollbacks,
      requiresManualIntervention,
      manualSteps,
      error: requiresManualIntervention ? "Some actions require manual rollback" : undefined,
    };
    return result;
  } catch (error) {
    const errorMsg = error instanceof Error ? error.message : String(error);
    diagnostics.error("Auto rollback failed", {
      operation: "attemptAutoRollback",
      cause: error instanceof Error ? error : new Error(errorMsg),
    });
    const errorResult: RollbackResult = {
      success: false,
      rolledBackActions,
      failedRollbacks,
      requiresManualIntervention: true,
      manualSteps: ["Auto rollback encountered an error - manual intervention required"],
      error: errorMsg,
    };
    return errorResult;
  }
}

/**
 * Rolls back a specific action based on its type.
 */
async function rollbackAction(
  action: RemediationAction,
  actionResult: ActionExecutionResult,
  recoveryState: RecoveryState,
  options: RecoveryOptions,
): Promise<boolean> {
  const { workingDirectory, preserveUserChanges } = options;

  try {
    switch (action.type) {
      case "update-dependency":
        return await rollbackDependencyUpdate(
          action,
          actionResult,
          recoveryState,
          workingDirectory,
        );
      case "add-dependency":
        return await rollbackAddDependency(action, actionResult, recoveryState, workingDirectory);
      case "remove-dependency":
        return await rollbackRemoveDependency(
          action,
          actionResult,
          recoveryState,
          workingDirectory,
        );
      case "patch-manifest":
        return await rollbackPatchManifest(
          action,
          actionResult,
          recoveryState,
          workingDirectory,
          preserveUserChanges,
        );
      case "patch-lockfile":
        return await rollbackPatchLockfile(action, actionResult, recoveryState, workingDirectory);
      case "apply-code-transform":
        return await rollbackCodeTransform(
          action,
          actionResult,
          recoveryState,
          workingDirectory,
          preserveUserChanges,
        );
      case "apply-config-transform":
        return await rollbackConfigTransform(
          action,
          actionResult,
          recoveryState,
          workingDirectory,
          preserveUserChanges,
        );
      case "regenerate-lockfile":
        return await rollbackRegenerateLockfile(
          action,
          actionResult,
          recoveryState,
          workingDirectory,
        );
      default:
        return false;
    }
  } catch {
    return false;
  }
}

async function rollbackDependencyUpdate(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
): Promise<boolean> {
  // In a real implementation, this would:
  // 1. Restore the previous version in package.json
  // 2. Restore the previous lockfile
  // 3. Run package manager install to restore dependencies
  // For now, return false to indicate manual intervention needed
  return false;
}

async function rollbackAddDependency(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
): Promise<boolean> {
  // Would remove the added dependency and restore lockfile
  return false;
}

async function rollbackRemoveDependency(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
): Promise<boolean> {
  // Would re-add the removed dependency and restore lockfile
  return false;
}

async function rollbackPatchManifest(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
  _preserveUserChanges: boolean = true,
): Promise<boolean> {
  // Would restore the original manifest file from backup
  // If preserveUserChanges, would need to merge carefully
  return false;
}

async function rollbackPatchLockfile(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
): Promise<boolean> {
  // Would restore the original lockfile from backup
  return false;
}

async function rollbackCodeTransform(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
  _preserveUserChanges: boolean = true,
): Promise<boolean> {
  // Would restore the original file content from backup
  // If preserveUserChanges, would need three-way merge
  return false;
}

async function rollbackConfigTransform(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
  _preserveUserChanges: boolean = true,
): Promise<boolean> {
  // Would restore the original config file from backup
  return false;
}

async function rollbackRegenerateLockfile(
  _action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _recoveryState: RecoveryState,
  _workingDirectory: string,
): Promise<boolean> {
  // Would restore the previous lockfile from backup
  return false;
}

/**
 * Generates manual rollback steps for an action.
 */
function generateManualRollbackSteps(
  action: RemediationAction,
  _actionResult: ActionExecutionResult,
  _workingDirectory: string,
): string[] {
  const steps: string[] = [];

  switch (action.type) {
    case "update-dependency":
      if (action.targetPackage && action.currentVersion) {
        steps.push(
          `Revert ${action.targetPackage.name} to ${action.currentVersion} in package.json`,
        );
        steps.push("Run package manager install to restore lockfile");
      }
      break;
    case "add-dependency":
      if (action.targetPackage) {
        steps.push(`Remove ${action.targetPackage.name} from package.json`);
        steps.push("Run package manager install to update lockfile");
      }
      break;
    case "remove-dependency":
      if (action.targetPackage && action.currentVersion) {
        steps.push(`Re-add ${action.targetPackage.name}@${action.currentVersion} to package.json`);
        steps.push("Run package manager install to update lockfile");
      }
      break;
    case "patch-manifest":
    case "patch-lockfile":
    case "apply-code-transform":
    case "apply-config-transform":
      if (action.targetFile) {
        steps.push(`Restore ${action.targetFile} from backup or git history`);
        if (action.type === "apply-code-transform") {
          steps.push("Review and manually revert any code changes if backup unavailable");
        }
      }
      break;
    case "regenerate-lockfile":
      steps.push("Restore lockfile from backup or git history");
      steps.push("Run package manager install with frozen lockfile");
      break;
  }

  return steps;
}

/**
 * Generates recovery guidance for a failed execution.
 */
export function generateRecoveryGuidance(
  executionResult: RemediationExecutionResult,
  plan: RemediationPlan,
): RecoveryGuidance {
  const successfulActions = executionResult.actions.filter((a) => a.success);
  const failedActions = executionResult.actions.filter((a) => !a.success);

  const autoRollbackActions: string[] = [];
  const manualRecoveryActions: RecoveryGuidance["manualRecoveryActions"] = [];
  const backupLocations: string[] = [];
  const warnings: string[] = [];

  for (const actionResult of successfulActions) {
    const action = plan.actions.find((a) => a.actionId === actionResult.actionId);
    if (!action) continue;

    // Check if action has recovery state
    if (actionResult.recoveryState?.canRollback) {
      autoRollbackActions.push(action.actionId);
    } else {
      manualRecoveryActions.push({
        actionId: action.actionId,
        actionType: action.type,
        target: action.targetPackage?.name ?? action.targetFile ?? "unknown",
        steps: generateManualRollbackSteps(action, actionResult, ""),
        risk: action.estimatedImpact,
      });
    }
  }

  for (const actionResult of failedActions) {
    const action = plan.actions.find((a) => a.actionId === actionResult.actionId);
    if (!action) continue;

    // Failed actions may have partial changes
    warnings.push(
      `Action ${action.actionId} (${action.type}) failed - may have partial changes requiring cleanup`,
    );
    manualRecoveryActions.push({
      actionId: action.actionId,
      actionType: action.type,
      target: action.targetPackage?.name ?? action.targetFile ?? "unknown",
      steps: [
        `Check for partial changes from failed ${action.type}`,
        "Verify repository state manually",
        "Clean up any temporary files or incomplete changes",
      ],
      risk: "medium",
    });
  }

  // Collect backup locations from recovery states
  for (const actionResult of executionResult.actions) {
    const paths = actionResult.recoveryState?.backupPaths;
    if (paths && paths.length > 0) {
      backupLocations.push(...paths);
    }
  }

  // Add general warnings
  if (executionResult.overallVerification?.status === "failed") {
    warnings.push("Verification failed - rolled back state may not pass all checks");
  }
  if (plan.dryRun) {
    warnings.push("This was a dry run - no actual changes were made");
  }

  return {
    canAutoRollback: autoRollbackActions.length > 0 && manualRecoveryActions.length === 0,
    autoRollbackActions,
    manualRecoveryActions,
    backupLocations: [...new Set(backupLocations)],
    warnings,
  };
}

/**
 * Creates a recovery manager for a remediation execution.
 */
export function createRemediationRecoveryManager(): RecoveryManager<RecoveryState> {
  return createRecoveryManager<RecoveryState>();
}

/**
 * Saves a recovery point for an action.
 */
export async function saveActionRecoveryPoint(
  recoveryManager: RecoveryManager<RecoveryState>,
  action: RemediationAction,
  state: RecoveryState,
): Promise<void> {
  await recoveryManager.save(`action-${action.actionId}`, state);
}

/**
 * Loads the latest recovery point.
 */
export async function loadLatestRecoveryPoint(
  recoveryManager: RecoveryManager<RecoveryState>,
): Promise<RecoveryPoint<RecoveryState> | null> {
  return recoveryManager.load();
}

/**
 * Lists all recovery points for an execution.
 */
export async function listRecoveryPoints(
  recoveryManager: RecoveryManager<RecoveryState>,
): Promise<RecoveryPoint<RecoveryState>[]> {
  return recoveryManager.list();
}

/**
 * Clears all recovery points.
 */
export async function clearRecoveryPoints(
  recoveryManager: RecoveryManager<RecoveryState>,
): Promise<void> {
  await recoveryManager.clear();
}
