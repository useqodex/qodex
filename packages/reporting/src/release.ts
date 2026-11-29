export interface ReleaseNoteData {
  version: string;
  previousVersion?: string;
  releaseType: "major" | "minor" | "patch" | "prerelease";
  title: string;
  description?: string;
  highlights: string[];
  newFeatures: ReleaseChange[];
  improvements: ReleaseChange[];
  bugFixes: ReleaseChange[];
  securityChanges: ReleaseChange[];
  breakingChanges: ReleaseChange[];
  dependencies: ReleaseChange[];
  documentation: ReleaseChange[];
  otherChanges: ReleaseChange[];
  upgradeGuide?: string;
  compatibility?: string;
  installation?: string;
  assets: ReleaseAsset[];
  checksums?: Record<string, string>;
  sbom?: string;
  provenance?: string;
  knownIssues: string[];
  contributors: string[];
  fullChangelogUrl?: string;
  documentationUrl?: string;
  supportUrl?: string;
  date: string;
}

export interface ReleaseChange {
  title: string;
  description: string;
  prNumber?: number | undefined;
  prUrl?: string | undefined;
  author?: string | undefined;
  labels?: string[] | undefined;
}

export interface ReleaseAsset {
  name: string;
  url: string;
  size?: number;
  contentType?: string;
  description?: string;
  platform?: string;
  architecture?: string;
  checksum?: string;
  checksumAlgorithm?: string;
}

export interface ReleaseNoteRendererOptions {
  includeAssets?: boolean;
  includeChecksums?: boolean;
  includeSbom?: boolean;
  includeProvenance?: boolean;
  includeContributors?: boolean;
  includeKnownIssues?: boolean;
  githubContext?:
    | {
        repository?: string;
        releaseUrl?: string;
        compareUrl?: string;
      }
    | undefined;
}

export class ReleaseNoteRenderer {
  private options: ReleaseNoteRendererOptions;

  constructor(options: ReleaseNoteRendererOptions = {}) {
    this.options = {
      includeAssets: options.includeAssets ?? true,
      includeChecksums: options.includeChecksums ?? true,
      includeSbom: options.includeSbom ?? true,
      includeProvenance: options.includeProvenance ?? true,
      includeContributors: options.includeContributors ?? true,
      includeKnownIssues: options.includeKnownIssues ?? true,
      githubContext: options.githubContext,
    };
  }

  render(data: ReleaseNoteData): string {
    const lines: string[] = [];

    // Title and type
    lines.push(`# ${data.title}`);
    lines.push("");
    lines.push(
      `**Version**: \`${data.version}\`  |  **Type**: ${this.formatReleaseType(data.releaseType)}  |  **Date**: ${this.formatDate(data.date)}`,
    );
    if (data.previousVersion && this.options.githubContext?.compareUrl) {
      lines.push(
        `**Compare**: [${data.previousVersion} → ${data.version}](${this.options.githubContext.compareUrl})`,
      );
    }
    lines.push("");

    // Description
    if (data.description) {
      lines.push(data.description);
      lines.push("");
    }

    // Highlights
    if (data.highlights.length > 0) {
      lines.push("## Highlights");
      lines.push("");
      for (const highlight of data.highlights) {
        lines.push(`- ${highlight}`);
      }
      lines.push("");
    }

    // Categorized changes
    const categories: Array<{ key: keyof ReleaseNoteData; heading: string; icon: string }> = [
      { key: "newFeatures", heading: "New Features", icon: "✨" },
      { key: "improvements", heading: "Improvements", icon: "🔧" },
      { key: "bugFixes", heading: "Bug Fixes", icon: "🐛" },
      { key: "securityChanges", heading: "Security", icon: "🔒" },
      { key: "breakingChanges", heading: "Breaking Changes", icon: "⚠️" },
      { key: "dependencies", heading: "Dependencies", icon: "📦" },
      { key: "documentation", heading: "Documentation", icon: "📚" },
      { key: "otherChanges", heading: "Other Changes", icon: "📝" },
    ];

    for (const { key, heading, icon } of categories) {
      const changes = data[key] as ReleaseChange[];
      if (changes.length === 0) continue;

      lines.push(`## ${icon} ${heading}`);
      lines.push("");
      for (const change of changes) {
        lines.push(this.renderChange(change));
      }
      lines.push("");
    }

    // Upgrade guide
    if (data.upgradeGuide) {
      lines.push("## Upgrade Guide");
      lines.push("");
      lines.push(data.upgradeGuide);
      lines.push("");
    }

    // Compatibility
    if (data.compatibility) {
      lines.push("## Compatibility");
      lines.push("");
      lines.push(data.compatibility);
      lines.push("");
    }

    // Installation
    if (data.installation) {
      lines.push("## Installation");
      lines.push("");
      lines.push(data.installation);
      lines.push("");
    }

    // Assets
    if (this.options.includeAssets && data.assets.length > 0) {
      lines.push("## Release Assets");
      lines.push("");
      lines.push("| Asset | Platform | Size | Checksum |");
      lines.push("|---|---|---:|---|");
      for (const asset of data.assets) {
        const platform = asset.platform || "—";
        const size = asset.size ? this.formatBytes(asset.size) : "—";
        const checksum = asset.checksum
          ? `\`${asset.checksumAlgorithm || "sha256"}:${asset.checksum.substring(0, 16)}…\``
          : "—";
        lines.push(`| [${asset.name}](${asset.url}) | ${platform} | ${size} | ${checksum} |`);
      }
      lines.push("");
    }

    // Checksums
    if (this.options.includeChecksums && data.checksums && Object.keys(data.checksums).length > 0) {
      lines.push("## Checksums");
      lines.push("");
      lines.push("| File | SHA-256 |");
      lines.push("|---|---|");
      for (const [file, checksum] of Object.entries(data.checksums)) {
        lines.push(`| ${file} | \`${checksum}\` |`);
      }
      lines.push("");
    }

    // SBOM
    if (this.options.includeSbom && data.sbom) {
      lines.push("## Software Bill of Materials (SBOM)");
      lines.push("");
      lines.push(data.sbom);
      lines.push("");
    }

    // Provenance
    if (this.options.includeProvenance && data.provenance) {
      lines.push("## Provenance");
      lines.push("");
      lines.push(data.provenance);
      lines.push("");
    }

    // Known issues
    if (this.options.includeKnownIssues && data.knownIssues.length > 0) {
      lines.push("## Known Issues");
      lines.push("");
      for (const issue of data.knownIssues) {
        lines.push(`- ${issue}`);
      }
      lines.push("");
    }

    // Contributors
    if (this.options.includeContributors && data.contributors.length > 0) {
      lines.push("## Contributors");
      lines.push("");
      lines.push(data.contributors.map((c) => `@${c}`).join(", "));
      lines.push("");
    }

    // Links
    lines.push("---");
    lines.push("");
    lines.push("## Links");
    lines.push("");
    if (this.options.githubContext?.releaseUrl) {
      lines.push(`- [Release Page](${this.options.githubContext.releaseUrl})`);
    }
    if (data.fullChangelogUrl) {
      lines.push(`- [Full Changelog](${data.fullChangelogUrl})`);
    }
    if (data.documentationUrl) {
      lines.push(`- [Documentation](${data.documentationUrl})`);
    }
    if (data.supportUrl) {
      lines.push(`- [Support](${data.supportUrl})`);
    }
    if (this.options.githubContext?.repository) {
      lines.push(`- [Repository](https://github.com/${this.options.githubContext.repository})`);
    }
    lines.push("");

    return lines.join("\n");
  }

  private renderChange(change: ReleaseChange): string {
    let line = `- **${change.title}**`;
    if (change.description) {
      line += `: ${change.description}`;
    }
    const refs: string[] = [];
    if (change.prNumber && change.prUrl) {
      refs.push(`[#${change.prNumber}](${change.prUrl})`);
    }
    if (change.author) {
      refs.push(`@${change.author}`);
    }
    if (change.labels && change.labels.length > 0) {
      refs.push(change.labels.map((l) => `\`${l}\``).join(" "));
    }
    if (refs.length > 0) {
      line += ` (${refs.join(", ")})`;
    }
    return line;
  }

  private formatReleaseType(type: ReleaseNoteData["releaseType"]): string {
    const types: Record<ReleaseNoteData["releaseType"], string> = {
      major: "🔴 Major",
      minor: "🟢 Minor",
      patch: "🔵 Patch",
      prerelease: "🟡 Pre-release",
    };
    return types[type];
  }

  private formatDate(dateString: string): string {
    try {
      const date = new Date(dateString);
      return date.toLocaleDateString("en-US", {
        timeZone: "UTC",
        year: "numeric",
        month: "long",
        day: "numeric",
      });
    } catch {
      return dateString;
    }
  }

  private formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
}

export function renderReleaseNotes(
  data: ReleaseNoteData,
  options?: ReleaseNoteRendererOptions,
): string {
  const renderer = new ReleaseNoteRenderer(options);
  return renderer.render(data);
}

// Helper to generate release notes from conventional commits / PR labels
export interface ConventionalCommit {
  type: string;
  scope?: string;
  subject: string;
  body?: string;
  footer?: string;
  prNumber?: number;
  prUrl?: string;
  author?: string;
  labels?: string[];
}

export function categorizeChanges(commits: ConventionalCommit[]): Partial<ReleaseNoteData> {
  const categories: Partial<ReleaseNoteData> = {
    newFeatures: [],
    improvements: [],
    bugFixes: [],
    securityChanges: [],
    breakingChanges: [],
    dependencies: [],
    documentation: [],
    otherChanges: [],
  };

  for (const commit of commits) {
    const change: ReleaseChange = {
      title: commit.subject,
      description: commit.body || "",
      prNumber: commit.prNumber,
      prUrl: commit.prUrl,
      author: commit.author,
      labels: commit.labels,
    };

    const isBreaking = commit.footer?.includes("BREAKING CHANGE") || commit.subject.includes("!");

    if (isBreaking) {
      categories.breakingChanges?.push(change);
    } else if (commit.type === "feat") {
      categories.newFeatures?.push(change);
    } else if (commit.type === "fix") {
      categories.bugFixes?.push(change);
    } else if (commit.type === "perf") {
      categories.improvements?.push(change);
    } else if (commit.type === "refactor") {
      categories.improvements?.push(change);
    } else if (commit.type === "security") {
      categories.securityChanges?.push(change);
    } else if (commit.type === "deps" || commit.type === "dependency") {
      categories.dependencies?.push(change);
    } else if (commit.type === "docs") {
      categories.documentation?.push(change);
    } else {
      categories.otherChanges?.push(change);
    }
  }

  return categories;
}
