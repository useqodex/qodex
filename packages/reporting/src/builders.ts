// Report builders for Qodex command outputs
// Produces Renovate-inspired content structures for all GitHub surfaces

import type { DependencyRecord, PackageIdentity, UpdateGroup } from "@qodex/domain";
import type {
  DependencyControl,
  DependencyNote,
  DependencyUpdatePRData,
  DependencyUpdateRow,
  DependencyWarning,
  ExecutionMetadata,
  Finding,
  FindingCategory,
  Metric,
  Report,
  Section,
  Severity,
  Status,
  UpdateType,
} from "./types.js";

export interface ScanReportData {
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: { enabled: boolean; patterns: string[] };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
  execution: ExecutionMetadata;
}

export function buildScanReport(data: ScanReportData): Report {
  const { repository, identities, records, errors, execution } = data;

  const directCount = records.filter((r) => r.direct).length;
  const transitiveCount = records.filter((r) => !r.direct).length;
  const devCount = records.filter((r) => r.dependencyType === "development").length;
  const optionalCount = records.filter((r) => r.dependencyType === "optional").length;
  const peerCount = records.filter((r) => r.dependencyType === "peer").length;

  const summary: Metric[] = [
    { label: "Packages analyzed", value: identities.length },
    { label: "Dependency records", value: records.length },
    { label: "Direct dependencies", value: directCount },
    { label: "Transitive dependencies", value: transitiveCount },
    { label: "Development dependencies", value: devCount },
    { label: "Optional dependencies", value: optionalCount },
    { label: "Peer dependencies", value: peerCount },
    { label: "Lockfile", value: repository.hasLockfile ? "Detected" : "Not found" },
    { label: "Workspaces", value: repository.workspaces.enabled ? "Enabled" : "Disabled" },
  ];

  if (repository.workspaces.enabled && repository.workspaces.patterns.length > 0) {
    summary.push({ label: "Workspace patterns", value: repository.workspaces.patterns.length });
  }

  const sections: Section[] = [];

  if (errors.length > 0) {
    sections.push({
      heading: "Discovery Warnings",
      level: 3,
      content: errors.map((e) => `- ${e}`).join("\n"),
    });
  }

  const status: Status = errors.length > 0 ? "passed-with-warnings" : "passed";

  return {
    title: "Qodex / Dependency Analysis",
    subtitle: `Analysis of ${identities.length} packages in ${repository.path}`,
    status,
    summary,
    sections,
    findings: [],
    execution,
  };
}

export interface RiskReportData {
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: { enabled: boolean; patterns: string[] };
  };
  scannedPackages: number;
  advisoriesFound: number;
  findings: Array<{
    findingId: string;
    category: string;
    severity: Severity;
    score: number;
    confidence: string;
    packageIdentity: PackageIdentity;
    recommendation: string;
    ruleId: string;
    sources: string[];
  }>;
  policyEvaluation: {
    matched: Array<{
      findingId: string;
      packageName: string;
      severity: string;
      policyId: string;
      policyName: string;
      failOnMatch: boolean;
    }>;
    unmatchedCount: number;
    shouldFail: boolean;
  };
  errors: string[];
  execution: ExecutionMetadata;
}

function mapRiskSeverityToCategory(category: string): FindingCategory {
  switch (category) {
    case "vulnerability":
      return "vulnerability";
    case "license":
      return "policy";
    case "maintenance":
      return "configuration";
    case "compatibility":
      return "compatibility";
    default:
      return "security";
  }
}

export function buildRiskReport(data: RiskReportData): Report {
  const { scannedPackages, advisoriesFound, findings, policyEvaluation, errors, execution } = data;

  const totalFindings = findings.length;
  const policyViolations = policyEvaluation.matched.length;
  const shouldFail = policyEvaluation.shouldFail;

  const summary: Metric[] = [
    { label: "Packages scanned", value: scannedPackages },
    { label: "Advisories found", value: advisoriesFound },
    { label: "Total findings", value: totalFindings },
    { label: "Policy violations", value: policyViolations },
    { label: "Policy decision", value: shouldFail ? "Fail" : "Pass" },
  ];

  const sections: Section[] = [];

  if (policyViolations > 0) {
    const violationRows = policyEvaluation.matched
      .map(
        (m) =>
          `| ${m.packageName} | ${m.severity} | ${m.policyName} | ${m.failOnMatch ? "Yes" : "No"} |`,
      )
      .join("\n");

    sections.push({
      heading: "Policy Violations",
      level: 3,
      content: `| Package | Severity | Policy | Fail on Match |\n|---|---:|---|---:|\n${violationRows}`,
    });
  }

  if (errors.length > 0) {
    sections.push({
      heading: "Errors",
      level: 3,
      content: errors.map((e) => `- ${e}`).join("\n"),
    });
  }

  let status: Status = "passed";
  if (shouldFail) status = "failed";
  else if (totalFindings > 0) status = "passed-with-warnings";

  const reportFindings: Finding[] = findings.map((f) => ({
    id: f.findingId,
    category: mapRiskSeverityToCategory(f.category),
    severity: f.severity,
    title: f.recommendation,
    description: f.ruleId,
    package: f.packageIdentity.name,
    evidence: f.sources.map((s) => ({ type: "registry" as const, description: s })),
    recommendation: f.recommendation,
    ruleId: f.ruleId,
    // Graphite-inspired fields
    problem: `Security/advisory issue detected in ${f.packageIdentity.name}`,
    whyItMatters: `Package has ${f.severity} severity advisory (${f.ruleId}) with ${f.confidence} confidence`,
    suggestedFix: f.recommendation,
  }));

  return {
    title: "Qodex / Risk Assessment",
    subtitle: `Risk analysis of ${scannedPackages} packages`,
    status,
    summary,
    sections,
    findings: reportFindings,
    execution,
  };
}

export interface UpdateReportData {
  strategy: string;
  dryRun: boolean;
  planId: string;
  generatedAt: string;
  summary: {
    totalUpdates: number;
    byType: Record<string, number>;
    requiresApproval: number;
    conflicts: number;
    exclusions: number;
  };
  updates: Array<{
    packageIdentity: PackageIdentity;
    fromVersion: string;
    toVersion: string;
    updateType: string;
    requiresApproval: boolean;
  }>;
  groups: UpdateGroup[];
  conflicts: Array<{ reason: string }>;
  exclusions: Array<{ packageIdentity: PackageIdentity; reason: string }>;
  warnings: string[];
  validationRequirements: string[];
  errors: string[];
  execution?: {
    success: boolean;
    appliedUpdates: Array<{
      packageIdentity: { name: string };
      fromVersion: string;
      toVersion: string;
    }>;
    failedUpdates: Array<{
      packageIdentity: { name: string };
      fromVersion: string;
      toVersion: string;
      error: string;
    }>;
    lockfileRegenerated: boolean;
    error?: string;
  };
  executionMeta: ExecutionMetadata;
}

function mapUpdateTypeToSeverity(updateType: string): Severity {
  switch (updateType) {
    case "major":
      return "high";
    case "minor":
      return "moderate";
    case "patch":
      return "low";
    case "security":
      return "critical";
    default:
      return "info";
  }
}

function mapUpdateTypeToUpdateType(type: string): UpdateType {
  switch (type) {
    case "major":
      return "major";
    case "minor":
      return "minor";
    case "patch":
      return "patch";
    case "security":
      return "security";
    default:
      return "compatible";
  }
}

function mapDependencyType(type: string): "production" | "development" | "optional" | "peer" {
  switch (type) {
    case "development":
      return "development";
    case "optional":
      return "optional";
    case "peer":
      return "peer";
    default:
      return "production";
  }
}

export function buildUpdateReport(data: UpdateReportData): Report {
  const {
    strategy,
    dryRun,
    planId,
    summary,
    updates,
    conflicts,
    exclusions,
    warnings,
    validationRequirements,
    errors,
    execution,
    executionMeta,
  } = data;

  const reportSummary: Metric[] = [
    { label: "Strategy", value: strategy },
    { label: "Mode", value: dryRun ? "Dry run" : "Execute" },
    { label: "Plan ID", value: planId },
    { label: "Total updates", value: summary.totalUpdates },
    { label: "Requires approval", value: summary.requiresApproval },
    { label: "Conflicts", value: summary.conflicts },
    { label: "Exclusions", value: summary.exclusions },
  ];

  for (const [type, count] of Object.entries(summary.byType)) {
    if (count > 0) {
      reportSummary.push({ label: `  ${type}`, value: count });
    }
  }

  const sections: Section[] = [];

  // Build Renovate-style Dependency Update PR data
  const dependencyUpdateRows: DependencyUpdateRow[] = updates.map((u) => ({
    package: u.packageIdentity.name,
    type: mapDependencyType(u.updateType), // simplified mapping
    updateType: mapUpdateTypeToUpdateType(u.updateType),
    currentVersion: u.fromVersion,
    targetVersion: u.toVersion,
    change: `${u.fromVersion} → ${u.toVersion}`,
    pending: u.requiresApproval ? "awaiting-approval" : "ready",
    qodex: {
      riskAssessment: {
        level: mapUpdateTypeToSeverity(u.updateType),
        score: 50,
        categories: [],
        factors: [],
      },
      compatibility: { status: u.updateType === "major" ? "breaking" : "compatible" },
      securityStatus: { vulnerable: false, advisories: [] },
    },
  }));

  const dependencyWarnings: DependencyWarning[] = warnings.map((w) => ({
    type: "other" as const,
    title: "Warning",
    description: w,
  }));

  const dependencyNotes: DependencyNote[] = [
    ...(validationRequirements.length > 0
      ? [
          {
            type: "configuration" as const,
            title: "Validation Requirements",
            description: validationRequirements.join("; "),
          },
        ]
      : []),
    ...(conflicts.length > 0
      ? [
          {
            type: "other" as const,
            title: "Conflicts Detected",
            description: conflicts.map((c) => c.reason).join("; "),
          },
        ]
      : []),
  ];

  const dependencyControls: DependencyControl[] = [
    {
      id: "approve-all",
      label: "Approve all updates",
      type: "approve",
      enabled: !dryRun && summary.requiresApproval > 0,
      requiresConfirmation: true,
    },
    {
      id: "retry-failed",
      label: "Retry failed updates",
      type: "retry",
      enabled: execution !== undefined && !execution.success,
      requiresConfirmation: true,
    },
  ];

  // Add dependency update PR data to report for PR renderer
  const dependencyUpdatePR: DependencyUpdatePRData = {
    header: {
      title: "Qodex Dependency Updates",
      strategy,
      mode: dryRun ? "dry-run" : "execute",
      baseBranch: "main",
      headBranch: "qodex/dependency-updates",
      repository: "useqodex/qodex",
    },
    dependencies: dependencyUpdateRows,
    warnings: dependencyWarnings,
    notes: dependencyNotes,
    changelogs: [],
    configuration: {
      updateRules: [],
      groupRules: [],
      approvalRules: [],
    },
    controls: dependencyControls,
    footer: {
      generatedBy: "Qodex",
      version: executionMeta.version,
      timestamp: new Date().toISOString(),
      links: [],
    },
  };

  if (updates.length > 0) {
    const updateRows = updates
      .slice(0, 50)
      .map(
        (u) =>
          `| ${u.packageIdentity.name} | ${u.fromVersion} | ${u.toVersion} | ${u.updateType} | ${u.requiresApproval ? "Yes" : "No"} |`,
      )
      .join("\n");

    sections.push({
      heading: "Planned Updates",
      level: 3,
      content: `| Package | Current | Target | Type | Approval |\n|---|---|---|---:|---:|\n${updateRows}`,
    });

    if (updates.length > 50) {
      sections.push({
        heading: "",
        level: 3,
        content: `*… and ${updates.length - 50} more updates*`,
      });
    }
  }

  if (conflicts.length > 0) {
    sections.push({
      heading: "Conflicts",
      level: 3,
      content: conflicts.map((c) => `- ${c.reason}`).join("\n"),
    });
  }

  if (exclusions.length > 0) {
    sections.push({
      heading: "Exclusions",
      level: 3,
      content: exclusions.map((e) => `- ${e.packageIdentity.name}: ${e.reason}`).join("\n"),
    });
  }

  if (warnings.length > 0) {
    sections.push({
      heading: "Warnings",
      level: 3,
      content: warnings.map((w) => `- ${w}`).join("\n"),
    });
  }

  if (validationRequirements.length > 0) {
    sections.push({
      heading: "Validation Requirements",
      level: 3,
      content: validationRequirements.map((v) => `- ${v}`).join("\n"),
    });
  }

  if (execution) {
    if (execution.success) {
      sections.push({
        heading: "Execution Result",
        level: 3,
        content: `✅ Update execution completed successfully. ${execution.appliedUpdates.length} updates applied.`,
      });
    } else {
      sections.push({
        heading: "Execution Result",
        level: 3,
        content: `❌ Update execution failed: ${execution.error || "Unknown error"}`,
      });
    }

    if (execution.appliedUpdates.length > 0) {
      sections.push({
        heading: "Applied Updates",
        level: 3,
        content: execution.appliedUpdates
          .map((u) => `- ${u.packageIdentity.name}: ${u.fromVersion} → ${u.toVersion}`)
          .join("\n"),
      });
    }

    if (execution.failedUpdates.length > 0) {
      sections.push({
        heading: "Failed Updates",
        level: 3,
        content: execution.failedUpdates
          .map((u) => `- ${u.packageIdentity.name}: ${u.fromVersion} → ${u.toVersion} (${u.error})`)
          .join("\n"),
      });
    }

    if (execution.lockfileRegenerated) {
      sections.push({
        heading: "",
        level: 3,
        content: "📦 Lockfile regenerated",
      });
    }
  }

  if (errors.length > 0) {
    sections.push({
      heading: "Errors",
      level: 3,
      content: errors.map((e) => `- ${e}`).join("\n"),
    });
  }

  let status: Status = "passed";
  if (execution && !execution.success) status = "failed";
  else if (errors.length > 0) status = "passed-with-warnings";

  const reportFindings: Finding[] = updates.map((u) => ({
    id: `update-${u.packageIdentity.name}`,
    category: "update",
    severity: mapUpdateTypeToSeverity(u.updateType),
    title: `${u.packageIdentity.name}: ${u.fromVersion} → ${u.toVersion}`,
    description: `${u.updateType} update`,
    package: u.packageIdentity.name,
    recommendation: u.requiresApproval ? "Requires approval before applying" : "Ready to apply",
    problem: `Dependency update available for ${u.packageIdentity.name}`,
    whyItMatters: `${u.updateType} update from ${u.fromVersion} to ${u.toVersion}${u.requiresApproval ? " (requires approval)" : ""}`,
    suggestedFix: u.requiresApproval
      ? "Approve via Dependency Dashboard"
      : "Apply update via Qodex",
  }));

  // Attach PR data for PR renderer
  const report: Report = {
    title: "Qodex / Dependency Updates",
    subtitle: dryRun ? "Update plan (dry run)" : "Update execution",
    status,
    summary: reportSummary,
    sections,
    findings: reportFindings,
    execution: executionMeta,
    dependencyUpdatePR,
  };

  return report;
}

export interface ReviewReportData {
  totalFindings: number;
  findingsBySeverity: Record<string, number>;
  findingsByCategory: Record<string, number>;
  breakingChanges: Array<{
    symbol: string;
    filePath: string;
    changeType: string;
    severity: string;
  }>;
  testImpacts: Array<{
    testFile: string;
    riskLevel: "high" | "medium" | "low";
    impactedSources: string[];
  }>;
  riskScore: number;
  recommendation: "approve" | "request-changes" | "investigate";
  findings: Finding[];
  execution: ExecutionMetadata;
}

function mapReviewSeverity(severity: string): Severity {
  switch (severity) {
    case "critical":
      return "critical";
    case "high":
      return "high";
    case "medium":
      return "moderate";
    case "low":
      return "low";
    case "info":
      return "info";
    default:
      return "info";
  }
}

function mapReviewCategory(category: string): FindingCategory {
  switch (category) {
    case "dependency":
      return "dependency";
    case "manifest":
      return "manifest";
    case "lockfile":
      return "lockfile";
    case "compatibility":
      return "compatibility";
    case "security":
      return "security";
    case "regression":
      return "regression";
    case "style":
      return "style";
    case "performance":
      return "performance";
    default:
      return "configuration";
  }
}

export function buildReviewReport(data: ReviewReportData): Report {
  const {
    totalFindings,
    findingsBySeverity,
    breakingChanges,
    testImpacts,
    riskScore,
    recommendation,
    findings,
    execution,
  } = data;

  const summary: Metric[] = [
    { label: "Total findings", value: totalFindings },
    { label: "Risk score", value: `${riskScore}/100` },
    { label: "Recommendation", value: recommendation.toUpperCase() },
  ];

  for (const [severity, count] of Object.entries(findingsBySeverity)) {
    if (count > 0) {
      summary.push({ label: `  ${severity}`, value: count });
    }
  }

  const sections: Section[] = [];

  if (breakingChanges.length > 0) {
    const bcRows = breakingChanges
      .map((bc) => `| ${bc.symbol} | ${bc.filePath} | ${bc.changeType} | ${bc.severity} |`)
      .join("\n");

    sections.push({
      heading: "Breaking Changes",
      level: 3,
      content: `| Symbol | File | Change Type | Severity |\n|---|---|---|---:|\n${bcRows}`,
    });
  }

  if (testImpacts.length > 0) {
    const tiRows = testImpacts
      .map((ti) => `| ${ti.testFile} | ${ti.riskLevel} | ${ti.impactedSources.join(", ")} |`)
      .join("\n");

    sections.push({
      heading: "Test Impacts",
      level: 3,
      content: `| Test File | Risk Level | Impacted Sources |\n|---|---:|---|\n${tiRows}`,
    });
  }

  const statusMap: Record<string, Status> = {
    approve: "passed",
    "request-changes": "failed",
    investigate: "passed-with-warnings",
  };

  const reportFindings: Finding[] = findings.map((f) => ({
    ...f,
    severity: mapReviewSeverity(f.severity),
    category: mapReviewCategory(f.category),
  }));

  return {
    title: "Qodex / Code Review",
    subtitle: `Review of ${totalFindings} findings (risk score: ${riskScore}/100)`,
    status: statusMap[recommendation] || "passed",
    summary,
    sections,
    findings: reportFindings,
    execution,
  };
}

export interface CIRegressionReportData {
  workflowRunId: string;
  failedChecks: Array<{
    name: string;
    classification: string;
    confidence: number;
    description: string;
    affectedTests: string[];
    evidence: string[];
  }>;
  correlations: Array<{
    dependencyChange: string;
    testFailure: string;
    confidence: number;
  }>;
  execution: ExecutionMetadata;
}

export function buildCIRegressionReport(data: CIRegressionReportData): Report {
  const { workflowRunId, failedChecks, correlations, execution } = data;

  const summary: Metric[] = [
    { label: "Workflow run", value: workflowRunId },
    { label: "Failed checks", value: failedChecks.length },
    { label: "Correlations found", value: correlations.length },
  ];

  const sections: Section[] = [];

  if (failedChecks.length > 0) {
    const fcRows = failedChecks
      .slice(0, 20)
      .map(
        (fc) =>
          `| ${fc.name} | ${fc.classification} | ${(fc.confidence * 100).toFixed(0)}% | ${fc.description} |`,
      )
      .join("\n");

    sections.push({
      heading: "Failed Checks",
      level: 3,
      content: `| Check | Classification | Confidence | Description |\n|---|---|---:|---|\n${fcRows}`,
    });
  }

  if (correlations.length > 0) {
    const corrRows = correlations
      .map(
        (c) => `| ${c.dependencyChange} | ${c.testFailure} | ${(c.confidence * 100).toFixed(0)}% |`,
      )
      .join("\n");

    sections.push({
      heading: "Dependency Correlations",
      level: 3,
      content: `| Dependency Change | Test Failure | Confidence |\n|---|---|---:|\n${corrRows}`,
    });
  }

  const findings: Finding[] = failedChecks.map((fc) => ({
    id: fc.name,
    category: "regression",
    severity: fc.confidence > 0.8 ? "high" : fc.confidence > 0.5 ? "moderate" : "low",
    title: fc.description,
    description: `${fc.classification} (${(fc.confidence * 100).toFixed(0)}% confidence)`,
    evidence: fc.evidence.map((e) => ({ type: "log" as const, description: e })),
    recommendation: "Investigate related dependency changes",
    problem: `CI check "${fc.name}" failed`,
    whyItMatters: `Failure classified as ${fc.classification} with ${(fc.confidence * 100).toFixed(0)}% confidence`,
    suggestedFix: "Check dependency changes correlated with this failure",
  }));

  return {
    title: "Qodex / CI Regression Analysis",
    subtitle: `Analysis of workflow run ${workflowRunId}`,
    status: failedChecks.length > 0 ? "failed" : "passed",
    summary,
    sections,
    findings,
    execution,
  };
}

export interface PolicyReportData {
  decision: "allow" | "deny" | "warn";
  policyName: string;
  evaluationResult: "pass" | "fail" | "warn";
  violatedRules: Array<{
    rule: string;
    severity: string;
    message: string;
    package: string;
  }>;
  requiredApprovals: string[];
  evidence: string[];
  execution: ExecutionMetadata;
}

export function buildPolicyReport(data: PolicyReportData): Report {
  const {
    decision,
    policyName,
    evaluationResult,
    violatedRules,
    requiredApprovals,
    evidence,
    execution,
  } = data;

  const summary: Metric[] = [
    { label: "Policy", value: policyName },
    { label: "Decision", value: decision.toUpperCase() },
    { label: "Evaluation", value: evaluationResult },
    { label: "Violated rules", value: violatedRules.length },
    { label: "Required approvals", value: requiredApprovals.length },
  ];

  const sections: Section[] = [];

  if (violatedRules.length > 0) {
    const vrRows = violatedRules
      .map((vr) => `| ${vr.rule} | ${vr.severity} | ${vr.package} | ${vr.message} |`)
      .join("\n");

    sections.push({
      heading: "Violated Rules",
      level: 3,
      content: `| Rule | Severity | Package | Message |\n|---|---:|---|---|\n${vrRows}`,
    });
  }

  if (requiredApprovals.length > 0) {
    sections.push({
      heading: "Required Approvals",
      level: 3,
      content: requiredApprovals.map((a) => `- ${a}`).join("\n"),
    });
  }

  if (evidence.length > 0) {
    sections.push({
      heading: "Evidence",
      level: 3,
      content: evidence.map((e) => `- ${e}`).join("\n"),
    });
  }

  const statusMap: Record<string, Status> = {
    allow: "passed",
    deny: "failed",
    warn: "passed-with-warnings",
  };

  const findings: Finding[] = violatedRules.map((vr) => ({
    id: `policy-${vr.rule}`,
    category: "policy",
    severity: vr.severity as Severity,
    title: vr.message,
    description: `Policy rule: ${vr.rule}`,
    package: vr.package,
    recommendation: "Obtain required approval or resolve violation",
    problem: `Policy rule "${vr.rule}" violated`,
    whyItMatters: `${vr.message} (severity: ${vr.severity})`,
    suggestedFix: "Obtain required approval or resolve the violation",
  }));

  return {
    title: "Qodex / Policy Evaluation",
    subtitle: `Policy: ${policyName} — ${decision.toUpperCase()}`,
    status: statusMap[decision] || "passed",
    summary,
    sections,
    findings,
    execution,
  };
}
