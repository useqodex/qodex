import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, DependencyType, PackageIdentity } from "@qodex/domain";

export interface PythonManifestParseError {
  file: string;
  message: string;
}

export interface ParsedPythonManifest {
  file: string;
  name: string | undefined;
  version: string | undefined;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  errors: PythonManifestParseError[];
}

/**
 * Discovers Python manifest files (pyproject.toml, setup.py, setup.cfg, requirements.txt).
 */
export function discoverPythonManifests(rootPath: string): ParsedPythonManifest[] {
  const manifests: ParsedPythonManifest[] = [];

  // Check for pyproject.toml (modern standard)
  const pyprojectPath = path.join(rootPath, "pyproject.toml");
  if (fs.existsSync(pyprojectPath)) {
    const parsed = parsePyprojectToml(pyprojectPath);
    if (parsed) manifests.push(parsed);
  }

  // Check for setup.py
  const setupPyPath = path.join(rootPath, "setup.py");
  if (fs.existsSync(setupPyPath)) {
    const parsed = parseSetupPy(setupPyPath);
    if (parsed) manifests.push(parsed);
  }

  // Check for setup.cfg
  const setupCfgPath = path.join(rootPath, "setup.cfg");
  if (fs.existsSync(setupCfgPath)) {
    const parsed = parseSetupCfg(setupCfgPath);
    if (parsed) manifests.push(parsed);
  }

  // Check for requirements.txt (can be both manifest and lockfile)
  const reqPath = path.join(rootPath, "requirements.txt");
  if (fs.existsSync(reqPath)) {
    const parsed = parseRequirementsTxtAsManifest(reqPath);
    if (parsed) manifests.push(parsed);
  }

  return manifests;
}

/**
 * Parses pyproject.toml (PEP 621 + Poetry/PDM/Flit formats).
 */
export function parsePyprojectToml(filePath: string): ParsedPythonManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: PythonManifestParseError[] = [];
  const packages: Record<string, string> = {};
  const devPackages: Record<string, string> = {};

  try {
    const parsed = parseTomlForDeps(raw);

    // PEP 621 standard fields
    const project = parsed.project as Record<string, unknown> | undefined;
    if (project) {
      const deps = project.dependencies as string[] | undefined;
      if (deps) {
        for (const dep of deps) {
          const match = dep.match(/^([a-zA-Z0-9_.-]+)\s*([=<>!~]=?)\s*([a-zA-Z0-9_.-]+)/);
          if (match?.[1] && match[3]) packages[match[1].toLowerCase()] = match[3];
        }
      }
      const optDeps = project.optionalDependencies as Record<string, string[]> | undefined;
      if (optDeps) {
        for (const [_, deps] of Object.entries(optDeps)) {
          for (const dep of deps) {
            const match = dep.match(/^([a-zA-Z0-9_.-]+)\s*([=<>!~]=?)\s*([a-zA-Z0-9_.-]+)/);
            if (match?.[1] && match[3]) packages[match[1].toLowerCase()] = match[3];
          }
        }
      }
    }

    // Poetry format
    const tool = parsed.tool as Record<string, unknown> | undefined;
    if (tool) {
      const poetry = tool.poetry as Record<string, unknown> | undefined;
      if (poetry) {
        const deps = poetry.dependencies as Record<string, unknown> | undefined;
        if (deps) {
          for (const [name, version] of Object.entries(deps)) {
            if (name !== "python" && typeof version === "string") {
              packages[name.toLowerCase()] = version;
            }
          }
        }
        const group = poetry.group as Record<string, unknown> | undefined;
        if (group) {
          const dev = group.dev as Record<string, unknown> | undefined;
          if (dev) {
            const devDeps = dev.dependencies as Record<string, unknown> | undefined;
            if (devDeps) {
              for (const [name, version] of Object.entries(devDeps)) {
                if (typeof version === "string") {
                  devPackages[name.toLowerCase()] = version;
                }
              }
            }
          }
        }
      }
    }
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
    dependencies: packages,
    devDependencies: devPackages,
    optionalDependencies: {},
    errors,
  };
}

/**
 * Parses setup.py (legacy format).
 */
export function parseSetupPy(filePath: string): ParsedPythonManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: PythonManifestParseError[] = [];
  const packages: Record<string, string> = {};

  // Simple regex extraction for install_requires
  const installRequiresMatch = raw.match(/install_requires\s*=\s*\[([^\]]+)\]/);
  if (installRequiresMatch?.[1]) {
    const depsStr = installRequiresMatch[1];
    const depMatches = depsStr.match(
      /['"]([a-zA-Z0-9_.-]+)\s*([=<>!~]=?)\s*([a-zA-Z0-9_.-]+)['"]/g,
    );
    if (depMatches) {
      for (const dep of depMatches) {
        const match = dep.match(/['"]([a-zA-Z0-9_.-]+)\s*([=<>!~]=?)\s*([a-zA-Z0-9_.-]+)['"]/);
        if (match?.[1] && match[3]) packages[match[1].toLowerCase()] = match[3];
      }
    }
  }

  return {
    file: filePath,
    name: undefined,
    version: undefined,
    dependencies: packages,
    devDependencies: {},
    optionalDependencies: {},
    errors,
  };
}

/**
 * Parses setup.cfg (legacy format).
 */
export function parseSetupCfg(filePath: string): ParsedPythonManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: PythonManifestParseError[] = [];
  const packages: Record<string, string> = {};

  // Parse [options] install_requires
  const installRequiresMatch = raw.match(
    /\[options\]\s*install_requires\s*=\s*([\s\S]*?)(?:\n\[|\n$)/,
  );
  if (installRequiresMatch?.[1]) {
    const depsStr = installRequiresMatch[1];
    const lines = depsStr.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const match = trimmed.match(/^([a-zA-Z0-9_.-]+)\s*([=<>!~]=?)\s*([a-zA-Z0-9_.-]+)/);
      if (match?.[1] && match[3]) packages[match[1].toLowerCase()] = match[3];
    }
  }

  return {
    file: filePath,
    name: undefined,
    version: undefined,
    dependencies: packages,
    devDependencies: {},
    optionalDependencies: {},
    errors,
  };
}

/**
 * Parses requirements.txt as a manifest (direct dependencies).
 */
export function parseRequirementsTxtAsManifest(filePath: string): ParsedPythonManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: PythonManifestParseError[] = [];
  const packages: Record<string, string> = {};
  const devPackages: Record<string, string> = {};

  const lines = raw.split("\n");
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Check for dev dependencies (often in separate files or marked)
    const isDev = trimmed.includes("--dev") || trimmed.includes("dev");
    const cleanLine = trimmed.replace(/--dev|dev/g, "").trim();

    const match = cleanLine.match(/^([a-zA-Z0-9_.-]+)\s*([=<>!~]=?)\s*([a-zA-Z0-9_.-]+)/);
    if (match?.[1] && match[3]) {
      const name = match[1].toLowerCase();
      const version = match[3];
      if (isDev) devPackages[name] = version;
      else packages[name] = version;
    }
  }

  return {
    file: filePath,
    name: undefined,
    version: undefined,
    dependencies: packages,
    devDependencies: devPackages,
    optionalDependencies: {},
    errors,
  };
}

/**
 * Converts a parsed Python manifest into DependencyRecord entries.
 */
export function pythonManifestToDependencyRecords(
  parsed: ParsedPythonManifest,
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
        ecosystem: "pypi",
        registry: "https://pypi.org",
        namespace: undefined,
        name,
        source: "manifest",
        canonicalId: `pypi:${name}`,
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

// Simplified TOML parser for dependency extraction
function parseTomlForDeps(input: string): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const lines = input.split("\n");
  let currentSection = "";

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
      currentSection = trimmed.slice(1, -1);
      result[currentSection] = {};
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
