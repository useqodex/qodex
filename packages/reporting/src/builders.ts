// Report builders for Qodex command outputs
// Produces Renovate-inspired content structures for all GitHub surfaces

import type { DependencyRecord, PackageIdentity, UpdateGroup } from "@qodex/domain";
import type {
  DependencyControl,
  DependencyNote,
  DependencyUpdatePRData,
  DependencyUpdateRow,
  DependencyWarning,
  Evidence,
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

export interface DiffReportData {
  base: { path: string; dependencyCount: number };
  head: { path: string; dependencyCount: number };
  added: Array<{ name: string; version: string; type: string }>;
  removed: Array<{ name: string; version: string; type: string }>;
  changed: Array<{ name: string; from: string; to: string; type: string }>;
  unchanged: number;
  summary: {
    totalAdded: number;
    totalRemoved: number;
    totalChanged: number;
    totalUnchanged: number;
  };
  executionMeta: ExecutionMetadata;
}

export function buildDiffReport(data: DiffReportData): Report {
  const { base, head, added, removed, changed, summary, executionMeta } = data;

  const reportSummary: Metric[] = [
    { label: "Base", value: `${base.path} (${base.dependencyCount} deps)` },
    { label: "Head", value: `${head.path} (${head.dependencyCount} deps)` },
    { label: "Added", value: summary.totalAdded },
    { label: "Removed", value: summary.totalRemoved },
    { label: "Changed", value: summary.totalChanged },
    { label: "Unchanged", value: summary.totalUnchanged },
  ];

  const sections: Section[] = [];

  if (added.length > 0) {
    const addedRows = added.map((a) => `| ${a.name} | ${a.version} | ${a.type} |`).join("\n");
    sections.push({
      heading: "Added Dependencies",
      level: 3,
      content: `| Package | Version | Type |\n|---|---|---|\n${addedRows}`,
    });
  }

  if (removed.length > 0) {
    const removedRows = removed.map((r) => `| ${r.name} | ${r.version} | ${r.type} |`).join("\n");
    sections.push({
      heading: "Removed Dependencies",
      level: 3,
      content: `| Package | Version | Type |\n|---|---|---|\n${removedRows}`,
    });
  }

  if (changed.length > 0) {
    const changedRows = changed
      .map((c) => `| ${c.name} | ${c.from} | ${c.to} | ${c.type} |`)
      .join("\n");
    sections.push({
      heading: "Changed Dependencies",
      level: 3,
      content: `| Package | From | To | Type |\n|---|---|---|---|\n${changedRows}`,
    });
  }

  const hasChanges = added.length > 0 || removed.length > 0 || changed.length > 0;
  const status: Status = hasChanges ? "failed" : "passed";

  const reportFindings: Finding[] = [
    ...added.map((a) => ({
      id: `diff-added-${a.name}`,
      category: "update" as FindingCategory,
      severity: "info" as Severity,
      title: `Added: ${a.name}@${a.version}`,
      description: `New ${a.type} dependency added`,
      package: a.name,
      recommendation: "Review new dependency",
      problem: `New dependency ${a.name}@${a.version} added`,
      whyItMatters: `Dependency was not present in base`,
      suggestedFix: "Review and approve new dependency",
    })),
    ...removed.map((r) => ({
      id: `diff-removed-${r.name}`,
      category: "update" as FindingCategory,
      severity: "moderate" as Severity,
      title: `Removed: ${r.name}@${r.version}`,
      description: `${r.type} dependency removed`,
      package: r.name,
      recommendation: "Verify removal is intentional",
      problem: `Dependency ${r.name}@${r.version} removed`,
      whyItMatters: `Dependency was present in base but not in head`,
      suggestedFix: "Confirm removal was intentional",
    })),
    ...changed.map((c) => ({
      id: `diff-changed-${c.name}`,
      category: "update" as FindingCategory,
      severity: (c.from.split(".")[0] !== c.to.split(".")[0] ? "high" : "moderate") as Severity,
      title: `Changed: ${c.name} ${c.from} → ${c.to}`,
      description: `${c.type} dependency version changed`,
      package: c.name,
      recommendation:
        c.from.split(".")[0] !== c.to.split(".")[0] ? "Review breaking changes" : "Review changes",
      problem: `Dependency ${c.name} version changed from ${c.from} to ${c.to}`,
      whyItMatters: `${c.type} dependency updated${c.from.split(".")[0] !== c.to.split(".")[0] ? " (major version change)" : ""}`,
      suggestedFix:
        c.from.split(".")[0] !== c.to.split(".")[0]
          ? "Review breaking changes before merging"
          : "Verify compatibility",
    })),
  ];

  return {
    title: "Qodex / Dependency Diff",
    subtitle: `Comparing ${base.path} → ${head.path}`,
    status,
    summary: reportSummary,
    sections,
    findings: reportFindings,
    execution: executionMeta,
  };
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
    category: "policy" as FindingCategory,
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

export interface ExplainReportData {
  finding: {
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
  };
  verbose: boolean;
  executionMeta: ExecutionMetadata;
}

function mapExplainSeverity(severity: string): Severity {
  switch (severity) {
    case "critical":
      return "critical";
    case "high":
      return "high";
    case "moderate":
      return "moderate";
    case "low":
      return "low";
    case "info":
      return "info";
    default:
      return "info";
  }
}

function mapExplainCategory(category: string): FindingCategory {
  switch (category) {
    case "vulnerability":
      return "vulnerability";
    case "policy":
      return "policy";
    case "update":
      return "update";
    case "regression":
      return "regression";
    case "compatibility":
      return "compatibility";
    default:
      return "configuration";
  }
}

export function buildExplainReport(data: ExplainReportData): Report {
  const { finding, verbose, executionMeta } = data;

  const summary: Metric[] = [
    { label: "Finding ID", value: finding.id },
    { label: "Package", value: finding.package },
    { label: "Severity", value: finding.severity },
    { label: "Category", value: finding.category },
  ];

  const sections: Section[] = [];

  sections.push({
    heading: "Description",
    level: 3,
    content: finding.description,
  });

  if (finding.problem) {
    sections.push({
      heading: "Problem",
      level: 3,
      content: finding.problem,
    });
  }

  if (finding.whyItMatters) {
    sections.push({
      heading: "Why It Matters",
      level: 3,
      content: finding.whyItMatters,
    });
  }

  if (finding.suggestedFix) {
    sections.push({
      heading: "Suggested Fix",
      level: 3,
      content: finding.suggestedFix,
    });
  }

  if (finding.sources.length > 0) {
    sections.push({
      heading: "Sources",
      level: 3,
      content: finding.sources.map((s) => `- ${s}`).join("\n"),
    });
  }

  if (finding.evidence.length > 0) {
    const evidenceContent = finding.evidence
      .map((e) => `- **${e.type}**: ${e.description}`)
      .join("\n");
    sections.push({
      heading: "Evidence",
      level: 3,
      content: evidenceContent,
    });
  }

  if (verbose && finding.metadata) {
    sections.push({
      heading: "Metadata",
      level: 3,
      content: Object.entries(finding.metadata)
        .map(([k, v]) => `- **${k}**: ${String(v)}`)
        .join("\n"),
    });
  }

  const reportFindings: Finding[] = [
    {
      id: finding.id,
      category: mapExplainCategory(finding.category),
      severity: mapExplainSeverity(finding.severity),
      title: finding.title,
      description: finding.description,
      package: finding.package,
      recommendation: finding.recommendation,
      evidence: finding.evidence.map((e) => ({
        type: e.type as Evidence["type"],
        description: e.description,
      })),
      ruleId: finding.ruleId,
      problem: finding.problem,
      whyItMatters: finding.whyItMatters,
      suggestedFix: finding.suggestedFix,
    },
  ];

  return {
    title: "Qodex / Explain Finding",
    subtitle: finding.title,
    status: "passed",
    summary,
    sections,
    findings: reportFindings,
    execution: executionMeta,
  };
}

export interface CICompareReportData {
  baseRun: {
    id: number;
    name: string;
    conclusion: string;
    headSha: string;
  };
  headRun: {
    id: number;
    name: string;
    conclusion: string;
    headSha: string;
  };
  comparison: {
    statusChange: "improved" | "regressed" | "unchanged";
    newFailures: string[];
    fixedFailures: string[];
  };
  dependencyChanges: Array<{
    package: string;
    from: string;
    to: string;
    type: string;
  }>;
  testCorrelations: Array<{
    test: string;
    package: string;
    confidence: number;
  }>;
  executionMeta: ExecutionMetadata;
}

export function buildCICompareReport(data: CICompareReportData): Report {
  const { baseRun, headRun, comparison, dependencyChanges, testCorrelations, executionMeta } = data;

  const summary: Metric[] = [
    { label: "Base run", value: `${baseRun.name} #${baseRun.id} (${baseRun.conclusion})` },
    { label: "Head run", value: `${headRun.name} #${headRun.id} (${headRun.conclusion})` },
    { label: "Status change", value: comparison.statusChange },
    { label: "New failures", value: comparison.newFailures.length },
    { label: "Fixed failures", value: comparison.fixedFailures.length },
    { label: "Dependency changes", value: dependencyChanges.length },
    { label: "Test correlations", value: testCorrelations.length },
  ];

  const sections: Section[] = [];

  if (comparison.newFailures.length > 0) {
    sections.push({
      heading: "New Failures",
      level: 3,
      content: comparison.newFailures.map((f) => `- ${f}`).join("\n"),
    });
  }

  if (comparison.fixedFailures.length > 0) {
    sections.push({
      heading: "Fixed Failures",
      level: 3,
      content: comparison.fixedFailures.map((f) => `- ${f}`).join("\n"),
    });
  }

  if (dependencyChanges.length > 0) {
    const depRows = dependencyChanges
      .map((d) => `| ${d.package} | ${d.from} | ${d.to} | ${d.type} |`)
      .join("\n");
    sections.push({
      heading: "Dependency Changes",
      level: 3,
      content: `| Package | From | To | Type |\n|---|---|---|---|\n${depRows}`,
    });
  }

  if (testCorrelations.length > 0) {
    const corrRows = testCorrelations
      .map((c) => `| ${c.test} | ${c.package} | ${(c.confidence * 100).toFixed(0)}% |`)
      .join("\n");
    sections.push({
      heading: "Test Correlations",
      level: 3,
      content: `| Test | Package | Confidence |\n|---|---|---:|\n${corrRows}`,
    });
  }

  const statusMap: Record<string, Status> = {
    improved: "passed",
    regressed: "failed",
    unchanged: "passed",
  };

  const reportFindings: Finding[] = [
    ...comparison.newFailures.map((f) => ({
      id: `ci-new-${f}`,
      category: "regression" as FindingCategory,
      severity: "high" as Severity,
      title: `New failure: ${f}`,
      description: `Test/check "${f}" failed in head run but passed in base run`,
      package: "ci",
      recommendation: "Investigate recent dependency changes",
      evidence: [
        { type: "log" as const, description: `Failure in ${headRun.name} #${headRun.id}` },
      ],
      problem: `Regression detected: ${f}`,
      whyItMatters: "This test was passing in base run but now fails",
      suggestedFix: "Run qodex ci compare to analyze correlations",
    })),
    ...comparison.fixedFailures.map((f) => ({
      id: `ci-fixed-${f}`,
      category: "regression" as FindingCategory,
      severity: "info" as Severity,
      title: `Fixed failure: ${f}`,
      description: `Test/check "${f}" now passes after failing in base run`,
      package: "ci",
      recommendation: "Verify fix is stable",
      evidence: [{ type: "log" as const, description: `Fixed in ${headRun.name} #${headRun.id}` }],
      problem: `Previously failing test now passes: ${f}`,
      whyItMatters: "This test was failing in base run but now passes",
      suggestedFix: "Monitor for flakiness",
    })),
  ];

  return {
    title: "Qodex / CI Comparison",
    subtitle: `Comparing ${baseRun.name} #${baseRun.id} → ${headRun.name} #${headRun.id}`,
    status: statusMap[comparison.statusChange] || "passed",
    summary,
    sections,
    findings: reportFindings,
    execution: executionMeta,
  };
}
