import type { Diagnostics } from "@qodex/common/diagnostics";
import { discoverDependencies } from "@qodex/registry";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

export async function cmdInspect(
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
      output: "Usage: qodex inspect <package>",
    };
  }

  let result: ReturnType<typeof discoverDependencies>;
  try {
    result = discoverDependencies({ startPath: process.cwd() });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("inspect failed", {
      operation: "inspect",
      cause: error instanceof Error ? error : new Error(message),
    });
    return {
      exitCode: ExitCode.GeneralError,
      output: `inspect failed: ${message}`,
    };
  }

  const record = result.records.find(
    (r) => r.identity.name === packageName || r.identity.canonicalId === packageName,
  );

  if (!record) {
    return {
      exitCode: ExitCode.NotFound,
      output: `Package "${packageName}" not found in repository.`,
    };
  }

  const outputData = {
    command: "inspect",
    package: record.identity,
    currentVersion: record.currentVersion,
    requestedRange: record.requestedRange,
    resolvedVersion: record.resolvedVersion,
    dependencyType: record.dependencyType,
    direct: record.direct,
    workspace: record.workspace,
    sourceManifest: record.sourceManifest,
    sourceLockfile: record.sourceLockfile,
  };

  const output = format === "json" ? formatJson(outputData) : renderInspectMarkdown(outputData);

  return { exitCode: ExitCode.Success, output };
}

function renderInspectMarkdown(data: {
  command: string;
  package: {
    canonicalId: string;
    ecosystem: string;
    registry: string;
    name: string;
    namespace: string | undefined;
    source: string;
  };
  currentVersion: string | undefined;
  requestedRange: string | undefined;
  resolvedVersion: string | undefined;
  dependencyType: string;
  direct: boolean;
  workspace: boolean;
  sourceManifest: string | undefined;
  sourceLockfile: string | undefined;
}): string {
  const lines: string[] = [];
  lines.push(`# Package Inspection: ${data.package.name}`);
  lines.push(``);
  lines.push(`- Canonical ID: ${data.package.canonicalId}`);
  lines.push(`- Ecosystem: ${data.package.ecosystem}`);
  lines.push(`- Registry: ${data.package.registry}`);
  lines.push(`- Source: ${data.package.source}`);
  lines.push(`- Dependency type: ${data.dependencyType}`);
  lines.push(`- Direct: ${data.direct}`);
  lines.push(`- Workspace: ${data.workspace}`);
  lines.push(`- Current version: ${data.currentVersion ?? "unknown"}`);
  lines.push(`- Requested range: ${data.requestedRange ?? "none"}`);
  lines.push(`- Resolved version: ${data.resolvedVersion ?? "none"}`);
  lines.push(`- Source manifest: ${data.sourceManifest ?? "none"}`);
  lines.push(`- Source lockfile: ${data.sourceLockfile ?? "none"}`);
  return lines.join("\n");
}
