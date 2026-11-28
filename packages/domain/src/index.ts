// Qodex domain package: shared data contracts and validation.
// Re-exports all contract types, schema versions, validators, and serialization.

export type {
  AnalysisResult,
  CiFinding,
  Conflict,
  DependencyRecord,
  DependencySummary,
  DependencyType,
  Eligibility,
  EvidenceRecord,
  EvidenceReference,
  Exclusion,
  PackageIdentity,
  PolicyDecision,
  PolicyDecisionValue,
  ReleaseChannel,
  ReleaseMetadata,
  RepositorySnapshot,
  ReviewFinding,
  ReviewSeverity,
  RiskCategory,
  RiskConfidence,
  RiskFinding,
  RiskSeverity,
  UpdateCandidate,
  UpdateEntry,
  UpdateGroup,
  UpdatePlan,
  UpdateResult,
  UpdateType,
} from "./contracts";
export {
  contractSchemaVersions,
  domainSchemaVersion,
} from "./contracts";
export { fromJson, toJson } from "./serialize";
export {
  type ValidationResult,
  validateAnalysisResult,
  validateCiFinding,
  validateDependencyRecord,
  validateEvidenceRecord,
  validatePackageIdentity,
  validatePolicyDecision,
  validateReleaseMetadata,
  validateRepositorySnapshot,
  validateReviewFinding,
  validateRiskFinding,
  validateUpdateCandidate,
  validateUpdatePlan,
  validateUpdateResult,
} from "./validate";
