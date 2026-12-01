import type { Diagnostics } from "@qodex/common/diagnostics";
import { NpmRegistryClient } from "@qodex/registry";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

export async function cmdVersions(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const packageName = args[0];
  if (!packageName) {
    return {
      exitCode: ExitCode.Misuse,
      output: "Usage: qodex versions <package>",
    };
  }

  const client = new NpmRegistryClient();
  let versions: string[];
  try {
    versions = await client.getAvailableVersions(packageName);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("Failed to fetch versions", {
      operation: "versions",
      cause: error instanceof Error ? error : new Error(message),
    });
    return {
      exitCode: ExitCode.GeneralError,
      output: `Failed to fetch versions for ${packageName}: ${message}`,
    };
  }

  const outputData = {
    command: "versions",
    package: packageName,
    availableVersions: versions,
    count: versions.length,
  };

  const output = format === "json" ? formatJson(outputData) : renderVersionsMarkdown(outputData);

  return { exitCode: ExitCode.Success, output };
}

function renderVersionsMarkdown(data: {
  command: string;
  package: string;
  availableVersions: string[];
  count: number;
}): string {
  const lines: string[] = [];
  lines.push(`# Available Versions: ${data.package}`);
  lines.push(``);
  lines.push(`Found ${data.count} versions.`);
  if (data.availableVersions.length > 0) {
    lines.push(``);
    lines.push(`## Versions (newest first)`);
    for (const v of data.availableVersions) {
      lines.push(`- ${v}`);
    }
  }
  return lines.join("\n");
}
