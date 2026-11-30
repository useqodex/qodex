import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export interface LockfileParseError {
  file: string;
  message: string;
}

export interface ParsedLockfile {
  file: string;
  lockfileVersion: number | undefined;
  packages: Record<string, { version: string; dependencies?: Record<string, string> }>;
  rootDependencies: Record<string, string>;
  errors: LockfileParseError[];
}

/**
 * Discovers and parses package-lock.json under the repository root.
 */
export function discoverLockfile(rootPath: string): ParsedLockfile | undefined {
  const lockPath = path.join(rootPath, "package-lock.json");
  if (!fs.existsSync(lockPath)) {
    return undefined;
  }
  return parseLockfile(lockPath);
}

/**
 * Parses a package-lock.json file (lockfileVersion 1, 2, or 3).
 */
export function parseLockfile(filePath: string): ParsedLockfile {
  const errors: LockfileParseError[] = [];
  let raw: string;

  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return {
      file: filePath,
      lockfileVersion: undefined,
      packages: {},
      rootDependencies: {},
      errors: [{ file: filePath, message: "Unable to read lockfile" }],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid JSON",
    });
    return {
      file: filePath,
      lockfileVersion: undefined,
      packages: {},
      rootDependencies: {},
      errors,
    };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    errors.push({ file: filePath, message: "Lockfile root is not an object" });
    return {
      file: filePath,
      lockfileVersion: undefined,
      packages: {},
      rootDependencies: {},
      errors,
    };
  }

  const obj = parsed as Record<string, unknown>;
  const lockfileVersion = typeof obj.lockfileVersion === "number" ? obj.lockfileVersion : undefined;

  const packages: Record<string, { version: string; dependencies?: Record<string, string> }> = {};
  const rootDependencies: Record<string, string> = {};

  if (lockfileVersion === 1) {
    // lockfileVersion 1: flat "dependencies" map at root
    const deps = obj.dependencies;
    if (deps && typeof deps === "object" && !Array.isArray(deps)) {
      for (const [name, value] of Object.entries(deps as Record<string, unknown>)) {
        const entry = value as Record<string, unknown> | undefined;
        const version = entry && typeof entry.version === "string" ? entry.version : undefined;
        if (version) {
          packages[name] = { version };
          rootDependencies[name] = version;
        }
      }
    }
  } else if (lockfileVersion !== undefined && lockfileVersion >= 2) {
    // lockfileVersion 2/3: "packages" map with node_modules paths
    const packagesMap = obj.packages;
    if (packagesMap && typeof packagesMap === "object" && !Array.isArray(packagesMap)) {
      const packagesRecord = packagesMap as Record<string, unknown>;

      // Root dependencies are listed under the root package entry "".
      const rootPkg = packagesRecord[""] as Record<string, unknown> | undefined;
      if (rootPkg && typeof rootPkg === "object" && !Array.isArray(rootPkg)) {
        const rootDeps = rootPkg.dependencies;
        if (rootDeps && typeof rootDeps === "object" && !Array.isArray(rootDeps)) {
          const rootDepsRecord = rootDeps as Record<string, unknown>;
          for (const [depName, depVersion] of Object.entries(rootDepsRecord)) {
            if (typeof depVersion === "string") {
              rootDependencies[depName] = depVersion;
            }
          }
        }
      }

      for (const [pkgPath, pkgValue] of Object.entries(packagesRecord)) {
        const entry = pkgValue as Record<string, unknown> | undefined;
        if (!entry) continue;
        const version = typeof entry.version === "string" ? entry.version : undefined;
        if (!version) continue;

        // Package path is like "node_modules/lodash" or "node_modules/foo/node_modules/bar"
        // Extract the actual package name (last segment after node_modules/)
        const name = extractPackageNameFromPath(pkgPath);

        // Skip the root package entry (empty name).
        if (!name) {
          continue;
        }

        let dependencies: Record<string, string> | undefined;
        const deps = entry.dependencies;
        if (deps && typeof deps === "object" && !Array.isArray(deps)) {
          dependencies = {};
          const depsRecord = deps as Record<string, unknown>;
          for (const [depName, depValue] of Object.entries(depsRecord)) {
            if (typeof depValue === "string") {
              dependencies[depName] = depValue;
            }
          }
        }

        const packageEntry: { version: string; dependencies?: Record<string, string> } = {
          version,
        };
        if (dependencies !== undefined) {
          packageEntry.dependencies = dependencies;
        }
        packages[name] = packageEntry;
      }
    }
  }

  return {
    file: filePath,
    lockfileVersion,
    packages,
    rootDependencies,
    errors,
  };
}

/**
 * Extracts the package name from a node_modules path.
 * Handles nested node_modules: "node_modules/foo/node_modules/bar" -> "bar"
 * Handles scoped packages: "node_modules/@scope/pkg" -> "@scope/pkg"
 */
function extractPackageNameFromPath(pkgPath: string): string {
  // Split by node_modules/ and take the last segment
  const segments = pkgPath.split("node_modules/");
  const lastSegment = segments[segments.length - 1] || "";
  return lastSegment;
}

/**
 * Converts a parsed lockfile into DependencyRecord entries for transitive
 * dependencies not already covered by the manifest.
 */
export function lockfileToDependencyRecords(
  parsed: ParsedLockfile,
  sourceLockfile: string,
  existingNames: Set<string>,
): { records: DependencyRecord[]; errors: string[] } {
  const records: DependencyRecord[] = [];
  const errors: string[] = [];

  if (parsed.errors.length > 0) {
    errors.push(...parsed.errors.map((e) => `${parsed.file}: ${e.message}`));
  }

  for (const [name, entry] of Object.entries(parsed.packages)) {
    if (existingNames.has(name)) {
      continue;
    }

    const identity: PackageIdentity = {
      ecosystem: "npm",
      registry: "https://registry.npmjs.org",
      namespace: undefined,
      name,
      source: "lockfile",
      canonicalId: `npm:${name}`,
    };

    records.push({
      identity,
      currentVersion: entry.version,
      requestedRange: undefined,
      resolvedVersion: entry.version,
      dependencyType: "transitive",
      direct: false,
      workspace: false,
      sourceManifest: undefined,
      sourceLockfile,
    });
  }

  return { records, errors };
}
