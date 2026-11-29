import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdReview(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const outputData = {
    command: "review",
    message:
      "Review engine not yet implemented. This will be available in Phase 11 (Code Review Engine).",
    args,
  };

  const output = format === "json" ? formatJson(outputData) : `# Review\n\n${outputData.message}`;

  return { exitCode: ExitCode.Success, output };
}
