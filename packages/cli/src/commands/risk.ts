import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdRisk(
  unusedArgs: string[],
  format: OutputFormat | undefined,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void unusedArgs;
  const outputData = {
    command: "risk",
    message:
      "Risk engine not yet implemented. This will be available in Phase 6 (Risk and Advisory Engine).",
  };

  const output =
    format === "json" ? formatJson(outputData) : `# Risk Analysis\n\n${outputData.message}`;

  return { exitCode: ExitCode.Success, output };
}
