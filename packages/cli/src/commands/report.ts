import type { Diagnostics } from "@qodex/common/diagnostics";
import type {
  CiFinding,
  EvidenceRecord,
  PolicyDecision,
  ReviewFinding,
  RiskFinding,
} from "@qodex/domain";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

interface ReportInput {
  command: "scan" | "risk" | "update" | "full";
  repository?: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: { enabled: boolean; patterns: string[] };
  };
  summary?: {
    totalPackages?: number;
    directPackages?: number;
    outdatedPackages?: number;
    vulnerablePackages?: number;
    scannedPackages?: number;
    advisoriesFound?: number;
    totalFindings?: number;
    policyViolations?: number;
    shouldFail?: boolean;
  };
  findings?: RiskFinding[];
  ciFindings?: CiFinding[];
  reviewFindings?: ReviewFinding[];
  policyDecision?: PolicyDecision;
  updatePlan?: {
    updates: Array<{
      packageName: string;
      currentVersion: string;
      targetVersion: string;
      updateType: string;
      breakingChanges: string[];
      changelogUrl?: string;
    }>;
    summary: {
      total: number;
      compatible: number;
      minor: number;
      major: number;
    };
  };
  errors?: string[];
  warnings?: string[];
}

interface ReportOptions {
  format: OutputFormat | undefined;
  inputFile: string | undefined;
  type: "scan" | "risk" | "update" | "full";
  includeRecommendations: boolean;
  outputFile: string | undefined;
}

function parseReportArgs(args: string[]): ReportOptions {
  const options: ReportOptions = {
    format: undefined,
    inputFile: undefined,
    type: "full",
    includeRecommendations: true,
    outputFile: undefined,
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
    } else if (arg === "--input" || arg === "-i") {
      options.inputFile = args[i + 1];
      i++;
    } else if (arg === "--type") {
      const next = args[i + 1];
      if (next === "scan" || next === "risk" || next === "update" || next === "full") {
        options.type = next;
        i++;
      }
    } else if (arg === "--no-recommendations") {
      options.includeRecommendations = false;
    } else if (arg === "--output" || arg === "-o") {
      options.outputFile = args[i + 1];
      i++;
    }
  }

  return options;
}

async function loadInputData(inputFile?: string): Promise<ReportInput | null> {
  if (!inputFile) {
    return null;
  }

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(inputFile, "utf-8");
    return JSON.parse(content) as ReportInput;
  } catch (error) {
    throw new Error(`Failed to load input file: ${error}`);
  }
}

export async function cmdReport(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  void diagnostics;
  const options = parseReportArgs(args);
  const outputFormat = options.format ?? format;

  let inputData: ReportInput | null = null;

  if (options.inputFile) {
    inputData = await loadInputData(options.inputFile);
    if (!inputData) {
      return {
        exitCode: ExitCode.GeneralError,
        output: "Failed to load input data",
      };
    }
  }

  // If no input file, return a placeholder report structure
  if (!inputData) {
    const placeholderData: ReportInput = {
      command: "scan",
      summary: {
        totalPackages: 0,
        scannedPackages: 0,
        totalFindings: 0,
        policyViolations: 0,
      },
      findings: [],
      errors: [],
      warnings: ["No input data provided. Use --input to load scan/risk/update results."],
    };

    const output =
      outputFormat === "json"
        ? formatJson(placeholderData)
        : renderReportMarkdown(placeholderData, options);

    return { exitCode: ExitCode.Success, output };
  }

  // Filter findings based on report type
  const filteredData = filterByType(inputData, options.type);

  const output =
    outputFormat === "json"
      ? formatJson(filteredData)
      : renderReportMarkdown(filteredData, options);

  if (options.outputFile) {
    try {
      const fs = await import("node:fs/promises");
      await fs.writeFile(options.outputFile, output, "utf-8");
    } catch (error) {
      return {
        exitCode: ExitCode.GeneralError,
        output: `Failed to write output file: ${error}`,
      };
    }
  }

  return { exitCode: ExitCode.Success, output };
}

function filterByType(data: ReportInput, type: ReportOptions["type"]): ReportInput {
  if (type === "full") {
    return data;
  }

  const filtered: ReportInput = { ...data };

  if (type === "scan") {
    delete filtered.findings;
    delete filtered.ciFindings;
    delete filtered.reviewFindings;
    delete filtered.policyDecision;
    delete filtered.updatePlan;
  } else if (type === "risk") {
    delete filtered.ciFindings;
    delete filtered.reviewFindings;
    delete filtered.updatePlan;
  } else if (type === "update") {
    delete filtered.findings;
    delete filtered.ciFindings;
    delete filtered.reviewFindings;
    delete filtered.policyDecision;
  }

  return filtered;
}

function renderReportMarkdown(data: ReportInput, options: ReportOptions): string {
  const lines: string[] = [];

  lines.push(`# Qodex ${data.command.charAt(0).toUpperCase() + data.command.slice(1)} Report`);
  lines.push(``);
  lines.push(`**Generated:** ${new Date().toISOString()}`);
  lines.push(`**Type:** ${options.type}`);
  lines.push(``);

  if (data.repository) {
    lines.push(`## Repository`);
    lines.push(`- Path: ${data.repository.path}`);
    lines.push(`- Manifest: ${data.repository.packageJsonPath}`);
    lines.push(`- Lockfile: ${data.repository.packageLockPath ?? "none"}`);
    lines.push(`- Workspaces: ${data.repository.workspaces.enabled ? "enabled" : "disabled"}`);
    lines.push(``);
  }

  if (data.summary) {
    lines.push(`## Summary`);
    if (data.summary.totalPackages !== undefined) {
      lines.push(`- Total packages: ${data.summary.totalPackages}`);
    }
    if (data.summary.directPackages !== undefined) {
      lines.push(`- Direct packages: ${data.summary.directPackages}`);
    }
    if (data.summary.outdatedPackages !== undefined) {
      lines.push(`- Outdated packages: ${data.summary.outdatedPackages}`);
    }
    if (data.summary.vulnerablePackages !== undefined) {
      lines.push(`- Vulnerable packages: ${data.summary.vulnerablePackages}`);
    }
    if (data.summary.scannedPackages !== undefined) {
      lines.push(`- Scanned packages: ${data.summary.scannedPackages}`);
    }
    if (data.summary.advisoriesFound !== undefined) {
      lines.push(`- Advisories found: ${data.summary.advisoriesFound}`);
    }
    if (data.summary.totalFindings !== undefined) {
      lines.push(`- Total findings: ${data.summary.totalFindings}`);
    }
    if (data.summary.policyViolations !== undefined) {
      lines.push(`- Policy violations: ${data.summary.policyViolations}`);
    }
    if (data.summary.shouldFail !== undefined) {
      lines.push(`- CI should fail: ${data.summary.shouldFail ? "YES" : "NO"}`);
    }
    lines.push(``);
  }

  if (
    data.findings &&
    data.findings.length > 0 &&
    (options.type === "risk" || options.type === "full")
  ) {
    lines.push(`## Risk Findings`);
    for (const finding of data.findings) {
      lines.push(`### ${finding.findingId}`);
      lines.push(
        `- **Package**: ${finding.packageIdentity.name} (${finding.packageIdentity.canonicalId})`,
      );
      lines.push(`- **Category**: ${finding.category}`);
      lines.push(`- **Severity**: ${finding.severity} (score: ${finding.score})`);
      lines.push(`- **Confidence**: ${finding.confidence}`);
      lines.push(`- **Rule**: ${finding.ruleId}`);
      lines.push(`- **Recommendation**: ${finding.recommendation}`);
      if (options.includeRecommendations && finding.evidence && finding.evidence.length > 0) {
        lines.push(
          `- **Evidence**: ${finding.evidence.map((e: EvidenceRecord) => e.evidenceId).join(", ")}`,
        );
      }
      lines.push(``);
    }
  }

  if (data.ciFindings && data.ciFindings.length > 0 && options.type === "full") {
    lines.push(`## CI Findings`);
    for (const finding of data.ciFindings) {
      lines.push(`### ${finding.findingId}`);
      lines.push(`- **Classification**: ${finding.classification}`);
      lines.push(`- **Failure Type**: ${finding.failureType}`);
      lines.push(`- **Failed Test**: ${finding.failedTest ?? "unknown"}`);
      if (finding.affectedPackage) {
        lines.push(
          `- **Package**: ${finding.affectedPackage.name} (${finding.affectedPackage.canonicalId})`,
        );
      }
      lines.push(`- **Related Commit**: ${finding.relatedCommit ?? "unknown"}`);
      lines.push(`- **Confidence**: ${finding.confidence}`);
      if (finding.evidence.length > 0) {
        lines.push(
          `- **Evidence**: ${finding.evidence.map((e: EvidenceRecord) => e.evidenceId).join(", ")}`,
        );
      }
      lines.push(``);
    }
  }

  if (data.reviewFindings && data.reviewFindings.length > 0 && options.type === "full") {
    lines.push(`## Review Findings`);
    for (const finding of data.reviewFindings) {
      lines.push(`### ${finding.findingId}`);
      lines.push(`- **Title**: ${finding.title}`);
      lines.push(`- **Description**: ${finding.description}`);
      lines.push(`- **Category**: ${finding.category}`);
      lines.push(`- **Severity**: ${finding.severity}`);
      lines.push(`- **Confidence**: ${finding.confidence}`);
      lines.push(`- **File**: ${finding.filePath}`);
      if (finding.line !== undefined) {
        lines.push(`- **Line**: ${finding.line}`);
      }
      lines.push(`- **Recommendation**: ${finding.recommendation}`);
      if (finding.relatedFindingIds.length > 0) {
        lines.push(`- **Related**: ${finding.relatedFindingIds.join(", ")}`);
      }
      lines.push(``);
    }
  }

  if (
    data.updatePlan &&
    data.updatePlan.updates.length > 0 &&
    (options.type === "update" || options.type === "full")
  ) {
    lines.push(`## Update Plan`);
    lines.push(`- Total updates: ${data.updatePlan.summary.total}`);
    lines.push(`  - Compatible: ${data.updatePlan.summary.compatible}`);
    lines.push(`  - Minor: ${data.updatePlan.summary.minor}`);
    lines.push(`  - Major: ${data.updatePlan.summary.major}`);
    lines.push(``);
    lines.push(`| Package | Current | Target | Type | Breaking Changes |`);
    lines.push(`|---------|---------|--------|------|------------------|`);
    for (const update of data.updatePlan.updates) {
      const breaking = update.breakingChanges.length > 0 ? "YES" : "NO";
      lines.push(
        `| ${update.packageName} | ${update.currentVersion} | ${update.targetVersion} | ${update.updateType} | ${breaking} |`,
      );
    }
    lines.push(``);
  }

  if (data.policyDecision && options.type === "full") {
    lines.push(`## Policy Decision`);
    lines.push(`- **Decision**: ${data.policyDecision.decision}`);
    lines.push(`- **Reason Codes**: ${data.policyDecision.reasonCodes.join(", ") || "none"}`);
    lines.push(`- **Finding IDs**: ${data.policyDecision.findingIds.join(", ") || "none"}`);
    lines.push(`- **Policy IDs**: ${data.policyDecision.policyIds.join(", ") || "none"}`);
    lines.push(`- **Engine Version**: ${data.policyDecision.engineVersion}`);
    lines.push(`- **Generated**: ${data.policyDecision.generatedAt}`);
    lines.push(``);
  }

  if (data.warnings && data.warnings.length > 0) {
    lines.push(`## Warnings`);
    for (const warning of data.warnings) {
      lines.push(`- ${warning}`);
    }
    lines.push(``);
  }

  if (data.errors && data.errors.length > 0) {
    lines.push(`## Errors`);
    for (const error of data.errors) {
      lines.push(`- ${error}`);
    }
    lines.push(``);
  }

  return lines.join("\n");
}
