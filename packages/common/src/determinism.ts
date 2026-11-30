/**
 * Ensures consistent ordering of items for deterministic output.
 * Uses stable sort with multiple criteria.
 */
export function stableSort<T>(items: T[], compare: (a: T, b: T) => number): T[] {
  return [...items].sort((a, b) => {
    const result = compare(a, b);
    if (result !== 0) return result;
    // Tie-breaker: use original index for stability
    return 0;
  });
}

/**
 * Creates a deterministic string representation of an object.
 * Sorts keys recursively for consistent serialization.
 */
export function deterministicStringify(value: unknown): string {
  const seen = new WeakSet<object>();

  function stringify(val: unknown): string {
    if (val === null) return "null";
    if (val === undefined) return "undefined";

    const type = typeof val;
    if (type === "string") return JSON.stringify(val);
    if (type === "number" || type === "boolean" || type === "bigint") return String(val);
    if (type === "function") return "[Function]";
    if (type === "symbol") return "[Symbol]";

    if (Array.isArray(val)) {
      return `[${val.map(stringify).join(",")}]`;
    }

    if (val instanceof Date) return `new Date("${val.toISOString()}")`;
    if (val instanceof RegExp) return val.toString();
    if (val instanceof Error) return `Error: ${val.message}`;

    if (val instanceof Map) {
      const entries = [...val.entries()].sort(([a], [b]) => String(a).localeCompare(String(b)));
      return `Map{${entries.map(([k, v]) => `${stringify(k)}:${stringify(v)}`).join(",")}}`;
    }

    if (val instanceof Set) {
      const values = [...val].sort((a, b) => stringify(a).localeCompare(stringify(b)));
      return `Set{${values.map(stringify).join(",")}}`;
    }

    if (val && typeof val === "object") {
      if (seen.has(val)) return "[Circular]";
      seen.add(val);

      const keys = Object.keys(val).sort();
      const pairs = keys.map(
        (k) => `${JSON.stringify(k)}:${stringify((val as Record<string, unknown>)[k])}`,
      );
      seen.delete(val);
      return `{${pairs.join(",")}}`;
    }

    return String(val);
  }

  return stringify(value);
}

/**
 * Generates a deterministic hash for an object.
 * Useful for cache keys, deduplication, etc.
 */
export function deterministicHash(value: unknown): string {
  const str = deterministicStringify(value);
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return hash.toString(16);
}

/**
 * Ensures consistent ordering for findings/results.
 * Sorts by severity, then file, then line, then rule.
 */
export interface SortableFinding {
  severity?: string;
  file?: string;
  line?: number;
  column?: number;
  rule?: string;
  message?: string;
  [key: string]: unknown;
}

export function sortFindings<T extends SortableFinding>(findings: T[]): T[] {
  const severityOrder: Record<string, number> = {
    critical: 0,
    high: 1,
    medium: 2,
    low: 3,
    info: 4,
  };

  return stableSort(findings, (a, b) => {
    const sevA = severityOrder[a.severity?.toLowerCase() ?? ""] ?? 99;
    const sevB = severityOrder[b.severity?.toLowerCase() ?? ""] ?? 99;
    if (sevA !== sevB) return sevA - sevB;

    const fileA = a.file ?? "";
    const fileB = b.file ?? "";
    if (fileA !== fileB) return fileA.localeCompare(fileB);

    const lineA = a.line ?? 0;
    const lineB = b.line ?? 0;
    if (lineA !== lineB) return lineA - lineB;

    const colA = a.column ?? 0;
    const colB = b.column ?? 0;
    if (colA !== colB) return colA - colB;

    const ruleA = a.rule ?? "";
    const ruleB = b.rule ?? "";
    if (ruleA !== ruleB) return ruleA.localeCompare(ruleB);

    const msgA = a.message ?? "";
    const msgB = b.message ?? "";
    return msgA.localeCompare(msgB);
  });
}

/**
 * Creates a deterministic ID from multiple components.
 * Useful for generating consistent IDs across runs.
 */
export function createDeterministicId(
  ...components: (string | number | boolean | null | undefined)[]
): string {
  const filtered = components.filter((c) => c !== null && c !== undefined);
  return deterministicHash(filtered);
}

/**
 * Reads files in deterministic order (sorted by path).
 * Prevents non-determinism from filesystem traversal order.
 */
export async function readFilesDeterministic(
  paths: string[],
  readFn: (path: string) => Promise<string>,
): Promise<Map<string, string>> {
  const sortedPaths = [...paths].sort();
  const results = new Map<string, string>();

  for (const path of sortedPaths) {
    results.set(path, await readFn(path));
  }

  return results;
}

/**
 * Processes items in deterministic batches.
 * Ensures consistent ordering regardless of processing order.
 */
export async function processInBatches<T, R>(
  items: T[],
  batchSize: number,
  processor: (batch: T[]) => Promise<R[]>,
  options: {
    sortKey?: (item: T) => string;
  } = {},
): Promise<R[]> {
  const sorted = options.sortKey
    ? stableSort(items, (a, b) => {
        const sortKeyFn = options.sortKey;
        if (!sortKeyFn) return 0;
        return sortKeyFn(a).localeCompare(sortKeyFn(b));
      })
    : items;

  const results: R[] = [];

  for (let i = 0; i < sorted.length; i += batchSize) {
    const batch = sorted.slice(i, i + batchSize);
    const batchResults = await processor(batch);
    results.push(...batchResults);
  }

  return results;
}

/**
 * Verifies deterministic behavior by running operation multiple times
 * and comparing results.
 */
export async function verifyDeterministic<T>(
  operation: () => Promise<T>,
  runs: number = 3,
  compare: (a: T, b: T) => boolean = (a, b) =>
    deterministicStringify(a) === deterministicStringify(b),
): Promise<{ isDeterministic: boolean; results: T[] }> {
  const results: T[] = [];

  for (let i = 0; i < runs; i++) {
    results.push(await operation());
  }

  const first = results[0];
  const isDeterministic = first !== undefined && results.every((r) => compare(first, r));

  return { isDeterministic, results };
}
