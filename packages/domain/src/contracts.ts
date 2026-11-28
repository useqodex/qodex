// Qodex shared data contracts.
// All shared results are typed, versioned, validated, serializable,
// and interface-independent. Value identifiers use camelCase.

// ---------------------------------------------------------------------------
// Schema versions
// ---------------------------------------------------------------------------

export const domainSchemaVersion = "1.0.0";

export const contractSchemaVersions = {
  packageIdentity: "1.0.0",
  dependencyRecord: "1.0.0",
  updateCandidate: "1.0.0",
  updatePlan: "1.0.0",
  updateResult: "1.0.0",
  evidenceRecord: "1.0.0",
  riskFinding: "1.0.0",
  ciFinding: "1.0.0",
  reviewFinding: "1.0.0",
  policyDecision: "1.0.0",
  analysisResult: "1.0.0",
} as const;

// ---------------------------------------------------------------------------
// Common types
// ---------------------------------------------------------------------------

export type DependencyType =
  | "direct"
  | "transitive"
  | "development"
  | "optional"
  | "peer"
  | "workspace";

export type UpdateType = "patch" | "minor" | "major" | "security" | "compatible" | "explicit";

export type ReleaseChannel = "stable" | "prerelease" | "tag";

export type Eligibility = "eligible" | "excluded" | "blocked" | "pending";

export type RiskCategory =
  | "security"
  | "compatibility"
  | "package-health"
  | "change-complexity"
  | "source-impact";

export type RiskSeverity = "very-low" | "low" | "moderate" | "high" | "critical";

export type RiskConfidence =
  | "confirmed"
  | "high_confidence"
  | "medium_confidence"
  | "low_confidence"
  | "insufficient_evidence";

export type CiClassification =
  | "confirmed_regression"
  | "likely_regression"
  | "possible_regression"
  | "flaky_failure"
  | "infrastructure_failure"
  | "unrelated_failure"
  | "insufficient_evidence";

export type ReviewSeverity = "info" | "low" | "moderate" | "high" | "critical";

export type PolicyDecisionValue =
  | "PASS"
  | "WARN"
  | "REVIEW_REQUIRED"
  | "BLOCK"
  | "INSUFFICIENT_DATA";

export interface RepositorySnapshot {
  path: string;
  commit?: string;
  branch?: string;
  digest: string;
  capturedAt: string;
}

export interface DependencySummary {
  totalPackages: number;
  directPackages: number;
  outdatedPackages: number;
  vulnerablePackages: number;
}

export interface ReleaseMetadata {
  version: string;
  publishedAt?: string;
  deprecated?: boolean;
  description?: string;
}

export interface EvidenceReference {
  evidenceId: string;
  source: string;
}

// ---------------------------------------------------------------------------
// Package identity
// ---------------------------------------------------------------------------

export interface PackageIdentity {
  ecosystem: string;
  registry: string;
  namespace: string | undefined;
  name: string;
  source: string;
  canonicalId: string;
}

// ---------------------------------------------------------------------------
// Dependency record
// ---------------------------------------------------------------------------

export interface DependencyRecord {
  identity: PackageIdentity;
  currentVersion: string | undefined;
  requestedRange: string | undefined;
  resolvedVersion: string | undefined;
  dependencyType: DependencyType;
  direct: boolean;
  workspace: boolean;
  sourceManifest: string | undefined;
  sourceLockfile: string | undefined;
}

// ---------------------------------------------------------------------------
// Update candidate
// ---------------------------------------------------------------------------

export interface UpdateCandidate {
  packageIdentity: PackageIdentity;
  currentVersion: string;
  targetVersion: string;
  updateType: UpdateType;
  releaseChannel: ReleaseChannel;
  registrySource: string;
  releaseMetadata: ReleaseMetadata;
  eligibility: Eligibility;
  exclusionReasons: string[];
}

// ---------------------------------------------------------------------------
// Update plan
// ---------------------------------------------------------------------------

export interface UpdateEntry {
  packageIdentity: PackageIdentity;
  fromVersion: string;
  toVersion: string;
  updateType: UpdateType;
  executionBackend: "npm" | "pnpm" | "yarn" | "bun";
  evidence: EvidenceReference[];
  riskReferences: string[];
  requiresApproval: boolean;
}

export interface UpdateGroup {
  groupId: string;
  name: string;
  updates: string[];
  strategy: string;
}

export interface Conflict {
  conflictId: string;
  packages: string[];
  reason: string;
}

export interface Exclusion {
  packageIdentity: PackageIdentity;
  reason: string;
}

export interface UpdatePlan {
  planId: string;
  schemaVersion: string;
  engineVersion: string;
  repositorySnapshot: RepositorySnapshot;
  policyVersion: string | undefined;
  generatedAt: string;
  updates: UpdateEntry[];
  groups: UpdateGroup[];
  conflicts: Conflict[];
  exclusions: Exclusion[];
  warnings: string[];
  validationRequirements: string[];
}

// ---------------------------------------------------------------------------
// Update result
// ---------------------------------------------------------------------------

export interface FailedUpdate {
  packageIdentity: PackageIdentity;
  fromVersion: string;
  toVersion: string;
  error: string;
}

export interface UpdateResult {
  planId: string;
  success: boolean;
  appliedUpdates: UpdateEntry[];
  failedUpdates: FailedUpdate[];
  lockfileRegenerated: boolean;
  validationPassed: boolean;
  error: string | undefined;
  executedAt: string;
}

// ---------------------------------------------------------------------------
// Evidence record
// ---------------------------------------------------------------------------

export interface EvidenceRecord {
  evidenceId: string;
  evidenceType: string;
  source: string;
  sourceReference: string;
  repositorySnapshot: string;
  observedAt: string;
  contentDigest: string;
  excerpt: string | undefined;
  metadata: Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Risk finding
// ---------------------------------------------------------------------------

export interface RiskFinding {
  findingId: string;
  category: RiskCategory;
  severity: RiskSeverity;
  score: number;
  confidence: RiskConfidence;
  packageIdentity: PackageIdentity;
  evidence: EvidenceRecord[];
  sources: string[];
  affectedFiles: string[];
  recommendation: string;
  ruleId: string;
}

// ---------------------------------------------------------------------------
// CI finding
// ---------------------------------------------------------------------------

export interface CiFinding {
  findingId: string;
  fingerprint: string;
  classification: CiClassification;
  failedTest: string | undefined;
  failureType: string;
  affectedPackage: PackageIdentity | undefined;
  relatedCommit: string | undefined;
  evidence: EvidenceRecord[];
  confidence: RiskConfidence;
}

// ---------------------------------------------------------------------------
// Review finding
// ---------------------------------------------------------------------------

export interface ReviewFinding {
  findingId: string;
  title: string;
  description: string;
  category: string;
  severity: ReviewSeverity;
  confidence: RiskConfidence;
  filePath: string;
  line: number | undefined;
  evidence: EvidenceRecord[];
  recommendation: string;
  relatedFindingIds: string[];
}

// ---------------------------------------------------------------------------
// Policy decision
// ---------------------------------------------------------------------------

export interface PolicyDecision {
  decision: PolicyDecisionValue;
  reasonCodes: string[];
  findingIds: string[];
  policyIds: string[];
  engineVersion: string;
  generatedAt: string;
}

// ---------------------------------------------------------------------------
// Analysis result
// ---------------------------------------------------------------------------

export interface AnalysisResult {
  schemaVersion: string;
  engineVersion: string;
  repositorySnapshot: RepositorySnapshot;
  configurationDigest: string;
  analysisTimestamp: string;
  dependencySummary: DependencySummary;
  updatePlan: UpdatePlan | undefined;
  riskFindings: RiskFinding[];
  ciFindings: CiFinding[];
  reviewFindings: ReviewFinding[];
  policyDecision: PolicyDecision | undefined;
  warnings: string[];
  errors: string[];
  metadata: Record<string, unknown>;
}
