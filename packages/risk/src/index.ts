// Main exports for @qodex/risk

// Advisory provider interface and types
export type {
  Advisory,
  AdvisoryCache,
  AdvisoryCacheEntry,
  AdvisoryErrorCode,
  AdvisoryProvider,
  AdvisoryRequestOptions,
  AffectedRange,
  BatchAdvisoryResult,
  Reference,
  SeverityRating,
} from "./advisory";

export { AdvisoryError } from "./advisory";

// OSV provider
export { OsvProvider } from "./osv";
// Policies and cache
export type {
  DeprecatedCheckResult,
  DeprecatedPackageInfo,
  EnhancedRiskConfig,
  PolicyEvaluationResult,
  RiskPolicy,
  UnmaintainedCheckResult,
} from "./policies";
export {
  DEFAULT_POLICIES,
  DeprecatedPackageAnalyzer,
  defaultEnhancedRiskConfig,
  EnhancedRiskEngine,
  FileAdvisoryCache,
  MemoryAdvisoryCache,
  PolicyEvaluator,
  UnmaintainedPackageAnalyzer,
} from "./policies";
// Risk engine
export type {
  RiskAnalysisResult,
  RiskConfig,
  RiskWeights,
} from "./risk";
export { defaultRiskConfig, RiskEngine } from "./risk";
// Severity normalization and changelog analysis
export type {
  BreakingChangeSignal,
  ChangelogEntry,
  ChangelogFetcher,
  ChangelogMetadata,
  DeprecationSignal,
  NormalizedSeverity,
  SecurityFixSignal,
} from "./severity";
export {
  analyzeBreakingChanges,
  analyzeDeprecations,
  analyzeSecurityFixes,
  detectBreakingChanges,
  GitHubChangelogFetcher,
  normalizeSeverity,
} from "./severity";
