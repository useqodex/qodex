import type { Diagnostics } from "@qodex/common/diagnostics";
import { buildExplainReport, type ExplainReportData, renderCLI } from "@qodex/reporting";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

interface ExplainOptions {
  format: OutputFormat | undefined;
  findingId: string | undefined;
  findingType: "risk" | "policy" | "update" | "ci" | "review" | undefined;
  verbose: boolean;
}

function parseExplainArgs(args: string[]): ExplainOptions {
  const options: ExplainOptions = {
    format: undefined,
    findingId: undefined,
    findingType: undefined,
    verbose: false,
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
    } else if (arg === "--type" || arg === "-t") {
      const next = args[i + 1];
      if (next) {
        options.findingType = next as ExplainOptions["findingType"];
        i++;
      }
    } else if (arg === "--verbose" || arg === "-v") {
      options.verbose = true;
    } else if (!arg.startsWith("--")) {
      options.findingId = arg;
    }
  }

  return options;
}

async function findFinding(
  findingId: string,
  _findingType: ExplainOptions["findingType"],
  _diagnostics: Diagnostics,
): Promise<{
  id: string;
  title: string;
  description: string;
  package: string;
  severity: string;
  category: string;
  recommendation: string;
  ruleId: string;
  sources: string[];
  evidence: Array<{ type: string; description: string }>;
  problem: string;
  whyItMatters: string;
  suggestedFix: string;
  metadata?: Record<string, unknown>;
} | null> {
  // This is a simplified implementation
  // In a real implementation, this would query the relevant engine's findings
  // For now, return mock data based on the finding ID pattern

  if (findingId.startsWith("vuln-") || findingId.startsWith("risk-")) {
    return {
      id: findingId,
      title: `Vulnerability finding: ${findingId}`,
      description: "This package has a known security vulnerability",
      package: findingId.replace(/^(vuln-|risk-)/, "").split("-")[0] || "unknown-package",
      severity: "high",
      category: "vulnerability",
      recommendation: "Upgrade to the fixed version",
      ruleId: findingId,
      sources: ["OSV", "GitHub Advisory Database"],
      evidence: [
        { type: "advisory", description: "CVE-2024-XXXX: Prototype pollution in package" },
        { type: "registry", description: "Fixed in version 2.0.0" },
      ],
      problem: `Security vulnerability detected in ${findingId}`,
      whyItMatters: "This vulnerability could allow attackers to execute arbitrary code",
      suggestedFix: "Upgrade to version 2.0.0 or later",
      metadata: { fixedVersion: "2.0.0", cve: "CVE-2024-XXXX" },
    };
  }

  if (findingId.startsWith("policy-")) {
    return {
      id: findingId,
      title: `Policy violation: ${findingId}`,
      description: "This change violates a configured policy",
      package: findingId.replace(/^policy-/, "").split("-")[0] || "unknown-package",
      severity: "moderate",
      category: "policy",
      recommendation: "Obtain required approval or resolve violation",
      ruleId: findingId,
      sources: ["Policy configuration"],
      evidence: [{ type: "policy", description: "Policy 'no-major-updates' requires approval" }],
      problem: `Policy rule "${findingId}" violated`,
      whyItMatters: "Policy requires approval for major version updates",
      suggestedFix: "Request approval from maintainers or pin to minor version",
      metadata: { policyName: "no-major-updates", requiresApproval: true },
    };
  }

  if (findingId.startsWith("update-")) {
    return {
      id: findingId,
      title: `Dependency update: ${findingId}`,
      description: "A dependency update is available",
      package: findingId.replace(/^update-/, ""),
      severity: "low",
      category: "update",
      recommendation: "Apply update after review",
      ruleId: findingId,
      sources: ["npm registry"],
      evidence: [
        { type: "registry", description: "New version 2.0.0 available" },
        { type: "changelog", description: "Breaking changes in 2.0.0" },
      ],
      problem: `Update available for ${findingId}`,
      whyItMatters: "Minor version update with new features",
      suggestedFix: "Run qodex update to apply",
      metadata: { fromVersion: "1.5.0", toVersion: "2.0.0", updateType: "major" },
    };
  }

  if (findingId.startsWith("ci-") || findingId.startsWith("regression-")) {
    return {
      id: findingId,
      title: `CI regression: ${findingId}`,
      description: "CI check failed, possibly related to dependency changes",
      package: "multiple",
      severity: "high",
      category: "regression",
      recommendation: "Investigate correlated dependency changes",
      ruleId: findingId,
      sources: ["GitHub Actions", "GitLab CI"],
      evidence: [
        { type: "log", description: "Test suite failed after dependency update" },
        { type: "correlation", description: "lodash upgrade correlates with test failures" },
      ],
      problem: `CI check "${findingId}" failed`,
      whyItMatters: "Test failures may be caused by recent dependency updates",
      suggestedFix: "Run qodex ci compare to analyze correlations",
      metadata: { workflowRun: "12345", confidence: 0.85 },
    };
  }

  if (findingId.startsWith("review-")) {
    return {
      id: findingId,
      title: `Code review finding: ${findingId}`,
      description: "A finding from automated code review",
      package: findingId.replace(/^review-/, "").split("-")[0] || "unknown-package",
      severity: "moderate",
      category: "compatibility",
      recommendation: "Review breaking changes and test impacts",
      ruleId: findingId,
      sources: ["Code analysis", "TypeScript compiler"],
      evidence: [
        { type: "code", description: "Breaking change in public API" },
        { type: "test", description: "3 tests affected by this change" },
      ],
      problem: `Breaking change detected in ${findingId}`,
      whyItMatters: "Public API signature changed, consumers may break",
      suggestedFix: "Add deprecation warnings or provide migration guide",
      metadata: { symbol: "publicMethod", changeType: "removed" },
    };
  }

  return null;
}

export async function cmdExplain(
  args: string[],
  format: OutputFormat | undefined,
  _config: QodexConfig,
  _progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseExplainArgs(args);

  if (!options.findingId) {
    return {
      exitCode: ExitCode.Misuse,
      output:
        "Usage: qodex explain <finding-id> [--type <risk|policy|update|ci|review>] [--verbose]\n\nExample:\n  qodex explain risk-lodash-CVE-2024-1234\n  qodex explain policy-no-major-updates --type policy",
    };
  }

  const finding = await findFinding(options.findingId, options.findingType, diagnostics);

  if (!finding) {
    return {
      exitCode: ExitCode.GeneralError,
      output: `Finding not found: ${options.findingId}`,
    };
  }

  const reportData: ExplainReportData = {
    finding,
    verbose: options.verbose,
    executionMeta: {
      version: "0.1.0",
      mode: "explain",
      startTime: new Date().toISOString(),
      durationMs: 0,
    },
  };

  const report = buildExplainReport(reportData);

  const output =
    format === "json"
      ? formatJson(reportData)
      : renderCLI(report, { useColor: true, verbose: true });

  return { exitCode: ExitCode.Success, output };
}
