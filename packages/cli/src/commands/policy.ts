import type { Diagnostics } from "@qodex/common/diagnostics";
import type { PolicyDecision, PolicyDecisionValue, RiskFinding, RiskSeverity } from "@qodex/domain";
import { defaultPolicies, PolicyEvaluator, type RiskPolicy } from "@qodex/risk";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

interface PolicyOptions {
  format: OutputFormat | undefined;
  inputFile: string | undefined;
  policiesFile: string | undefined;
  outputFile: string | undefined;
}

function parsePolicyArgs(args: string[]): PolicyOptions {
  const options: PolicyOptions = {
    format: undefined,
    inputFile: undefined,
    policiesFile: undefined,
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
    } else if (arg === "--policies" || arg === "-p") {
      options.policiesFile = args[i + 1];
      i++;
    } else if (arg === "--output" || arg === "-o") {
      options.outputFile = args[i + 1];
      i++;
    }
  }

  return options;
}

async function loadInputData(inputFile: string): Promise<{ findings: RiskFinding[] }> {
  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(inputFile, "utf-8");
    const data = JSON.parse(content);

    if (data.findings && Array.isArray(data.findings)) {
      return { findings: data.findings };
    }

    if (data.riskFindings && Array.isArray(data.riskFindings)) {
      return { findings: data.riskFindings };
    }

    throw new Error("Input file must contain 'findings' or 'riskFindings' array");
  } catch (error) {
    throw new Error(`Failed to load input file: ${error}`);
  }
}

async function loadCustomPolicies(policiesFile: string): Promise<RiskPolicy[]> {
  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(policiesFile, "utf-8");
    const data = JSON.parse(content);

    if (Array.isArray(data)) {
      return data as RiskPolicy[];
    }

    if (data.policies && Array.isArray(data.policies)) {
      return data.policies as RiskPolicy[];
    }

    throw new Error(
      "Policies file must contain an array of policies or object with 'policies' array",
    );
  } catch (error) {
    throw new Error(`Failed to load policies file: ${error}`);
  }
}

function mapPolicyResultToDecision(
  policyResult: ReturnType<PolicyEvaluator["evaluate"]>,
): PolicyDecision {
  const severityOrder: RiskSeverity[] = ["very-low", "low", "moderate", "high", "critical"];
  let decision: PolicyDecisionValue = "PASS";
  const reasonCodes: string[] = [];

  if (policyResult.shouldFail) {
    decision = "BLOCK";
    reasonCodes.push("policy-fail-on-match");
  } else if (policyResult.matched.length > 0) {
    const maxSeverityIdx = Math.max(
      ...policyResult.matched.map((m) => severityOrder.indexOf(m.finding.severity)),
    );
    const maxSeverity = severityOrder[maxSeverityIdx];

    if (maxSeverity === "critical") {
      decision = "BLOCK";
      reasonCodes.push("critical-severity");
    } else if (maxSeverity === "high") {
      decision = "REVIEW_REQUIRED";
      reasonCodes.push("high-severity");
    } else if (maxSeverity === "moderate") {
      decision = "WARN";
      reasonCodes.push("moderate-severity");
    } else {
      decision = "WARN";
      reasonCodes.push("low-severity");
    }
  }

  if (policyResult.matched.length === 0 && policyResult.unmatched.length > 0) {
    decision = "INSUFFICIENT_DATA";
    reasonCodes.push("no-policy-matches");
  }

  return {
    decision,
    reasonCodes,
    findingIds: policyResult.matched.map((m) => m.finding.findingId),
    policyIds: policyResult.policiesApplied,
    engineVersion: "1.0.0",
    generatedAt: new Date().toISOString(),
  };
}

function renderPolicyMarkdown(data: {
  command: string;
  policyDecision: PolicyDecision;
  summary: {
    totalFindings: number;
    matchedFindings: number;
    unmatchedFindings: number;
    policiesApplied: number;
  };
  matched: Array<{
    findingId: string;
    packageName: string;
    severity: string;
    policyId: string;
    policyName: string;
    failOnMatch: boolean;
  }>;
  errors: string[];
}): string {
  const lines: string[] = [];
  lines.push(`# Policy Evaluation Results`);
  lines.push(``);
  lines.push(`**Generated:** ${new Date().toISOString()}`);
  lines.push(``);

  lines.push(`## Summary`);
  lines.push(`- Total findings: ${data.summary.totalFindings}`);
  lines.push(`- Policy violations: ${data.summary.matchedFindings}`);
  lines.push(`- Unmatched findings: ${data.summary.unmatchedFindings}`);
  lines.push(`- Policies applied: ${data.summary.policiesApplied}`);
  lines.push(`- **Decision: ${data.policyDecision.decision}**`);
  lines.push(``);

  if (data.policyDecision.reasonCodes.length > 0) {
    lines.push(`## Reason Codes`);
    for (const code of data.policyDecision.reasonCodes) {
      lines.push(`- ${code}`);
    }
    lines.push(``);
  }

  if (data.matched.length > 0) {
    lines.push(`## Policy Matches`);
    for (const match of data.matched) {
      const failMarker = match.failOnMatch ? " [FAIL]" : "";
      lines.push(`- **${match.policyName}** (${match.policyId})${failMarker}`);
      lines.push(`  - Finding: ${match.findingId}`);
      lines.push(`  - Package: ${match.packageName}`);
      lines.push(`  - Severity: ${match.severity}`);
      lines.push(``);
    }
  } else {
    lines.push(`## Policy Matches`);
    lines.push(`No policy violations detected.`);
    lines.push(``);
  }

  if (data.errors.length > 0) {
    lines.push(`## Errors`);
    for (const error of data.errors) {
      lines.push(`- ${error}`);
    }
    lines.push(``);
  }

  return lines.join("\n");
}

export async function cmdPolicy(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  void diagnostics;
  const options = parsePolicyArgs(args);

  const outputFormat = options.format ?? format;

  let findings: RiskFinding[] = [];
  const errors: string[] = [];

  if (options.inputFile) {
    try {
      const result = await loadInputData(options.inputFile);
      findings = result.findings;
    } catch (error) {
      return {
        exitCode: ExitCode.GeneralError,
        output: `Failed to load input: ${error}`,
      };
    }
  } else {
    errors.push("No input file provided. Use --input to load risk findings.");
  }

  let policies = defaultPolicies;
  if (options.policiesFile) {
    try {
      policies = await loadCustomPolicies(options.policiesFile);
    } catch (error) {
      return {
        exitCode: ExitCode.GeneralError,
        output: `Failed to load policies: ${error}`,
      };
    }
  }

  const policyEvaluator = new PolicyEvaluator(policies);
  const policyResult = policyEvaluator.evaluate(findings);
  const policyDecision = mapPolicyResultToDecision(policyResult);

  const outputData = {
    command: "policy",
    policyDecision,
    summary: {
      totalFindings: findings.length,
      matchedFindings: policyResult.matched.length,
      unmatchedFindings: policyResult.unmatched.length,
      policiesApplied: policyResult.policiesApplied.length,
    },
    matched: policyResult.matched.map((m) => ({
      findingId: m.finding.findingId,
      packageName: m.finding.packageIdentity.name,
      severity: m.finding.severity,
      policyId: m.policy.id,
      policyName: m.policy.name,
      failOnMatch: m.policy.failOnMatch,
    })),
    errors,
  };

  const output =
    outputFormat === "json" ? formatJson(outputData) : renderPolicyMarkdown(outputData);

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

  let exitCode = ExitCode.Success;
  if (policyDecision.decision === "BLOCK") {
    exitCode = ExitCode.ValidationError;
  } else if (policyDecision.decision === "REVIEW_REQUIRED") {
    exitCode = ExitCode.ValidationError;
  }

  return { exitCode, output };
}
