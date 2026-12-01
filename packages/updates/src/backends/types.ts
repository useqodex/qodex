// Shared types for execution backends

export type ExecutionBackend = "npm" | "pnpm" | "yarn" | "bun" | "python" | "rust" | "go" | "java";

export interface BackendExecutionOptions {
  workingDirectory: string;
  dryRun?: boolean;
  isolatedWorkspace?: boolean;
  isolatedWorkspaceDir?: string | undefined;
  signal?: AbortSignal | undefined;
  [key: string]: unknown;
}

export interface ExecutionResult {
  success: boolean;
  command: string[];
  output: string;
  error?: string;
}

/**
 * Simplified update entry for backend execution.
 * Contains only the fields needed by execution backends.
 */
export interface BackendUpdateEntry {
  executionBackend: ExecutionBackend;
  packageIdentity: { name: string };
  toVersion: string;
}

/**
 * Validates package name format (npm package naming rules).
 */
export function validatePackageName(name: string): boolean {
  if (!name || typeof name !== "string") return false;
  // npm package name rules: lowercase, no spaces, max 214 chars, no leading . or _
  const scopedPackageRegex = /^@[a-z0-9-~][a-z0-9-._~]*\/[a-z0-9-~][a-z0-9-._~]*$/;
  const unscopedPackageRegex = /^[a-z0-9-~][a-z0-9-._~]*$/;
  return name.length <= 214 && (scopedPackageRegex.test(name) || unscopedPackageRegex.test(name));
}

/**
 * Validates semantic version format.
 */
export function validateVersion(version: string): boolean {
  if (!version || typeof version !== "string") return false;
  // Basic SemVer regex (allows pre-release and build metadata)
  const semverRegex =
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;
  return semverRegex.test(version);
}
