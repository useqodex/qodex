import type { Diagnostics } from "@qodex/common/diagnostics";
import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdExplain(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  void diagnostics;
  const findingId = args[0];
  if (!findingId) {
    return {
      exitCode: ExitCode.Misuse,
      output: "Usage: qodex explain <finding-id>",
    };
  }

  const outputData = {
    command: "explain",
    findingId,
    message:
      "Explain engine not yet implemented. This will be available after risk and review engines are built.",
  };

  const output =
    format === "json" ? formatJson(outputData) : `# Explain: ${findingId}\n\n${outputData.message}`;

  return { exitCode: ExitCode.Success, output };
}
