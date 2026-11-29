// Branch naming and management

import { Octokit } from "@octokit/rest";
import type {
  BranchNamingConfig,
  BranchRecoveryResult,
  BranchResult,
  DependencyUpdatePackage,
  ExistingPrCheckOptions,
  ExistingPrCheckResult,
  UpdateGroup,
} from "./types";
import { PrError, PrErrorCode } from "./types";

/**
 * Default branch naming configuration
 */
export const defaultBranchNamingConfig: BranchNamingConfig = {
  prefix: "qodex/update",
  includeUpdateType: true,
  includePackageName: true,
  maxLength: 255,
};

/**
 * Generates a branch name for an update or group of updates
 */
export function generateBranchName(
  updates: DependencyUpdatePackage[],
  config: BranchNamingConfig = defaultBranchNamingConfig,
): string {
  if (updates.length === 0) {
    return `${config.prefix}/empty`;
  }

  if (updates.length === 1) {
    const update = updates[0];
    if (!update) return `${config.prefix}/empty`;
    const parts = [config.prefix];

    if (config.includeUpdateType) {
      parts.push(update.updateType);
    }

    if (config.includePackageName) {
      const pkgName = update.identity.name.replace(/[^a-zA-Z0-9-]/g, "-").toLowerCase();
      parts.push(pkgName);
    }

    parts.push(update.targetVersion.replace(/[^a-zA-Z0-9.-]/g, "-"));

    let branchName = parts.join("-");
    if (branchName.length > config.maxLength) {
      branchName = branchName.substring(0, config.maxLength);
    }

    return branchName;
  }

  // Multiple updates - group name
  const types = [...new Set(updates.map((u) => u.updateType))].sort();
  const typeStr = types.join("-");
  const count = updates.length;

  let branchName = `${config.prefix}/${typeStr}-${count}-packages`;
  if (branchName.length > config.maxLength) {
    branchName = branchName.substring(0, config.maxLength);
  }

  return branchName;
}

/**
 * Creates a GitHub API client
 */
export function createOctokit(token: string): Octokit {
  return new Octokit({ auth: token });
}

/**
 * Checks if a branch exists
 */
export async function branchExists(
  octokit: Octokit,
  owner: string,
  repo: string,
  branch: string,
): Promise<boolean> {
  try {
    await octokit.rest.git.getRef({
      owner,
      repo,
      ref: `heads/${branch}`,
    });
    return true;
  } catch (error) {
    if (error instanceof Error && "status" in error && error.status === 404) {
      return false;
    }
    throw error;
  }
}

/**
 * Gets the SHA of a branch
 */
export async function getBranchSha(
  octokit: Octokit,
  owner: string,
  repo: string,
  branch: string,
): Promise<string> {
  const { data } = await octokit.rest.git.getRef({
    owner,
    repo,
    ref: `heads/${branch}`,
  });
  return data.object.sha;
}

/**
 * Creates a new branch from a base branch
 */
export async function createBranch(
  octokit: Octokit,
  owner: string,
  repo: string,
  branchName: string,
  baseBranch: string,
): Promise<BranchResult> {
  // Get base branch SHA
  const baseSha = await getBranchSha(octokit, owner, repo, baseBranch);

  // Check if branch already exists
  const exists = await branchExists(octokit, owner, repo, branchName);
  if (exists) {
    const headSha = await getBranchSha(octokit, owner, repo, branchName);
    return { branchName, created: false, headSha };
  }

  // Create new branch
  await octokit.rest.git.createRef({
    owner,
    repo,
    ref: `refs/heads/${branchName}`,
    sha: baseSha,
  });

  return { branchName, created: true, headSha: baseSha };
}

/**
 * Gets the default branch of a repository
 */
export async function getDefaultBranch(
  octokit: Octokit,
  owner: string,
  repo: string,
): Promise<string> {
  const { data } = await octokit.rest.repos.get({ owner, repo });
  return data.default_branch;
}

/**
 * Checks for existing PR for a package update
 */
export async function checkExistingPr(
  octokit: Octokit,
  options: ExistingPrCheckOptions,
): Promise<ExistingPrCheckResult> {
  const { owner, repo } = await getRepoInfo(octokit);
  const { packageName, currentVersion, targetVersion, baseBranch } = options;

  // Search for open PRs with matching title pattern
  const searchQuery = `repo:${owner}/${repo} is:pr is:open base:${baseBranch} "${packageName}" "${targetVersion}"`;
  const { data: searchResults } = await octokit.rest.search.issuesAndPullRequests({
    q: searchQuery,
    per_page: 10,
  });

  for (const item of searchResults.items) {
    if (item.pull_request) {
      const { data: pr } = await octokit.rest.pulls.get({
        owner,
        repo,
        pull_number: item.number,
      });

      // Verify it's for the same package and version
      if (
        pr.title.includes(packageName) &&
        pr.title.includes(targetVersion) &&
        pr.base.ref === baseBranch
      ) {
        return {
          exists: true,
          prNumber: pr.number,
          prUrl: pr.html_url,
          branchName: pr.head.ref,
        };
      }
    }
  }

  // Also check for branches that match our naming pattern
  const branchName = generateBranchName([
    {
      identity: {
        ecosystem: "npm",
        registry: "https://registry.npmjs.org",
        namespace: undefined,
        name: packageName,
        source: "registry",
        canonicalId: `npm/${packageName}`,
      },
      currentVersion,
      targetVersion,
      updateType: "patch",
      strategy: "patch",
      channel: "stable",
      manifestUpdates: [],
      lockfileUpdates: [],
    },
  ]);

  const branchExistsResult = await branchExists(octokit, owner, repo, branchName);
  if (branchExistsResult) {
    return {
      exists: false,
      branchName,
    };
  }

  return { exists: false };
}

/**
 * Gets repository owner and name from the authenticated user
 */
async function getRepoInfo(octokit: Octokit): Promise<{ owner: string; repo: string }> {
  void octokit;
  throw new Error("getRepoInfo not implemented - use config.owner/config.repo directly");
}

/**
 * Recovers a branch that may have been deleted or corrupted
 */
export async function recoverBranch(
  octokit: Octokit,
  owner: string,
  repo: string,
  branchName: string,
  baseBranch: string,
): Promise<BranchRecoveryResult> {
  try {
    // Check if branch exists
    const exists = await branchExists(octokit, owner, repo, branchName);
    if (exists) {
      await getBranchSha(octokit, owner, repo, branchName);
      return { success: true, branchName, newBranchName: branchName };
    }

    // Branch doesn't exist, try to recreate from base
    const baseSha = await getBranchSha(octokit, owner, repo, baseBranch);
    await octokit.rest.git.createRef({
      owner,
      repo,
      ref: `refs/heads/${branchName}`,
      sha: baseSha,
    });

    return { success: true, branchName, newBranchName: branchName };
  } catch {
    // Try with a modified branch name
    const timestamp = Date.now();
    const newBranchName = `${branchName}-recovered-${timestamp}`;

    try {
      const baseSha = await getBranchSha(octokit, owner, repo, baseBranch);
      await octokit.rest.git.createRef({
        owner,
        repo,
        ref: `refs/heads/${newBranchName}`,
        sha: baseSha,
      });

      return {
        success: true,
        branchName,
        newBranchName,
      };
    } catch (recoveryError) {
      return {
        success: false,
        branchName,
        error: new PrError(
          PrErrorCode.BranchCreationFailed,
          `Failed to recover branch ${branchName}`,
          recoveryError instanceof Error ? recoveryError : undefined,
        ),
      };
    }
  }
}

/**
 * Deletes a branch
 */
export async function deleteBranch(
  octokit: Octokit,
  owner: string,
  repo: string,
  branchName: string,
): Promise<void> {
  await octokit.rest.git.deleteRef({
    owner,
    repo,
    ref: `heads/${branchName}`,
  });
}

/**
 * Groups updates into PR batches based on config
 */
export function groupUpdatesForPrs(
  updates: DependencyUpdatePackage[],
  maxUpdatesPerPr: number = 1,
): UpdateGroup[] {
  if (maxUpdatesPerPr <= 1) {
    return updates.map((update) => ({
      updates: [update],
      branchName: generateBranchName([update]),
      prTitle: `chore(deps): update ${update.identity.name} to ${update.targetVersion}`,
      prBody: generatePrBody([update]),
    }));
  }

  // Group by update type
  const groups = new Map<string, DependencyUpdatePackage[]>();
  for (const update of updates) {
    const key = update.updateType;
    if (!groups.has(key)) {
      groups.set(key, []);
    }
    groups.get(key)?.push(update);
  }

  const result: UpdateGroup[] = [];
  for (const [type, typeUpdates] of groups) {
    // Split into chunks of maxUpdatesPerPr
    for (let i = 0; i < typeUpdates.length; i += maxUpdatesPerPr) {
      const chunk = typeUpdates.slice(i, i + maxUpdatesPerPr);
      result.push({
        updates: chunk,
        branchName: generateBranchName(chunk),
        prTitle: `chore(deps): update ${chunk.length} ${type} dependencies`,
        prBody: generatePrBody(chunk),
      });
    }
  }

  return result;
}

/**
 * Generates PR body from updates
 */
function generatePrBody(updates: DependencyUpdatePackage[]): string {
  const lines = ["## Dependency Updates", "", "This PR updates the following dependencies:", ""];

  for (const update of updates) {
    lines.push(
      `- **${update.identity.name}**: ${update.currentVersion} → ${update.targetVersion} (${update.updateType})`,
    );
  }

  lines.push("", "---", "", "### Risk Summary", "");

  for (const update of updates) {
    if (update.riskSummary) {
      lines.push(`- **${update.identity.name}**: ${update.riskSummary}`);
    } else {
      lines.push(`- **${update.identity.name}**: No risk data available`);
    }
  }

  if (updates.some((u) => u.testRequirements && u.testRequirements.length > 0)) {
    lines.push("", "### Test Requirements", "");
    for (const update of updates) {
      if (update.testRequirements && update.testRequirements.length > 0) {
        lines.push(`- **${update.identity.name}**:`);
        for (const req of update.testRequirements) {
          lines.push(`  - ${req}`);
        }
      }
    }
  }

  lines.push("", "---", "", "*Generated by [Qodex](https://github.com/useqodex/qodex)*");

  return lines.join("\n");
}
