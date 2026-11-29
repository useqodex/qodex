import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, DependencyType, PackageIdentity } from "@qodex/domain";

export interface GoManifestParseError {
  file: string;
  message: string;
}

export interface ParsedGoManifest {
  file: string;
  module: string | undefined;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  errors: GoManifestParseError[];
}

/**
 * Discovers go.mod files (root + modules in subdirectories).
 */
export function discoverGoManifests(rootPath: string): ParsedGoManifest[] {
  const manifests: ParsedGoManifest[] = [];

  // Parse root go.mod
  const rootGoModPath = path.join(rootPath, "go.mod");
  if (fs.existsSync(rootGoModPath)) {
    const parsed = parseGoMod(rootGoModPath);
    if (parsed) manifests.push(parsed);
  }

  // Look for go.mod in subdirectories (multi-module repos)
  try {
    const entries = fs.readdirSync(rootPath, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        entry.name !== "node_modules" &&
        entry.name !== "vendor"
      ) {
        const subGoModPath = path.join(rootPath, entry.name, "go.mod");
        if (fs.existsSync(subGoModPath)) {
          const parsed = parseGoMod(subGoModPath);
          if (parsed) manifests.push(parsed);
        }
      }
    }
  } catch {
    // Ignore errors
  }

  return manifests;
}

/**
 * Parses a go.mod file.
 */
export function parseGoMod(filePath: string): ParsedGoManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: GoManifestParseError[] = [];
  const packages: Record<string, string> = {};
  let module: string | undefined;

  const lines = raw.split("\n");
  let inRequireBlock = false;
  let inExcludeBlock = false;
  let inReplaceBlock = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("//")) continue;

    // Module declaration
    if (trimmed.startsWith("module ")) {
      module = trimmed.slice(7).trim();
      continue;
    }

    // Require block
    if (trimmed === "require (") {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && trimmed === ")") {
      inRequireBlock = false;
      continue;
    }
    if (inRequireBlock) {
      // Format: module version [// indirect]
      const parts = trimmed.split(/\s+/);
      if (parts.length >= 2) {
        const name = parts[0];
        const version = parts[1];
        // Skip indirect dependencies (transitive)
        if (name && version && !trimmed.includes("// indirect")) {
          packages[name] = version;
        }
      }
      continue;
    }

    // Single-line require
    if (trimmed.startsWith("require ")) {
      const rest = trimmed.slice(8).trim();
      const parts = rest.split(/\s+/);
      if (parts.length >= 2) {
        const name = parts[0];
        const version = parts[1];
        if (name && version && !rest.includes("// indirect")) {
          packages[name] = version;
        }
      }
      continue;
    }

    // Exclude and replace blocks (skip for now)
    if (trimmed === "exclude (") {
      inExcludeBlock = true;
      continue;
    }
    if (inExcludeBlock && trimmed === ")") {
      inExcludeBlock = false;
      continue;
    }
    if (trimmed === "replace (") {
      inReplaceBlock = true;
      continue;
    }
    if (inReplaceBlock && trimmed === ")") {
      inReplaceBlock = false;
    }
  }

  return {
    file: filePath,
    module,
    dependencies: packages,
    devDependencies: {},
    optionalDependencies: {},
    errors,
  };
}

/**
 * Converts a parsed go.mod into DependencyRecord entries.
 */
export function goManifestToDependencyRecords(
  parsed: ParsedGoManifest,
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
        ecosystem: "go",
        registry: "https://proxy.golang.org",
        namespace: undefined,
        name,
        source: "manifest",
        canonicalId: `go:${name}`,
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

  return { records, errors };
}
