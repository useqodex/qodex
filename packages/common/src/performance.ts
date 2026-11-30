// Qodex performance profiling and caching utilities

export interface ProfileSample {
  name: string;
  startTime: number;
  endTime: number;
  durationMs: number;
  metadata?: Record<string, unknown>;
}

export interface Profiler {
  start: (name: string, metadata?: Record<string, unknown>) => ProfileHandle;
  getSamples: () => ProfileSample[];
  clear: () => void;
  summary: () => ProfileSummary;
}

export interface ProfileHandle {
  end: (metadata?: Record<string, unknown>) => ProfileSample;
}

export interface ProfileSummary {
  totalSamples: number;
  totalDurationMs: number;
  byName: Record<
    string,
    {
      count: number;
      totalDurationMs: number;
      minDurationMs: number;
      maxDurationMs: number;
      avgDurationMs: number;
    }
  >;
}

/**
 * Creates a profiler for measuring operation performance.
 */
export function createProfiler(): Profiler {
  const samples: ProfileSample[] = [];
  const active = new Map<string, { startTime: number; metadata: Record<string, unknown> }>();

  return {
    start(name: string, metadata?: Record<string, unknown>): ProfileHandle {
      const startTime = performance.now();
      const id = `${name}-${startTime}-${Math.random().toString(36).slice(2)}`;
      active.set(id, { startTime, metadata: metadata ?? {} });

      return {
        end(endMetadata?: Record<string, unknown>): ProfileSample {
          const entry = active.get(id);
          if (!entry) {
            throw new Error(`Profile handle not found: ${id}`);
          }
          active.delete(id);

          const endTime = performance.now();
          const durationMs = endTime - entry.startTime;
          const sample: ProfileSample = {
            name,
            startTime: entry.startTime,
            endTime,
            durationMs,
            metadata: { ...entry.metadata, ...endMetadata },
          };
          samples.push(sample);
          return sample;
        },
      };
    },
    getSamples(): ProfileSample[] {
      return [...samples].sort((a, b) => a.startTime - b.startTime);
    },
    clear(): void {
      samples.length = 0;
      active.clear();
    },
    summary(): ProfileSummary {
      const byName: Record<
        string,
        {
          count: number;
          totalDurationMs: number;
          minDurationMs: number;
          maxDurationMs: number;
          avgDurationMs: number;
        }
      > = {};

      for (const sample of samples) {
        const existing = byName[sample.name] ?? {
          count: 0,
          totalDurationMs: 0,
          minDurationMs: Infinity,
          maxDurationMs: 0,
          avgDurationMs: 0,
        };
        existing.count++;
        existing.totalDurationMs += sample.durationMs;
        existing.minDurationMs = Math.min(existing.minDurationMs, sample.durationMs);
        existing.maxDurationMs = Math.max(existing.maxDurationMs, sample.durationMs);
        existing.avgDurationMs = existing.totalDurationMs / existing.count;
        byName[sample.name] = existing;
      }

      return {
        totalSamples: samples.length,
        totalDurationMs: samples.reduce((sum, s) => sum + s.durationMs, 0),
        byName,
      };
    },
  };
}

/**
 * Profiles an async operation.
 */
export async function profileAsync<T>(
  name: string,
  operation: () => Promise<T>,
  profiler?: Profiler,
): Promise<T> {
  const p = profiler ?? createProfiler();
  const handle = p.start(name);
  try {
    return await operation();
  } finally {
    handle.end();
  }
}

// ============================================================================
// Caching utilities
// ============================================================================

export interface CacheOptions<T> {
  /** Maximum number of entries */
  maxSize?: number;
  /** TTL in milliseconds */
  ttlMs?: number;
  /** Custom key serializer */
  serializeKey?: (key: unknown) => string;
  /** Called when entry is evicted */
  onEvict?: (key: string, value: T) => void;
}

export interface CacheEntry<T> {
  value: T;
  expiresAt: number;
  createdAt: number;
  accessCount: number;
  lastAccessedAt: number;
}

export interface Cache<T> {
  get: (key: unknown) => T | undefined;
  set: (key: unknown, value: T) => void;
  has: (key: unknown) => boolean;
  delete: (key: unknown) => boolean;
  clear: () => void;
  size: () => number;
  stats: () => CacheStats;
  prune: () => number;
}

export interface CacheStats {
  size: number;
  maxSize: number;
  hitCount: number;
  missCount: number;
  hitRate: number;
  evictionCount: number;
  oldestEntryAge: number;
  newestEntryAge: number;
}

/**
 * Creates an in-memory LRU cache with TTL support.
 */
export function createCache<T>(options: CacheOptions<T> = {}): Cache<T> {
  const {
    maxSize = 1000,
    ttlMs = 300000, // 5 minutes default
    serializeKey = (k) => String(k),
    onEvict,
  } = options;

  const entries = new Map<string, CacheEntry<T>>();
  let hitCount = 0;
  let missCount = 0;
  let evictionCount = 0;

  const now = () => Date.now();

  const isExpired = (entry: CacheEntry<T>): boolean => {
    return now() > entry.expiresAt;
  };

  const evictIfNeeded = (): void => {
    while (entries.size >= maxSize) {
      // Find LRU entry
      let lruKey: string | null = null;
      let lruTime = Infinity;
      for (const [key, entry] of entries) {
        if (entry.lastAccessedAt < lruTime) {
          lruTime = entry.lastAccessedAt;
          lruKey = key;
        }
      }
      if (lruKey) {
        const entry = entries.get(lruKey);
        if (entry) {
          entries.delete(lruKey);
          onEvict?.(lruKey, entry.value);
          evictionCount++;
        }
      } else {
        break;
      }
    }
  };

  const pruneExpired = (): number => {
    let pruned = 0;
    for (const [key, entry] of entries) {
      if (isExpired(entry)) {
        entries.delete(key);
        onEvict?.(key, entry.value);
        pruned++;
      }
    }
    return pruned;
  };

  return {
    get(key: unknown): T | undefined {
      const serializedKey = serializeKey(key);
      const entry = entries.get(serializedKey);

      if (!entry || isExpired(entry)) {
        if (entry) entries.delete(serializedKey);
        missCount++;
        return undefined;
      }

      entry.accessCount++;
      entry.lastAccessedAt = now();
      hitCount++;
      return entry.value;
    },
    set(key: unknown, value: T): void {
      evictIfNeeded();
      pruneExpired();

      const serializedKey = serializeKey(key);
      const entry: CacheEntry<T> = {
        value,
        expiresAt: now() + ttlMs,
        createdAt: now(),
        accessCount: 0,
        lastAccessedAt: now(),
      };
      entries.set(serializedKey, entry);
    },
    has(key: unknown): boolean {
      const serializedKey = serializeKey(key);
      const entry = entries.get(serializedKey);
      if (!entry || isExpired(entry)) {
        if (entry) entries.delete(serializedKey);
        return false;
      }
      return true;
    },
    delete(key: unknown): boolean {
      const serializedKey = serializeKey(key);
      const entry = entries.get(serializedKey);
      if (entry) {
        onEvict?.(serializedKey, entry.value);
        evictionCount++;
      }
      return entries.delete(serializedKey);
    },
    clear(): void {
      for (const [key, entry] of entries) {
        onEvict?.(key, entry.value);
      }
      entries.clear();
    },
    size(): number {
      return entries.size;
    },
    stats(): CacheStats {
      let oldestAge = 0;
      let newestAge = 0;
      const nowTime = now();

      for (const entry of entries.values()) {
        const age = nowTime - entry.createdAt;
        if (oldestAge === 0 || age > oldestAge) oldestAge = age;
        if (newestAge === 0 || age < newestAge) newestAge = age;
      }

      const total = hitCount + missCount;
      return {
        size: entries.size,
        maxSize,
        hitCount,
        missCount,
        hitRate: total > 0 ? hitCount / total : 0,
        evictionCount,
        oldestEntryAge: oldestAge,
        newestEntryAge: newestAge,
      };
    },
    prune(): number {
      return pruneExpired();
    },
  };
}

// ============================================================================
// Incremental analysis support
// ============================================================================

export interface ChangeSet {
  added: string[];
  modified: string[];
  deleted: string[];
}

export interface IncrementalAnalyzer<TInput, TOutput> {
  /** Analyze only changed inputs */
  analyzeIncremental: (changes: ChangeSet) => Promise<TOutput>;
  /** Full analysis */
  analyzeFull: (inputs: TInput[]) => Promise<TOutput>;
  /** Get current cache state */
  getCacheState: () => Map<string, TOutput>;
}

/**
 * Creates an incremental analyzer that caches results by input key.
 */
export function createIncrementalAnalyzer<TInput, TOutput, TKey extends string>(options: {
  getKey: (input: TInput) => TKey;
  analyze: (inputs: TInput[]) => Promise<TOutput>;
  merge?: (existing: TOutput, incremental: TOutput) => TOutput;
}): IncrementalAnalyzer<TInput, TOutput> {
  const cache = new Map<TKey, TOutput>();
  let fullResult: TOutput | null = null;

  return {
    async analyzeIncremental(changes: ChangeSet): Promise<TOutput> {
      // For simplicity, re-analyze all changed + dependent items
      // A real implementation would track dependencies
      const allKeys = new Set<TKey>();

      for (const key of [...changes.added, ...changes.modified]) {
        allKeys.add(key as TKey);
      }

      // Invalidate deleted
      for (const key of changes.deleted) {
        cache.delete(key as TKey);
      }

      // Re-analyze affected
      if (allKeys.size > 0) {
        // This is a placeholder - real implementation would re-run analysis
        // For now, fall back to full analysis
        fullResult = null;
      }

      if (!fullResult) {
        throw new Error("Incremental analysis requires full analysis first");
      }

      return fullResult;
    },
    async analyzeFull(inputs: TInput[]): Promise<TOutput> {
      fullResult = await options.analyze(inputs);
      cache.clear();
      for (const input of inputs) {
        cache.set(options.getKey(input), fullResult);
      }
      return fullResult;
    },
    getCacheState(): Map<string, TOutput> {
      return new Map(cache);
    },
  };
}

// ============================================================================
// Benchmarking utilities
// ============================================================================

export interface BenchmarkOptions {
  iterations?: number;
  warmupIterations?: number;
  minDurationMs?: number;
}

export interface BenchmarkResult {
  name: string;
  iterations: number;
  totalDurationMs: number;
  minMs: number;
  maxMs: number;
  meanMs: number;
  medianMs: number;
  stdDevMs: number;
  opsPerSec: number;
}

export interface BenchmarkSuite {
  add: (name: string, fn: () => Promise<void> | void, options?: BenchmarkOptions) => BenchmarkSuite;
  run: () => Promise<BenchmarkResult[]>;
}

/**
 * Creates a benchmark suite for measuring performance.
 */
export function createBenchmarkSuite(): BenchmarkSuite {
  const benchmarks: Array<{
    name: string;
    fn: () => Promise<void> | void;
    options: Required<BenchmarkOptions>;
  }> = [];

  return {
    add(name: string, fn: () => Promise<void> | void, options: BenchmarkOptions = {}) {
      benchmarks.push({
        name,
        fn,
        options: {
          iterations: options.iterations ?? 100,
          warmupIterations: options.warmupIterations ?? 10,
          minDurationMs: options.minDurationMs ?? 1000,
        },
      });
      return this;
    },
    async run(): Promise<BenchmarkResult[]> {
      const results: BenchmarkResult[] = [];

      for (const { name, fn, options } of benchmarks) {
        // Warmup
        for (let i = 0; i < options.warmupIterations; i++) {
          await fn();
        }

        const durations: number[] = [];
        const startTime = performance.now();

        for (let i = 0; i < options.iterations; i++) {
          const iterStart = performance.now();
          await fn();
          const iterEnd = performance.now();
          durations.push(iterEnd - iterStart);

          // Check if we've exceeded minimum duration
          if (performance.now() - startTime >= options.minDurationMs && i > 10) {
            break;
          }
        }

        durations.sort((a, b) => a - b);
        const sum = durations.reduce((a, b) => a + b, 0);
        const minMs: number = durations.length > 0 ? (durations[0] as number) : 0;
        const maxMs: number =
          durations.length > 0 ? (durations[durations.length - 1] as number) : 0;
        const mean: number = durations.length > 0 ? sum / durations.length : 0;
        const median: number =
          durations.length > 0 ? (durations[Math.floor(durations.length / 2)] as number) : 0;
        const variance: number =
          durations.length > 0
            ? durations.reduce((a, b) => a + (b - mean) ** 2, 0) / durations.length
            : 0;
        const stdDev: number = Math.sqrt(variance);

        results.push({
          name,
          iterations: durations.length,
          totalDurationMs: sum,
          minMs,
          maxMs,
          meanMs: mean,
          medianMs: median,
          stdDevMs: stdDev,
          opsPerSec: mean > 0 ? 1000 / mean : 0,
        });
      }

      return results;
    },
  };
}
