import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdPolicy(
  args: string[],
  format: OutputFormat | undefined,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const outputData = {
    command: "policy",
    message:
      "Policy engine not yet implemented. This will be available after core engines are complete.",
    args,
  };

  const output =
    format === "json" ? formatJson(outputData) : `# Policy Check\n\n${outputData.message}`;

  return { exitCode: ExitCode.Success, output };
}
