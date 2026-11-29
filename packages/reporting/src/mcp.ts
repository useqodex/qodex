// MCP structured response formatter for Qodex

import type {
  ExecutionMetadata,
  Finding,
  FindingCategory,
  Metric,
  Report,
  Severity,
} from "./types.js";
import { SEVERITY_ORDER } from "./types.js";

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

export interface MCPFinding extends Finding {
  // Extends Finding with any MCP-specific fields
}

export function createMCPResponse<T>(params: {
  success: boolean;
  data?: T;
  error?: string;
  meta: Omit<MCPMeta, "timestamp">;
}): MCPResponse<T> {
  return {
    success: params.success,
    data: params.data,
    error: params.error,
    meta: {
      ...params.meta,
      timestamp: new Date().toISOString(),
    },
  };
}

export function createMCPError(
  message: string,
  meta: Omit<MCPMeta, "timestamp">,
): MCPResponse<never> {
  return createMCPResponse({
    success: false,
    error: message,
    meta,
  });
}

export function createMCPSummary(findings: Finding[], metrics: Metric[]): MCPSummary {
  const findingsBySeverity: Record<Severity, number> = {
    critical: 0,
    high: 0,
    moderate: 0,
    low: 0,
    info: 0,
  };
  const findingsByCategory: Record<FindingCategory, number> = {
    vulnerability: 0,
    dependency: 0,
    manifest: 0,
    lockfile: 0,
    compatibility: 0,
    security: 0,
    regression: 0,
    policy: 0,
    update: 0,
    configuration: 0,
    performance: 0,
    style: 0,
  };

  for (const finding of findings) {
    findingsBySeverity[finding.severity] = (findingsBySeverity[finding.severity] || 0) + 1;
    findingsByCategory[finding.category] = (findingsByCategory[finding.category] || 0) + 1;
  }

  return {
    totalFindings: findings.length,
    findingsBySeverity,
    findingsByCategory,
    metrics,
  };
}

export function reportToMCPResponse(
  report: Report,
  includeFindings = true,
): MCPResponse<{
  summary: MCPSummary;
  findings: Finding[] | undefined;
  status: Report["status"];
  execution: ExecutionMetadata;
}> {
  return createMCPResponse({
    success: report.status !== "failed" && report.status !== "cancelled",
    data: {
      summary: createMCPSummary(report.findings, report.summary),
      findings: includeFindings ? report.findings : undefined,
      status: report.status,
      execution: report.execution,
    },
    meta: {
      version: report.execution.version,
      mode: report.execution.mode,
      durationMs: report.execution.durationMs,
    },
  });
}

export function createFindingFromMCP(finding: {
  id: string;
  category: FindingCategory;
  severity: Severity;
  title: string;
  description?: string;
  package?: string;
  file?: string;
  line?: number;
  recommendation?: string;
  references?: string[];
}): Finding {
  const result: Finding = {
    id: finding.id,
    category: finding.category,
    severity: finding.severity,
    title: finding.title,
    evidence: [],
  };
  if (finding.description !== undefined) result.description = finding.description;
  if (finding.package !== undefined) result.package = finding.package;
  if (finding.file !== undefined) result.file = finding.file;
  if (finding.line !== undefined) result.line = finding.line;
  if (finding.recommendation !== undefined) result.recommendation = finding.recommendation;
  if (finding.references !== undefined) result.references = finding.references;
  return result;
}

export { SEVERITY_ORDER };

export function filterFindingsBySeverity(findings: Finding[], minSeverity: Severity): Finding[] {
  const minIndex = SEVERITY_ORDER.indexOf(minSeverity);
  return findings.filter((f) => SEVERITY_ORDER.indexOf(f.severity) <= minIndex);
}

export function sortFindings(findings: Finding[]): Finding[] {
  return [...findings].sort((a, b) => {
    const severityDiff = SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity);
    if (severityDiff !== 0) return severityDiff;
    return a.category.localeCompare(b.category);
  });
}
