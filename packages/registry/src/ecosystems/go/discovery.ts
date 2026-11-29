import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { discoverGoLockfile, goLockfileToDependencyRecords } from "./lockfile.js";
import { discoverGoManifests, goManifestToDependencyRecords } from "./manifest.js";

export interface GoDiscoveryOptions {
  startPath: string;
}

export interface GoDiscoveryResult {
  repository: {
    path: string;
    goModPath: string | undefined;
    goSumPath: string | undefined;
    hasLockfile: boolean;
    detectedEcosystem: "npm" | "pnpm" | "yarn" | "go" | "unknown";
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}

/**
 * Discovers all Go dependencies in the repository rooted at `startPath`.
 */
export function discoverGoDependencies(options: GoDiscoveryOptions): GoDiscoveryResult {
  const errors: string[] = [];
  const records: DependencyRecord[] = [];
  const identities: PackageIdentity[] = [];
  const seenCanonicalIds = new Set<string>();

  // 1. Find repository root (look for go.mod).
  let current = options.startPath;
  let goModPath: string | undefined;
  let goSumPath: string | undefined;

  for (let i = 0; i < 50; i++) {
    const candidate = path.join(current, "go.mod");
    if (fs.existsSync(candidate)) {
      goModPath = candidate;
      const sumCandidate = path.join(current, "go.sum");
      goSumPath = fs.existsSync(sumCandidate) ? sumCandidate : undefined;
      break;
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  if (!goModPath) {
    return {
      repository: {
        path: options.startPath,
        goModPath: undefined,
        goSumPath: undefined,
        hasLockfile: false,
        detectedEcosystem: "unknown",
        workspaces: { enabled: false, patterns: [] },
      },
      identities: [],
      records: [],
      errors: [`No go.mod found at or above ${options.startPath}`],
    };
  }

  // 2. Discover and parse manifests.
  const manifests = discoverGoManifests(current);

  // 3. Discover and parse lockfile.
  const lockfile = goSumPath ? discoverGoLockfile(current) : undefined;

  // Collect existing package names from manifest records to avoid duplicates.
  const manifestNames = new Set<string>();

  // 4. Build dependency records from manifests.
  for (const manifest of manifests) {
    const { records: manifestRecords, errors: manifestErrors } = goManifestToDependencyRecords(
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

  // 5. Build dependency records from lockfile (transitive deps).
  if (lockfile) {
    const { records: lockfileRecords, errors: lockfileErrors } = goLockfileToDependencyRecords(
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
      path: current,
      goModPath,
      goSumPath,
      hasLockfile: !!lockfile,
      detectedEcosystem: "go",
      workspaces: { enabled: false, patterns: [] },
    },
    identities,
    records,
    errors,
  };
}
