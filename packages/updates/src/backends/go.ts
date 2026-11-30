// Go execution backend (go get)

import type { BackendUpdateEntry, ExecutionBackend, BackendExecutionOptions, ExecutionResult } from "./types.js";

export interface GoExecutionOptions extends BackendExecutionOptions {
  modulePath?: string;
}

/**
 * Executes a go get update for a single package.
 * Uses `go get <package>@<version>` which updates go.mod and go.sum.
 */
export async function executeGoUpdate(
  entry: BackendUpdateEntry,
  options: GoExecutionOptions,
): Promise<ExecutionResult> {
  const versionSpec = `${entry.packageIdentity.name}@${entry.toVersion}`;
  const command = ["go", "get", versionSpec];

  if (options.modulePath) {
    command.push("-modfile", options.modulePath);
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
 * Executes go mod tidy to clean up and regenerate go.sum after updates.
 */
export async function executeGoModTidy(options: GoExecutionOptions): Promise<ExecutionResult> {
  const command = ["go", "mod", "tidy"];

  if (options.modulePath) {
    command.push("-modfile", options.modulePath);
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
 * Executes batch update for multiple packages.
 * go get can take multiple package@version arguments.
 */
export async function executeGoBatchUpdate(
  entries: BackendUpdateEntry[],
  options: GoExecutionOptions,
): Promise<ExecutionResult[]> {
  if (entries.length === 0) return [];

  const versionSpecs = entries.map((e) => `${e.packageIdentity.name}@${e.toVersion}`);
  const command = ["go", "get", ...versionSpecs];

  if (options.modulePath) {
    command.push("-modfile", options.modulePath);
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
 * Detects if go is available in the environment.
 */
export async function isGoAvailable(): Promise<boolean> {
  try {
    const result = await executeCommand(["go", "version"], process.cwd());
    return result.success;
  } catch {
    return false;
  }
}

/**
 * Gets the go version.
 */
export async function getGoVersion(workingDirectory: string): Promise<string | undefined> {
  const result = await executeCommand(["go", "version"], workingDirectory);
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
