import type { Diagnostics } from "@qodex/common/diagnostics";
import { validatePath } from "@qodex/common/fs";
import type { DependencyRecord } from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import { buildDiffReport, type DiffReportData, renderCLI } from "@qodex/reporting";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

interface DiffOptions {
  format: OutputFormat | undefined;
  base: string | undefined;
  head: string | undefined;
  paths: string[];
  dryRun: boolean;
  startPath: string;
}

function parseDiffArgs(args: string[], dryRun: boolean): DiffOptions {
  const options: DiffOptions = {
    format: undefined,
    base: undefined,
    head: undefined,
    paths: [],
    dryRun,
    startPath: process.cwd(),
  };

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === undefined) continue;
    if (arg === "--format") {
      const next = args[i + 1];
      if (next === "json" || next === "markdown") {
        options.format = next;
        i++;
      }
    } else if (arg === "--base") {
      const next = args[i + 1];
      if (next) {
        options.base = next;
        i++;
      }
    } else if (arg === "--head") {
      const next = args[i + 1];
      if (next) {
        options.head = next;
        i++;
      }
    } else if (!arg.startsWith("--")) {
      options.paths.push(arg);
    }
  }

  return options;
}

async function getDependencies(rootPath: string, diagnostics: Diagnostics) {
  let validatedPath: string;
  try {
    validatedPath = validatePath(rootPath, { workspaceRoot: rootPath });
  } catch (error) {
    diagnostics.error("Invalid path", { path: rootPath, cause: error as Error });
    return null;
  }

  const discovery = discoverDependencies({ startPath: validatedPath });
  if (discovery.errors.length > 0) {
    for (const error of discovery.errors) {
      diagnostics.warn("Discovery error", { metadata: { error } });
    }
  }

  return discovery;
}

function computeDiff(
  baseDeps: Map<string, { version: string; type: string }>,
  headDeps: Map<string, { version: string; type: string }>,
): {
  added: Array<{ name: string; version: string; type: string }>;
  removed: Array<{ name: string; version: string; type: string }>;
  changed: Array<{ name: string; from: string; to: string; type: string }>;
  unchanged: Array<{ name: string; version: string; type: string }>;
} {
  const added: Array<{ name: string; version: string; type: string }> = [];
  const removed: Array<{ name: string; version: string; type: string }> = [];
  const changed: Array<{ name: string; from: string; to: string; type: string }> = [];
  const unchanged: Array<{ name: string; version: string; type: string }> = [];

  for (const [name, headInfo] of headDeps) {
    const baseInfo = baseDeps.get(name);
    if (!baseInfo) {
      added.push({ name, version: headInfo.version, type: headInfo.type });
    } else if (baseInfo.version !== headInfo.version) {
      changed.push({ name, from: baseInfo.version, to: headInfo.version, type: headInfo.type });
    } else {
      unchanged.push({ name, version: headInfo.version, type: headInfo.type });
    }
  }

  for (const [name, baseInfo] of baseDeps) {
    if (!headDeps.has(name)) {
      removed.push({ name, version: baseInfo.version, type: baseInfo.type });
    }
  }

  return { added, removed, changed, unchanged };
}

function buildDepMap(records: DependencyRecord[]): Map<string, { version: string; type: string }> {
  const map = new Map<string, { version: string; type: string }>();
  for (const record of records) {
    if (record.resolvedVersion) {
      const existing = map.get(record.identity.name);
      if (!existing || record.direct) {
        map.set(record.identity.name, {
          version: record.resolvedVersion,
          type: record.direct ? "direct" : "transitive",
        });
      }
    }
  }
  return map;
}

export async function cmdDiff(
  args: string[],
  format: OutputFormat | undefined,
  _config: QodexConfig,
  _progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseDiffArgs(args, false);

  let basePath: string;
  let headPath: string;

  try {
    basePath = options.base
      ? validatePath(options.base, { workspaceRoot: options.base })
      : process.cwd();
    headPath = options.head
      ? validatePath(options.head, { workspaceRoot: options.head })
      : process.cwd();
  } catch {
    return {
      exitCode: ExitCode.ValidationError,
      output: `Invalid path: ${options.base ? "base" : "head"}`,
    };
  }

  const startTime = Date.now();

  const [baseDiscovery, headDiscovery] = await Promise.all([
    getDependencies(basePath, diagnostics),
    getDependencies(headPath, diagnostics),
  ]);

  if (!baseDiscovery || !headDiscovery) {
    return { exitCode: ExitCode.GeneralError, output: "Failed to discover dependencies" };
  }

  const baseMap = buildDepMap(baseDiscovery.records);
  const headMap = buildDepMap(headDiscovery.records);

  const diff = computeDiff(baseMap, headMap);

  const reportData: DiffReportData = {
    base: { path: basePath, dependencyCount: baseMap.size },
    head: { path: headPath, dependencyCount: headMap.size },
    added: diff.added,
    removed: diff.removed,
    changed: diff.changed,
    unchanged: diff.unchanged.length,
    summary: {
      totalAdded: diff.added.length,
      totalRemoved: diff.removed.length,
      totalChanged: diff.changed.length,
      totalUnchanged: diff.unchanged.length,
    },
    executionMeta: {
      version: "0.1.0",
      mode: "diff",
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
    },
  };

  const report = buildDiffReport(reportData);

  const output =
    format === "json"
      ? formatJson(reportData)
      : renderCLI(report, { useColor: true, verbose: true });

  const hasChanges = diff.added.length > 0 || diff.removed.length > 0 || diff.changed.length > 0;
  return { exitCode: hasChanges ? ExitCode.GeneralError : ExitCode.Success, output };
}
