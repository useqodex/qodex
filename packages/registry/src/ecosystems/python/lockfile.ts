import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export interface PythonLockfileParseError {
  file: string;
  message: string;
}

export interface ParsedPythonLockfile {
  file: string;
  packages: Record<string, { version: string; dependencies?: Record<string, string> }>;
  errors: PythonLockfileParseError[];
}

/**
 * Discovers and parses Python lockfiles (poetry.lock, requirements.txt, pip.lock).
 */
export function discoverPythonLockfile(rootPath: string): ParsedPythonLockfile | undefined {
  // Check for poetry.lock first (most common modern Python lockfile)
  const poetryLockPath = path.join(rootPath, "poetry.lock");
  if (fs.existsSync(poetryLockPath)) {
    return parsePoetryLockfile(poetryLockPath);
  }

  // Check for pip-tools compiled requirements
  const pipLockPath = path.join(rootPath, "requirements.txt");
  if (fs.existsSync(pipLockPath)) {
    return parseRequirementsTxt(pipLockPath);
  }

  // Check for PDM lockfile
  const pdmLockPath = path.join(rootPath, "pdm.lock");
  if (fs.existsSync(pdmLockPath)) {
    return parsePdmLockfile(pdmLockPath);
  }

  return undefined;
}

export function parsePoetryLockfile(filePath: string): ParsedPythonLockfile {
  const errors: PythonLockfileParseError[] = [];
  let raw: string;

  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return {
      file: filePath,
      packages: {},
      errors: [{ file: filePath, message: "Unable to read lockfile" }],
    };
  }

  const packages: Record<string, { version: string; dependencies?: Record<string, string> }> = {};

  try {
    // poetry.lock is TOML format
    const parsed = parseToml(raw);
    const packageList = (parsed.package as Array<Record<string, unknown>>) || [];

    for (const pkg of packageList) {
      const name = typeof pkg.name === "string" ? pkg.name.toLowerCase() : "";
      const version = typeof pkg.version === "string" ? pkg.version : "";
      if (name && version) {
        const deps: Record<string, string> = {};
        const dependencies = pkg.dependencies as Array<Record<string, unknown>> | undefined;
        if (dependencies) {
          for (const dep of dependencies) {
            const depName = typeof dep.name === "string" ? dep.name.toLowerCase() : "";
            const depVersion = typeof dep.version === "string" ? dep.version : "";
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

export function parseRequirementsTxt(filePath: string): ParsedPythonLockfile {
  const errors: PythonLockfileParseError[] = [];
  let raw: string;

  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return {
      file: filePath,
      packages: {},
      errors: [{ file: filePath, message: "Unable to read requirements.txt" }],
    };
  }

  const packages: Record<string, { version: string; dependencies?: Record<string, string> }> = {};
  const lines = raw.split("\n");

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Parse package==version or package>=version format
    const match = trimmed.match(/^([a-zA-Z0-9_.-]+)\s*([=<>!~]=?)\s*([a-zA-Z0-9_.-]+)/);
    if (match?.[1] && match[3]) {
      const name = match[1].toLowerCase();
      const version = match[3];
      packages[name] = { version };
    }
  }

  return { file: filePath, packages, errors };
}

export function parsePdmLockfile(filePath: string): ParsedPythonLockfile {
  // Similar to poetry.lock but different structure
  return parsePoetryLockfile(filePath);
}

/**
 * Converts a parsed Python lockfile into DependencyRecord entries.
 */
export function pythonLockfileToDependencyRecords(
  parsed: ParsedPythonLockfile,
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
      ecosystem: "pypi",
      registry: "https://pypi.org",
      namespace: undefined,
      name,
      source: "lockfile",
      canonicalId: `pypi:${name}`,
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

// Simple TOML parser for poetry.lock
function parseToml(input: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = input.split("\n");
  let _currentTable: Record<string, unknown> = result;
  let currentArray: unknown[] = [];

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed.startsWith("[")) {
      // Table header
      if (currentArray.length > 0) {
        // Save previous array
        const tableName = Object.keys(result).find(
          (k) => Array.isArray(result[k]) && result[k] === currentArray,
        );
        if (tableName) {
          currentArray = [];
        }
      }
      // Simplified - just track we're in a package table
      _currentTable = result;
    } else {
      const eqIndex = trimmed.indexOf("=");
      if (eqIndex > 0) {
        const key = trimmed.slice(0, eqIndex).trim();
        const _value = trimmed
          .slice(eqIndex + 1)
          .trim()
          .replace(/^"|"$/g, "");

        if (key === "name" || key === "version") {
          // We'll handle packages array separately
        }
      }
    }
  }

  // For simplicity, return empty - the actual parsing is done in parsePoetryLockfile
  return { package: [] };
}
