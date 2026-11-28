import type { DependencyRecord, PackageIdentity } from "@qodex/domain";
import { describe, expect, it } from "vitest";
import { DependencyGraph } from "./src/graph";

function makeIdentity(name: string, version?: string): PackageIdentity {
  return {
    ecosystem: "npm",
    registry: "https://registry.npmjs.org",
    namespace: undefined,
    name,
    source: "lockfile",
    canonicalId: `npm:${name}`,
  };
}

function makeRecord(
  name: string,
  version: string | undefined,
  dependencyType: "direct" | "transitive" = "direct",
  direct: boolean = true,
): DependencyRecord {
  return {
    identity: makeIdentity(name, version),
    currentVersion: version,
    requestedRange: undefined,
    resolvedVersion: version,
    dependencyType,
    direct,
    workspace: false,
    sourceManifest: undefined,
    sourceLockfile: undefined,
  };
}

describe("DependencyGraph", () => {
  it("builds a graph from records", () => {
    const records = [
      makeRecord("lodash", "4.17.21", "direct", true),
      makeRecord("inherits", "2.0.4", "transitive", false),
    ];

    const graph = DependencyGraph.fromRecords(records);
    const nodes = graph.getNodes();
    expect(nodes.length).toBe(2);
    expect(nodes[0].identity.name).toBe("inherits"); // sorted alphabetically
    expect(nodes[1].identity.name).toBe("lodash");
  });

  it("adds and retrieves edges", () => {
    const graph = DependencyGraph.fromRecords([
      makeRecord("app", undefined, "direct", true),
      makeRecord("lodash", "4.17.21", "direct", true),
    ]);

    graph.addEdge("npm:app", "npm:lodash", "direct", undefined, "4.17.21");

    const deps = graph.getDependencies("npm:app");
    expect(deps.length).toBe(1);
    expect(deps[0].identity.name).toBe("lodash");

    const dependents = graph.getDependents("npm:lodash", "4.17.21");
    expect(dependents.length).toBe(1);
    expect(dependents[0].identity.name).toBe("app");
  });

  it("traverses transitive dependencies", () => {
    const graph = DependencyGraph.fromRecords([
      makeRecord("app", undefined, "direct", true),
      makeRecord("lodash", "4.17.21", "direct", true),
      makeRecord("inherits", "2.0.4", "transitive", false),
    ]);

    graph.addEdge("npm:app", "npm:lodash", "direct", undefined, "4.17.21");
    graph.addEdge("npm:lodash", "npm:inherits", "transitive", "4.17.21", "2.0.4");

    const traversal = graph.traverseFrom("npm:app");
    const names = traversal.map((n) => n.identity.name).sort();
    expect(names).toEqual(["app", "inherits", "lodash"]);
  });

  it("detects duplicate versions", () => {
    const graph = DependencyGraph.fromRecords([
      makeRecord("lodash", "4.17.21", "direct", true),
      makeRecord("lodash", "4.17.22", "transitive", false),
      makeRecord("inherits", "2.0.4", "direct", true),
    ]);

    const duplicates = graph.findDuplicateVersions();
    expect(duplicates.length).toBe(1);
    expect(duplicates[0].name).toBe("lodash");
    expect(duplicates[0].versions).toEqual(["4.17.21", "4.17.22"]);
  });

  it("returns stats", () => {
    const graph = DependencyGraph.fromRecords([makeRecord("a", "1.0.0"), makeRecord("b", "2.0.0")]);
    graph.addEdge("npm:a", "npm:b", "direct", "1.0.0", "2.0.0");

    const stats = graph.getStats();
    expect(stats.nodeCount).toBe(2);
    expect(stats.edgeCount).toBe(1);
  });

  it("produces a deterministic snapshot", () => {
    const graph1 = DependencyGraph.fromRecords([
      makeRecord("b", "2.0.0"),
      makeRecord("a", "1.0.0"),
    ]);
    graph1.addEdge("npm:a", "npm:b", "direct", "1.0.0", "2.0.0");

    const graph2 = DependencyGraph.fromRecords([
      makeRecord("a", "1.0.0"),
      makeRecord("b", "2.0.0"),
    ]);
    graph2.addEdge("npm:a", "npm:b", "direct", "1.0.0", "2.0.0");

    const snap1 = graph1.toSnapshot();
    const snap2 = graph2.toSnapshot();
    expect(snap1.nodes.map((n) => n.identity.name)).toEqual(
      snap2.nodes.map((n) => n.identity.name),
    );
    expect(snap1.edges.length).toBe(snap2.edges.length);
  });
});
