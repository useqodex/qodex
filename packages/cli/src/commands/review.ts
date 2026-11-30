import type { Diagnostics } from "@qodex/common/diagnostics";
import { validatePath } from "@qodex/common/fs";
import type { GitDiffEntry } from "@qodex/intelligence";
import { discoverDependencies } from "@qodex/registry";
import {
  buildReviewReport,
  type Finding,
  type FindingCategory,
  type ReviewReportData,
  renderCLI,
} from "@qodex/reporting";
import {
  type DependencyChange,
  type ReviewContext,
  type ReviewFinding,
  runReview,
} from "@qodex/review";
import type { QodexConfig } from "../config";
import { ExitCode } from "../exit-codes";

type ReviewEvidenceReference = {
  evidenceId: string;
  source: string;
  description: string;
};

import type { OutputFormat } from "../output";
import { formatJson } from "../output";

interface ReviewOptions {
  format: OutputFormat | undefined;
  baseRef: string | undefined;
  headRef: string | undefined;
  paths: string[];
  dryRun: boolean;
  startPath: string;
}

function parseReviewArgs(args: string[], dryRun: boolean): ReviewOptions {
  const options: ReviewOptions = {
    format: undefined,
    baseRef: undefined,
    headRef: undefined,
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
        options.baseRef = next;
        i++;
      }
    } else if (arg === "--head") {
      const next = args[i + 1];
      if (next) {
        options.headRef = next;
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

function createMockDiffEntries(_basePath: string, _headPath: string): GitDiffEntry[] {
  // Mock diff entries - in real implementation, use git diff
  return [
    {
      filePath: "package.json",
      changeType: "modified",
      hunks: [
        {
          oldStart: 1,
          oldLines: 5,
          newStart: 1,
          newLines: 5,
          lines: [
            { type: "context", content: "{", oldLineNumber: 1, newLineNumber: 1 },
            { type: "context", content: '  "dependencies": {', oldLineNumber: 2, newLineNumber: 2 },
            { type: "removed", content: '    "lodash": "^4.17.20"', oldLineNumber: 3 },
            { type: "added", content: '    "lodash": "^4.17.21"', newLineNumber: 3 },
            { type: "context", content: "  }", oldLineNumber: 4, newLineNumber: 4 },
            { type: "context", content: "}", oldLineNumber: 5, newLineNumber: 5 },
          ],
        },
      ],
      language: "unknown",
    },
    {
      filePath: "src/index.ts",
      changeType: "modified",
      hunks: [
        {
          oldStart: 1,
          oldLines: 3,
          newStart: 1,
          newLines: 3,
          lines: [
            {
              type: "context",
              content: 'import _ from "lodash";',
              oldLineNumber: 1,
              newLineNumber: 1,
            },
            {
              type: "removed",
              content: "export function foo() { return _.cloneDeep({}); }",
              oldLineNumber: 2,
            },
            {
              type: "added",
              content: "export function foo() { return _.cloneDeep({ a: 1 }); }",
              newLineNumber: 2,
            },
          ],
        },
      ],
      language: "typescript",
    },
  ];
}

function createMockDependencyChanges(): DependencyChange[] {
  return [
    {
      packageIdentity: {
        ecosystem: "npm",
        registry: "npmjs.org",
        namespace: undefined,
        name: "lodash",
        source: "npm",
        canonicalId: "npm:lodash",
      },
      changeType: "updated",
      currentVersion: "4.17.21",
      previousVersion: "4.17.20",
      isDirect: true,
      isDevDependency: false,
      isPeerDependency: false,
    },
  ];
}

export async function cmdReview(
  args: string[],
  format: OutputFormat | undefined,
  _config: QodexConfig,
  _progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseReviewArgs(args, false);

  const startPath = options.paths[0] || process.cwd();
  let validatedPath: string;
  try {
    validatedPath = validatePath(startPath, { workspaceRoot: startPath });
  } catch {
    return {
      exitCode: ExitCode.ValidationError,
      output: `Invalid path: ${startPath}`,
    };
  }

  const startTime = Date.now();

  // Get dependencies for both base and head (simplified - use same path for now)
  const discovery = await getDependencies(validatedPath, diagnostics);
  if (!discovery) {
    return { exitCode: ExitCode.GeneralError, output: "Failed to discover dependencies" };
  }

  // Create review context
  const context: ReviewContext = {
    baseCommit: options.baseRef || "HEAD~1",
    headCommit: options.headRef || "HEAD",
    dependencyChanges: createMockDependencyChanges(),
    riskFindings: [],
    ciFindings: [],
    diffEntries: createMockDiffEntries(validatedPath, validatedPath),
    repositorySnapshot: {
      path: validatedPath,
      digest: `sha256:${Date.now().toString(16)}`,
      capturedAt: new Date().toISOString(),
    },
  };

  // Run review engine
  const result = await runReview(context, {
    onProgress: (stage, progress) => {
      diagnostics.debug(`Review stage: ${stage} (${progress.toFixed(0)}%)`);
    },
  });

  // Map ReviewSeverity to reporting Severity
  function mapSeverity(s: string): "critical" | "high" | "moderate" | "low" | "info" {
    if (s === "medium") return "moderate";
    return s as "critical" | "high" | "moderate" | "low" | "info";
  }

  // Map ReviewCategory to reporting FindingCategory
  function mapCategory(c: string): FindingCategory {
    const validCategories: FindingCategory[] = [
      "vulnerability",
      "dependency",
      "manifest",
      "lockfile",
      "compatibility",
      "security",
      "regression",
      "policy",
      "update",
      "configuration",
      "performance",
      "style",
    ];
    if (validCategories.includes(c as FindingCategory)) {
      return c as FindingCategory;
    }
    return "configuration";
  }

  // Map ReviewFinding to reporting Finding
  function mapFinding(f: ReviewFinding): Finding {
    return {
      id: f.id,
      category: mapCategory(f.category),
      severity: mapSeverity(f.severity),
      title: f.title,
      description: f.description,
      package: "unknown", // ReviewFinding doesn't have package
      recommendation: f.suggestion ?? "",
      evidence:
        f.evidence?.map((e: ReviewEvidenceReference) => ({
          type: "log" as const,
          description: e.description,
        })) || [],
      ruleId: f.ruleId ?? "",
      problem: f.description,
      whyItMatters: "",
      suggestedFix: f.suggestion || "",
    };
  }

  // Build report data using result.summary
  const reportData: ReviewReportData = {
    totalFindings: result.findings.length,
    findingsBySeverity: result.summary.findingsBySeverity as Record<string, number>,
    findingsByCategory: result.summary.findingsByCategory as Record<string, number>,
    breakingChanges: result.summary.breakingChanges.map((bc) => ({
      symbol: bc.symbol,
      filePath: bc.filePath,
      changeType: bc.changeType,
      severity: mapSeverity(bc.severity),
    })),
    testImpacts: result.summary.testImpacts.map((ti) => ({
      testFile: ti.testFile,
      riskLevel: ti.riskLevel,
      impactedSources: ti.impactedSources,
    })),
    riskScore: result.summary.riskScore,
    recommendation: result.summary.recommendation,
    findings: result.findings.map(mapFinding),
    execution: {
      version: "0.1.0",
      mode: "review",
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
    },
  };

  const report = buildReviewReport(reportData);

  const output =
    format === "json"
      ? formatJson(reportData)
      : renderCLI(report, { useColor: true, verbose: true });

  const statusMap: Record<string, ExitCode> = {
    approve: ExitCode.Success,
    "request-changes": ExitCode.GeneralError,
    investigate: ExitCode.ValidationError,
  };

  return { exitCode: statusMap[result.summary.recommendation] || ExitCode.Success, output };
}
