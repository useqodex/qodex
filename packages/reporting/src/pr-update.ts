// Dependency Update PR Renderer for Qodex
// Implements Renovate-style PR body structure with Graphite-inspired presentation

import type {
  DependencyChangelog,
  DependencyConfiguration,
  DependencyControl,
  DependencyFooter,
  DependencyNote,
  DependencyPendingStatus,
  DependencyUpdatePRData,
  DependencyUpdateRow,
  DependencyWarning,
  GitHubRenderContext,
} from "./types.js";
import { DEPENDENCY_TYPE_BADGES, SEVERITY_BADGES, UPDATE_TYPE_BADGES } from "./types.js";

export interface PRUpdateRendererOptions {
  maxTableRows?: number;
  includeQodexFields?: boolean;
  githubContext?: GitHubRenderContext | undefined;
}

interface PRUpdateRendererOptionsInternal {
  maxTableRows: number;
  includeQodexFields: boolean;
  githubContext: GitHubRenderContext | undefined;
}

export class PRUpdateRenderer {
  private options: PRUpdateRendererOptionsInternal;
  private lines: string[] = [];

  constructor(options: PRUpdateRendererOptions = {}) {
    this.options = {
      maxTableRows: options.maxTableRows ?? 50,
      includeQodexFields: options.includeQodexFields ?? true,
      githubContext: options.githubContext,
    };
  }

  render(data: DependencyUpdatePRData): string {
    this.lines = [];

    this.renderHeader(data.header);
    this.renderDependencyTable(data.dependencies);
    this.renderWarnings(data.warnings);
    this.renderNotes(data.notes);
    this.renderChangelogs(data.changelogs);
    this.renderConfiguration(data.configuration);
    this.renderControls(data.controls);
    this.renderFooter(data.footer);

    return this.lines.join("\n");
  }

  private renderHeader(header: DependencyUpdatePRData["header"]): void {
    const modeIcon = header.mode === "execute" ? "🚀" : "📋";
    const modeLabel = header.mode === "execute" ? "Execution" : "Plan (Dry Run)";

    this.addLine(`# ${modeIcon} Qodex Dependency Updates — ${modeLabel}`);
    this.addLine("");

    const meta: string[] = [
      `**Strategy:** \`${header.strategy}\``,
      `**Base Branch:** \`${header.baseBranch}\``,
      `**Head Branch:** \`${header.headBranch}\``,
    ];

    if (header.prNumber) {
      meta.push(`**PR:** #${header.prNumber}`);
    }
    if (header.workflowRun) {
      meta.push(`**Workflow:** ${header.workflowRun}`);
    }
    if (header.commitSha) {
      meta.push(`**Commit:** \`${header.commitSha.substring(0, 8)}\``);
    }

    this.addLine(meta.join("  |  "));
    this.addLine("");
    this.addLine("---");
    this.addLine("");
  }

  private renderDependencyTable(dependencies: DependencyUpdateRow[]): void {
    if (dependencies.length === 0) {
      this.addLine("## Dependency Updates");
      this.addLine("");
      this.addLine("No dependency updates available.");
      this.addLine("");
      return;
    }

    this.addLine("## Dependency Updates");
    this.addLine("");

    // Table header
    const headers = ["Package", "Type", "Update", "Current", "Target", "Change", "Pending"];

    if (this.options.includeQodexFields) {
      headers.push("Risk", "Compat", "Security");
    }

    this.addLine(`| ${headers.join(" | ")} |`);
    this.addLine(`| ${headers.map(() => "---").join(" | ")} |`);

    const displayDeps = dependencies.slice(0, this.options.maxTableRows);

    for (const dep of displayDeps) {
      const row = this.formatDependencyRow(dep);
      this.addLine(row);
    }

    if (dependencies.length > this.options.maxTableRows) {
      const remaining = dependencies.length - this.options.maxTableRows;
      this.addLine(`| *… and ${remaining} more updates* | | | | | | |`);
    }

    this.addLine("");
  }

  private formatDependencyRow(dep: DependencyUpdateRow): string {
    const pkgLink = dep.package; // Could link to registry
    const typeBadge = DEPENDENCY_TYPE_BADGES[dep.type] || `\`${dep.type}\``;
    const updateBadge = UPDATE_TYPE_BADGES[dep.updateType] || `\`${dep.updateType}\``;

    const currentVersion = `\`${dep.currentVersion}\``;
    const targetVersion = `\`${dep.targetVersion}\``;
    const change = `\`${dep.change}\``;

    const pendingLabel = this.formatPendingStatus(dep.pending);
    const pendingBadge = this.getPendingBadge(dep.pending);

    const cells = [
      pkgLink,
      typeBadge,
      updateBadge,
      currentVersion,
      targetVersion,
      change,
      `${pendingBadge} ${pendingLabel}`,
    ];

    if (this.options.includeQodexFields && dep.qodex) {
      const riskBadge = dep.qodex.riskAssessment
        ? SEVERITY_BADGES[dep.qodex.riskAssessment.level]
        : "`—`";
      const compatBadge = dep.qodex.compatibility
        ? dep.qodex.compatibility.status === "compatible"
          ? "`✅ Compatible`"
          : dep.qodex.compatibility.status === "breaking"
            ? "`⚠️ Breaking`"
            : "`❓ Unknown`"
        : "`—`";
      const securityBadge = dep.qodex.securityStatus
        ? dep.qodex.securityStatus.vulnerable
          ? "`🔓 Vulnerable`"
          : "`🔒 Secure`"
        : "`—`";

      cells.push(riskBadge, compatBadge, securityBadge);
    }

    return `| ${cells.join(" | ")} |`;
  }

  private formatPendingStatus(status: DependencyPendingStatus): string {
    const labels: Record<DependencyPendingStatus, string> = {
      "awaiting-approval": "Awaiting Approval",
      scheduled: "Scheduled",
      "rate-limited": "Rate Limited",
      "group-size-not-met": "Group Size Not Met",
      errored: "Errored",
      "pr-creation-approval": "PR Creation Approval",
      "pending-checks": "Pending Checks",
      "pending-automerge": "Pending Automerge",
      ready: "Ready",
    };
    return labels[status] || status;
  }

  private getPendingBadge(status: DependencyPendingStatus): string {
    const badges: Record<DependencyPendingStatus, string> = {
      "awaiting-approval": "⏳",
      scheduled: "📅",
      "rate-limited": "🚦",
      "group-size-not-met": "👥",
      errored: "❌",
      "pr-creation-approval": "✋",
      "pending-checks": "⏳",
      "pending-automerge": "🤖",
      ready: "✅",
    };
    return badges[status] || "❓";
  }

  private renderWarnings(warnings: DependencyWarning[]): void {
    if (warnings.length === 0) return;

    this.addLine("## ⚠️ Warnings");
    this.addLine("");

    for (const warning of warnings) {
      const icon = this.getWarningIcon(warning.type);
      this.addLine(`> **${icon} ${warning.title}**`);
      this.addLine(">");
      this.addLine(`> ${warning.description}`);

      if (warning.packages && warning.packages.length > 0) {
        this.addLine(">");
        this.addLine(
          `> **Affected packages:** ${warning.packages.map((p) => `\`${p}\``).join(", ")}`,
        );
      }

      if (warning.action && warning.actionUrl) {
        this.addLine(">");
        this.addLine(`> [${warning.action}](${warning.actionUrl})`);
      }

      this.addLine("");
    }

    this.addLine("---");
    this.addLine("");
  }

  private getWarningIcon(type: DependencyWarning["type"]): string {
    const icons: Record<DependencyWarning["type"], string> = {
      deprecation: "📦",
      abandonment: "🪦",
      vulnerability: "🔓",
      "config-migration": "🔧",
      other: "⚠️",
    };
    return icons[type] || "⚠️";
  }

  private renderNotes(notes: DependencyNote[]): void {
    if (notes.length === 0) return;

    this.addLine("## ℹ️ Notes");
    this.addLine("");

    for (const note of notes) {
      const icon = this.getNoteIcon(note.type);
      this.addLine(`> **${icon} ${note.title}**`);
      this.addLine(">");
      this.addLine(`> ${note.description}`);
      this.addLine("");
    }

    this.addLine("---");
    this.addLine("");
  }

  private getNoteIcon(type: DependencyNote["type"]): string {
    const icons: Record<DependencyNote["type"], string> = {
      configuration: "⚙️",
      scheduling: "📅",
      grouping: "👥",
      approval: "✋",
      other: "ℹ️",
    };
    return icons[type] || "ℹ️";
  }

  private renderChangelogs(changelogs: DependencyChangelog[]): void {
    if (changelogs.length === 0) return;

    this.addLine("## 📋 Changelogs");
    this.addLine("");

    for (const changelog of changelogs) {
      const title = changelog.url
        ? `[\`${changelog.package}\` v${changelog.version}](${changelog.url})`
        : `\`${changelog.package}\` v${changelog.version}`;

      this.addLine(`<details>`);
      this.addLine(`<summary>${title}</summary>`);
      this.addLine("");

      for (const entry of changelog.changes) {
        const typeIcon = this.getChangelogTypeIcon(entry.type);
        this.addLine(`### ${typeIcon} ${entry.version}${entry.date ? ` (${entry.date})` : ""}`);
        this.addLine("");

        for (const change of entry.changes) {
          this.addLine(`- ${change}`);
        }
        this.addLine("");
      }

      if (changelog.truncated) {
        this.addLine("*Changelog truncated. See source for full history.*");
        this.addLine("");
      }

      this.addLine("</details>");
      this.addLine("");
    }

    this.addLine("---");
    this.addLine("");
  }

  private getChangelogTypeIcon(type: string): string {
    const icons: Record<string, string> = {
      feature: "✨",
      fix: "🐛",
      breaking: "⚠️",
      security: "🔒",
      docs: "📚",
      other: "📝",
    };
    return icons[type] || "📝";
  }

  private renderConfiguration(config: DependencyConfiguration): void {
    this.addLine("## ⚙️ Configuration");
    this.addLine("");

    if (config.updateRules.length > 0) {
      this.addLine("### Update Rules");
      this.addLine("");
      this.addLine("| Pattern | Rule | Value |");
      this.addLine("|---|---|---|");
      for (const rule of config.updateRules) {
        this.addLine(`| \`${rule.pattern}\` | \`${rule.rule}\` | \`${rule.value}\` |`);
      }
      this.addLine("");
    }

    if (config.groupRules.length > 0) {
      this.addLine("### Group Rules");
      this.addLine("");
      this.addLine("| Group | Pattern | Min Size |");
      this.addLine("|---|---|---:|");
      for (const rule of config.groupRules) {
        this.addLine(`| ${rule.name} | \`${rule.pattern}\` | ${rule.minSize ?? "—"} |`);
      }
      this.addLine("");
    }

    if (config.schedule) {
      this.addLine("### Schedule");
      this.addLine("");
      this.addLine(`\`${config.schedule}\``);
      this.addLine("");
    }

    if (config.approvalRules.length > 0) {
      this.addLine("### Approval Rules");
      this.addLine("");
      this.addLine("| Pattern | Approval Required | Reason |");
      this.addLine("|---|---:|---|");
      for (const rule of config.approvalRules) {
        this.addLine(
          `| \`${rule.pattern}\` | ${rule.required ? "Yes" : "No"} | ${rule.reason ?? "—"} |`,
        );
      }
      this.addLine("");
    }

    this.addLine("---");
    this.addLine("");
  }

  private renderControls(controls: DependencyControl[]): void {
    const enabledControls = controls.filter((c) => c.enabled);
    if (enabledControls.length === 0) return;

    this.addLine("## 🎮 Controls");
    this.addLine("");

    this.addLine(
      "> **Note:** These controls require the Qodex Dependency Dashboard to be enabled. Check the dashboard issue for interactive controls.",
    );
    this.addLine("");

    for (const control of enabledControls) {
      const confirmText = control.requiresConfirmation ? " (requires confirmation)" : "";
      const packagesText =
        control.packages && control.packages.length > 0
          ? ` for ${control.packages.map((p) => `\`${p}\``).join(", ")}`
          : "";
      this.addLine(`- [ ] **${control.label}**${packagesText}${confirmText}`);
      this.addLine(`  - Action: \`${control.type}\`${control.id ? ` (id: ${control.id})` : ""}`);
      this.addLine("");
    }

    this.addLine("---");
    this.addLine("");
  }

  private renderFooter(footer: DependencyFooter): void {
    this.addLine("## 🔗 Links");
    this.addLine("");

    for (const link of footer.links) {
      this.addLine(`- [${link.label}](${link.url})`);
    }

    this.addLine("");
    this.addLine("---");
    this.addLine("");
    this.addLine(`*Generated by ${footer.generatedBy} v${footer.version} at ${footer.timestamp}*`);

    if (footer.workflowRunUrl) {
      this.addLine(`*Workflow: [${footer.workflowRunUrl}](${footer.workflowRunUrl})*`);
    }
    if (footer.commitUrl) {
      this.addLine(`*Commit: [${footer.commitUrl}](${footer.commitUrl})*`);
    }
  }

  private addLine(line: string): void {
    this.lines.push(line);
  }
}

export function renderPRUpdate(
  data: DependencyUpdatePRData,
  options?: PRUpdateRendererOptions,
): string {
  const renderer = new PRUpdateRenderer(options);
  return renderer.render(data);
}
