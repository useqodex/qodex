// ---------------------------------------------------------------------------
// Qodex Version Intelligence - public API
// ---------------------------------------------------------------------------

export {
  type CandidateFilter,
  type DistributionTagMap,
  type PackageMetadataResponse,
  type RateLimitInfo,
  type RegistryClient,
  RegistryError,
  type RegistryErrorCode,
  type RegistryRequestOptions,
  type ReleaseMetadataResponse,
  type VersionRange,
} from "./registry";
export {
  compareSemVer,
  formatSemVer,
  isPrerelease,
  isStable,
  isValidSemVer,
  parseSemVer,
  type SemVer,
} from "./semver";
export {
  filterVersionsByRange,
  maxSatisfying,
  minSatisfying,
  type RangeEvaluation,
  satisfiesRange,
} from "./version-range";
