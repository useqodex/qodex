// Rust execution backend (cargo)

import type { BackendUpdateEntry, ExecutionBackend, BackendExecutionOptions, ExecutionResult } from "./types.js";

export interface CargoExecutionOptions extends BackendExecutionOptions {
  manifestPath?: string;
}

/**
 * Executes a cargo update for a single package.
 * Uses `cargo update -p <package> --precise <version>` to update Cargo.lock.
 * Note: Cargo doesn't have a direct "add" command for specific versions in Cargo.toml.
 * The typical workflow is to edit Cargo.toml then run cargo update.
 */
export async function executeCargoUpdate(
  entry: BackendUpdateEntry,
  options: CargoExecutionOptions,
): Promise<ExecutionResult> {
  const command = [
    "cargo",
    "update",
    "-p",
    entry.packageIdentity.name,
    "--precise",
    entry.toVersion,
  ];

  if (options.manifestPath) {
    command.push("--manifest-path", options.manifestPath);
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
 * Executes cargo update for all packages (regenerates lockfile).
 */
export async function executeCargoInstall(
  options: CargoExecutionOptions,
): Promise<ExecutionResult> {
  const command = ["cargo", "update"];

  if (options.manifestPath) {
    command.push("--manifest-path", options.manifestPath);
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
 * Cargo update can take multiple -p flags.
 */
export async function executeCargoBatchUpdate(
  entries: BackendUpdateEntry[],
  options: CargoExecutionOptions,
): Promise<ExecutionResult[]> {
  if (entries.length === 0) return [];

  const command = ["cargo", "update"];

  for (const entry of entries) {
    command.push("-p", entry.packageIdentity.name, "--precise", entry.toVersion);
  }

  if (options.manifestPath) {
    command.push("--manifest-path", options.manifestPath);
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
 * Detects if cargo is available in the environment.
 */
export async function isCargoAvailable(): Promise<boolean> {
  try {
    const result = await executeCommand(["cargo", "--version"], process.cwd());
    return result.success;
  } catch {
    return false;
  }
}

/**
 * Gets the cargo version.
 */
export async function getCargoVersion(workingDirectory: string): Promise<string | undefined> {
  const result = await executeCommand(["cargo", "--version"], workingDirectory);
  if (result.success) {
    return result.output.trim();
  }
  return undefined;
}

/**
 * Adds a dependency to Cargo.toml (for new dependencies).
 * This modifies the Cargo.toml file directly.
 */
export async function addCargoDependency(
  packageName: string,
  version: string,
  manifestPath: string,
  devDependency: boolean = false,
): Promise<ExecutionResult> {
  const command = ["cargo", "add", packageName, "--vers", version];

  if (devDependency) {
    command.push("--dev");
  }

  command.push("--manifest-path", manifestPath);

  return executeCommand(command, manifestPath.split("/").slice(0, -1).join("/") || ".");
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
