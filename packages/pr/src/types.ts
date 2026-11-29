// Types for PR automation

import type { PackageIdentity, ReleaseChannel, UpdatePlan, UpdateType } from "@qodex/domain";
import type { UpdateStrategy } from "@qodex/updates";

/**
 * Configuration for PR automation
 */
export interface PrAutomationConfig {
  /** GitHub repository owner */
  owner: string;
  /** GitHub repository name */
  repo: string;
  /** GitHub token with repo scope */
  token: string;
  /** Base branch to create PRs against */
  baseBranch: string;
  /** Whether to auto-merge PRs that pass checks */
  autoMerge?: boolean;
  /** Labels to apply to created PRs */
  labels?: string[];
  /** Reviewers to request */
  reviewers?: string[];
  /** Team reviewers to request */
  teamReviewers?: string[];
  /** Whether to create draft PRs */
  draft?: boolean;
  /** Custom branch name prefix */
  branchPrefix?: string;
  /** Maximum number of updates per PR (1 = one per PR) */
  maxUpdatesPerPr?: number;
}

/**
 * Branch naming configuration
 */
export interface BranchNamingConfig {
  /** Prefix for branch names */
  prefix: string;
  /** Include update type in branch name */
  includeUpdateType: boolean;
  /** Include package name in branch name */
  includePackageName: boolean;
  /** Maximum branch name length */
  maxLength: number;
}

/**
 * Result of branch operations
 */
export interface BranchResult {
  /** Name of the created/found branch */
  branchName: string;
  /** Whether the branch was newly created */
  created: boolean;
  /** SHA of the branch head */
  headSha: string;
}

/**
 * File change for commit
 */
export interface FileChange {
  /** Path to the file */
  path: string;
  /** New file content */
  content: string;
  /** Whether this is a new file */
  isNew: boolean;
}

/**
 * Commit creation options
 */
export interface CommitOptions {
  /** Commit message */
  message: string;
  /** Files to commit */
  files: FileChange[];
  /** Branch to commit to */
  branch: string;
  /** Author name */
  authorName?: string;
  /** Author email */
  authorEmail?: string;
}

/**
 * PR creation options
 */
export interface PrCreationOptions {
  /** PR title */
  title: string;
  /** PR body/description */
  body: string;
  /** Head branch */
  head: string;
  /** Base branch */
  base: string;
  /** Whether PR is draft */
  draft?: boolean;
  /** Labels to apply */
  labels?: string[];
  /** Reviewers to request */
  reviewers?: string[];
  /** Team reviewers to request */
  teamReviewers?: string[];
}

/**
 * Result of PR creation
 */
export interface PrResult {
  /** PR number */
  number: number;
  /** PR URL */
  url: string;
  /** PR title */
  title: string;
  /** Whether PR was created as draft */
  draft: boolean;
}

/**
 * Result of a complete update PR workflow
 */
export interface UpdatePrResult {
  /** The update plan that was applied */
  plan: UpdatePlan;
  /** Branch result */
  branch: BranchResult;
  /** Commit SHA */
  commitSha: string;
  /** PR result */
  pr: PrResult;
  /** Any warnings generated */
  warnings: string[];
}

/**
 * Options for checking existing PRs
 */
export interface ExistingPrCheckOptions {
  /** GitHub repository owner */
  owner: string;
  /** GitHub repository name */
  repo: string;
  /** Package name to check */
  packageName: string;
  /** Current version */
  currentVersion: string;
  /** Target version */
  targetVersion: string;
  /** Base branch */
  baseBranch: string;
}

/**
 * Result of existing PR check
 */
export interface ExistingPrCheckResult {
  /** Whether an existing PR was found */
  exists: boolean;
  /** Existing PR number if found */
  prNumber?: number;
  /** Existing PR URL if found */
  prUrl?: string;
  /** Existing branch name if found */
  branchName?: string;
}

/**
 * Manifest file types supported
 */
export type ManifestType =
  | "package.json"
  | "pnpm-lock.yaml"
  | "yarn.lock"
  | "package-lock.json"
  | "bun.lockb";

/**
 * Manifest update specification
 */
export interface ManifestUpdate {
  /** Type of manifest file */
  type: ManifestType;
  /** Path to the manifest file */
  path: string;
  /** Package name to update */
  packageName: string;
  /** New version */
  newVersion: string;
  /** Current version (for lockfile updates) */
  currentVersion?: string;
  /** Dependency type */
  dependencyType?: "dependencies" | "devDependencies" | "peerDependencies" | "optionalDependencies";
}

/**
 * Lockfile update specification
 */
export interface LockfileUpdate {
  /** Path to lockfile */
  path: string;
  /** Updated lockfile content */
  content: string;
}

/**
 * Complete update package for a single dependency
 */
export interface DependencyUpdatePackage {
  /** Package identity */
  identity: PackageIdentity;
  /** Current version */
  currentVersion: string;
  /** Target version */
  targetVersion: string;
  /** Update type */
  updateType: UpdateType;
  /** Update strategy */
  strategy: UpdateStrategy;
  /** Release channel */
  channel: ReleaseChannel;
  /** Manifest updates needed */
  manifestUpdates: ManifestUpdate[];
  /** Lockfile updates needed */
  lockfileUpdates: LockfileUpdate[];
  /** Risk summary for PR description */
  riskSummary?: string;
  /** Test requirements */
  testRequirements?: string[];
}

/**
 * Group of updates to be combined in one PR
 */
export interface UpdateGroup {
  /** Updates in this group */
  updates: DependencyUpdatePackage[];
  /** Suggested branch name */
  branchName: string;
  /** Suggested PR title */
  prTitle: string;
  /** Suggested PR body */
  prBody: string;
}

/**
 * Error codes for PR automation
 */
export enum PrErrorCode {
  BranchExists = "BRANCH_EXISTS",
  BranchCreationFailed = "BRANCH_CREATION_FAILED",
  ManifestUpdateFailed = "MANIFEST_UPDATE_FAILED",
  LockfileUpdateFailed = "LOCKFILE_UPDATE_FAILED",
  CommitFailed = "COMMIT_FAILED",
  PrCreationFailed = "PR_CREATION_FAILED",
  PrAlreadyExists = "PR_ALREADY_EXISTS",
  InsufficientPermissions = "INSUFFICIENT_PERMISSIONS",
  InvalidConfiguration = "INVALID_CONFIGURATION",
  NetworkError = "NETWORK_ERROR",
  RateLimited = "RATE_LIMITED",
  RepositoryNotFound = "REPOSITORY_NOT_FOUND",
  BaseBranchNotFound = "BASE_BRANCH_NOT_FOUND",
}

/**
 * PR automation error
 */
export class PrError extends Error {
  constructor(
    public readonly code: PrErrorCode,
    message: string,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = "PrError";
  }

  override name = "PrError";
}

/**
 * Result of branch recovery operation
 */
export interface BranchRecoveryResult {
  /** Whether recovery was successful */
  success: boolean;
  /** Recovered branch name */
  branchName?: string;
  /** New branch name if recovery created a new branch */
  newBranchName?: string;
  /** Error if recovery failed */
  error?: PrError;
}
