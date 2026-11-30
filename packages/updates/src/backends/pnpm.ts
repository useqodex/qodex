// pnpm execution backend

import type { BackendUpdateEntry, ExecutionBackend, BackendExecutionOptions, ExecutionResult } from "./types.js";

export interface PnpmExecutionOptions extends BackendExecutionOptions {
  // pnpm-specific options
}

/**
 * Executes a pnpm update for a single package.
 * Uses `pnpm add <package>@<version>` which updates package.json and lockfile.
 */
export async function executePnpmUpdate(
  entry: BackendUpdateEntry,
  options: PnpmExecutionOptions,
): Promise<ExecutionResult> {
  const { packageIdentity } = entry;
  const versionSpec = `${packageIdentity.name}@${entry.toVersion}`;

  const command = ["pnpm", "add", versionSpec, "--ignore-scripts"];

  if (options.frozenLockfile) {
    command.push("--frozen-lockfile");
  }

  if (options.dryRun) {
    return {
      success: true,
      command,
      output: `[dry-run] Would execute: ${command.join(" ")}`,
    };
  }

  return executeCommand(command, options.workingDirectory);
}

/**
 * Executes pnpm install to regenerate lockfile after updates.
 */
export async function executePnpmInstall(options: PnpmExecutionOptions): Promise<ExecutionResult> {
  const command = ["pnpm", "install", "--ignore-scripts"];

  if (options.frozenLockfile) {
    command.push("--frozen-lockfile");
  }

  if (options.dryRun) {
    return {
      success: true,
      command,
      output: `[dry-run] Would execute: ${command.join(" ")}`,
    };
  }

  return executeCommand(command, options.workingDirectory);
}

/**
 * Executes pnpm update for multiple packages at once.
 */
export async function executePnpmBatchUpdate(
  entries: BackendUpdateEntry[],
  options: PnpmExecutionOptions,
): Promise<ExecutionResult[]> {
  if (entries.length === 0) return [];

  const versionSpecs = entries.map((e) => `${e.packageIdentity.name}@${e.toVersion}`);
  const command = ["pnpm", "add", ...versionSpecs, "--ignore-scripts"];

  if (options.frozenLockfile) {
    command.push("--frozen-lockfile");
  }

  if (options.dryRun) {
    return [
      {
        success: true,
        command,
        output: `[dry-run] Would execute: ${command.join(" ")}`,
      },
    ];
  }

  const result = await executeCommand(command, options.workingDirectory);
  return [result];
}

/**
 * Detects if pnpm is available in the environment.
 */
export async function isPnpmAvailable(): Promise<boolean> {
  try {
    const result = await executeCommand(["pnpm", "--version"], process.cwd());
    return result.success;
  } catch {
    return false;
  }
}

/**
 * Gets the pnpm version.
 */
export async function getPnpmVersion(workingDirectory: string): Promise<string | undefined> {
  const result = await executeCommand(["pnpm", "--version"], workingDirectory);
  if (result.success) {
    return result.output.trim();
  }
  return undefined;
}

async function executeCommand(
  command: string[],
  workingDirectory: string,
  signal?: AbortSignal,
): Promise<ExecutionResult> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const execFileAsync = promisify(execFile);

  const cmd = command[0];
  const args = command.slice(1);
  if (!cmd) {
    return {
      success: false,
      command,
      output: "",
      error: "Empty command",
    } as ExecutionResult;
  }

  try {
    const { stdout, stderr } = await execFileAsync(cmd, args, {
      cwd: workingDirectory,
      shell: false,
      signal,
    });
    return {
      success: true,
      command,
      output: stdout,
      error: stderr || undefined,
    } as ExecutionResult;
  } catch (err: unknown) {
    const error = err as { stdout?: string; stderr?: string; message?: string; name?: string };
    // If aborted, don't treat as failure
    if (error.name === "AbortError" || signal?.aborted) {
      return {
        success: false,
        command,
        output: error.stdout || "",
        error: "Operation aborted",
      } as ExecutionResult;
    }
    return {
      success: false,
      command,
      output: error.stdout || "",
      error: error.stderr || error.message,
    } as ExecutionResult;
  }
}
