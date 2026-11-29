import type { Report } from "./types.js";
export interface GitHubSummaryRendererOptions {
  maxFindings?: number;
  maxTableRows?: number;
  includeExecutionMetadata?: boolean;
}
export declare class GitHubSummaryRenderer {
  private options;
  private lines;
  constructor(options?: GitHubSummaryRendererOptions);
  render(report: Report): string;
  private renderTitle;
  private renderStatus;
  private renderSummaryTable;
  private renderSections;
  private renderFindings;
  private renderExecutionMetadata;
  private addLine;
  private addTable;
  private addTableFromData;
  private createFindingsTable;
  private groupFindingsByCategory;
  private formatCategory;
  private formatSeverity;
  private truncate;
  private escapePipe;
}
export declare function renderGitHubSummary(
  report: Report,
  options?: GitHubSummaryRendererOptions,
): string;
//# sourceMappingURL=github.d.ts.map
