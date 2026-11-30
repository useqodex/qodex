// Qodex common diagnostics and structured logging

import type { ErrorContext, QodexError } from "./errors.js";

export type LogLevel = "debug" | "info" | "warn" | "error";

export interface LogEntry {
  timestamp: string;
  level: LogLevel;
  message: string;
  component?: string | undefined;
  operation?: string | undefined;
  context?: Record<string, unknown> | undefined;
  error?:
    | {
        name: string;
        message: string;
        category?: string | undefined;
        severity?: string | undefined;
        code?: string | undefined;
        stack?: string | undefined;
      }
    | undefined;
}

export interface DiagnosticsOptions {
  minLevel?: LogLevel | undefined;
  component?: string | undefined;
  enableConsole?: boolean | undefined;
  enableFile?: boolean | undefined;
  logFile?: string | undefined;
  sanitizeStackTraces?: boolean | undefined;
}

const levelOrder: Record<LogLevel, number> = {
  debug: 0,
  info: 1,
  warn: 2,
  error: 3,
};

const defaultOptions: Required<DiagnosticsOptions> = {
  minLevel: "info",
  component: "qodex",
  enableConsole: true,
  enableFile: false,
  logFile: "",
  sanitizeStackTraces: true,
};

/**
 * Sanitizes a LogEntry by removing sensitive information like stack traces
 * when sanitizeStackTraces is enabled.
 */
function sanitizeDiagnostics(entry: LogEntry, sanitizeStackTraces: boolean): LogEntry {
  if (!sanitizeStackTraces) return entry;
  
  const sanitized = { ...entry };
  if (sanitized.error) {
    sanitized.error = { ...sanitized.error, stack: undefined };
  }
  return sanitized;
}

function formatLogEntry(entry: LogEntry): string {
  const parts = [
    entry.timestamp,
    `[${entry.level.toUpperCase()}]`,
    entry.component ? `[${entry.component}]` : "",
    entry.operation ? `[${entry.operation}]` : "",
    entry.message,
  ].filter(Boolean);

  if (entry.context && Object.keys(entry.context).length > 0) {
    parts.push(JSON.stringify(entry.context));
  }

  if (entry.error) {
    parts.push(`Error: ${entry.error.name}: ${entry.error.message}`);
    if (entry.error.stack) {
      parts.push(entry.error.stack);
    }
  }

  return parts.join(" ");
}

interface LogContext extends ErrorContext {
  durationMs?: number | undefined;
}

function createLogContext(context?: ErrorContext, durationMs?: number): LogContext {
  return {
    operation: context?.operation,
    metadata: context?.metadata,
    cause: context?.cause,
    durationMs,
  };
}

function extractErrorInfo(cause?: Error): LogEntry["error"] {
  if (!cause) return undefined;
  return {
    name: cause.name,
    message: cause.message,
    stack: cause.stack,
    category: "category" in cause ? (cause as QodexError).category : undefined,
    severity: "severity" in cause ? (cause as QodexError).severity : undefined,
    code: "code" in cause ? (cause as QodexError).code : undefined,
  };
}

export class Diagnostics {
  private options: Required<DiagnosticsOptions>;
  private fileHandle: number | null = null;

  constructor(options: DiagnosticsOptions = {}) {
    this.options = { ...defaultOptions, ...options } as Required<DiagnosticsOptions>;
  }

  private shouldLog(level: LogLevel): boolean {
    const minLevel = this.options.minLevel ?? "info";
    return levelOrder[level] >= levelOrder[minLevel];
  }

  private log(level: LogLevel, message: string, context?: ErrorContext): void {
    if (!this.shouldLog(level)) {
      return;
    }

    const entry: LogEntry = {
      timestamp: new Date().toISOString(),
      level,
      message,
      component: this.options.component,
      operation: context?.operation,
      context: context?.metadata,
      error: extractErrorInfo(context?.cause),
    };

    // Sanitize diagnostics before logging (removes stack traces if enabled)
    const sanitizedEntry = sanitizeDiagnostics(entry, this.options.sanitizeStackTraces ?? true);

    if (this.options.enableConsole) {
      const formatted = formatLogEntry(sanitizedEntry);
      switch (level) {
        case "debug":
          console.debug(formatted);
          break;
        case "info":
          console.info(formatted);
          break;
        case "warn":
          console.warn(formatted);
          break;
        case "error":
          console.error(formatted);
          break;
      }
    }

    if (this.options.enableFile && this.options.logFile) {
      this.writeToFile(`${formatLogEntry(sanitizedEntry)}\n`);
    }
  }

  private writeToFile(_data: string): void {
    if (!this.fileHandle) {
      // In a real implementation, this would open the file
    }
  }

  debug(message: string, context?: ErrorContext): void {
    this.log("debug", message, context);
  }

  info(message: string, context?: ErrorContext): void {
    this.log("info", message, context);
  }

  warn(message: string, context?: ErrorContext): void {
    this.log("warn", message, context);
  }

  error(message: string, context?: ErrorContext): void {
    this.log("error", message, context);
  }

  child(component: string): Diagnostics {
    return new Diagnostics({
      ...this.options,
      component: `${this.options.component}:${component}`,
    });
  }

  withOperation(_operation: string): Diagnostics {
    return new Diagnostics({
      ...this.options,
      component: this.options.component,
    });
  }

  setMinLevel(level: LogLevel): void {
    this.options.minLevel = level;
  }
}

export const defaultDiagnostics = new Diagnostics();

export function createDiagnostics(
  component: string,
  options?: Omit<DiagnosticsOptions, "component">,
): Diagnostics {
  return new Diagnostics({ ...options, component });
}

export interface OperationMetrics {
  operation: string;
  startTime: number;
  endTime: number | undefined;
  durationMs: number | undefined;
  success: boolean | undefined;
  error: Error | undefined;
  metadata: Record<string, unknown> | undefined;
}

export class OperationTracker {
  private metrics: OperationMetrics[] = [];
  private diagnostics: Diagnostics;

  constructor(diagnostics?: Diagnostics) {
    this.diagnostics = diagnostics ?? defaultDiagnostics;
  }

  startOperation(operation: string, metadata?: Record<string, unknown>): () => void {
    const startTime = Date.now();
    this.diagnostics.debug(
      `Starting operation: ${operation}`,
      createLogContext({ operation, metadata }),
    );

    return () => {
      const endTime = Date.now();
      const durationMs = endTime - startTime;
      this.metrics.push({
        operation,
        startTime,
        endTime,
        durationMs,
        success: true,
        error: undefined,
        metadata,
      });
      this.diagnostics.info(
        `Completed operation: ${operation}`,
        createLogContext({ operation, metadata }, durationMs),
      );
    };
  }

  startOperationAsync(
    operation: string,
    metadata?: Record<string, unknown>,
  ): {
    end: (success?: boolean | undefined, error?: Error | undefined) => void;
  } {
    const startTime = Date.now();
    this.diagnostics.debug(
      `Starting async operation: ${operation}`,
      createLogContext({ operation, metadata }),
    );

    return {
      end: (success = true, error?: Error) => {
        const endTime = Date.now();
        const durationMs = endTime - startTime;
        this.metrics.push({
          operation,
          startTime,
          endTime,
          durationMs,
          success,
          error,
          metadata,
        });
        const logContext = createLogContext({ operation, metadata }, durationMs);
        if (success) {
          this.diagnostics.info(`Completed async operation: ${operation}`, logContext);
        } else {
          this.diagnostics.error(`Failed async operation: ${operation}`, {
            ...logContext,
            cause: error,
          });
        }
      },
    };
  }

  getMetrics(): OperationMetrics[] {
    return [...this.metrics];
  }

  clearMetrics(): void {
    this.metrics = [];
  }

  getSummary(): Record<string, { count: number; totalDurationMs: number; successRate: number }> {
    const summary: Record<string, { count: number; totalDurationMs: number; successRate: number }> =
      {};
    for (const metric of this.metrics) {
      const op = metric.operation;
      if (!summary[op]) {
        summary[op] = { count: 0, totalDurationMs: 0, successRate: 0 };
      }
      const entry = summary[op];
      entry.count++;
      entry.totalDurationMs += metric.durationMs ?? 0;
      const currentSuccessRate = entry.successRate;
      const count = entry.count;
      if (metric.success === true) {
        entry.successRate = (currentSuccessRate * (count - 1) + 1) / count;
      } else if (metric.success === false) {
        entry.successRate = (currentSuccessRate * (count - 1)) / count;
      }
    }
    return summary;
  }
}
