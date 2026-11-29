// Professional PR Comment Renderer for Qodex
// Implements CodeRabbit-inspired review experience with overview, walkthrough, findings, and recommendations.

import type { Finding, GitHubRenderContext, Report, Severity } from "./types.js";
import {
  CATEGORY_LABELS,
  SEVERITY_ICONS,
  SEVERITY_LABELS,
  STATUS_ICONS,
  STATUS_LABELS,
} from "./types.js";

export interface PRCommentRendererOptions {
  maxFindings?: number;
  maxTableRows?: number;
  includeExecutionMetadata?: boolean;
  githubContext?: GitHubRenderContext;
  reviewMode?: "overview" | "full";
}

export class PRCommentRenderer {
  private options: PRCommentRendererOptions;
  private lines: string[] = [];
  private commentMarker = "<!-- qodex-pr-comment -->";

  constructor(options: PRCommentRendererOptions = {}) {
    this.options = {
      maxFindings: options.maxFindings ?? 25,
      maxTableRows: options.maxTableRows ?? 50,
      includeExecutionMetadata: options.includeExecutionMetadata ?? false,
      ...(options.githubContext ? { githubContext: options.githubContext } : {}),
      reviewMode: options.reviewMode ?? "full",
    };
  }

  render(report: Report): string {
    this.lines = [];
    this.addLine(this.commentMarker);
    this.renderHeader(report);
    this.renderOverview(report);
    if (this.options.reviewMode === "full") {
      this.renderWalkthrough(report);
      this.renderFindings(report);
      this.renderRecommendations(report);
    }
    this.renderConclusion(report);
    if (this.options.includeExecutionMetadata) {
      this.renderExecutionMetadata(report);
    }
    this.renderLinks(report);
    return this.lines.join("\n");
  }

  private renderHeader(report: Report): void {
    const icon = STATUS_ICONS[report.status] || "";
    const label = STATUS_LABELS[report.status] || report.status;
    this.addLine(`# ${icon} Qodex Code Review — ${label}`);
    if (report.subtitle) {
      this.addLine(`> ${report.subtitle}`);
      this.addLine("");
    }
    this.addLine("");
  }

  private renderOverview(report: Report): void {
    this.addLine("## Overview");
    this.addLine("");

    if (report.summary.length > 0) {
      const summaryLines = report.summary.map(
        (m) => `- **${m.label}**: ${m.value}${m.unit ? ` ${m.unit}` : ""}`,
      );
      this.addLine(summaryLines.join("\n"));
      this.addLine("");
    }

    const totalFindings = report.findings.length;
    if (totalFindings > 0) {
      const bySeverity = this.groupFindingsBySeverity(report.findings);
      const severitySummary = Object.entries(bySeverity)
        .map(
          ([severity, findings]) =>
            `${SEVERITY_ICONS[severity as Severity] || ""} **${SEVERITY_LABELS[severity as Severity] || severity}**: ${findings.length}`,
        )
        .join("  |  ");
      this.addLine(severitySummary);
      this.addLine("");
    } else {
      this.addLine("✅ No findings detected.");
      this.addLine("");
    }
  }

  private renderWalkthrough(report: Report): void {
    const walkthroughSections = report.sections.filter(
      (s) =>
        s.heading.toLowerCase().includes("walkthrough") ||
        s.heading.toLowerCase().includes("overview") ||
        s.heading.toLowerCase().includes("changes") ||
        s.heading.toLowerCase().includes("architecture"),
    );

    if (walkthroughSections.length === 0 && report.sections.length > 0) {
      // Use first few sections as walkthrough
      for (const section of report.sections.slice(0, 3)) {
        this.addLine(`### ${section.heading}`);
        this.addLine("");
        this.addLine(section.content);
        this.addLine("");
      }
      return;
    }

    for (const section of walkthroughSections) {
      this.addLine(`### ${section.heading}`);
      this.addLine("");
      this.addLine(section.content);
      this.addLine("");
    }
  }

  private renderFindings(report: Report): void {
    if (report.findings.length === 0) return;

    this.addLine("## Findings");
    this.addLine("");

    const grouped = this.groupFindingsBySeverity(report.findings);
    let displayed = 0;
    const maxFindings = this.options.maxFindings ?? 25;

    for (const severity of ["critical", "high", "moderate", "low", "info"] as Severity[]) {
      const findings = grouped[severity];
      if (!findings || findings.length === 0) continue;
      if (displayed >= maxFindings) break;

      this.addLine(`### ${SEVERITY_ICONS[severity]} ${SEVERITY_LABELS[severity]}`);
      this.addLine("");

      for (const finding of findings.slice(0, maxFindings - displayed)) {
        this.renderFindingCard(finding);
      }

      displayed += findings.length;
    }

    const total = report.findings.length;
    if (total > maxFindings) {
      this.addLine(`*… and ${total - maxFindings} more findings*`);
      this.addLine("");
    }
  }

  private renderFindingCard(finding: Finding): void {
    this.addLine(`#### ${finding.title}`);
    this.addLine("");

    const details: string[] = [];
    if (finding.package) details.push(`**Package**: \`${finding.package}\``);
    if (finding.file) {
      const loc = finding.line ? `${finding.file}:${finding.line}` : finding.file;
      details.push(`**File**: \`${loc}\``);
    }
    if (finding.category)
      details.push(`**Category**: ${CATEGORY_LABELS[finding.category] || finding.category}`);
    if (finding.ruleId) details.push(`**Rule**: \`${finding.ruleId}\``);

    if (details.length > 0) {
      this.addLine(details.join("  |  "));
      this.addLine("");
    }

    if (finding.description) {
      this.addLine(finding.description);
      this.addLine("");
    }

    if (finding.evidence && finding.evidence.length > 0) {
      this.addLine("**Evidence**");
      for (const ev of finding.evidence) {
        const loc = ev.location ? ` (\`${ev.location}\`)` : "";
        const url = ev.url ? ` — [source](${ev.url})` : "";
        this.addLine(`- [${ev.type}] ${ev.description}${loc}${url}`);
      }
      this.addLine("");
    }

    if (finding.recommendation) {
      this.addLine("**Recommended Action**");
      this.addLine(`> ${finding.recommendation}`);
      this.addLine("");
    }

    if (finding.references && finding.references.length > 0) {
      this.addLine("**References**");
      for (const ref of finding.references) {
        this.addLine(`- ${ref}`);
      }
      this.addLine("");
    }
  }

  private renderRecommendations(report: Report): void {
    const actionableFindings = report.findings
      .filter((f) => f.recommendation)
      .sort((a, b) => {
        const sevOrder = { critical: 0, high: 1, moderate: 2, low: 3, info: 4 };
        return (sevOrder[a.severity] ?? 5) - (sevOrder[b.severity] ?? 5);
      })
      .slice(0, 5);

    if (actionableFindings.length === 0) return;

    this.addLine("## Recommended Actions");
    this.addLine("");

    for (let i = 0; i < actionableFindings.length; i++) {
      const f = actionableFindings[i];
      if (!f) continue;
      const prefix = `${i + 1}.`;
      this.addLine(`${prefix} **${f.title}**${f.package ? ` (\`${f.package}\`)` : ""}`);
      this.addLine(`   ${f.recommendation}`);
      this.addLine("");
    }
  }

  private renderConclusion(report: Report): void {
    this.addLine("## Conclusion");
    this.addLine("");

    const criticalCount = report.findings.filter((f) => f.severity === "critical").length;
    const highCount = report.findings.filter((f) => f.severity === "high").length;
    const totalFindings = report.findings.length;

    if (criticalCount > 0) {
      this.addLine(
        `❌ **Changes Requested** — ${criticalCount} critical finding${criticalCount > 1 ? "s" : ""} must be resolved before merging.`,
      );
    } else if (highCount > 0) {
      this.addLine(
        `⚠️ **Investigation Needed** — ${highCount} high-severity finding${highCount > 1 ? "s" : ""} require attention.`,
      );
    } else if (totalFindings > 0) {
      this.addLine(
        `ℹ️ **Review Complete** — ${totalFindings} finding${totalFindings > 1 ? "s" : ""} identified. No blocking issues.`,
      );
    } else {
      this.addLine("✅ **Approved** — No findings detected. Safe to merge.");
    }
    this.addLine("");
  }

  private renderExecutionMetadata(report: Report): void {
    this.addLine("---");
    this.addLine("");
    this.addLine("<details>");
    this.addLine("<summary>Execution Details</summary>");
    this.addLine("");

    const meta = report.execution;
    this.addLine(`- **Qodex Version**: ${meta.version}`);
    this.addLine(`- **Mode**: ${meta.mode}`);
    if (meta.workflowRun) this.addLine(`- **Workflow Run**: ${meta.workflowRun}`);
    if (meta.commitSha) this.addLine(`- **Commit**: \`${meta.commitSha.substring(0, 8)}\``);
    if (meta.branch) this.addLine(`- **Branch**: \`${meta.branch}\``);
    if (meta.environment) this.addLine(`- **Environment**: ${meta.environment}`);
    this.addLine(
      `- **Started**: ${new Date(meta.startTime).toLocaleString("en-US", { timeZone: "UTC" })} UTC`,
    );
    this.addLine(`- **Duration**: ${(meta.durationMs / 1000).toFixed(2)}s`);
    this.addLine("");
    this.addLine("</details>");
    this.addLine("");
  }

  private renderLinks(report: Report): void {
    if (!report.links || report.links.length === 0) return;

    this.addLine("---");
    this.addLine("");
    this.addLine("## Related Links");
    this.addLine("");

    for (const link of report.links) {
      this.addLine(`- [${link.label}](${link.url})`);
    }
    this.addLine("");
  }

  private addLine(line: string): void {
    this.lines.push(line);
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

export function renderPRComment(report: Report, options?: PRCommentRendererOptions): string {
  const renderer = new PRCommentRenderer(options);
  return renderer.render(report);
}

export function getCommentMarker(): string {
  return "<!-- qodex-pr-comment -->";
}

export function extractExistingComment(body: string): string | null {
  const marker = "<!-- qodex-pr-comment -->";
  const startIdx = body.indexOf(marker);
  if (startIdx === -1) return null;
  const endIdx = body.indexOf("<!-- /qodex-pr-comment -->", startIdx);
  if (endIdx === -1) return body.substring(startIdx);
  return body.substring(startIdx, endIdx + "<!-- /qodex-pr-comment -->".length);
}
