import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdCi(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const outputData = {
    command: "ci",
    message:
      "CI engine not yet implemented. This will be available in Phase 9 (CI Regression Intelligence).",
    args,
  };

  const output =
    format === "json" ? formatJson(outputData) : `# CI Analysis\n\n${outputData.message}`;

  return { exitCode: ExitCode.Success, output };
}
