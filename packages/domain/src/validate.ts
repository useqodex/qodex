import type {
  AnalysisResult,
  CiFinding,
  Conflict,
  DependencyRecord,
  EvidenceRecord,
  Exclusion,
  PackageIdentity,
  PolicyDecision,
  ReleaseMetadata,
  RepositorySnapshot,
  RiskFinding,
  ReviewFinding,
  UpdateCandidate,
  UpdateEntry,
  UpdateGroup,
  UpdatePlan,
  UpdateResult,
  UpdateType,
  ReleaseChannel,
  Eligibility,
  RiskCategory,
  RiskSeverity,
  RiskConfidence,
  CiClassification,
  ReviewSeverity,
  PolicyDecisionValue,
} from "./contracts";

export interface ValidationResult {
  valid: boolean;
  errors: string[];
}

function required(
  value: unknown,
  field: string,
  context: string,
): asserts value is string {
  if (typeof value !== "string" || value.length === 0) {
    throw new Error(`${context}: "${field}" must be a non-empty string`);
  }
}

function requiredArray<T>(
  value: unknown,
  field: string,
  context: string,
): asserts value is T[] {
  if (!Array.isArray(value)) {
    throw new Error(`${context}: "${field}" must be an array`);
  }
}

function requiredRecord(
  value: unknown,
  field: string,
  context: string,
): asserts value is Record<string, unknown> {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    throw new Error(`${context}: "${field}" must be an object`);
  }
}

function isScore(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 100
  );
}

export function validatePackageIdentity(
  value: unknown,
  context = "PackageIdentity",
): ValidationResult {
  const errors: string[] = [];
  try {
    const identity = value as PackageIdentity;
    required(identity.ecosystem, "ecosystem", context);
    required(identity.registry, "registry", context);
    required(identity.name, "name", context);
    required(identity.source, "source", context);
    required(identity.canonicalId, "canonicalId", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}


export function validateDependencyRecord(
  value: unknown,
  context = "DependencyRecord",
): ValidationResult {
  const errors: string[] = [];
  try {
    const record = value as DependencyRecord;
    const identity = validatePackageIdentity(
      record.identity,
      `${context}.identity`,
    );
    errors.push(...identity.errors);
    required(record.currentVersion, "currentVersion", context);
    required(record.requestedRange, "requestedRange", context);
    required(record.sourceManifest, "sourceManifest", context);
    const validTypes = [
      "direct",
      "transitive",
      "development",
      "optional",
      "peer",
      "workspace",
    ];
    if (!validTypes.includes(record.dependencyType)) {
      errors.push(`${context}: "dependencyType" must be a valid dependency type`);
    }
    if (typeof record.direct !== "boolean") {
      errors.push(`${context}: "direct" must be a boolean`);
    }
    if (typeof record.workspace !== "boolean") {
      errors.push(`${context}: "workspace" must be a boolean`);
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateUpdateCandidate(
  value: unknown,
  context = "UpdateCandidate",
): ValidationResult {
  const errors: string[] = [];
  try {
    const candidate = value as UpdateCandidate;
    const identity = validatePackageIdentity(
      candidate.packageIdentity,
      `${context}.packageIdentity`,
    );
    errors.push(...identity.errors);
    required(candidate.currentVersion, "currentVersion", context);
    required(candidate.targetVersion, "targetVersion", context);
    const validTypes: UpdateType[] = [
      "patch",
      "minor",
      "major",
      "security",
      "compatible",
      "explicit",
    ];
    if (!validTypes.includes(candidate.updateType)) {
      errors.push(`${context}: "updateType" must be a valid update type`);
    }
    const validChannels: ReleaseChannel[] = ["stable", "prerelease", "tag"];
    if (!validChannels.includes(candidate.releaseChannel)) {
      errors.push(`${context}: "releaseChannel" must be a valid release channel`);
    }
    required(candidate.registrySource, "registrySource", context);
    requiredRecord(candidate.releaseMetadata, "releaseMetadata", context);
    const validEligibility: Eligibility[] = [
      "eligible",
      "excluded",
      "blocked",
      "pending",
    ];
    if (!validEligibility.includes(candidate.eligibility)) {
      errors.push(`${context}: "eligibility" must be a valid eligibility`);
    }
    requiredArray(candidate.exclusionReasons, "exclusionReasons", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateRepositorySnapshot(
  value: unknown,
  context = "RepositorySnapshot",
): ValidationResult {
  const errors: string[] = [];
  try {
    const snapshot = value as RepositorySnapshot;
    required(snapshot.path, "path", context);
    required(snapshot.digest, "digest", context);
    required(snapshot.capturedAt, "capturedAt", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateEvidenceRecord(
  value: unknown,
  context = "EvidenceRecord",
): ValidationResult {
  const errors: string[] = [];
  try {
    const evidence = value as EvidenceRecord;
    required(evidence.evidenceId, "evidenceId", context);
    required(evidence.evidenceType, "evidenceType", context);
    required(evidence.source, "source", context);
    required(evidence.sourceReference, "sourceReference", context);
    required(evidence.repositorySnapshot, "repositorySnapshot", context);
    required(evidence.observedAt, "observedAt", context);
    required(evidence.contentDigest, "contentDigest", context);
    requiredRecord(evidence.metadata, "metadata", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}


export function validateRiskFinding(
  value: unknown,
  context = "RiskFinding",
): ValidationResult {
  const errors: string[] = [];
  try {
    const finding = value as RiskFinding;
    required(finding.findingId, "findingId", context);
    const validCategories: RiskCategory[] = [
      "security",
      "compatibility",
      "package-health",
      "change-complexity",
      "source-impact",
    ];
    if (!validCategories.includes(finding.category)) {
      errors.push(`${context}: "category" must be a valid risk category`);
    }
    const validSeverities: RiskSeverity[] = [
      "very-low",
      "low",
      "moderate",
      "high",
      "critical",
    ];
    if (!validSeverities.includes(finding.severity)) {
      errors.push(`${context}: "severity" must be a valid severity`);
    }
    if (!isScore(finding.score)) {
      errors.push(`${context}: "score" must be a number between 0 and 100`);
    }
    const validConfidences: RiskConfidence[] = [
      "confirmed",
      "high_confidence",
      "medium_confidence",
      "low_confidence",
      "insufficient_evidence",
    ];
    if (!validConfidences.includes(finding.confidence)) {
      errors.push(`${context}: "confidence" must be a valid confidence`);
    }
    const identity = validatePackageIdentity(
      finding.packageIdentity,
      `${context}.packageIdentity`,
    );
    errors.push(...identity.errors);
    requiredArray(finding.evidence, "evidence", context);
    for (const item of finding.evidence) {
      const ev = validateEvidenceRecord(item, `${context}.evidence[]`);
      errors.push(...ev.errors);
    }
    requiredArray(finding.sources, "sources", context);
    requiredArray(finding.affectedFiles, "affectedFiles", context);
    required(finding.recommendation, "recommendation", context);
    required(finding.ruleId, "ruleId", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateUpdatePlan(
  value: unknown,
  context = "UpdatePlan",
): ValidationResult {
  const errors: string[] = [];
  try {
    const plan = value as UpdatePlan;
    required(plan.planId, "planId", context);
    required(plan.schemaVersion, "schemaVersion", context);
    required(plan.engineVersion, "engineVersion", context);
    const snapshot = validateRepositorySnapshot(
      plan.repositorySnapshot,
      `${context}.repositorySnapshot`,
    );
    errors.push(...snapshot.errors);
    required(plan.generatedAt, "generatedAt", context);
    requiredArray(plan.updates, "updates", context);
    requiredArray(plan.groups, "groups", context);
    requiredArray(plan.conflicts, "conflicts", context);
    requiredArray(plan.exclusions, "exclusions", context);
    requiredArray(plan.warnings, "warnings", context);
    requiredArray(plan.validationRequirements, "validationRequirements", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateUpdateResult(
  value: unknown,
  context = "UpdateResult",
): ValidationResult {
  const errors: string[] = [];
  try {
    const result = value as UpdateResult;
    required(result.planId, "planId", context);
    if (typeof result.success !== "boolean") {
      errors.push(`${context}: "success" must be a boolean`);
    }
    requiredArray(result.appliedUpdates, "appliedUpdates", context);
    requiredArray(result.failedUpdates, "failedUpdates", context);
    if (typeof result.lockfileRegenerated !== "boolean") {
      errors.push(`${context}: "lockfileRegenerated" must be a boolean`);
    }
    if (typeof result.validationPassed !== "boolean") {
      errors.push(`${context}: "validationPassed" must be a boolean`);
    }
    required(result.executedAt, "executedAt", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}


export function validateCiFinding(
  value: unknown,
  context = "CiFinding",
): ValidationResult {
  const errors: string[] = [];
  try {
    const finding = value as CiFinding;
    required(finding.findingId, "findingId", context);
    required(finding.fingerprint, "fingerprint", context);
    const validClassifications: CiClassification[] = [
      "confirmed_regression",
      "likely_regression",
      "possible_regression",
      "flaky_failure",
      "infrastructure_failure",
      "unrelated_failure",
      "insufficient_evidence",
    ];
    if (!validClassifications.includes(finding.classification)) {
      errors.push(`${context}: "classification" must be a valid CI classification`);
    }
    required(finding.failureType, "failureType", context);
    requiredArray(finding.evidence, "evidence", context);
    const validConfidences: RiskConfidence[] = [
      "confirmed",
      "high_confidence",
      "medium_confidence",
      "low_confidence",
      "insufficient_evidence",
    ];
    if (!validConfidences.includes(finding.confidence)) {
      errors.push(`${context}: "confidence" must be a valid confidence`);
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateReviewFinding(
  value: unknown,
  context = "ReviewFinding",
): ValidationResult {
  const errors: string[] = [];
  try {
    const finding = value as ReviewFinding;
    required(finding.findingId, "findingId", context);
    required(finding.title, "title", context);
    required(finding.description, "description", context);
    required(finding.category, "category", context);
    const validSeverities: ReviewSeverity[] = [
      "info",
      "low",
      "moderate",
      "high",
      "critical",
    ];
    if (!validSeverities.includes(finding.severity)) {
      errors.push(`${context}: "severity" must be a valid severity`);
    }
    const validConfidences: RiskConfidence[] = [
      "confirmed",
      "high_confidence",
      "medium_confidence",
      "low_confidence",
      "insufficient_evidence",
    ];
    if (!validConfidences.includes(finding.confidence)) {
      errors.push(`${context}: "confidence" must be a valid confidence`);
    }
    required(finding.filePath, "filePath", context);
    required(finding.recommendation, "recommendation", context);
    requiredArray(finding.relatedFindingIds, "relatedFindingIds", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validatePolicyDecision(
  value: unknown,
  context = "PolicyDecision",
): ValidationResult {
  const errors: string[] = [];
  try {
    const decision = value as PolicyDecision;
    const validDecisions: PolicyDecisionValue[] = [
      "PASS",
      "WARN",
      "REVIEW_REQUIRED",
      "BLOCK",
      "INSUFFICIENT_DATA",
    ];
    if (!validDecisions.includes(decision.decision)) {
      errors.push(`${context}: "decision" must be a valid policy decision`);
    }
    requiredArray(decision.reasonCodes, "reasonCodes", context);
    requiredArray(decision.findingIds, "findingIds", context);
    requiredArray(decision.policyIds, "policyIds", context);
    required(decision.engineVersion, "engineVersion", context);
    required(decision.generatedAt, "generatedAt", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateAnalysisResult(
  value: unknown,
  context = "AnalysisResult",
): ValidationResult {
  const errors: string[] = [];
  try {
    const result = value as AnalysisResult;
    required(result.schemaVersion, "schemaVersion", context);
    required(result.engineVersion, "engineVersion", context);
    const snapshot = validateRepositorySnapshot(
      result.repositorySnapshot,
      `${context}.repositorySnapshot`,
    );
    errors.push(...snapshot.errors);
    required(result.configurationDigest, "configurationDigest", context);
    required(result.analysisTimestamp, "analysisTimestamp", context);
    requiredRecord(result.dependencySummary, "dependencySummary", context);
    requiredArray(result.riskFindings, "riskFindings", context);
    for (const finding of result.riskFindings) {
      const rf = validateRiskFinding(finding, `${context}.riskFindings[]`);
      errors.push(...rf.errors);
    }
    requiredArray(result.ciFindings, "ciFindings", context);
    requiredArray(result.reviewFindings, "reviewFindings", context);
    requiredArray(result.warnings, "warnings", context);
    requiredArray(result.errors, "errors", context);
    requiredRecord(result.metadata, "metadata", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export function validateReleaseMetadata(
  value: unknown,
  context = "ReleaseMetadata",
): ValidationResult {
  const errors: string[] = [];
  try {
    const metadata = value as ReleaseMetadata;
    required(metadata.version, "version", context);
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }
  return { valid: errors.length === 0, errors };
}

export type {
  AnalysisResult,
  CiFinding,
  Conflict,
  DependencyRecord,
  EvidenceRecord,
  Exclusion,
  PackageIdentity,
  PolicyDecision,
  ReleaseMetadata,
  RepositorySnapshot,
  RiskFinding,
  ReviewFinding,
  UpdateCandidate,
  UpdateEntry,
  UpdateGroup,
  UpdatePlan,
  UpdateResult,
} from "./contracts";
