// Qodex remediation types: shared data contracts for automated remediation

import type {
  PackageIdentity,
  RepositorySnapshot,
  RiskFinding,
  UpdateEntry,
  UpdatePlan,
  UpdateResult,
} from "@qodex/domain";

// Schema version
export const remediationSchemaVersion = "1.0.0";

export type RemediationCategory =
  | "dependency-update"
  | "security-fix"
  | "compatibility-fix"
  | "migration"
  | "configuration-fix"
  | "code-fix";

export type RemediationActionType =
  | "update-dependency"
  | "add-dependency"
  | "remove-dependency"
  | "replace-dependency"
  | "patch-manifest"
  | "patch-lockfile"
  | "apply-code-transform"
  | "apply-config-transform"
  | "run-script"
  | "regenerate-lockfile";

export type RemediationStatus =
  | "planned"
  | "pending-approval"
  | "approved"
  | "executing"
  | "completed"
  | "failed"
  | "rolled-back"
  | "cancelled";

export type ApprovalStatus = "not-required" | "pending" | "approved" | "rejected" | "expired";

export type VerificationStatus =
  | "not-run"
  | "running"
  | "passed"
  | "failed"
  | "skipped"
  | "unavailable";

export type RecoveryAction = "none" | "restore-backup" | "revert-changes" | "manual-intervention";

export interface RemediationAction {
  actionId: string;
  type: RemediationActionType;
  category: RemediationCategory;
  description: string;
  targetPackage: PackageIdentity | undefined;
  targetFile: string | undefined;
  targetVersion: string | undefined;
  currentVersion: string | undefined;
  requiredVersion: string | undefined;
  parameters: Record<string, unknown>;
  prerequisites: string[];
  risks: string[];
  estimatedImpact: "low" | "medium" | "high" | "critical";
  requiresApproval: boolean;
  approvalStatus: ApprovalStatus;
  approvalReason: string | undefined;
}

export interface RemediationPlan {
  planId: string;
  schemaVersion: string;
  engineVersion: string;
  repositorySnapshot: RepositorySnapshot;
  generatedAt: string;
  trigger: "policy" | "manual" | "scheduled" | "finding" | "security-alert";
  triggerReference: string | undefined;
  actions: RemediationAction[];
  affectedPackages: PackageIdentity[];
  affectedFiles: string[];
  conflicts: RemediationConflict[];
  warnings: string[];
  requiresApproval: boolean;
  overallRisk: "low" | "medium" | "high" | "critical";
  dryRun: boolean;
  status: RemediationStatus;
  executionId: string | undefined;
}

export interface RemediationConflict {
  conflictId: string;
  actionIds: string[];
  reason: string;
  severity: "warning" | "error";
  resolution: "skip-action" | "merge" | "split" | "manual" | undefined;
}

export interface ActionExecutionResult {
  actionId: string;
  success: boolean;
  command: string[];
  output: string;
  error: string | undefined;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  verification: VerificationResult | undefined;
  recoveryAction: RecoveryAction;
  recoveryState: RecoveryState | undefined;
}

export interface VerificationCheck {
  checkId: string;
  name: string;
  type:
    | "build"
    | "test"
    | "lint"
    | "security-scan"
    | "policy-eval"
    | "dependency-analysis"
    | "custom";
  command: string[];
  expectedOutcome: "pass" | "fail" | "any";
  actualOutcome:
    | "not-run"
    | "running"
    | "passed"
    | "failed"
    | "skipped"
    | "unavailable"
    | undefined;
  output: string | undefined;
  durationMs: number | undefined;
}

export interface VerificationResult {
  verificationId: string;
  planId: string;
  actionId: string | undefined;
  status: VerificationStatus;
  checks: VerificationCheck[];
  startedAt: string;
  completedAt: string | undefined;
  overallPassed: boolean | undefined;
  baselineComparison: BaselineComparison | undefined;
}

export interface BaselineComparison {
  before: Record<string, unknown>;
  after: Record<string, unknown>;
  deltas: Record<string, { before: unknown; after: unknown }>;
  regressions: string[];
  improvements: string[];
}

export interface RecoveryState {
  actionId: string;
  backupPaths?: string[];
  originalState?: Record<string, unknown>;
  createdAt?: string;
  canRollback?: boolean;
  // Additional fields for tracking
  planId?: string;
  executionId?: string;
  repositorySnapshot?: RepositorySnapshot;
  timestamp?: string;
  success?: boolean;
  actions?: string[];
}

export interface RemediationExecutionResult {
  executionId: string;
  planId: string;
  status: RemediationStatus;
  startedAt: string;
  completedAt: string | undefined;
  actions: ActionExecutionResult[];
  successfulActions: number;
  failedActions: number;
  skippedActions: number;
  overallVerification: VerificationResult | undefined;
  error: string | undefined;
  recoveryRequired: boolean;
  rollbackAvailable: boolean;
}

export interface RemediationReport {
  reportId: string;
  planId: string;
  executionId: string | undefined;
  generatedAt: string;
  summary: {
    totalActions: number;
    successful: number;
    failed: number;
    skipped: number;
    verified: number;
    failedVerification: number;
  };
  actions: Array<{
    actionId: string;
    type: RemediationActionType;
    category: RemediationCategory;
    target: string;
    status: RemediationStatus;
    verification: VerificationStatus;
    error: string | undefined;
  }>;
  verificationSummary: VerificationResult | undefined;
  recoveryInfo: {
    recoveryRequired: boolean;
    rollbackAvailable: boolean;
    rollbackPerformed: boolean;
    rollbackError: string | undefined;
  };
  recommendations: string[];
}

export interface RemediationPolicy {
  policyId: string;
  name: string;
  version: string;
  description: string;
  rules: RemediationPolicyRule[];
  defaultApprovalRequired: boolean;
  maxRiskThreshold: "low" | "medium" | "high" | "critical";
}

export interface RemediationPolicyRule {
  ruleId: string;
  category: RemediationCategory | "all";
  actionTypes: RemediationActionType[] | "all";
  riskThreshold: "low" | "medium" | "high" | "critical";
  requiresApproval: boolean;
  approvalTimeoutMs: number;
  allowed: boolean;
  conditions: Record<string, unknown>;
}

export interface ApprovalRequest {
  requestId: string;
  planId: string;
  actionIds: string[];
  requestedBy: string;
  requestedAt: string;
  expiresAt: string;
  status: ApprovalStatus;
  approver: string | undefined;
  approvedAt: string | undefined;
  reason: string | undefined;
}

export interface ExecutionOptions {
  workingDirectory: string;
  dryRun?: boolean;
  frozenLockfile?: boolean;
  stopOnError?: boolean;
  timeoutMs?: number;
  cancellationToken?: {
    isCancelled: boolean;
    onCancelled: (cb: () => void) => () => void;
    cancel: (reason?: string) => void;
  };
  approvalCallback?: (request: ApprovalRequest) => Promise<ApprovalStatus>;
  verificationCallback?: (result: VerificationResult) => Promise<void>;
  recoveryCallback?: (state: RecoveryState) => Promise<void>;
  onProgress?: (progress: ExecutionProgress) => void;
}

export interface ExecutionProgress {
  phase: "planning" | "approval" | "execution" | "verification" | "recovery" | "complete";
  currentAction: string | undefined;
  completedActions: number;
  totalActions: number;
  message: string;
}

export interface PlannerOptions {
  repositorySnapshot: RepositorySnapshot;
  findings: RemediationFinding[];
  updatePlan: UpdatePlan | undefined;
  riskFindings: RiskFinding[];
  policy: RemediationPolicy | undefined;
  engineVersion: string;
  dryRun: boolean;
}

export interface RemediationFinding {
  findingId: string;
  category: RemediationCategory;
  severity: "low" | "medium" | "high" | "critical";
  packageIdentity: PackageIdentity | undefined;
  filePath: string | undefined;
  description: string;
  recommendation: string;
  evidence: string[];
  relatedFindingIds: string[];
  source: "risk" | "security" | "compatibility" | "policy" | "manual";
  confidence:
    | "confirmed"
    | "high_confidence"
    | "medium_confidence"
    | "low_confidence"
    | "insufficient_evidence";
}

export interface RecoveryGuidance {
  canAutoRollback: boolean;
  autoRollbackActions: string[];
  manualRecoveryActions: Array<{
    actionId: string;
    actionType: string;
    target: string;
    steps: string[];
    risk: "low" | "medium" | "high" | "critical";
  }>;
  backupLocations: string[];
  warnings: string[];
}

// Re-export domain types for convenience
export type {
  PackageIdentity,
  RepositorySnapshot,
  RiskFinding,
  UpdateEntry,
  UpdatePlan,
  UpdateResult,
};
