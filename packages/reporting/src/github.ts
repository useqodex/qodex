// GitHub Job Summary Renderer for Qodex
// Implements Renovate-quality content organization with Graphite-inspired presentation

import type {
  Finding,
  FindingCategory,
  GitHubSummaryRendererOptions,
  Report,
  Section,
  Status,
} from "./types.js";
import {
  CATEGORY_ICONS,
  CATEGORY_LABELS,
  SEVERITY_BADGES,
  SEVERITY_ICONS,
  SEVERITY_LABELS,
  STATUS_ICONS,
  STATUS_LABELS,
} from "./types.js";

export class GitHubSummaryRenderer {
  private options: Required<GitHubSummaryRendererOptions>;
  private lines: string[] = [];

  constructor(options: GitHubSummaryRendererOptions = {}) {
    this.options = {
      maxFindings: options.maxFindings ?? 20,
      maxTableRows: options.maxTableRows ?? 50,
      includeExecutionMetadata: options.includeExecutionMetadata ?? true,
      githubContext: options.githubContext,
    };
  }

  render(report: Report): string {
    this.lines = [];
    this.renderHeader(report);
    this.renderStatus(report);
    this.renderOverviewMetrics(report);
    this.renderAnalysisStages(report);
    this.renderDependencyTable(report);
    this.renderFindings(report);
    this.renderWarnings(report);
    this.renderNotes(report);
    this.renderRecommendations(report);
    if (this.options.includeExecutionMetadata) {
      this.renderExecutionMetadata(report);
    }
    this.renderLinks(report);
    return this.lines.join("\n");
  }

  private renderHeader(report: Report): void {
    this.addLine(`# ${report.title}`);
    if (report.subtitle) {
      this.addLine(`> ${report.subtitle}`);
      this.addLine("");
    }
    this.addLine("");

    // Metadata badges
    const meta: string[] = [];
    if (this.options.githubContext?.repository) {
      meta.push(`**Repository:** \`${this.options.githubContext.repository}\``);
    }
    if (this.options.githubContext?.workflowRun) {
      meta.push(`**Workflow Run:** ${this.options.githubContext.workflowRun}`);
    }
    if (this.options.githubContext?.commitSha) {
      meta.push(`**Commit:** \`${this.options.githubContext.commitSha.substring(0, 8)}\``);
    }
    if (this.options.githubContext?.prNumber) {
      meta.push(`**PR:** #${this.options.githubContext.prNumber}`);
    }

    if (meta.length > 0) {
      this.addLine(meta.join("  |  "));
      this.addLine("");
    }
  }

  private renderStatus(report: Report): void {
    this.addLine("## Result");
    this.addLine("");

    const icon = STATUS_ICONS[report.status] || "";
    const label = STATUS_LABELS[report.status] || report.status;
    const badge = this.getStatusBadge(report.status);

    this.addLine(`**${badge} ${icon} ${label}**`);
    this.addLine("");
  }

  private getStatusBadge(status: Status): string {
    const badges: Record<Status, string> = {
      passed: "`✅ Passed`",
      "passed-with-warnings": "`⚠️ Passed with Warnings`",
      failed: "`❌ Failed`",
      cancelled: "`⏹️ Cancelled`",
      partial: "`🔶 Partial Results`",
      skipped: "`⏭️ Skipped`",
      "not-applicable": "`➖ Not Applicable`",
    };
    return badges[status] || `\`${status}\``;
  }

  private renderOverviewMetrics(report: Report): void {
    if (report.summary.length === 0) return;

    this.addLine("## Overview");
    this.addLine("");

    this.addLine("| Metric | Value |");
    this.addLine("|---|---:|");
    for (const metric of report.summary) {
      const value = this.escapePipe(String(metric.value));
      const unit = metric.unit ? ` ${metric.unit}` : "";
      this.addLine(`| ${this.escapePipe(metric.label)} | ${value}${unit} |`);
    }
    this.addLine("");
  }

  private renderAnalysisStages(report: Report): void {
    const stageSections = report.sections.filter(
      (s) =>
        s.heading.toLowerCase().includes("discover") ||
        s.heading.toLowerCase().includes("analy") ||
        s.heading.toLowerCase().includes("plan") ||
        s.heading.toLowerCase().includes("execut") ||
        s.heading.toLowerCase().includes("stage"),
    );

    if (stageSections.length === 0 && report.sections.length > 0) {
      // Show first few sections as stages
      for (const section of report.sections.slice(0, 3)) {
        this.renderSection(section);
      }
      return;
    }

    for (const section of stageSections) {
      this.renderSection(section);
    }
  }

  private renderDependencyTable(report: Report): void {
    // Extract update-type findings for a Renovate-style table
    const updateFindings = report.findings.filter((f) => f.category === "update");
    if (updateFindings.length === 0) return;

    this.addLine("## Dependency Updates");
    this.addLine("");

    this.addLine("| Package | Type | Update | Current | Target | Change | Status |");
    this.addLine("|---|---|---|---|---|---|---|");

    for (const finding of updateFindings.slice(0, this.options.maxTableRows)) {
      const pkg = finding.package || "—";
      const _updateType = this.extractUpdateType(finding);
      const current = this.extractVersion(finding, "current") || "—";
      const target = this.extractVersion(finding, "target") || "—";
      const change = current !== "—" && target !== "—" ? `\`${current} → ${target}\`` : "—";
      const status = finding.recommendation || "—";

      this.addLine(
        `| ${pkg} | \`${finding.category}\` | ${SEVERITY_BADGES[finding.severity] || finding.severity} | \`${current}\` | \`${target}\` | ${change} | ${status} |`,
      );
    }

    this.addLine("");
  }

  private extractUpdateType(finding: Finding): string {
    // Try to extract from title or description
    const title = finding.title.toLowerCase();
    if (title.includes("major")) return "major";
    if (title.includes("minor")) return "minor";
    if (title.includes("patch")) return "patch";
    if (title.includes("security")) return "security";
    return "update";
  }

  private extractVersion(finding: Finding, which: "current" | "target"): string | null {
    // Try to extract version from title like "package: 1.0.0 → 2.0.0"
    const match = finding.title.match(/[\d.]+/g);
    if (!match || match.length === 0) return null;
    return which === "current" ? (match[0] ?? null) : (match[match.length - 1] ?? null);
  }

  private renderFindings(report: Report): void {
    const nonUpdateFindings = report.findings.filter((f) => f.category !== "update");
    if (nonUpdateFindings.length === 0) return;

    this.addLine("## Findings");
    this.addLine("");

    const grouped = this.groupFindingsByCategory(nonUpdateFindings);
    let displayed = 0;

    for (const [category, findings] of Object.entries(grouped)) {
      if (displayed >= this.options.maxFindings) break;

      const icon = CATEGORY_ICONS[category as FindingCategory] || "📋";
      const label = CATEGORY_LABELS[category as FindingCategory] || this.formatCategory(category);

      this.addLine(`### ${icon} ${label}`);
      this.addLine("");

      const table = this.createFindingsTable(findings);
      this.addTableFromData(table.columns, table.rows);
      this.addLine("");

      displayed += findings.length;
    }

    const total = nonUpdateFindings.length;
    if (total > this.options.maxFindings) {
      this.addLine(`*… and ${total - this.options.maxFindings} more findings*`);
      this.addLine("");
    }
  }

  private renderWarnings(report: Report): void {
    const warningSections = report.sections.filter((s) => s.heading.toLowerCase().includes("warn"));

    if (warningSections.length === 0) return;

    this.addLine("## ⚠️ Warnings");
    this.addLine("");

    for (const section of warningSections) {
      this.addLine(`> **${section.heading}**`);
      this.addLine(">");
      for (const line of section.content.split("\n")) {
        this.addLine(`> ${line}`);
      }
      this.addLine("");
    }
  }

  private renderNotes(report: Report): void {
    const noteSections = report.sections.filter(
      (s) => s.heading.toLowerCase().includes("note") || s.heading.toLowerCase().includes("info"),
    );

    if (noteSections.length === 0) return;

    this.addLine("## ℹ️ Notes");
    this.addLine("");

    for (const section of noteSections) {
      this.addLine(`> **${section.heading}**`);
      this.addLine(">");
      for (const line of section.content.split("\n")) {
        this.addLine(`> ${line}`);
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
      .slice(0, 10);

    if (actionableFindings.length === 0) return;

    this.addLine("## 💡 Recommendations");
    this.addLine("");

    for (let i = 0; i < actionableFindings.length; i++) {
      const f = actionableFindings[i];
      if (!f) continue;
      const severityIcon = SEVERITY_ICONS[f.severity] || "";
      this.addLine(
        `${i + 1}. ${severityIcon} **${f.title}**${f.package ? ` (\`${f.package}\`)` : ""}`,
      );
      this.addLine(`   ${f.recommendation}`);
      this.addLine("");
    }
  }

  private renderExecutionMetadata(report: Report): void {
    this.addLine("---");
    this.addLine("");
    this.addLine("<details>");
    this.addLine("<summary>Execution Details</summary>");
    this.addLine("");

    const meta = report.execution;
    this.addLine("| Metric | Value |");
    this.addLine("|---|---:|");
    this.addLine(`| Qodex Version | ${meta.version} |`);
    this.addLine(`| Mode | ${meta.mode} |`);

    if (meta.workflowRun) {
      this.addLine(`| Workflow Run | ${meta.workflowRun} |`);
    }
    if (meta.commitSha) {
      this.addLine(`| Commit | \`${meta.commitSha.substring(0, 8)}\` |`);
    }
    if (meta.branch) {
      this.addLine(`| Branch | \`${meta.branch}\` |`);
    }
    if (meta.environment) {
      this.addLine(`| Environment | ${meta.environment} |`);
    }
    this.addLine(
      `| Started | ${new Date(meta.startTime).toLocaleString("en-US", {
        timeZone: "UTC",
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })} UTC |`,
    );
    this.addLine(`| Duration | ${(meta.durationMs / 1000).toFixed(2)}s |`);

    this.addLine("");
    this.addLine("</details>");
    this.addLine("");
  }

  private renderLinks(report: Report): void {
    if (!report.links || report.links.length === 0) return;

    this.addLine("## 🔗 Links");
    this.addLine("");

    for (const link of report.links) {
      this.addLine(`- [${link.label}](${link.url})`);
    }
    this.addLine("");
  }

  private renderSection(section: Section): void {
    const headingPrefix = "#".repeat(section.level);
    this.addLine(`${headingPrefix} ${section.heading}`);
    this.addLine("");
    this.addLine(section.content);
    this.addLine("");
  }

  private addLine(line: string): void {
    this.lines.push(line);
  }

  private addTableFromData(
    columns: { header: string; align?: "left" | "center" | "right" }[],
    rows: (string | number)[][],
  ): void {
    if (rows.length === 0) return;

    const headerRow = `| ${columns.map((c) => this.escapePipe(c.header)).join(" | ")} |`;
    const separatorRow =
      "| " +
      columns
        .map((c) => {
          const align = c.align || "left";
          return align === "right" ? "---:" : align === "center" ? ":---:" : "---";
        })
        .join(" | ") +
      " |";

    this.addLine(headerRow);
    this.addLine(separatorRow);

    for (const row of rows.slice(0, this.options.maxTableRows)) {
      const rowData = row.map((cell) => this.escapePipe(String(cell))).join(" | ");
      this.addLine(`| ${rowData} |`);
    }
  }

  private createFindingsTable(findings: Finding[]): {
    columns: { header: string; align?: "left" | "center" | "right" }[];
    rows: (string | number)[][];
  } {
    const columns: { header: string; align?: "left" | "center" | "right" }[] = [
      { header: "Package", align: "left" },
      { header: "Severity", align: "center" },
      { header: "Category", align: "center" },
      { header: "Title", align: "left" },
    ];

    const rows = findings.map((f) => [
      f.package || "—",
      `${SEVERITY_ICONS[f.severity] || ""} ${SEVERITY_LABELS[f.severity]}`,
      CATEGORY_LABELS[f.category] || f.category,
      this.truncate(f.title, 80),
    ]);

    return { columns, rows };
  }

  private groupFindingsByCategory(findings: Finding[]): Record<string, Finding[]> {
    const grouped: Record<string, Finding[]> = {};
    for (const finding of findings) {
      const category = finding.category || "general";
      if (!grouped[category]) grouped[category] = [];
      grouped[category].push(finding);
    }
    return grouped;
  }

  private formatCategory(category: string): string {
    return category.charAt(0).toUpperCase() + category.slice(1).replace(/-/g, " ");
  }

  private truncate(text: string, maxLength: number): string {
    if (text.length <= maxLength) return text;
    return `${text.substring(0, maxLength - 1)}…`;
  }

  private escapePipe(text: string): string {
    return text.replace(/\|/g, "\\|");
  }
}

export function renderGitHubSummary(
  report: Report,
  options?: GitHubSummaryRendererOptions,
): string {
  const renderer = new GitHubSummaryRenderer(options);
  return renderer.render(report);
}
