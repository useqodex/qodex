import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdScan(
  args: string[],
  format: OutputFormat | undefined,
  dryRun: boolean,
  config: QodexConfig,
  progressEnabled: boolean,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void dryRun;
  void config;
  void progressEnabled;
  const startPath = args[0] ?? process.cwd();

  let result: ReturnType<typeof discoverDependencies>;
  try {
    result = discoverDependencies({ startPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: ExitCode.GeneralError,
      output: `scan failed: ${message}`,
    };
  }

  const outputData = {
    command: "scan",
    repository: result.repository,
    summary: {
      totalPackages: result.identities.length,
      totalRecords: result.records.length,
      hasLockfile: result.repository.hasLockfile,
      workspaces: result.repository.workspaces,
    },
    identities: result.identities,
    records: result.records,
    errors: result.errors,
  };

  const output = format === "json" ? formatJson(outputData) : renderScanMarkdown(outputData);

  return {
    exitCode: result.errors.length > 0 ? ExitCode.ValidationError : ExitCode.Success,
    output,
  };
}

function renderScanMarkdown(data: {
  command: string;
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: { enabled: boolean; patterns: string[] };
  };
  summary: {
    totalPackages: number;
    totalRecords: number;
    hasLockfile: boolean;
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
}): string {
  const lines: string[] = [];
  lines.push(`# Dependency Scan Results`);
  lines.push(``);
  lines.push(`## Repository`);
  lines.push(`- Path: ${data.repository.path}`);
  lines.push(`- Manifest: ${data.repository.packageJsonPath}`);
  lines.push(`- Lockfile: ${data.repository.packageLockPath ?? "none"}`);
  lines.push(`- Workspaces: ${data.repository.workspaces.enabled ? "enabled" : "disabled"}`);
  lines.push(``);
  lines.push(`## Summary`);
  lines.push(`- Total packages: ${data.summary.totalPackages}`);
  lines.push(`- Total records: ${data.summary.totalRecords}`);
  lines.push(`- Has lockfile: ${data.summary.hasLockfile}`);
  lines.push(``);
  lines.push(`## Packages`);
  for (const identity of data.identities) {
    lines.push(`- ${identity.canonicalId} (${identity.ecosystem}:${identity.name})`);
  }
  if (data.errors.length > 0) {
    lines.push(``);
    lines.push(`## Errors`);
    for (const error of data.errors) {
      lines.push(`- ${error}`);
    }
  }
  return lines.join("\n");
}
