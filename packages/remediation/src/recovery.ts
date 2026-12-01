// Remediation recovery: rollback, state restoration, and manual recovery guidance

import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createRecoveryManager,
  type RecoveryManager,
  type RecoveryPoint,
} from "@qodex/common/async";
import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import { safeCopyFile, safeReadFile, safeWriteFile } from "@qodex/common/fs";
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

const backupDir = join(tmpdir(), "qodex-backups");

async function ensureBackupDir(): Promise<void> {
  const fs = await import("node:fs/promises");
  await fs.mkdir(backupDir, { recursive: true });
}

async function backupFile(filePath: string, workingDirectory: string): Promise<string> {
  await ensureBackupDir();
  const relativePath = filePath.replace(`${workingDirectory}/`, "");
  const backupPath = join(backupDir, `${Date.now()}-${relativePath.replace(/\//g, "_")}`);
  await safeCopyFile(filePath, backupPath, { allowAbsolute: true });
  return backupPath;
}

async function restoreFile(backupPath: string, targetPath: string): Promise<void> {
  await safeCopyFile(backupPath, targetPath, { allowAbsolute: true });
}

async function _computeFileHash(filePath: string): Promise<string> {
  const content = await safeReadFile(filePath, { encoding: "utf-8", allowAbsolute: true });
  return createHash("sha256").update(content).digest("hex");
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
  _actionResult: ActionExecutionResult,
  recoveryState: RecoveryState,
  options: RecoveryOptions,
): Promise<boolean> {
  const { workingDirectory } = options;

  try {
    switch (action.type) {
      case "update-dependency":
        return await rollbackDependencyUpdate(action, recoveryState, workingDirectory);
      case "add-dependency":
        return await rollbackAddDependency(action, recoveryState, workingDirectory);
      case "remove-dependency":
        return await rollbackRemoveDependency(action, recoveryState, workingDirectory);
      case "patch-manifest":
        return await rollbackPatchManifest(action, recoveryState, workingDirectory);
      case "patch-lockfile":
        return await rollbackPatchLockfile(action, recoveryState, workingDirectory);
      case "apply-code-transform":
        return await rollbackCodeTransform(action, recoveryState, workingDirectory);
      case "apply-config-transform":
        return await rollbackConfigTransform(action, recoveryState, workingDirectory);
      case "regenerate-lockfile":
        return await rollbackRegenerateLockfile(action, recoveryState, workingDirectory);
      default:
        return false;
    }
  } catch {
    return false;
  }
}

async function rollbackDependencyUpdate(
  action: RemediationAction,
  recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  if (!action.targetPackage || !action.currentVersion) return false;

  try {
    const packageJsonPath = join(workingDirectory, "package.json");
    const content = await safeReadFile(packageJsonPath, { encoding: "utf-8" });
    const packageJson = JSON.parse(content);

    // Restore previous version in dependencies/devDependencies/optionalDependencies/peerDependencies
    const depTypes = [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
      "peerDependencies",
    ];
    let updated = false;

    for (const depType of depTypes) {
      if (packageJson[depType]?.[action.targetPackage.name]) {
        packageJson[depType][action.targetPackage.name] = action.currentVersion;
        updated = true;
      }
    }

    if (!updated) return false;

    await safeWriteFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, {
      encoding: "utf-8",
    });

    // Restore lockfile from backup if available
    if (recoveryState.backupPaths && recoveryState.backupPaths.length > 0) {
      for (const backupPath of recoveryState.backupPaths) {
        if (
          backupPath.includes("package-lock.json") ||
          backupPath.includes("yarn.lock") ||
          backupPath.includes("pnpm-lock.yaml")
        ) {
          const targetPath = join(workingDirectory, backupPath.split("-").pop() ?? "");
          await restoreFile(backupPath, targetPath);
        }
      }
    }

    // Run package manager install to restore dependencies
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    await execFileAsync("npm", ["install", "--ignore-scripts"], {
      cwd: workingDirectory,
      timeout: 120000,
    });

    return true;
  } catch {
    return false;
  }
}

async function rollbackAddDependency(
  action: RemediationAction,
  _recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  if (!action.targetPackage) return false;

  try {
    const packageJsonPath = join(workingDirectory, "package.json");
    const content = await safeReadFile(packageJsonPath, { encoding: "utf-8" });
    const packageJson = JSON.parse(content);

    const depTypes = [
      "dependencies",
      "devDependencies",
      "optionalDependencies",
      "peerDependencies",
    ];
    let updated = false;

    for (const depType of depTypes) {
      if (packageJson[depType]?.[action.targetPackage.name]) {
        delete packageJson[depType][action.targetPackage.name];
        updated = true;
      }
    }

    if (!updated) return false;

    await safeWriteFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, {
      encoding: "utf-8",
    });

    // Run package manager install
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    await execFileAsync("npm", ["install", "--ignore-scripts"], {
      cwd: workingDirectory,
      timeout: 120000,
    });

    return true;
  } catch {
    return false;
  }
}

async function rollbackRemoveDependency(
  action: RemediationAction,
  _recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  if (!action.targetPackage || !action.currentVersion) return false;

  try {
    const packageJsonPath = join(workingDirectory, "package.json");
    const content = await safeReadFile(packageJsonPath, { encoding: "utf-8" });
    const packageJson = JSON.parse(content);

    // Re-add to dependencies (default)
    if (!packageJson.dependencies) packageJson.dependencies = {};
    packageJson.dependencies[action.targetPackage.name] = action.currentVersion;

    await safeWriteFile(packageJsonPath, `${JSON.stringify(packageJson, null, 2)}\n`, {
      encoding: "utf-8",
    });

    // Run package manager install
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    await execFileAsync("npm", ["install", "--ignore-scripts"], {
      cwd: workingDirectory,
      timeout: 120000,
    });

    return true;
  } catch {
    return false;
  }
}

async function rollbackPatchManifest(
  action: RemediationAction,
  recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  if (!action.targetFile) return false;

  try {
    // Find backup for this file
    const backupPaths = recoveryState.backupPaths ?? [];
    const backupPath = backupPaths.find((p) =>
      p.includes(action.targetFile?.split("/").pop() ?? ""),
    );

    if (!backupPath) return false;

    const targetPath = join(workingDirectory, action.targetFile);
    await restoreFile(backupPath, targetPath);

    return true;
  } catch {
    return false;
  }
}

async function rollbackPatchLockfile(
  action: RemediationAction,
  recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  if (!action.targetFile) return false;

  try {
    const backupPaths = recoveryState.backupPaths ?? [];
    const backupPath = backupPaths.find((p) =>
      p.includes(action.targetFile?.split("/").pop() ?? ""),
    );

    if (!backupPath) return false;

    const targetPath = join(workingDirectory, action.targetFile);
    await restoreFile(backupPath, targetPath);

    return true;
  } catch {
    return false;
  }
}

async function rollbackCodeTransform(
  action: RemediationAction,
  recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  if (!action.targetFile) return false;

  try {
    const backupPaths = recoveryState.backupPaths ?? [];
    const backupPath = backupPaths.find((p) =>
      p.includes(action.targetFile?.split("/").pop() ?? ""),
    );

    if (!backupPath) return false;

    const targetPath = join(workingDirectory, action.targetFile);
    await restoreFile(backupPath, targetPath);

    return true;
  } catch {
    return false;
  }
}

async function rollbackConfigTransform(
  action: RemediationAction,
  recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  if (!action.targetFile) return false;

  try {
    const backupPaths = recoveryState.backupPaths ?? [];
    const backupPath = backupPaths.find((p) =>
      p.includes(action.targetFile?.split("/").pop() ?? ""),
    );

    if (!backupPath) return false;

    const targetPath = join(workingDirectory, action.targetFile);
    await restoreFile(backupPath, targetPath);

    return true;
  } catch {
    return false;
  }
}

async function rollbackRegenerateLockfile(
  _action: RemediationAction,
  recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  try {
    const backupPaths = recoveryState.backupPaths ?? [];
    const lockfileNames = ["package-lock.json", "yarn.lock", "pnpm-lock.yaml"];

    for (const lockfileName of lockfileNames) {
      const backupPath = backupPaths.find((p) => p.includes(lockfileName));
      if (backupPath) {
        const targetPath = join(workingDirectory, lockfileName);
        await restoreFile(backupPath, targetPath);
      }
    }

    // Run package manager install with frozen lockfile
    const { execFile } = await import("node:child_process");
    const { promisify } = await import("node:util");
    const execFileAsync = promisify(execFile);
    await execFileAsync("npm", ["install", "--ignore-scripts", "--package-lock-only"], {
      cwd: workingDirectory,
      timeout: 120000,
    });

    return true;
  } catch {
    return false;
  }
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

/**
 * Creates a recovery state for an action by backing up relevant files.
 */
export async function createRecoveryState(
  action: RemediationAction,
  workingDirectory: string,
  planId: string,
  executionId: string,
): Promise<RecoveryState> {
  const backupPaths: string[] = [];

  try {
    // Determine files to backup based on action type
    const filesToBackup = getFilesToBackup(action, workingDirectory);

    for (const filePath of filesToBackup) {
      try {
        const backupPath = await backupFile(filePath, workingDirectory);
        backupPaths.push(backupPath);
      } catch {
        // Ignore backup errors for individual files
      }
    }
  } catch {
    // Ignore backup errors
  }

  return {
    actionId: action.actionId,
    backupPaths,
    createdAt: new Date().toISOString(),
    canRollback: backupPaths.length > 0,
    planId,
    executionId,
    timestamp: new Date().toISOString(),
  };
}

function getFilesToBackup(action: RemediationAction, workingDirectory: string): string[] {
  const files: string[] = [];

  switch (action.type) {
    case "update-dependency":
    case "add-dependency":
    case "remove-dependency":
      files.push(join(workingDirectory, "package.json"));
      // Also backup lockfiles
      files.push(join(workingDirectory, "package-lock.json"));
      files.push(join(workingDirectory, "yarn.lock"));
      files.push(join(workingDirectory, "pnpm-lock.yaml"));
      break;
    case "patch-manifest":
    case "patch-lockfile":
    case "apply-code-transform":
    case "apply-config-transform":
      if (action.targetFile) {
        files.push(join(workingDirectory, action.targetFile));
      }
      break;
    case "regenerate-lockfile":
      files.push(join(workingDirectory, "package-lock.json"));
      files.push(join(workingDirectory, "yarn.lock"));
      files.push(join(workingDirectory, "pnpm-lock.yaml"));
      break;
  }

  // Filter to only existing files
  return files.filter((f) => {
    try {
      require("node:fs").accessSync(f);
      return true;
    } catch {
      return false;
    }
  });
}
