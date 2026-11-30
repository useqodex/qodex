// Qodex MCP Server Types - Tool schemas and request/response types

import type {
  CiFinding,
  DependencyRecord,
  PackageIdentity,
  ReviewFinding,
  RiskFinding,
} from "@qodex/domain";
import type {
  BreakingChange,
  CodeImpactAnalysis,
  FileClassification,
  TestRelationship,
} from "@qodex/intelligence";

export interface McpToolResult<T = unknown> {
  success: boolean;
  data?: T;
  error?: string;
}

export interface ScanRequest {
  rootPath: string;
  includeTransitive?: boolean;
  includeDev?: boolean;
  includeOptional?: boolean;
}

export interface ScanResponse {
  dependencies: DependencyRecord[];
  graph: { nodes: GraphNodeMcp[]; edges: GraphEdgeMcp[] };
  stats: { nodeCount: number; edgeCount: number };
  duplicates: { name: string; versions: string[] }[];
}

export interface GraphNodeMcp {
  identity: PackageIdentity;
  version: string | undefined;
  dependencyType: "direct" | "transitive" | "development" | "optional" | "peer" | "workspace";
  direct: boolean;
  workspace: boolean;
}

export interface GraphEdgeMcp {
  from: string;
  to: string;
  type: "direct" | "transitive" | "development" | "optional" | "peer" | "workspace";
}

export interface InspectRequest {
  packageName: string;
  registry?: string;
}

export interface InspectResponse {
  identity: PackageIdentity;
  versions: string[];
  latest: string;
  distTags: Record<string, string>;
  metadata: {
    description?: string;
    repository?: string;
    homepage?: string;
    license?: string;
    keywords?: string[];
    maintainers?: Array<{ name: string; email?: string }>;
    time: Record<string, string>;
  };
}

export interface GraphRequest {
  rootPath: string;
  format?: "json" | "mermaid" | "dot";
  depth?: number;
  focus?: string[];
}

export interface GraphResponse {
  nodes: GraphNodeMcp[];
  edges: GraphEdgeMcp[];
  format: string;
  output: string;
}

export interface VersionsRequest {
  packageName: string;
  currentVersion: string;
  strategy?: "patch" | "minor" | "major" | "latest";
  registry?: string;
}

export interface VersionCandidateMcp {
  version: string;
  type: "patch" | "minor" | "major" | "prerelease";
  releaseDate: string;
  isDeprecated: boolean;
  changelogUrl?: string;
}

export interface VersionsResponse {
  current: string;
  candidates: VersionCandidateMcp[];
  latest: string;
}

export interface UpdatePlanRequest {
  rootPath: string;
  strategy?: "patch" | "minor" | "major" | "latest";
  exclude?: string[];
  includeDev?: boolean;
  dryRun?: boolean;
}

export interface UpdatePlanResponse {
  plan: {
    updates: Array<{
      packageName: string;
      currentVersion: string;
      targetVersion: string;
      type: "patch" | "minor" | "major";
      isDirect: boolean;
      isDevDependency: boolean;
    }>;
    conflicts: Array<{ packageName: string; reason: string }>;
    grouped: boolean;
  };
  dryRun: boolean;
}

export interface UpdateExecuteRequest {
  rootPath: string;
  plan: UpdatePlanResponse["plan"];
}

export interface UpdateExecuteResponse {
  success: boolean;
  updated: Array<{ packageName: string; from: string; to: string }>;
  failed: Array<{ packageName: string; reason: string }>;
  lockfileRegenerated: boolean;
}

export interface RiskScanRequest {
  rootPath: string;
  includeTransitive?: boolean;
  severityThreshold?: "critical" | "high" | "medium" | "low";
}

export interface RiskScanResponse {
  findings: Array<{
    packageName: string;
    version: string;
    advisoryId: string;
    severity: "critical" | "high" | "medium" | "low";
    title: string;
    description: string;
    affectedVersions: string;
    fixedVersions: string[];
    references: string[];
    source: string;
  }>;
  summary: { critical: number; high: number; medium: number; low: number };
}

export interface CiAnalyzeRequest {
  rootPath: string;
  workflowRunId?: string;
  logsPath?: string;
  junitPaths?: string[];
}

export interface CiAnalyzeResponse {
  findings: Array<{
    type:
      | "test-failure"
      | "build-failure"
      | "performance-regression"
      | "flaky-test"
      | "infrastructure-failure";
    confidence: number;
    description: string;
    affectedTests: string[];
    affectedFiles: string[];
    fingerprint: string;
    evidence: Array<{ source: string; description: string }>;
  }>;
  correlations: Array<{
    dependency: string;
    versionChange: string;
    confidence: number;
    reason: string;
  }>;
}

export interface ReviewRequest {
  rootPath: string;
  baseCommit: string;
  headCommit: string;
  dependencyChanges?: DependencyRecord[];
  riskFindings?: RiskFinding[];
  ciFindings?: CiFinding[];
}

export interface ReviewResponse {
  findings: ReviewFinding[];
  summary: {
    totalFindings: number;
    bySeverity: Record<string, number>;
    byCategory: Record<string, number>;
    riskScore: number;
    recommendation: "approve" | "investigate" | "request-changes";
  };
  inlineComments: Array<{
    filePath: string;
    line: number;
    body: string;
    severity: "critical" | "high" | "medium" | "low";
  }>;
}

export interface PolicyEvaluateRequest {
  rootPath: string;
  policy?: string;
}

export interface PolicyEvaluateResponse {
  decision: "allow" | "deny" | "warn";
  findings: Array<{
    rule: string;
    severity: "critical" | "high" | "medium" | "low";
    message: string;
    package?: string;
  }>;
  summary: { allowed: number; denied: number; warnings: number };
}

export interface IntelligenceScanRequest {
  rootPath: string;
  baseCommit?: string;
  headCommit?: string;
}

export interface IntelligenceScanResponse {
  classifications: FileClassification[];
  testRelationships: TestRelationship[];
  breakingChanges: BreakingChange[];
  codeImpact: CodeImpactAnalysis;
  affectedSymbols: Array<{
    symbol: string;
    filePath: string;
    impact: "breaking" | "behavioral" | "non-breaking";
    tests: string[];
  }>;
}

export interface MutationApprovalRequest {
  rootPath: string;
  plan: UpdatePlanResponse["plan"];
  action: "approve" | "reject";
  reason?: string;
}

export interface MutationApprovalResponse {
  approved: boolean;
  reason?: string;
  executed: Array<{ packageName: string; from: string; to: string }>;
  failed: Array<{ packageName: string; reason: string }>;
  lockfileRegenerated: boolean;
}

export const TOOL_DEFINITIONS = [
  {
    name: "qodex_scan",
    description: "Scan a repository for dependencies and build a dependency graph",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository to scan" },
        includeTransitive: {
          type: "boolean",
          description: "Include transitive dependencies",
          default: true,
        },
        includeDev: { type: "boolean", description: "Include dev dependencies", default: true },
        includeOptional: {
          type: "boolean",
          description: "Include optional dependencies",
          default: false,
        },
      },
      required: ["rootPath"],
    },
  },
  {
    name: "qodex_inspect",
    description: "Inspect a package from the registry to get version metadata",
    inputSchema: {
      type: "object",
      properties: {
        packageName: { type: "string", description: "Package name to inspect" },
        registry: {
          type: "string",
          description: "Registry URL (default: npm)",
          default: "https://registry.npmjs.org",
        },
      },
      required: ["packageName"],
    },
  },
  {
    name: "qodex_graph",
    description: "Get the dependency graph in various formats",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        format: { type: "string", enum: ["json", "mermaid", "dot"], default: "json" },
        depth: { type: "number", description: "Maximum depth to traverse" },
        focus: { type: "array", items: { type: "string" }, description: "Packages to focus on" },
      },
      required: ["rootPath"],
    },
  },
  {
    name: "qodex_versions",
    description: "Get available version candidates for a package",
    inputSchema: {
      type: "object",
      properties: {
        packageName: { type: "string", description: "Package name" },
        currentVersion: { type: "string", description: "Current version" },
        strategy: {
          type: "string",
          enum: ["patch", "minor", "major", "latest"],
          default: "latest",
        },
        registry: { type: "string", default: "https://registry.npmjs.org" },
      },
      required: ["packageName", "currentVersion"],
    },
  },
  {
    name: "qodex_plan_update",
    description: "Create an update plan for a repository",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        strategy: {
          type: "string",
          enum: ["patch", "minor", "major", "latest"],
          default: "latest",
        },
        exclude: {
          type: "array",
          items: { type: "string" },
          description: "Packages to exclude from updates",
        },
        includeDev: { type: "boolean", default: true },
        dryRun: { type: "boolean", default: true },
      },
      required: ["rootPath"],
    },
  },
  {
    name: "qodex_execute_update",
    description: "Execute an update plan",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        plan: {
          type: "object",
          description: "Update plan from qodex_plan_update",
          properties: {
            updates: {
              type: "array",
              description: "List of updates to execute",
              items: {
                type: "object",
                properties: {
                  packageName: { type: "string", description: "Package name" },
                  currentVersion: { type: "string", description: "Current version" },
                  targetVersion: { type: "string", description: "Target version" },
                  type: { type: "string", enum: ["patch", "minor", "major"], description: "Update type" },
                  isDirect: { type: "boolean", description: "Whether direct dependency" },
                  isDevDependency: { type: "boolean", description: "Whether dev dependency" },
                },
                required: ["packageName", "targetVersion"],
              },
            },
            conflicts: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  packageName: { type: "string" },
                  reason: { type: "string" },
                },
                required: ["packageName", "reason"],
              },
            },
            grouped: { type: "boolean" },
          },
          required: ["updates"],
        },
      },
      required: ["rootPath", "plan"],
    },
  },
  {
    name: "qodex_risk_scan",
    description: "Scan for security advisories and risk findings",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        includeTransitive: { type: "boolean", default: true },
        severityThreshold: {
          type: "string",
          enum: ["critical", "high", "medium", "low"],
          default: "medium",
        },
      },
      required: ["rootPath"],
    },
  },
  {
    name: "qodex_ci_analyze",
    description: "Analyze CI/CD logs for regressions and failures",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        workflowRunId: { type: "string", description: "GitHub Actions workflow run ID" },
        logsPath: { type: "string", description: "Path to workflow logs file" },
        junitPaths: {
          type: "array",
          items: { type: "string" },
          description: "Paths to JUnit XML files",
        },
      },
      required: ["rootPath"],
    },
  },
  {
    name: "qodex_review",
    description: "Review dependency and source changes in a PR",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        baseCommit: { type: "string", description: "Base commit SHA" },
        headCommit: { type: "string", description: "Head commit SHA" },
        dependencyChanges: {
          type: "array",
          items: { type: "object" },
          description: "Dependency changes from scan",
        },
        riskFindings: {
          type: "array",
          items: { type: "object" },
          description: "Risk findings from risk scan",
        },
        ciFindings: {
          type: "array",
          items: { type: "object" },
          description: "CI findings from CI analysis",
        },
      },
      required: ["rootPath", "baseCommit", "headCommit"],
    },
  },
  {
    name: "qodex_policy_evaluate",
    description: "Evaluate repository against policies",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        policy: { type: "string", description: "Policy configuration (optional)" },
      },
      required: ["rootPath"],
    },
  },
  {
    name: "qodex_intelligence_scan",
    description:
      "Scan repository for code intelligence: file classification, test relationships, breaking changes",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        baseCommit: { type: "string", description: "Base commit for diff analysis" },
        headCommit: { type: "string", description: "Head commit for diff analysis" },
      },
      required: ["rootPath"],
    },
  },
  {
    name: "qodex_mutation_approval",
    description: "Approve or reject an update plan execution",
    inputSchema: {
      type: "object",
      properties: {
        rootPath: { type: "string", description: "Root path of the repository" },
        plan: {
          type: "object",
          description: "Update plan from qodex_plan_update",
          properties: {
            updates: {
              type: "array",
              description: "List of updates to execute",
              items: {
                type: "object",
                properties: {
                  packageName: { type: "string", description: "Package name" },
                  currentVersion: { type: "string", description: "Current version" },
                  targetVersion: { type: "string", description: "Target version" },
                  type: { type: "string", enum: ["patch", "minor", "major"], description: "Update type" },
                  isDirect: { type: "boolean", description: "Whether direct dependency" },
                  isDevDependency: { type: "boolean", description: "Whether dev dependency" },
                },
                required: ["packageName", "targetVersion"],
              },
            },
            conflicts: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  packageName: { type: "string" },
                  reason: { type: "string" },
                },
                required: ["packageName", "reason"],
              },
            },
            grouped: { type: "boolean" },
          },
          required: ["updates"],
        },
        action: { type: "string", enum: ["approve", "reject"], description: "Action to take" },
        reason: {
          type: "string",
          description: "Reason for rejection (required if action is reject)",
        },
      },
      required: ["rootPath", "plan", "action"],
    },
  },
] as const;
