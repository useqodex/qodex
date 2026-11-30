import type { Diagnostics } from "@qodex/common/diagnostics";
import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdVersions(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  void diagnostics;
  const packageName = args[0];
  if (!packageName) {
    return {
      exitCode: ExitCode.Misuse,
      output: "Usage: qodex versions <package>",
    };
  }

  // In a real implementation, this would query the registry.
  // For now, return a structured response indicating the package and
  // that registry integration is needed.
  const outputData = {
    command: "versions",
    package: packageName,
    availableVersions: [],
    message:
      "Registry discovery is available through @qodex/registry. " +
      "Implement registry adapter to query live versions.",
  };

  const output = format === "json" ? formatJson(outputData) : renderVersionsMarkdown(outputData);

  return { exitCode: ExitCode.Success, output };
}

function renderVersionsMarkdown(data: {
  command: string;
  package: string;
  availableVersions: string[];
  message: string;
}): string {
  const lines: string[] = [];
  lines.push(`# Available Versions: ${data.package}`);
  lines.push(``);
  lines.push(data.message);
  if (data.availableVersions.length > 0) {
    lines.push(``);
    lines.push(`## Versions`);
    for (const v of data.availableVersions) {
      lines.push(`- ${v}`);
    }
  }
  return lines.join("\n");
}
