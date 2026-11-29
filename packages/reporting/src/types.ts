// Qodex Design Language — Core Types and Content Structures
// Combines: Renovate Content Architecture + Qodex Intelligence + Graphite Global Presentation

// ============================================================================
// EXECUTION STATUS VOCABULARY
// Used across: Job Summaries, Checks, PR Comments, Releases, Dashboard
// ============================================================================

export type Status =
  | "passed"
  | "passed-with-warnings"
  | "failed"
  | "cancelled"
  | "partial"
  | "skipped"
  | "not-applicable";

// ============================================================================
// UNIFIED SEVERITY VOCABULARY
// Maps from: GitHub, NVD, CVSS, npm audit, Renovate, Graphite
// ============================================================================

export type Severity = "critical" | "high" | "moderate" | "low" | "info";

export const SEVERITY_ORDER: readonly Severity[] = [
  "critical",
  "high",
  "moderate",
  "low",
  "info",
] as const;

export function compareSeverity(a: Severity, b: Severity): number {
  return SEVERITY_ORDER.indexOf(a) - SEVERITY_ORDER.indexOf(b);
}

export function severityMeetsThreshold(severity: Severity, threshold: Severity): boolean {
  return compareSeverity(severity, threshold) <= 0;
}

export const SEVERITY_LABELS: Record<Severity, string> = {
  critical: "Critical",
  high: "High",
  moderate: "Moderate",
  low: "Low",
  info: "Informational",
} as const;

export const SEVERITY_ICONS: Record<Severity, string> = {
  critical: "🔴",
  high: "🟠",
  moderate: "🟡",
  low: "🟢",
  info: "⚪",
} as const;

export const SEVERITY_BADGES: Record<Severity, string> = {
  critical: "`🔴 Critical`",
  high: "`🟠 High`",
  moderate: "`🟡 Moderate`",
  low: "`🟢 Low`",
  info: "`⚪ Info`",
} as const;

export const STATUS_LABELS: Record<Status, string> = {
  passed: "Passed",
  "passed-with-warnings": "Passed with Warnings",
  failed: "Failed",
  cancelled: "Cancelled",
  partial: "Partial Results",
  skipped: "Skipped",
  "not-applicable": "Not Applicable",
} as const;

export const STATUS_ICONS: Record<Status, string> = {
  passed: "✅",
  "passed-with-warnings": "⚠️",
  failed: "❌",
  cancelled: "⏹️",
  partial: "🔶",
  skipped: "⏭️",
  "not-applicable": "➖",
} as const;

// ============================================================================
// FINDING CATEGORY VOCABULARY
// Consistent across: scan, risk, update, review, CI, policy, security
// ============================================================================

export type FindingCategory =
  | "vulnerability"
  | "dependency"
  | "manifest"
  | "lockfile"
  | "compatibility"
  | "security"
  | "regression"
  | "policy"
  | "update"
  | "configuration"
  | "performance"
  | "style";

export const CATEGORY_LABELS: Record<FindingCategory, string> = {
  vulnerability: "Vulnerability",
  dependency: "Dependency",
  manifest: "Manifest",
  lockfile: "Lockfile",
  compatibility: "Compatibility",
  security: "Security",
  regression: "CI Regression",
  policy: "Policy",
  update: "Update",
  configuration: "Configuration",
  performance: "Performance",
  style: "Style",
} as const;

export const CATEGORY_ICONS: Record<FindingCategory, string> = {
  vulnerability: "🔓",
  dependency: "📦",
  manifest: "📋",
  lockfile: "🔒",
  compatibility: "🔄",
  security: "🛡️",
  regression: "📉",
  policy: "📜",
  update: "⬆️",
  configuration: "⚙️",
  performance: "⚡",
  style: "🎨",
} as const;

// ============================================================================
// UPDATE TYPE VOCABULARY (Renovate-aligned)
// ============================================================================

export type UpdateType = "major" | "minor" | "patch" | "security" | "pin" | "digest" | "compatible";

export const UPDATE_TYPE_LABELS: Record<UpdateType, string> = {
  major: "Major",
  minor: "Minor",
  patch: "Patch",
  security: "Security",
  pin: "Pin",
  digest: "Digest",
  compatible: "Compatible",
} as const;

export const UPDATE_TYPE_ICONS: Record<UpdateType, string> = {
  major: "🔴",
  minor: "🟡",
  patch: "🟢",
  security: "🔒",
  pin: "📌",
  digest: "🔐",
  compatible: "✅",
} as const;

export const UPDATE_TYPE_BADGES: Record<UpdateType, string> = {
  major: "`🔴 Major`",
  minor: "`🟡 Minor`",
  patch: "`🟢 Patch`",
  security: "`🔒 Security`",
  pin: "`📌 Pin`",
  digest: "`🔐 Digest`",
  compatible: "`✅ Compatible`",
} as const;

// ============================================================================
// DEPENDENCY TYPE VOCABULARY (Renovate-aligned)
// ============================================================================

export type DependencyType =
  | "production"
  | "development"
  | "optional"
  | "peer"
  | "bundled"
  | "workspace"
  | "unknown";

export const DEPENDENCY_TYPE_LABELS: Record<DependencyType, string> = {
  production: "Production",
  development: "Development",
  optional: "Optional",
  peer: "Peer",
  bundled: "Bundled",
  workspace: "Workspace",
  unknown: "Unknown",
} as const;

export const DEPENDENCY_TYPE_BADGES: Record<DependencyType, string> = {
  production: "`prod`",
  development: "`dev`",
  optional: "`optional`",
  peer: "`peer`",
  bundled: "`bundled`",
  workspace: "`workspace`",
  unknown: "`?`",
} as const;

// ============================================================================
// CORE DATA STRUCTURES
// ============================================================================

export interface Metric {
  label: string;
  value: string | number;
  unit?: string;
}

export interface Evidence {
  type:
    | "registry"
    | "source"
    | "config"
    | "lockfile"
    | "diff"
    | "log"
    | "changelog"
    | "advisory"
    | "other";
  description: string;
  location?: string;
  url?: string;
}

export interface Finding {
  id: string;
  category: FindingCategory;
  severity: Severity;
  title: string;
  description?: string;
  package?: string;
  file?: string;
  line?: number;
  endLine?: number;
  evidence?: Evidence[];
  recommendation?: string;
  references?: string[];
  ruleId?: string;
  fingerprint?: string;
  // Graphite-inspired fields for actionable findings
  problem?: string;
  whyItMatters?: string;
  suggestedFix?: string;
  suggestedChange?: SuggestedChange;
}

export interface SuggestedChange {
  path: string;
  original: string;
  replacement: string;
  description: string;
}

export interface Section {
  heading: string;
  level: 2 | 3 | 4;
  content: string;
}

// ============================================================================
// RENOVATE-INSPIRED: DEPENDENCY UPDATE PR CONTENT STRUCTURE
// ============================================================================

export interface DependencyUpdatePRData {
  // Header
  header: DependencyUpdateHeader;
  // Main table
  dependencies: DependencyUpdateRow[];
  // Warnings section
  warnings: DependencyWarning[];
  // Notes section
  notes: DependencyNote[];
  // Changelogs section
  changelogs: DependencyChangelog[];
  // Configuration section
  configuration: DependencyConfiguration;
  // Controls section
  controls: DependencyControl[];
  // Footer
  footer: DependencyFooter;
}

export interface DependencyUpdateHeader {
  title: string;
  strategy: string;
  mode: "dry-run" | "execute";
  baseBranch: string;
  headBranch: string;
  prNumber?: number;
  repository: string;
  workflowRun?: string;
  commitSha?: string;
}

export interface DependencyUpdateRow {
  package: string;
  type: DependencyType;
  updateType: UpdateType;
  currentVersion: string;
  targetVersion: string;
  change: string; // formatted "x.y.z → a.b.c"
  pending: DependencyPendingStatus;
  // Qodex-specific additional fields (clearly separated)
  qodex?: {
    riskAssessment?: RiskAssessment;
    compatibility?: CompatibilityStatus;
    securityStatus?: SecurityStatus;
    updateSimulation?: UpdateSimulation;
    evidence?: Evidence[];
  };
}

export type DependencyPendingStatus =
  | "awaiting-approval"
  | "scheduled"
  | "rate-limited"
  | "group-size-not-met"
  | "errored"
  | "pr-creation-approval"
  | "pending-checks"
  | "pending-automerge"
  | "ready";

export interface DependencyWarning {
  type: "deprecation" | "abandonment" | "vulnerability" | "config-migration" | "other";
  title: string;
  description: string;
  packages?: string[];
  action?: string;
  actionUrl?: string;
}

export interface DependencyNote {
  type: "configuration" | "scheduling" | "grouping" | "approval" | "other";
  title: string;
  description: string;
}

export interface DependencyChangelog {
  package: string;
  version: string;
  url?: string;
  changes: ChangelogEntry[];
  truncated?: boolean;
}

export interface ChangelogEntry {
  version: string;
  date?: string;
  changes: string[];
  type: "feature" | "fix" | "breaking" | "security" | "docs" | "other";
}

export interface DependencyConfiguration {
  updateRules: ConfigRule[];
  groupRules: ConfigGroupRule[];
  schedule?: string;
  approvalRules: ConfigApprovalRule[];
}

export interface ConfigRule {
  pattern: string;
  rule: string;
  value: string;
}

export interface ConfigGroupRule {
  name: string;
  pattern: string;
  minSize?: number;
}

export interface ConfigApprovalRule {
  pattern: string;
  required: boolean;
  reason?: string;
}

export interface DependencyControl {
  id: string;
  label: string;
  type: "approve" | "retry" | "rebase" | "schedule-now" | "request-update" | "disable";
  enabled: boolean;
  packages?: string[];
  requiresConfirmation?: boolean;
}

export interface DependencyFooter {
  generatedBy: string;
  version: string;
  timestamp: string;
  workflowRunUrl?: string;
  commitUrl?: string;
  links: FooterLink[];
}

export interface FooterLink {
  label: string;
  url: string;
}

// ============================================================================
// RENOVATE-INSPIRED: DEPENDENCY DASHBOARD CONTENT STRUCTURE
// ============================================================================

export interface DependencyDashboardData {
  title: string;
  header: DashboardHeader;
  sections: DashboardSection[];
  footer: DashboardFooter;
}

export interface DashboardHeader {
  repository: string;
  lastUpdated: string;
  configurationStatus: "ok" | "migration-needed" | "warning";
  configurationWarnings: string[];
}

export interface DashboardSection {
  id: string;
  title: string;
  icon: string;
  condition: "always" | "conditional";
  emptyMessage?: string | undefined;
  items: DashboardItem[];
  controls?: DashboardControl[] | undefined;
}

export interface DashboardItem {
  id: string;
  package: string;
  type?: DependencyType;
  updateType?: UpdateType;
  currentVersion?: string;
  targetVersion?: string;
  status: string;
  details?: string;
  age?: string;
  adoption?: string;
  passing?: string;
  confidence?: string;
  // Qodex-specific
  qodex?: {
    riskLevel?: Severity;
    compatibility?: CompatibilityStatus;
    securityStatus?: SecurityStatus;
  };
  // For checkbox controls
  controlId?: string;
}

export type DashboardSectionId =
  | "repository-problems"
  | "config-migration"
  | "deprecations-replacements"
  | "abandoned-packages"
  | "pending-approval"
  | "group-size-not-met"
  | "awaiting-schedule"
  | "rate-limited"
  | "errored"
  | "pr-creation-approval"
  | "pending-status-checks"
  | "pending-automerge"
  | "other-branches"
  | "open-updates"
  | "closed-blocked";

export interface DashboardControl {
  id: string;
  label: string;
  type: "checkbox" | "button";
  action: "approve" | "retry" | "rebase" | "schedule-now" | "request-update" | "disable";
  itemIds: string[];
  requiresConfirmation: boolean;
}

export interface DashboardFooter {
  generatedBy: string;
  version: string;
  timestamp: string;
  links: FooterLink[];
}

// ============================================================================
// GRAPHITE-INSPIRED: PR REVIEW COMMENT STRUCTURE
// ============================================================================

export interface ReviewComment {
  // Graphite structure: Problem → Why it matters → Suggested fix
  problem: string;
  whyItMatters: string;
  suggestedFix: string;
  // GitHub-specific
  path: string;
  line: number;
  side?: "LEFT" | "RIGHT";
  startLine?: number;
  startSide?: "LEFT" | "RIGHT";
  // Suggested change (native GitHub)
  suggestedChange?: SuggestedChange;
  // Metadata
  severity: Severity;
  category: FindingCategory;
  ruleId?: string;
  fingerprint?: string;
}

export interface ReviewSummary {
  status: "approved" | "changes-requested" | "commented";
  title: string;
  body: string;
  findingsSummary: FindingsSummary;
  conclusion: string;
}

export interface FindingsSummary {
  total: number;
  bySeverity: Record<Severity, number>;
  byCategory: Record<FindingCategory, number>;
  criticalCount: number;
  highCount: number;
  blockingCount: number;
}

// ============================================================================
// GITHUB CHECKS API STRUCTURE
// ============================================================================

export interface CheckAnnotation {
  path: string;
  start_line: number;
  end_line: number;
  start_column?: number;
  end_column?: number;
  annotation_level: "notice" | "warning" | "failure";
  message: string;
  title?: string;
  raw_details?: string;
}

export interface CheckRunOutput {
  title: string;
  summary: string;
  text?: string;
  annotations?: CheckAnnotation[];
  images?: Array<{ alt: string; image_url: string; caption?: string }>;
}

export interface CheckRunConclusion {
  conclusion:
    | "success"
    | "failure"
    | "neutral"
    | "cancelled"
    | "skipped"
    | "timed_out"
    | "action_required";
  title: string;
  summary: string;
  text?: string;
  annotations?: CheckAnnotation[];
}

// ============================================================================
// RENOVATE-INSPIRED: RELEASE NOTES CONTENT STRUCTURE
// ============================================================================

export interface ReleaseNoteData {
  version: string;
  previousVersion?: string;
  releaseType: "major" | "minor" | "patch" | "prerelease";
  title: string;
  description?: string;
  highlights: string[];
  newFeatures: ReleaseChange[];
  improvements: ReleaseChange[];
  bugFixes: ReleaseChange[];
  securityChanges: ReleaseChange[];
  breakingChanges: ReleaseChange[];
  dependencies: ReleaseChange[];
  documentation: ReleaseChange[];
  otherChanges: ReleaseChange[];
  upgradeGuide?: string;
  compatibility?: string;
  installation?: string;
  assets: ReleaseAsset[];
  checksums?: Record<string, string>;
  sbom?: string;
  provenance?: string;
  knownIssues: string[];
  contributors: string[];
  fullChangelogUrl?: string;
  documentationUrl?: string;
  supportUrl?: string;
  date: string;
}

export interface ReleaseChange {
  title: string;
  description: string;
  prNumber?: number | undefined;
  prUrl?: string | undefined;
  author?: string | undefined;
  labels?: string[] | undefined;
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size?: number;
  contentType?: string;
  description?: string;
  platform?: string;
  architecture?: string;
  checksum?: string;
  checksumAlgorithm?: string;
}

// ============================================================================
// QODEX INTELLIGENCE: ADDITIONAL DATA TYPES
// ============================================================================

export interface RiskAssessment {
  level: Severity;
  score: number; // 0-100
  categories: RiskCategory[];
  factors: RiskFactor[];
}

export interface RiskCategory {
  name: string;
  level: Severity;
  description: string;
}

export interface RiskFactor {
  name: string;
  impact: "high" | "medium" | "low";
  description: string;
  evidence?: Evidence[];
}

export interface CompatibilityStatus {
  status: "compatible" | "breaking" | "unknown";
  breakingChanges?: BreakingChange[];
  migrationGuide?: string;
}

export interface BreakingChange {
  symbol: string;
  file: string;
  changeType: "removed" | "changed" | "signature";
  severity: Severity;
  description: string;
}

export interface SecurityStatus {
  vulnerable: boolean;
  advisories: SecurityAdvisory[];
  fixedVersion?: string;
}

export interface SecurityAdvisory {
  id: string;
  title: string;
  severity: Severity;
  cvss?: number;
  url?: string;
  patchedVersions?: string;
  vulnerableVersions?: string;
}

export interface UpdateSimulation {
  simulated: boolean;
  success?: boolean;
  testResults?: TestResult[];
  lockfileRegenerated?: boolean;
  errors?: string[];
}

export interface TestResult {
  suite: string;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
}

// ============================================================================
// UNIFIED REPORT STRUCTURE
// Single source of truth for all renderers
// ============================================================================

export interface Report {
  title: string;
  subtitle?: string;
  status: Status;
  summary: Metric[];
  sections: Section[];
  findings: Finding[];
  execution: ExecutionMetadata;
  links?: ReportLink[];
  // Renovate-specific content structures (populated by builders)
  dependencyUpdatePR?: DependencyUpdatePRData;
  dependencyDashboard?: DependencyDashboardData;
  releaseNotes?: ReleaseNoteData;
  reviewSummary?: ReviewSummary;
}

export interface ReportLink {
  label: string;
  url: string;
  type:
    | "workflow"
    | "artifact"
    | "documentation"
    | "advisory"
    | "changelog"
    | "pr"
    | "release"
    | "other";
}

export interface ExecutionMetadata {
  version: string;
  workflowRun?: string;
  commitSha?: string;
  branch?: string;
  startTime: string;
  durationMs: number;
  mode: string;
  environment?: string;
}

// ============================================================================
// RENDERING OPTIONS
// ============================================================================

export type OutputFormat =
  | "markdown"
  | "json"
  | "github-summary"
  | "github-comment"
  | "github-check"
  | "github-pr-review"
  | "github-release"
  | "cli"
  | "mcp"
  | "dashboard-issue";

export interface RenderOptions {
  format: OutputFormat;
  includeExecutionMetadata?: boolean;
  maxFindings?: number;
  maxTableRows?: number;
  githubContext?: GitHubRenderContext;
  // Format-specific options
  reviewMode?: "overview" | "full";
  dashboardInteractive?: boolean;
  releaseOptions?: ReleaseNoteRendererOptions;
}

export interface GitHubRenderContext {
  repository?: string;
  runId?: string;
  runUrl?: string;
  commitSha?: string;
  prNumber?: number | undefined;
  prUrl?: string | undefined;
  baseRef?: string | undefined;
  headRef?: string | undefined;
  workflowRun?: string | undefined;
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  format: "markdown",
  includeExecutionMetadata: true,
  maxFindings: 20,
  maxTableRows: 50,
} as const;

// ============================================================================
// RENDERER-SPECIFIC OPTIONS
// ============================================================================

export interface GitHubSummaryRendererOptions {
  maxFindings?: number;
  maxTableRows?: number;
  includeExecutionMetadata?: boolean;
  githubContext?: GitHubRenderContext | undefined;
}

export interface PRCommentRendererOptions {
  maxFindings?: number;
  maxTableRows?: number;
  includeExecutionMetadata?: boolean;
  githubContext?: GitHubRenderContext | undefined;
  reviewMode?: "overview" | "full";
}

export interface PRReviewRendererOptions {
  maxComments?: number;
  includeSuggestedChanges?: boolean;
  githubContext?: GitHubRenderContext | undefined;
}

export interface ChecksRendererOptions {
  maxAnnotations?: number;
  maxFindingsInSummary?: number;
  includeExecutionMetadata?: boolean;
  githubContext?: GitHubRenderContext | undefined;
}

export interface DashboardRendererOptions {
  interactive?: boolean;
  githubContext?: GitHubRenderContext | undefined;
  includeControls?: boolean;
}

export interface ReleaseNoteRendererOptions {
  includeAssets?: boolean;
  includeChecksums?: boolean;
  includeSbom?: boolean;
  includeProvenance?: boolean;
  includeContributors?: boolean;
  includeKnownIssues?: boolean;
  githubContext?:
    | {
        repository?: string;
        releaseUrl?: string;
        compareUrl?: string;
      }
    | undefined;
}

export interface CLIRendererOptions {
  useColor?: boolean;
  maxFindings?: number;
  maxTableRows?: number;
  verbose?: boolean;
}

export interface MCPResponse<T = unknown> {
  success: boolean;
  data: T | undefined;
  error: string | undefined;
  meta?: MCPMeta;
}

export interface MCPMeta {
  version: string;
  mode: string;
  timestamp: string;
  durationMs: number;
  warnings?: string[];
}

export interface MCPSummary {
  totalFindings: number;
  findingsBySeverity: Record<Severity, number>;
  findingsByCategory: Record<FindingCategory, number>;
  metrics: Metric[];
}

export interface MCPFinding extends Finding {}

// ============================================================================
// UTILITY FUNCTIONS
// ============================================================================

export function createMetric(label: string, value: string | number, unit?: string): Metric {
  return unit !== undefined ? { label, value, unit } : { label, value };
}

export function createFinding(params: {
  id: string;
  category: FindingCategory;
  severity: Severity;
  title: string;
  description?: string;
  package?: string;
  file?: string;
  line?: number;
  endLine?: number;
  evidence?: Evidence[];
  recommendation?: string;
  references?: string[];
  ruleId?: string;
  fingerprint?: string;
  problem?: string;
  whyItMatters?: string;
  suggestedFix?: string;
  suggestedChange?: SuggestedChange;
}): Finding {
  return params;
}

export function createReviewComment(params: {
  problem: string;
  whyItMatters: string;
  suggestedFix: string;
  path: string;
  line: number;
  side?: "LEFT" | "RIGHT";
  suggestedChange?: SuggestedChange;
  severity: Severity;
  category: FindingCategory;
  ruleId?: string;
  fingerprint?: string;
}): ReviewComment {
  return params;
}

export function createSection(heading: string, level: 2 | 3 | 4, content: string): Section {
  return { heading, level, content };
}

export function createReportLink(
  label: string,
  url: string,
  type: ReportLink["type"] = "other",
): ReportLink {
  return { label, url, type };
}

export function createSuggestedChange(
  path: string,
  original: string,
  replacement: string,
  description: string,
): SuggestedChange {
  return { path, original, replacement, description };
}
