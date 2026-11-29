import type { Report } from "./types.js";
export interface CLIRendererOptions {
  useColor?: boolean;
  maxFindings?: number;
  maxTableRows?: number;
  verbose?: boolean;
}
export declare class CLIRenderer {
  private options;
  private lines;
  constructor(options?: CLIRendererOptions);
  render(report: Report): string;
  private renderTitle;
  private renderStatus;
  private renderSummaryTable;
  private renderSections;
  private renderFindings;
  private renderFinding;
  private renderExecutionMetadata;
  private addLine;
  private groupFindingsByCategory;
  private formatCategory;
  private colorize;
}
export declare function renderCLI(report: Report, options?: CLIRendererOptions): string;
//# sourceMappingURL=cli.d.ts.map
