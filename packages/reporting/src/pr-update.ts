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
import { dependencyTypeLabels, severityLabels, updateTypeLabels } from "./types.js";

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
    this.renderDependencyList(data.dependencies);
    this.renderWarnings(data.warnings);
    this.renderNotes(data.notes);
    this.renderChangelogs(data.changelogs);
    this.renderConfiguration(data.configuration);
    this.renderControls(data.controls);
    this.renderFooter(data.footer);

    return this.lines.join("\n");
  }

  private renderHeader(header: DependencyUpdatePRData["header"]): void {
    const modeLabel = header.mode === "execute" ? "Execution" : "Plan (Dry Run)";

    this.addLine(`# Qodex Dependency Updates — ${modeLabel}`);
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

  private renderDependencyList(dependencies: DependencyUpdateRow[]): void {
    if (dependencies.length === 0) {
      this.addLine("## Dependency Updates");
      this.addLine("");
      this.addLine("No dependency updates available.");
      this.addLine("");
      return;
    }

    this.addLine("## Dependency Updates");
    this.addLine("");

    const displayDeps = dependencies.slice(0, this.options.maxTableRows);

    for (const dep of displayDeps) {
      const row = this.formatDependencyRow(dep);
      this.addLine(row);
    }

    if (dependencies.length > this.options.maxTableRows) {
      const remaining = dependencies.length - this.options.maxTableRows;
      this.addLine(`- ${remaining} more updates not shown.`);
    }

    this.addLine("");
  }

  private formatDependencyRow(dep: DependencyUpdateRow): string {
    const lines = [
      `- **${dep.package}**`,
      `  - Type: ${dependencyTypeLabels[dep.type] || dep.type}`,
      `  - Update: ${updateTypeLabels[dep.updateType] || dep.updateType}`,
      `  - Version: \`${dep.currentVersion}\` -> \`${dep.targetVersion}\``,
      `  - Change: \`${dep.change}\``,
    ];
    const pendingLabel = this.formatPendingStatus(dep.pending);
    lines.push(`  - Status: ${pendingLabel}`);

    if (this.options.includeQodexFields && dep.qodex) {
      if (dep.qodex.riskAssessment) {
        lines.push(`  - Risk: ${severityLabels[dep.qodex.riskAssessment.level]}`);
      }
      if (dep.qodex.compatibility) {
        lines.push(`  - Compatibility: ${dep.qodex.compatibility.status}`);
      }
      if (dep.qodex.securityStatus) {
        lines.push(
          `  - Security: ${dep.qodex.securityStatus.vulnerable ? "Vulnerable" : "Secure"}`,
        );
      }
    }

    return lines.join("\n");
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

  private renderWarnings(warnings: DependencyWarning[]): void {
    if (warnings.length === 0) return;

    this.addLine("## Warnings");
    this.addLine("");

    for (const warning of warnings) {
      this.addLine(`> **${warning.title}**`);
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

  private renderNotes(notes: DependencyNote[]): void {
    if (notes.length === 0) return;

    this.addLine("## Notes");
    this.addLine("");

    for (const note of notes) {
      this.addLine(`> **${note.title}**`);
      this.addLine(">");
      this.addLine(`> ${note.description}`);
      this.addLine("");
    }

    this.addLine("---");
    this.addLine("");
  }

  private renderChangelogs(changelogs: DependencyChangelog[]): void {
    if (changelogs.length === 0) return;

    this.addLine("## Changelogs");
    this.addLine("");

    for (const changelog of changelogs) {
      const title = changelog.url
        ? `[\`${changelog.package}\` v${changelog.version}](${changelog.url})`
        : `\`${changelog.package}\` v${changelog.version}`;

      this.addLine(`<details>`);
      this.addLine(`<summary>${title}</summary>`);
      this.addLine("");

      for (const entry of changelog.changes) {
        this.addLine(`### ${entry.version}${entry.date ? ` (${entry.date})` : ""} — ${entry.type}`);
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

  private renderConfiguration(config: DependencyConfiguration): void {
    this.addLine("## Configuration");
    this.addLine("");

    if (config.updateRules.length > 0) {
      this.addLine("### Update Rules");
      this.addLine("");
      for (const rule of config.updateRules) {
        this.addLine(`- \`${rule.pattern}\`: \`${rule.rule}\` = \`${rule.value}\``);
      }
      this.addLine("");
    }

    if (config.groupRules.length > 0) {
      this.addLine("### Group Rules");
      this.addLine("");
      for (const rule of config.groupRules) {
        this.addLine(`- **${rule.name}**: \`${rule.pattern}\` (minimum ${rule.minSize ?? "—"})`);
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
      for (const rule of config.approvalRules) {
        this.addLine(
          `- \`${rule.pattern}\`: ${rule.required ? "Approval required" : "Approval not required"}${rule.reason ? ` — ${rule.reason}` : ""}`,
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

    this.addLine("## Controls");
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
    this.addLine("## Links");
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
