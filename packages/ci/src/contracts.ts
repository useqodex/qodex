import type {
  DependencyRecord,
  PackageIdentity,
  ReleaseChannel,
  RepositorySnapshot,
  UpdateType,
} from "@qodex/domain";

export type CiProvider = "github" | "gitlab" | "circleci" | "jenkins" | "azure";

export type TestFramework = "junit" | "jest" | "vitest" | "mocha" | "pytest";

export type TestStatus = "passed" | "failed" | "skipped" | "error" | "pending";

export type FailureCategory =
  | "assertion"
  | "timeout"
  | "infrastructure"
  | "setup"
  | "teardown"
  | "flaky"
  | "unknown";

export type ConfidenceLevel = "high" | "medium" | "low" | "none";

// Re-export domain types
export type { DependencyRecord, PackageIdentity, ReleaseChannel, RepositorySnapshot, UpdateType };

export interface CiContext {
  provider: CiProvider;
  repository: {
    owner: string;
    name: string;
    defaultBranch: string;
  };
  workflow: {
    id: string;
    name: string;
    runNumber: number;
    runAttempt: number;
  };
  commit: {
    sha: string;
    branch: string;
    author: string;
    message: string;
  };
  environment: {
    os: string;
    architecture: string;
    nodeVersion?: string;
    runtime?: string;
  };
  timestamp: string;
}

export interface TestCase {
  name: string;
  className?: string;
  file?: string;
  line?: number;
  status: TestStatus;
  duration: number;
  failure?: TestFailure;
  skippedReason?: string;
  framework: TestFramework;
}

export interface TestFailure {
  message: string;
  type: string;
  stack?: string;
  category: FailureCategory;
  isFlaky: boolean;
}

export interface TestSuite {
  name: string;
  file?: string;
  tests: TestCase[];
  totalTests: number;
  passed: number;
  failed: number;
  skipped: number;
  duration: number;
  timestamp: string;
  framework: TestFramework;
}

export interface TestRun {
  suites: TestSuite[];
  totalTests: number;
  totalPassed: number;
  totalFailed: number;
  totalSkipped: number;
  totalDuration: number;
  framework: TestFramework;
  timestamp: string;
}

export interface WorkflowLogEntry {
  timestamp: string;
  level: "info" | "warn" | "error" | "debug";
  message: string;
  step?: string;
  job?: string;
  runner?: string;
}

export interface WorkflowLog {
  entries: WorkflowLogEntry[];
  startTime: string;
  endTime: string;
  duration: number;
  conclusion: "success" | "failure" | "cancelled" | "skipped";
  jobs: WorkflowJob[];
}

export interface WorkflowJob {
  id: string;
  name: string;
  status: "completed" | "in_progress" | "queued" | "waiting";
  conclusion?: "success" | "failure" | "cancelled" | "skipped";
  steps: WorkflowStep[];
  startedAt: string;
  completedAt?: string;
  runner?: {
    name: string;
    os: string;
    architecture: string;
  };
}

export interface WorkflowStep {
  name: string;
  status: "completed" | "in_progress" | "queued" | "waiting";
  conclusion?: "success" | "failure" | "cancelled" | "skipped";
  startedAt: string;
  completedAt?: string;
  output?: string;
}

export interface FailureFingerprint {
  id: string;
  hash: string;
  testName: string;
  failureType: string;
  failureMessage: string;
  normalizedMessage: string;
  category: FailureCategory;
  framework: TestFramework;
  firstSeen: string;
  lastSeen: string;
  occurrences: number;
  associatedDependencies: PackageIdentity[];
  isFlaky: boolean;
}

export interface BaselineRun {
  runId: string;
  context: CiContext;
  testRun: TestRun;
  workflowLog: WorkflowLog;
  fingerprints: FailureFingerprint[];
  createdAt: string;
}

export interface CandidateRun {
  runId: string;
  context: CiContext;
  testRun: TestRun;
  workflowLog: WorkflowLog;
  fingerprints: FailureFingerprint[];
  baselineRunId: string;
  createdAt: string;
}

export interface TestDiff {
  added: TestCase[];
  removed: TestCase[];
  changed: TestCaseChange[];
  unchanged: TestCase[];
  newFailures: TestCase[];
  fixedFailures: TestCase[];
  flakyCandidates: TestCase[];
}

export interface TestCaseChange {
  before: TestCase;
  after: TestCase;
  statusChanged: boolean;
  durationChanged: boolean;
  durationDelta: number;
}

export interface InfrastructureSignal {
  type:
    | "runner_restart"
    | "network_timeout"
    | "disk_full"
    | "memory_pressure"
    | "rate_limit"
    | "dependency_install_failure"
    | "cache_corruption"
    | "unknown"
    | "timeout";
  confidence: ConfidenceLevel;
  evidence: string[];
  jobName: string;
  stepName?: string;
  timestamp: string;
}

export interface FlakyTestHeuristic {
  testName: string;
  framework: TestFramework;
  failureCount: number;
  totalRuns: number;
  flakyRate: number;
  confidence: ConfidenceLevel;
  patterns: string[];
  recentOccurrences: number;
  associatedFingerprints: string[];
}

export interface DependencyCorrelation {
  dependency: PackageIdentity;
  correlatedFailures: FailureFingerprint[];
  correlationStrength: number;
  confidence: ConfidenceLevel;
  changeType: "added" | "updated" | "removed" | "unchanged";
  versionChange?: {
    from: string;
    to: string;
    updateType: UpdateType;
  };
  evidence: string[];
}

export interface RegressionEvidence {
  type: "test_failure" | "infrastructure" | "dependency_change" | "flaky_test" | "performance";
  confidence: ConfidenceLevel;
  description: string;
  supportingData: Record<string, unknown>;
  fingerprints: string[];
  relatedDependencies: PackageIdentity[];
}

export interface RegressionClassification {
  classification: "regression" | "infrastructure" | "flaky" | "pre_existing" | "unknown";
  confidence: ConfidenceLevel;
  primaryEvidence: RegressionEvidence[];
  contributingFactors: RegressionEvidence[];
  recommendedAction: "investigate" | "retry" | "ignore" | "update_dependency" | "fix_test";
}

export interface CiAnalysisResult {
  analysisId: string;
  baseline: BaselineRun;
  candidate: CandidateRun;
  testDiff: TestDiff;
  infrastructureSignals: InfrastructureSignal[];
  flakyHeuristics: FlakyTestHeuristic[];
  dependencyCorrelations: DependencyCorrelation[];
  regressionClassifications: Map<string, RegressionClassification>;
  summary: {
    newFailures: number;
    fixedFailures: number;
    flakyCandidates: number;
    infrastructureIssues: number;
    dependencyCorrelations: number;
    overallConfidence: ConfidenceLevel;
  };
  createdAt: string;
}

export interface CiAnalyzerConfig {
  baselineRetentionDays: number;
  flakyThreshold: number;
  minCorrelationStrength: number;
  confidenceThresholds: {
    high: number;
    medium: number;
    low: number;
  };
  infrastructurePatterns: Record<string, RegExp>;
}

export const defaultCiAnalyzerConfig: CiAnalyzerConfig = {
  baselineRetentionDays: 30,
  flakyThreshold: 0.1,
  minCorrelationStrength: 0.3,
  confidenceThresholds: {
    high: 0.8,
    medium: 0.5,
    low: 0.2,
  },
  infrastructurePatterns: {
    runner_restart: /runner (restart|reboot|terminated|shutdown)/i,
    network_timeout: /(timeout|connection (reset|refused|timed out)|dns (lookup|resolve) failed)/i,
    disk_full: /(no space left|disk full|ENOSPC)/i,
    memory_pressure: /(out of memory|OOM killed|memory limit|SIGKILL)/i,
    rate_limit: /(rate limit|too many requests|429|throttle)/i,
    dependency_install_failure:
      /(npm (install|ci) failed|yarn install failed|pnpm install failed|bun install failed)/i,
    cache_corruption: /(cache (corrupt|invalid|mismatch)|tar (corrupt|invalid))/i,
  },
};

export class CiError extends Error {
  constructor(
    public readonly code: CiErrorCode,
    message: string,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = "CiError";
  }

  override name = "CiError";
}

export enum CiErrorCode {
  ParseError = "PARSE_ERROR",
  InvalidFormat = "INVALID_FORMAT",
  MissingBaseline = "MISSING_BASELINE",
  ConfigurationError = "CONFIGURATION_ERROR",
  NetworkError = "NETWORK_ERROR",
  NotFound = "NOT_FOUND",
}
