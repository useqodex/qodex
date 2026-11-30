// Update executor: executes UpdatePlan using ecosystem-specific backends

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
import type { FailedUpdate, UpdateEntry, UpdatePlan, UpdateResult } from "@qodex/domain";
import { type BackendExecutionOptions, executeBatchUpdate, executeInstall } from "./backends";

export interface ExecutorOptions {
  workingDirectory: string;
  dryRun?: boolean;
  frozenLockfile?: boolean;
  stopOnError?: boolean;
  timeoutMs?: number;
  cancellationToken?: ReturnType<typeof createCancellationToken>;
  diagnostics?: Diagnostics;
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

function createDefaultDiagnostics(options?: DiagnosticsOptions): Diagnostics {
  return createDiagnostics("updates:executor", options);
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

  diagnostics.info("Starting update execution", {
    operation: "executeUpdatePlan",
    metadata: { dryRun, totalUpdates: plan.updates.length },
  });

  // Execute updates grouped by backend with timeout and cancellation
  const backendOptions: BackendExecutionOptions = {
    workingDirectory: options.workingDirectory,
    dryRun,
    frozenLockfile: options.frozenLockfile,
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
      workingDirectory: options.workingDirectory,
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

  const success = failedUpdates.length === 0 && errors.length === 0;
  diagnostics.info("Update execution completed", {
    operation: "executeUpdatePlan",
    metadata: { success, applied: appliedUpdates.length, failed: failedUpdates.length },
  });
  endOperation.end(success, success ? undefined : new Error(errors.join("; ")));

  return {
    planId: plan.planId,
    success,
    appliedUpdates,
    failedUpdates,
    lockfileRegenerated,
    validationPassed: success,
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
  const { executeUpdate } = await import("./backends");
  const backendOptions: BackendExecutionOptions = {
    workingDirectory: options.workingDirectory,
  };
  if (options.dryRun !== undefined) {
    backendOptions.dryRun = options.dryRun;
  }
  if (options.frozenLockfile !== undefined) {
    backendOptions.frozenLockfile = options.frozenLockfile;
  }
  return executeUpdate(
    {
      executionBackend: entry.executionBackend,
      packageIdentity: entry.packageIdentity,
      toVersion: entry.toVersion,
    },
    backendOptions,
  );
}

/**
 * Detects the execution backend from the repository.
 */
export { detectExecutionBackend } from "./backends";
