// Qodex Plugin & Adapter SDK - Manifest & Validation
// Stable extension contracts for third-party integrations

import { z } from "zod";

// ============================================================================
// Version & Compatibility
// ============================================================================

export const pluginSdkVersion = "1.0.0";

export interface VersionRange {
  min: string;
  max?: string;
  exclude?: string[];
}

export function satisfiesVersion(version: string, range: VersionRange): boolean {
  // Simplified semver check - in production use a proper semver library
  const vParts = version.split(".").map(Number);
  const vMajor = vParts[0] ?? 0;
  const vMinor = vParts[1] ?? 0;
  const vPatch = vParts[2] ?? 0;
  const minParts = range.min.split(".").map(Number);
  const minMajor = minParts[0] ?? 0;
  const minMinor = minParts[1] ?? 0;
  const minPatch = minParts[2] ?? 0;

  if (vMajor > minMajor) return true;
  if (vMajor < minMajor) return false;
  if (vMinor > minMinor) return true;
  if (vMinor < minMinor) return false;
  if (vPatch >= minPatch) return true;

  if (range.max) {
    const maxParts = range.max.split(".").map(Number);
    const maxMajor = maxParts[0] ?? 0;
    const maxMinor = maxParts[1] ?? 0;
    const maxPatch = maxParts[2] ?? 0;
    if (vMajor < maxMajor) return true;
    if (vMajor > maxMajor) return false;
    if (vMinor < maxMinor) return true;
    if (vMinor > maxMinor) return false;
    if (vPatch <= maxPatch) return true;
    return false;
  }

  return true;
}

// ============================================================================
// Extension Categories
// ============================================================================

export type ExtensionCategory =
  | "package-registry"
  | "package-manager"
  | "programming-language"
  | "framework"
  | "security-intelligence"
  | "ci-system"
  | "source-control"
  | "custom-policy"
  | "report-exporter"
  | "notification"
  | "custom";

export interface ExtensionCapability {
  category: ExtensionCategory;
  name: string;
  version: string;
  description: string;
  provides: string[];
  requires?: string[];
  configSchema?: Record<string, unknown>;
}

// ============================================================================
// Plugin Manifest
// ============================================================================

export const PluginManifestSchema = z.object({
  $schema: z.string().url().optional(),
  name: z
    .string()
    .min(1)
    .max(100)
    .regex(/^[a-z0-9-]+$/),
  version: z.string().regex(/^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/),
  description: z.string().min(1).max(500),
  author: z.string().min(1).max(100),
  license: z.string().min(1).max(50),
  homepage: z.string().url().optional(),
  repository: z.string().url().optional(),
  keywords: z.array(z.string()).max(20).optional(),
  qodex: z.object({
    minVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
    maxVersion: z
      .string()
      .regex(/^\d+\.\d+\.\d+$/)
      .optional(),
    pluginSdkVersion: z.string().regex(/^\d+\.\d+\.\d+$/),
  }),
  entryPoint: z.string().min(1),
  exports: z.array(z.string()).min(1),
  capabilities: z.array(
    z.object({
      category: z.enum([
        "package-registry",
        "package-manager",
        "programming-language",
        "framework",
        "security-intelligence",
        "ci-system",
        "source-control",
        "custom-policy",
        "report-exporter",
        "notification",
        "custom",
      ]),
      name: z.string().min(1),
      version: z.string().regex(/^\d+\.\d+\.\d+$/),
      description: z.string().default(""),
      provides: z.array(z.string()).min(1),
      requires: z.array(z.string()).optional(),
      configSchema: z.record(z.unknown()).optional(),
    }),
  ),
  permissions: z
    .object({
      filesystem: z
        .object({
          read: z.array(z.string()).optional(),
          write: z.array(z.string()).optional(),
        })
        .optional(),
      network: z
        .object({
          allowedHosts: z.array(z.string()).optional(),
          allowedPorts: z.array(z.number()).optional(),
        })
        .optional(),
      environment: z
        .object({
          allowedVars: z.array(z.string()).optional(),
        })
        .optional(),
      subprocess: z
        .object({
          allowedCommands: z.array(z.string()).optional(),
        })
        .optional(),
    })
    .optional(),
  configSchema: z.record(z.unknown()).optional(),
  dependencies: z.record(z.string()).optional(),
  peerDependencies: z.record(z.string()).optional(),
});

export type PluginManifest = z.infer<typeof PluginManifestSchema>;

export type PluginPermissions = z.infer<typeof PluginManifestSchema.shape.permissions>;

export interface ValidatedPluginPermissions {
  filesystem: { read: string[]; write: string[] };
  network: { allowedHosts: string[]; allowedPorts: number[] };
  environment: { allowedVars: string[] };
  subprocess: { allowedCommands: string[] };
}

// ============================================================================
// Manifest Validation
// ============================================================================

export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
  warnings: ValidationWarning[];
}

export interface ValidationError {
  path: string;
  message: string;
  code: string;
}

export interface ValidationWarning {
  path: string;
  message: string;
  code: string;
}

export function validateManifest(manifest: unknown): ValidationResult {
  const errors: ValidationError[] = [];
  const warnings: ValidationWarning[] = [];

  const result = PluginManifestSchema.safeParse(manifest);

  if (!result.success) {
    for (const issue of result.error.issues) {
      errors.push({
        path: issue.path.join("."),
        message: issue.message,
        code: issue.code,
      });
    }
    return { valid: false, errors, warnings };
  }

  const parsed = result.data;

  // Additional semantic validation
  if (
    parsed.qodex.maxVersion &&
    !satisfiesVersion(parsed.qodex.maxVersion, { min: parsed.qodex.minVersion })
  ) {
    warnings.push({
      path: "qodex.maxVersion",
      message: "maxVersion should be >= minVersion",
      code: "VERSION_RANGE_INVALID",
    });
  }

  // Check for duplicate capability names
  const capabilityNames = new Set<string>();
  for (const cap of parsed.capabilities) {
    const key = `${cap.category}:${cap.name}`;
    if (capabilityNames.has(key)) {
      errors.push({
        path: "capabilities",
        message: `Duplicate capability: ${key}`,
        code: "DUPLICATE_CAPABILITY",
      });
    }
    capabilityNames.add(key);
  }

  // Validate entry point exists in exports
  if (!parsed.exports.includes(parsed.entryPoint)) {
    warnings.push({
      path: "entryPoint",
      message: "Entry point not listed in exports",
      code: "ENTRY_POINT_NOT_EXPORTED",
    });
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
  };
}

// ============================================================================
// Plugin Configuration
// ============================================================================

export interface PluginConfig {
  [key: string]: unknown;
}

export interface ValidatedPluginConfig<T extends PluginConfig = PluginConfig> {
  config: T;
  warnings: ValidationWarning[];
}

export function validatePluginConfig<T extends PluginConfig>(
  config: unknown,
  schema?: z.ZodSchema<T>,
): ValidatedPluginConfig<T> {
  const warnings: ValidationWarning[] = [];

  if (!schema) {
    return { config: config as T, warnings };
  }

  const result = schema.safeParse(config);
  if (!result.success) {
    for (const issue of result.error.issues) {
      warnings.push({
        path: issue.path.join("."),
        message: issue.message,
        code: issue.code,
      });
    }
    return { config: config as T, warnings };
  }

  return { config: result.data, warnings };
}
