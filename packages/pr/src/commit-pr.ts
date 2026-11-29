// Commit and PR creation

import type { RestEndpointMethodTypes } from "@octokit/plugin-rest-endpoint-methods";
import type { Octokit } from "@octokit/rest";
import type {
  CommitOptions,
  FileChange,
  PrCreationOptions,
  PrErrorCode,
  PrResult,
  UpdateGroup,
} from "./types";

/**
 * Creates a commit with multiple file changes
 */
export async function createCommit(
  octokit: Octokit,
  owner: string,
  repo: string,
  options: CommitOptions,
): Promise<string> {
  // Get the current tree SHA for the branch
  const { data: ref } = await octokit.rest.git.getRef({
    owner,
    repo,
    ref: `heads/${options.branch}`,
  });
  const commitSha = ref.object.sha;

  // Get the current commit to get the tree SHA
  const { data: commit } = await octokit.rest.git.getCommit({
    owner,
    repo,
    commit_sha: commitSha,
  });
  const baseTreeSha = commit.tree.sha;

  // Create blobs for each file
  const treeItems = [];
  for (const file of options.files) {
    const { data: blob } = await octokit.rest.git.createBlob({
      owner,
      repo,
      content: file.content,
      encoding: "utf-8",
    });

    treeItems.push({
      path: file.path,
      mode: "100644" as const,
      type: "blob" as const,
      sha: blob.sha,
    });
  }

  // Create new tree
  const { data: tree } = await octokit.rest.git.createTree({
    owner,
    repo,
    base_tree: baseTreeSha,
    tree: treeItems,
  });

  // Create commit
  const author = {
    name: options.authorName ?? "Qodex Bot",
    email: options.authorEmail ?? "qodex@users.noreply.github.com",
  };

  const { data: newCommit } = await octokit.rest.git.createCommit({
    owner,
    repo,
    message: options.message,
    tree: tree.sha,
    parents: [commitSha],
    author,
    committer: author,
  });

  // Update branch reference
  await octokit.rest.git.updateRef({
    owner,
    repo,
    ref: `heads/${options.branch}`,
    sha: newCommit.sha,
    force: false,
  });

  return newCommit.sha;
}

/**
 * Creates a pull request
 */
export async function createPullRequest(
  octokit: Octokit,
  owner: string,
  repo: string,
  options: PrCreationOptions,
): Promise<PrResult> {
  const { data: pr } = await octokit.rest.pulls.create({
    owner,
    repo,
    title: options.title,
    body: options.body,
    head: options.head,
    base: options.base,
    draft: options.draft ?? false,
  });

  // Apply labels if specified
  if (options.labels && options.labels.length > 0) {
    await octokit.rest.issues.addLabels({
      owner,
      repo,
      issue_number: pr.number,
      labels: options.labels,
    });
  }

  // Request reviewers if specified
  if (options.reviewers && options.reviewers.length > 0) {
    await octokit.rest.pulls.requestReviewers({
      owner,
      repo,
      pull_number: pr.number,
      reviewers: options.reviewers,
    });
  }

  // Request team reviewers if specified
  if (options.teamReviewers && options.teamReviewers.length > 0) {
    await octokit.rest.pulls.requestReviewers({
      owner,
      repo,
      pull_number: pr.number,
      team_reviewers: options.teamReviewers,
    });
  }

  return {
    number: pr.number,
    url: pr.html_url,
    title: pr.title,
    draft: pr.draft ?? false,
  };
}

/**
 * Updates an existing PR (e.g., after pushing new commits)
 */
export async function updatePullRequest(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  options: Partial<PrCreationOptions>,
): Promise<PrResult> {
  type UpdateParams = RestEndpointMethodTypes["pulls"]["update"]["parameters"];

  const updateParams: UpdateParams = {
    owner,
    repo,
    pull_number: pullNumber,
  };

  if (options.title !== undefined) updateParams.title = options.title;
  if (options.body !== undefined) updateParams.body = options.body;
  if (options.base !== undefined) updateParams.base = options.base;

  const { data: pr } = await octokit.rest.pulls.update(updateParams);

  return {
    number: pr.number,
    url: pr.html_url,
    title: pr.title,
    draft: pr.draft ?? false,
  };
}

/**
 * Gets PR details
 */
export async function getPullRequest(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
): Promise<PrResult> {
  const { data: pr } = await octokit.rest.pulls.get({
    owner,
    repo,
    pull_number: pullNumber,
  });

  return {
    number: pr.number,
    url: pr.html_url,
    title: pr.title,
    draft: pr.draft ?? false,
  };
}

/**
 * Checks if PR is mergeable
 */
export async function isPullRequestMergeable(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
): Promise<boolean> {
  const { data: pr } = await octokit.rest.pulls.get({
    owner,
    repo,
    pull_number: pullNumber,
  });

  return pr.mergeable === true;
}

/**
 * Merges a pull request
 */
export async function mergePullRequest(
  octokit: Octokit,
  owner: string,
  repo: string,
  pullNumber: number,
  method: "merge" | "squash" | "rebase" = "squash",
): Promise<void> {
  await octokit.rest.pulls.merge({
    owner,
    repo,
    pull_number: pullNumber,
    merge_method: method,
  });
}

/**
 * Generates commit message for a group of updates
 */
export function generateCommitMessage(group: UpdateGroup): string {
  if (group.updates.length === 1) {
    const update = group.updates[0];
    if (!update) {
      return "chore(deps): update dependency";
    }
    return `chore(deps): update ${update.identity.name} to ${update.targetVersion}`;
  }

  const types = [...new Set(group.updates.map((u) => u.updateType))].sort();
  return `chore(deps): update ${group.updates.length} ${types.join("/")} dependencies`;
}

/**
 * Generates commit message for a single update
 */
export function generateSingleCommitMessage(
  packageName: string,
  currentVersion: string,
  targetVersion: string,
  updateType: string,
): string {
  return `chore(deps): update ${packageName} from ${currentVersion} to ${targetVersion} (${updateType})`;
}

/**
 * Creates FileChange objects from updates
 */
export function createFileChanges(
  unusedUpdates: UpdateGroup,
  unusedFileContents: Map<string, string>,
): FileChange[] {
  void unusedUpdates;
  void unusedFileContents;
  const changes: FileChange[] = [];

  // This would use the manifest module to generate actual changes
  // For now, return empty - the actual implementation would call generateFileChanges
  return changes;
}

/**
 * Error class for commit/PR operations
 */
export class CommitPrError extends Error {
  constructor(
    public readonly code: PrErrorCode,
    message: string,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = "CommitPrError";
  }

  override name = "CommitPrError";
}
