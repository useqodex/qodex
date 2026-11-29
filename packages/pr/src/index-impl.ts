// Main PR automation orchestrator implementation

import type { Octokit } from "@octokit/rest";
import type { ReleaseChannel, RepositorySnapshot, UpdatePlan } from "@qodex/domain";
import type { UpdateStrategy } from "@qodex/updates";
import {
  checkExistingPr,
  createBranch,
  createOctokit,
  generateBranchName,
  groupUpdatesForPrs,
  recoverBranch,
} from "./branch";
import {
  createCommit,
  createPullRequest,
  generateCommitMessage,
  getPullRequest as getPrDetails,
  isPullRequestMergeable,
  mergePullRequest,
} from "./commit-pr";
import { generateFileChanges } from "./manifest";
import type {
  DependencyUpdatePackage,
  PrAutomationConfig,
  PrCreationOptions,
  PrResult,
  UpdateGroup,
  UpdatePrResult,
} from "./types";
import { PrError, PrErrorCode } from "./types";

/**
 * Main PR automation class
 */
export class PrAutomation {
  private octokit: Octokit;
  private config: PrAutomationConfig;

  constructor(config: PrAutomationConfig) {
    this.config = config;
    this.octokit = createOctokit(config.token);
  }

  /**
   * Creates PRs for a set of dependency updates
   */
  async createUpdatePrs(
    updates: DependencyUpdatePackage[],
    fileContents: Map<string, string>,
  ): Promise<UpdatePrResult[]> {
    // Group updates based on config
    const groups = groupUpdatesForPrs(updates, this.config.maxUpdatesPerPr ?? 1);

    const results: UpdatePrResult[] = [];

    for (const group of groups) {
      try {
        const result = await this.processGroup(group, fileContents);
        results.push(result);
      } catch (error) {
        // Log error but continue with other groups
        console.error(`Failed to create PR for group ${group.branchName}:`, error);
      }
    }

    return results;
  }

  /**
   * Processes a single group of updates
   */
  private async processGroup(
    group: UpdateGroup,
    fileContents: Map<string, string>,
  ): Promise<UpdatePrResult> {
    // Check for existing PR
    const firstUpdate = group.updates[0];
    if (!firstUpdate) {
      throw new PrError(PrErrorCode.InvalidConfiguration, "No updates in group");
    }
    const existingPr = await checkExistingPr(this.octokit, {
      owner: this.config.owner,
      repo: this.config.repo,
      packageName: firstUpdate.identity.name,
      currentVersion: firstUpdate.currentVersion,
      targetVersion: firstUpdate.targetVersion,
      baseBranch: this.config.baseBranch,
    });

    if (existingPr.exists) {
      throw new PrError(
        PrErrorCode.PrAlreadyExists,
        `PR #${existingPr.prNumber} already exists for ${firstUpdate.identity.name}@${firstUpdate.targetVersion}`,
      );
    }

    // Create or recover branch
    let branchResult = await createBranch(
      this.octokit,
      this.config.owner,
      this.config.repo,
      group.branchName,
      this.config.baseBranch,
    );

    // If branch exists but wasn't created by us, try recovery
    if (!branchResult.created) {
      const recovery = await recoverBranch(
        this.octokit,
        this.config.owner,
        this.config.repo,
        group.branchName,
        this.config.baseBranch,
      );

      if (recovery.success && recovery.newBranchName) {
        branchResult = {
          branchName: recovery.newBranchName,
          created: true,
          headSha: await this.getBranchSha(recovery.newBranchName),
        };
      }
    }

    // Generate file changes
    const fileChanges = generateFileChanges(group, fileContents);

    if (fileChanges.length === 0) {
      throw new PrError(PrErrorCode.ManifestUpdateFailed, "No file changes generated for updates");
    }

    // Create commit
    const commitMessage = generateCommitMessage(group);
    const commitSha = await createCommit(this.octokit, this.config.owner, this.config.repo, {
      message: commitMessage,
      files: fileChanges,
      branch: branchResult.branchName,
    });

    // Create PR
    const prOptions: PrCreationOptions = {
      title: group.prTitle,
      body: group.prBody,
      head: branchResult.branchName,
      base: this.config.baseBranch,
      draft: this.config.draft ?? false,
    };

    if (this.config.labels) prOptions.labels = this.config.labels;
    if (this.config.reviewers) prOptions.reviewers = this.config.reviewers;
    if (this.config.teamReviewers) prOptions.teamReviewers = this.config.teamReviewers;

    const pr = await createPullRequest(
      this.octokit,
      this.config.owner,
      this.config.repo,
      prOptions,
    );

    // Auto-merge if configured and mergeable
    if (this.config.autoMerge) {
      const mergeable = await isPullRequestMergeable(
        this.octokit,
        this.config.owner,
        this.config.repo,
        pr.number,
      );

      if (mergeable) {
        await mergePullRequest(this.octokit, this.config.owner, this.config.repo, pr.number);
      }
    }

    return {
      plan: this.groupToUpdatePlan(group),
      branch: branchResult,
      commitSha,
      pr,
      warnings: [],
    };
  }

  /**
   * Converts an UpdateGroup to a minimal UpdatePlan
   */
  private groupToUpdatePlan(group: UpdateGroup): UpdatePlan {
    const firstUpdate = group.updates[0];
    if (!firstUpdate) {
      throw new PrError(PrErrorCode.InvalidConfiguration, "No updates in group");
    }
    const now = new Date().toISOString();
    const repoSnapshot: RepositorySnapshot = {
      path: `${this.config.owner}/${this.config.repo}`,
      branch: this.config.baseBranch,
      digest: "placeholder",
      capturedAt: now,
    };
    return {
      planId: `pr-${group.branchName}-${Date.now()}`,
      schemaVersion: "1.0.0",
      engineVersion: "1.0.0",
      repositorySnapshot: repoSnapshot,
      policyVersion: undefined,
      generatedAt: now,
      updates: group.updates.map((u) => ({
        packageIdentity: u.identity,
        fromVersion: u.currentVersion,
        toVersion: u.targetVersion,
        updateType: u.updateType,
        executionBackend: "npm",
        evidence: [],
        riskReferences: [],
        requiresApproval: u.updateType === "major" || u.updateType === "security",
      })),
      groups: [
        {
          groupId: group.branchName,
          name: group.prTitle,
          updates: group.updates.map((u) => u.identity.name),
          strategy: "grouped",
        },
      ],
      conflicts: [],
      exclusions: [],
      warnings: [],
      validationRequirements: [],
    };
  }

  /**
   * Helper to get branch SHA
   */
  private async getBranchSha(branchName: string): Promise<string> {
    const { data: ref } = await this.octokit.rest.git.getRef({
      owner: this.config.owner,
      repo: this.config.repo,
      ref: `heads/${branchName}`,
    });
    return ref.object.sha;
  }

  /**
   * Creates a single PR for one update
   */
  async createSingleUpdatePr(
    update: DependencyUpdatePackage,
    fileContents: Map<string, string>,
  ): Promise<UpdatePrResult> {
    const group: UpdateGroup = {
      updates: [update],
      branchName: generateBranchName([update]),
      prTitle: `chore(deps): update ${update.identity.name} to ${update.targetVersion}`,
      prBody: this.generateSinglePrBody(update),
    };

    return this.processGroup(group, fileContents);
  }

  /**
   * Generates PR body for a single update
   */
  private generateSinglePrBody(update: DependencyUpdatePackage): string {
    const lines = [
      "## Dependency Update",
      "",
      `**Package:** ${update.identity.name}`,
      `**Current Version:** ${update.currentVersion}`,
      `**Target Version:** ${update.targetVersion}`,
      `**Update Type:** ${update.updateType}`,
      `**Strategy:** ${update.strategy}`,
      `**Channel:** ${update.channel}`,
      "",
      "---",
      "",
    ];

    if (update.riskSummary) {
      lines.push("### Risk Summary", "", update.riskSummary, "");
    }

    if (update.testRequirements && update.testRequirements.length > 0) {
      lines.push("### Test Requirements", "");
      for (const req of update.testRequirements) {
        lines.push(`- ${req}`);
      }
      lines.push("");
    }

    lines.push("---", "", "*Generated by [Qodex](https://github.com/useqodex/qodex)*");

    return lines.join("\n");
  }

  /**
   * Checks if a PR already exists for an update
   */
  async checkForExistingPr(
    packageName: string,
    currentVersion: string,
    targetVersion: string,
  ): Promise<{ exists: boolean; prNumber?: number; prUrl?: string }> {
    const result = await checkExistingPr(this.octokit, {
      owner: this.config.owner,
      repo: this.config.repo,
      packageName,
      currentVersion,
      targetVersion,
      baseBranch: this.config.baseBranch,
    });

    return {
      exists: result.exists,
      ...(result.prNumber !== undefined && { prNumber: result.prNumber }),
      ...(result.prUrl !== undefined && { prUrl: result.prUrl }),
    };
  }

  /**
   * Deletes branches for closed/merged PRs
   */
  async cleanupMergedBranches(prNumbers: number[]): Promise<void> {
    for (const prNumber of prNumbers) {
      const pr = await this.getFullPullRequest(prNumber);
      if (pr?.merged) {
        await this.deleteBranch(pr.head.ref);
      }
    }
  }

  /**
   * Gets full PR details from GitHub API
   */
  private async getFullPullRequest(pullNumber: number): Promise<{
    merged: boolean;
    head: { ref: string };
  } | null> {
    try {
      const { data: pr } = await this.octokit.rest.pulls.get({
        owner: this.config.owner,
        repo: this.config.repo,
        pull_number: pullNumber,
      });
      return {
        merged: pr.merged === true,
        head: { ref: pr.head.ref },
      };
    } catch {
      return null;
    }
  }

  /**
   * Gets PR details
   */
  async getPullRequest(pullNumber: number): Promise<PrResult | null> {
    try {
      return await getPrDetails(this.octokit, this.config.owner, this.config.repo, pullNumber);
    } catch {
      return null;
    }
  }

  /**
   * Deletes a branch
   */
  async deleteBranch(branchName: string): Promise<void> {
    await this.octokit.rest.git.deleteRef({
      owner: this.config.owner,
      repo: this.config.repo,
      ref: `heads/${branchName}`,
    });
  }
}

/**
 * Creates a PR automation instance from config
 */
export function createPrAutomation(config: PrAutomationConfig): PrAutomation {
  return new PrAutomation(config);
}

/**
 * Creates DependencyUpdatePackage array from @qodex/updates plan
 */
export function createUpdatesFromPlan(
  plan: UpdatePlan,
  riskSummaries: Map<string, string> = new Map(),
  testRequirements: Map<string, string[]> = new Map(),
): DependencyUpdatePackage[] {
  const updates: DependencyUpdatePackage[] = [];

  for (const entry of plan.updates) {
    updates.push({
      identity: entry.packageIdentity,
      currentVersion: entry.fromVersion,
      targetVersion: entry.toVersion,
      updateType: entry.updateType,
      strategy: "compatible" as UpdateStrategy,
      channel: "stable" as ReleaseChannel,
      manifestUpdates: [
        {
          type: "package.json",
          path: "package.json",
          packageName: entry.packageIdentity.name,
          newVersion: entry.toVersion,
        },
      ],
      lockfileUpdates: [
        {
          path: "package-lock.json",
          content: "", // Will be generated
        },
      ],
      ...(riskSummaries.has(entry.packageIdentity.name) && {
        riskSummary: riskSummaries.get(entry.packageIdentity.name) ?? "",
      }),
      ...(testRequirements.has(entry.packageIdentity.name) && {
        testRequirements: testRequirements.get(entry.packageIdentity.name) ?? [],
      }),
    });
  }

  return updates;
}
