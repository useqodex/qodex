// Qodex GitHub Action entry point

import * as core from "@actions/core";
import * as github from "@actions/github";
import type {
  PackageIdentity,
  ReleaseChannel,
  ReleaseMetadata,
  RepositorySnapshot,
  RiskSeverity,
  UpdateType,
} from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import { DEFAULT_POLICIES, defaultRiskConfig, PolicyEvaluator, RiskEngine } from "@qodex/risk";
import {
  defaultStrategyConfig,
  filterCandidates,
  resolveTargetVersion,
  type UpdateStrategy,
} from "@qodex/updates";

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
  };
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

async function runScan(
  inputs: ActionInputs,
  prInfo: PRInfo,
): Promise<{ output: string; exitCode: number }> {
  const discoveryResult = discoverDependencies({ startPath: inputs.workingDirectory });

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
  return { output, exitCode };
}

async function runRisk(
  inputs: ActionInputs,
  prInfo: PRInfo,
): Promise<{ output: string; exitCode: number }> {
  const discoveryResult = discoverDependencies({ startPath: inputs.workingDirectory });

  const riskConfig = defaultRiskConfig();
  riskConfig.minSeverity = inputs.riskMinSeverity as RiskSeverity;

  const riskEngine = new RiskEngine(riskConfig);
  const analysisResult = await riskEngine.analyze(
    discoveryResult.records,
    createRepositorySnapshot(discoveryResult.repository, prInfo),
  );

  const policyEvaluator = new PolicyEvaluator(DEFAULT_POLICIES);
  const policyResult = policyEvaluator.evaluate(analysisResult.findings);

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
  return { output, exitCode: shouldFail ? 1 : 0 };
}

async function runUpdate(
  inputs: ActionInputs,
  prInfo: PRInfo,
): Promise<{ output: string; exitCode: number }> {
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

  return { output, exitCode: 0 };
}

async function main(): Promise<void> {
  try {
    const inputs = getInputs();
    core.info(`Running qodex in ${inputs.mode} mode`);

    const prInfo = await getPRInfo(inputs.githubToken);

    if (!shouldRunOnFork(prInfo)) {
      core.setOutput("exit-code", "0");
      core.setOutput(
        `${inputs.mode}-result`,
        JSON.stringify({
          command: inputs.mode,
          skipped: true,
          reason: "Fork PR skipped for security",
        }),
      );
      return;
    }

    let result: { output: string; exitCode: number };

    switch (inputs.mode) {
      case "scan":
        result = await runScan(inputs, prInfo);
        core.setOutput("scan-result", result.output);
        break;
      case "risk":
        result = await runRisk(inputs, prInfo);
        core.setOutput("risk-result", result.output);
        break;
      case "update":
        result = await runUpdate(inputs, prInfo);
        core.setOutput("update-result", result.output);
        break;
      default:
        core.setFailed(`Unknown mode: ${inputs.mode}`);
        return;
    }

    core.setOutput("exit-code", result.exitCode.toString());

    // Add Job Summary
    await addJobSummary(inputs.mode, result);

    // Add workflow annotations for risk findings
    if (inputs.mode === "risk") {
      await addWorkflowAnnotations(result.output);
    }

    if (result.exitCode !== 0) {
      core.setFailed(`qodex ${inputs.mode} failed with exit code ${result.exitCode}`);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    core.setFailed(`Action failed: ${message}`);
  }
}

async function addJobSummary(
  mode: string,
  result: { output: string; exitCode: number },
): Promise<void> {
  try {
    const data = JSON.parse(result.output);
    const summary = core.summary;

    summary.addHeading(`Qodex ${mode.charAt(0).toUpperCase() + mode.slice(1)} Results`, 2);
    summary.addRaw(`**Exit Code:** ${result.exitCode}\n\n`);

    if (mode === "scan") {
      summary.addHeading("Scan Summary", 3);
      summary.addRaw(`| Metric | Value |\n|--------|-------|\n`);
      summary.addRaw(`| Total Packages | ${data.summary.totalPackages} |\n`);
      summary.addRaw(`| Total Records | ${data.summary.totalRecords} |\n`);
      summary.addRaw(`| Has Lockfile | ${data.summary.hasLockfile ? "Yes" : "No"} |\n`);
      summary.addRaw(`| Workspaces | ${data.summary.workspaces?.length ?? 0} |\n\n`);

      if (data.errors.length > 0) {
        summary.addHeading("Errors", 3);
        for (const error of data.errors) {
          summary.addRaw(`- ${error}\n`);
        }
        summary.addRaw("\n");
      }
    } else if (mode === "risk") {
      summary.addHeading("Risk Analysis Summary", 3);
      summary.addRaw(`| Metric | Value |\n|--------|-------|\n`);
      summary.addRaw(`| Scanned Packages | ${data.summary.scannedPackages} |\n`);
      summary.addRaw(`| Advisories Found | ${data.summary.advisoriesFound} |\n`);
      summary.addRaw(`| Total Findings | ${data.summary.totalFindings} |\n`);
      summary.addRaw(`| Policy Violations | ${data.summary.policyViolations} |\n`);
      summary.addRaw(`| Should Fail | ${data.summary.shouldFail ? "Yes" : "No"} |\n\n`);

      if (data.findings && data.findings.length > 0) {
        summary.addHeading("Top Findings", 3);
        summary.addRaw(
          `| Package | Severity | Advisory | Title |\n|---------|----------|----------|-------|\n`,
        );
        for (const finding of data.findings.slice(0, 10)) {
          const title = finding.title?.substring(0, 60) || "N/A";
          summary.addRaw(
            `| ${finding.packageIdentity.name} | ${finding.severity} | ${finding.advisoryId} | ${title} |\n`,
          );
        }
        if (data.findings.length > 10) {
          summary.addRaw(`\n*... and ${data.findings.length - 10} more findings*\n\n`);
        }
      }

      if (data.policyEvaluation && data.policyEvaluation.matched.length > 0) {
        summary.addHeading("Policy Violations", 3);
        summary.addRaw(
          `| Package | Severity | Policy | Fail on Match |\n|---------|----------|--------|---------------|\n`,
        );
        for (const match of data.policyEvaluation.matched) {
          summary.addRaw(
            `| ${match.packageName} | ${match.severity} | ${match.policyName} | ${match.failOnMatch ? "Yes" : "No"} |\n`,
          );
        }
        summary.addRaw("\n");
      }

      if (data.errors && data.errors.length > 0) {
        summary.addHeading("Errors", 3);
        for (const error of data.errors) {
          summary.addRaw(`- ${error}\n`);
        }
        summary.addRaw("\n");
      }
    } else if (mode === "update") {
      summary.addHeading("Update Plan Summary", 3);
      summary.addRaw(`| Metric | Value |\n|--------|-------|\n`);
      summary.addRaw(`| Strategy | ${data.strategy} |\n`);
      summary.addRaw(`| Dry Run | ${data.dryRun ? "Yes" : "No"} |\n`);
      if (data.plan) {
        summary.addRaw(`| Total Updates | ${data.plan.summary.total} |\n`);
        summary.addRaw(`| Compatible | ${data.plan.summary.compatible} |\n`);
        summary.addRaw(`| Minor | ${data.plan.summary.minor} |\n`);
        summary.addRaw(`| Major | ${data.plan.summary.major} |\n`);
      }
      summary.addRaw("\n");

      if (data.plan && data.plan.updates.length > 0) {
        summary.addHeading("Planned Updates", 3);
        summary.addRaw(
          `| Package | Current | Target | Type |\n|---------|---------|--------|------|\n`,
        );
        for (const update of data.plan.updates.slice(0, 20)) {
          summary.addRaw(
            `| ${update.packageName} | ${update.currentVersion} | ${update.targetVersion} | ${update.updateType} |\n`,
          );
        }
        if (data.plan.updates.length > 20) {
          summary.addRaw(`\n*... and ${data.plan.updates.length - 20} more updates*\n\n`);
        }
      }
    }

    summary.addRaw(`---\n*Generated by Qodex at ${new Date().toISOString()}*\n`);
    await summary.write();
  } catch (error) {
    core.warning(`Failed to generate job summary: ${error}`);
  }
}

async function addWorkflowAnnotations(output: string): Promise<void> {
  try {
    const data = JSON.parse(output);
    if (!data.findings || data.findings.length === 0) return;

    for (const finding of data.findings) {
      const file = finding.packageIdentity.name;
      const line = 1; // No specific line in package.json context
      const title = finding.title || finding.advisoryId;
      const message = `[${finding.severity.toUpperCase()}] ${finding.advisoryId}: ${title}`;

      core.warning(message, {
        file,
        startLine: line,
        endLine: line,
        title: `Qodex: ${finding.advisoryId}`,
      });
    }
  } catch (error) {
    core.warning(`Failed to add workflow annotations: ${error}`);
  }
}

main();
