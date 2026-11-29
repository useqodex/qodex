import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { detectWorkspaces, findRepositoryRoot } from "../../repository.js";
import { discoverPythonLockfile, pythonLockfileToDependencyRecords } from "./lockfile.js";
import { discoverPythonManifests, pythonManifestToDependencyRecords } from "./manifest.js";

export interface PythonDiscoveryOptions {
  startPath: string;
}

export interface PythonDiscoveryResult {
  repository: {
    path: string;
    packageJsonPath: string;
    pythonLockPath: string | undefined;
    hasLockfile: boolean;
    detectedEcosystem: "npm" | "pnpm" | "yarn" | "pypi" | "unknown";
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}

/**
 * Discovers all Python dependencies in the repository rooted at `startPath`.
 */
export function discoverPythonDependencies(options: PythonDiscoveryOptions): PythonDiscoveryResult {
  const errors: string[] = [];
  const records: DependencyRecord[] = [];
  const identities: PackageIdentity[] = [];
  const seenCanonicalIds = new Set<string>();

  // 1. Find repository root.
  const root = findRepositoryRoot(options.startPath);
  if (!root) {
    return {
      repository: {
        path: options.startPath,
        packageJsonPath: "",
        pythonLockPath: undefined,
        hasLockfile: false,
        detectedEcosystem: "unknown",
        workspaces: { enabled: false, patterns: [] },
      },
      identities: [],
      records: [],
      errors: [`No package.json found at or above ${options.startPath}`],
    };
  }

  // 2. Detect workspaces (not applicable for Python, but keep for consistency).
  const workspaces = detectWorkspaces(root.path);

  // 3. Discover and parse manifests.
  const manifests = discoverPythonManifests(root.path);

  // 4. Discover and parse lockfile.
  const lockfile = discoverPythonLockfile(root.path);

  // Collect existing package names from manifest records to avoid duplicates.
  const manifestNames = new Set<string>();

  // 5. Build dependency records from manifests.
  for (const manifest of manifests) {
    const { records: manifestRecords, errors: manifestErrors } = pythonManifestToDependencyRecords(
      manifest,
      manifest.file,
    );
    errors.push(...manifestErrors);

    for (const record of manifestRecords) {
      manifestNames.add(record.identity.name);
      records.push(record);

      const id = record.identity;
      if (!seenCanonicalIds.has(id.canonicalId)) {
        seenCanonicalIds.add(id.canonicalId);
        identities.push(id);
      }
    }
  }

  // 6. Build dependency records from lockfile (transitive deps).
  if (lockfile) {
    const { records: lockfileRecords, errors: lockfileErrors } = pythonLockfileToDependencyRecords(
      lockfile,
      lockfile.file,
      manifestNames,
    );
    errors.push(...lockfileErrors);

    for (const record of lockfileRecords) {
      records.push(record);

      const id = record.identity;
      if (!seenCanonicalIds.has(id.canonicalId)) {
        seenCanonicalIds.add(id.canonicalId);
        identities.push(id);
      }
    }
  }

  // Determine if we detected Python ecosystem
  const hasPythonFiles = manifests.length > 0 || !!lockfile;
  const detectedEcosystem = hasPythonFiles ? "pypi" : root.detectedEcosystem;

  return {
    repository: {
      path: root.path,
      packageJsonPath: root.packageJsonPath,
      pythonLockPath: lockfile?.file,
      hasLockfile: !!lockfile,
      detectedEcosystem,
      workspaces,
    },
    identities,
    records,
    errors,
  };
}
