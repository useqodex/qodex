import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export interface GoLockfileParseError {
  file: string;
  message: string;
}

export interface ParsedGoLockfile {
  file: string;
  packages: Record<string, { version: string; dependencies?: Record<string, string> }>;
  errors: GoLockfileParseError[];
}

/**
 * Discovers and parses go.sum (Go modules checksum file).
 */
export function discoverGoLockfile(rootPath: string): ParsedGoLockfile | undefined {
  const lockPath = path.join(rootPath, "go.sum");
  if (!fs.existsSync(lockPath)) {
    return undefined;
  }
  return parseGoSum(lockPath);
}

/**
 * Parses a go.sum file.
 * Format: module version hash
 */
export function parseGoSum(filePath: string): ParsedGoLockfile {
  const errors: GoLockfileParseError[] = [];
  let raw: string;

  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return {
      file: filePath,
      packages: {},
      errors: [{ file: filePath, message: "Unable to read go.sum" }],
    };
  }

  const packages: Record<string, { version: string; dependencies?: Record<string, string> }> = {};
  const lines = raw.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;

    // Format: module version hash
    const parts = trimmed.split(/\s+/);
    if (parts.length >= 2) {
      const name = parts[0];
      const version = parts[1];
      // go.sum can have multiple entries per module (different versions/hashes)
      // We only keep the first version we see
      if (name && version && !packages[name]) {
        packages[name] = { version };
      }
    }
  }

  return { file: filePath, packages, errors };
}

/**
 * Converts a parsed go.sum into DependencyRecord entries.
 */
export function goLockfileToDependencyRecords(
  parsed: ParsedGoLockfile,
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
      ecosystem: "go",
      registry: "https://proxy.golang.org",
      namespace: undefined,
      name,
      source: "lockfile",
      canonicalId: `go:${name}`,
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
