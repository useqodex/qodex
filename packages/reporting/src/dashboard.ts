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
import { DEPENDENCY_TYPE_BADGES, SEVERITY_BADGES, UPDATE_TYPE_BADGES } from "./types.js";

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

    const statusIcon =
      header.configurationStatus === "ok"
        ? "✅"
        : header.configurationStatus === "warning"
          ? "⚠️"
          : "🔧";

    this.addLine(
      `**Configuration:** ${statusIcon} ${header.configurationStatus.replace("-", " ")}`,
    );
    this.addLine(`**Repository:** ${header.repository}`);
    this.addLine(`**Last Updated:** ${header.lastUpdated}`);
    this.addLine("");

    if (header.configurationWarnings.length > 0) {
      this.addLine("### Configuration Warnings");
      this.addLine("");
      for (const warning of header.configurationWarnings) {
        this.addLine(`- ⚠️ ${warning}`);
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
          this.addLine(`## ${section.icon} ${section.title}`);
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
    this.addLine(`## ${section.icon} ${section.title}`);
    this.addLine("");

    if (section.items.length === 0) {
      this.addLine("*No items in this section.*");
      this.addLine("");
      return;
    }

    // Table header
    const headers = ["Package", "Type", "Update", "Current", "Target", "Status", "Details"];

    if (this.options.interactive) {
      headers.unshift("☐"); // Checkbox column
    }

    this.addLine(`| ${headers.join(" | ")} |`);
    this.addLine(`| ${headers.map(() => "---").join(" | ")} |`);

    const displayItems = section.items.slice(0, this.options.maxItemsPerSection);

    for (const item of displayItems) {
      this.addLine(this.formatDashboardItem(item, section, this.options.interactive));
    }

    if (section.items.length > this.options.maxItemsPerSection) {
      const remaining = section.items.length - this.options.maxItemsPerSection;
      const emptyCells = headers.map(() => "").join(" | ");
      this.addLine(`| ${emptyCells} | *… and ${remaining} more items* |`);
    }

    this.addLine("");

    // Render controls for this section
    if (this.options.includeControls && section.controls && section.controls.length > 0) {
      this.renderSectionControls(section.controls);
    }

    this.addLine("---");
    this.addLine("");
  }

  private formatDashboardItem(
    item: DashboardItem,
    _section: DashboardSection,
    interactive: boolean,
  ): string {
    const checkbox = interactive
      ? `- [ ]${item.controlId ? ` name="qodex-action-${item.controlId}"` : ""}`
      : "";

    const typeBadge = item.type ? DEPENDENCY_TYPE_BADGES[item.type] : "`—`";
    const updateBadge = item.updateType ? UPDATE_TYPE_BADGES[item.updateType] : "`—`";
    const currentVersion = item.currentVersion ? `\`${item.currentVersion}\`` : "`—`";
    const targetVersion = item.targetVersion ? `\`${item.targetVersion}\`` : "`—`";
    const status = item.status;
    const details = item.details || "`—`";

    // Qodex-specific badges
    let qodexBadges = "";
    if (item.qodex) {
      const parts: string[] = [];
      if (item.qodex.riskLevel) {
        parts.push(SEVERITY_BADGES[item.qodex.riskLevel]);
      }
      if (item.qodex.compatibility) {
        const compat = item.qodex.compatibility;
        parts.push(
          compat.status === "compatible"
            ? "`✅ Compatible`"
            : compat.status === "breaking"
              ? "`⚠️ Breaking`"
              : "`❓ Unknown`",
        );
      }
      if (item.qodex.securityStatus) {
        parts.push(item.qodex.securityStatus.vulnerable ? "`🔓 Vulnerable`" : "`🔒 Secure`");
      }
      qodexBadges = parts.length > 0 ? ` ${parts.join(" ")}` : "";
    }

    const cells = [
      checkbox,
      item.package,
      typeBadge,
      updateBadge,
      currentVersion,
      targetVersion,
      `${status}${qodexBadges}`,
      details,
    ];

    return `| ${cells.join(" | ")} |`;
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
    this.addLine("## 🔗 Links");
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

// Helper to create standard dashboard sections with correct icons
export const DASHBOARD_SECTIONS: Record<string, { title: string; icon: string; id: string }> = {
  "repository-problems": { title: "Repository Problems", icon: "🚨", id: "repository-problems" },
  "config-migration": { title: "Configuration Migration", icon: "🔧", id: "config-migration" },
  "deprecations-replacements": {
    title: "Deprecations & Replacements",
    icon: "📦",
    id: "deprecations-replacements",
  },
  "abandoned-packages": { title: "Abandoned Packages", icon: "🪦", id: "abandoned-packages" },
  "pending-approval": { title: "Pending Approval", icon: "⏳", id: "pending-approval" },
  "group-size-not-met": { title: "Group Size Not Met", icon: "👥", id: "group-size-not-met" },
  "awaiting-schedule": { title: "Awaiting Schedule", icon: "📅", id: "awaiting-schedule" },
  "rate-limited": { title: "Rate-Limited", icon: "🚦", id: "rate-limited" },
  errored: { title: "Errored Updates", icon: "❌", id: "errored" },
  "pr-creation-approval": { title: "PR Creation Approval", icon: "✋", id: "pr-creation-approval" },
  "pending-status-checks": {
    title: "Pending Status Checks",
    icon: "✅",
    id: "pending-status-checks",
  },
  "pending-automerge": { title: "Pending Automerge", icon: "🤖", id: "pending-automerge" },
  "other-branches": { title: "Other Branches", icon: "🌿", id: "other-branches" },
  "open-updates": { title: "Open Updates", icon: "📂", id: "open-updates" },
  "closed-blocked": { title: "Closed or Blocked Updates", icon: "🚫", id: "closed-blocked" },
};

export function createDashboardSection(
  id: keyof typeof DASHBOARD_SECTIONS,
  items: DashboardItem[],
  options?: {
    emptyMessage?: string | undefined;
    controls?: DashboardControl[] | undefined;
    condition?: "always" | "conditional";
  },
): DashboardSection {
  const section = DASHBOARD_SECTIONS[id] ?? { id, title: id, icon: "📦" };
  return {
    id: section.id,
    title: section.title,
    icon: section.icon,
    condition: options?.condition ?? "conditional",
    emptyMessage: options?.emptyMessage,
    items,
    controls: options?.controls,
  };
}
