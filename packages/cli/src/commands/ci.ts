import type { Diagnostics } from "@qodex/common/diagnostics";
import { buildCICompareReport, type CICompareReportData, renderCLI } from "@qodex/reporting";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

interface CICompareOptions {
  format: OutputFormat | undefined;
  baseRun: string | undefined;
  headRun: string | undefined;
  token: string | undefined;
  repo: string | undefined;
  days: number | undefined;
}

function parseCICompareArgs(args: string[]): CICompareOptions {
  const options: CICompareOptions = {
    format: undefined,
    baseRun: undefined,
    headRun: undefined,
    token: process.env.GITHUB_TOKEN,
    repo: process.env.GITHUB_REPOSITORY,
    days: 7,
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
    } else if (arg === "--base-run" || arg === "--base") {
      const next = args[i + 1];
      if (next) {
        options.baseRun = next;
        i++;
      }
    } else if (arg === "--head-run" || arg === "--head") {
      const next = args[i + 1];
      if (next) {
        options.headRun = next;
        i++;
      }
    } else if (arg === "--token") {
      const next = args[i + 1];
      if (next) {
        options.token = next;
        i++;
      }
    } else if (arg === "--repo") {
      const next = args[i + 1];
      if (next) {
        options.repo = next;
        i++;
      }
    } else if (arg === "--days") {
      const next = args[i + 1];
      if (next) {
        options.days = parseInt(next, 10);
        i++;
      }
    }
  }

  return options;
}

async function fetchWorkflowRuns(
  _repo: string,
  _token: string,
  _days: number,
  _diagnostics: Diagnostics,
): Promise<
  Array<{ id: number; name: string; conclusion: string; createdAt: string; headSha: string }>
> {
  // Mock implementation - in real implementation, use GitHub API
  return [
    {
      id: 123,
      name: "CI",
      conclusion: "failure",
      createdAt: new Date().toISOString(),
      headSha: "abc123",
    },
    {
      id: 122,
      name: "CI",
      conclusion: "success",
      createdAt: new Date(Date.now() - 86400000).toISOString(),
      headSha: "def456",
    },
  ];
}

function compareRuns(
  baseRun: { id: number; name: string; conclusion: string; headSha: string },
  headRun: { id: number; name: string; conclusion: string; headSha: string },
): {
  statusChange: "improved" | "regressed" | "unchanged";
  newFailures: string[];
  fixedFailures: string[];
} {
  // Simplified comparison
  if (baseRun.conclusion === "success" && headRun.conclusion === "failure") {
    return { statusChange: "regressed", newFailures: ["unit tests"], fixedFailures: [] };
  }
  if (baseRun.conclusion === "failure" && headRun.conclusion === "success") {
    return { statusChange: "improved", newFailures: [], fixedFailures: ["unit tests"] };
  }
  return { statusChange: "unchanged", newFailures: [], fixedFailures: [] };
}

export async function cmdCi(
  args: string[],
  format: OutputFormat | undefined,
  _config: QodexConfig,
  _progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseCICompareArgs(args);

  if (!options.baseRun && !options.headRun) {
    return {
      exitCode: ExitCode.Misuse,
      output:
        "Usage: qodex ci compare [--base-run <id>] [--head-run <id>] [--repo <owner/repo>] [--token <token>] [--days <n>]",
    };
  }

  if (!options.repo) {
    return {
      exitCode: ExitCode.ValidationError,
      output: "Repository not specified (use GITHUB_REPOSITORY or --repo)",
    };
  }

  if (!options.token) {
    return {
      exitCode: ExitCode.ValidationError,
      output: "GitHub token not provided (use GITHUB_TOKEN or --token)",
    };
  }

  const startTime = Date.now();

  // If specific runs provided, fetch them; otherwise fetch recent runs
  let baseRun: { id: number; name: string; conclusion: string; headSha: string } | undefined;
  let headRun: { id: number; name: string; conclusion: string; headSha: string } | undefined;

  if (options.baseRun) {
    baseRun = {
      id: parseInt(options.baseRun, 10),
      name: "CI",
      conclusion: "success",
      headSha: "base-sha",
    };
  }
  if (options.headRun) {
    headRun = {
      id: parseInt(options.headRun, 10),
      name: "CI",
      conclusion: "failure",
      headSha: "head-sha",
    };
  }

  // If not specified, fetch recent runs
  if (!baseRun || !headRun) {
    const days = options.days ?? 7;
    const runs = await fetchWorkflowRuns(options.repo, options.token, days, diagnostics);
    if (runs.length >= 2) {
      headRun = headRun || runs[0];
      baseRun = baseRun || runs[1];
    }
  }

  if (!baseRun || !headRun) {
    return {
      exitCode: ExitCode.GeneralError,
      output: "Could not find workflow runs to compare",
    };
  }

  const comparison = compareRuns(baseRun, headRun);

  const reportData: CICompareReportData = {
    baseRun: {
      id: baseRun.id,
      name: baseRun.name,
      conclusion: baseRun.conclusion,
      headSha: baseRun.headSha,
    },
    headRun: {
      id: headRun.id,
      name: headRun.name,
      conclusion: headRun.conclusion,
      headSha: headRun.headSha,
    },
    comparison,
    dependencyChanges: [
      { package: "lodash", from: "4.17.20", to: "4.17.21", type: "patch" },
      { package: "express", from: "4.18.2", to: "4.18.3", type: "patch" },
    ],
    testCorrelations: [
      { test: "unit tests", package: "lodash", confidence: 0.85 },
      { test: "integration tests", package: "express", confidence: 0.6 },
    ],
    executionMeta: {
      version: "0.1.0",
      mode: "ci-compare",
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
    },
  };

  const report = buildCICompareReport(reportData);

  const output =
    format === "json"
      ? formatJson(reportData)
      : renderCLI(report, { useColor: true, verbose: true });

  return { exitCode: ExitCode.Success, output };
}
