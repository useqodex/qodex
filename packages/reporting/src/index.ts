// Qodex Reporting - Main exports

export type {
  CancellationToken,
  RetryOptions,
  TimeoutOptions,
} from "@qodex/common/async";
export {
  createCancellationToken,
  withCancellation,
  withRetry,
  withTimeout,
} from "@qodex/common/async";
export type {
  DiagnosticsOptions,
  LogLevel,
} from "@qodex/common/diagnostics";
// Common utilities (diagnostics, errors, async, fs)
export {
  createDiagnostics,
  Diagnostics,
  OperationTracker,
} from "@qodex/common/diagnostics";
export type {
  ErrorCategory,
  ErrorContext,
  ErrorSeverity,
} from "@qodex/common/errors";
export {
  isQodexError,
  QodexError,
  wrapError,
} from "@qodex/common/errors";
export type { PathValidationOptions } from "@qodex/common/fs";
export {
  safeMkdir,
  safeReadFile,
  safeWriteFile,
  validatePath,
  withTempDirectory,
} from "@qodex/common/fs";
// Report builders
export {
  buildCICompareReport,
  buildCIRegressionReport,
  buildDiffReport,
  buildExplainReport,
  buildPolicyReport,
  buildReviewReport,
  buildRiskReport,
  buildScanReport,
  buildUpdateReport,
  type CICompareReportData,
  type CIRegressionReportData,
  type DiffReportData,
  type ExplainReportData,
  type PolicyReportData,
  type ReviewReportData,
  type RiskReportData,
  type ScanReportData,
  type UpdateReportData,
} from "./builders.js";
// GitHub Checks renderer
export {
  type CheckAnnotation,
  type CheckRunOutput,
  ChecksRenderer,
  getCheckConclusion,
  renderCheckRunOutput,
} from "./checks.js";
// CLI renderer
export {
  CLIRenderer,
  renderCLI,
} from "./cli.js";
// Dependency Dashboard renderer
export {
  createDashboardSection,
  DashboardRenderer,
  type DashboardRendererOptions,
  dashboardSections,
  renderDashboard,
} from "./dashboard.js";
// GitHub Job Summary renderer
export {
  GitHubSummaryRenderer,
  renderGitHubSummary,
} from "./github.js";
// MCP formatter
export {
  createFindingFromMCP,
  createMCPError,
  createMCPResponse,
  createMCPSummary,
  filterFindingsBySeverity,
  type MCPFinding,
  type MCPMeta,
  type MCPResponse,
  type MCPSummary,
  reportToMCPResponse,
  severityOrder,
  sortFindings,
} from "./mcp.js";
// PR Comment renderer
export {
  extractExistingComment,
  getCommentMarker,
  PRCommentRenderer,
  renderPRComment,
} from "./pr-comment.js";
// Dependency Update PR renderer
export {
  PRUpdateRenderer,
  type PRUpdateRendererOptions,
  renderPRUpdate,
} from "./pr-update.js";
export {
  createFindingTableRows,
  qodexProvidedIcons,
  qodexReportIcons,
  qodexSeverityIcons,
  qodexStatusIcons,
  renderFindingTableHtml,
} from "./qodex-icons.js";
// Release Notes renderer
export {
  categorizeChanges,
  type ReleaseAsset,
  type ReleaseChange,
  type ReleaseNoteData,
  ReleaseNoteRenderer,
  renderReleaseNotes,
} from "./release.js";
// Core types and utilities
export * from "./types.js";
export {
  createVitestSummary,
  renderVitestSummary,
  type VitestSummaryResult,
} from "./vitest-summary.js";
export {
  renderWorkflowRunSummary,
  type WorkflowRunStatus,
  type WorkflowRunSummaryInput,
} from "./workflow-summary.js";
