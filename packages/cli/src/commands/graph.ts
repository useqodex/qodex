import type { Diagnostics } from "@qodex/common/diagnostics";
import { DependencyGraph, type GraphEdge, type GraphNode } from "@qodex/graph";
import { discoverDependencies } from "@qodex/registry";
import type { QodexConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

export async function cmdGraph(
  args: string[],
  format: OutputFormat | undefined,
  config: QodexConfig,
  progressEnabled: boolean,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  void config;
  void progressEnabled;
  const startPath = args[0] ?? process.cwd();

  let discovery: ReturnType<typeof discoverDependencies>;
  try {
    discovery = discoverDependencies({ startPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("graph failed", {
      operation: "graph",
      cause: error instanceof Error ? error : new Error(message),
    });
    return {
      exitCode: ExitCode.GeneralError,
      output: `graph failed: ${message}`,
    };
  }

  const graph = DependencyGraph.fromRecords(discovery.records);

  const outputData = {
    command: "graph",
    repository: discovery.repository,
    stats: graph.getStats(),
    nodes: graph.getNodes(),
    edges: graph.getEdges(),
    duplicates: graph.findDuplicateVersions(),
    errors: discovery.errors,
  };

  const output = format === "json" ? formatJson(outputData) : renderGraphMarkdown(outputData);

  return {
    exitCode: discovery.errors.length > 0 ? ExitCode.ValidationError : ExitCode.Success,
    output,
  };
}

function renderGraphMarkdown(data: {
  command: string;
  repository: {
    path: string;
    packageJsonPath: string;
    packageLockPath: string | undefined;
    hasLockfile: boolean;
    workspaces: { enabled: boolean; patterns: string[] };
  };
  stats: { nodeCount: number; edgeCount: number };
  nodes: GraphNode[];
  edges: GraphEdge[];
  duplicates: { name: string; versions: string[] }[];
  errors: string[];
}): string {
  const lines: string[] = [];
  lines.push(`# Dependency Graph`);
  lines.push(``);
  lines.push(`## Statistics`);
  lines.push(`- Nodes: ${data.stats.nodeCount}`);
  lines.push(`- Edges: ${data.stats.edgeCount}`);
  lines.push(``);
  lines.push(`## Nodes`);
  for (const node of data.nodes) {
    lines.push(
      `- ${node.identity.canonicalId} @ ${node.version ?? "unknown"} (${node.dependencyType})`,
    );
  }
  lines.push(``);
  lines.push(`## Edges`);
  for (const edge of data.edges) {
    lines.push(`- ${edge.from} -> ${edge.to} (${edge.type})`);
  }
  if (data.duplicates.length > 0) {
    lines.push(``);
    lines.push(`## Duplicate Versions`);
    for (const dup of data.duplicates) {
      lines.push(`- ${dup.name}: ${dup.versions.join(", ")}`);
    }
  }
  if (data.errors.length > 0) {
    lines.push(``);
    lines.push(`## Errors`);
    for (const error of data.errors) {
      lines.push(`- ${error}`);
    }
  }
  return lines.join("\n");
}
