// Main exports for @qodex/remediation

// Executor
export {
  createDryRunReport,
  executeRemediationPlan,
  rollbackRemediation,
} from "./executor";
// Planner
export {
  createFindingsFromRiskAnalysis,
  defaultRemediationPolicy,
  generateRemediationPlan,
} from "./planner";
// Recovery
export {
  attemptAutoRollback,
  clearRecoveryPoints,
  createRemediationRecoveryManager,
  generateRecoveryGuidance,
  listRecoveryPoints,
  loadLatestRecoveryPoint,
  type RecoveryGuidance,
  type RecoveryOptions,
  type RollbackResult,
  saveActionRecoveryPoint,
} from "./recovery";
// Reporting
export {
  aggregateVerificationResults,
  createVerificationCheck,
  generateJsonReport,
  generateMarkdownReport,
  generateRemediationReport,
  generateSummaryReport,
} from "./reporting";
// Types
export type {
  ActionExecutionResult,
  ApprovalRequest,
  ApprovalStatus,
  BaselineComparison,
  ExecutionOptions,
  ExecutionProgress,
  PackageIdentity,
  PlannerOptions,
  RecoveryAction,
  RecoveryState,
  RemediationAction,
  RemediationActionType,
  RemediationCategory,
  RemediationConflict,
  RemediationExecutionResult,
  RemediationFinding,
  RemediationPlan,
  RemediationPolicy,
  RemediationPolicyRule,
  RemediationReport,
  RemediationStatus,
  RepositorySnapshot,
  RiskFinding,
  UpdateEntry,
  UpdatePlan,
  UpdateResult,
  VerificationCheck,
  VerificationResult,
  VerificationStatus,
} from "./types";
export { remediationSchemaVersion } from "./types";
// Verification
export {
  createVerificationReport,
  runFullVerification,
  type VerificationContext,
  type VerificationOptions,
  verifyActionExecution,
} from "./verification";
