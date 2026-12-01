// Qodex GitHub Action entry point

import { mkdir, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";
import * as core from "@actions/core";
import * as github from "@actions/github";
import {
  createCancellationToken,
  isQodexError,
  withCancellation,
  withTimeout,
} from "@qodex/common";
import type {
  PackageIdentity,
  ReleaseChannel,
  ReleaseMetadata,
  RepositorySnapshot,
  RiskFinding,
  RiskSeverity,
  UpdateType,
} from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import {
  buildRiskReport,
  buildScanReport,
  buildUpdateReport,
  type CheckAnnotation,
  categoryLabels,
  type GitHubRenderContext,
  getCheckConclusion,
  getCommentMarker,
  type Report,
  type RiskReportData,
  renderCheckRunOutput,
  renderPRComment,
  type ScanReportData,
  type Severity,
  severityIcons,
  severityLabels,
  statusIcons,
  statusLabels,
  type UpdateReportData,
} from "@qodex/reporting";
import { defaultPolicies, defaultRiskConfig, PolicyEvaluator, RiskEngine } from "@qodex/risk";
import {
  defaultStrategyConfig,
  filterCandidates,
  resolveTargetVersion,
  type UpdateStrategy,
} from "@qodex/updates";

function mapRiskSeverity(severity: RiskSeverity): Severity {
  switch (severity) {
    case "critical":
      return "critical";
    case "high":
      return "high";
    case "moderate":
      return "moderate";
    case "low":
      return "low";
    case "very-low":
      return "info";
    default:
      return "info";
  }
}

function mapStrategyToUpdateType(strategy: UpdateStrategy): UpdateType {
  switch (strategy) {
    case "patch":
      return "patch";
    case "minor":
      return "minor";
    case "major":
      return "major";
    case "security":
      return "security";
    case "latest":
      return "compatible";
    case "package":
      return "explicit";
    case "all":
      return "compatible";
    default:
      return "compatible";
  }
}

interface ActionInputs {
  mode: string;
  workingDirectory: string;
  githubToken: string;
  failOnRisk: boolean;
  riskMinSeverity: string;
  updateStrategy: string;
  dryRun: boolean;
  configFile: string;
  resultFile: string;
  summary: boolean;
}

interface PRInfo {
  isPullRequest: boolean;
  isFork: boolean;
  baseRef: string | null;
  headRef: string | null;
  baseSha: string | null;
  headSha: string | null;
  repoOwner: string;
  repoName: string;
  prNumber?: number;
}

interface UpdateCandidate {
  packageIdentity: PackageIdentity;
  currentVersion: string;
  targetVersion: string;
  updateType: UpdateType;
  releaseChannel: ReleaseChannel;
  registrySource: string;
  releaseMetadata: ReleaseMetadata;
  eligibility: "eligible" | "blocked";
  exclusionReasons: string[];
}

function getInputs(): ActionInputs {
  return {
    mode: core.getInput("mode"),
    workingDirectory: core.getInput("working-directory"),
    githubToken: core.getInput("github-token"),
    failOnRisk: core.getBooleanInput("fail-on-risk"),
    riskMinSeverity: core.getInput("risk-min-severity"),
    updateStrategy: core.getInput("update-strategy"),
    dryRun: core.getBooleanInput("dry-run"),
    configFile: core.getInput("config-file"),
    resultFile: core.getInput("result-file"),
    summary: core.getBooleanInput("summary"),
  };
}

async function writeResult(
  inputs: ActionInputs,
  outputName: string,
  output: string,
): Promise<void> {
  if (!inputs.resultFile) {
    core.setOutput(outputName, output);
    return;
  }

  const workingDirectory = resolve(inputs.workingDirectory);
  const resultPath = resolve(workingDirectory, inputs.resultFile);
  const relativePath = relative(workingDirectory, resultPath);
  if (relativePath === ".." || relativePath.startsWith(`..${sep}`) || isAbsolute(relativePath)) {
    throw new Error("result-file must be located inside working-directory");
  }

  await mkdir(dirname(resultPath), { recursive: true });
  await writeFile(resultPath, output, "utf8");
  core.info(`Wrote ${inputs.mode} result to ${relativePath}`);
}

async function getPRInfo(token: string): Promise<PRInfo> {
  const context = github.context;
  const octokit = github.getOctokit(token);

  if (context.eventName !== "pull_request" && context.eventName !== "pull_request_target") {
    return {
      isPullRequest: false,
      isFork: false,
      baseRef: null,
      headRef: null,
      baseSha: null,
      headSha: null,
      repoOwner: context.repo.owner,
      repoName: context.repo.repo,
    };
  }

  const prNumber = context.payload.pull_request?.number || context.issue?.number;
  if (!prNumber) {
    return {
      isPullRequest: true,
      isFork: false,
      baseRef: null,
      headRef: null,
      baseSha: null,
      headSha: null,
      repoOwner: context.repo.owner,
      repoName: context.repo.repo,
    };
  }

  try {
    const { data: pr } = await octokit.rest.pulls.get({
      owner: context.repo.owner,
      repo: context.repo.repo,
      pull_number: prNumber,
    });

    return {
      isPullRequest: true,
      isFork: pr.head.repo?.fork ?? false,
      baseRef: pr.base.ref,
      headRef: pr.head.ref,
      baseSha: pr.base.sha,
      headSha: pr.head.sha,
      repoOwner: pr.base.repo.owner.login,
      repoName: pr.base.repo.name,
      prNumber,
    };
  } catch (error) {
    core.warning(`Failed to fetch PR info: ${error}`);
    return {
      isPullRequest: true,
      isFork: false,
      baseRef: null,
      headRef: null,
      baseSha: null,
      headSha: null,
      repoOwner: context.repo.owner,
      repoName: context.repo.repo,
    };
  }
}

function createRepositorySnapshot(
  repository: ReturnType<typeof discoverDependencies>["repository"],
  prInfo: PRInfo,
): RepositorySnapshot {
  const branch =
    prInfo.isPullRequest && prInfo.baseRef
      ? prInfo.baseRef
      : github.context.ref.replace("refs/heads/", "");

  const digest = prInfo.isPullRequest && prInfo.baseSha ? prInfo.baseSha : github.context.sha;

  return {
    path: repository.path,
    branch,
    digest,
    capturedAt: new Date().toISOString(),
  };
}

function shouldRunOnFork(prInfo: PRInfo): boolean {
  if (!prInfo.isPullRequest || !prInfo.isFork) {
    return true;
  }

  if (github.context.eventName === "pull_request") {
    core.warning("Skipping execution on fork PR in pull_request context for security");
    return false;
  }

  return true;
}

function createGitHubContext(prInfo: PRInfo): {
  repository?: string;
  runId?: string;
  runUrl?: string;
  commitSha?: string;
  prNumber?: number | undefined;
  prUrl?: string | undefined;
  baseRef?: string | undefined;
  headRef?: string | undefined;
  workflowRun?: string | undefined;
} {
  return {
    repository: `${prInfo.repoOwner}/${prInfo.repoName}`,
    runId: github.context.runId?.toString(),
    runUrl: `https://github.com/${prInfo.repoOwner}/${prInfo.repoName}/actions/runs/${github.context.runId}`,
    commitSha: github.context.sha,
    prNumber: prInfo.prNumber,
    prUrl: prInfo.prNumber
      ? `https://github.com/${prInfo.repoOwner}/${prInfo.repoName}/pull/${prInfo.prNumber}`
      : undefined,
    baseRef: prInfo.baseRef ?? undefined,
    headRef: prInfo.headRef ?? undefined,
  };
}

async function runScan(
  inputs: ActionInputs,
  prInfo: PRInfo,
  _token: ReturnType<typeof createCancellationToken>,
): Promise<{ output: string; exitCode: number; report: ScanReportData }> {
  const startTime = Date.now();
  // discoverDependencies is synchronous, so no need for timeout/cancellation
  const discoveryResult = discoverDependencies({ startPath: inputs.workingDirectory });

  const reportData: ScanReportData = {
    repository: discoveryResult.repository,
    identities: discoveryResult.identities,
    records: discoveryResult.records,
    errors: discoveryResult.errors,
    execution: {
      version: "0.1.0",
      workflowRun: github.context.runId?.toString(),
      commitSha: github.context.sha,
      branch: github.context.ref.replace("refs/heads/", ""),
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
      mode: "scan",
    },
  };

  const output = JSON.stringify({
    command: "scan",
    repository: discoveryResult.repository,
    prContext: {
      isPullRequest: prInfo.isPullRequest,
      isFork: prInfo.isFork,
      baseRef: prInfo.baseRef,
      headRef: prInfo.headRef,
    },
    summary: {
      totalPackages: discoveryResult.identities.length,
      totalRecords: discoveryResult.records.length,
      hasLockfile: discoveryResult.repository.hasLockfile,
      workspaces: discoveryResult.repository.workspaces,
    },
    identities: discoveryResult.identities,
    records: discoveryResult.records,
    errors: discoveryResult.errors,
  });

  const exitCode = discoveryResult.errors.length > 0 ? 1 : 0;
  return { output, exitCode, report: reportData };
}

async function runRisk(
  inputs: ActionInputs,
  prInfo: PRInfo,
  token: ReturnType<typeof createCancellationToken>,
): Promise<{ output: string; exitCode: number; report: RiskReportData }> {
  const startTime = Date.now();
  // discoverDependencies is synchronous
  const discoveryResult = discoverDependencies({ startPath: inputs.workingDirectory });

  const riskConfig = defaultRiskConfig();
  riskConfig.minSeverity = inputs.riskMinSeverity as RiskSeverity;

  const riskEngine = new RiskEngine(riskConfig);
  const analysisResult = await withTimeout(
    withCancellation(
      riskEngine.analyze(
        discoveryResult.records,
        createRepositorySnapshot(discoveryResult.repository, prInfo),
      ),
      token,
    ),
    { timeoutMs: 180000, operationName: "riskEngine.analyze" },
  );

  const policyEvaluator = new PolicyEvaluator(defaultPolicies);
  const policyResult = policyEvaluator.evaluate(analysisResult.findings);

  const reportData: RiskReportData = {
    repository: discoveryResult.repository,
    scannedPackages: analysisResult.scannedPackages,
    advisoriesFound: analysisResult.advisoriesFound,
    findings: analysisResult.findings.map((f: RiskFinding) => ({
      ...f,
      severity: mapRiskSeverity(f.severity),
    })),
    policyEvaluation: {
      matched: policyResult.matched.map((m) => ({
        findingId: m.finding.findingId,
        packageName: m.finding.packageIdentity.name,
        severity: mapRiskSeverity(m.finding.severity),
        policyId: m.policy.id,
        policyName: m.policy.name,
        failOnMatch: m.policy.failOnMatch,
      })),
      unmatchedCount: policyResult.unmatched.length,
      shouldFail: policyResult.shouldFail,
    },
    errors: [...analysisResult.errors, ...discoveryResult.errors],
    execution: {
      version: "0.1.0",
      workflowRun: github.context.runId?.toString(),
      commitSha: github.context.sha,
      branch: github.context.ref.replace("refs/heads/", ""),
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
      mode: "risk",
    },
  };

  const output = JSON.stringify({
    command: "risk",
    repository: discoveryResult.repository,
    prContext: {
      isPullRequest: prInfo.isPullRequest,
      isFork: prInfo.isFork,
      baseRef: prInfo.baseRef,
      headRef: prInfo.headRef,
    },
    summary: {
      scannedPackages: analysisResult.scannedPackages,
      advisoriesFound: analysisResult.advisoriesFound,
      totalFindings: analysisResult.findings.length,
      policyViolations: policyResult.matched.length,
      shouldFail: policyResult.shouldFail,
    },
    findings: analysisResult.findings,
    policyEvaluation: {
      matched: policyResult.matched.map((m) => ({
        findingId: m.finding.findingId,
        packageName: m.finding.packageIdentity.name,
        severity: m.finding.severity,
        policyId: m.policy.id,
        policyName: m.policy.name,
        failOnMatch: m.policy.failOnMatch,
      })),
      unmatchedCount: policyResult.unmatched.length,
      shouldFail: policyResult.shouldFail,
    },
    errors: [...analysisResult.errors, ...discoveryResult.errors],
  });

  const shouldFail = inputs.failOnRisk && policyResult.shouldFail;
  return { output, exitCode: shouldFail ? 1 : 0, report: reportData };
}

async function runUpdate(
  inputs: ActionInputs,
  prInfo: PRInfo,
  _token: ReturnType<typeof createCancellationToken>,
): Promise<{ output: string; exitCode: number; report: UpdateReportData }> {
  const startTime = Date.now();
  // discoverDependencies is synchronous
  const discoveryResult = discoverDependencies({ startPath: inputs.workingDirectory });

  // Create update candidates from records
  const strategy = inputs.updateStrategy as UpdateStrategy;
  const strategyConfig = defaultStrategyConfig();
  strategyConfig.strategy = strategy;
  strategyConfig.includePrereleases = false;
  strategyConfig.excludeDeprecated = true;

  const candidates: UpdateCandidate[] = [];
  const now = new Date().toISOString();

  for (const record of discoveryResult.records) {
    if (!record.resolvedVersion) {
      continue;
    }

    // Use a reasonable latest version placeholder
    // In practice, this would come from registry lookup
    const availableVersions = ["1.0.0"]; // Simplified - would come from registry
    const targetVersion = resolveTargetVersion(record.resolvedVersion, availableVersions, strategy);

    if (!targetVersion || targetVersion === record.resolvedVersion) {
      continue;
    }

    const rawUpdateType =
      targetVersion.split(".")[0] !== record.resolvedVersion.split(".")[0]
        ? "major"
        : targetVersion.split(".")[1] !== record.resolvedVersion.split(".")[1]
          ? "minor"
          : "patch";

    const updateType = mapStrategyToUpdateType(rawUpdateType as UpdateStrategy);

    candidates.push({
      packageIdentity: record.identity,
      currentVersion: record.resolvedVersion,
      targetVersion,
      updateType,
      releaseChannel: "stable",
      registrySource: "npm",
      releaseMetadata: {
        version: targetVersion,
        publishedAt: now,
        deprecated: false,
      },
      eligibility: "eligible",
      exclusionReasons: [],
    });
  }

  const filteredCandidates = filterCandidates(candidates, strategyConfig);

  const reportData: UpdateReportData = {
    strategy,
    dryRun: inputs.dryRun,
    planId: `plan-${Date.now()}`,
    generatedAt: now,
    summary: {
      totalUpdates: filteredCandidates.length,
      byType: {
        compatible: filteredCandidates.filter((c) => c.updateType === "patch").length,
        minor: filteredCandidates.filter((c) => c.updateType === "minor").length,
        major: filteredCandidates.filter((c) => c.updateType === "major").length,
      },
      requiresApproval: 0,
      conflicts: 0,
      exclusions: 0,
    },
    updates: filteredCandidates.map((c) => ({
      packageIdentity: c.packageIdentity,
      fromVersion: c.currentVersion,
      toVersion: c.targetVersion,
      updateType: c.updateType,
      requiresApproval: false,
    })),
    groups: [],
    conflicts: [],
    exclusions: [],
    warnings: [],
    validationRequirements: [],
    errors: discoveryResult.errors,
    executionMeta: {
      version: "0.1.0",
      workflowRun: github.context.runId?.toString(),
      commitSha: github.context.sha,
      branch: github.context.ref.replace("refs/heads/", ""),
      startTime: new Date(startTime).toISOString(),
      durationMs: Date.now() - startTime,
      mode: "update",
    },
  };

  const output = JSON.stringify({
    command: "update",
    repository: discoveryResult.repository,
    prContext: {
      isPullRequest: prInfo.isPullRequest,
      isFork: prInfo.isFork,
      baseRef: prInfo.baseRef,
      headRef: prInfo.headRef,
    },
    strategy,
    dryRun: inputs.dryRun,
    plan: {
      updates: filteredCandidates.map((c) => ({
        packageName: c.packageIdentity.name,
        currentVersion: c.currentVersion,
        targetVersion: c.targetVersion,
        updateType: c.updateType,
      })),
      summary: {
        total: filteredCandidates.length,
        compatible: filteredCandidates.filter((c) => c.updateType === "patch").length,
        minor: filteredCandidates.filter((c) => c.updateType === "minor").length,
        major: filteredCandidates.filter((c) => c.updateType === "major").length,
      },
    },
  });

  return { output, exitCode: 0, report: reportData };
}

async function postPRComment(token: string, prNumber: number, body: string): Promise<void> {
  const octokit = github.getOctokit(token);
  const marker = getCommentMarker();

  try {
    // Search for existing Qodex comment
    const { data: comments } = await octokit.rest.issues.listComments({
      owner: github.context.repo.owner,
      repo: github.context.repo.repo,
      issue_number: prNumber,
    });

    const existingComment = comments.find(
      (c) => c.body?.includes(marker) && c.user?.type === "Bot",
    );

    if (existingComment) {
      // Update existing comment
      await octokit.rest.issues.updateComment({
        owner: github.context.repo.owner,
        repo: github.context.repo.repo,
        comment_id: existingComment.id,
        body,
      });
      core.info("Updated existing Qodex PR comment");
    } else {
      // Create new comment
      await octokit.rest.issues.createComment({
        owner: github.context.repo.owner,
        repo: github.context.repo.repo,
        issue_number: prNumber,
        body,
      });
      core.info("Created new Qodex PR comment");
    }
  } catch (error) {
    core.warning(`Failed to post PR comment: ${error}`);
  }
}

async function createCheckRun(
  token: string,
  name: string,
  headSha: string,
  output: { title: string; summary: string; text?: string; annotations?: CheckAnnotation[] },
  conclusion:
    | "success"
    | "failure"
    | "neutral"
    | "cancelled"
    | "skipped"
    | "timed_out"
    | "action_required",
): Promise<string | undefined> {
  const octokit = github.getOctokit(token);

  try {
    // Check if check run already exists
    const { data: checks } = await octokit.rest.checks.listForRef({
      owner: github.context.repo.owner,
      repo: github.context.repo.repo,
      ref: headSha,
      check_name: name,
      per_page: 1,
    });

    if (checks.check_runs.length > 0) {
      // Update existing check run
      const checkRun = checks.check_runs[0];
      if (!checkRun) {
        throw new Error("Expected check run to exist");
      }
      const { data: updatedCheckRun } = await octokit.rest.checks.update({
        owner: github.context.repo.owner,
        repo: github.context.repo.repo,
        check_run_id: checkRun.id,
        name,
        head_sha: headSha,
        status: "completed",
        conclusion,
        output,
      });
      core.info(`Updated check run: ${name}`);
      return updatedCheckRun.html_url ?? undefined;
    } else {
      // Create new check run
      const { data: createdCheckRun } = await octokit.rest.checks.create({
        owner: github.context.repo.owner,
        repo: github.context.repo.repo,
        name,
        head_sha: headSha,
        status: "completed",
        conclusion,
        output,
      });
      core.info(`Created check run: ${name}`);
      return createdCheckRun.html_url ?? undefined;
    }
  } catch (error) {
    core.warning(`Failed to create/update check run: ${error}`);
    return undefined;
  }
}

function escapeSummaryText(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeSummaryMarkdown(text: string): string {
  const markdownEscaped = [...text]
    .map((character) => ("\\`*_{}[]()#+.!|".includes(character) ? `\\${character}` : character))
    .join("");
  return escapeSummaryText(markdownEscaped);
}

function renderSummaryDetails(content: string): string {
  const items = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const bullet = line.match(/^[-*]\s+(.*)$/);
      return `- ${escapeSummaryMarkdown(bullet?.[1] ?? line)}`;
    });

  return items.length > 0 ? `\n\n${items.join("\n")}\n\n` : "";
}

function formatSummaryFinding(finding: Report["findings"][number]): string {
  const severity = severityLabels[finding.severity] ?? finding.severity;
  const category = categoryLabels[finding.category] ?? finding.category;
  const title = finding.package ? `${finding.package}: ${finding.title}` : finding.title;
  const detail = finding.description ? ` — ${finding.description}` : "";
  const recommendation = finding.recommendation ? ` Recommendation: ${finding.recommendation}` : "";
  const text = `${severityIcons[finding.severity] ?? ""} ${severity} · ${category} · ${title}${detail}${recommendation}`;
  return escapeSummaryText(text.slice(0, 1000));
}

function appendWorkflowSummary(
  report: Report,
  context: GitHubRenderContext,
  checkRunUrl?: string,
): void {
  const summary = core.summary;
  const status = `${statusIcons[report.status] ?? ""} ${statusLabels[report.status] ?? report.status}`;

  summary.addHeading(escapeSummaryText(report.title), 1);
  if (report.subtitle) summary.addQuote(escapeSummaryText(report.subtitle));
  summary.addQuote(`${status} · ${(report.execution.durationMs / 1000).toFixed(2)} seconds`);

  const keyMetrics = report.summary.slice(0, 4);
  if (keyMetrics.length > 0) {
    summary.addHeading("Key results", 2);
    summary.addList(
      keyMetrics.map((metric) =>
        escapeSummaryText(
          `${metric.label}: ${metric.value}${metric.unit ? ` ${metric.unit}` : ""}`,
        ),
      ),
    );
  }

  summary.addHeading(`Findings (${report.findings.length})`, 2);
  if (report.findings.length === 0) {
    summary.addQuote("No findings detected.");
  } else {
    const severityCounts = new Map<Severity, number>();
    for (const finding of report.findings) {
      severityCounts.set(finding.severity, (severityCounts.get(finding.severity) ?? 0) + 1);
    }
    summary.addList(
      (["critical", "high", "moderate", "low", "info"] as Severity[])
        .filter((severity) => severityCounts.has(severity))
        .map(
          (severity) =>
            `${severityIcons[severity]} ${severityLabels[severity]}: ${severityCounts.get(severity)}`,
        ),
    );

    const detailedFindings = report.findings.slice(0, 100);
    summary.addDetails(
      "Finding details",
      renderSummaryDetails(detailedFindings.map(formatSummaryFinding).join("\n")),
    );

    const omittedCount = report.findings.length - detailedFindings.length;
    if (omittedCount > 0) {
      summary.addQuote(`${omittedCount} additional findings are included in the report artifact.`);
    }
  }

  for (const section of report.sections) {
    const heading = section.heading || "Additional details";
    summary.addDetails(escapeSummaryText(heading), renderSummaryDetails(section.content));
  }

  const executionDetails = [
    `Mode: ${report.execution.mode}`,
    `Qodex version: ${report.execution.version}`,
    ...(context.repository ? [`Repository: ${context.repository}`] : []),
    ...(context.workflowRun ? [`Workflow run: ${context.workflowRun}`] : []),
    ...(report.execution.branch ? [`Branch: ${report.execution.branch}`] : []),
    ...(report.execution.commitSha ? [`Commit: ${report.execution.commitSha}`] : []),
    `Started: ${report.execution.startTime}`,
  ];
  summary.addDetails("Execution details", renderSummaryDetails(executionDetails.join("\n")));

  const links = [
    ...(checkRunUrl ? [{ label: "Open Qodex Check Run", url: checkRunUrl }] : []),
    ...(context.runUrl ? [{ label: "Open workflow run", url: context.runUrl }] : []),
    ...(context.prUrl ? [{ label: "Open pull request", url: context.prUrl }] : []),
    ...(context.repository && context.commitSha
      ? [
          {
            label: "Open commit",
            url: `https://github.com/${context.repository}/commit/${context.commitSha}`,
          },
        ]
      : []),
  ];

  if (links.length > 0) {
    summary.addHeading("Links", 2);
    for (const link of links) {
      try {
        const url = new URL(link.url);
        if (url.protocol === "https:") {
          summary
            .addLink(escapeSummaryText(link.label), escapeSummaryText(url.toString()))
            .addEOL();
        }
      } catch {
        core.warning(`Skipping invalid summary link: ${link.label}`);
      }
    }
  }
}

async function main(): Promise<void> {
  const token = createCancellationToken();
  const _diagnostics = core.debug ? core.debug : console.debug;

  try {
    const inputs = getInputs();
    core.info(`Running qodex in ${inputs.mode} mode`);

    const prInfo = await withTimeout(getPRInfo(inputs.githubToken), {
      timeoutMs: 30000,
      operationName: "getPRInfo",
    });

    if (!shouldRunOnFork(prInfo)) {
      core.setOutput("exit-code", "0");
      await writeResult(
        inputs,
        `${inputs.mode}-result`,
        JSON.stringify({
          command: inputs.mode,
          skipped: true,
          reason: "Fork PR skipped for security",
        }),
      );
      return;
    }

    let result: {
      output: string;
      exitCode: number;
      report: ScanReportData | RiskReportData | UpdateReportData;
    };

    switch (inputs.mode) {
      case "scan":
        result = await runScan(inputs, prInfo, token);
        await writeResult(inputs, "scan-result", result.output);
        break;
      case "risk":
        result = await runRisk(inputs, prInfo, token);
        await writeResult(inputs, "risk-result", result.output);
        break;
      case "update":
        result = await runUpdate(inputs, prInfo, token);
        await writeResult(inputs, "update-result", result.output);
        break;
      default:
        core.setFailed(`Unknown mode: ${inputs.mode}`);
        return;
    }

    core.setOutput("exit-code", result.exitCode.toString());

    // Write the report with GitHub's native job summary components.
    const report =
      inputs.mode === "scan"
        ? buildScanReport(result.report as ScanReportData)
        : inputs.mode === "risk"
          ? buildRiskReport(result.report as RiskReportData)
          : buildUpdateReport(result.report as UpdateReportData);

    const githubContext = createGitHubContext(prInfo);
    const checkRunUrl =
      prInfo.isPullRequest || inputs.mode === "risk"
        ? await createCheckRun(
            inputs.githubToken,
            `Qodex / ${inputs.mode.charAt(0).toUpperCase() + inputs.mode.slice(1)}`,
            github.context.sha,
            renderCheckRunOutput(report, { githubContext }),
            getCheckConclusion(report),
          )
        : undefined;

    if (inputs.mode === "risk") {
      await addWorkflowAnnotations(result.output);
    }

    if (inputs.summary) {
      appendWorkflowSummary(report, githubContext, checkRunUrl);
      await core.summary.write({ overwrite: true });
    }

    // Post PR comment for risk and update modes
    if (
      prInfo.isPullRequest &&
      prInfo.prNumber &&
      (inputs.mode === "risk" || inputs.mode === "update")
    ) {
      const report =
        inputs.mode === "risk"
          ? buildRiskReport(result.report as RiskReportData)
          : buildUpdateReport(result.report as UpdateReportData);
      const prComment = renderPRComment(report, {
        githubContext: createGitHubContext(prInfo),
        reviewMode: "full",
      });
      await postPRComment(inputs.githubToken, prInfo.prNumber, prComment);
    }

    if (result.exitCode !== 0) {
      core.setFailed(`qodex ${inputs.mode} failed with exit code ${result.exitCode}`);
    }
  } catch (error) {
    if (isQodexError(error)) {
      if (error.category === "cancellation") {
        core.setFailed("Action was cancelled");
        return;
      }
      if (error.category === "timeout") {
        core.setFailed(`Action timed out: ${error.message}`);
        return;
      }
      core.setFailed(`Action failed: ${error.message}`);
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    core.setFailed(`Action failed: ${message}`);
  }
}

async function addWorkflowAnnotations(output: string): Promise<void> {
  const maxAnnotations = 50;
  try {
    const data = JSON.parse(output) as {
      findings?: Array<{
        advisoryId?: string;
        title?: string;
        severity?: string;
        packageIdentity?: { name?: string; resolvedVersion?: string };
        recommendation?: string;
      }>;
    };
    if (!data.findings || data.findings.length === 0) return;

    const severityOrder: Record<string, number> = {
      critical: 0,
      high: 1,
      moderate: 2,
      low: 3,
      info: 4,
    };
    const findings = [...data.findings].sort(
      (a, b) => (severityOrder[a.severity ?? ""] ?? 5) - (severityOrder[b.severity ?? ""] ?? 5),
    );

    for (const finding of findings.slice(0, maxAnnotations)) {
      const advisoryId = finding.advisoryId ?? "Risk finding";
      const severity = (finding.severity ?? "unknown").toUpperCase();
      const packageName = finding.packageIdentity?.name ?? "Unknown package";
      const version = finding.packageIdentity?.resolvedVersion;
      const title = finding.title ?? advisoryId;
      const recommendation = finding.recommendation
        ? ` Recommendation: ${finding.recommendation}`
        : "";
      const message = `[${severity}] ${packageName}${version ? `@${version}` : ""}: ${title}.${recommendation}`;
      const properties = { title: `Qodex: ${advisoryId}` };

      if (finding.severity === "critical" || finding.severity === "high") {
        core.error(message, properties);
      } else {
        core.warning(message, properties);
      }
    }

    if (findings.length > maxAnnotations) {
      core.info(
        `${findings.length - maxAnnotations} additional findings are included in the Qodex report artifact.`,
      );
    }
  } catch (error) {
    core.warning(`Failed to add workflow annotations: ${error}`);
  }
}

main();
