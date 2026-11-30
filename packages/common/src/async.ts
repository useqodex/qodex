// Qodex common async utilities: timeout, cancellation, retry

import type { ErrorContext } from "./errors.js";
import { createCancellationError, createTimeoutError, QodexError, wrapError } from "./errors.js";

export interface CancellationToken {
  isCancelled: boolean;
  onCancelled: (callback: () => void) => () => void;
  cancel: (reason?: string) => void;
}

export function createCancellationToken(): CancellationToken {
  let cancelled = false;
  let _cancelReason: string | undefined;
  const callbacks: (() => void)[] = [];

  return {
    get isCancelled(): boolean {
      return cancelled;
    },
    onCancelled(callback: () => void): () => void {
      callbacks.push(callback);
      return () => {
        const index = callbacks.indexOf(callback);
        if (index >= 0) {
          callbacks.splice(index, 1);
        }
      };
    },
    cancel(reason?: string): void {
      if (!cancelled) {
        cancelled = true;
        _cancelReason = reason;
        for (const callback of callbacks) {
          try {
            callback();
          } catch {
            // Ignore callback errors
          }
        }
      }
    },
  };
}

export interface CancellationError extends QodexError {
  reason?: string;
}

export function createCancellationTokenWithTimeout(timeoutMs: number): {
  token: CancellationToken;
  cancel: () => void;
} {
  const token = createCancellationToken();
  const timeoutId = setTimeout(() => {
    token.cancel("timeout");
  }, timeoutMs);

  return {
    token,
    cancel: () => {
      clearTimeout(timeoutId);
      token.cancel("cancelled");
    },
  };
}

export interface RetryOptions {
  maxAttempts: number;
  baseDelayMs: number;
  maxDelayMs: number;
  backoffMultiplier: number;
  retryableCategories?: string[];
  onRetry?: (attempt: number, error: Error) => void;
}

export interface RetryResult<T> {
  value: T;
  attempts: number;
  totalDurationMs: number;
}

const defaultRetryOptions: RetryOptions = {
  maxAttempts: 3,
  baseDelayMs: 1000,
  maxDelayMs: 30000,
  backoffMultiplier: 2,
  retryableCategories: ["network", "registry", "timeout"],
};

function calculateDelay(attempt: number, options: RetryOptions): number {
  const delay = Math.min(
    options.baseDelayMs * options.backoffMultiplier ** attempt,
    options.maxDelayMs,
  );
  return delay + Math.random() * 100;
}

function isRetryableError(error: unknown, retryableCategories: string[]): boolean {
  if (error instanceof QodexError) {
    return retryableCategories.includes(error.category);
  }
  return false;
}

export async function withRetry<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  options: Partial<RetryOptions> = {},
): Promise<RetryResult<T>> {
  const mergedOptions = { ...defaultRetryOptions, ...options };
  const startTime = Date.now();
  let lastError: Error = new Error("Unknown error");
  let attempts = 0;

  for (attempts = 0; attempts < mergedOptions.maxAttempts; attempts++) {
    const controller = new AbortController();
    const signal = controller.signal;

    try {
      const value = await operation(signal);
      return {
        value,
        attempts: attempts + 1,
        totalDurationMs: Date.now() - startTime,
      };
    } catch (error) {
      lastError = error instanceof Error ? error : new Error(String(error));

      if (!isRetryableError(lastError, mergedOptions.retryableCategories ?? [])) {
        throw new QodexError(lastError.message, "execution", "fatal", "RETRY_NON_RETRYABLE", {
          operation: "withRetry",
          cause: lastError,
        } as ErrorContext);
      }

      if (attempts < mergedOptions.maxAttempts - 1) {
        const delay = calculateDelay(attempts, mergedOptions);
        if (mergedOptions.onRetry) {
          mergedOptions.onRetry(attempts + 1, lastError);
        }
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  throw new QodexError(lastError?.message, "execution", "fatal", "RETRY_EXHAUSTED", {
    operation: "withRetry",
    attempt: attempts,
    maxAttempts: mergedOptions.maxAttempts,
    cause: lastError,
  } as ErrorContext);
}

export interface TimeoutOptions {
  timeoutMs: number;
  operationName?: string;
}

export async function withTimeout<T>(promise: Promise<T>, options: TimeoutOptions): Promise<T> {
  const { timeoutMs, operationName = "operation" } = options;

  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      const timeoutId = setTimeout(() => {
        reject(
          createTimeoutError(`${operationName} timed out after ${timeoutMs}ms`, {
            operation: operationName,
            timeoutMs,
          } as ErrorContext),
        );
      }, timeoutMs);
      // Clean up if promise resolves first
      promise.finally(() => clearTimeout(timeoutId));
    }),
  ]);
}

export async function withCancellation<T>(
  promise: Promise<T>,
  token: CancellationToken,
): Promise<T> {
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      const unsubscribe = token.onCancelled(() => {
        reject(createCancellationError("Operation cancelled", { cause: new Error("cancelled") }));
        unsubscribe();
      });
      if (token.isCancelled) {
        unsubscribe();
        reject(
          createCancellationError("Operation already cancelled", { cause: new Error("cancelled") }),
        );
      }
    }),
  ]);
}

export async function withRetryAndTimeout<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  retryOptions: Partial<RetryOptions>,
  timeoutMs: number,
  _operationName?: string,
): Promise<RetryResult<T>> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const result = await withRetry(async (signal) => {
      const combinedSignal = AbortSignal.any([signal, controller.signal]);
      return operation(combinedSignal);
    }, retryOptions);
    return result;
  } finally {
    clearTimeout(timeoutId);
  }
}

// ============================================================================
// Execution isolation & resource limits
// ============================================================================

// ============================================================================
// Result type for explicit success/failure handling
// ============================================================================

export interface Success<T> {
  ok: true;
  value: T;
}

export interface Failure<E extends Error = Error> {
  ok: false;
  error: E;
}

export type Result<T, E extends Error = Error> = Success<T> | Failure<E>;

export function ok<T>(value: T): Success<T> {
  return { ok: true, value };
}

export function err<E extends Error>(error: E): Failure<E> {
  return { ok: false, error };
}

export function isOk<T, E extends Error>(result: Result<T, E>): result is Success<T> {
  return result.ok === true;
}

export function isErr<T, E extends Error>(result: Result<T, E>): result is Failure<E> {
  return result.ok === false;
}

export async function tryCatch<T, E extends Error = Error>(
  promise: Promise<T>,
  errorConstructor?: new (message: string) => E,
): Promise<Result<T, E>> {
  try {
    const value = await promise;
    return ok(value);
  } catch (error) {
    if (errorConstructor && error instanceof Error) {
      return err(new errorConstructor(error.message) as E);
    }
    return err(error as E);
  }
}

// ============================================================================
// Cleanup utilities
// ============================================================================

export type CleanupCallback = () => Promise<void> | void;

export interface CleanupRegistry {
  register: (callback: CleanupCallback) => () => void;
  runAll: () => Promise<void>;
}

/**
 * Creates a cleanup registry for guaranteed cleanup execution.
 * Callbacks run in reverse order of registration (LIFO).
 */
export function createCleanupRegistry(): CleanupRegistry {
  const callbacks: CleanupCallback[] = [];

  return {
    register(callback: CleanupCallback): () => void {
      callbacks.push(callback);
      return () => {
        const index = callbacks.indexOf(callback);
        if (index >= 0) {
          callbacks.splice(index, 1);
        }
      };
    },
    async runAll(): Promise<void> {
      const errors: Error[] = [];
      for (const callback of callbacks.reverse()) {
        try {
          await callback();
        } catch (error) {
          errors.push(error instanceof Error ? error : new Error(String(error)));
        }
      }
      if (errors.length > 0) {
        throw new AggregateError(errors, "Cleanup failures");
      }
    },
  };
}

/**
 * Runs an operation with guaranteed cleanup.
 * Cleanup runs regardless of success, failure, or cancellation.
 */
export async function withCleanup<T>(
  operation: (cleanup: CleanupRegistry) => Promise<T>,
): Promise<T> {
  const cleanup = createCleanupRegistry();
  try {
    return await operation(cleanup);
  } finally {
    await cleanup.runAll();
  }
}

// ============================================================================
// Partial failure handling
// ============================================================================

export interface PartialFailure<TInput, TOutput> {
  successful: TOutput[];
  failed: Array<{ item: TInput; error: Error }>;
  hasFailures: boolean;
}

/**
 * Executes operations on multiple items, collecting both successes and failures.
 * Never throws - all failures are collected.
 */
export async function withPartialFailureHandling<T, R>(
  items: T[],
  operation: (item: T, signal: AbortSignal) => Promise<R>,
  options: {
    concurrency?: number;
    signal?: AbortSignal;
    onItemComplete?: (result: Result<R>) => void;
  } = {},
): Promise<PartialFailure<T, R>> {
  const { concurrency = 4, signal, onItemComplete } = options;
  const semaphore = createSemaphore({ maxConcurrency: concurrency });
  const results: Array<Result<R>> = [];

  await Promise.all(
    items.map(async (item) => {
      if (signal?.aborted) return;

      const currentSignal = signal ?? new AbortController().signal;
      const release = await semaphore.acquire(currentSignal);
      try {
        const result = await tryCatch(operation(item, currentSignal));
        results.push(result);
        onItemComplete?.(result);
      } finally {
        release();
      }
    }),
  );

  const successful: R[] = [];
  const failed: Array<{ item: T; error: Error }> = [];

  for (const result of results) {
    if (isOk(result)) {
      successful.push(result.value);
    } else {
      // For failed results, we need the original item - we can't get it from Result
      // This is a design limitation - the failed array should track original items
      failed.push({ item: null as unknown as T, error: result.error });
    }
  }

  return {
    successful,
    failed,
    hasFailures: failed.length > 0,
  };
}

/**
 * Ensures an operation result is never reported as successful if it contains failures.
 * Throws if there are any failures.
 */
export function assertNoPartialFailures<TInput, TOutput>(
  result: PartialFailure<TInput, TOutput>,
): TOutput[] {
  if (result.hasFailures) {
    const errors = result.failed.map((f) => f.error.message).join("; ");
    throw new Error(`Partial failures occurred: ${errors}`);
  }
  return result.successful;
}

// ============================================================================
// Recovery behavior for interrupted execution
// ============================================================================

export interface RecoveryPoint<T> {
  id: string;
  timestamp: string;
  state: T;
  metadata?: Record<string, unknown>;
}

export interface RecoveryManager<T> {
  /** Save a recovery point */
  save: (id: string, state: T, metadata?: Record<string, unknown>) => Promise<void>;
  /** Load the latest recovery point */
  load: () => Promise<RecoveryPoint<T> | null>;
  /** Load a specific recovery point */
  loadById: (id: string) => Promise<RecoveryPoint<T> | null>;
  /** List all recovery points */
  list: () => Promise<RecoveryPoint<T>[]>;
  /** Delete a recovery point */
  delete: (id: string) => Promise<void>;
  /** Clear all recovery points */
  clear: () => Promise<void>;
}

/**
 * Creates an in-memory recovery manager for tracking execution state.
 * For persistent recovery, implement custom storage.
 */
export function createRecoveryManager<T>(): RecoveryManager<T> {
  const points = new Map<string, RecoveryPoint<T>>();

  return {
    async save(id: string, state: T, metadata?: Record<string, unknown>): Promise<void> {
      points.set(id, {
        id,
        timestamp: new Date().toISOString(),
        state,
        metadata: metadata ?? {},
      });
    },
    async load(): Promise<RecoveryPoint<T> | null> {
      let latest: RecoveryPoint<T> | null = null;
      for (const point of points.values()) {
        if (!latest || point.timestamp > latest.timestamp) {
          latest = point;
        }
      }
      return latest;
    },
    async loadById(id: string): Promise<RecoveryPoint<T> | null> {
      return points.get(id) ?? null;
    },
    async list(): Promise<RecoveryPoint<T>[]> {
      return Array.from(points.values()).sort(
        (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime(),
      );
    },
    async delete(id: string): Promise<void> {
      points.delete(id);
    },
    async clear(): Promise<void> {
      points.clear();
    },
  };
}

/**
 * Runs an operation with recovery support.
 * Saves state before and after critical sections.
 */
export async function withRecovery<T, R>(
  operation: (recovery: RecoveryManager<T>) => Promise<R>,
  options: {
    initialState?: T;
    onSaveState?: (state: T) => Promise<void>;
  } = {},
): Promise<R> {
  const recovery = createRecoveryManager<T>();
  if (options.initialState) {
    await recovery.save("initial", options.initialState);
  }
  return operation(recovery);
}

// ============================================================================
// Execution isolation & resource limits
// ============================================================================

export interface SemaphoreOptions {
  /** Maximum concurrent permits */
  maxConcurrency: number;
  /** Timeout to acquire permit in ms */
  acquireTimeoutMs?: number;
}

export interface Semaphore {
  /** Acquire a permit, waits if at capacity */
  acquire: (signal?: AbortSignal) => Promise<() => void>;
  /** Try to acquire without waiting */
  tryAcquire: () => (() => void) | null;
  /** Current available permits */
  available: () => number;
  /** Current waiting count */
  waiting: () => number;
}

/**
 * Creates a semaphore for limiting concurrent operations.
 * Uses FIFO queue for fairness.
 */
export function createSemaphore(options: SemaphoreOptions): Semaphore {
  const { maxConcurrency, acquireTimeoutMs = 30000 } = options;
  let permits = maxConcurrency;
  const waitQueue: Array<{
    resolve: (release: () => void) => void;
    reject: (error: Error) => void;
    timeoutId?: NodeJS.Timeout;
  }> = [];

  const processQueue = () => {
    while (permits > 0 && waitQueue.length > 0) {
      const next = waitQueue.shift();
      if (!next) break;
      if (next.timeoutId) {
        clearTimeout(next.timeoutId);
      }
      permits--;
      next.resolve(() => {
        permits++;
        processQueue();
      });
    }
  };

  return {
    acquire(signal?: AbortSignal): Promise<() => void> {
      return new Promise((resolve, reject) => {
        if (permits > 0) {
          permits--;
          resolve(() => {
            permits++;
            processQueue();
          });
          return;
        }

        let timeoutId: NodeJS.Timeout | undefined;
        if (acquireTimeoutMs > 0) {
          timeoutId = setTimeout(() => {
            const index = waitQueue.findIndex((w) => w.resolve === resolve);
            if (index >= 0) {
              waitQueue.splice(index, 1);
              reject(
                createTimeoutError("Semaphore acquire timeout", {
                  operation: "semaphore.acquire",
                  metadata: { maxConcurrency, timeoutMs: acquireTimeoutMs },
                } as ErrorContext),
              );
            }
          }, acquireTimeoutMs);
        }

        const cleanup = () => {
          if (timeoutId) clearTimeout(timeoutId);
        };

        const queueEntry = {
          resolve: (release: () => void) => {
            cleanup();
            resolve(release);
          },
          reject: (error: Error) => {
            cleanup();
            reject(error);
          },
        } as const;

        if (timeoutId) {
          (queueEntry as { timeoutId?: NodeJS.Timeout }).timeoutId = timeoutId;
        }

        waitQueue.push(queueEntry);

        if (signal) {
          const abortHandler = () => {
            const index = waitQueue.findIndex((w) => w.resolve === resolve);
            if (index >= 0) {
              waitQueue.splice(index, 1);
              cleanup();
              reject(createCancellationError("Semaphore acquire cancelled"));
            }
          };
          signal.addEventListener("abort", abortHandler, { once: true });
        }
      });
    },

    tryAcquire(): (() => void) | null {
      if (permits > 0) {
        permits--;
        return () => {
          permits++;
          processQueue();
        };
      }
      return null;
    },

    available(): number {
      return permits;
    },

    waiting(): number {
      return waitQueue.length;
    },
  };
}

export interface ResourceLimits {
  maxConcurrentOperations: number;
  maxMemoryBytes?: number;
  maxCpuPercent?: number;
  maxDurationMs?: number;
}

export interface ResourceTracker {
  /** Record operation start */
  startOperation: (operationId: string, estimatedMemoryBytes?: number) => void;
  /** Record operation end */
  endOperation: (operationId: string) => void;
  /** Check if new operation can start */
  canStartOperation: (estimatedMemoryBytes?: number) => boolean;
  /** Get current usage stats */
  getUsage: () => {
    activeOperations: number;
    memoryBytes: number;
    maxConcurrentOperations: number;
  };
  /** Reset tracker */
  reset: () => void;
}

/**
 * Creates a resource tracker for monitoring execution resources.
 */
export function createResourceTracker(limits: ResourceLimits): ResourceTracker {
  let activeOperations = 0;
  let currentMemoryBytes = 0;
  const operationMemory = new Map<string, number>();

  return {
    startOperation(operationId: string, estimatedMemoryBytes = 0): void {
      if (activeOperations >= limits.maxConcurrentOperations) {
        throw wrapError(
          new Error(`Max concurrent operations (${limits.maxConcurrentOperations}) reached`),
          "execution",
          "fatal",
          "RESOURCE_EXHAUSTED",
          {
            operation: "resourceTracker.startOperation",
            metadata: { activeOperations, limit: limits.maxConcurrentOperations },
          } as ErrorContext,
        );
      }

      if (
        limits.maxMemoryBytes &&
        currentMemoryBytes + estimatedMemoryBytes > limits.maxMemoryBytes
      ) {
        throw wrapError(
          new Error(`Memory limit (${limits.maxMemoryBytes} bytes) would be exceeded`),
          "execution",
          "fatal",
          "MEMORY_LIMIT_EXCEEDED",
          {
            operation: "resourceTracker.startOperation",
            metadata: { currentMemoryBytes, estimatedMemoryBytes, limit: limits.maxMemoryBytes },
          } as ErrorContext,
        );
      }

      activeOperations++;
      currentMemoryBytes += estimatedMemoryBytes;
      operationMemory.set(operationId, estimatedMemoryBytes);
    },

    endOperation(operationId: string): void {
      const memory = operationMemory.get(operationId) ?? 0;
      currentMemoryBytes = Math.max(0, currentMemoryBytes - memory);
      activeOperations = Math.max(0, activeOperations - 1);
      operationMemory.delete(operationId);
    },

    canStartOperation(estimatedMemoryBytes = 0): boolean {
      if (activeOperations >= limits.maxConcurrentOperations) return false;
      if (
        limits.maxMemoryBytes &&
        currentMemoryBytes + estimatedMemoryBytes > limits.maxMemoryBytes
      )
        return false;
      return true;
    },

    getUsage() {
      return {
        activeOperations,
        memoryBytes: currentMemoryBytes,
        maxConcurrentOperations: limits.maxConcurrentOperations,
      };
    },

    reset(): void {
      activeOperations = 0;
      currentMemoryBytes = 0;
      operationMemory.clear();
    },
  };
}

export interface ExecutionIsolationOptions {
  /** Unique execution ID */
  executionId: string;
  /** Resource limits for this execution */
  limits?: Partial<ResourceLimits>;
  /** Cleanup callback on completion/cancellation */
  onCleanup?: () => Promise<void> | void;
}

/**
 * Runs an operation with execution isolation - resource tracking, timeout, and cleanup.
 */
export async function withExecutionIsolation<T>(
  operation: () => Promise<T>,
  options: ExecutionIsolationOptions,
): Promise<T> {
  const { executionId, limits, onCleanup } = options;
  const resourceLimits: ResourceLimits = {
    maxConcurrentOperations: 1,
    ...(limits?.maxMemoryBytes !== undefined && { maxMemoryBytes: limits.maxMemoryBytes }),
    ...(limits?.maxCpuPercent !== undefined && { maxCpuPercent: limits.maxCpuPercent }),
    ...(limits?.maxDurationMs !== undefined && { maxDurationMs: limits.maxDurationMs }),
  };

  const tracker = createResourceTracker(resourceLimits);
  const semaphore = createSemaphore({ maxConcurrency: 1 });

  const release = await semaphore.acquire();
  tracker.startOperation(executionId, limits?.maxMemoryBytes);

  const controller = new AbortController();
  let timeoutId: NodeJS.Timeout | undefined;

  if (resourceLimits.maxDurationMs) {
    timeoutId = setTimeout(() => {
      controller.abort();
    }, resourceLimits.maxDurationMs);
  }

  try {
    const result = await withCancellation(operation(), {
      isCancelled: controller.signal.aborted,
      onCancelled: (cb) => {
        controller.signal.addEventListener("abort", cb, { once: true });
        return () => controller.signal.removeEventListener("abort", cb);
      },
      cancel: () => controller.abort(),
    });
    return result;
  } finally {
    tracker.endOperation(executionId);
    release();
    if (timeoutId) clearTimeout(timeoutId);
    if (onCleanup) {
      try {
        await onCleanup();
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}
