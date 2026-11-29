import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { discoverJavaLockfile, javaLockfileToDependencyRecords } from "./lockfile.js";
import { discoverJavaManifests, javaManifestToDependencyRecords } from "./manifest.js";

export interface JavaDiscoveryOptions {
  startPath: string;
}

export interface JavaDiscoveryResult {
  repository: {
    path: string;
    pomXmlPath: string | undefined;
    buildGradlePath: string | undefined;
    gradleLockPath: string | undefined;
    hasLockfile: boolean;
    detectedEcosystem: "npm" | "pnpm" | "yarn" | "maven" | "unknown";
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}

/**
 * Discovers all Java dependencies in the repository rooted at `startPath`.
 */
export function discoverJavaDependencies(options: JavaDiscoveryOptions): JavaDiscoveryResult {
  const errors: string[] = [];
  const records: DependencyRecord[] = [];
  const identities: PackageIdentity[] = [];
  const seenCanonicalIds = new Set<string>();

  // 1. Find repository root (look for pom.xml or build.gradle).
  let current = options.startPath;
  let pomXmlPath: string | undefined;
  let buildGradlePath: string | undefined;
  let gradleLockPath: string | undefined;

  for (let i = 0; i < 50; i++) {
    const pomCandidate = path.join(current, "pom.xml");
    const gradleCandidate = path.join(current, "build.gradle");
    const gradleKtsCandidate = path.join(current, "build.gradle.kts");

    if (fs.existsSync(pomCandidate)) {
      pomXmlPath = pomCandidate;
      const lockCandidate = path.join(current, "gradle.lockfile");
      const depsLockCandidate = path.join(current, "dependencies.lock");
      gradleLockPath = fs.existsSync(lockCandidate)
        ? lockCandidate
        : fs.existsSync(depsLockCandidate)
          ? depsLockCandidate
          : undefined;
      break;
    }

    if (fs.existsSync(gradleCandidate)) {
      buildGradlePath = gradleCandidate;
      const lockCandidate = path.join(current, "gradle.lockfile");
      const depsLockCandidate = path.join(current, "dependencies.lock");
      gradleLockPath = fs.existsSync(lockCandidate)
        ? lockCandidate
        : fs.existsSync(depsLockCandidate)
          ? depsLockCandidate
          : undefined;
      break;
    }

    if (fs.existsSync(gradleKtsCandidate)) {
      buildGradlePath = gradleKtsCandidate;
      const lockCandidate = path.join(current, "gradle.lockfile");
      const depsLockCandidate = path.join(current, "dependencies.lock");
      gradleLockPath = fs.existsSync(lockCandidate)
        ? lockCandidate
        : fs.existsSync(depsLockCandidate)
          ? depsLockCandidate
          : undefined;
      break;
    }

    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  if (!pomXmlPath && !buildGradlePath) {
    return {
      repository: {
        path: options.startPath,
        pomXmlPath: undefined,
        buildGradlePath: undefined,
        gradleLockPath: undefined,
        hasLockfile: false,
        detectedEcosystem: "unknown",
        workspaces: { enabled: false, patterns: [] },
      },
      identities: [],
      records: [],
      errors: [`No pom.xml or build.gradle found at or above ${options.startPath}`],
    };
  }

  // 2. Discover and parse manifests.
  const manifests = discoverJavaManifests(current);

  // 3. Discover and parse lockfile.
  const lockfile = gradleLockPath ? discoverJavaLockfile(current) : undefined;

  // Collect existing package names from manifest records to avoid duplicates.
  const manifestNames = new Set<string>();

  // 4. Build dependency records from manifests.
  for (const manifest of manifests) {
    const { records: manifestRecords, errors: manifestErrors } = javaManifestToDependencyRecords(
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
    const { records: lockfileRecords, errors: lockfileErrors } = javaLockfileToDependencyRecords(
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
      pomXmlPath,
      buildGradlePath,
      gradleLockPath,
      hasLockfile: !!lockfile,
      detectedEcosystem: "maven",
      workspaces: { enabled: false, patterns: [] },
    },
    identities,
    records,
    errors,
  };
}
