import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdExplain(
  args: string[],
  format: OutputFormat | undefined,
): Promise<{ exitCode: ExitCode; output?: string }> {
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
