import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import type { ExecutionMetadata, Finding, Report, Severity } from "./types.js";
export interface ScanReportData {
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: {
      enabled: boolean;
      patterns: string[];
    };
  };
  identities: PackageIdentity[];
  records: DependencyRecord[];
  errors: string[];
  execution: ExecutionMetadata;
}
export declare function buildScanReport(data: ScanReportData): Report;
export interface RiskReportData {
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: {
      enabled: boolean;
      patterns: string[];
    };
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
export declare function buildRiskReport(data: RiskReportData): Report;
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
  conflicts: Array<{
    reason: string;
  }>;
  exclusions: Array<{
    packageIdentity: PackageIdentity;
    reason: string;
  }>;
  warnings: string[];
  validationRequirements: string[];
  errors: string[];
  execution?: {
    success: boolean;
    appliedUpdates: Array<{
      packageIdentity: {
        name: string;
      };
      fromVersion: string;
      toVersion: string;
    }>;
    failedUpdates: Array<{
      packageIdentity: {
        name: string;
      };
      fromVersion: string;
      toVersion: string;
      error: string;
    }>;
    lockfileRegenerated: boolean;
    error?: string;
  };
  executionMeta: ExecutionMetadata;
}
export declare function buildUpdateReport(data: UpdateReportData): Report;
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
export declare function buildReviewReport(data: ReviewReportData): Report;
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
export declare function buildCIRegressionReport(data: CIRegressionReportData): Report;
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
export declare function buildPolicyReport(data: PolicyReportData): Report;
//# sourceMappingURL=builders.d.ts.map
