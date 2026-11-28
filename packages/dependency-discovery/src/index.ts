// Qodex dependency discovery: npm adapter and discovery engine.
// Discovers manifests, parses package.json and package-lock.json,
// and produces dependency records and package identities.

export {
  type DiscoveryOptions,
  type DiscoveryResult,
  discoverDependencies,
} from "./discovery";
export {
  discoverLockfile,
  type LockfileParseError,
  lockfileToDependencyRecords,
  type ParsedLockfile,
  parseLockfile,
} from "./lockfile";
export {
  discoverManifests,
  type ManifestParseError,
  manifestToDependencyRecords,
  type ParsedManifest,
  parseManifest,
} from "./manifest";
export {
  detectWorkspaces,
  findRepositoryRoot,
  type RepositoryRoot,
} from "./repository";
