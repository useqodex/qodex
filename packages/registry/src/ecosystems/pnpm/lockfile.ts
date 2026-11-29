import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export interface PnpmLockfileParseError {
  file: string;
  message: string;
}

export interface ParsedPnpmLockfile {
  file: string;
  lockfileVersion: string | undefined;
  packages: Record<
    string,
    {
      version: string;
      dependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    }
  >;
  rootDependencies: Record<string, string>;
  errors: PnpmLockfileParseError[];
}

/**
 * Discovers and parses pnpm-lock.yaml under the repository root.
 */
export function discoverPnpmLockfile(rootPath: string): ParsedPnpmLockfile | undefined {
  const lockPath = path.join(rootPath, "pnpm-lock.yaml");
  if (!fs.existsSync(lockPath)) {
    return undefined;
  }
  return parsePnpmLockfile(lockPath);
}

/**
 * Parses a pnpm-lock.yaml file.
 */
export function parsePnpmLockfile(filePath: string): ParsedPnpmLockfile {
  const errors: PnpmLockfileParseError[] = [];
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
    parsed = parseYaml(raw);
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid YAML",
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
  const lockfileVersion = typeof obj.lockfileVersion === "string" ? obj.lockfileVersion : undefined;

  const packages: Record<
    string,
    {
      version: string;
      dependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    }
  > = {};
  const rootDependencies: Record<string, string> = {};

  // pnpm lockfile structure: packages map with pkg path as key
  const packagesMap = obj.packages;
  if (packagesMap && typeof packagesMap === "object" && !Array.isArray(packagesMap)) {
    const packagesRecord = packagesMap as Record<string, unknown>;

    // Root dependencies are listed under the root package entry "".
    const rootPkg = packagesRecord[""] as Record<string, unknown> | undefined;
    if (rootPkg && typeof rootPkg === "object" && !Array.isArray(rootPkg)) {
      const rootDeps = rootPkg.dependencies;
      if (rootDeps && typeof rootDeps === "object" && !Array.isArray(rootDeps)) {
        const rootDepsRecord = rootDeps as Record<string, unknown>;
        for (const [depName, depValue] of Object.entries(rootDepsRecord)) {
          if (typeof depValue === "string") {
            rootDependencies[depName] = depValue;
          }
        }
      }

      // Optional dependencies at root
      const rootOptDeps = rootPkg.optionalDependencies;
      if (rootOptDeps && typeof rootOptDeps === "object" && !Array.isArray(rootOptDeps)) {
        const rootOptDepsRecord = rootOptDeps as Record<string, unknown>;
        for (const [depName, depValue] of Object.entries(rootOptDepsRecord)) {
          if (typeof depValue === "string") {
            rootDependencies[depName] = depValue;
          }
        }
      }
    }

    for (const [pkgPath, pkgValue] of Object.entries(packagesRecord)) {
      const entry = pkgValue as Record<string, unknown> | undefined;
      if (!entry) continue;
      const version = typeof entry.version === "string" ? entry.version : undefined;
      if (!version) continue;

      // Package path is like "lodash@4.17.21" -> name is "lodash"
      const nameMatch = pkgPath.match(/^(.+)@.+$/);
      const name = nameMatch ? nameMatch[1] : pkgPath;

      // Skip the root package entry (empty name).
      if (!name || name === "") {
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

      let optionalDependencies: Record<string, string> | undefined;
      const optDeps = entry.optionalDependencies;
      if (optDeps && typeof optDeps === "object" && !Array.isArray(optDeps)) {
        optionalDependencies = {};
        const optDepsRecord = optDeps as Record<string, unknown>;
        for (const [depName, depValue] of Object.entries(optDepsRecord)) {
          if (typeof depValue === "string") {
            optionalDependencies[depName] = depValue;
          }
        }
      }

      const packageEntry: {
        version: string;
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      } = {
        version,
      };
      if (dependencies !== undefined) {
        packageEntry.dependencies = dependencies;
      }
      if (optionalDependencies !== undefined) {
        packageEntry.optionalDependencies = optionalDependencies;
      }
      packages[name] = packageEntry;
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
 * Converts a parsed pnpm lockfile into DependencyRecord entries for transitive
 * dependencies not already covered by the manifest.
 */
export function pnpmLockfileToDependencyRecords(
  parsed: ParsedPnpmLockfile,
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
      ecosystem: "pnpm",
      registry: "https://registry.npmjs.org",
      namespace: undefined,
      name,
      source: "lockfile",
      canonicalId: `pnpm:${name}`,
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

// Simple YAML parser for pnpm-lock.yaml
// Handles the subset of YAML used in pnpm lockfiles
function parseYaml(input: string): unknown {
  const lines = input.split("\n");
  const root: Record<string, unknown> = {};
  const stack: Array<{ obj: Record<string, unknown>; indent: number }> = [
    { obj: root, indent: -1 },
  ];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const indent = line.length - line.trimStart().length;

    // Pop stack to correct level
    let stackIndex = stack.length - 1;
    while (stackIndex > 0) {
      const entry = stack[stackIndex];
      if (!entry || entry.indent < indent) break;
      stackIndex--;
    }
    stack.length = stackIndex + 1;

    if (stack.length === 0) {
      continue;
    }

    const last = stack[stack.length - 1];
    if (!last) continue;
    const parent = last.obj;

    // Key-value pair
    const colonIndex = trimmed.indexOf(":");
    if (colonIndex > 0) {
      const key = trimmed.slice(0, colonIndex).trim();
      const value = trimmed.slice(colonIndex + 1).trim();

      if (value === "" || value === "|" || value === ">") {
        // Nested object or multiline string - push new level
        const newObj: Record<string, unknown> = {};
        parent[key] = newObj;
        stack.push({ obj: newObj, indent });
      } else {
        // Simple value
        parent[key] = parseYamlValue(value);
      }
    } else if (trimmed.startsWith("- ")) {
      // Array item
      const value = trimmed.slice(2).trim();
      if (!parent._array) {
        parent._array = [];
      }
      const arr = parent._array as unknown[];
      arr.push(parseYamlValue(value));
    }
  }

  // Convert _array properties to actual arrays
  function convertArrays(obj: Record<string, unknown>): void {
    for (const [key, value] of Object.entries(obj)) {
      if (key === "_array" && Array.isArray(value)) {
        obj[key] = value;
      } else if (value && typeof value === "object" && !Array.isArray(value)) {
        convertArrays(value as Record<string, unknown>);
      }
    }
  }
  convertArrays(root);

  return root;
}

function parseYamlValue(value: string): unknown {
  // Remove quotes
  if (
    (value.startsWith('"') && value.endsWith('"')) ||
    (value.startsWith("'") && value.endsWith("'"))
  ) {
    return value.slice(1, -1);
  }
  // Boolean
  if (value === "true") return true;
  if (value === "false") return false;
  // Null
  if (value === "null" || value === "~") return null;
  // Number
  if (/^-?\d+$/.test(value)) return parseInt(value, 10);
  if (/^-?\d+\.\d+$/.test(value)) return parseFloat(value);
  // String
  return value;
}
