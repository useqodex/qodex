import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { discoverPnpmDependencies } from "./ecosystems/pnpm";
import { discoverYarnDependencies } from "./ecosystems/yarn";
import { discoverLockfile, lockfileToDependencyRecords } from "./lockfile";
import { discoverManifests, manifestToDependencyRecords } from "./manifest";
import { detectWorkspaces, findRepositoryRoot } from "./repository";

export interface DiscoveryOptions {
  startPath: string;
}

export interface DiscoveryResult {
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    pnpmLockPath: string | undefined;
    yarnLockPath: string | undefined;
    hasLockfile: boolean;
    hasPnpmLockfile: boolean;
    hasYarnLockfile: boolean;
    detectedEcosystem: "npm" | "pnpm" | "yarn" | "unknown";
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}

/**
 * Discovers all dependencies in the repository rooted at `startPath`.
 * Automatically detects the ecosystem (npm, pnpm, yarn) based on lockfile presence.
 *
 * Pipeline:
 *   1. Find repository root (package.json).
 *   2. Detect workspaces.
 *   3. Discover and parse manifests (root + workspace).
 *   4. Discover and parse lockfile.
 *   5. Build dependency records (direct + transitive).
 *   6. Generate package identities.
 */
export function discoverDependencies(options: DiscoveryOptions): DiscoveryResult {
  // 1. Find repository root.
  const root = findRepositoryRoot(options.startPath);
  if (!root) {
    return {
      repository: {
        path: options.startPath,
        packageJsonPath: "",
        packageLockPath: undefined,
        pnpmLockPath: undefined,
        yarnLockPath: undefined,
        hasLockfile: false,
        hasPnpmLockfile: false,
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

  // 3. Delegate to ecosystem-specific discovery.
  if (root.detectedEcosystem === "pnpm" && root.hasPnpmLockfile) {
    const pnpmResult = discoverPnpmDependencies({ startPath: root.path });
    return {
      ...pnpmResult,
      repository: {
        ...pnpmResult.repository,
        packageLockPath: root.packageLockPath,
        yarnLockPath: root.yarnLockPath,
        hasYarnLockfile: root.hasYarnLockfile,
        workspaces,
      },
    };
  }

  if (root.detectedEcosystem === "yarn" && root.hasYarnLockfile) {
    const yarnResult = discoverYarnDependencies({ startPath: root.path });
    return {
      ...yarnResult,
      repository: {
        ...yarnResult.repository,
        packageLockPath: root.packageLockPath,
        pnpmLockPath: root.pnpmLockPath,
        hasPnpmLockfile: root.hasPnpmLockfile,
        workspaces,
      },
    };
  }

  // Default to npm discovery.
  const errors: string[] = [];
  const records: DependencyRecord[] = [];
  const identities: PackageIdentity[] = [];
  const seenCanonicalIds = new Set<string>();

  // 4. Discover and parse manifests.
  const manifests = discoverManifests(root.path, workspaces.patterns);

  // 5. Discover and parse lockfile.
  const lockfile = root.hasLockfile ? discoverLockfile(root.path) : undefined;

  // Collect existing package names from manifest records to avoid duplicates.
  const manifestNames = new Set<string>();

  // 6. Build dependency records from manifests.
  for (const manifest of manifests) {
    const { records: manifestRecords, errors: manifestErrors } = manifestToDependencyRecords(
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

  // 7. Build dependency records from lockfile (transitive deps).
  if (lockfile) {
    const { records: lockfileRecords, errors: lockfileErrors } = lockfileToDependencyRecords(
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
      yarnLockPath: root.yarnLockPath,
      hasLockfile: root.hasLockfile,
      hasPnpmLockfile: root.hasPnpmLockfile,
      hasYarnLockfile: root.hasYarnLockfile,
      detectedEcosystem: root.detectedEcosystem,
      workspaces,
    },
    identities,
    records,
    errors,
  };
}
