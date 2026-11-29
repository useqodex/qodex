export interface ValidationResult {
  valid: boolean;
  errors: string[];
}
export declare function validatePackageIdentity(value: unknown, context?: string): ValidationResult;
export declare function validateDependencyRecord(
  value: unknown,
  context?: string,
): ValidationResult;
export declare function validateUpdateCandidate(value: unknown, context?: string): ValidationResult;
export declare function validateRepositorySnapshot(
  value: unknown,
  context?: string,
): ValidationResult;
export declare function validateEvidenceRecord(value: unknown, context?: string): ValidationResult;
export declare function validateRiskFinding(value: unknown, context?: string): ValidationResult;
export declare function validateUpdatePlan(value: unknown, context?: string): ValidationResult;
export declare function validateUpdateResult(value: unknown, context?: string): ValidationResult;
export declare function validateCiFinding(value: unknown, context?: string): ValidationResult;
export declare function validateReviewFinding(value: unknown, context?: string): ValidationResult;
export declare function validatePolicyDecision(value: unknown, context?: string): ValidationResult;
export declare function validateAnalysisResult(value: unknown, context?: string): ValidationResult;
export declare function validateReleaseMetadata(value: unknown, context?: string): ValidationResult;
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
  ReviewFinding,
  RiskFinding,
  UpdateCandidate,
  UpdateEntry,
  UpdateGroup,
  UpdatePlan,
  UpdateResult,
} from "./contracts";
//# sourceMappingURL=validate.d.ts.map
