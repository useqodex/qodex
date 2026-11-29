export type Status = "passed" | "passed-with-warnings" | "failed" | "cancelled" | "partial";
export type Severity = "critical" | "high" | "medium" | "low" | "info" | "very-low" | "moderate";
export interface Metric {
  label: string;
  value: string | number;
  unit?: string;
}
export interface Finding {
  id: string;
  category: string;
  severity: Severity;
  title: string;
  description?: string;
  package?: string;
  file?: string;
  line?: number;
  evidence?: Evidence[];
  recommendation?: string;
  references?: string[];
}
export interface Evidence {
  type: "registry" | "source" | "config" | "lockfile" | "diff" | "log" | "other";
  description: string;
  location?: string;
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
}
export interface ExecutionMetadata {
  version: string;
  workflowRun?: string;
  commitSha?: string;
  branch?: string;
  startTime: string;
  durationMs: number;
  mode: string;
}
export interface TableColumn {
  header: string;
  align?: "left" | "center" | "right";
}
export interface Table {
  columns: TableColumn[];
  rows: (string | number)[][];
}
export type OutputFormat = "markdown" | "json" | "github-summary";
export interface RenderOptions {
  format: OutputFormat;
  includeExecutionMetadata?: boolean;
  maxFindings?: number;
  maxTableRows?: number;
}
export declare const DEFAULT_RENDER_OPTIONS: RenderOptions;
export declare function createMetric(label: string, value: string | number, unit?: string): Metric;
export declare function createFinding(params: {
  id: string;
  category: string;
  severity: Finding["severity"];
  title: string;
  description?: string;
  package?: string;
  file?: string;
  line?: number;
  evidence?: Evidence[];
  recommendation?: string;
  references?: string[];
}): Finding;
export declare function createSection(heading: string, level: 2 | 3 | 4, content: string): Section;
//# sourceMappingURL=types.d.ts.map
