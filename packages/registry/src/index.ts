// Qodex Registry — npm discovery and version intelligence.

// Discovery: repository scanning, manifest/lockfile parsing, dependency records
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
// Registry: npm registry client interface, errors, rate limiting
export {
  type DistributionTagMap,
  type PackageMetadataResponse,
  type RateLimitInfo,
  type RegistryClient,
  RegistryError,
  type RegistryErrorCode,
  type RegistryRequestOptions,
  type ReleaseMetadataResponse,
} from "./registry";
export { NpmRegistryClient } from "./npm-client";
export {
  detectWorkspaces,
  findRepositoryRoot,
  type RepositoryRoot,
} from "./repository";

// SemVer: parsing, comparison, validation, formatting
export {
  compareSemVer,
  formatSemVer,
  isPrerelease,
  isStable,
  isValidSemVer,
  parseSemVer,
  type SemVer,
} from "./semver";

// Version range: satisfaction, filtering, max/min satisfying
export {
  filterVersionsByRange,
  maxSatisfying,
  minSatisfying,
  type RangeEvaluation,
  satisfiesRange,
} from "./version-range";
