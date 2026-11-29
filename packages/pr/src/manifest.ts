// Manifest and lockfile updates

import type {
  DependencyUpdatePackage,
  LockfileUpdate,
  ManifestType,
  ManifestUpdate,
  UpdateGroup,
} from "./types";
import { PrError, PrErrorCode } from "./types";

function getMatchGroup(match: RegExpMatchArray, index: number): string {
  const group = match[index];
  return (group ?? "") as string;
}

/**
 * Updates a package.json file with a new version
 */
export function updatePackageJson(content: string, update: ManifestUpdate): string {
  const pkg = JSON.parse(content);

  const depType = update.dependencyType ?? "dependencies";
  const deps = pkg[depType] ?? {};

  if (!(update.packageName in deps)) {
    // Check other dependency types
    const allDepTypes = [
      "dependencies",
      "devDependencies",
      "peerDependencies",
      "optionalDependencies",
    ];
    let found = false;
    for (const type of allDepTypes) {
      if (pkg[type] && update.packageName in pkg[type]) {
        pkg[type][update.packageName] = update.newVersion;
        found = true;
        break;
      }
    }
    if (!found) {
      throw new PrError(
        PrErrorCode.ManifestUpdateFailed,
        `Package ${update.packageName} not found in ${depType} or any other dependency section`,
      );
    }
  } else {
    deps[update.packageName] = update.newVersion;
    pkg[depType] = deps;
  }

  return `${JSON.stringify(pkg, null, 2)}\n`;
}

/**
 * Updates a pnpm-lock.yaml file
 * Note: This is a simplified implementation. Real implementation would use a proper YAML parser.
 */
export function updatePnpmLock(content: string, update: ManifestUpdate): string {
  // pnpm-lock.yaml uses a specific format
  // This is a basic string replacement - a proper implementation would parse YAML
  const lines = content.split("\n");
  let inPackage = false;
  let currentPackage = "";
  let found = false;

  for (const line of lines) {
    // Detect package entry
    const pkgMatch = line.match(/^(\s+)"?(@?[^/]+(?:\/[^/]+)?)@([^:]+):/);
    if (pkgMatch && pkgMatch.length > 2) {
      const pkgName = getMatchGroup(pkgMatch, 2);
      currentPackage = pkgName;
      inPackage = true;
      continue;
    }

    if (inPackage && currentPackage === update.packageName) {
      // Look for version line
      const versionMatch = line.match(/^(\s+)version:\s+(.+)$/);
      if (versionMatch && versionMatch.length > 1) {
        const indent = versionMatch[1] ?? "";
        // We can't easily modify the array in a for-of loop, so we'll use a different approach
        const index = lines.indexOf(line);
        if (index !== -1) {
          lines[index] = `${indent}version: ${update.newVersion}`;
        }
        found = true;
        break;
      }
    }

    // Reset when we hit a new top-level entry
    if (line.startsWith("  ") && !line.startsWith("    ") && inPackage) {
      inPackage = false;
      currentPackage = "";
    }
  }

  if (!found) {
    throw new PrError(
      PrErrorCode.LockfileUpdateFailed,
      `Could not find ${update.packageName} in pnpm-lock.yaml`,
    );
  }

  return lines.join("\n");
}

/**
 * Updates a yarn.lock file
 */
export function updateYarnLock(content: string, update: ManifestUpdate): string {
  // yarn.lock v1 format
  const lines = content.split("\n");
  let inPackage = false;
  let currentPackage = "";
  let found = false;

  for (const line of lines) {
    // Detect package entry (e.g., "package@^1.0.0:")
    const pkgMatch = line.match(/^"(@?[^@"]+(?:@[^@"]+)?)"?:$/);
    if (pkgMatch !== null && pkgMatch.length > 1) {
      const rawName = pkgMatch[1];
      const pkgName: string = rawName === undefined ? "" : rawName;
      // DEBUG: TypeScript error here
      const parts = pkgName.split("@");
      currentPackage = parts[0] ?? "";
      inPackage = true;
      continue;
    }

    if (inPackage && currentPackage === update.packageName) {
      // Look for version line
      const versionMatch = line.match(/^(\s+)version\s+"(.+)"$/);
      if (versionMatch && versionMatch.length > 1) {
        const indent = versionMatch[1] ?? "";
        const index = lines.indexOf(line);
        if (index !== -1) {
          lines[index] = `${indent}version "${update.newVersion}"`;
        }
        found = true;
        break;
      }
    }

    // Reset on empty line or new package
    if (line === "" && inPackage) {
      inPackage = false;
      currentPackage = "";
    }
  }

  if (!found) {
    throw new PrError(
      PrErrorCode.LockfileUpdateFailed,
      `Could not find ${update.packageName} in yarn.lock`,
    );
  }

  return lines.join("\n");
}

/**
 * Updates a package-lock.json file
 */
export function updatePackageLockJson(content: string, update: ManifestUpdate): string {
  const lock = JSON.parse(content);

  // Update packages section (npm v7+)
  if (lock.packages) {
    for (const [_path, pkgInfo] of Object.entries(lock.packages)) {
      if (typeof pkgInfo === "object" && pkgInfo !== null) {
        const pkg = pkgInfo as { name?: unknown; version?: unknown };
        if (pkg.name === update.packageName && pkg.version !== undefined) {
          pkg.version = update.newVersion;
          // Also update resolved integrity if needed
        }
      }
    }
  }

  // Update dependencies in root (legacy)
  if (lock.dependencies) {
    for (const [name, depInfo] of Object.entries(lock.dependencies)) {
      if (name === update.packageName && typeof depInfo === "object" && depInfo !== null) {
        const dep = depInfo as { version?: unknown };
        if (dep.version !== undefined) {
          dep.version = update.newVersion;
        }
      }
    }
  }

  return `${JSON.stringify(lock, null, 2)}\n`;
}

/**
 * Updates a bun.lockb file (binary format - not directly editable)
 * Returns the original content with a warning
 */
export function updateBunLockb(unusedContent: string, unusedUpdate: ManifestUpdate): string {
  void unusedContent;
  void unusedUpdate;
  // bun.lockb is binary - cannot be directly edited
  // In practice, you'd run `bun install` to regenerate
  throw new PrError(
    PrErrorCode.LockfileUpdateFailed,
    "bun.lockb is binary format and cannot be directly edited. Run 'bun install' to regenerate.",
  );
}

/**
 * Dispatches to the appropriate lockfile updater
 */
export function updateLockfile(
  content: string,
  update: ManifestUpdate,
  type: ManifestType,
): string {
  switch (type) {
    case "package-lock.json":
      return updatePackageLockJson(content, update);
    case "pnpm-lock.yaml":
      return updatePnpmLock(content, update);
    case "yarn.lock":
      return updateYarnLock(content, update);
    case "bun.lockb":
      return updateBunLockb(content, update);
    default:
      throw new PrError(PrErrorCode.LockfileUpdateFailed, `Unsupported lockfile type: ${type}`);
  }
}

/**
 * Detects manifest type from file path
 */
export function detectManifestType(path: string): ManifestType {
  const fileName = path.split("/").pop()?.toLowerCase() ?? "";

  if (fileName === "package.json") return "package.json";
  if (fileName === "package-lock.json") return "package-lock.json";
  if (fileName === "pnpm-lock.yaml") return "pnpm-lock.yaml";
  if (fileName === "yarn.lock") return "yarn.lock";
  if (fileName === "bun.lockb") return "bun.lockb";

  throw new PrError(PrErrorCode.ManifestUpdateFailed, `Unknown manifest type for file: ${path}`);
}

/**
 * Applies all manifest updates for a dependency update package
 */
export async function applyManifestUpdates(
  getFileContent: (path: string) => Promise<string>,
  updates: DependencyUpdatePackage,
): Promise<ManifestUpdate[]> {
  const applied: ManifestUpdate[] = [];

  for (const manifestUpdate of updates.manifestUpdates) {
    const currentContent = await getFileContent(manifestUpdate.path);
    updatePackageJson(currentContent, manifestUpdate);

    applied.push({
      ...manifestUpdate,
      // In a real implementation, we'd write the file here
      // For now, we return the update spec with the understanding it will be applied
    });
  }

  return applied;
}

/**
 * Applies all lockfile updates for a dependency update package
 */
export async function applyLockfileUpdates(
  getFileContent: (path: string) => Promise<string>,
  updates: DependencyUpdatePackage,
): Promise<LockfileUpdate[]> {
  const applied: LockfileUpdate[] = [];

  for (const lockfileUpdate of updates.lockfileUpdates) {
    const currentContent = await getFileContent(lockfileUpdate.path);
    const type = detectManifestType(lockfileUpdate.path);
    const newContent = updateLockfile(
      currentContent,
      {
        type,
        path: lockfileUpdate.path,
        packageName: updates.identity.name,
        newVersion: updates.targetVersion,
        currentVersion: updates.currentVersion,
        dependencyType: "dependencies",
      },
      type,
    );

    applied.push({
      path: lockfileUpdate.path,
      content: newContent,
    });
  }

  return applied;
}

/**
 * Generates all file changes for a group of dependency updates
 */
export function generateFileChanges(
  group: UpdateGroup,
  fileContents: Map<string, string>,
): Array<{ path: string; content: string; isNew: boolean }> {
  const changes: Array<{ path: string; content: string; isNew: boolean }> = [];

  for (const updates of group.updates) {
    // Apply manifest updates
    for (const manifestUpdate of updates.manifestUpdates) {
      const currentContent = fileContents.get(manifestUpdate.path);
      if (!currentContent) continue;

      const newContent = updatePackageJson(currentContent, manifestUpdate);
      changes.push({
        path: manifestUpdate.path,
        content: newContent,
        isNew: false,
      });
    }

    // Apply lockfile updates
    for (const lockfileUpdate of updates.lockfileUpdates) {
      const currentContent = fileContents.get(lockfileUpdate.path);
      if (!currentContent) continue;

      const type = detectManifestType(lockfileUpdate.path);
      const newContent = updateLockfile(
        currentContent,
        {
          type,
          path: lockfileUpdate.path,
          packageName: updates.identity.name,
          newVersion: updates.targetVersion,
          currentVersion: updates.currentVersion,
          dependencyType: "dependencies",
        },
        type,
      );

      changes.push({
        path: lockfileUpdate.path,
        content: newContent,
        isNew: false,
      });
    }
  }

  return changes;
}
