// Qodex domain package: shared data contracts and validation.
// Re-exports all contract types, schema versions, validators, and serialization.

export {
  domainSchemaVersion,
  contractSchemaVersions,
} from "./contracts";
export type {
  AnalysisResult,
  CiFinding,
  Conflict,
  DependencyRecord,
  DependencySummary,
  DependencyType,
  EvidenceRecord,
  EvidenceReference,
  Eligibility,
  Exclusion,
  PackageIdentity,
  PolicyDecision,
  PolicyDecisionValue,
  ReleaseChannel,
  ReleaseMetadata,
  RepositorySnapshot,
  RiskCategory,
  RiskConfidence,
  RiskFinding,
  RiskSeverity,
  ReviewFinding,
  ReviewSeverity,
  UpdateCandidate,
  UpdateEntry,
  UpdateGroup,
  UpdatePlan,
  UpdateResult,
  UpdateType,
} from "./contracts";
export {
  validateAnalysisResult,
  validateCiFinding,
  validateDependencyRecord,
  validateEvidenceRecord,
  validatePackageIdentity,
  validatePolicyDecision,
  validateReleaseMetadata,
  validateRepositorySnapshot,
  validateRiskFinding,
  validateReviewFinding,
  validateUpdateCandidate,
  validateUpdatePlan,
  validateUpdateResult,
  type ValidationResult,
} from "./validate";
export { fromJson, toJson } from "./serialize";
