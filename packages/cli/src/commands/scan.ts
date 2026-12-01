import type { Diagnostics } from "@qodex/common/diagnostics";
import { validatePath } from "@qodex/common/fs";
import { discoverDependencies } from "@qodex/registry";
import { buildScanReport, renderCLI, type ScanReportData } from "@qodex/reporting";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

export async function cmdScan(
  args: string[],
  format: OutputFormat | undefined,
  dryRun: boolean,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void dryRun;
  void config;
  void progressEnabled;
  const rawStartPath = args[0] ?? process.cwd();
  const startTime = Date.now();

  // Validate and sanitize working directory
  let startPath: string;
  try {
    startPath = validatePath(rawStartPath, {
      allowAbsolute: true,
      allowOutsideWorkspace: false,
      workspaceRoot: process.cwd(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("scan failed: invalid start path", {
      operation: "scan",
      cause: error instanceof Error ? error : new Error(message),
    });
    return {
      exitCode: ExitCode.ValidationError,
      output: `scan failed: ${message}`,
    };
  }

  let result: ReturnType<typeof discoverDependencies>;
  try {
    result = discoverDependencies({ startPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("scan failed", {
      operation: "scan",
      cause: error instanceof Error ? error : new Error(message),
    });
    return {
      exitCode: ExitCode.GeneralError,
      output: `scan failed: ${message}`,
    };
  }

  const reportData: ScanReportData = {
    repository: result.repository,
    identities: result.identities,
    records: result.records,
    errors: result.errors,
    execution: {
      version: "0.1.0",
      commitSha: "local",
      branch: "local",
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
      mode: "scan",
    },
  };

  const report = buildScanReport(reportData);

  let output: string;
  if (format === "json") {
    output = formatJson({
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
    });
  } else {
    output = renderCLI(report, { useColor: true, verbose: true });
  }

  return {
    exitCode: result.errors.length > 0 ? ExitCode.ValidationError : ExitCode.Success,
    output,
  };
}
