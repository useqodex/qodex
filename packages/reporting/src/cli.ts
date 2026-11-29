// Professional CLI Renderer for Qodex
// Consistent with GitHub output design language.

import type { Finding, FindingCategory, Metric, Report, Severity, Status } from "./types.js";
import { CATEGORY_LABELS, SEVERITY_LABELS, STATUS_LABELS } from "./types.js";

export interface CLIRendererOptions {
  useColor?: boolean;
  maxFindings?: number;
  maxTableRows?: number;
  verbose?: boolean;
}

const COLORS = {
  reset: "\x1b[0m",
  bold: "\x1b[1m",
  dim: "\x1b[2m",
  red: "\x1b[31m",
  green: "\x1b[32m",
  yellow: "\x1b[33m",
  blue: "\x1b[34m",
  magenta: "\x1b[35m",
  cyan: "\x1b[36m",
  gray: "\x1b[90m",
  orange: "\x1b[38;5;208m",
};

const SEVERITY_CLI_COLORS: Record<Severity, keyof typeof COLORS> = {
  critical: "red",
  high: "orange",
  moderate: "yellow",
  low: "green",
  info: "blue",
};

const STATUS_CLI_COLORS: Record<Status, keyof typeof COLORS> = {
  passed: "green",
  "passed-with-warnings": "yellow",
  failed: "red",
  cancelled: "gray",
  partial: "cyan",
  skipped: "gray",
  "not-applicable": "gray",
};

const STATUS_CLI_ICONS: Record<Status, string> = {
  passed: "✓",
  "passed-with-warnings": "⚠",
  failed: "✗",
  cancelled: "⏹",
  partial: "◐",
  skipped: "⏭",
  "not-applicable": "➖",
};

export class CLIRenderer {
  private options: CLIRendererOptions;
  private lines: string[] = [];

  constructor(options: CLIRendererOptions = {}) {
    this.options = {
      useColor: options.useColor ?? true,
      maxFindings: options.maxFindings ?? 20,
      maxTableRows: options.maxTableRows ?? 50,
      verbose: options.verbose ?? false,
    };
  }

  render(report: Report): string {
    this.lines = [];
    this.renderTitle(report);
    this.renderStatus(report);
    this.renderSummaryTable(report);
    this.renderSections(report);
    this.renderFindings(report);
    if (this.options.verbose) {
      this.renderExecutionMetadata(report);
    }
    return this.lines.join("\n");
  }

  private renderTitle(report: Report): void {
    this.addLine("");
    this.addLine(this.colorize("bold", report.title));
    if (report.subtitle) {
      this.addLine(this.colorize("dim", report.subtitle));
    }
    this.addLine("");
  }

  private renderStatus(report: Report): void {
    const icon = STATUS_CLI_ICONS[report.status] || "?";
    const color = STATUS_CLI_COLORS[report.status] || "reset";
    const label = STATUS_LABELS[report.status] || report.status;

    this.addLine(`${this.colorize(color, icon)} ${this.colorize("bold", label)}`);
    this.addLine("");
  }

  private renderSummaryTable(report: Report): void {
    if (report.summary.length === 0) return;

    this.addLine(this.colorize("bold", "Analysis Overview"));
    this.addLine("");

    const maxLabelWidth = Math.max(...report.summary.map((m: Metric) => m.label.length), 20);

    for (const metric of report.summary) {
      const label = metric.label.padEnd(maxLabelWidth);
      const value = String(metric.value);
      const unit = metric.unit ? ` ${metric.unit}` : "";
      this.addLine(`  ${this.colorize("dim", label)}  ${this.colorize("bold", value)}${unit}`);
    }
    this.addLine("");
  }

  private renderSections(report: Report): void {
    for (const section of report.sections) {
      this.addLine(this.colorize("bold", section.heading));
      this.addLine("");
      this.addLine(section.content);
      this.addLine("");
    }
  }

  private renderFindings(report: Report): void {
    if (report.findings.length === 0) {
      this.addLine(this.colorize("bold", "Findings"));
      this.addLine("");
      this.addLine(this.colorize("green", "  No findings detected."));
      this.addLine("");
      return;
    }

    this.addLine(this.colorize("bold", "Findings"));
    this.addLine("");

    const grouped = this.groupFindingsByCategory(report.findings);
    let displayed = 0;
    const maxFindings = this.options.maxFindings ?? 20;

    for (const [category, findings] of Object.entries(grouped)) {
      if (displayed >= maxFindings) break;

      this.addLine(
        `  ${this.colorize("cyan", CATEGORY_LABELS[category as FindingCategory] || this.formatCategory(category))}`,
      );
      this.addLine("");

      for (const finding of findings.slice(0, maxFindings - displayed)) {
        this.renderFinding(finding);
      }

      displayed += findings.length;
    }

    const total = report.findings.length;
    if (total > maxFindings) {
      this.addLine(`  ${this.colorize("dim", `… and ${total - maxFindings} more findings`)}`);
      this.addLine("");
    }
  }

  private renderFinding(finding: Finding): void {
    const severityColor = SEVERITY_CLI_COLORS[finding.severity] || "reset";
    const severityLabel = SEVERITY_LABELS[finding.severity].toUpperCase();

    this.addLine(
      `    ${this.colorize(severityColor, `▸ ${severityLabel}`)} ${this.colorize("bold", finding.title)}`,
    );

    if (finding.package) {
      this.addLine(`      ${this.colorize("dim", "Package:")} ${finding.package}`);
    }
    if (finding.file) {
      const location = finding.line ? `${finding.file}:${finding.line}` : finding.file;
      this.addLine(`      ${this.colorize("dim", "File:")} ${location}`);
    }
    if (finding.description) {
      this.addLine(`      ${this.colorize("dim", "Details:")} ${finding.description}`);
    }
    if (finding.recommendation) {
      this.addLine(`      ${this.colorize("green", "→")} ${finding.recommendation}`);
    }
    if (finding.evidence && finding.evidence.length > 0) {
      for (const evidence of finding.evidence) {
        this.addLine(
          `      ${this.colorize("dim", "Evidence:")} [${evidence.type}] ${evidence.description}`,
        );
      }
    }
    this.addLine("");
  }

  private renderExecutionMetadata(report: Report): void {
    this.addLine(this.colorize("dim", "─".repeat(50)));
    this.addLine("");
    this.addLine(this.colorize("bold", "Execution Details"));
    this.addLine("");

    const meta = report.execution;
    const details: Array<[string, string]> = [
      ["Version", meta.version],
      ["Mode", meta.mode],
    ];

    if (meta.workflowRun) details.push(["Workflow", meta.workflowRun]);
    if (meta.commitSha) details.push(["Commit", meta.commitSha.substring(0, 8)]);
    if (meta.branch) details.push(["Branch", meta.branch]);
    if (meta.environment) details.push(["Environment", meta.environment]);
    details.push([
      "Started",
      `${new Date(meta.startTime).toLocaleString("en-US", { timeZone: "UTC" })} UTC`,
    ]);
    details.push(["Duration", `${(meta.durationMs / 1000).toFixed(2)}s`]);

    const maxLabelWidth = Math.max(...details.map(([l]) => l.length));
    for (const [label, value] of details) {
      this.addLine(`  ${this.colorize("dim", label.padEnd(maxLabelWidth))}  ${value}`);
    }
    this.addLine("");
    this.addLine(this.colorize("dim", `Generated by Qodex v${meta.version}`));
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

  private colorize(color: keyof typeof COLORS, text: string): string {
    if (!this.options.useColor) return text;
    return `${COLORS[color]}${text}${COLORS.reset}`;
  }
}

export function renderCLI(report: Report, options?: CLIRendererOptions): string {
  const renderer = new CLIRenderer(options);
  return renderer.render(report);
}
