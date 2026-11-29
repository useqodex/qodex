import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, DependencyType, PackageIdentity } from "@qodex/domain";

export interface RustManifestParseError {
  file: string;
  message: string;
}

export interface ParsedRustManifest {
  file: string;
  name: string | undefined;
  version: string | undefined;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  errors: RustManifestParseError[];
}

/**
 * Discovers Cargo.toml files (root + workspace members).
 */
export function discoverRustManifests(rootPath: string): ParsedRustManifest[] {
  const manifests: ParsedRustManifest[] = [];

  // Parse root Cargo.toml
  const rootCargoPath = path.join(rootPath, "Cargo.toml");
  if (fs.existsSync(rootCargoPath)) {
    const parsed = parseCargoToml(rootCargoPath);
    if (parsed) manifests.push(parsed);
  }

  // Parse workspace members
  const rootParsed = parseCargoToml(rootCargoPath);
  if (rootParsed) {
    const workspace = (rootParsed as ParsedRustManifest & { workspaceMembers?: string[] })
      .workspaceMembers;
    if (workspace) {
      for (const member of workspace) {
        const memberPath = path.join(rootPath, member, "Cargo.toml");
        if (fs.existsSync(memberPath)) {
          const parsed = parseCargoToml(memberPath);
          if (parsed) manifests.push(parsed);
        }
      }
    }
  }

  return manifests;
}

/**
 * Parses Cargo.toml (TOML format).
 */
export function parseCargoToml(filePath: string): ParsedRustManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: RustManifestParseError[] = [];
  const packages: Record<string, string> = {};
  const devPackages: Record<string, string> = {};

  try {
    const parsed = parseTomlForDeps(raw);

    // Package info
    const packageInfo = parsed.package as Record<string, unknown> | undefined;
    const name = typeof packageInfo?.name === "string" ? packageInfo.name : undefined;
    const version = typeof packageInfo?.version === "string" ? packageInfo.version : undefined;

    // Dependencies
    const dependencies = parsed.dependencies as Record<string, unknown> | undefined;
    if (dependencies) {
      for (const [name, value] of Object.entries(dependencies)) {
        if (typeof value === "string") {
          packages[name] = value;
        } else if (typeof value === "object" && value !== null) {
          const ver = (value as Record<string, unknown>).version;
          if (typeof ver === "string") {
            packages[name] = ver;
          }
        }
      }
    }

    // Dev dependencies
    const devDependencies = parsed["dev-dependencies"] as Record<string, unknown> | undefined;
    if (devDependencies) {
      for (const [name, value] of Object.entries(devDependencies)) {
        if (typeof value === "string") {
          devPackages[name] = value;
        } else if (typeof value === "object" && value !== null) {
          const ver = (value as Record<string, unknown>).version;
          if (typeof ver === "string") {
            devPackages[name] = ver;
          }
        }
      }
    }

    // Build dependencies
    const buildDependencies = parsed["build-dependencies"] as Record<string, unknown> | undefined;
    if (buildDependencies) {
      for (const [name, value] of Object.entries(buildDependencies)) {
        if (typeof value === "string") {
          devPackages[name] = value;
        } else if (typeof value === "object" && value !== null) {
          const ver = (value as Record<string, unknown>).version;
          if (typeof ver === "string") {
            devPackages[name] = ver;
          }
        }
      }
    }

    // Workspace members
    const workspace = parsed.workspace as Record<string, unknown> | undefined;
    const members = workspace?.members as string[] | undefined;
    const workspaceMembers = members || [];

    return {
      file: filePath,
      name,
      version,
      dependencies: packages,
      devDependencies: devPackages,
      optionalDependencies: {},
      errors,
      workspaceMembers,
    } as ParsedRustManifest & { workspaceMembers?: string[] };
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid TOML",
    });
  }

  return {
    file: filePath,
    name: undefined,
    version: undefined,
    dependencies: {},
    devDependencies: {},
    optionalDependencies: {},
    errors,
  };
}

/**
 * Converts a parsed Cargo.toml into DependencyRecord entries.
 */
export function rustManifestToDependencyRecords(
  parsed: ParsedRustManifest,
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
        ecosystem: "cargo",
        registry: "https://crates.io",
        namespace: undefined,
        name,
        source: "manifest",
        canonicalId: `cargo:${name}`,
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

// Simplified TOML parser for Cargo.toml dependency extraction
function parseTomlForDeps(input: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = input.split("\n");
  let currentSection = "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      currentSection = trimmed.slice(1, -1);
      if (!result[currentSection]) {
        result[currentSection] = {};
      }
      continue;
    }

    const eqIndex = trimmed.indexOf("=");
    if (eqIndex > 0) {
      const key = trimmed.slice(0, eqIndex).trim();
      const value = trimmed
        .slice(eqIndex + 1)
        .trim()
        .replace(/^"|"$/g, "");

      if (currentSection && result[currentSection]) {
        (result[currentSection] as Record<string, unknown>)[key] = value;
      } else {
        result[key] = value;
      }
    }
  }

  return result;
}
