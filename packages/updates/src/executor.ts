// Update executor: executes UpdatePlan using ecosystem-specific backends

import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  type createCancellationToken,
  type TimeoutOptions,
  withTimeout,
} from "@qodex/common/async";
import {
  createDiagnostics,
  type Diagnostics,
  type DiagnosticsOptions,
  OperationTracker,
} from "@qodex/common/diagnostics";
import { safeCopyFile } from "@qodex/common/fs";
import type { FailedUpdate, UpdateEntry, UpdatePlan, UpdateResult } from "@qodex/domain";
import {
  applyWorkspaceChanges,
  type BackendExecutionOptions,
  createIsolatedWorkspace,
  executeBatchUpdate,
  executeInstall,
  validatePackageName,
  validateVersion,
} from "./backends";

export interface ExecutorOptions {
  workingDirectory: string;
  dryRun?: boolean;
  frozenLockfile?: boolean;
  stopOnError?: boolean;
  timeoutMs?: number;
  cancellationToken?: ReturnType<typeof createCancellationToken>;
  diagnostics?: Diagnostics;
  isolatedWorkspace?: boolean;
  planId?: string;
}

export interface ExecutionSummary {
  planId: string;
  totalUpdates: number;
  successful: number;
  failed: number;
  results: Array<{
    entry: UpdateEntry;
    result: { success: boolean; command: string[]; output: string; error?: string };
  }>;
}

export interface RecoveryState {
  backupPaths: string[];
  createdAt: string;
  canRollback: boolean;
  planId?: string;
}

function createDefaultDiagnostics(options?: DiagnosticsOptions): Diagnostics {
  return createDiagnostics("updates:executor", options);
}

const backupDir = join(tmpdir(), "qodex-executor-backups");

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

async function createRecoveryState(
  plan: UpdatePlan,
  workingDirectory: string,
): Promise<RecoveryState> {
  const backupPaths: string[] = [];

  // Backup package.json and lockfiles
  const filesToBackup = [
    join(workingDirectory, "package.json"),
    join(workingDirectory, "package-lock.json"),
    join(workingDirectory, "yarn.lock"),
    join(workingDirectory, "pnpm-lock.yaml"),
    join(workingDirectory, "bun.lockb"),
  ];

  for (const filePath of filesToBackup) {
    try {
      const backupPath = await backupFile(filePath, workingDirectory);
      backupPaths.push(backupPath);
    } catch {
      // Ignore backup errors for individual files
    }
  }

  return {
    backupPaths,
    createdAt: new Date().toISOString(),
    canRollback: backupPaths.length > 0,
    planId: plan.planId,
  };
}

async function rollbackToRecoveryState(
  recoveryState: RecoveryState,
  workingDirectory: string,
): Promise<boolean> {
  try {
    for (const backupPath of recoveryState.backupPaths) {
      const fileName = backupPath.split("-").pop();
      if (fileName) {
        const targetPath = join(workingDirectory, fileName);
        await safeCopyFile(backupPath, targetPath, { allowAbsolute: true });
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
 * Executes an UpdatePlan using the appropriate backend for each entry.
 * Groups updates by backend for efficient batch execution.
 */
export async function executeUpdatePlan(
  plan: UpdatePlan,
  options: ExecutorOptions,
): Promise<UpdateResult> {
  const dryRun = options.dryRun ?? true;
  const stopOnError = options.stopOnError ?? false;
  const timeoutMs = options.timeoutMs ?? 300000; // 5 minutes default
  const cancellationToken = options.cancellationToken;
  const diagnostics = options.diagnostics ?? createDefaultDiagnostics({ minLevel: "info" });
  const tracker = new OperationTracker(diagnostics);
  const useIsolatedWorkspace = options.isolatedWorkspace ?? !dryRun;

  // Create AbortSignal from cancellation token for child process termination
  let abortController: AbortController | null = null;
  if (cancellationToken) {
    abortController = new AbortController();
    cancellationToken.onCancelled(() => {
      abortController?.abort();
    });
  }

  const endOperation = tracker.startOperationAsync("executeUpdatePlan", { planId: plan?.planId });

  const appliedUpdates: UpdateEntry[] = [];
  const failedUpdates: FailedUpdate[] = [];
  const errors: string[] = [];

  if (!plan || !Array.isArray(plan.updates)) {
    endOperation.end(false, new Error("Invalid plan"));
    return {
      planId: plan?.planId ?? "",
      success: false,
      appliedUpdates: [],
      failedUpdates: [],
      lockfileRegenerated: false,
      validationPassed: false,
      error: "Invalid plan",
      executedAt: new Date().toISOString(),
    };
  }

  // Create recovery state before execution (if not dry run)
  let recoveryState: RecoveryState | null = null;
  if (!dryRun) {
    recoveryState = await createRecoveryState(plan, options.workingDirectory);
    diagnostics.info("Created recovery state", {
      operation: "executeUpdatePlan",
      metadata: {
        backupCount: recoveryState.backupPaths.length,
        canRollback: recoveryState.canRollback,
      },
    });
  }

  // Validate all package names and versions before execution
  for (const update of plan.updates) {
    if (!validatePackageName(update.packageIdentity.name)) {
      errors.push(`Invalid package name: ${update.packageIdentity.name}`);
      failedUpdates.push({
        packageIdentity: update.packageIdentity,
        fromVersion: update.fromVersion,
        toVersion: update.toVersion,
        error: `Invalid package name: ${update.packageIdentity.name}`,
      });
    }
    if (!validateVersion(update.toVersion)) {
      errors.push(`Invalid version format: ${update.toVersion}`);
      failedUpdates.push({
        packageIdentity: update.packageIdentity,
        fromVersion: update.fromVersion,
        toVersion: update.toVersion,
        error: `Invalid version format: ${update.toVersion}`,
      });
    }
  }

  if (errors.length > 0) {
    endOperation.end(false, new Error(errors.join("; ")));
    return {
      planId: plan.planId,
      success: false,
      appliedUpdates: [],
      failedUpdates,
      lockfileRegenerated: false,
      validationPassed: false,
      error: errors.join("; "),
      executedAt: new Date().toISOString(),
    };
  }

  diagnostics.info("Starting update execution", {
    operation: "executeUpdatePlan",
    metadata: {
      dryRun,
      totalUpdates: plan.updates.length,
      isolatedWorkspace: useIsolatedWorkspace,
    },
  });

  // Create isolated workspace if not dry run
  let isolatedWorkspace: { workspaceDir: string; cleanup: () => Promise<void> } | null = null;
  if (useIsolatedWorkspace && !dryRun) {
    try {
      isolatedWorkspace = await createIsolatedWorkspace(options.workingDirectory);
      diagnostics.info("Created isolated workspace", {
        operation: "executeUpdatePlan",
        metadata: { workspaceDir: isolatedWorkspace.workspaceDir },
      });
    } catch (error) {
      const errorMsg = `Failed to create isolated workspace: ${error instanceof Error ? error.message : String(error)}`;
      diagnostics.error(errorMsg, {
        operation: "createIsolatedWorkspace",
        cause: error instanceof Error ? error : new Error(String(error)),
      });
      errors.push(errorMsg);
    }
  }

  const workingDirectory = isolatedWorkspace?.workspaceDir ?? options.workingDirectory;

  // Execute updates grouped by backend with timeout and cancellation
  const backendOptions: BackendExecutionOptions = {
    workingDirectory,
    dryRun,
    frozenLockfile: options.frozenLockfile,
    isolatedWorkspace: useIsolatedWorkspace,
    isolatedWorkspaceDir: isolatedWorkspace?.workspaceDir,
    signal: abortController?.signal,
  };

  const executeWithSafety = async <T>(
    operation: () => Promise<T>,
    operationName: string,
    timeoutOptions: TimeoutOptions = { timeoutMs, operationName },
  ): Promise<T> => {
    let promise = operation();
    if (cancellationToken) {
      const { withCancellation } = await import("@qodex/common/async");
      promise = withCancellation(promise, cancellationToken);
    }
    return withTimeout(promise, timeoutOptions);
  };

  let results: Awaited<ReturnType<typeof executeBatchUpdate>>;
  try {
    results = await executeWithSafety(
      () =>
        executeBatchUpdate(
          plan.updates.map((u) => ({
            executionBackend: u.executionBackend,
            packageIdentity: u.packageIdentity,
            toVersion: u.toVersion,
          })),
          backendOptions,
        ),
      "executeBatchUpdate",
    );
  } catch (error) {
    const errorMsg = `Batch update execution failed: ${error instanceof Error ? error.message : String(error)}`;
    diagnostics.error(errorMsg, {
      operation: "executeBatchUpdate",
      cause: error instanceof Error ? error : new Error(String(error)),
    });
    endOperation.end(false, error instanceof Error ? error : new Error(String(error)));
    if (isolatedWorkspace) await isolatedWorkspace.cleanup();
    throw error;
  }

  // Process results
  for (let i = 0; i < plan.updates.length; i++) {
    const entry = plan.updates[i];
    const result = results[i];
    if (!entry) continue;

    if (result?.success) {
      appliedUpdates.push(entry);
      diagnostics.info("Update applied", {
        operation: "executeUpdatePlan",
        metadata: { package: entry.packageIdentity.name, version: entry.toVersion },
      });
    } else {
      failedUpdates.push({
        packageIdentity: entry.packageIdentity,
        fromVersion: entry.fromVersion,
        toVersion: entry.toVersion,
        error: result?.error ?? "Unknown error",
      });
      errors.push(`${entry.packageIdentity.name}: ${result?.error ?? "Unknown error"}`);
      diagnostics.warn("Update failed", {
        operation: "executeUpdatePlan",
        metadata: { package: entry.packageIdentity.name, error: result?.error },
      });

      if (stopOnError) {
        diagnostics.info("Stopping on error", {
          operation: "executeUpdatePlan",
          metadata: { stopOnError },
        });
        break;
      }
    }
  }

  // Regenerate lockfile if not dry run and there were successful updates
  let lockfileRegenerated = false;
  if (!dryRun && appliedUpdates.length > 0) {
    // Detect primary backend for lockfile regeneration
    const primaryBackend = plan.updates[0]?.executionBackend ?? "npm";
    const installOptions: BackendExecutionOptions = {
      workingDirectory,
      isolatedWorkspace: useIsolatedWorkspace,
      isolatedWorkspaceDir: isolatedWorkspace?.workspaceDir,
      signal: abortController?.signal,
    };
    if (options.frozenLockfile !== undefined) {
      installOptions.frozenLockfile = options.frozenLockfile;
    }
    try {
      const installResult = await executeWithSafety(
        () => executeInstall(primaryBackend, installOptions),
        "executeInstall",
        { timeoutMs: 120000, operationName: `lockfileRegeneration:${primaryBackend}` },
      );
      lockfileRegenerated = installResult.success;
      if (!installResult.success) {
        errors.push(`Lockfile regeneration failed: ${installResult.error}`);
        diagnostics.warn("Lockfile regeneration failed", {
          operation: "executeInstall",
          metadata: { error: installResult.error },
        });
      } else {
        diagnostics.info("Lockfile regenerated successfully", {
          operation: "executeInstall",
          metadata: { backend: primaryBackend },
        });
      }
    } catch (error) {
      const errorMsg = `Lockfile regeneration failed: ${error instanceof Error ? error.message : String(error)}`;
      errors.push(errorMsg);
      diagnostics.error(errorMsg, {
        operation: "executeInstall",
        cause: error instanceof Error ? error : new Error(String(error)),
      });
    }
  }

  // Apply changes from isolated workspace back to source directory
  if (isolatedWorkspace && !dryRun && appliedUpdates.length > 0 && errors.length === 0) {
    try {
      await applyWorkspaceChanges(isolatedWorkspace.workspaceDir, options.workingDirectory);
      diagnostics.info("Applied changes from isolated workspace to source directory", {
        operation: "executeUpdatePlan",
        metadata: { sourceDir: options.workingDirectory },
      });
    } catch (error) {
      const errorMsg = `Failed to apply workspace changes: ${error instanceof Error ? error.message : String(error)}`;
      errors.push(errorMsg);
      diagnostics.error(errorMsg, {
        operation: "applyWorkspaceChanges",
        cause: error instanceof Error ? error : new Error(String(error)),
      });
    }
  }

  // Cleanup isolated workspace
  if (isolatedWorkspace) {
    await isolatedWorkspace.cleanup();
    diagnostics.info("Cleaned up isolated workspace", {
      operation: "executeUpdatePlan",
    });
  }

  const success = failedUpdates.length === 0 && errors.length === 0;
  diagnostics.info("Update execution completed", {
    operation: "executeUpdatePlan",
    metadata: { success, applied: appliedUpdates.length, failed: failedUpdates.length },
  });
  endOperation.end(success, success ? undefined : new Error(errors.join("; ")));

  // validationPassed reflects whether all pre-execution validations (package names, versions)
  // passed, not whether the execution itself succeeded
  const validationPassed = errors.length === 0;

  return {
    planId: plan.planId,
    success,
    appliedUpdates,
    failedUpdates,
    lockfileRegenerated,
    validationPassed,
    error: errors.length > 0 ? errors.join("; ") : undefined,
    executedAt: new Date().toISOString(),
  };
}

/**
 * Executes a single update entry (for testing or manual execution).
 */
export async function executeSingleUpdate(
  entry: UpdateEntry,
  options: ExecutorOptions,
): Promise<{ success: boolean; command: string[]; output: string; error?: string }> {
  const {
    executeUpdate,
    validatePackageName,
    validateVersion,
    createIsolatedWorkspace,
    applyWorkspaceChanges,
  } = await import("./backends");

  // Validate package name and version
  if (!validatePackageName(entry.packageIdentity.name)) {
    return {
      success: false,
      command: [],
      output: "",
      error: `Invalid package name: ${entry.packageIdentity.name}`,
    };
  }
  if (!validateVersion(entry.toVersion)) {
    return {
      success: false,
      command: [],
      output: "",
      error: `Invalid version format: ${entry.toVersion}`,
    };
  }

  const dryRun = options.dryRun ?? true;
  const useIsolatedWorkspace = options.isolatedWorkspace ?? !dryRun;

  // Create AbortSignal from cancellation token
  let abortController: AbortController | null = null;
  if (options.cancellationToken) {
    abortController = new AbortController();
    options.cancellationToken.onCancelled(() => {
      abortController?.abort();
    });
  }

  let isolatedWorkspace: { workspaceDir: string; cleanup: () => Promise<void> } | null = null;
  if (useIsolatedWorkspace && !dryRun) {
    isolatedWorkspace = await createIsolatedWorkspace(options.workingDirectory);
  }

  const workingDirectory = isolatedWorkspace?.workspaceDir ?? options.workingDirectory;

  const backendOptions: BackendExecutionOptions = {
    workingDirectory,
    dryRun,
    frozenLockfile: options.frozenLockfile,
    isolatedWorkspace: useIsolatedWorkspace,
    isolatedWorkspaceDir: isolatedWorkspace?.workspaceDir,
    signal: abortController?.signal,
  };

  const result = await executeUpdate(
    {
      executionBackend: entry.executionBackend,
      packageIdentity: entry.packageIdentity,
      toVersion: entry.toVersion,
    },
    backendOptions,
  );

  // Apply changes from isolated workspace back to source directory
  if (isolatedWorkspace && !dryRun && result.success) {
    await applyWorkspaceChanges(isolatedWorkspace.workspaceDir, options.workingDirectory);
  }

  // Cleanup isolated workspace
  if (isolatedWorkspace) {
    await isolatedWorkspace.cleanup();
  }

  return result;
}

/**
 * Detects the execution backend from the repository.
 */
export { detectExecutionBackend } from "./backends";

export { createRecoveryState, rollbackToRecoveryState };
