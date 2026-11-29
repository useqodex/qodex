import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export interface YarnLockfileParseError {
  file: string;
  message: string;
}

export interface ParsedYarnLockfile {
  file: string;
  packages: Record<string, { version: string; dependencies?: Record<string, string> }>;
  rootDependencies: Record<string, string>;
  errors: YarnLockfileParseError[];
}

/**
 * Discovers and parses yarn.lock under the repository root.
 */
export function discoverYarnLockfile(rootPath: string): ParsedYarnLockfile | undefined {
  const lockPath = path.join(rootPath, "yarn.lock");
  if (!fs.existsSync(lockPath)) {
    return undefined;
  }
  return parseYarnLockfile(lockPath);
}

/**
 * Parses a yarn.lock file.
 * Yarn lockfile format (v1/v2):
 * - Each entry starts with a package name and version
 * - Followed by indented key-value pairs
 */
export function parseYarnLockfile(filePath: string): ParsedYarnLockfile {
  const errors: YarnLockfileParseError[] = [];
  let raw: string;

  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return {
      file: filePath,
      packages: {},
      rootDependencies: {},
      errors: [{ file: filePath, message: "Unable to read lockfile" }],
    };
  }

  const packages: Record<string, { version: string; dependencies?: Record<string, string> }> = {};
  const rootDependencies: Record<string, string> = {};

  try {
    parseYarnLockfileContent(raw, packages, rootDependencies);
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid lockfile format",
    });
  }

  return {
    file: filePath,
    packages,
    rootDependencies,
    errors,
  };
}

function parseYarnLockfileContent(
  content: string,
  packages: Record<string, { version: string; dependencies?: Record<string, string> }>,
  _rootDependencies: Record<string, string>,
): void {
  const lines = content.split("\n");
  let currentPackage: {
    name: string;
    version: string;
    dependencies?: Record<string, string>;
  } | null = null;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    const trimmed = line.trim();

    // Skip empty lines and comments
    if (!trimmed || trimmed.startsWith("#")) continue;

    // Check if this is a package header (not indented)
    if (!line.startsWith(" ") && !line.startsWith("\t")) {
      // Save previous package
      if (currentPackage) {
        const key = `${currentPackage.name}@${currentPackage.version}`;
        packages[key] = {
          version: currentPackage.version,
          dependencies: currentPackage.dependencies || {},
        };
      }

      // Parse new package header
      // Format: "package-name@version" or "package-name@version, package-name@version"
      const header = trimmed;
      const match = header.match(/^(.+?)@(.+?)(?:,|$)/);
      if (match?.[1] && match[2]) {
        const name = match[1].replace(/^"|"$/g, ""); // Remove quotes
        const version = match[2].replace(/^"|"$/g, "");
        currentPackage = { name, version, dependencies: {} };
      } else {
        currentPackage = null;
      }
    } else if (currentPackage) {
      // Indented line - property of current package
      const colonIndex = trimmed.indexOf(":");
      if (colonIndex > 0) {
        const key = trimmed.slice(0, colonIndex).trim();
        const value = trimmed
          .slice(colonIndex + 1)
          .trim()
          .replace(/^"|"$/g, "");

        if (key === "version") {
          currentPackage.version = value;
        } else if (key === "dependencies") {
          // Dependencies are on subsequent indented lines
          // We'll parse them as we go
        } else if (key.startsWith("  ")) {
          // This is a dependency entry
          const depMatch = key.match(/^ {2}"(.+?)"$/);
          if (depMatch?.[1]) {
            const depName = depMatch[1];
            currentPackage.dependencies = currentPackage.dependencies || {};
            currentPackage.dependencies[depName] = value;
          }
        }
      }
    }
  }

  // Save last package
  if (currentPackage) {
    const key = `${currentPackage.name}@${currentPackage.version}`;
    packages[key] = {
      version: currentPackage.version,
      dependencies: currentPackage.dependencies || {},
    };
  }
}

/**
 * Converts a parsed yarn lockfile into DependencyRecord entries for transitive
 * dependencies not already covered by the manifest.
 */
export function yarnLockfileToDependencyRecords(
  parsed: ParsedYarnLockfile,
  sourceLockfile: string,
  existingNames: Set<string>,
): { records: DependencyRecord[]; errors: string[] } {
  const records: DependencyRecord[] = [];
  const errors: string[] = [];

  if (parsed.errors.length > 0) {
    errors.push(...parsed.errors.map((e) => `${parsed.file}: ${e.message}`));
  }

  for (const [key, entry] of Object.entries(parsed.packages)) {
    // Extract package name from "name@version" key
    const nameMatch = key.match(/^(.+)@.+$/);
    const name = nameMatch ? nameMatch[1] : key;

    if (!name || existingNames.has(name)) {
      continue;
    }

    const identity: PackageIdentity = {
      ecosystem: "yarn",
      registry: "https://registry.npmjs.org",
      namespace: undefined,
      name,
      source: "lockfile",
      canonicalId: `yarn:${name}`,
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
