// Qodex common error types and classification

export type ErrorCategory =
  | "registry"
  | "network"
  | "filesystem"
  | "package-manager"
  | "validation"
  | "configuration"
  | "execution"
  | "timeout"
  | "cancellation"
  | "permission"
  | "internal";

export type ErrorSeverity = "recoverable" | "fatal" | "transient";

export interface ErrorContext {
  operation?: string | undefined;
  packageManager?: string | undefined;
  registry?: string | undefined;
  path?: string | undefined;
  attempt?: number | undefined;
  maxAttempts?: number | undefined;
  cause?: Error | undefined;
  metadata?: Record<string, unknown> | undefined;
}

export class QodexError extends Error {
  public readonly category: ErrorCategory;
  public readonly severity: ErrorSeverity;
  public readonly code: string;
  public readonly context: ErrorContext;
  public readonly timestamp: string;
  public readonly isQodexError: true;

  constructor(
    message: string,
    category: ErrorCategory,
    severity: ErrorSeverity,
    code: string,
    context: ErrorContext = {},
  ) {
    super(message);
    this.name = "QodexError";
    this.category = category;
    this.severity = severity;
    this.code = code;
    this.context = context;
    this.timestamp = new Date().toISOString();
    this.isQodexError = true;

    if (context.cause instanceof Error) {
      this.stack = `${this.stack}\nCaused by: ${context.cause.stack}`;
    }
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      message: this.message,
      category: this.category,
      severity: this.severity,
      code: this.code,
      context: {
        ...this.context,
        cause: this.context.cause?.message,
      },
      timestamp: this.timestamp,
      stack: this.stack,
    };
  }
}

export function isQodexError(error: unknown): error is QodexError {
  return (
    error instanceof Error && "isQodexError" in error && (error as QodexError).isQodexError === true
  );
}

export function isErrorCategory(error: unknown, category: ErrorCategory): boolean {
  return isQodexError(error) && error.category === category;
}

export function isErrorSeverity(error: unknown, severity: ErrorSeverity): boolean {
  return isQodexError(error) && error.severity === severity;
}

export function createRegistryError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "registry", "transient", "REGISTRY_ERROR", context);
}

export function createNetworkError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "network", "transient", "NETWORK_ERROR", context);
}

export function createFilesystemError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "filesystem", "recoverable", "FILESYSTEM_ERROR", context);
}

export function createPackageManagerError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(
    message,
    "package-manager",
    "recoverable",
    "PACKAGE_MANAGER_ERROR",
    context,
  );
}

export function createValidationError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "validation", "fatal", "VALIDATION_ERROR", context);
}

export function createConfigurationError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "configuration", "fatal", "CONFIGURATION_ERROR", context);
}

export function createExecutionError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "execution", "recoverable", "EXECUTION_ERROR", context);
}

export function createTimeoutError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "timeout", "transient", "TIMEOUT_ERROR", context);
}

export function createCancellationError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "cancellation", "fatal", "CANCELLATION_ERROR", context);
}

export function createPermissionError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "permission", "fatal", "PERMISSION_ERROR", context);
}

export function createInternalError(message: string, context: ErrorContext = {}): QodexError {
  return new QodexError(message, "internal", "fatal", "INTERNAL_ERROR", context);
}

export function wrapError(
  error: unknown,
  category: ErrorCategory,
  severity: ErrorSeverity,
  code: string,
  context: ErrorContext = {},
): QodexError {
  if (isQodexError(error)) {
    return error;
  }
  const cause = error instanceof Error ? error : new Error(String(error));
  return new QodexError(cause.message, category, severity, code, {
    ...context,
    cause,
  });
}
