// Tests for Qodex Common Utilities

import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  createCancellationToken,
  createResourceTracker,
  createSemaphore,
  withCancellation,
  withExecutionIsolation,
  withRetry,
  withTimeout,
} from "./async.js";
import { Diagnostics, OperationTracker } from "./diagnostics.js";
import {
  createCancellationError,
  createFilesystemError,
  createNetworkError,
  createRegistryError,
  createTimeoutError,
  createValidationError,
  isQodexError,
  QodexError,
  wrapError,
} from "./errors.js";
import {
  acquireFileLock,
  isLocked,
  safeMkdir,
  safeReadFile,
  safeStat,
  safeWriteFile,
  tryAcquireFileLock,
  validatePath,
  withFileLock,
  withTempDirectory,
} from "./fs.js";

function expectQodexError(promise: Promise<unknown>, expectedCode: string): Promise<void> {
  return expect(promise).rejects.toMatchObject({ code: expectedCode });
}

describe("Errors", () => {
  describe("QodexError", () => {
    it("creates an error with all properties", () => {
      const error = new QodexError("Test error", "network", "transient", "TEST_ERROR", {
        operation: "test",
        metadata: { key: "value" },
      });

      expect(error.message).toBe("Test error");
      expect(error.category).toBe("network");
      expect(error.severity).toBe("transient");
      expect(error.code).toBe("TEST_ERROR");
      expect(error.context.operation).toBe("test");
      expect(error.context.metadata).toEqual({ key: "value" });
      expect(error.isQodexError).toBe(true);
      expect(error.timestamp).toBeDefined();
    });

    it("includes cause in stack trace", () => {
      const cause = new Error("Original error");
      const error = new QodexError("Wrapped error", "network", "transient", "TEST_ERROR", {
        cause,
      });

      expect(error.stack).toContain("Original error");
    });

    it("serializes to JSON correctly", () => {
      const error = new QodexError("Test error", "network", "transient", "TEST_ERROR", {
        operation: "test",
      });

      const json = error.toJSON();
      expect(json.message).toBe("Test error");
      expect(json.category).toBe("network");
      expect(json.severity).toBe("transient");
      expect(json.code).toBe("TEST_ERROR");
    });
  });

  describe("isQodexError", () => {
    it("returns true for QodexError instances", () => {
      const error = new QodexError("test", "network", "transient", "TEST");
      expect(isQodexError(error)).toBe(true);
    });

    it("returns false for regular Errors", () => {
      const error = new Error("test");
      expect(isQodexError(error)).toBe(false);
    });

    it("returns false for non-errors", () => {
      expect(isQodexError("string")).toBe(false);
      expect(isQodexError(null)).toBe(false);
      expect(isQodexError(undefined)).toBe(false);
      expect(isQodexError({})).toBe(false);
    });
  });

  describe("error creators", () => {
    it("createRegistryError creates correct error", () => {
      const error = createRegistryError("Registry unavailable");
      expect(error.category).toBe("registry");
      expect(error.severity).toBe("transient");
      expect(error.code).toBe("REGISTRY_ERROR");
    });

    it("createNetworkError creates correct error", () => {
      const error = createNetworkError("Network failed");
      expect(error.category).toBe("network");
      expect(error.severity).toBe("transient");
      expect(error.code).toBe("NETWORK_ERROR");
    });

    it("createFilesystemError creates correct error", () => {
      const error = createFilesystemError("File not found");
      expect(error.category).toBe("filesystem");
      expect(error.severity).toBe("recoverable");
      expect(error.code).toBe("FILESYSTEM_ERROR");
    });

    it("createValidationError creates correct error", () => {
      const error = createValidationError("Invalid input");
      expect(error.category).toBe("validation");
      expect(error.severity).toBe("fatal");
      expect(error.code).toBe("VALIDATION_ERROR");
    });

    it("createTimeoutError creates correct error", () => {
      const error = createTimeoutError("Operation timed out");
      expect(error.category).toBe("timeout");
      expect(error.severity).toBe("transient");
      expect(error.code).toBe("TIMEOUT_ERROR");
    });

    it("createCancellationError creates correct error", () => {
      const error = createCancellationError("Operation cancelled");
      expect(error.category).toBe("cancellation");
      expect(error.severity).toBe("fatal");
      expect(error.code).toBe("CANCELLATION_ERROR");
    });
  });

  describe("wrapError", () => {
    it("returns QodexError as-is", () => {
      const original = new QodexError("test", "network", "transient", "TEST");
      const wrapped = wrapError(original, "execution", "fatal", "NEW_CODE");
      expect(wrapped).toBe(original);
    });

    it("wraps regular Error", () => {
      const original = new Error("original error");
      const wrapped = wrapError(original, "execution", "fatal", "WRAPPED");
      expect(wrapped.message).toBe("original error");
      expect(wrapped.category).toBe("execution");
      expect(wrapped.severity).toBe("fatal");
      expect(wrapped.code).toBe("WRAPPED");
      expect(wrapped.context.cause).toBe(original);
    });

    it("wraps non-Error values", () => {
      const wrapped = wrapError("string error", "execution", "fatal", "WRAPPED");
      expect(wrapped.message).toBe("string error");
    });
  });
});

describe("Async utilities", () => {
  describe("createCancellationToken", () => {
    it("creates a token that can be cancelled", () => {
      const token = createCancellationToken();
      expect(token.isCancelled).toBe(false);

      token.cancel("test reason");
      expect(token.isCancelled).toBe(true);
    });

    it("calls callbacks on cancellation", () => {
      const token = createCancellationToken();
      const callback = vi.fn();
      const unsubscribe = token.onCancelled(callback);

      token.cancel("test");
      expect(callback).toHaveBeenCalledTimes(1);

      unsubscribe();
      token.cancel("test again");
      expect(callback).toHaveBeenCalledTimes(1);
    });
  });

  describe("withRetry", () => {
    it("succeeds on first attempt", async () => {
      const result = await withRetry(async () => "success");
      expect(result.value).toBe("success");
      expect(result.attempts).toBe(1);
    });

    it("retries on retryable errors", async () => {
      let attempts = 0;
      const result = await withRetry(
        async () => {
          attempts++;
          if (attempts < 3) {
            throw createNetworkError("Network error");
          }
          return "success";
        },
        { maxAttempts: 5, baseDelayMs: 10, maxDelayMs: 50 },
      );
      expect(result.value).toBe("success");
      expect(result.attempts).toBe(3);
    });

    it("throws after max attempts with RETRY_EXHAUSTED code", async () => {
      await expectQodexError(
        withRetry(
          async () => {
            throw createNetworkError("Network error");
          },
          { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 50 },
        ),
        "RETRY_EXHAUSTED",
      );
    });

    it("does not retry non-retryable errors", async () => {
      await expectQodexError(
        withRetry(
          async () => {
            throw createValidationError("Invalid input");
          },
          { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 50 },
        ),
        "RETRY_NON_RETRYABLE",
      );
    });

    it("calls onRetry callback", async () => {
      const onRetry = vi.fn();
      await expect(
        withRetry(
          async () => {
            throw createNetworkError("Network error");
          },
          { maxAttempts: 3, baseDelayMs: 10, maxDelayMs: 50, onRetry },
        ),
      ).rejects.toThrow();
      expect(onRetry).toHaveBeenCalledTimes(2);
    });
  });

  describe("withTimeout", () => {
    it("resolves if promise completes in time", async () => {
      const result = await withTimeout(Promise.resolve("success"), { timeoutMs: 1000 });
      expect(result).toBe("success");
    });

    it("rejects with TIMEOUT_ERROR code if promise times out", async () => {
      await expectQodexError(
        withTimeout(new Promise((resolve) => setTimeout(() => resolve("slow"), 200)), {
          timeoutMs: 50,
          operationName: "slow operation",
        }),
        "TIMEOUT_ERROR",
      );
    });
  });

  describe("withCancellation", () => {
    it("resolves if promise completes before cancellation", async () => {
      const token = createCancellationToken();
      const result = await withCancellation(Promise.resolve("success"), token);
      expect(result).toBe("success");
    });

    it("rejects with CANCELLATION_ERROR code if cancelled before promise completes", async () => {
      const token = createCancellationToken();
      token.cancel("test");

      await expectQodexError(
        withCancellation(new Promise((resolve) => setTimeout(() => resolve("slow"), 100)), token),
        "CANCELLATION_ERROR",
      );
    });
  });
});

describe("Filesystem utilities", () => {
  const projectRoot = path.resolve(__dirname, "../../..");
  const testWorkspace = projectRoot;

  describe("validatePath", () => {
    it("allows relative paths within workspace", () => {
      const result = validatePath("packages/common/src/errors.ts", {
        workspaceRoot: testWorkspace,
      });
      expect(result).toBe("packages/common/src/errors.ts");
    });

    it("rejects absolute paths by default", async () => {
      await expectQodexError(
        Promise.resolve().then(() =>
          validatePath("/absolute/path", { workspaceRoot: testWorkspace }),
        ),
        "FILESYSTEM_ERROR",
      );
    });

    it("allows absolute paths when option set", () => {
      const result = validatePath("/absolute/path", {
        workspaceRoot: testWorkspace,
        allowAbsolute: true,
      });
      expect(result).toBe("/absolute/path");
    });

    it("rejects paths outside workspace", async () => {
      await expectQodexError(
        Promise.resolve().then(() =>
          validatePath("../outside/file.ts", { workspaceRoot: testWorkspace }),
        ),
        "FILESYSTEM_ERROR",
      );
    });

    it("allows paths outside workspace when option set", () => {
      const result = validatePath("../outside/file.ts", {
        workspaceRoot: testWorkspace,
        allowOutsideWorkspace: true,
      });
      expect(result).toBe("../outside/file.ts");
    });

    it("rejects forbidden paths", async () => {
      await expectQodexError(
        Promise.resolve().then(() => validatePath(".git/config", { workspaceRoot: testWorkspace })),
        "PERMISSION_ERROR",
      );
    });
  });

  describe("safeReadFile / safeWriteFile", () => {
    it("writes and reads files safely", async () => {
      const filePath = "packages/common/test-temp-file.txt";
      await safeWriteFile(filePath, "Hello, world!", { workspaceRoot: testWorkspace });
      const content = await safeReadFile(filePath, { workspaceRoot: testWorkspace });
      expect(content).toBe("Hello, world!");
      await fs.rm(filePath, { force: true });
    });

    it("throws on read of non-existent file", async () => {
      await expectQodexError(
        safeReadFile("packages/common/nonexistent-test-file.txt", { workspaceRoot: testWorkspace }),
        "READ_FILE_FAILED",
      );
    });
  });

  describe("safeMkdir", () => {
    it("creates directories safely", async () => {
      const dirPath = "packages/common/test-temp-dir/nested";
      await safeMkdir(dirPath, { workspaceRoot: testWorkspace });
      const stats = await safeStat(dirPath, { workspaceRoot: testWorkspace });
      expect(stats.isDirectory()).toBe(true);
      await fs.rm("packages/common/test-temp-dir", { recursive: true, force: true });
    });
  });

  describe("withTempDirectory", () => {
    it("creates and cleans up temp directory", async () => {
      let tempPath: string;
      const result = await withTempDirectory(async (dir) => {
        tempPath = dir;
        await safeWriteFile("test.txt", "content", {
          workspaceRoot: dir,
          allowOutsideWorkspace: true,
        });
        return "done";
      });
      expect(result).toBe("done");

      // Directory should be cleaned up
      try {
        await fs.stat(tempPath);
        throw new Error("Temp directory should be deleted");
      } catch (error) {
        expect((error as NodeJS.ErrnoException).code).toBe("ENOENT");
      }
    });
  });
});

describe("Diagnostics", () => {
  describe("Diagnostics", () => {
    it("logs at different levels", () => {
      const consoleSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const consoleWarnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
      const consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
      const diagnostics = new Diagnostics({ minLevel: "info", enableConsole: true });

      diagnostics.info("Info message");
      diagnostics.warn("Warning message");
      diagnostics.error("Error message");
      diagnostics.debug("Debug message"); // Should not log

      expect(consoleSpy).toHaveBeenCalledTimes(1);
      expect(consoleWarnSpy).toHaveBeenCalledTimes(1);
      expect(consoleErrorSpy).toHaveBeenCalledTimes(1);
      consoleSpy.mockRestore();
      consoleWarnSpy.mockRestore();
      consoleErrorSpy.mockRestore();
    });

    it("respects minLevel", () => {
      const consoleSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
      const consoleInfoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
      const diagnostics = new Diagnostics({ minLevel: "warn", enableConsole: true });

      diagnostics.debug("Debug message");
      diagnostics.info("Info message");
      diagnostics.warn("Warning message");

      expect(consoleSpy).not.toHaveBeenCalled();
      expect(consoleInfoSpy).not.toHaveBeenCalled();
      consoleSpy.mockRestore();
      consoleInfoSpy.mockRestore();
    });

    it("creates child diagnostics", () => {
      const parent = new Diagnostics({ component: "parent" });
      const child = parent.child("child");
      expect(child).toBeInstanceOf(Diagnostics);
    });
  });

  describe("OperationTracker", () => {
    it("tracks operation metrics", () => {
      const tracker = new OperationTracker();
      const end = tracker.startOperation("test-operation", { key: "value" });
      end();

      const metrics = tracker.getMetrics();
      expect(metrics).toHaveLength(1);
      expect(metrics[0].operation).toBe("test-operation");
      expect(metrics[0].success).toBe(true);
      expect(metrics[0].metadata).toEqual({ key: "value" });
    });

    it("tracks async operations", () => {
      const tracker = new OperationTracker();
      const { end } = tracker.startOperationAsync("async-operation");
      end(false, new Error("Failed"));

      const metrics = tracker.getMetrics();
      expect(metrics).toHaveLength(1);
      expect(metrics[0].success).toBe(false);
      expect(metrics[0].error).toBeInstanceOf(Error);
    });

    it("provides summary", () => {
      const tracker = new OperationTracker();
      tracker.startOperation("op1")();
      tracker.startOperation("op1")();
      tracker.startOperation("op2")();

      const summary = tracker.getSummary();
      expect(summary.op1.count).toBe(2);
      expect(summary.op2.count).toBe(1);
    });
  });
});

describe("File locking", () => {
  const projectRoot = path.resolve(__dirname, "../../..");
  const testWorkspace = projectRoot;
  const lockTestDir = "packages/common/test-locks";

  beforeEach(async () => {
    await fs.rm(lockTestDir, { recursive: true, force: true });
    await safeMkdir(lockTestDir, { workspaceRoot: testWorkspace });
  });

  afterEach(async () => {
    await fs.rm(lockTestDir, { recursive: true, force: true });
  });

  describe("acquireFileLock / release", () => {
    it("acquires and releases a lock", async () => {
      const resourcePath = path.join(lockTestDir, "resource1");
      const lock = await acquireFileLock(resourcePath);
      expect(lock.isHeld).toBe(true);
      expect(lock.lockPath).toBe(`${resourcePath}.lock`);

      await lock.release();
      expect(lock.isHeld).toBe(false);
    });

    it("prevents concurrent access to same resource", async () => {
      const resourcePath = path.join(lockTestDir, "resource2");
      const lock1 = await acquireFileLock(resourcePath);

      // Second lock should timeout
      await expect(
        acquireFileLock(resourcePath, { acquireTimeoutMs: 100, pollIntervalMs: 10 }),
      ).rejects.toThrow("Timeout acquiring lock");

      await lock1.release();
    });

    it("allows lock after release", async () => {
      const resourcePath = path.join(lockTestDir, "resource3");
      const lock1 = await acquireFileLock(resourcePath);
      await lock1.release();

      const lock2 = await acquireFileLock(resourcePath);
      expect(lock2.isHeld).toBe(true);
      await lock2.release();
    });
  });

  describe("tryAcquireFileLock", () => {
    it("returns lock when available", async () => {
      const resourcePath = path.join(lockTestDir, "resource4");
      const lock = await tryAcquireFileLock(resourcePath);
      expect(lock).not.toBeNull();
      expect(lock?.isHeld).toBe(true);
      await lock?.release();
    });

    it("returns null when lock is held", async () => {
      const resourcePath = path.join(lockTestDir, "resource5");
      const lock1 = await acquireFileLock(resourcePath);

      const lock2 = await tryAcquireFileLock(resourcePath);
      expect(lock2).toBeNull();

      await lock1.release();
    });
  });

  describe("isLocked", () => {
    it("returns true when locked", async () => {
      const resourcePath = path.join(lockTestDir, "resource6");
      const lock = await acquireFileLock(resourcePath);

      const locked = await isLocked(resourcePath);
      expect(locked).toBe(true);

      await lock.release();
    });

    it("returns false when not locked", async () => {
      const resourcePath = path.join(lockTestDir, "resource7");
      const locked = await isLocked(resourcePath);
      expect(locked).toBe(false);
    });
  });

  describe("withFileLock", () => {
    it("executes callback with lock held and releases on success", async () => {
      const resourcePath = path.join(lockTestDir, "resource8");
      let lockHeldDuringCallback = false;

      const result = await withFileLock(resourcePath, async (lock) => {
        lockHeldDuringCallback = lock.isHeld;
        return "success";
      });

      expect(result).toBe("success");
      expect(lockHeldDuringCallback).toBe(true);

      const lockedAfter = await isLocked(resourcePath);
      expect(lockedAfter).toBe(false);
    });

    it("releases lock on error", async () => {
      const resourcePath = path.join(lockTestDir, "resource9");

      await expect(
        withFileLock(resourcePath, async () => {
          throw new Error("Callback error");
        }),
      ).rejects.toThrow("Callback error");

      const lockedAfter = await isLocked(resourcePath);
      expect(lockedAfter).toBe(false);
    });
  });
});

describe("Semaphore", () => {
  describe("createSemaphore", () => {
    it("allows up to maxConcurrency concurrent operations", async () => {
      const semaphore = createSemaphore({ maxConcurrency: 3 });
      const releases: (() => void)[] = [];

      for (let i = 0; i < 3; i++) {
        const release = await semaphore.acquire();
        releases.push(release);
      }

      expect(semaphore.available()).toBe(0);
      expect(semaphore.waiting()).toBe(0);

      // Release all
      for (const release of releases) {
        release();
      }

      expect(semaphore.available()).toBe(3);
    });

    it("queues waiters when at capacity", async () => {
      const semaphore = createSemaphore({ maxConcurrency: 2, acquireTimeoutMs: 1000 });
      const release1 = await semaphore.acquire();
      const release2 = await semaphore.acquire();

      expect(semaphore.available()).toBe(0);
      expect(semaphore.waiting()).toBe(0);

      // Third acquisition should wait
      const acquirePromise = semaphore.acquire();
      expect(semaphore.waiting()).toBe(1);

      release1();
      const release3 = await acquirePromise;
      expect(semaphore.waiting()).toBe(0);

      release2();
      release3();
    });

    it("tryAcquire returns release fn when available, null when at capacity", () => {
      const semaphore = createSemaphore({ maxConcurrency: 1 });

      const release = semaphore.tryAcquire();
      expect(release).not.toBeNull();
      expect(semaphore.available()).toBe(0);

      const release2 = semaphore.tryAcquire();
      expect(release2).toBeNull();

      release?.();
      expect(semaphore.available()).toBe(1);
    });
  });
});

describe("ResourceTracker", () => {
  describe("createResourceTracker", () => {
    it("tracks active operations", () => {
      const tracker = createResourceTracker({ maxConcurrentOperations: 2 });

      tracker.startOperation("op1");
      expect(tracker.getUsage().activeOperations).toBe(1);

      tracker.startOperation("op2");
      expect(tracker.getUsage().activeOperations).toBe(2);

      tracker.endOperation("op1");
      expect(tracker.getUsage().activeOperations).toBe(1);

      tracker.endOperation("op2");
      expect(tracker.getUsage().activeOperations).toBe(0);
    });

    it("tracks memory usage", () => {
      const tracker = createResourceTracker({ maxConcurrentOperations: 10, maxMemoryBytes: 1000 });

      tracker.startOperation("op1", 600);
      expect(tracker.getUsage().memoryBytes).toBe(600);

      tracker.startOperation("op2", 300);
      expect(tracker.getUsage().memoryBytes).toBe(900);

      tracker.endOperation("op1");
      expect(tracker.getUsage().memoryBytes).toBe(300);
    });

    it("rejects when maxConcurrentOperations exceeded", () => {
      const tracker = createResourceTracker({ maxConcurrentOperations: 1 });

      tracker.startOperation("op1");
      expect(() => tracker.startOperation("op2")).toThrow("Max concurrent operations");
    });

    it("rejects when maxMemoryBytes exceeded", () => {
      const tracker = createResourceTracker({ maxConcurrentOperations: 10, maxMemoryBytes: 100 });

      tracker.startOperation("op1", 60);
      expect(() => tracker.startOperation("op2", 50)).toThrow("Memory limit");
    });

    it("canStartOperation returns correct availability", () => {
      const tracker = createResourceTracker({ maxConcurrentOperations: 2, maxMemoryBytes: 100 });

      expect(tracker.canStartOperation()).toBe(true);
      tracker.startOperation("op1", 60);
      expect(tracker.canStartOperation(30)).toBe(true);
      expect(tracker.canStartOperation(50)).toBe(false);
    });

    it("reset clears all state", () => {
      const tracker = createResourceTracker({ maxConcurrentOperations: 2, maxMemoryBytes: 100 });

      tracker.startOperation("op1", 50);
      tracker.reset();

      expect(tracker.getUsage().activeOperations).toBe(0);
      expect(tracker.getUsage().memoryBytes).toBe(0);
      expect(tracker.canStartOperation(50)).toBe(true);
    });
  });
});

describe("Execution Isolation", () => {
  describe("withExecutionIsolation", () => {
    it("runs operation with resource tracking", async () => {
      const result = await withExecutionIsolation(async () => "success", {
        executionId: "test-1",
        limits: { maxConcurrentOperations: 1 },
      });

      expect(result).toBe("success");
    });

    it("enforces maxDurationMs timeout", async () => {
      await expect(
        withExecutionIsolation(
          async () => {
            await new Promise((r) => setTimeout(r, 200));
            return "slow";
          },
          { executionId: "test-3", limits: { maxDurationMs: 50 } },
        ),
      ).rejects.toThrow();
    });

    it("calls onCleanup on completion", async () => {
      let cleanedUp = false;
      await withExecutionIsolation(async () => "done", {
        executionId: "test-4",
        onCleanup: () => {
          cleanedUp = true;
        },
      });
      expect(cleanedUp).toBe(true);
    });

    it("calls onCleanup on error", async () => {
      let cleanedUp = false;
      await expect(
        withExecutionIsolation(
          async () => {
            throw new Error("operation failed");
          },
          {
            executionId: "test-5",
            onCleanup: () => {
              cleanedUp = true;
            },
          },
        ),
      ).rejects.toThrow("operation failed");
      expect(cleanedUp).toBe(true);
    });
  });
});
