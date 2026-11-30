// Python execution backend (pip, poetry, pdm)

import type { BackendUpdateEntry, ExecutionBackend, BackendExecutionOptions, ExecutionResult } from "./types.js";

export type PythonPackageManager = "pip" | "poetry" | "pdm";

export interface PythonExecutionOptions extends BackendExecutionOptions {
  packageManager?: PythonPackageManager;
  requirementsFile?: string;
}

/**
 * Executes a Python package update based on the detected package manager.
 */
export async function executePythonUpdate(
  entry: BackendUpdateEntry,
  options: PythonExecutionOptions,
): Promise<ExecutionResult> {
  const pkgManager =
    options.packageManager ?? (await detectPythonPackageManager(options.workingDirectory));

  switch (pkgManager) {
    case "poetry":
      return executePoetryUpdate(entry, options);
    case "pdm":
      return executePdmUpdate(entry, options);
    default:
      return executePipUpdate(entry, options);
  }
}

/**
 * Executes pip install --upgrade for a package.
 */
async function executePipUpdate(
  entry: BackendUpdateEntry,
  options: PythonExecutionOptions,
): Promise<ExecutionResult> {
  const versionSpec = `${entry.packageIdentity.name}==${entry.toVersion}`;
  const command = ["pip", "install", "--upgrade", versionSpec];

  const _requirementsFile = options.requirementsFile ?? "requirements.txt";
  if (!options.dryRun) {
    command.push("--no-deps");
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
 * Executes poetry add for a package.
 */
async function executePoetryUpdate(
  entry: BackendUpdateEntry,
  options: PythonExecutionOptions,
): Promise<ExecutionResult> {
  const versionSpec = `${entry.packageIdentity.name}@${entry.toVersion}`;
  const command = ["poetry", "add", versionSpec];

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
 * Executes pdm add for a package.
 */
async function executePdmUpdate(
  entry: BackendUpdateEntry,
  options: PythonExecutionOptions,
): Promise<ExecutionResult> {
  const versionSpec = `${entry.packageIdentity.name}==${entry.toVersion}`;
  const command = ["pdm", "add", versionSpec];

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
 * Executes pip install to regenerate lockfile/requirements after updates.
 */
export async function executePythonInstall(
  options: PythonExecutionOptions,
): Promise<ExecutionResult> {
  const pkgManager =
    options.packageManager ?? (await detectPythonPackageManager(options.workingDirectory));

  let command: string[];

  switch (pkgManager) {
    case "poetry":
      command = ["poetry", "install"];
      break;
    case "pdm":
      command = ["pdm", "install"];
      break;
    default:
      command = ["pip", "install", "-r", options.requirementsFile ?? "requirements.txt"];
      break;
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
 */
export async function executePythonBatchUpdate(
  entries: BackendUpdateEntry[],
  options: PythonExecutionOptions,
): Promise<ExecutionResult[]> {
  if (entries.length === 0) return [];

  const pkgManager =
    options.packageManager ?? (await detectPythonPackageManager(options.workingDirectory));

  let command: string[];

  switch (pkgManager) {
    case "poetry":
      command = [
        "poetry",
        "add",
        ...entries.map((e) => `${e.packageIdentity.name}@${e.toVersion}`),
      ];
      break;
    case "pdm":
      command = ["pdm", "add", ...entries.map((e) => `${e.packageIdentity.name}==${e.toVersion}`)];
      break;
    default:
      command = [
        "pip",
        "install",
        "--upgrade",
        ...entries.map((e) => `${e.packageIdentity.name}==${e.toVersion}`),
      ];
      break;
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
 * Detects the Python package manager in use by checking for lockfiles/config.
 */
export async function detectPythonPackageManager(
  workingDirectory: string,
): Promise<PythonPackageManager> {
  // Check for poetry.lock
  if (await fileExists(workingDirectory, "poetry.lock")) {
    return "poetry";
  }
  // Check for pdm.lock
  if (await fileExists(workingDirectory, "pdm.lock")) {
    return "pdm";
  }
  // Check for pyproject.toml with poetry or pdm config
  if (await fileExists(workingDirectory, "pyproject.toml")) {
    const content = await readFile(workingDirectory, "pyproject.toml");
    if (content.includes("[tool.poetry]")) return "poetry";
    if (content.includes("[tool.pdm]")) return "pdm";
  }
  // Default to pip
  return "pip";
}

/**
 * Checks if the required Python package manager is available.
 */
export async function isPythonPackageManagerAvailable(
  pkgManager: PythonPackageManager,
): Promise<boolean> {
  try {
    const command = pkgManager === "pip" ? ["pip", "--version"] : [pkgManager, "--version"];
    const result = await executeCommand(command, process.cwd());
    return result.success;
  } catch {
    return false;
  }
}

async function fileExists(dir: string, file: string): Promise<boolean> {
  try {
    const stat = await import("node:fs/promises").then((fs) => fs.stat(`${dir}/${file}`));
    return stat.isFile();
  } catch {
    return false;
  }
}

async function readFile(dir: string, file: string): Promise<string> {
  try {
    return await import("node:fs/promises").then((fs) => fs.readFile(`${dir}/${file}`, "utf8"));
  } catch {
    return "";
  }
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
