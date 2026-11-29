import type { CiFinding, PackageIdentity, RiskFinding } from "@qodex/domain";
import type { CodeImpactAnalysis, GitDiffEntry } from "@qodex/intelligence";

export type ReviewCategory =
  | "dependency"
  | "manifest"
  | "lockfile"
  | "compatibility"
  | "security"
  | "regression"
  | "style"
  | "performance";

export type ReviewSeverity = "critical" | "high" | "medium" | "low" | "info";

export type ReviewStatus = "pending" | "approved" | "changes-requested" | "dismissed";

export interface ReviewFinding {
  id: string;
  category: ReviewCategory;
  severity: ReviewSeverity;
  title: string;
  description: string;
  filePath?: string;
  line?: number;
  column?: number;
  endLine?: number;
  endColumn?: number;
  evidence: EvidenceReference[];
  suggestion?: string;
  ruleId?: string;
  metadata?: Record<string, unknown>;
}

export interface EvidenceReference {
  evidenceId: string;
  source: string;
  description: string;
}

export interface ReviewContext {
  repositorySnapshot: {
    path: string;
    commit?: string;
    branch?: string;
    digest: string;
    capturedAt: string;
  };
  baseCommit: string;
  headCommit: string;
  diffEntries: GitDiffEntry[];
  dependencyChanges: DependencyChange[];
  codeImpactAnalysis?: CodeImpactAnalysis;
  riskFindings: RiskFinding[];
  ciFindings: CiFinding[];
}

export interface DependencyChange {
  packageIdentity: PackageIdentity;
  changeType: "added" | "removed" | "updated" | "downgraded";
  currentVersion?: string;
  previousVersion?: string;
  requestedRange?: string;
  isDirect: boolean;
  isDevDependency: boolean;
  isPeerDependency: boolean;
}

export interface ManifestChange {
  filePath: string;
  changeType: "added" | "modified" | "deleted";
  addedDependencies: DependencyChange[];
  removedDependencies: DependencyChange[];
  updatedDependencies: DependencyChange[];
}

export interface LockfileChange {
  filePath: string;
  changeType: "added" | "modified" | "deleted";
  addedEntries: LockfileEntry[];
  removedEntries: LockfileEntry[];
  updatedEntries: LockfileEntry[];
}

export interface LockfileEntry {
  name: string;
  version: string;
  resolved?: string;
  integrity?: string;
  dependencies?: Record<string, string>;
  dev?: boolean;
  optional?: boolean;
  peer?: boolean;
}

export interface CompatibilityResult {
  packageName: string;
  currentVersion: string;
  requiredRange: string;
  satisfied: boolean;
  peerDependencies: PeerDependencyConflict[];
}

export interface PeerDependencyConflict {
  packageName: string;
  requiredRange: string;
  installedVersion?: string;
  dependentPackage: string;
}

export interface SecurityAdvisory {
  id: string;
  source: string;
  severity: "critical" | "high" | "medium" | "low";
  title: string;
  description: string;
  affectedVersions: string;
  fixedVersions: string[];
  references: string[];
  publishedAt: string;
  updatedAt?: string;
}

export interface RegressionSignal {
  type: "test-failure" | "build-failure" | "performance-regression" | "flaky-test";
  description: string;
  confidence: number;
  affectedTests?: string[];
  affectedFiles?: string[];
  metadata?: Record<string, unknown>;
}

export interface DiffPosition {
  filePath: string;
  oldLine?: number;
  newLine?: number;
  side: "left" | "right";
}

export interface InlineComment {
  id: string;
  findingId: string;
  diffPosition: DiffPosition;
  body: string;
  author: string;
  createdAt: string;
  status: "open" | "resolved" | "dismissed";
  replies: InlineCommentReply[];
}

export interface InlineCommentReply {
  id: string;
  commentId: string;
  body: string;
  author: string;
  createdAt: string;
}

export interface PRSummary {
  totalFindings: number;
  findingsBySeverity: Record<ReviewSeverity, number>;
  findingsByCategory: Record<ReviewCategory, number>;
  breakingChanges: BreakingChangeSummary[];
  testImpacts: TestImpactSummary[];
  riskScore: number;
  recommendation: "approve" | "request-changes" | "investigate";
}

export interface BreakingChangeSummary {
  symbol: string;
  filePath: string;
  changeType: string;
  severity: ReviewSeverity;
}

export interface TestImpactSummary {
  testFile: string;
  riskLevel: "high" | "medium" | "low";
  impactedSources: string[];
}

export interface ReviewConfig {
  enabledCategories: ReviewCategory[];
  severityThreshold: ReviewSeverity;
  failOnCritical: boolean;
  failOnHigh: boolean;
  maxFindingsPerCategory: number;
  customRules: CustomRule[];
}

export interface CustomRule {
  id: string;
  name: string;
  category: ReviewCategory;
  severity: ReviewSeverity;
  pattern: string;
  message: string;
  enabled: boolean;
}

export const DEFAULT_REVIEW_CONFIG: ReviewConfig = {
  enabledCategories: [
    "dependency",
    "manifest",
    "lockfile",
    "compatibility",
    "security",
    "regression",
  ],
  severityThreshold: "medium",
  failOnCritical: true,
  failOnHigh: true,
  maxFindingsPerCategory: 50,
  customRules: [],
};

export interface ReviewResult {
  reviewId: string;
  context: ReviewContext;
  findings: ReviewFinding[];
  summary: PRSummary;
  inlineComments: InlineComment[];
  createdAt: string;
  completedAt: string;
  status: ReviewStatus;
}
