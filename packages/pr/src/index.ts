// Qodex PR Automation - public API

// Branch management
export {
  branchExists,
  checkExistingPr,
  createBranch,
  defaultBranchNamingConfig,
  deleteBranch,
  generateBranchName,
  getBranchSha,
  getDefaultBranch,
  groupUpdatesForPrs,
  recoverBranch,
} from "./branch";

// Commit and PR creation
export {
  CommitPrError,
  createCommit,
  createFileChanges,
  createPullRequest,
  generateCommitMessage,
  generateSingleCommitMessage,
  getPullRequest,
  isPullRequestMergeable,
  mergePullRequest,
  updatePullRequest,
} from "./commit-pr";
// Main orchestrator
export { createPrAutomation, createUpdatesFromPlan, PrAutomation } from "./index-impl";
// Manifest and lockfile updates
export {
  applyLockfileUpdates,
  applyManifestUpdates,
  detectManifestType,
  generateFileChanges,
  updateBunLockb,
  updateLockfile,
  updatePackageJson,
  updatePackageLockJson,
  updatePnpmLock,
  updateYarnLock,
} from "./manifest";

// Types
export type {
  BranchNamingConfig,
  BranchRecoveryResult,
  BranchResult,
  CommitOptions,
  DependencyUpdatePackage,
  ExistingPrCheckOptions,
  ExistingPrCheckResult,
  FileChange,
  LockfileUpdate,
  ManifestType,
  ManifestUpdate,
  PrAutomationConfig,
  PrCreationOptions,
  PrResult,
  UpdateGroup,
  UpdatePrResult,
} from "./types";

export { PrError, PrErrorCode } from "./types";
