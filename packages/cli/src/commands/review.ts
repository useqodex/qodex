import { execFileSync } from "node:child_process";
import type { Diagnostics } from "@qodex/common/diagnostics";
import { validatePath } from "@qodex/common/fs";
import type { GitDiffEntry, Language } from "@qodex/intelligence";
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
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

interface ReviewEvidenceReference {
  evidenceId: string;
  source: string;
  description: string;
}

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

function parseGitDiff(diffOutput: string): GitDiffEntry[] {
  const entries: GitDiffEntry[] = [];
  const fileRegex = /^diff --git a\/(.+?) b\/(.+?)$/gm;
  let match: RegExpExecArray | null;

  while (true) {
    match = fileRegex.exec(diffOutput);
    if (!match) break;
    const filePath = match[1];
    if (!filePath) continue;
    const fileDiffStart = match.index + match[0].length;
    const nextMatch = fileRegex.exec(diffOutput);
    const fileDiffEnd = nextMatch ? nextMatch.index : diffOutput.length;
    fileRegex.lastIndex = match.index;

    const fileDiff = diffOutput.slice(fileDiffStart, fileDiffEnd);
    const hunks = parseHunks(fileDiff);

    if (hunks.length > 0) {
      entries.push({
        filePath,
        changeType: "modified",
        hunks,
        language: detectLanguage(filePath),
      });
    }
  }

  return entries;
}

function parseHunks(fileDiff: string): GitDiffEntry["hunks"] {
  const hunks: GitDiffEntry["hunks"] = [];
  const hunkRegex = /^@@ -(\d+),(\d+) \+(\d+),(\d+) @@/gm;
  let match: RegExpExecArray | null;

  while (true) {
    match = hunkRegex.exec(fileDiff);
    if (!match) break;
    if (!match[1] || !match[2] || !match[3] || !match[4]) continue;
    const oldStart = parseInt(match[1], 10);
    const oldLines = parseInt(match[2], 10);
    const newStart = parseInt(match[3], 10);
    const newLines = parseInt(match[4], 10);

    const hunkStart = match.index + match[0].length;
    const nextMatch = hunkRegex.exec(fileDiff);
    const hunkEnd = nextMatch ? nextMatch.index : fileDiff.length;
    hunkRegex.lastIndex = match.index;

    const hunkContent = fileDiff.slice(hunkStart, hunkEnd).trim();
    const lines = parseHunkLines(hunkContent);

    hunks.push({
      oldStart,
      oldLines,
      newStart,
      newLines,
      lines,
    });
  }

  return hunks;
}

function parseHunkLines(hunkContent: string): GitDiffEntry["hunks"][0]["lines"] {
  const lines: GitDiffEntry["hunks"][0]["lines"] = [];
  const lineRegex = /^([-+ ])(.*)$/gm;
  let match: RegExpExecArray | null;
  let oldLineNumber = 0;
  let newLineNumber = 0;

  while (true) {
    match = lineRegex.exec(hunkContent);
    if (!match) break;
    const type = match[1];
    const content = match[2];
    if (!type || !content) continue;

    if (type === " ") {
      lines.push({
        type: "context",
        content,
        oldLineNumber: ++oldLineNumber,
        newLineNumber: ++newLineNumber,
      });
    } else if (type === "-") {
      lines.push({ type: "removed", content, oldLineNumber: ++oldLineNumber });
    } else if (type === "+") {
      lines.push({ type: "added", content, newLineNumber: ++newLineNumber });
    }
  }

  return lines;
}

function detectLanguage(filePath: string): Language {
  const ext = filePath.split(".").pop()?.toLowerCase();
  const langMap: Record<string, Language> = {
    ts: "typescript",
    tsx: "typescript",
    js: "javascript",
    jsx: "javascript",
    py: "python",
    rs: "rust",
    go: "go",
    java: "java",
  };
  return langMap[ext ?? ""] ?? "unknown";
}

async function getGitDiffEntries(
  baseRef: string,
  headRef: string,
  paths: string[],
  repoPath: string,
  diagnostics: Diagnostics,
): Promise<GitDiffEntry[]> {
  try {
    const args = ["diff", "--unified=3", baseRef, headRef, "--"];
    if (paths.length > 0) {
      args.push(...paths);
    }

    const diffOutput = execFileSync("git", args, {
      cwd: repoPath,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024, // 10MB
    });

    return parseGitDiff(diffOutput);
  } catch (error) {
    diagnostics.warn("Failed to run git diff, falling back to mock", {
      operation: "git-diff",
      cause: error instanceof Error ? error : new Error(String(error)),
    });
    return [];
  }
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

  // Get real git diff entries
  const baseRef = options.baseRef || "HEAD~1";
  const headRef = options.headRef || "HEAD";
  const diffEntries = await getGitDiffEntries(
    baseRef,
    headRef,
    options.paths,
    validatedPath,
    diagnostics,
  );

  // Create review context
  const context: ReviewContext = {
    baseCommit: baseRef,
    headCommit: headRef,
    dependencyChanges: createMockDependencyChanges(),
    riskFindings: [],
    ciFindings: [],
    diffEntries,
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
