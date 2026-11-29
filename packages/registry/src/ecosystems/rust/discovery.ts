import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { discoverRustLockfile, rustLockfileToDependencyRecords } from "./lockfile.js";
import { discoverRustManifests, rustManifestToDependencyRecords } from "./manifest.js";

export interface RustDiscoveryOptions {
  startPath: string;
}

export interface RustDiscoveryResult {
  repository: {
    path: string;
    cargoTomlPath: string | undefined;
    cargoLockPath: string | undefined;
    hasLockfile: boolean;
    detectedEcosystem: "npm" | "pnpm" | "yarn" | "cargo" | "unknown";
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}

/**
 * Discovers all Rust dependencies in the repository rooted at `startPath`.
 */
export function discoverRustDependencies(options: RustDiscoveryOptions): RustDiscoveryResult {
  const errors: string[] = [];
  const records: DependencyRecord[] = [];
  const identities: PackageIdentity[] = [];
  const seenCanonicalIds = new Set<string>();

  // 1. Find repository root (look for Cargo.toml).
  let current = options.startPath;
  let cargoTomlPath: string | undefined;
  let cargoLockPath: string | undefined;

  for (let i = 0; i < 50; i++) {
    const candidate = path.join(current, "Cargo.toml");
    if (fs.existsSync(candidate)) {
      cargoTomlPath = candidate;
      const lockCandidate = path.join(current, "Cargo.lock");
      cargoLockPath = fs.existsSync(lockCandidate) ? lockCandidate : undefined;
      break;
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  if (!cargoTomlPath) {
    return {
      repository: {
        path: options.startPath,
        cargoTomlPath: undefined,
        cargoLockPath: undefined,
        hasLockfile: false,
        detectedEcosystem: "unknown",
        workspaces: { enabled: false, patterns: [] },
      },
      identities: [],
      records: [],
      errors: [`No Cargo.toml found at or above ${options.startPath}`],
    };
  }

  // 2. Discover and parse manifests.
  const manifests = discoverRustManifests(current);

  // 3. Discover and parse lockfile.
  const lockfile = cargoLockPath ? discoverRustLockfile(current) : undefined;

  // Collect existing package names from manifest records to avoid duplicates.
  const manifestNames = new Set<string>();

  // 4. Build dependency records from manifests.
  for (const manifest of manifests) {
    const { records: manifestRecords, errors: manifestErrors } = rustManifestToDependencyRecords(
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
    const { records: lockfileRecords, errors: lockfileErrors } = rustLockfileToDependencyRecords(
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
      cargoTomlPath,
      cargoLockPath,
      hasLockfile: !!lockfile,
      detectedEcosystem: "cargo",
      workspaces: { enabled: false, patterns: [] },
    },
    identities,
    records,
    errors,
  };
}

// Need to import fs and path
import * as fs from "node:fs";
import * as path from "node:path";
