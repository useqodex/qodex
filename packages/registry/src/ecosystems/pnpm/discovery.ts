import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { detectWorkspaces, findRepositoryRoot } from "../../repository.js";
import { discoverPnpmLockfile, pnpmLockfileToDependencyRecords } from "./lockfile.js";
import { discoverPnpmManifests, pnpmManifestToDependencyRecords } from "./manifest.js";

export interface PnpmDiscoveryOptions {
  startPath: string;
}

export interface PnpmDiscoveryResult {
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    pnpmLockPath: string | undefined;
    hasLockfile: boolean;
    hasPnpmLockfile: boolean;
    detectedEcosystem: "npm" | "pnpm" | "yarn" | "unknown";
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}

/**
 * Discovers all pnpm dependencies in the repository rooted at `startPath`.
 *
 * Pipeline:
 *   1. Find repository root (package.json).
 *   2. Detect workspaces.
 *   3. Discover and parse manifests (root + workspace).
 *   4. Discover and parse pnpm-lock.yaml.
 *   5. Build dependency records (direct + transitive).
 *   6. Generate package identities.
 */
export function discoverPnpmDependencies(options: PnpmDiscoveryOptions): PnpmDiscoveryResult {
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
        packageLockPath: undefined,
        pnpmLockPath: undefined,
        hasLockfile: false,
        hasPnpmLockfile: false,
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
  const manifests = discoverPnpmManifests(root.path, workspaces.patterns);

  // 4. Discover and parse lockfile.
  const lockfile = root.hasPnpmLockfile ? discoverPnpmLockfile(root.path) : undefined;

  // Collect existing package names from manifest records to avoid duplicates.
  const manifestNames = new Set<string>();

  // 5. Build dependency records from manifests.
  for (const manifest of manifests) {
    const { records: manifestRecords, errors: manifestErrors } = pnpmManifestToDependencyRecords(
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
    const { records: lockfileRecords, errors: lockfileErrors } = pnpmLockfileToDependencyRecords(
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
      packageLockPath: root.packageLockPath,
      pnpmLockPath: root.pnpmLockPath,
      hasLockfile: root.hasLockfile,
      hasPnpmLockfile: root.hasPnpmLockfile,
      detectedEcosystem: root.detectedEcosystem,
      workspaces,
    },
    identities,
    records,
    errors,
  };
}
