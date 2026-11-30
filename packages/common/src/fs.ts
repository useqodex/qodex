// Qodex common filesystem utilities with path validation

import * as fs from "node:fs";
import * as path from "node:path";
import * as os from "node:os";
import type { ErrorContext } from "./errors.js";
import { createFilesystemError, createPermissionError, QodexError, wrapError } from "./errors.js";

export interface PathValidationOptions {
  allowAbsolute?: boolean;
  allowOutsideWorkspace?: boolean;
  workspaceRoot?: string;
  forbiddenPaths?: string[];
}

export interface SafeFileOptions {
  encoding?: BufferEncoding;
  flag?: string;
  mode?: number;
}

export interface SafeDirectoryOptions {
  recursive?: boolean;
  mode?: number;
}

// File locking for concurrent operation control
export interface FileLockOptions {
  /** Timeout in milliseconds to acquire the lock */
  acquireTimeoutMs?: number;
  /** How often to poll for lock acquisition */
  pollIntervalMs?: number;
  /** Stale lock timeout - if lock file is older than this, it's considered stale */
  staleLockTimeoutMs?: number;
  /** Lock file suffix */
  lockSuffix?: string;
}

export interface FileLock {
  /** The lock file path */
  lockPath: string;
  /** Release the lock */
  release: () => Promise<void>;
  /** Whether the lock is currently held */
  get isHeld(): boolean;
}

const defaultLockOptions: Required<FileLockOptions> = {
  acquireTimeoutMs: 30000,
  pollIntervalMs: 100,
  staleLockTimeoutMs: 300000, // 5 minutes
  lockSuffix: ".lock",
};

const defaultPathValidationOptions: Required<PathValidationOptions> = {
  allowAbsolute: false,
  allowOutsideWorkspace: false,
  workspaceRoot: process.cwd(),
  forbiddenPaths: [".git", "node_modules", ".env", "secrets"],
};

function normalizePath(inputPath: string): string {
  return path.normalize(inputPath).replace(/\\/g, "/");
}

function isPathInsideWorkspace(filePath: string, workspaceRoot: string): boolean {
  const resolvedWorkspace = path.resolve(workspaceRoot);
  const resolvedFile = path.isAbsolute(filePath)
    ? path.resolve(filePath)
    : path.resolve(resolvedWorkspace, filePath);
  const normalizedFile = normalizePath(resolvedFile);
  const normalizedWorkspace = normalizePath(resolvedWorkspace);
  return (
    normalizedFile.startsWith(`${normalizedWorkspace}/`) || normalizedFile === normalizedWorkspace
  );
}

function isForbiddenPath(filePath: string, forbiddenPaths: string[]): boolean {
  const normalizedFile = normalizePath(filePath);
  return forbiddenPaths.some((forbidden) => normalizedFile.includes(normalizePath(forbidden)));
}

export function validatePath(filePath: string, options: PathValidationOptions = {}): string {
  const mergedOptions = { ...defaultPathValidationOptions, ...options };
  const normalizedPath = normalizePath(filePath);
  const isAbsolute = path.isAbsolute(normalizedPath);

  if (!mergedOptions.allowAbsolute && isAbsolute) {
    throw createFilesystemError(`Absolute paths not allowed: ${filePath}`, {
      path: filePath,
      operation: "validatePath",
    } as ErrorContext);
  }

  // If allowAbsolute is true and path is absolute, skip workspace check
  if (!mergedOptions.allowOutsideWorkspace && !(mergedOptions.allowAbsolute && isAbsolute)) {
    if (!isPathInsideWorkspace(normalizedPath, mergedOptions.workspaceRoot)) {
      throw createFilesystemError(`Path outside workspace: ${filePath}`, {
        path: filePath,
        operation: "validatePath",
      } as ErrorContext);
    }
  }

  if (isForbiddenPath(normalizedPath, mergedOptions.forbiddenPaths)) {
    throw createPermissionError(`Access to forbidden path: ${filePath}`, {
      path: filePath,
      operation: "validatePath",
    } as ErrorContext);
  }

  return normalizedPath;
}

export async function safeReadFile(
  filePath: string,
  options: SafeFileOptions & PathValidationOptions = {},
): Promise<string> {
  const validatedPath = validatePath(filePath, options);
  try {
    return await fs.promises.readFile(validatedPath, {
      encoding: options.encoding ?? "utf8",
    });
  } catch (error) {
    if (error instanceof QodexError) {
      throw error;
    }
    throw wrapError(error, "filesystem", "recoverable", "READ_FILE_FAILED", {
      path: validatedPath,
      operation: "safeReadFile",
    } as ErrorContext);
  }
}

export async function safeWriteFile(
  filePath: string,
  data: string | Uint8Array,
  options: SafeFileOptions & PathValidationOptions = {},
): Promise<void> {
  const validatedPath = validatePath(filePath, options);
  try {
    await fs.promises.writeFile(validatedPath, data, {
      encoding: options.encoding as BufferEncoding | undefined,
      flag: options.flag,
      mode: options.mode,
    });
  } catch (error) {
    if (error instanceof QodexError) {
      throw error;
    }
    throw wrapError(error, "filesystem", "recoverable", "WRITE_FILE_FAILED", {
      path: validatedPath,
      operation: "safeWriteFile",
    } as ErrorContext);
  }
}

export async function safeMkdir(
  dirPath: string,
  options: SafeDirectoryOptions & PathValidationOptions = {},
): Promise<void> {
  const validatedPath = validatePath(dirPath, options);
  try {
    await fs.promises.mkdir(validatedPath, {
      recursive: options.recursive ?? true,
      mode: options.mode,
    });
  } catch (error) {
    if (error instanceof QodexError) {
      throw error;
    }
    throw wrapError(error, "filesystem", "recoverable", "MKDIR_FAILED", {
      path: validatedPath,
      operation: "safeMkdir",
    } as ErrorContext);
  }
}

export async function safeStat(
  filePath: string,
  options: PathValidationOptions = {},
): Promise<fs.Stats> {
  const validatedPath = validatePath(filePath, options);
  try {
    return await fs.promises.stat(validatedPath);
  } catch (error) {
    if (error instanceof QodexError) {
      throw error;
    }
    throw wrapError(error, "filesystem", "recoverable", "STAT_FAILED", {
      path: validatedPath,
      operation: "safeStat",
    } as ErrorContext);
  }
}

export async function safeReaddir(
  dirPath: string,
  options: PathValidationOptions = {},
): Promise<string[]> {
  const validatedPath = validatePath(dirPath, options);
  try {
    return await fs.promises.readdir(validatedPath);
  } catch (error) {
    if (error instanceof QodexError) {
      throw error;
    }
    throw wrapError(error, "filesystem", "recoverable", "READDIR_FAILED", {
      path: validatedPath,
      operation: "safeReaddir",
    } as ErrorContext);
  }
}

export async function safeRm(
  filePath: string,
  options: PathValidationOptions & { recursive?: boolean; force?: boolean } = {},
): Promise<void> {
  const validatedPath = validatePath(filePath, options);
  try {
    await fs.promises.rm(validatedPath, {
      recursive: options.recursive ?? false,
      force: options.force ?? false,
    });
  } catch (error) {
    if (error instanceof QodexError) {
      throw error;
    }
    throw wrapError(error, "filesystem", "recoverable", "RM_FAILED", {
      path: validatedPath,
      operation: "safeRm",
    } as ErrorContext);
  }
}

export async function safeCopyFile(
  srcPath: string,
  destPath: string,
  options: PathValidationOptions & { mode?: number } = {},
): Promise<void> {
  const validatedSrc = validatePath(srcPath, options);
  const validatedDest = validatePath(destPath, options);
  try {
    await fs.promises.copyFile(validatedSrc, validatedDest, options.mode);
  } catch (error) {
    if (error instanceof QodexError) {
      throw error;
    }
    throw wrapError(error, "filesystem", "recoverable", "COPY_FILE_FAILED", {
      path: `${validatedSrc} -> ${validatedDest}`,
      operation: "safeCopyFile",
    } as ErrorContext);
  }
}

export function createTempDirectory(prefix: string = "qodex-"): string {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  return tempDir;
}

export async function withTempDirectory<T>(
  callback: (tempDir: string) => Promise<T>,
  prefix: string = "qodex-",
): Promise<T> {
  const tempDir = createTempDirectory(prefix);
  try {
    return await callback(tempDir);
  } finally {
    try {
      await fs.promises.rm(tempDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors
    }
  }
}

/**
 * Acquires a file-based lock for coordinating concurrent operations.
 * Uses atomic file creation (O_EXCL) for lock acquisition.
 * Automatically handles stale lock detection and cleanup.
 */
export async function acquireFileLock(
  resourcePath: string,
  options: FileLockOptions = {},
): Promise<FileLock> {
  const mergedOptions = { ...defaultLockOptions, ...options };
  const lockPath = `${resourcePath}${mergedOptions.lockSuffix}`;
  const startTime = Date.now();

  // Ensure lock directory exists
  const lockDir = path.dirname(lockPath);
  await safeMkdir(lockDir, { allowAbsolute: true });

  while (true) {
    try {
      // Try to create lock file atomically (O_EXCL equivalent)
      const fd = await fs.promises.open(lockPath, "wx");
      await fd.close();

      // Write lock metadata
      const lockData = JSON.stringify({
        pid: process.pid,
        acquiredAt: new Date().toISOString(),
        resource: resourcePath,
      });
      await fs.promises.writeFile(lockPath, lockData, "utf8");

      let isHeld = true;
      return {
        lockPath,
        get isHeld() {
          return isHeld;
        },
        release: async () => {
          if (!isHeld) return;
          isHeld = false;
          try {
            await fs.promises.unlink(lockPath);
          } catch {
            // Ignore release errors
          }
        },
      };
    } catch (error: unknown) {
      const err = error as NodeJS.ErrnoException;
      if (err.code !== "EEXIST") {
        throw wrapError(error, "filesystem", "recoverable", "LOCK_ACQUIRE_FAILED", {
          path: lockPath,
          operation: "acquireFileLock",
        } as ErrorContext);
      }

      // Lock exists - check if stale
      try {
        const stat = await fs.promises.stat(lockPath);
        const lockAge = Date.now() - stat.mtimeMs;
        if (lockAge > mergedOptions.staleLockTimeoutMs) {
          // Stale lock - remove and retry
          await fs.promises.unlink(lockPath);
          continue;
        }
      } catch {
        // Lock file disappeared - retry
        continue;
      }

      // Check timeout
      if (Date.now() - startTime >= mergedOptions.acquireTimeoutMs) {
        throw createFilesystemError(`Timeout acquiring lock for ${resourcePath}`, {
          path: lockPath,
          operation: "acquireFileLock",
          metadata: { timeoutMs: mergedOptions.acquireTimeoutMs },
        } as ErrorContext);
      }

      // Wait and retry
      await new Promise((resolve) => setTimeout(resolve, mergedOptions.pollIntervalMs));
    }
  }
}

/**
 * Attempts to acquire a lock without blocking.
 * Returns null if lock cannot be acquired immediately.
 */
export async function tryAcquireFileLock(
  resourcePath: string,
  options: FileLockOptions = {},
): Promise<FileLock | null> {
  const mergedOptions = { ...defaultLockOptions, ...options };
  const lockPath = `${resourcePath}${mergedOptions.lockSuffix}`;

  try {
    const fd = await fs.promises.open(lockPath, "wx");
    await fd.close();

    const lockData = JSON.stringify({
      pid: process.pid,
      acquiredAt: new Date().toISOString(),
      resource: resourcePath,
    });
    await fs.promises.writeFile(lockPath, lockData, "utf8");

    let isHeld = true;
    return {
      lockPath,
      get isHeld() {
        return isHeld;
      },
      release: async () => {
        if (!isHeld) return;
        isHeld = false;
        try {
          await fs.promises.unlink(lockPath);
        } catch {
          // Ignore
        }
      },
    };
  } catch (error: unknown) {
    const err = error as NodeJS.ErrnoException;
    if (err.code === "EEXIST") {
      // Check if stale
      try {
        const stat = await fs.promises.stat(lockPath);
        const lockAge = Date.now() - stat.mtimeMs;
        if (lockAge > mergedOptions.staleLockTimeoutMs) {
          await fs.promises.unlink(lockPath);
          // Retry once
          return tryAcquireFileLock(resourcePath, options);
        }
      } catch {
        // Retry once
        return tryAcquireFileLock(resourcePath, options);
      }
    }
    return null;
  }
}

/**
 * Checks if a lock is currently held for the given resource.
 */
export async function isLocked(
  resourcePath: string,
  options: FileLockOptions = {},
): Promise<boolean> {
  const mergedOptions = { ...defaultLockOptions, ...options };
  const lockPath = `${resourcePath}${mergedOptions.lockSuffix}`;
  try {
    await fs.promises.access(lockPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Executes a callback with a file lock held, ensuring release on completion or error.
 */
export async function withFileLock<T>(
  resourcePath: string,
  callback: (lock: FileLock) => Promise<T>,
  options: FileLockOptions = {},
): Promise<T> {
  const lock = await acquireFileLock(resourcePath, options);
  try {
    return await callback(lock);
  } finally {
    await lock.release();
  }
}
