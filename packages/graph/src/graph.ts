import type { DependencyRecord, PackageIdentity } from "@qodex/domain";

export type EdgeType = "direct" | "transitive" | "development" | "optional" | "peer" | "workspace";

export interface GraphNode {
  identity: PackageIdentity;
  version: string | undefined;
  dependencyType: EdgeType;
  direct: boolean;
  workspace: boolean;
}

export interface GraphEdge {
  from: string;
  to: string;
  type: EdgeType;
}

/**
 * A directed dependency graph with typed nodes and edges.
 * Graph output is deterministic: nodes and edges are sorted by canonicalId.
 */
export class DependencyGraph {
  private nodesById = new Map<string, GraphNode>();
  private edges = new Set<GraphEdge>();
  private dependents = new Map<string, Set<string>>();
  private dependencies = new Map<string, Set<string>>();

  static fromRecords(records: DependencyRecord[]): DependencyGraph {
    const graph = new DependencyGraph();

    const sorted = [...records].sort((a, b) =>
      a.identity.canonicalId.localeCompare(b.identity.canonicalId),
    );

    for (const record of sorted) {
      const id = graph.nodeKey(record.identity, record.resolvedVersion);
      graph.addNode(
        {
          identity: record.identity,
          version: record.resolvedVersion,
          dependencyType: record.dependencyType,
          direct: record.direct,
          workspace: record.workspace,
        },
        id,
      );
    }

    return graph;
  }

  /**
   * Computes a deterministic node key from identity and version.
   * Packages with the same name but different versions get distinct keys.
   */
  private nodeKey(identity: PackageIdentity, version: string | undefined): string {
    return version ? `${identity.canonicalId}@${version}` : identity.canonicalId;
  }

  private addNode(node: GraphNode, key?: string): void {
    this.nodesById.set(key ?? node.identity.canonicalId, node);
  }

  addEdge(
    fromCanonicalId: string,
    toCanonicalId: string,
    type: EdgeType,
    fromVersion?: string,
    toVersion?: string,
  ): void {
    const fromKey = fromVersion ? `${fromCanonicalId}@${fromVersion}` : fromCanonicalId;
    const toKey = toVersion ? `${toCanonicalId}@${toVersion}` : toCanonicalId;

    if (!this.nodesById.has(fromKey)) {
      throw new Error(`Unknown node: ${fromKey}`);
    }
    if (!this.nodesById.has(toKey)) {
      throw new Error(`Unknown node: ${toKey}`);
    }

    const edge: GraphEdge = {
      from: fromKey,
      to: toKey,
      type,
    };
    this.edges.add(edge);

    let deps = this.dependencies.get(fromKey);
    if (!deps) {
      deps = new Set();
      this.dependencies.set(fromKey, deps);
    }
    deps.add(toKey);

    let dependents = this.dependents.get(toKey);
    if (!dependents) {
      dependents = new Set();
      this.dependents.set(toKey, dependents);
    }
    dependents.add(fromKey);
  }

  getNodes(): GraphNode[] {
    return [...this.nodesById.values()].sort((a, b) =>
      a.identity.canonicalId.localeCompare(b.identity.canonicalId),
    );
  }

  getEdges(): GraphEdge[] {
    return [...this.edges].sort((a, b) => {
      const c = a.from.localeCompare(b.from);
      if (c !== 0) return c;
      const d = a.to.localeCompare(b.to);
      if (d !== 0) return d;
      return a.type.localeCompare(b.type);
    });
  }

  getNode(canonicalId: string, version?: string): GraphNode | undefined {
    return this.nodesById.get(version ? `${canonicalId}@${version}` : canonicalId);
  }

  getDependencies(canonicalId: string, version?: string): GraphNode[] {
    const key = version ? `${canonicalId}@${version}` : canonicalId;
    const depIds = this.dependencies.get(key);
    if (!depIds) return [];
    return [...depIds]
      .map((id) => this.nodesById.get(id))
      .filter((n): n is GraphNode => n !== undefined)
      .sort((a, b) => a.identity.canonicalId.localeCompare(b.identity.canonicalId));
  }

  getDependents(canonicalId: string, version?: string): GraphNode[] {
    const key = version ? `${canonicalId}@${version}` : canonicalId;
    const dependentIds = this.dependents.get(key);
    if (!dependentIds) return [];
    return [...dependentIds]
      .map((id) => this.nodesById.get(id))
      .filter((n): n is GraphNode => n !== undefined)
      .sort((a, b) => a.identity.canonicalId.localeCompare(b.identity.canonicalId));
  }

  traverseFrom(startCanonicalId: string, startVersion?: string): GraphNode[] {
    const startKey = startVersion ? `${startCanonicalId}@${startVersion}` : startCanonicalId;
    const visited = new Set<string>();
    const queue = [startKey];

    while (queue.length > 0) {
      const current = queue.shift();
      if (current === undefined) continue;
      if (visited.has(current)) continue;
      visited.add(current);

      const deps = this.dependencies.get(current);
      if (deps) {
        for (const dep of deps) {
          if (!visited.has(dep)) {
            queue.push(dep);
          }
        }
      }
    }

    return [...visited]
      .map((id) => this.nodesById.get(id))
      .filter((n): n is GraphNode => n !== undefined)
      .sort((a, b) => a.identity.canonicalId.localeCompare(b.identity.canonicalId));
  }

  findDuplicateVersions(): { name: string; versions: string[] }[] {
    const byName = new Map<string, Set<string>>();
    for (const node of this.nodesById.values()) {
      const version = node.version;
      if (!version) continue;
      let versions = byName.get(node.identity.name);
      if (!versions) {
        versions = new Set();
        byName.set(node.identity.name, versions);
      }
      versions.add(version);
    }

    const duplicates: { name: string; versions: string[] }[] = [];
    for (const [name, versions] of byName) {
      if (versions.size > 1) {
        duplicates.push({
          name,
          versions: [...versions].sort(),
        });
      }
    }
    return duplicates.sort((a, b) => a.name.localeCompare(b.name));
  }

  getStats(): { nodeCount: number; edgeCount: number } {
    return {
      nodeCount: this.nodesById.size,
      edgeCount: this.edges.size,
    };
  }

  toSnapshot(): { nodes: GraphNode[]; edges: GraphEdge[] } {
    return {
      nodes: this.getNodes(),
      edges: this.getEdges(),
    };
  }
}
