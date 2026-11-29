// Professional GitHub Checks API Renderer for Qodex
// Implements structured check runs with annotations, conclusions, and links.

import type { Finding, GitHubRenderContext, Report, Severity } from "./types.js";
import { SEVERITY_ICONS, SEVERITY_LABELS, STATUS_ICONS, STATUS_LABELS } from "./types.js";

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

export interface ChecksRendererOptions {
  maxAnnotations?: number;
  maxFindingsInSummary?: number;
  includeExecutionMetadata?: boolean;
  githubContext?: GitHubRenderContext;
}

export class ChecksRenderer {
  private options: ChecksRendererOptions;

  constructor(options: ChecksRendererOptions = {}) {
    this.options = {
      maxAnnotations: options.maxAnnotations ?? 50,
      maxFindingsInSummary: options.maxFindingsInSummary ?? 10,
      includeExecutionMetadata: options.includeExecutionMetadata ?? true,
      ...(options.githubContext ? { githubContext: options.githubContext } : {}),
    };
  }

  render(report: Report): CheckRunOutput {
    const annotations = this.createAnnotations(report);
    const summary = this.createSummary(report);
    const text = this.createDetailText(report);

    return {
      title: this.getCheckTitle(report),
      summary,
      text,
      annotations,
    };
  }

  private getCheckTitle(report: Report): string {
    // Extract check name from report title (e.g., "Qodex / Dependency Analysis" -> "Dependency Analysis")
    const parts = report.title.split(" / ");
    return parts.length > 1 ? (parts[1] ?? report.title) : report.title;
  }

  private createSummary(report: Report): string {
    const icon = STATUS_ICONS[report.status] || "";
    const label = STATUS_LABELS[report.status] || report.status;

    let summary = `${icon} **${label}**`;

    const subtitle = report.subtitle;
    if (subtitle) {
      summary += ` — ${subtitle}`;
    }

    const totalFindings = report.findings.length;
    if (totalFindings > 0) {
      const bySeverity = this.groupFindingsBySeverity(report.findings);
      const severityParts: string[] = [];
      for (const severity of ["critical", "high", "moderate", "low", "info"] as Severity[]) {
        const count = bySeverity[severity]?.length || 0;
        if (count > 0) {
          severityParts.push(
            `${SEVERITY_ICONS[severity] || ""}${SEVERITY_LABELS[severity]}: ${count}`,
          );
        }
      }
      if (severityParts.length > 0) {
        summary += ` | ${severityParts.join(" | ")}`;
      }
    }

    // Truncate to GitHub's 65535 char limit for summary
    if (summary.length > 65000) {
      summary = `${summary.substring(0, 65000)}…`;
    }

    return summary;
  }

  private createDetailText(report: Report): string {
    const lines: string[] = [];

    // Analysis overview table
    if (report.summary.length > 0) {
      lines.push("## Analysis Overview");
      lines.push("");
      lines.push("| Metric | Result |");
      lines.push("|---|---:|");
      for (const metric of report.summary) {
        lines.push(`| ${metric.label} | ${metric.value}${metric.unit ? ` ${metric.unit}` : ""} |`);
      }
      lines.push("");
    }

    // Sections
    for (const section of report.sections) {
      lines.push(`## ${section.heading}`);
      lines.push("");
      lines.push(section.content);
      lines.push("");
    }

    // Top findings
    if (report.findings.length > 0) {
      lines.push("## Top Findings");
      lines.push("");

      const grouped = this.groupFindingsBySeverity(report.findings);
      let displayed = 0;
      const maxFindings = this.options.maxFindingsInSummary ?? 10;

      for (const severity of ["critical", "high", "moderate", "low", "info"] as Severity[]) {
        const findings = grouped[severity];
        if (!findings || findings.length === 0) continue;
        if (displayed >= maxFindings) break;

        lines.push(`### ${SEVERITY_ICONS[severity]} ${SEVERITY_LABELS[severity]}`);
        lines.push("");

        for (const finding of findings.slice(0, maxFindings - displayed)) {
          lines.push(`**${finding.title}**`);
          if (finding.package) lines.push(`- Package: \`${finding.package}\``);
          if (finding.file)
            lines.push(`- File: \`${finding.file}${finding.line ? `:${finding.line}` : ""}\``);
          if (finding.description) lines.push(`- ${finding.description}`);
          if (finding.recommendation) lines.push(`- **Action**: ${finding.recommendation}`);
          lines.push("");
        }

        displayed += findings.length;
      }
    }

    // Execution metadata
    if (this.options.includeExecutionMetadata) {
      lines.push("---");
      lines.push("");
      lines.push("## Execution Details");
      lines.push("");
      const meta = report.execution;
      lines.push(`- **Qodex Version**: ${meta.version}`);
      lines.push(`- **Mode**: ${meta.mode}`);
      if (meta.workflowRun) lines.push(`- **Workflow Run**: ${meta.workflowRun}`);
      if (meta.commitSha) lines.push(`- **Commit**: \`${meta.commitSha.substring(0, 8)}\``);
      if (meta.branch) lines.push(`- **Branch**: \`${meta.branch}\``);
      if (meta.environment) lines.push(`- **Environment**: ${meta.environment}`);
      lines.push(
        `- **Started**: ${new Date(meta.startTime).toLocaleString("en-US", { timeZone: "UTC" })} UTC`,
      );
      lines.push(`- **Duration**: ${(meta.durationMs / 1000).toFixed(2)}s`);
    }

    // Links
    if (report.links && report.links.length > 0) {
      lines.push("");
      lines.push("## Related Links");
      lines.push("");
      for (const link of report.links) {
        lines.push(`- [${link.label}](${link.url})`);
      }
    }

    const text = lines.join("\n");
    // GitHub Checks API text limit is 65535 chars
    if (text.length > 65000) {
      return `${text.substring(0, 65000)}\n\n*… output truncated …*`;
    }
    return text;
  }

  private createAnnotations(report: Report): CheckAnnotation[] {
    const annotations: CheckAnnotation[] = [];
    let count = 0;
    const maxAnnotations = this.options.maxAnnotations ?? 50;

    // Sort findings by severity (critical first) and limit
    const sortedFindings = [...report.findings].sort((a, b) => {
      const sevOrder = { critical: 0, high: 1, moderate: 2, low: 3, info: 4 };
      return (sevOrder[a.severity] ?? 5) - (sevOrder[b.severity] ?? 5);
    });

    for (const finding of sortedFindings) {
      if (count >= maxAnnotations) break;

      if (!finding.file || !finding.line) continue;

      const annotationLevel = this.mapSeverityToAnnotationLevel(finding.severity);
      const title = finding.ruleId ? `Qodex: ${finding.ruleId}` : `Qodex: ${finding.category}`;

      let message = finding.title;
      if (finding.description) {
        message += `\n\n${finding.description}`;
      }
      if (finding.recommendation) {
        message += `\n\n**Recommended**: ${finding.recommendation}`;
      }
      if (finding.evidence && finding.evidence.length > 0) {
        message += "\n\n**Evidence**:";
        for (const ev of finding.evidence) {
          message += `\n- [${ev.type}] ${ev.description}`;
        }
      }

      // GitHub annotation message limit is 65535 chars
      if (message.length > 65000) {
        message = `${message.substring(0, 65000)}…`;
      }

      annotations.push({
        path: finding.file,
        start_line: finding.line,
        end_line: finding.endLine || finding.line,
        annotation_level: annotationLevel,
        message,
        title,
      });

      count++;
    }

    return annotations;
  }

  private mapSeverityToAnnotationLevel(severity: Severity): "notice" | "warning" | "failure" {
    switch (severity) {
      case "critical":
      case "high":
        return "failure";
      case "moderate":
        return "warning";
      case "low":
      case "info":
        return "notice";
      default:
        return "notice";
    }
  }

  private groupFindingsBySeverity(findings: Finding[]): Record<string, Finding[]> {
    const grouped: Record<string, Finding[]> = {};
    for (const finding of findings) {
      const severity = finding.severity;
      if (!grouped[severity]) grouped[severity] = [];
      grouped[severity].push(finding);
    }
    return grouped;
  }
}

export function renderCheckRunOutput(
  report: Report,
  options?: ChecksRendererOptions,
): CheckRunOutput {
  const renderer = new ChecksRenderer(options);
  return renderer.render(report);
}

export function getCheckConclusion(
  report: Report,
): "success" | "failure" | "neutral" | "cancelled" | "skipped" | "timed_out" | "action_required" {
  switch (report.status) {
    case "passed":
      return "success";
    case "passed-with-warnings":
      return "success"; // Still success but with annotations
    case "failed":
      return "failure";
    case "cancelled":
      return "cancelled";
    case "skipped":
      return "skipped";
    case "not-applicable":
      return "neutral";
    case "partial":
      return "neutral";
    default:
      return "neutral";
  }
}
