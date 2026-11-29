// Qodex Design Language — Core Types and Interfaces
// Establishes consistent terminology, severity, and structure across all GitHub output surfaces.

// Execution status vocabulary — used in Job Summaries, Checks, PR comments, Releases
export type Status =
  | "passed"
  | "passed-with-warnings"
  | "failed"
  | "cancelled"
  | "partial"
  | "skipped"
  | "not-applicable";

// Unified severity vocabulary — maps from all provider systems (GitHub, NVD, CVSS, npm audit)
export type Severity = "critical" | "high" | "moderate" | "low" | "info";

// Severity ordering for sorting and threshold comparison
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
};

export const SEVERITY_ICONS: Record<Severity, string> = {
  critical: "🔴",
  high: "🟠",
  moderate: "🟡",
  low: "🟢",
  info: "⚪",
};

export const STATUS_LABELS: Record<Status, string> = {
  passed: "Passed",
  "passed-with-warnings": "Passed with Warnings",
  failed: "Failed",
  cancelled: "Cancelled",
  partial: "Partial Results",
  skipped: "Skipped",
  "not-applicable": "Not Applicable",
};

export const STATUS_ICONS: Record<Status, string> = {
  passed: "✅",
  "passed-with-warnings": "⚠️",
  failed: "❌",
  cancelled: "⏹️",
  partial: "🔶",
  skipped: "⏭️",
  "not-applicable": "➖",
};

// Finding category vocabulary — consistent across scan, risk, update, review, CI, policy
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
};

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
}

export interface Section {
  heading: string;
  level: 2 | 3 | 4;
  content: string;
}

export interface Report {
  title: string;
  subtitle?: string;
  status: Status;
  summary: Metric[];
  sections: Section[];
  findings: Finding[];
  execution: ExecutionMetadata;
  links?: ReportLink[];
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

export interface TableColumn {
  header: string;
  align?: "left" | "center" | "right";
}

export interface Table {
  columns: TableColumn[];
  rows: (string | number)[][];
}

export type OutputFormat =
  | "markdown"
  | "json"
  | "github-summary"
  | "github-comment"
  | "github-check"
  | "cli"
  | "mcp";

export interface RenderOptions {
  format: OutputFormat;
  includeExecutionMetadata?: boolean;
  maxFindings?: number;
  maxTableRows?: number;
  githubContext?: GitHubRenderContext;
}

export interface GitHubRenderContext {
  repository?: string;
  runId?: string;
  runUrl?: string;
  commitSha?: string;
  prNumber?: number | undefined;
  prUrl?: string | undefined;
}

export const DEFAULT_RENDER_OPTIONS: RenderOptions = {
  format: "markdown",
  includeExecutionMetadata: true,
  maxFindings: 20,
  maxTableRows: 50,
};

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
}): Finding {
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
