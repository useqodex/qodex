// Qodex Registry — npm discovery and version intelligence.

// Discovery: repository scanning, manifest/lockfile parsing, dependency records
export {
  type DiscoveryOptions,
  type DiscoveryResult,
  discoverDependencies,
} from "./discovery";
// Ecosystem: go (Go Modules)
export * as go from "./ecosystems/go";
// Ecosystem: java (Maven/Gradle)
export * as java from "./ecosystems/java";
// Ecosystem: pnpm
export * as pnpm from "./ecosystems/pnpm";
// Ecosystem: python (PyPI)
export * as python from "./ecosystems/python";
// Ecosystem: rust (Cargo)
export * as rust from "./ecosystems/rust";
// Ecosystem: yarn
export * as yarn from "./ecosystems/yarn";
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
export { NpmRegistryClient } from "./npm-client";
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
