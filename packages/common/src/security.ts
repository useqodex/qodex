export interface SecurityIssue {
  type: "secret" | "path-traversal" | "injection" | "unsafe-permission" | "credential-leak";
  severity: "critical" | "high" | "medium" | "low";
  message: string;
  location?: string;
  context?: Record<string, unknown>;
}

export interface SecurityScanOptions {
  /** Patterns to detect as secrets */
  secretPatterns?: RegExp[];
  /** Paths that should never be accessed */
  forbiddenPaths?: string[];
  /** Commands that should never be executed */
  forbiddenCommands?: string[];
  /** Maximum file size to scan (bytes) */
  maxFileSize?: number;
}

/**
 * Default secret detection patterns.
 */
export const DEFAULT_SECRET_PATTERNS: RegExp[] = [
  // AWS
  /AKIA[0-9A-Z]{16}/,
  /aws_access_key_id\s*[=:]\s*[A-Z0-9]{20}/i,
  /aws_secret_access_key\s*[=:]\s*[A-Za-z0-9/+=]{40}/i,
  // GitHub
  /gh[pousr]_[A-Za-z0-9_]{36,}/,
  /github_pat_[A-Za-z0-9_]{82}/,
  // Generic
  /api[_-]?key\s*[=:]\s*["']?[A-Za-z0-9_-]{20,}["']?/i,
  /secret[_-]?key\s*[=:]\s*["']?[A-Za-z0-9_-]{20,}["']?/i,
  /access[_-]?token\s*[=:]\s*["']?[A-Za-z0-9_-]{20,}["']?/i,
  // Private keys
  /-----BEGIN (RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/,
  // Database URLs
  /(mongodb|postgres|mysql|redis):\/\/[^:]+:[^@]+@/i,
];

/**
 * Default forbidden paths.
 */
export const DEFAULT_FORBIDDEN_PATHS: string[] = [
  "/etc/passwd",
  "/etc/shadow",
  "/etc/sudoers",
  "/.ssh/id_rsa",
  "/.ssh/id_ed25519",
  "/.aws/credentials",
  "/.docker/config.json",
  "/.npmrc",
  "/.env",
];

/**
 * Default forbidden commands.
 */
export const DEFAULT_FORBIDDEN_COMMANDS: string[] = [
  "rm -rf /",
  "dd if=/dev/zero",
  "mkfs",
  "fdisk",
  "chmod 777",
  "chown root",
  "sudo su",
  "passwd",
];

/**
 * Scans content for potential secrets.
 */
export function scanForSecrets(
  content: string,
  patterns: RegExp[] = DEFAULT_SECRET_PATTERNS,
): SecurityIssue[] {
  const issues: SecurityIssue[] = [];

  for (const pattern of patterns) {
    let match: RegExpExecArray | null;
    // Create a new regex with global flag for iteration
    const globalPattern = new RegExp(
      pattern.source,
      pattern.flags + (pattern.flags.includes("g") ? "" : "g"),
    );
    while (true) {
      match = globalPattern.exec(content);
      if (match === null) break;
      issues.push({
        type: "secret",
        severity: "critical",
        message: `Potential secret detected: ${match[0].slice(0, 50)}...`,
        context: { pattern: pattern.source, match: match[0] },
      });
      if (!globalPattern.global) break;
    }
  }

  return issues;
}

/**
 * Validates that a path is safe (no traversal, not forbidden).
 */
export function validateSecurePath(
  path: string,
  baseDir: string,
  forbiddenPaths: string[] = DEFAULT_FORBIDDEN_PATHS,
): { safe: boolean; issues: SecurityIssue[] } {
  const issues: SecurityIssue[] = [];

  // Resolve to absolute path
  const resolved = new URL(`file://${path}`).pathname;
  const resolvedBase = new URL(`file://${baseDir}`).pathname;

  // Check path traversal
  if (!resolved.startsWith(resolvedBase)) {
    issues.push({
      type: "path-traversal",
      severity: "critical",
      message: `Path traversal attempt: ${path} resolves outside base directory`,
      location: path,
      context: { resolved, base: resolvedBase },
    });
  }

  // Check forbidden paths
  for (const forbidden of forbiddenPaths) {
    if (resolved.includes(forbidden) || resolved.endsWith(forbidden)) {
      issues.push({
        type: "path-traversal",
        severity: "high",
        message: `Access to forbidden path: ${forbidden}`,
        location: path,
        context: { forbidden },
      });
    }
  }

  return { safe: issues.length === 0, issues };
}

/**
 * Validates command arguments for injection attempts.
 */
export function validateCommandArgs(
  args: string[],
  forbiddenCommands: string[] = DEFAULT_FORBIDDEN_COMMANDS,
): { safe: boolean; issues: SecurityIssue[] } {
  const issues: SecurityIssue[] = [];

  const commandString = args.join(" ");

  for (const forbidden of forbiddenCommands) {
    if (commandString.toLowerCase().includes(forbidden.toLowerCase())) {
      issues.push({
        type: "injection",
        severity: "critical",
        message: `Forbidden command pattern detected: ${forbidden}`,
        context: { command: commandString, forbidden },
      });
    }
  }

  // Check for shell injection patterns
  const injectionPatterns = [/;.*rm\s+-rf/, /\|\s*sh/, /\$\{/, /`.*`/, /\$\s*\(/, />\s*\/dev\//];

  for (const pattern of injectionPatterns) {
    if (pattern.test(commandString)) {
      issues.push({
        type: "injection",
        severity: "high",
        message: `Potential shell injection: ${pattern.source}`,
        context: { command: commandString, pattern: pattern.source },
      });
    }
  }

  return { safe: issues.length === 0, issues };
}

/**
 * Sanitizes diagnostics output to prevent secret leakage.
 */
export function sanitizeDiagnostics(
  message: string,
  context?: Record<string, unknown>,
  secretPatterns: RegExp[] = DEFAULT_SECRET_PATTERNS,
): { message: string; context?: Record<string, unknown> } {
  let sanitizedMessage = message;
  const sanitizedContext = context ? { ...context } : undefined;

  // Redact secrets in message
  for (const pattern of secretPatterns) {
    const globalPattern = new RegExp(
      pattern.source,
      pattern.flags + (pattern.flags.includes("g") ? "" : "g"),
    );
    sanitizedMessage = sanitizedMessage.replace(globalPattern, "[REDACTED]");
  }

  // Redact secrets in context
  if (sanitizedContext) {
    for (const key of Object.keys(sanitizedContext)) {
      const value = sanitizedContext[key];
      if (typeof value === "string") {
        for (const pattern of secretPatterns) {
          const globalPattern = new RegExp(
            pattern.source,
            pattern.flags + (pattern.flags.includes("g") ? "" : "g"),
          );
          if (globalPattern.test(value)) {
            sanitizedContext[key] = "[REDACTED]";
            break;
          }
        }
      }
    }
  }

  return sanitizedContext !== undefined
    ? { message: sanitizedMessage, context: sanitizedContext }
    : { message: sanitizedMessage };
}

/**
 * Reviews file/directory permissions for security issues.
 */
export function reviewPermissions(path: string, mode: number): SecurityIssue[] {
  const issues: SecurityIssue[] = [];

  // World-writable
  if (mode & 0o002) {
    issues.push({
      type: "unsafe-permission",
      severity: "high",
      message: "File/directory is world-writable",
      location: path,
      context: { mode: mode.toString(8) },
    });
  }

  // World-readable private keys
  if (mode & 0o004 && /\.(pem|key|p12|pfx)$/i.test(path)) {
    issues.push({
      type: "unsafe-permission",
      severity: "critical",
      message: "Private key file is world-readable",
      location: path,
      context: { mode: mode.toString(8) },
    });
  }

  // Setuid/setgid
  if (mode & 0o4000) {
    issues.push({
      type: "unsafe-permission",
      severity: "high",
      message: "File has setuid bit set",
      location: path,
      context: { mode: mode.toString(8) },
    });
  }
  if (mode & 0o2000) {
    issues.push({
      type: "unsafe-permission",
      severity: "high",
      message: "File has setgid bit set",
      location: path,
      context: { mode: mode.toString(8) },
    });
  }

  return issues;
}

/**
 * Comprehensive security scan for a repository.
 */
export async function scanRepositorySecurity(
  _rootPath: string,
  _options: SecurityScanOptions = {},
): Promise<SecurityIssue[]> {
  const issues: SecurityIssue[] = [];

  // This is a placeholder - real implementation would walk the filesystem
  // For now, we export the utilities above for use in other packages

  return issues;
}

/**
 * Validates GitHub token permissions.
 */
export function validateGitHubPermissions(
  permissions: Record<string, string>,
  required: Record<string, "read" | "write" | "admin">,
): { valid: boolean; issues: SecurityIssue[] } {
  const issues: SecurityIssue[] = [];

  for (const [key, requiredLevel] of Object.entries(required)) {
    const actual = permissions[key];
    if (!actual) {
      issues.push({
        type: "unsafe-permission",
        severity: "medium",
        message: `Missing required permission: ${key}`,
        context: { required: requiredLevel },
      });
    } else {
      const levels = { read: 1, write: 2, admin: 3 };
      if (levels[actual as keyof typeof levels] < levels[requiredLevel]) {
        issues.push({
          type: "unsafe-permission",
          severity: "high",
          message: `Insufficient permission for ${key}: required ${requiredLevel}, got ${actual}`,
          context: { required: requiredLevel, actual },
        });
      }
    }
  }

  return { valid: issues.length === 0, issues };
}
