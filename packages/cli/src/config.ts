import type { RiskPolicy } from "@qodex/risk";
import type { UpdateStrategy } from "@qodex/updates";
import type { OutputFormat } from "./output";

export interface QodexConfig {
  cli?: CliConfig;
  scan?: ScanConfig;
  risk?: RiskConfig;
  update?: UpdateConfig;
  policy?: PolicyConfig;
  registry?: RegistryConfig;
}

export interface CliConfig {
  format?: OutputFormat;
  progress?: boolean;
  offline?: boolean;
  verbose?: boolean;
}

export interface ScanConfig {
  workspacePatterns?: string[];
  includeDevDependencies?: boolean;
  includeOptionalDependencies?: boolean;
}

export interface RiskConfig {
  policies?: RiskPolicy[];
  cacheDir?: string;
  cacheTtlHours?: number;
  advisoryProviders?: string[];
}

export interface UpdateConfig {
  strategy?: UpdateStrategy;
  includePrereleases?: boolean;
  excludeDeprecated?: boolean;
  excludePackages?: string[];
  targetPackage?: string;
  targetVersion?: string;
  dryRun?: boolean;
}

export interface PolicyConfig {
  policiesFile?: string;
  failOnWarn?: boolean;
  failOnReviewRequired?: boolean;
}

export interface RegistryConfig {
  timeout?: number;
  retries?: number;
  cacheDir?: string;
  cacheTtlHours?: number;
}

const defaultConfig: QodexConfig = {
  cli: {
    format: "markdown",
    progress: true,
    offline: false,
  },
  scan: {
    includeDevDependencies: true,
    includeOptionalDependencies: true,
  },
  risk: {
    cacheTtlHours: 24,
  },
  update: {
    strategy: "patch",
    includePrereleases: false,
    excludeDeprecated: true,
    excludePackages: [],
    dryRun: true,
  },
  policy: {
    failOnWarn: false,
    failOnReviewRequired: true,
  },
  registry: {
    timeout: 10000,
    retries: 3,
    cacheTtlHours: 24,
  },
};

export { defaultConfig };

const DANGEROUS_KEYS = ["__proto__", "constructor", "prototype"];

function sanitizeObject(obj: unknown): unknown {
  if (obj === null || typeof obj !== "object") {
    return obj;
  }

  if (Array.isArray(obj)) {
    return obj.map(sanitizeObject);
  }

  const sanitized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (DANGEROUS_KEYS.includes(key)) {
      continue;
    }
    sanitized[key] = sanitizeObject(value);
  }
  return sanitized;
}

function validateConfigSchema(config: unknown): config is QodexConfig {
  if (config === null || typeof config !== "object") {
    return false;
  }

  const obj = config as Record<string, unknown>;
  const allowedKeys = [
    "cli",
    "scan",
    "risk",
    "update",
    "policy",
    "registry",
  ];

  for (const key of Object.keys(obj)) {
    if (!allowedKeys.includes(key)) {
      return false;
    }
  }

  return true;
}

async function findConfigFile(startPath: string): Promise<string | undefined> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  let currentDir = startPath;
  const root = path.parse(currentDir).root;

  while (currentDir !== root) {
    const configPath = path.join(currentDir, "qodex.config.json");
    try {
      await fs.access(configPath);
      return configPath;
    } catch {
      currentDir = path.dirname(currentDir);
    }
  }

  return undefined;
}

export async function loadConfig(startPath: string = process.cwd()): Promise<QodexConfig> {
  const configPath = await findConfigFile(startPath);

  if (!configPath) {
    return defaultConfig;
  }

  try {
    const fs = await import("node:fs/promises");
    const content = await fs.readFile(configPath, "utf-8");
    const userConfig = JSON.parse(content);

    // Sanitize dangerous keys
    const sanitizedConfig = sanitizeObject(userConfig);

    // Validate schema
    if (!validateConfigSchema(sanitizedConfig)) {
      throw new Error("Invalid qodex.config.json schema");
    }

    return mergeConfig(defaultConfig, sanitizedConfig as QodexConfig);
  } catch (error) {
    if (error instanceof Error && error.message.includes("schema")) {
      throw error;
    }
    throw new Error(`Failed to load config from ${configPath}: ${error}`);
  }
}

function mergeConfig(defaultConfig: QodexConfig, userConfig: QodexConfig): QodexConfig {
  return {
    cli: { ...defaultConfig.cli, ...userConfig.cli },
    scan: { ...defaultConfig.scan, ...userConfig.scan },
    risk: { ...defaultConfig.risk, ...userConfig.risk },
    update: { ...defaultConfig.update, ...userConfig.update },
    policy: { ...defaultConfig.policy, ...userConfig.policy },
    registry: { ...defaultConfig.registry, ...userConfig.registry },
  };
}

export { mergeConfig };

export function getConfigValue<T>(config: QodexConfig, path: string, fallback: T): T {
  const keys = path.split(".");
  let current: unknown = config;

  for (const key of keys) {
    if (current && typeof current === "object" && key in current) {
      current = (current as Record<string, unknown>)[key];
    } else {
      return fallback;
    }
  }

  return current as T;
}
