import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { detectWorkspaces, findRepositoryRoot } from "../../repository.js";
import { discoverYarnLockfile, yarnLockfileToDependencyRecords } from "./lockfile.js";
import { discoverYarnManifests, yarnManifestToDependencyRecords } from "./manifest.js";

export interface YarnDiscoveryOptions {
  startPath: string;
}

export interface YarnDiscoveryResult {
  repository: {
    path: string;
    packageJsonPath: string;
    yarnLockPath: string | undefined;
    hasLockfile: boolean;
    hasYarnLockfile: boolean;
    detectedEcosystem: "npm" | "pnpm" | "yarn" | "unknown";
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}

/**
 * Discovers all Yarn dependencies in the repository rooted at `startPath`.
 *
 * Pipeline:
 *   1. Find repository root (package.json).
 *   2. Detect workspaces.
 *   3. Discover and parse manifests (root + workspace).
 *   4. Discover and parse yarn.lock.
 *   5. Build dependency records (direct + transitive).
 *   6. Generate package identities.
 */
export function discoverYarnDependencies(options: YarnDiscoveryOptions): YarnDiscoveryResult {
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
        yarnLockPath: undefined,
        hasLockfile: false,
        hasYarnLockfile: false,
        detectedEcosystem: "unknown",
        workspaces: { enabled: false, patterns: [] },
      },
      identities: [],
      records: [],
      errors: [`No package.json found at or above ${options.startPath}`],
    };
  }

  // 2. Detect workspaces.
  const workspaces = detectWorkspaces(root.path);

  // 3. Discover and parse manifests.
  const manifests = discoverYarnManifests(root.path, workspaces.patterns);

  // 4. Discover and parse lockfile.
  const lockfile = root.hasYarnLockfile ? discoverYarnLockfile(root.path) : undefined;

  // Collect existing package names from manifest records to avoid duplicates.
  const manifestNames = new Set<string>();

  // 5. Build dependency records from manifests.
  for (const manifest of manifests) {
    const { records: manifestRecords, errors: manifestErrors } = yarnManifestToDependencyRecords(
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
    const { records: lockfileRecords, errors: lockfileErrors } = yarnLockfileToDependencyRecords(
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

  return {
    repository: {
      path: root.path,
      packageJsonPath: root.packageJsonPath,
      yarnLockPath: root.yarnLockPath,
      hasLockfile: root.hasLockfile,
      hasYarnLockfile: root.hasYarnLockfile,
      detectedEcosystem: root.detectedEcosystem,
      workspaces,
    },
    identities,
    records,
    errors,
  };
}
