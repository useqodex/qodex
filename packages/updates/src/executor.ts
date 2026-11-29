// Update executor: executes UpdatePlan using ecosystem-specific backends

import type { FailedUpdate, UpdateEntry, UpdatePlan, UpdateResult } from "@qodex/domain";
import { type BackendExecutionOptions, executeBatchUpdate, executeInstall } from "./backends";

export interface ExecutorOptions {
  workingDirectory: string;
  dryRun?: boolean;
  frozenLockfile?: boolean;
  stopOnError?: boolean;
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
  const appliedUpdates: UpdateEntry[] = [];
  const failedUpdates: FailedUpdate[] = [];
  const errors: string[] = [];

  if (!plan || !Array.isArray(plan.updates)) {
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

  // Execute updates grouped by backend
  const backendOptions: BackendExecutionOptions = {
    workingDirectory: options.workingDirectory,
    dryRun,
    frozenLockfile: options.frozenLockfile,
  };

  const results = await executeBatchUpdate(
    plan.updates.map((u) => ({
      executionBackend: u.executionBackend,
      packageIdentity: u.packageIdentity,
      toVersion: u.toVersion,
    })),
    backendOptions,
  );

  // Process results
  for (let i = 0; i < plan.updates.length; i++) {
    const entry = plan.updates[i];
    const result = results[i];
    if (!entry) continue;

    if (result?.success) {
      appliedUpdates.push(entry);
    } else {
      failedUpdates.push({
        packageIdentity: entry.packageIdentity,
        fromVersion: entry.fromVersion,
        toVersion: entry.toVersion,
        error: result?.error ?? "Unknown error",
      });
      errors.push(`${entry.packageIdentity.name}: ${result?.error ?? "Unknown error"}`);

      if (stopOnError) {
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
    const installResult = await executeInstall(primaryBackend, installOptions);
    lockfileRegenerated = installResult.success;
    if (!installResult.success) {
      errors.push(`Lockfile regeneration failed: ${installResult.error}`);
    }
  }

  const success = failedUpdates.length === 0 && errors.length === 0;

  return {
    planId: plan.planId,
    success,
    appliedUpdates,
    failedUpdates,
    lockfileRegenerated,
    validationPassed: success, // TODO: integrate actual validation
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
