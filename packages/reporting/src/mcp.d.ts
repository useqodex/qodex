import type { ExecutionMetadata, Finding, Metric, Report } from "./types.js";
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
  findingsBySeverity: Record<string, number>;
  findingsByCategory: Record<string, number>;
  metrics: Metric[];
}
export interface MCPFinding extends Finding {}
export declare function createMCPResponse<T>(params: {
  success: boolean;
  data?: T;
  error?: string;
  meta: Omit<MCPMeta, "timestamp">;
}): MCPResponse<T>;
export declare function createMCPError(
  message: string,
  meta: Omit<MCPMeta, "timestamp">,
): MCPResponse<never>;
export declare function createMCPSummary(findings: Finding[], metrics: Metric[]): MCPSummary;
export declare function reportToMCPResponse(
  report: Report,
  includeFindings?: boolean,
): MCPResponse<{
  summary: MCPSummary;
  findings: Finding[] | undefined;
  status: Report["status"];
  execution: ExecutionMetadata;
}>;
export declare function createFindingFromMCP(finding: {
  id: string;
  category: string;
  severity: Finding["severity"];
  title: string;
  description?: string;
  package?: string;
  file?: string;
  line?: number;
  recommendation?: string;
  references?: string[];
}): Finding;
export declare const SEVERITY_ORDER: Finding["severity"][];
export declare function filterFindingsBySeverity(
  findings: Finding[],
  minSeverity: Finding["severity"],
): Finding[];
export declare function sortFindings(findings: Finding[]): Finding[];
//# sourceMappingURL=mcp.d.ts.map
