import * as fs from "node:fs";
import * as path from "node:path";

export interface RepositoryRoot {
  path: string;
  packageJsonPath: string;
  packageLockPath: string | undefined;
  hasLockfile: boolean;
}

const manifestFilename = "package.json";
const lockfileFilename = "package-lock.json";

/**
 * Walks up from `startPath` looking for a package.json.
 * Returns the first directory containing a package.json, or undefined.
 */
export function findRepositoryRoot(startPath: string): RepositoryRoot | undefined {
  let current = path.resolve(startPath);

  for (let i = 0; i < 50; i++) {
    const candidate = path.join(current, manifestFilename);
    if (fs.existsSync(candidate)) {
      const lockCandidate = path.join(current, lockfileFilename);
      const hasLockfile = fs.existsSync(lockCandidate);
      return {
        path: current,
        packageJsonPath: candidate,
        packageLockPath: hasLockfile ? lockCandidate : undefined,
        hasLockfile,
      };
    }

    const parent = path.dirname(current);
    if (parent === current) {
      // Reached the filesystem root.
      break;
    }
    current = parent;
  }

  return undefined;
}

/**
 * Detects whether the repository at `rootPath` uses npm workspaces.
 * Reads package.json workspaces field.
 */
export function detectWorkspaces(rootPath: string): { enabled: boolean; patterns: string[] } {
  const manifestPath = path.join(rootPath, manifestFilename);
  if (!fs.existsSync(manifestPath)) {
    return { enabled: false, patterns: [] };
  }

  let manifest: Record<string, unknown>;
  try {
    manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as Record<string, unknown>;
  } catch {
    return { enabled: false, patterns: [] };
  }

  const workspaces = manifest["workspaces"];
  if (!Array.isArray(workspaces) || workspaces.length === 0) {
    return { enabled: false, patterns: [] };
  }

  const patterns = workspaces.filter((item): item is string => typeof item === "string");

  return { enabled: patterns.length > 0, patterns };
}
