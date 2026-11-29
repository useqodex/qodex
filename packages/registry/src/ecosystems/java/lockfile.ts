import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export interface JavaLockfileParseError {
  file: string;
  message: string;
}

export interface ParsedJavaLockfile {
  file: string;
  packages: Record<string, { version: string; dependencies?: Record<string, string> }>;
  errors: JavaLockfileParseError[];
}

/**
 * Discovers and parses Java lockfiles (Maven dependency tree, Gradle lockfile).
 */
export function discoverJavaLockfile(rootPath: string): ParsedJavaLockfile | undefined {
  // Check for Gradle lockfile (gradle.lockfile or dependencies.lock)
  const gradleLockPath = path.join(rootPath, "gradle.lockfile");
  if (fs.existsSync(gradleLockPath)) {
    return parseGradleLockfile(gradleLockPath);
  }

  const gradleDepsLockPath = path.join(rootPath, "dependencies.lock");
  if (fs.existsSync(gradleDepsLockPath)) {
    return parseGradleLockfile(gradleDepsLockPath);
  }

  // Check for Maven dependency tree output (not a lockfile per se)
  // We can't parse Maven without running mvn, so skip for now

  return undefined;
}

export function parseGradleLockfile(filePath: string): ParsedJavaLockfile {
  const errors: JavaLockfileParseError[] = [];
  let raw: string;

  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return {
      file: filePath,
      packages: {},
      errors: [{ file: filePath, message: "Unable to read Gradle lockfile" }],
    };
  }

  const packages: Record<string, { version: string; dependencies?: Record<string, string> }> = {};
  const lines = raw.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Gradle lockfile format: group:artifact:version
    const parts = trimmed.split(":");
    if (parts.length >= 3) {
      const group = parts[0];
      const artifact = parts[1];
      const version = parts[2];
      if (group && artifact && version) {
        const name = `${group}:${artifact}`;
        packages[name] = { version };
      }
    }
  }

  return { file: filePath, packages, errors };
}

/**
 * Converts a parsed Java lockfile into DependencyRecord entries.
 */
export function javaLockfileToDependencyRecords(
  parsed: ParsedJavaLockfile,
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
      ecosystem: "maven",
      registry: "https://repo1.maven.org/maven2",
      namespace: undefined,
      name,
      source: "lockfile",
      canonicalId: `maven:${name}`,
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
