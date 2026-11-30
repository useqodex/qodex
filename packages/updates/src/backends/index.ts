// Execution backends for all supported ecosystems

import { tmpdir } from "node:os";
import { mkdtemp, rm, cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import {
  type ExecutionBackend,
  type BackendExecutionOptions,
  type ExecutionResult,
  type BackendUpdateEntry,
  validatePackageName,
  validateVersion,
} from "./types.js";

export * as go from "./go.js";
export * as java from "./java.js";
export * as pnpm from "./pnpm.js";
export * as python from "./python.js";
export * as rust from "./rust.js";
export * as yarn from "./yarn.js";

export {
  type ExecutionBackend,
  type BackendExecutionOptions,
  type ExecutionResult,
  type BackendUpdateEntry,
  validatePackageName,
  validateVersion,
} from "./types.js";

export { createIsolatedWorkspace, applyWorkspaceChanges } from "./workspace.js";

/**
 * Executes an update using the appropriate backend for the given entry.
 */
export async function executeUpdate(
  entry: BackendUpdateEntry,
  options: BackendExecutionOptions,
): Promise<ExecutionResult> {
  switch (entry.executionBackend) {
    case "pnpm": {
      const { executePnpmUpdate } = await import("./pnpm");
      return executePnpmUpdate(entry, options);
    }
    case "yarn": {
      const { executeYarnUpdate } = await import("./yarn");
      return executeYarnUpdate(entry, options);
    }
    case "python": {
      const { executePythonUpdate } = await import("./python");
      return executePythonUpdate(entry, options);
    }
    case "rust": {
      const { executeCargoUpdate } = await import("./rust");
      return executeCargoUpdate(entry, options);
    }
    case "go": {
      const { executeGoUpdate } = await import("./go");
      return executeGoUpdate(entry, options);
    }
    case "java": {
      const { executeJavaUpdate } = await import("./java");
      return executeJavaUpdate(entry, options);
    }
    default:
      // Fallback to npm-style execution
      return executeNpmUpdate(entry, options);
  }
}

/**
 * Executes batch updates using the appropriate backend.
 */
export async function executeBatchUpdate(
  entries: BackendUpdateEntry[],
  options: BackendExecutionOptions,
): Promise<ExecutionResult[]> {
  if (entries.length === 0) return [];

  // Group by backend
  const byBackend = new Map<ExecutionBackend, BackendUpdateEntry[]>();
  for (const entry of entries) {
    const existing = byBackend.get(entry.executionBackend);
    if (existing) {
      existing.push(entry);
    } else {
      byBackend.set(entry.executionBackend, [entry]);
    }
  }

  const results: ExecutionResult[] = [];

  for (const [backend, backendEntries] of byBackend) {
    let backendResults: ExecutionResult[];

    switch (backend) {
      case "pnpm": {
        const { executePnpmBatchUpdate } = await import("./pnpm");
        backendResults = await executePnpmBatchUpdate(backendEntries, options);
        break;
      }
      case "yarn": {
        const { executeYarnBatchUpdate } = await import("./yarn");
        backendResults = await executeYarnBatchUpdate(backendEntries, options);
        break;
      }
      case "python": {
        const { executePythonBatchUpdate } = await import("./python");
        backendResults = await executePythonBatchUpdate(backendEntries, options);
        break;
      }
      case "rust": {
        const { executeCargoBatchUpdate } = await import("./rust");
        backendResults = await executeCargoBatchUpdate(backendEntries, options);
        break;
      }
      case "go": {
        const { executeGoBatchUpdate } = await import("./go");
        backendResults = await executeGoBatchUpdate(backendEntries, options);
        break;
      }
      case "java": {
        const { executeJavaBatchUpdate } = await import("./java");
        backendResults = await executeJavaBatchUpdate(backendEntries, options);
        break;
      }
      default:
        // Execute individually for npm/bun
        backendResults = [];
        for (const entry of backendEntries) {
          backendResults.push(await executeNpmUpdate(entry, options));
        }
        break;
    }

    results.push(...backendResults);
  }

  return results;
}

/**
 * Executes install/regenerate lockfile using the appropriate backend.
 */
export async function executeInstall(
  backend: ExecutionBackend,
  options: BackendExecutionOptions,
): Promise<ExecutionResult> {
  switch (backend) {
    case "pnpm": {
      const { executePnpmInstall } = await import("./pnpm");
      return executePnpmInstall(options);
    }
    case "yarn": {
      const { executeYarnInstall } = await import("./yarn");
      return executeYarnInstall(options);
    }
    case "python": {
      const { executePythonInstall } = await import("./python");
      return executePythonInstall(options);
    }
    case "rust": {
      const { executeCargoInstall } = await import("./rust");
      return executeCargoInstall(options);
    }
    case "go": {
      const { executeGoModTidy } = await import("./go");
      return executeGoModTidy(options);
    }
    case "java": {
      const { executeMavenInstall, executeGradleInstall, detectJavaBuildTool } = await import(
        "./java"
      );
      const buildTool = await detectJavaBuildTool(options.workingDirectory);
      return buildTool === "gradle" ? executeGradleInstall(options) : executeMavenInstall(options);
    }
    default:
      return executeNpmInstall(options);
  }
}

/**
 * Detects the execution backend from the repository.
 */
export async function detectExecutionBackend(workingDirectory: string): Promise<ExecutionBackend> {
  // Check for lockfiles in order of preference
  if (await fileExists(workingDirectory, "pnpm-lock.yaml")) return "pnpm";
  if (await fileExists(workingDirectory, "yarn.lock")) return "yarn";
  if (await fileExists(workingDirectory, "package-lock.json")) return "npm";
  if (await fileExists(workingDirectory, "bun.lockb")) return "bun";
  if (
    (await fileExists(workingDirectory, "poetry.lock")) ||
    (await fileExists(workingDirectory, "pdm.lock"))
  )
    return "python";
  if (await fileExists(workingDirectory, "Cargo.lock")) return "rust";
  if (await fileExists(workingDirectory, "go.sum")) return "go";
  if (
    (await fileExists(workingDirectory, "gradle.lockfile")) ||
    (await fileExists(workingDirectory, "dependencies.lock")) ||
    (await fileExists(workingDirectory, "pom.xml")) ||
    (await fileExists(workingDirectory, "build.gradle")) ||
    (await fileExists(workingDirectory, "build.gradle.kts"))
  )
    return "java";

  return "npm"; // default
}

async function executeNpmUpdate(
  entry: { packageIdentity: { name: string }; toVersion: string },
  options: BackendExecutionOptions,
): Promise<ExecutionResult> {
  // Validate package name and version
  if (!validatePackageName(entry.packageIdentity.name)) {
    return {
      success: false,
      command: ["npm", "install"],
      output: "",
      error: `Invalid package name: ${entry.packageIdentity.name}`,
    };
  }
  if (!validateVersion(entry.toVersion)) {
    return {
      success: false,
      command: ["npm", "install"],
      output: "",
      error: `Invalid version format: ${entry.toVersion}`,
    };
  }

  const versionSpec = `${entry.packageIdentity.name}@${entry.toVersion}`;
  const command = ["npm", "install", versionSpec, "--ignore-scripts"];

  if (options.dryRun) {
    return { success: true, command, output: `[dry-run] Would execute: ${command.join(" ")}` };
  }

  // Use isolated workspace if requested
  const workingDir = options.isolatedWorkspace && options.isolatedWorkspaceDir
    ? options.isolatedWorkspaceDir
    : options.workingDirectory;

  return executeCommand(command, workingDir);
}

async function executeNpmInstall(options: BackendExecutionOptions): Promise<ExecutionResult> {
  const command = ["npm", "install", "--ignore-scripts"];

  if (options.dryRun) {
    return { success: true, command, output: `[dry-run] Would execute: ${command.join(" ")}` };
  }

  const workingDir = options.isolatedWorkspace && options.isolatedWorkspaceDir
    ? options.isolatedWorkspaceDir
    : options.workingDirectory;

  return executeCommand(command, workingDir);
}

async function fileExists(dir: string, file: string): Promise<boolean> {
  try {
    const stat = await import("node:fs/promises").then((fs) => fs.stat(`${dir}/${file}`));
    return stat.isFile();
  } catch {
    return false;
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