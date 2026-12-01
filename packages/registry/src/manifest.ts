import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, DependencyType, PackageIdentity } from "@qodex/domain";

export interface ManifestParseError {
  file: string;
  message: string;
}

export interface ParsedManifest {
  file: string;
  name: string | undefined;
  version: string | undefined;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  bundledDependencies: string[] | undefined;
  errors: ManifestParseError[];
}

/**
 * Discovers package.json files under the repository root.
 * Returns the root manifest and any workspace manifests found.
 */
export function discoverManifests(rootPath: string, workspacePatterns: string[]): ParsedManifest[] {
  const manifests: ParsedManifest[] = [];

  // Always parse the root manifest first.
  const rootManifest = parseManifest(path.join(rootPath, "package.json"));
  if (rootManifest) {
    manifests.push(rootManifest);
  }

  // Parse workspace manifests.
  for (const pattern of workspacePatterns) {
    const matched = matchWorkspacePatterns(rootPath, pattern);
    for (const filePath of matched) {
      const parsed = parseManifest(filePath);
      if (parsed) {
        manifests.push(parsed);
      }
    }
  }

  return manifests;
}

function matchWorkspacePatterns(rootPath: string, pattern: string): string[] {
  const results: string[] = [];

  /**
   * Recursively walks the directory tree matching glob patterns.
   * Supports * (single level) and ** (recursive) wildcards.
   */
  function walk(currentPath: string, patternParts: string[]): void {
    if (patternParts.length === 0) {
      // Check if currentPath is a package.json
      if (currentPath.endsWith("package.json") && fs.existsSync(currentPath)) {
        results.push(currentPath);
      }
      return;
    }

    const part = patternParts[0];
    if (part === undefined) return;
    const remaining: string[] = patternParts.slice(1);

    if (part === "**") {
      // ** matches zero or more directories
      // Option 1: match zero directories
      walk(currentPath, remaining);
      // Option 2: match one or more directories
      try {
        const entries = fs.readdirSync(currentPath, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            walk(path.join(currentPath, entry.name), patternParts);
          }
        }
      } catch {
        // Directory doesn't exist or isn't readable
      }
    } else if (part === "*") {
      // * matches exactly one directory level
      try {
        const entries = fs.readdirSync(currentPath, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            const dirPath = path.join(currentPath, entry.name);
            // If this is the last pattern part, look for package.json inside this directory
            if (remaining.length === 0) {
              const pkgJsonPath = path.join(dirPath, "package.json");
              if (fs.existsSync(pkgJsonPath)) {
                results.push(pkgJsonPath);
              }
            } else {
              walk(dirPath, remaining);
            }
          }
        }
      } catch {
        // Directory doesn't exist or isn't readable
      }
    } else {
      // Literal directory name
      const nextPath = path.join(currentPath, part);
      if (fs.existsSync(nextPath)) {
        walk(nextPath, remaining);
      }
    }
  }

  // Split pattern into parts - handle both / and \ as separators
  const patternParts: string[] = pattern.split(/[/\\]/).filter((p) => p.length > 0);
  walk(rootPath, patternParts);

  return results;
}

/**
 * Parses a single package.json file.
 * Returns undefined if the file cannot be read.
 */
export function parseManifest(filePath: string): ParsedManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: ManifestParseError[] = [];
  let parsed: Record<string, unknown>;

  try {
    parsed = JSON.parse(raw) as Record<string, unknown>;
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid JSON",
    });
    return {
      file: filePath,
      name: undefined,
      version: undefined,
      dependencies: {},
      devDependencies: {},
      optionalDependencies: {},
      peerDependencies: {},
      bundledDependencies: undefined,
      errors,
    };
  }

  const getRecord = (key: string): Record<string, string> => {
    const value = parsed[key];
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return {};
    }
    const record: Record<string, string> = {};
    for (const [depName, depValue] of Object.entries(value)) {
      if (typeof depValue === "string") {
        record[depName] = depValue;
      }
    }
    return record;
  };

  const bundled = parsed.bundledDependencies;
  const bundledDependencies: string[] | undefined = Array.isArray(bundled)
    ? bundled.filter((item): item is string => typeof item === "string")
    : undefined;

  return {
    file: filePath,
    name: typeof parsed.name === "string" ? parsed.name : undefined,
    version: typeof parsed.version === "string" ? parsed.version : undefined,
    dependencies: getRecord("dependencies"),
    devDependencies: getRecord("devDependencies"),
    optionalDependencies: getRecord("optionalDependencies"),
    peerDependencies: getRecord("peerDependencies"),
    bundledDependencies,
    errors,
  };
}

/**
 * Converts a parsed manifest into DependencyRecord entries.
 * Each dependency declared in the manifest becomes one record.
 */
export function manifestToDependencyRecords(
  parsed: ParsedManifest,
  sourceManifest: string,
): { records: DependencyRecord[]; errors: string[] } {
  const records: DependencyRecord[] = [];
  const errors: string[] = [];

  if (parsed.errors.length > 0) {
    errors.push(...parsed.errors.map((e) => `${parsed.file}: ${e.message}`));
  }

  const addRecords = (
    deps: Record<string, string>,
    dependencyType: DependencyType,
    direct: boolean,
  ): void => {
    for (const [name, requestedRange] of Object.entries(deps)) {
      const identity: PackageIdentity = {
        ecosystem: "npm",
        registry: "https://registry.npmjs.org",
        namespace: undefined,
        name,
        source: "manifest",
        canonicalId: `npm:${name}`,
      };
      records.push({
        identity,
        currentVersion: undefined,
        requestedRange,
        resolvedVersion: undefined,
        dependencyType,
        direct,
        workspace: false,
        sourceManifest,
        sourceLockfile: undefined,
      });
    }
  };

  addRecords(parsed.dependencies, "direct", true);
  addRecords(parsed.devDependencies, "development", true);
  addRecords(parsed.optionalDependencies, "optional", true);
  addRecords(parsed.peerDependencies, "peer", true);

  return { records, errors };
}
