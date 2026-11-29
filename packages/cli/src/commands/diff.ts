import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdDiff(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const outputData = {
    command: "diff",
    message:
      "Diff engine not yet implemented. This will be available after Phase 10 (Code Intelligence) implements git diff parsing.",
    args,
  };

  const output = format === "json" ? formatJson(outputData) : `# Diff\n\n${outputData.message}`;

  return { exitCode: ExitCode.Success, output };
}
