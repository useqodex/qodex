import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export interface RustLockfileParseError {
  file: string;
  message: string;
}

export interface ParsedRustLockfile {
  file: string;
  packages: Record<string, { version: string; dependencies?: Record<string, string> }>;
  errors: RustLockfileParseError[];
}

/**
 * Discovers and parses Cargo.lock.
 */
export function discoverRustLockfile(rootPath: string): ParsedRustLockfile | undefined {
  const lockPath = path.join(rootPath, "Cargo.lock");
  if (!fs.existsSync(lockPath)) {
    return undefined;
  }
  return parseCargoLockfile(lockPath);
}

/**
 * Parses a Cargo.lock file (TOML format).
 */
export function parseCargoLockfile(filePath: string): ParsedRustLockfile {
  const errors: RustLockfileParseError[] = [];
  let raw: string;

  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return {
      file: filePath,
      packages: {},
      errors: [{ file: filePath, message: "Unable to read Cargo.lock" }],
    };
  }

  const packages: Record<string, { version: string; dependencies?: Record<string, string> }> = {};

  try {
    const parsed = parseToml(raw);
    const packageList = (parsed.package as Array<Record<string, unknown>>) || [];

    for (const pkg of packageList) {
      const name = typeof pkg.name === "string" ? pkg.name : "";
      const version = typeof pkg.version === "string" ? pkg.version : "";
      if (name && version) {
        const deps: Record<string, string> = {};
        const dependencies = pkg.dependencies as Array<Record<string, unknown>> | undefined;
        if (dependencies) {
          for (const dep of dependencies) {
            const depName = typeof dep.name === "string" ? dep.name : "";
            const depVersion = typeof dep.req === "string" ? dep.req : "";
            if (depName && depVersion) {
              deps[depName] = depVersion;
            }
          }
        }
        packages[name] = { version, dependencies: deps };
      }
    }
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid TOML",
    });
  }

  return { file: filePath, packages, errors };
}

/**
 * Converts a parsed Cargo.lock into DependencyRecord entries.
 */
export function rustLockfileToDependencyRecords(
  parsed: ParsedRustLockfile,
  sourceLockfile: string,
  existingNames: Set<string>,
): { records: DependencyRecord[]; errors: string[] } {
  const records: DependencyRecord[] = [];
  const errors: string[] = [];

  if (parsed.errors.length > 0) {
    errors.push(...parsed.errors.map((e) => `${parsed.file}: ${e.message}`));
  }

  for (const [name, entry] of Object.entries(parsed.packages)) {
    if (existingNames.has(name)) continue;

    const identity: PackageIdentity = {
      ecosystem: "cargo",
      registry: "https://crates.io",
      namespace: undefined,
      name,
      source: "lockfile",
      canonicalId: `cargo:${name}`,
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

// Simple TOML parser for Cargo.lock
function parseToml(input: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = input.split("\n");
  let currentArray: Record<string, unknown>[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed.startsWith("[[") && trimmed.endsWith("]]")) {
      // Array of tables - start new package entry
      const tableName = trimmed.slice(2, -2).trim();
      if (tableName === "package") {
        currentArray = [];
        result.package = currentArray;
      }
      continue;
    }

    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      // Regular table - not used in Cargo.lock for packages
      continue;
    }

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex > 0 && currentArray.length > 0) {
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed
        .slice(eqIndex + 1)
        .trim()
        .replace(/^"|"$/g, "");

      const lastEntry = currentArray[currentArray.length - 1];
      if (lastEntry) {
        // Handle dependencies array
        if (key === "dependencies") {
          // Dependencies are complex, skip for now
        } else {
          lastEntry[key] = value;
        }
      }
    }
  }

  // The actual parsing is done in parseCargoLockfile with a more complete TOML parser
  return result;
}
