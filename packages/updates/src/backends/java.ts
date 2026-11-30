// Java execution backend (Maven/Gradle)

import type { BackendUpdateEntry, ExecutionBackend, BackendExecutionOptions, ExecutionResult } from "./types.js";

export type JavaBuildTool = "maven" | "gradle";

export interface JavaExecutionOptions extends BackendExecutionOptions {
  buildTool?: JavaBuildTool;
  gradleWrapper?: boolean;
}

/**
 * Executes a Java dependency update based on the detected build tool.
 */
export async function executeJavaUpdate(
  entry: BackendUpdateEntry,
  options: JavaExecutionOptions,
): Promise<ExecutionResult> {
  const buildTool = options.buildTool ?? (await detectJavaBuildTool(options.workingDirectory));

  switch (buildTool) {
    case "gradle":
      return executeGradleUpdate(entry, options);
    default:
      return executeMavenUpdate(entry, options);
  }
}

/**
 * Executes Maven dependency update.
 * For Maven, we update the version in pom.xml and then run mvn dependency:resolve.
 * There's no direct "mvn update" command, so we use versions:use-latest-versions or versions:update-properties.
 * For a specific version, we'd typically use versions:set or manually edit pom.xml.
 */
async function executeMavenUpdate(
  entry: BackendUpdateEntry,
  options: JavaExecutionOptions,
): Promise<ExecutionResult> {
  // Maven doesn't have a simple CLI to update a single dependency version
  // The typical approach is to use the versions-maven-plugin
  const groupArtifact = entry.packageIdentity.name; // format: "group:artifact"
  const [groupId, artifactId] = groupArtifact.split(":");

  if (!groupId || !artifactId) {
    return {
      success: false,
      command: [],
      output: "",
      error: `Invalid Maven coordinate format: ${entry.packageIdentity.name}. Expected "group:artifact"`,
    };
  }

  // Use versions:set to update a specific dependency
  const command = [
    "mvn",
    "versions:set",
    `-DgroupId=${groupId}`,
    `-DartifactId=${artifactId}`,
    `-DnewVersion=${entry.toVersion}`,
    "-DgenerateBackupPoms=false",
  ];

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
 * Executes Gradle dependency update.
 * For Gradle, we update the version in build.gradle or build.gradle.kts.
 * Using Gradle's dependency management or the versions plugin.
 */
async function executeGradleUpdate(
  entry: BackendUpdateEntry,
  options: JavaExecutionOptions,
): Promise<ExecutionResult> {
  const gradleCmd = options.gradleWrapper ? "./gradlew" : "gradle";
  const groupArtifact = entry.packageIdentity.name; // format: "group:artifact"
  const [groupId, artifactId] = groupArtifact.split(":");

  if (!groupId || !artifactId) {
    return {
      success: false,
      command: [],
      output: "",
      error: `Invalid Gradle coordinate format: ${entry.packageIdentity.name}. Expected "group:artifact"`,
    };
  }

  // Use the Gradle versions plugin or dependency management
  // For simplicity, we use a generic approach - in practice this would use a plugin
  const command = [
    gradleCmd,
    "dependencyUpdates",
    `-Drevision=${entry.toVersion}`,
    `-Pgroup=${groupId}`,
    `-Partifact=${artifactId}`,
  ];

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
 * Executes Maven build to regenerate/resolve dependencies.
 */
export async function executeMavenInstall(options: JavaExecutionOptions): Promise<ExecutionResult> {
  const command = ["mvn", "dependency:resolve"];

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
 * Executes Gradle build to regenerate/resolve dependencies.
 */
export async function executeGradleInstall(
  options: JavaExecutionOptions,
): Promise<ExecutionResult> {
  const gradleCmd = options.gradleWrapper ? "./gradlew" : "gradle";
  const command = [gradleCmd, "dependencies"];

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
export async function executeJavaBatchUpdate(
  entries: BackendUpdateEntry[],
  options: JavaExecutionOptions,
): Promise<ExecutionResult[]> {
  if (entries.length === 0) return [];

  const _buildTool = options.buildTool ?? (await detectJavaBuildTool(options.workingDirectory));

  // For batch updates, we run individual updates sequentially
  // as Maven/Gradle don't easily support batch version updates via CLI
  const results: ExecutionResult[] = [];

  for (const entry of entries) {
    const result = await executeJavaUpdate(entry, options);
    results.push(result);
    if (!result.success) {
      break; // Stop on first failure
    }
  }

  return results;
}

/**
 * Detects the Java build tool in use.
 */
export async function detectJavaBuildTool(workingDirectory: string): Promise<JavaBuildTool> {
  // Check for Gradle wrapper first
  if (
    (await fileExists(workingDirectory, "gradlew")) ||
    (await fileExists(workingDirectory, "gradlew.bat"))
  ) {
    return "gradle";
  }
  // Check for build.gradle or build.gradle.kts
  if (
    (await fileExists(workingDirectory, "build.gradle")) ||
    (await fileExists(workingDirectory, "build.gradle.kts"))
  ) {
    return "gradle";
  }
  // Check for pom.xml
  if (await fileExists(workingDirectory, "pom.xml")) {
    return "maven";
  }
  // Default to Maven
  return "maven";
}

/**
 * Checks if the required Java build tool is available.
 */
export async function isJavaBuildToolAvailable(buildTool: JavaBuildTool): Promise<boolean> {
  try {
    const command = buildTool === "maven" ? ["mvn", "--version"] : ["gradle", "--version"];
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
