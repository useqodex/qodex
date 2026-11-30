// Qodex MCP Server - Tool handlers calling into Qodex packages

import type {
  CiFinding,
  DependencyRecord,
  RepositorySnapshot,
  RiskFinding,
  RiskSeverity,
  UpdatePlan,
  UpdateResult,
} from "@qodex/domain";
import type {
  AffectedSymbol,
  CodeSymbol,
  FileClassification,
  TestRelationship,
} from "@qodex/intelligence";
import type { DependencyChange, ReviewContext } from "@qodex/review";
import type { CiAnalyzeResponse, McpToolResult } from "./types.js";
import { computeObjectHash } from "@qodex/common/hash";

interface BaseHandlerInput {
  rootPath: string;
  [key: string]: unknown;
}

// Allowed registry hosts - only npm registry by default
const ALLOWED_REGISTRY_HOSTS = ["registry.npmjs.org", "registry.yarnpkg.com"];

/**
 * Validates a registry URL to prevent SSRF attacks.
 * Blocks private/internal addresses, localhost, and non-allowed hosts.
 */
function validateRegistryUrl(registryUrl: string): string {
  try {
    const url = new URL(registryUrl);

    // Only allow https
    if (url.protocol !== "https:") {
      throw new Error("Only HTTPS registry URLs are allowed");
    }

    const hostname = url.hostname.toLowerCase();

    // Block localhost and loopback
    if (hostname === "localhost" || hostname === "127.0.0.1" || hostname === "::1") {
      throw new Error("Localhost registry URLs are not allowed");
    }

    // Block private IP ranges (RFC 1918)
    const ipv4 = hostname.match(/^(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
    if (ipv4) {
      const [, a, b] = ipv4.map(Number);
      // 10.0.0.0/8, 172.16.0.0/12, 192.168.0.0/16
      if (a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)) {
        throw new Error("Private IP registry URLs are not allowed");
      }
      // 169.254.0.0/16 (link-local)
      if (a === 169 && b === 254) {
        throw new Error("Link-local registry URLs are not allowed");
      }
      // 100.64.0.0/10 (CGNAT)
      if (a === 100 && b >= 64 && b <= 127) {
        throw new Error("CGNAT registry URLs are not allowed");
      }
    }

    // Block link-local IPv6 (fe80::/10)
    if (hostname.startsWith("fe80:")) {
      throw new Error("Link-local IPv6 registry URLs are not allowed");
    }

    // Block unique local IPv6 (fc00::/7)
    if (hostname.startsWith("fc") || hostname.startsWith("fd")) {
      throw new Error("Unique local IPv6 registry URLs are not allowed");
    }

    // Only allow known registry hosts
    if (!ALLOWED_REGISTRY_HOSTS.includes(hostname)) {
      throw new Error(`Registry host '${hostname}' is not allowed. Allowed: ${ALLOWED_REGISTRY_HOSTS.join(", ")}`);
    }

    return registryUrl;
  } catch (error) {
    if (error instanceof Error) throw error;
    throw new Error("Invalid registry URL");
  }
}

export interface ScanHandlerInput {
  rootPath: string;
  includeTransitive?: boolean;
  includeDev?: boolean;
  includeOptional?: boolean;
}

export interface InspectHandlerInput {
  packageName: string;
  registry?: string;
}

export interface GraphHandlerInput {
  rootPath: string;
  format?: "json" | "mermaid" | "dot";
  depth?: number;
  focus?: string[];
}

export interface VersionsHandlerInput {
  packageName: string;
  currentVersion: string;
  strategy?: "patch" | "minor" | "major" | "latest";
  registry?: string;
}

export interface PlanUpdateHandlerInput {
  rootPath: string;
  strategy?: "patch" | "minor" | "major" | "latest";
  exclude?: string[];
  includeDev?: boolean;
  dryRun?: boolean;
}

export interface ExecuteUpdateHandlerInput {
  rootPath: string;
  plan: UpdatePlan;
}

export interface RiskScanHandlerInput {
  rootPath: string;
  includeTransitive?: boolean;
  severityThreshold?: "critical" | "high" | "medium" | "low";
}

export interface CiAnalyzeHandlerInput {
  rootPath: string;
  workflowRunId?: string;
  logsPath?: string;
  junitPaths?: string[];
}

export interface ReviewHandlerInput {
  rootPath: string;
  baseCommit: string;
  headCommit: string;
  dependencyChanges?: unknown[];
  riskFindings?: unknown[];
  ciFindings?: unknown[];
}

export interface PolicyEvaluateHandlerInput {
  rootPath: string;
  policy?: string;
}

export interface IntelligenceScanHandlerInput {
  rootPath: string;
  baseCommit?: string;
  headCommit?: string;
}

export interface MutationApprovalHandlerInput {
  rootPath: string;
  plan: UpdatePlan;
  action: "approve" | "reject";
  reason?: string;
}

function getVersion(record: DependencyRecord): string | undefined {
  return record.resolvedVersion ?? record.currentVersion ?? record.requestedRange;
}

async function handleScan(input: BaseHandlerInput): Promise<McpToolResult> {
  const { discoverDependencies } = await import("@qodex/registry");
  const { DependencyGraph } = await import("@qodex/graph");
  const result = discoverDependencies({ startPath: input.rootPath });

  const graph = DependencyGraph.fromRecords(result.records);
  const nodes = graph.getNodes().map((n) => ({
    identity: n.identity,
    version: n.version,
    dependencyType: n.dependencyType,
    direct: n.direct,
    workspace: n.workspace,
  }));

  const edges = graph.getEdges().map((e) => ({
    from: e.from,
    to: e.to,
    type: e.type,
  }));

  const stats = graph.getStats();
  const duplicates = graph.findDuplicateVersions();

  return {
    success: true,
    data: {
      dependencies: result.records,
      graph: { nodes, edges },
      stats: { nodeCount: stats.nodeCount, edgeCount: stats.edgeCount },
      duplicates,
    },
  };
}

async function handleInspect(input: BaseHandlerInput): Promise<McpToolResult> {
  const { NpmRegistryClient } = await import("@qodex/registry");
  const packageName = input.packageName as string;
  const registry = input.registry as string | undefined;
  const validatedRegistry = registry ? validateRegistryUrl(registry) : "https://registry.npmjs.org";
  const client = new NpmRegistryClient(validatedRegistry);
  const metadata = await client.getPackageMetadata(packageName);

  if (!metadata) {
    return { success: false, error: `Package ${packageName} not found` };
  }

  const versions = Object.keys(metadata.versions).sort();
  const latest = metadata["dist-tags"].latest || versions[versions.length - 1];

  return {
    success: true,
    data: {
      identity: { name: metadata.name, canonicalId: metadata.name },
      versions,
      latest,
      distTags: metadata["dist-tags"],
      metadata: {
        description: metadata.description,
        repository: metadata.repository?.url,
        homepage: metadata.homepage,
        license: metadata.license,
        maintainers: metadata.maintainers,
        time: metadata.time,
      },
    },
  };
}

async function handleGraph(input: BaseHandlerInput): Promise<McpToolResult> {
  const { discoverDependencies } = await import("@qodex/registry");
  const { DependencyGraph } = await import("@qodex/graph");
  const result = discoverDependencies({ startPath: input.rootPath });
  const graph = DependencyGraph.fromRecords(result.records);

  const format = input.format as "json" | "mermaid" | "dot" | undefined;
  const depth = input.depth as number | undefined;
  const focus = input.focus as string[] | undefined;

  let output: string;
  const snapshot = graph.toSnapshot();
  switch (format) {
    case "mermaid":
      output = toMermaid(snapshot.nodes, snapshot.edges, depth, focus);
      break;
    case "dot":
      output = toDot(snapshot.nodes, snapshot.edges, depth, focus);
      break;
    default:
      output = JSON.stringify(snapshot, null, 2);
  }

  return {
    success: true,
    data: {
      nodes: graph.getNodes().map((n) => ({
        identity: n.identity,
        version: n.version,
        dependencyType: n.dependencyType,
        direct: n.direct,
        workspace: n.workspace,
      })),
      edges: graph.getEdges().map((e) => ({
        from: e.from,
        to: e.to,
        type: e.type,
      })),
      format: format || "json",
      output,
    },
  };
}

function toMermaid(
  nodes: Array<{ identity: { canonicalId: string; name: string }; version: string | undefined }>,
  edges: Array<{ from: string; to: string; type: string }>,
  _depth?: number,
  _focus?: string[],
): string {
  let mermaid = "graph TD\n";
  const nodeIds = new Map<string, string>();
  let nodeCounter = 0;

  for (const node of nodes) {
    const id = `n${nodeCounter++}`;
    nodeIds.set(node.identity.canonicalId, id);
    mermaid += `  ${id}["${node.identity.name}@${node.version || "unknown"}"]\n`;
  }

  for (const edge of edges) {
    const fromId = nodeIds.get(edge.from);
    const toId = nodeIds.get(edge.to);
    if (fromId && toId) {
      mermaid += `  ${fromId} -->|${edge.type}| ${toId}\n`;
    }
  }

  return mermaid;
}

function toDot(
  nodes: Array<{ identity: { canonicalId: string; name: string }; version: string | undefined }>,
  edges: Array<{ from: string; to: string; type: string }>,
  _depth?: number,
  _focus?: string[],
): string {
  let dot = "digraph dependencies {\n";
  const nodeIds = new Map<string, string>();
  let nodeCounter = 0;

  for (const node of nodes) {
    const id = `n${nodeCounter++}`;
    nodeIds.set(node.identity.canonicalId, id);
    dot += `  ${id} [label="${node.identity.name}@${node.version || "unknown"}"];\n`;
  }

  for (const edge of edges) {
    const fromId = nodeIds.get(edge.from);
    const toId = nodeIds.get(edge.to);
    if (fromId && toId) {
      dot += `  ${fromId} -> ${toId} [label="${edge.type}"];\n`;
    }
  }

  dot += "}\n";
  return dot;
}

async function handleVersions(input: BaseHandlerInput): Promise<McpToolResult> {
  const { NpmRegistryClient } = await import("@qodex/registry");
  const packageName = input.packageName as string;
  const currentVersion = input.currentVersion as string;
  const registry = input.registry as string | undefined;
  const _strategy = input.strategy as "patch" | "minor" | "major" | "latest" | undefined;
  const validatedRegistry = registry ? validateRegistryUrl(registry) : "https://registry.npmjs.org";
  const client = new NpmRegistryClient(validatedRegistry);
  const metadata = await client.getPackageMetadata(packageName);

  if (!metadata) {
    return { success: false, error: `Package ${packageName} not found` };
  }

  const versions = Object.keys(metadata.versions).sort();
  const currentIdx = versions.indexOf(currentVersion);
  const availableVersions = currentIdx >= 0 ? versions.slice(currentIdx) : versions;

  const candidates = availableVersions.map((v) => ({
    version: v,
    type: "patch" as const,
    releaseDate: metadata.time[v] || "",
    isDeprecated: false,
  }));

  return {
    success: true,
    data: {
      current: currentVersion,
      candidates,
      latest: metadata["dist-tags"].latest || versions[versions.length - 1],
    },
  };
}

async function handlePlanUpdate(input: BaseHandlerInput): Promise<McpToolResult> {
  const { discoverDependencies } = await import("@qodex/registry");
  const { generateUpdatePlan, defaultStrategyConfig, resolveTargetVersion, filterCandidates } =
    await import("@qodex/updates");
  const { NpmRegistryClient } = await import("@qodex/registry");

  const exclude = input.exclude as string[] | undefined;
  const includeDev = input.includeDev as boolean | undefined;
  const strategy = input.strategy as "patch" | "minor" | "major" | "latest" | undefined;
  const dryRun = input.dryRun as boolean | undefined;

  const discovery = discoverDependencies({ startPath: input.rootPath });
  const client = new NpmRegistryClient();

  const candidates = await Promise.all(
    discovery.records
      .filter((r) => r.dependencyType === "direct")
      .filter((r) => !exclude?.includes(r.identity.name))
      .filter((r) => includeDev !== false || r.dependencyType !== "development")
      .map(async (record) => {
        const metadata = await client.getPackageMetadata(record.identity.name);
        if (!metadata) return null;
        const versions = Object.keys(metadata.versions).sort();
        const targetVersion = resolveTargetVersion(
          getVersion(record) || "",
          versions,
          strategy || "latest",
        );
        if (!targetVersion || targetVersion === getVersion(record)) return null;
        return {
          packageIdentity: record.identity,
          currentVersion: getVersion(record) || "",
          targetVersion,
          updateType: "patch" as const,
          releaseChannel: "stable" as const,
          registrySource: "npm",
          releaseMetadata: {
            version: targetVersion,
            deprecated: false,
            deprecationDate: undefined,
          },
          eligibility: "eligible" as const,
          exclusionReasons: [],
        };
      }),
  );

  const validCandidates = candidates.filter((c): c is NonNullable<typeof c> => c !== null);
  const config = defaultStrategyConfig();
  config.strategy = strategy || "latest";
  config.excludePackages = exclude || [];
  const filtered = filterCandidates(validCandidates, config);

  const snapshot: RepositorySnapshot = {
    path: input.rootPath,
    digest: computeObjectHash({ path: input.rootPath }),
    capturedAt: new Date().toISOString(),
  };

  const plan = generateUpdatePlan(filtered, snapshot, "0.1.0", undefined);

  return {
    success: true,
    data: {
      plan: {
        updates: plan.updates.map((u) => ({
          packageName: u.packageIdentity.name,
          currentVersion: u.fromVersion,
          targetVersion: u.toVersion,
          type: u.updateType,
          isDirect: true,
          isDevDependency: u.packageIdentity.name.includes("dev"),
        })),
        conflicts: plan.conflicts,
        grouped: plan.groups.length > 0,
      },
      dryRun: dryRun ?? true,
    },
  };
}

async function handleExecuteUpdate(input: BaseHandlerInput): Promise<McpToolResult> {
  const { executeUpdatePlan } = await import("@qodex/updates");
  const planInput = input.plan as {
    updates: Array<{ packageName: string; targetVersion: string }>;
  };

  // Convert simplified plan input to full UpdatePlan
  const now = new Date().toISOString();
  const plan: UpdatePlan = {
    planId: `plan-${Date.now()}`,
    schemaVersion: "1.0.0",
    engineVersion: "0.1.0",
    repositorySnapshot: {
      path: input.rootPath,
      digest: computeObjectHash({ path: input.rootPath }),
      capturedAt: now,
    },
    policyVersion: undefined,
    generatedAt: now,
    updates: planInput.updates.map((u) => ({
      packageIdentity: {
        ecosystem: "npm",
        registry: "https://registry.npmjs.org",
        namespace: undefined,
        name: u.packageName,
        source: "npm",
        canonicalId: u.packageName,
      },
      fromVersion: "",
      toVersion: u.targetVersion,
      updateType: "patch",
      executionBackend: "npm",
      evidence: [],
      riskReferences: [],
      requiresApproval: false,
    })),
    groups: [],
    conflicts: [],
    exclusions: [],
    warnings: [],
    validationRequirements: [],
  };

  const result: UpdateResult = await executeUpdatePlan(plan, {
    workingDirectory: input.rootPath,
    dryRun: false,
  });

  return {
    success: true,
    data: {
      success: result.success,
      updated: result.appliedUpdates.map((u) => ({
        packageName: u.packageIdentity.name,
        from: u.fromVersion,
        to: u.toVersion,
      })),
      failed: result.failedUpdates.map((e) => ({
        packageName: e.packageIdentity.name,
        reason: e.error,
      })),
      lockfileRegenerated: result.lockfileRegenerated,
    },
  };
}

async function handleRiskScan(input: BaseHandlerInput): Promise<McpToolResult> {
  const { discoverDependencies } = await import("@qodex/registry");
  const { RiskEngine, defaultRiskConfig } = await import("@qodex/risk");
  const { NpmRegistryClient } = await import("@qodex/registry");

  const includeTransitive = input.includeTransitive as boolean | undefined;
  const severityThreshold = input.severityThreshold as
    | "critical"
    | "high"
    | "medium"
    | "low"
    | undefined;

  const discovery = discoverDependencies({ startPath: input.rootPath });
  const _client = new NpmRegistryClient();
  const engine = new RiskEngine(defaultRiskConfig());

  const records = discovery.records.filter((r) => includeTransitive !== false || r.direct);

  const snapshot: RepositorySnapshot = {
    path: input.rootPath,
    digest: computeContentHash({ path: input.rootPath, records: discovery.records }),
    capturedAt: new Date().toISOString(),
  };

  const riskResult = await engine.analyze(records, snapshot);

  const severityOrder: RiskSeverity[] = ["very-low", "low", "moderate", "high", "critical"];
  const mappedThreshold =
    severityThreshold === "medium" ? "moderate" : (severityThreshold as RiskSeverity | undefined);
  const thresholdIdx = severityOrder.indexOf(mappedThreshold || "moderate");

  const findings = riskResult.findings
    .filter((f) => severityOrder.indexOf(f.severity) >= thresholdIdx)
    .map((f) => ({
      packageName: f.packageIdentity.name,
      version: f.packageIdentity.name,
      advisoryId: f.ruleId,
      severity: f.severity,
      title: f.recommendation,
      description: f.recommendation,
      affectedVersions: "",
      fixedVersions: [],
      references: f.sources,
      source: f.category,
    }));

  const summary = findings.reduce(
    (acc, f) => {
      acc[f.severity] = (acc[f.severity] || 0) + 1;
      return acc;
    },
    { critical: 0, high: 0, medium: 0, low: 0 } as Record<string, number>,
  );

  return { success: true, data: { findings, summary } };
}

async function handleCiAnalyze(input: BaseHandlerInput): Promise<McpToolResult> {
  const { parseJUnitXml } = await import("@qodex/ci");
  const { parseGitHubWorkflowLog } = await import("@qodex/ci");
  const { classifyInfrastructureSignals } = await import("@qodex/ci");
  const { computeTestDiff } = await import("@qodex/ci");
  const { FlakyTestDetector } = await import("@qodex/ci");

  const _rootPath = input.rootPath as string;
  const _workflowRunId = input.workflowRunId as string | undefined;
  const logsPath = input.logsPath as string | undefined;
  const junitPaths = input.junitPaths as string[] | undefined;

  const findings: CiAnalyzeResponse["findings"] = [];
  const correlations: CiAnalyzeResponse["correlations"] = [];

  try {
    const logsPathValue = logsPath;
    const junitPathsValue = junitPaths;

    let workflowLog = null;
    if (logsPathValue) {
      const fs = await import("node:fs/promises");
      const logContent = await fs.readFile(logsPathValue, "utf-8");
      workflowLog = parseGitHubWorkflowLog(logContent);
    }

    let baselineTestRun = null;
    let candidateTestRun = null;

    if (junitPathsValue && junitPathsValue.length >= 2) {
      const fs = await import("node:fs/promises");
      const baselinePath = junitPathsValue[0] as string;
      const candidatePath = junitPathsValue[1] as string;
      const baselineXml = await fs.readFile(baselinePath, "utf-8");
      const candidateXml = await fs.readFile(candidatePath, "utf-8");
      baselineTestRun = parseJUnitXml(baselineXml);
      candidateTestRun = parseJUnitXml(candidateXml);
    } else if (junitPathsValue && junitPathsValue.length === 1) {
      const fs = await import("node:fs/promises");
      const candidatePath = junitPathsValue[0] as string;
      const candidateXml = await fs.readFile(candidatePath, "utf-8");
      candidateTestRun = parseJUnitXml(candidateXml);
    }

    if (workflowLog) {
      const infraSignals = classifyInfrastructureSignals(workflowLog);
      for (const signal of infraSignals) {
        findings.push({
          type: "infrastructure-failure",
          confidence:
            signal.confidence === "high" ? 0.9 : signal.confidence === "medium" ? 0.6 : 0.3,
          description: `Infrastructure signal: ${signal.type} in job ${signal.jobName}`,
          affectedTests: [],
          affectedFiles: [],
          fingerprint: `${signal.type}-${signal.jobName}`,
          evidence: [{ source: "workflow-log", description: signal.evidence.join(", ") }],
        });
      }
    }

    if (baselineTestRun && candidateTestRun) {
      const testDiff = computeTestDiff(baselineTestRun, candidateTestRun);

      for (const failure of testDiff.newFailures) {
        findings.push({
          type: "test-failure",
          confidence: 0.8,
          description: `New test failure: ${failure.name}${failure.className ? ` (${failure.className})` : ""}`,
          affectedTests: [failure.name],
          affectedFiles: failure.file ? [failure.file] : [],
          fingerprint: `new-failure-${failure.name}-${failure.className || ""}`,
          evidence: [{ source: "junit", description: failure.failure?.message || "Test failed" }],
        });
      }

      for (const failure of testDiff.fixedFailures) {
        findings.push({
          type: "test-failure",
          confidence: 0.7,
          description: `Fixed test failure: ${failure.name}${failure.className ? ` (${failure.className})` : ""}`,
          affectedTests: [failure.name],
          affectedFiles: failure.file ? [failure.file] : [],
          fingerprint: `fixed-failure-${failure.name}-${failure.className || ""}`,
          evidence: [{ source: "junit", description: "Test now passes" }],
        });
      }

      const detector = new FlakyTestDetector();
      detector.addTestRun(baselineTestRun, "baseline");
      detector.addTestRun(candidateTestRun, "candidate");
      const flakyHeuristics = detector.detectFlakyTests();

      for (const heuristic of flakyHeuristics) {
        findings.push({
          type: "flaky-test",
          confidence:
            heuristic.confidence === "high" ? 0.8 : heuristic.confidence === "medium" ? 0.5 : 0.3,
          description: `Flaky test detected: ${heuristic.testName} (flaky rate: ${(heuristic.flakyRate * 100).toFixed(1)}%)`,
          affectedTests: [heuristic.testName],
          affectedFiles: [],
          fingerprint: `flaky-${heuristic.testName}`,
          evidence: heuristic.patterns.map((p) => ({ source: "flaky-detector", description: p })),
        });
      }
    } else if (candidateTestRun) {
      for (const suite of candidateTestRun.suites) {
        for (const test of suite.tests) {
          if (test.status === "failed" || test.status === "error") {
            findings.push({
              type: "test-failure",
              confidence: 0.7,
              description: `Test failure: ${test.name}${test.className ? ` (${test.className})` : ""}`,
              affectedTests: [test.name],
              affectedFiles: test.file ? [test.file] : [],
              fingerprint: `failure-${test.name}-${test.className || ""}`,
              evidence: [{ source: "junit", description: test.failure?.message || "Test failed" }],
            });
          }
        }
      }
    }

    // Correlation requires dependency changes which are not provided in the input
    // This can be extended when dependency change data is available
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }

  return { success: true, data: { findings, correlations } };
}

async function handleReview(input: BaseHandlerInput): Promise<McpToolResult> {
  const { runReview } = await import("@qodex/review");
  const { discoverDependencies } = await import("@qodex/registry");

  const baseCommit = input.baseCommit as string;
  const headCommit = input.headCommit as string;
  const dependencyChanges = (input.dependencyChanges as DependencyChange[] | undefined) || [];
  const riskFindings = (input.riskFindings as RiskFinding[] | undefined) || [];
  const ciFindings = (input.ciFindings as CiFinding[] | undefined) || [];

  const _discovery = discoverDependencies({ startPath: input.rootPath });

  const context: ReviewContext = {
    baseCommit,
    headCommit,
    dependencyChanges,
    riskFindings,
    ciFindings,
    diffEntries: [],
    repositorySnapshot: {
      path: input.rootPath,
      digest: computeContentHash({ path: input.rootPath, baseCommit, headCommit }),
      capturedAt: new Date().toISOString(),
    },
  };

  const result = await runReview(context);
  return { success: true, data: result };
}

async function handlePolicyEvaluate(input: BaseHandlerInput): Promise<McpToolResult> {
  const { RiskEngine, defaultRiskConfig } = await import("@qodex/risk");
  const { PolicyEvaluator, defaultPolicies } = await import("@qodex/risk");
  const { discoverDependencies } = await import("@qodex/registry");
  const { NpmRegistryClient } = await import("@qodex/registry");

  const discovery = discoverDependencies({ startPath: input.rootPath });
  const _client = new NpmRegistryClient();
  const engine = new RiskEngine(defaultRiskConfig());

  const snapshot: RepositorySnapshot = {
    path: input.rootPath,
    digest: computeContentHash({ path: input.rootPath, records: discovery.records }),
    capturedAt: new Date().toISOString(),
  };

  const riskResult = await engine.analyze(discovery.records, snapshot);
  const evaluator = new PolicyEvaluator(defaultPolicies);
  const policyResult = evaluator.evaluate(riskResult.findings);

  const findings = policyResult.matched.map((m) => ({
    rule: m.policy.id,
    severity: m.finding.severity,
    message: m.finding.recommendation,
    package: m.finding.packageIdentity.name,
  }));

  const decision = policyResult.shouldFail ? "deny" : "allow";

  return {
    success: true,
    data: {
      decision,
      findings,
      summary: {
        allowed: policyResult.unmatched.length,
        denied: policyResult.matched.filter((m) => m.policy.failOnMatch).length,
        warnings: policyResult.matched.filter((m) => !m.policy.failOnMatch).length,
      },
    },
  };
}

async function handleIntelligenceScan(input: BaseHandlerInput): Promise<McpToolResult> {
  const { parseGitDiff } = await import("@qodex/intelligence");
  const { classifyFile, findTestRelationships, isTestFile, parseFile } = await import(
    "@qodex/intelligence"
  );
  const { analyzeCodeImpact, mapDiffToSymbols } = await import("@qodex/intelligence");

  const rootPath = input.rootPath as string;
  const baseCommit = input.baseCommit as string | undefined;
  const headCommit = input.headCommit as string | undefined;

  try {
    let diffContent = "";
    if (baseCommit && headCommit) {
      const { execFile } = await import("node:child_process");
      const { promisify } = await import("node:util");
      const execFileAsync = promisify(execFile);
      const { stdout } = await execFileAsync("git", ["diff", baseCommit, headCommit, "--"], {
        cwd: rootPath,
      });
      diffContent = stdout;
    } else {
      return {
        success: false,
        error: "Both baseCommit and headCommit are required for intelligence scan",
      };
    }

    const diffEntries = parseGitDiff(diffContent);

    const fileContents = new Map<string, string>();
    const { readFile } = await import("node:fs/promises");
    const { resolve } = await import("node:path");

    for (const entry of diffEntries) {
      const filePath = resolve(rootPath, entry.filePath);
      try {
        const content = await readFile(filePath, "utf-8");
        fileContents.set(entry.filePath, content);
      } catch {
        // File might be deleted, skip
      }
    }

    const classifications = new Map<string, FileClassification>();
    const fileSymbols = new Map<string, CodeSymbol[]>();
    for (const [filePath, content] of fileContents) {
      const parsed = parseFile(filePath, content, "typescript");
      fileSymbols.set(filePath, parsed.symbols);
      classifications.set(filePath, {
        filePath,
        language: parsed.language,
        fileType: classifyFile(filePath, parsed.language),
        imports: parsed.imports,
        exports: parsed.symbols.filter((s) => s.isExported),
        packageReferences: parsed.packageReferences,
        isTestFile: isTestFile(filePath),
        isConfigFile: false,
        symbols: parsed.symbols,
        testRelationships: [],
      });
    }

    const testRelationships: TestRelationship[] = [];
    for (const [filePath, classification] of classifications) {
      if (classification.isTestFile) {
        const rels = findTestRelationships(filePath, classifications);
        testRelationships.push(...rels);
      }
    }

    const codeImpact = await analyzeCodeImpact(diffEntries, fileContents, classifications);

    const affectedSymbols = mapDiffToSymbols(diffEntries, fileSymbols);

    return {
      success: true,
      data: {
        classifications: Array.from(classifications.values()),
        testRelationships,
        breakingChanges: codeImpact.packageImpacts.flatMap((p) => p.breakingChanges),
        codeImpact: {
          packageImpacts: codeImpact.packageImpacts,
          testImpacts: codeImpact.testImpacts,
          summary: {
            breakingChanges: codeImpact.packageImpacts.reduce(
              (sum, p) => sum + p.breakingChanges.length,
              0,
            ),
            behavioralChanges: 0,
            nonBreakingChanges: codeImpact.summary.symbolsAffected,
            affectedTests: codeImpact.summary.testsAffected,
            untestedChanges: 0,
          },
        },
        affectedSymbols: Array.from(affectedSymbols.values())
          .flat()
          .map((s: AffectedSymbol) => ({
            symbol: s.symbol.name,
            filePath: s.symbol.filePath,
            impact: s.impact,
            tests: s.relatedTests,
          })),
      },
    };
  } catch (error) {
    return {
      success: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

async function handleMutationApproval(input: BaseHandlerInput): Promise<McpToolResult> {
  const { executeUpdatePlan } = await import("@qodex/updates");
  const planInput = input.plan as {
    updates: Array<{ packageName: string; targetVersion: string }>;
  };
  const action = input.action as "approve" | "reject";
  const reason = input.reason as string | undefined;

  if (action === "reject") {
    return {
      success: true,
      data: {
        approved: false,
        reason: reason || "Update rejected by user",
        executed: [],
        failed: [],
      },
    };
  }

  // Convert simplified plan input to full UpdatePlan
  const now = new Date().toISOString();
  const plan: UpdatePlan = {
    planId: `plan-${Date.now()}`,
    schemaVersion: "1.0.0",
    engineVersion: "0.1.0",
    repositorySnapshot: {
      path: input.rootPath,
      digest: computeContentHash({ path: input.rootPath, updates: planInput.updates }),
      capturedAt: now,
    },
    policyVersion: undefined,
    generatedAt: now,
    updates: planInput.updates.map((u) => ({
      packageIdentity: {
        ecosystem: "npm",
        registry: "https://registry.npmjs.org",
        namespace: undefined,
        name: u.packageName,
        source: "npm",
        canonicalId: u.packageName,
      },
      fromVersion: "",
      toVersion: u.targetVersion,
      updateType: "patch",
      executionBackend: "npm",
      evidence: [],
      riskReferences: [],
      requiresApproval: false,
    })),
    groups: [],
    conflicts: [],
    exclusions: [],
    warnings: [],
    validationRequirements: [],
  };

  const result: UpdateResult = await executeUpdatePlan(plan, {
    workingDirectory: input.rootPath,
    dryRun: false,
  });

  return {
    success: true,
    data: {
      approved: true,
      executed: result.appliedUpdates.map((u) => ({
        packageName: u.packageIdentity.name,
        from: u.fromVersion,
        to: u.toVersion,
      })),
      failed: result.failedUpdates.map((e) => ({
        packageName: e.packageIdentity.name,
        reason: e.error,
      })),
      lockfileRegenerated: result.lockfileRegenerated,
    },
  };
}

export const handlers = {
  qodex_scan: handleScan,
  qodex_inspect: handleInspect,
  qodex_graph: handleGraph,
  qodex_versions: handleVersions,
  qodex_plan_update: handlePlanUpdate,
  qodex_execute_update: handleExecuteUpdate,
  qodex_risk_scan: handleRiskScan,
  qodex_ci_analyze: handleCiAnalyze,
  qodex_review: handleReview,
  qodex_policy_evaluate: handlePolicyEvaluate,
  qodex_intelligence_scan: handleIntelligenceScan,
  qodex_mutation_approval: handleMutationApproval,
};
