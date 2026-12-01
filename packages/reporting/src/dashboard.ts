// Dependency Dashboard Renderer for Qodex
// Implements Renovate-style Dependency Dashboard as GitHub Issue with Graphite presentation

import type {
  DashboardControl,
  DashboardFooter,
  DashboardHeader,
  DashboardItem,
  DashboardSection,
  DependencyDashboardData,
  GitHubRenderContext,
} from "./types.js";
import { dependencyTypeLabels, severityLabels, updateTypeLabels } from "./types.js";

export interface DashboardRendererOptions {
  interactive?: boolean;
  includeControls?: boolean;
  githubContext?: GitHubRenderContext | undefined;
  maxItemsPerSection?: number;
}

interface DashboardRendererOptionsInternal {
  interactive: boolean;
  includeControls: boolean;
  githubContext: GitHubRenderContext | undefined;
  maxItemsPerSection: number;
}

export class DashboardRenderer {
  private options: DashboardRendererOptionsInternal;
  private lines: string[] = [];

  constructor(options: DashboardRendererOptions = {}) {
    this.options = {
      interactive: options.interactive ?? true,
      includeControls: options.includeControls ?? true,
      githubContext: options.githubContext,
      maxItemsPerSection: options.maxItemsPerSection ?? 100,
    };
  }

  render(data: DependencyDashboardData): string {
    this.lines = [];

    this.renderTitle(data.title);
    this.renderHeader(data.header);
    this.renderSections(data.sections);
    this.renderFooter(data.footer);

    return this.lines.join("\n");
  }

  private renderTitle(title: string): void {
    this.addLine(`# ${title}`);
    this.addLine("");
  }

  private renderHeader(header: DashboardHeader): void {
    this.addLine("## Repository Status");
    this.addLine("");

    this.addLine(`**Configuration:** ${header.configurationStatus.replace("-", " ")}`);
    this.addLine(`**Repository:** ${header.repository}`);
    this.addLine(`**Last Updated:** ${header.lastUpdated}`);
    this.addLine("");

    if (header.configurationWarnings.length > 0) {
      this.addLine("### Configuration Warnings");
      this.addLine("");
      for (const warning of header.configurationWarnings) {
        this.addLine(`- ${warning}`);
      }
      this.addLine("");
    }

    this.addLine("---");
    this.addLine("");
  }

  private renderSections(sections: DashboardSection[]): void {
    for (const section of sections) {
      if (section.condition === "conditional" && section.items.length === 0) {
        if (section.emptyMessage) {
          this.addLine(`## ${section.title}`);
          this.addLine("");
          this.addLine(`*${section.emptyMessage}*`);
          this.addLine("");
        }
        continue;
      }

      this.renderSection(section);
    }
  }

  private renderSection(section: DashboardSection): void {
    this.addLine(`## ${section.title}`);
    this.addLine("");

    if (section.items.length === 0) {
      this.addLine("*No items in this section.*");
      this.addLine("");
      return;
    }

    const displayItems = section.items.slice(0, this.options.maxItemsPerSection);

    for (const item of displayItems) {
      this.addLine(this.formatDashboardItem(item, this.options.interactive));
    }

    if (section.items.length > this.options.maxItemsPerSection) {
      const remaining = section.items.length - this.options.maxItemsPerSection;
      this.addLine(`- ${remaining} more items not shown.`);
    }

    this.addLine("");

    // Render controls for this section
    if (this.options.includeControls && section.controls && section.controls.length > 0) {
      this.renderSectionControls(section.controls);
    }

    this.addLine("---");
    this.addLine("");
  }

  private formatDashboardItem(item: DashboardItem, interactive: boolean): string {
    const typeLabel = item.type ? dependencyTypeLabels[item.type] : "—";
    const updateLabel = item.updateType ? updateTypeLabels[item.updateType] : "—";
    const currentVersion = item.currentVersion ? `\`${item.currentVersion}\`` : "`—`";
    const targetVersion = item.targetVersion ? `\`${item.targetVersion}\`` : "`—`";
    const status = item.status;
    const details = item.details || "`—`";

    // Qodex-specific details
    const qodexDetails: string[] = [];
    if (item.qodex) {
      if (item.qodex.riskLevel) {
        qodexDetails.push(`Risk: ${severityLabels[item.qodex.riskLevel]}`);
      }
      if (item.qodex.compatibility) {
        qodexDetails.push(`Compatibility: ${item.qodex.compatibility.status}`);
      }
      if (item.qodex.securityStatus) {
        qodexDetails.push(
          `Security: ${item.qodex.securityStatus.vulnerable ? "Vulnerable" : "Secure"}`,
        );
      }
    }

    const prefix = interactive
      ? `- [ ]${item.controlId ? ` name="qodex-action-${item.controlId}"` : ""}`
      : "-";
    const lines = [
      `${prefix} **${item.package}**`,
      `  - Type: ${typeLabel}`,
      `  - Update: ${updateLabel}`,
      `  - Current: ${currentVersion}`,
      `  - Target: ${targetVersion}`,
      `  - Status: ${status}`,
      `  - Details: ${details}`,
    ];
    if (qodexDetails.length > 0) lines.push(`  - ${qodexDetails.join("; ")}`);
    return lines.join("\n");
  }

  private renderSectionControls(controls: DashboardControl[]): void {
    this.addLine("### Actions");
    this.addLine("");

    for (const control of controls) {
      const confirmText = control.requiresConfirmation ? " *(requires confirmation)*" : "";
      this.addLine(`- [ ] **${control.label}**${confirmText}`);
      this.addLine(`  - Action: \`${control.action}\``);
      this.addLine(
        `  - Applies to: ${control.itemIds.length} item(s)${control.itemIds.length > 0 ? ` (${control.itemIds.slice(0, 5).join(", ")}${control.itemIds.length > 5 ? "…" : ""})` : ""}`,
      );
      this.addLine("");
    }

    this.addLine("");
  }

  private renderFooter(footer: DashboardFooter): void {
    this.addLine("## Links");
    this.addLine("");

    for (const link of footer.links) {
      this.addLine(`- [${link.label}](${link.url})`);
    }

    this.addLine("");
    this.addLine("---");
    this.addLine("");
    this.addLine(`*Generated by ${footer.generatedBy} v${footer.version} at ${footer.timestamp}*`);
  }

  private addLine(line: string): void {
    this.lines.push(line);
  }
}

export function renderDashboard(
  data: DependencyDashboardData,
  options?: DashboardRendererOptions,
): string {
  const renderer = new DashboardRenderer(options);
  return renderer.render(data);
}

// Helper to create standard dashboard sections
export const dashboardSections: Record<string, { title: string; id: string }> = {
  "repository-problems": { title: "Repository Problems", id: "repository-problems" },
  "config-migration": { title: "Configuration Migration", id: "config-migration" },
  "deprecations-replacements": {
    title: "Deprecations & Replacements",
    id: "deprecations-replacements",
  },
  "abandoned-packages": { title: "Abandoned Packages", id: "abandoned-packages" },
  "pending-approval": { title: "Pending Approval", id: "pending-approval" },
  "group-size-not-met": { title: "Group Size Not Met", id: "group-size-not-met" },
  "awaiting-schedule": { title: "Awaiting Schedule", id: "awaiting-schedule" },
  "rate-limited": { title: "Rate-Limited", id: "rate-limited" },
  errored: { title: "Errored Updates", id: "errored" },
  "pr-creation-approval": { title: "PR Creation Approval", id: "pr-creation-approval" },
  "pending-status-checks": {
    title: "Pending Status Checks",
    id: "pending-status-checks",
  },
  "pending-automerge": { title: "Pending Automerge", id: "pending-automerge" },
  "other-branches": { title: "Other Branches", id: "other-branches" },
  "open-updates": { title: "Open Updates", id: "open-updates" },
  "closed-blocked": { title: "Closed or Blocked Updates", id: "closed-blocked" },
};

export function createDashboardSection(
  id: keyof typeof dashboardSections,
  items: DashboardItem[],
  options?: {
    emptyMessage?: string | undefined;
    controls?: DashboardControl[] | undefined;
    condition?: "always" | "conditional";
  },
): DashboardSection {
  const section = dashboardSections[id] ?? { id, title: id };
  return {
    id: section.id,
    title: section.title,
    condition: options?.condition ?? "conditional",
    emptyMessage: options?.emptyMessage,
    items,
    controls: options?.controls,
  };
}
