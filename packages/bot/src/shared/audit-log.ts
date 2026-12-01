// Audit Log: Tamper-evident logging for bot operations

import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";

const __dirname = dirname(fileURLToPath(import.meta.url));

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  component: "detector" | "executor" | "gatekeeper" | "orchestrator";
  action: string;
  repository: string;
  details: Record<string, unknown>;
  userId?: string;
  prNumber?: number;
  hash: string;
  previousHash?: string;
}

export interface AuditLogConfig {
  logDir: string;
  maxFileSize: number; // bytes
  maxFiles: number;
  retentionDays: number;
}

export class AuditLogger {
  private config: AuditLogConfig;
  private diagnostics: Diagnostics;
  private currentFile: string;
  private previousHash: string = "0".repeat(64); // Genesis hash
  private entryCount: number = 0;

  constructor(config: Partial<AuditLogConfig> = {}, diagnostics?: Diagnostics) {
    this.config = {
      logDir: config.logDir ?? join(__dirname, "../../logs/audit"),
      maxFileSize: config.maxFileSize ?? 10 * 1024 * 1024, // 10 MB
      maxFiles: config.maxFiles ?? 100,
      retentionDays: config.retentionDays ?? 90,
    };
    this.diagnostics = diagnostics ?? createDiagnostics("bot:audit", { minLevel: "info" });
    this.currentFile = join(
      this.config.logDir,
      `audit-${new Date().toISOString().split("T")[0]}.jsonl`,
    );
    this.ensureLogDir();
    this.loadPreviousHash();
  }

  private async ensureLogDir(): Promise<void> {
    await mkdir(this.config.logDir, { recursive: true });
  }

  private async loadPreviousHash(): Promise<void> {
    try {
      // Find the most recent log file and get the last entry's hash
      const { readdir } = await import("node:fs/promises");
      const files = await readdir(this.config.logDir);
      const logFiles = files
        .filter((f) => f.startsWith("audit-") && f.endsWith(".jsonl"))
        .sort()
        .reverse();

      const latestLog = logFiles.at(0);
      if (latestLog) {
        const latestFile = join(this.config.logDir, latestLog);
        const content = await readFile(latestFile, "utf-8");
        const lines = content.trim().split("\n");
        const lastLine = lines.at(-1);
        if (lastLine) {
          const lastEntry: unknown = JSON.parse(lastLine);
          if (
            typeof lastEntry === "object" &&
            lastEntry !== null &&
            typeof Reflect.get(lastEntry, "hash") === "string"
          ) {
            this.previousHash = Reflect.get(lastEntry, "hash");
            this.currentFile = latestFile;
          }
        }
      }
    } catch {
      // Ignore errors, start fresh
    }
  }

  async log(
    entry: Omit<AuditLogEntry, "id" | "timestamp" | "hash" | "previousHash">,
  ): Promise<string> {
    const timestamp = new Date().toISOString();
    const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;

    // Create content for hashing
    const contentForHash = JSON.stringify({
      ...entry,
      id,
      timestamp,
      previousHash: this.previousHash,
    });

    const hash = createHash("sha256").update(contentForHash).digest("hex");

    const fullEntry: AuditLogEntry = {
      ...entry,
      id,
      timestamp,
      hash,
      previousHash: this.previousHash,
    };

    // Write to file
    await appendFile(this.currentFile, `${JSON.stringify(fullEntry)}\n`, "utf-8");

    this.previousHash = hash;
    this.entryCount++;

    // Rotate if needed
    await this.rotateIfNeeded();

    this.diagnostics.debug("Audit log entry written", {
      metadata: {
        id,
        component: entry.component,
        action: entry.action,
      },
    });

    return id;
  }

  private async rotateIfNeeded(): Promise<void> {
    try {
      const { stat } = await import("node:fs/promises");
      const stats = await stat(this.currentFile);
      if (stats.size >= this.config.maxFileSize) {
        // Rotate to new file
        this.currentFile = join(
          this.config.logDir,
          `audit-${new Date().toISOString().split("T")[0]}-${this.entryCount}.jsonl`,
        );
        this.entryCount = 0;

        // Clean old files
        await this.cleanOldFiles();
      }
    } catch {
      // Ignore rotation errors
    }
  }

  private async cleanOldFiles(): Promise<void> {
    try {
      const { readdir, stat, unlink } = await import("node:fs/promises");
      const files = await readdir(this.config.logDir);
      const logFiles = files
        .filter((f) => f.startsWith("audit-") && f.endsWith(".jsonl"))
        .map((f) => join(this.config.logDir, f))
        .sort();

      // Remove files beyond maxFiles
      while (logFiles.length > this.config.maxFiles) {
        const oldest = logFiles.shift();
        if (oldest) await unlink(oldest);
      }

      // Remove files older than retentionDays
      const cutoff = Date.now() - this.config.retentionDays * 24 * 60 * 60 * 1000;
      for (const file of logFiles) {
        const stats = await stat(file);
        if (stats.mtimeMs < cutoff) {
          await unlink(file);
        }
      }
    } catch {
      // Ignore cleanup errors
    }
  }

  async verifyIntegrity(): Promise<{ valid: boolean; errors: string[] }> {
    const errors: string[] = [];
    let expectedPreviousHash = "0".repeat(64);

    try {
      const { readdir } = await import("node:fs/promises");
      const files = await readdir(this.config.logDir);
      const logFiles = files.filter((f) => f.startsWith("audit-") && f.endsWith(".jsonl")).sort();

      for (const file of logFiles) {
        const content = await readFile(join(this.config.logDir, file), "utf-8");
        const lines = content.trim().split("\n");

        for (const line of lines) {
          if (!line.trim()) continue;
          const entry: AuditLogEntry = JSON.parse(line);

          // Verify previous hash chain
          if (entry.previousHash !== expectedPreviousHash) {
            errors.push(
              `Hash chain broken at ${entry.id}: expected previousHash ${expectedPreviousHash}, got ${entry.previousHash}`,
            );
          }

          // Verify entry hash
          const contentForHash = JSON.stringify({
            ...entry,
            hash: undefined,
            previousHash: entry.previousHash,
          });
          const computedHash = createHash("sha256").update(contentForHash).digest("hex");
          if (computedHash !== entry.hash) {
            errors.push(
              `Entry hash mismatch at ${entry.id}: computed ${computedHash}, stored ${entry.hash}`,
            );
          }

          expectedPreviousHash = entry.hash;
        }
      }
    } catch (error) {
      errors.push(`Verification failed: ${error instanceof Error ? error.message : String(error)}`);
    }

    return { valid: errors.length === 0, errors };
  }

  async query(
    filters: {
      component?: string;
      action?: string;
      repository?: string;
      prNumber?: number;
      since?: string;
      until?: string;
      limit?: number;
    } = {},
  ): Promise<AuditLogEntry[]> {
    const results: AuditLogEntry[] = [];

    try {
      const { readdir } = await import("node:fs/promises");
      const files = await readdir(this.config.logDir);
      const logFiles = files
        .filter((f) => f.startsWith("audit-") && f.endsWith(".jsonl"))
        .sort()
        .reverse(); // Newest first

      for (const file of logFiles) {
        const content = await readFile(join(this.config.logDir, file), "utf-8");
        const lines = content.trim().split("\n");

        for (const line of lines) {
          if (!line.trim()) continue;
          const entry: AuditLogEntry = JSON.parse(line);

          // Apply filters
          if (filters.component && entry.component !== filters.component) continue;
          if (filters.action && entry.action !== filters.action) continue;
          if (filters.repository && entry.repository !== filters.repository) continue;
          if (filters.prNumber && entry.prNumber !== filters.prNumber) continue;
          if (filters.since && entry.timestamp < filters.since) continue;
          if (filters.until && entry.timestamp > filters.until) continue;

          results.push(entry);

          if (filters.limit && results.length >= filters.limit) {
            return results;
          }
        }
      }
    } catch (error) {
      this.diagnostics.error("Audit log query failed", {
        metadata: {
          error: error instanceof Error ? error.message : String(error),
        },
      });
    }

    return results;
  }
}

export async function createAuditLogger(config?: Partial<AuditLogConfig>): Promise<AuditLogger> {
  return new AuditLogger(config);
}
