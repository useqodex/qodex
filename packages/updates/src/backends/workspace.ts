// Isolated workspace utilities

import { tmpdir } from "node:os";
import { mkdtemp, rm, cp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

/**
 * Creates an isolated temporary workspace for safe update execution.
 */
export async function createIsolatedWorkspace(
  sourceDir: string,
): Promise<{ workspaceDir: string; cleanup: () => Promise<void> }> {
  const workspaceDir = await mkdtemp(join(tmpdir(), "qodex-update-"));
  
  // Copy package.json and lockfiles only (not node_modules)
  const filesToCopy = [
    "package.json",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lockb",
  ];

  for (const file of filesToCopy) {
    const src = join(sourceDir, file);
    const dest = join(workspaceDir, file);
    try {
      await cp(src, dest);
    } catch {
      // File doesn't exist, skip
    }
  }

  const cleanup = async () => {
    try {
      await rm(workspaceDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  };

  return { workspaceDir, cleanup };
}

/**
 * Applies changes from isolated workspace back to source directory.
 */
export async function applyWorkspaceChanges(
  workspaceDir: string,
  sourceDir: string,
): Promise<void> {
  const filesToApply = [
    "package.json",
    "package-lock.json",
    "pnpm-lock.yaml",
    "yarn.lock",
    "bun.lockb",
  ];

  for (const file of filesToApply) {
    const src = join(workspaceDir, file);
    const dest = join(sourceDir, file);
    try {
      const content = await readFile(src, "utf-8");
      await writeFile(dest, content, "utf-8");
    } catch {
      // File doesn't exist in workspace, skip
    }
  }
}