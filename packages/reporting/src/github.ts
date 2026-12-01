// GitHub Job Summary Renderer for Qodex
// Implements Renovate-quality content organization with Graphite-inspired presentation

import type {
  Finding,
  FindingCategory,
  GitHubSummaryRendererOptions,
  Report,
  Section,
} from "./types.js";
import { categoryLabels, severityLabels, statusLabels } from "./types.js";

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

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
    this.renderDependencyUpdates(report);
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

    const label = statusLabels[report.status] || report.status;

    this.addLine(`**${label}**`);
    this.addLine("");
  }

  private renderOverviewMetrics(report: Report): void {
    if (report.summary.length === 0) return;

    this.addLine("## Overview");
    this.addLine("");

    for (const metric of report.summary) {
      const unit = metric.unit ? ` ${metric.unit}` : "";
      this.addLine(
        `- **${escapeHtml(metric.label)}**: ${escapeHtml(String(metric.value))}${escapeHtml(unit)}`,
      );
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

  private renderDependencyUpdates(report: Report): void {
    const updateFindings = report.findings.filter((f) => f.category === "update");
    if (updateFindings.length === 0) return;

    this.addLine("## Dependency Updates");
    this.addLine("");

    for (const finding of updateFindings.slice(0, this.options.maxTableRows)) {
      const pkg = escapeHtml(finding.package || "—");
      const current = this.extractVersion(finding, "current") || "—";
      const target = this.extractVersion(finding, "target") || "—";
      const change = current !== "—" && target !== "—" ? `\`${current} -> ${target}\`` : "—";
      const status = escapeHtml(finding.recommendation || "—");

      this.addLine(`- **${pkg}** (${severityLabels[finding.severity]})`);
      this.addLine(`  - Current: \`${current}\``);
      this.addLine(`  - Target: \`${target}\``);
      this.addLine(`  - Change: ${change}`);
      this.addLine(`  - Status: ${status}`);
    }

    this.addLine("");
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

      const label = categoryLabels[category as FindingCategory] || this.formatCategory(category);

      this.addLine(`### ${label}`);
      this.addLine("");
      for (const finding of findings.slice(0, this.options.maxTableRows)) {
        this.addLine(`- **${severityLabels[finding.severity]}**: ${escapeHtml(finding.title)}`);
        if (finding.package) this.addLine(`  - Package: \`${escapeHtml(finding.package)}\``);
        if (finding.description) this.addLine(`  - ${escapeHtml(finding.description)}`);
      }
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

    this.addLine("## Warnings");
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

    this.addLine("## Notes");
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

    this.addLine("## Recommendations");
    this.addLine("");

    for (let i = 0; i < actionableFindings.length; i++) {
      const f = actionableFindings[i];
      if (!f) continue;
      this.addLine(
        `${i + 1}. **${severityLabels[f.severity]}**: ${escapeHtml(f.title)}${f.package ? ` (\`${escapeHtml(f.package)}\`)` : ""}`,
      );
      this.addLine(`   ${escapeHtml(f.recommendation ?? "")}`);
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
    this.addLine(`- **Qodex Version**: ${meta.version}`);
    this.addLine(`- **Mode**: ${meta.mode}`);

    if (meta.workflowRun) {
      this.addLine(`- **Workflow Run**: ${meta.workflowRun}`);
    }
    if (meta.commitSha) {
      this.addLine(`- **Commit**: \`${meta.commitSha.substring(0, 8)}\``);
    }
    if (meta.branch) {
      this.addLine(`- **Branch**: \`${meta.branch}\``);
    }
    if (meta.environment) {
      this.addLine(`- **Environment**: ${meta.environment}`);
    }
    this.addLine(
      `- **Started**: ${new Date(meta.startTime).toLocaleString("en-US", {
        timeZone: "UTC",
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
      })} UTC`,
    );
    this.addLine(`- **Duration**: ${(meta.durationMs / 1000).toFixed(2)}s`);

    this.addLine("");
    this.addLine("</details>");
    this.addLine("");
  }

  private renderLinks(report: Report): void {
    if (!report.links || report.links.length === 0) return;

    this.addLine("## Links");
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
}

export function renderGitHubSummary(
  report: Report,
  options?: GitHubSummaryRendererOptions,
): string {
  const renderer = new GitHubSummaryRenderer(options);
  return renderer.render(report);
}
