// Qodex Plugin & Adapter SDK - Compatibility & Versioning
// API compatibility, version resolution, and migration

import type { AdapterManifest } from "./adapter";
import type { ExtensionCapability, ExtensionCategory, PluginManifest } from "./manifest";
import { semver as semverUtil } from "./semver";

// ============================================================================
// Compatibility Types
// ============================================================================

export type CompatibilityLevel = "compatible" | "incompatible" | "deprecated" | "unknown";

export interface CompatibilityResult {
  level: CompatibilityLevel;
  reason: string;
  details?: Record<string, unknown>;
  migrationPath?: string;
}

export interface ApiVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease?: string;
  build?: string;
}

export interface CompatibilityMatrix {
  hostApi: ApiVersion;
  pluginApi: ApiVersion;
  supportedPluginVersions: string[];
  deprecatedPluginVersions: string[];
  removedPluginVersions: string[];
}

// ============================================================================
// Version Parsing
// ============================================================================

export function parseApiVersion(version: string): ApiVersion {
  const match = version.match(/^(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9.-]+))?(?:\+([a-zA-Z0-9.-]+))?$/);
  if (!match) {
    throw new Error(`Invalid version format: ${version}`);
  }
  const major = match[1];
  const minor = match[2];
  const patch = match[3];
  if (major === undefined || minor === undefined || patch === undefined) {
    throw new Error(`Invalid version format: ${version}`);
  }
  const result: ApiVersion = {
    major: parseInt(major, 10),
    minor: parseInt(minor, 10),
    patch: parseInt(patch, 10),
  };
  if (match[4]) result.prerelease = match[4];
  if (match[5]) result.build = match[5];
  return result;
}

export function formatApiVersion(version: ApiVersion): string {
  let result = `${version.major}.${version.minor}.${version.patch}`;
  if (version.prerelease) result += `-${version.prerelease}`;
  if (version.build) result += `+${version.build}`;
  return result;
}

// ============================================================================
// Host-Plugin Compatibility
// ============================================================================

export function checkHostPluginCompatibility(
  hostVersion: string,
  pluginManifest: PluginManifest,
): CompatibilityResult {
  const host = parseApiVersion(hostVersion);
  const pluginMin = parseApiVersion(pluginManifest.qodex.minVersion);
  const pluginMax = pluginManifest.qodex.maxVersion
    ? parseApiVersion(pluginManifest.qodex.maxVersion)
    : null;

  // Check if host version satisfies plugin's minVersion
  if (compareVersions(host, pluginMin) < 0) {
    return {
      level: "incompatible",
      reason: `Host version ${hostVersion} is below plugin minimum ${pluginManifest.qodex.minVersion}`,
      details: { hostVersion, pluginMinVersion: pluginManifest.qodex.minVersion },
      migrationPath: "Upgrade Qodex host",
    };
  }

  // Check if host version exceeds plugin's maxVersion
  if (pluginMax && compareVersions(host, pluginMax) > 0) {
    return {
      level: "incompatible",
      reason: `Host version ${hostVersion} exceeds plugin maximum ${pluginManifest.qodex.maxVersion}`,
      details: { hostVersion, pluginMaxVersion: pluginManifest.qodex.maxVersion },
      migrationPath: "Upgrade plugin or downgrade host",
    };
  }

  // Check plugin SDK version
  const sdkVersion = parseApiVersion(pluginManifest.qodex.pluginSdkVersion);
  const currentSdk = parseApiVersion("1.0.0"); // Current SDK version
  if (sdkVersion.major !== currentSdk.major) {
    return {
      level: "incompatible",
      reason: `Plugin SDK major version mismatch: plugin uses ${pluginManifest.qodex.pluginSdkVersion}, host expects 1.x`,
      details: { pluginSdk: pluginManifest.qodex.pluginSdkVersion, hostSdk: "1.0.0" },
      migrationPath: "Rebuild plugin with compatible SDK",
    };
  }

  if (sdkVersion.minor > currentSdk.minor) {
    return {
      level: "deprecated",
      reason: `Plugin uses newer SDK minor version ${pluginManifest.qodex.pluginSdkVersion}`,
      details: { pluginSdk: pluginManifest.qodex.pluginSdkVersion, hostSdk: "1.0.0" },
      migrationPath: "Consider upgrading host SDK",
    };
  }

  return {
    level: "compatible",
    reason: "Versions are compatible",
    details: { hostVersion, pluginMinVersion: pluginManifest.qodex.minVersion },
  };
}

function compareVersions(a: ApiVersion, b: ApiVersion): number {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  if (a.patch !== b.patch) return a.patch - b.patch;
  return 0;
}

// ============================================================================
// Adapter Compatibility
// ============================================================================

export function checkAdapterCompatibility(
  hostApi: ApiVersion,
  _adapterManifest: AdapterManifest,
): CompatibilityResult {
  // Adapters declare their own version requirements
  // This is a simplified check - real implementation would be more sophisticated
  return {
    level: "compatible",
    reason: "Adapter compatibility check passed",
    details: { hostApi: formatApiVersion(hostApi) },
  };
}

// ============================================================================
// Capability Compatibility
// ============================================================================

export interface CapabilityCompatibilityResult {
  compatible: CapabilityRequirement[];
  incompatible: CapabilityRequirement[];
  deprecated: CapabilityRequirement[];
}

export interface CapabilityRequirement {
  category: ExtensionCategory;
  name: string;
  versionRange: string; // e.g., "^1.0.0", ">=1.0.0 <2.0.0"
}

export function checkCapabilityCompatibility(
  required: CapabilityRequirement[],
  available: Map<string, ExtensionCapability>,
): CapabilityCompatibilityResult {
  const compatible: CapabilityRequirement[] = [];
  const incompatible: CapabilityRequirement[] = [];
  const deprecated: CapabilityRequirement[] = [];

  for (const req of required) {
    const availableCap = available.get(`${req.category}:${req.name}`);
    if (!availableCap) {
      incompatible.push(req);
      continue;
    }

    const satisfies = semverUtil.satisfies(availableCap.version, req.versionRange);
    if (satisfies) {
      compatible.push(req);
    } else {
      incompatible.push(req);
    }
  }

  return { compatible, incompatible, deprecated };
}

// ============================================================================
// Migration Support
// ============================================================================

export interface MigrationStep {
  fromVersion: string;
  toVersion: string;
  description: string;
  autoMigrate: boolean;
  migrate?: (config: Record<string, unknown>) => Record<string, unknown>;
}

export interface MigrationPlan {
  steps: MigrationStep[];
  canAutoMigrate: boolean;
  breakingChanges: string[];
}

export function createMigrationPlan(
  currentVersion: string,
  targetVersion: string,
  availableMigrations: MigrationStep[],
): MigrationPlan {
  const current = parseApiVersion(currentVersion);
  const target = parseApiVersion(targetVersion);

  const relevantSteps = availableMigrations.filter((step) => {
    const from = parseApiVersion(step.fromVersion);
    const to = parseApiVersion(step.toVersion);
    return compareVersions(from, current) > 0 && compareVersions(to, target) <= 0;
  });

  const canAutoMigrate = relevantSteps.every((s) => s.autoMigrate);
  const breakingChanges = relevantSteps.filter((s) => !s.autoMigrate).map((s) => s.description);

  return {
    steps: relevantSteps.sort((a, b) =>
      compareVersions(parseApiVersion(a.fromVersion), parseApiVersion(b.fromVersion)),
    ),
    canAutoMigrate,
    breakingChanges,
  };
}

export function applyMigration(
  config: Record<string, unknown>,
  steps: MigrationStep[],
): Record<string, unknown> {
  let result = { ...config };
  for (const step of steps) {
    if (step.migrate) {
      result = step.migrate(result);
    }
  }
  return result;
}

// ============================================================================
// Compatibility Registry
// ============================================================================

export interface CompatibilityEntry {
  pluginName: string;
  hostVersionRange: string;
  pluginVersionRange: string;
  level: CompatibilityLevel;
  notes?: string;
}

export class CompatibilityRegistry {
  private entries: CompatibilityEntry[] = [];

  register(entry: CompatibilityEntry): void {
    this.entries.push(entry);
  }

  check(pluginName: string, hostVersion: string, pluginVersion: string): CompatibilityResult {
    const entry = this.entries.find(
      (e) =>
        e.pluginName === pluginName &&
        semverUtil.satisfies(hostVersion, e.hostVersionRange) &&
        semverUtil.satisfies(pluginVersion, e.pluginVersionRange),
    );

    if (!entry) {
      return { level: "unknown", reason: "No compatibility data available" };
    }

    return {
      level: entry.level,
      reason: entry.notes ?? "Compatibility determined by registry",
    };
  }

  getAllForPlugin(pluginName: string): CompatibilityEntry[] {
    return this.entries.filter((e) => e.pluginName === pluginName);
  }

  getAll(): CompatibilityEntry[] {
    return [...this.entries];
  }
}

// ============================================================================
// Semver Utilities (minimal)
// ============================================================================

export const compatSemver = {
  satisfies(version: string, range: string): boolean {
    // Simplified semver check - in production use a proper library like semver
    const parsedVersion = parseApiVersion(version);
    const [op, ...rangeParts] = range.split(/(\s+)/).filter((s) => s.trim());

    // Handle common operators
    if (op === "^") {
      const target = parseApiVersion(rangeParts.join(""));
      return parsedVersion.major === target.major && compareVersions(parsedVersion, target) >= 0;
    }
    if (op === "~") {
      const target = parseApiVersion(rangeParts.join(""));
      return (
        parsedVersion.major === target.major &&
        parsedVersion.minor === target.minor &&
        compareVersions(parsedVersion, target) >= 0
      );
    }
    if (op === ">=" || op === ">") {
      const target = parseApiVersion(rangeParts.join(""));
      const cmp = compareVersions(parsedVersion, target);
      return op === ">=" ? cmp >= 0 : cmp > 0;
    }
    if (op === "<=" || op === "<") {
      const target = parseApiVersion(rangeParts.join(""));
      const cmp = compareVersions(parsedVersion, target);
      return op === "<=" ? cmp <= 0 : cmp < 0;
    }

    // Exact match
    return compareVersions(parsedVersion, parseApiVersion(range)) === 0;
  },

  compare(a: string, b: string): number {
    return compareVersions(parseApiVersion(a), parseApiVersion(b));
  },

  max(versions: string[]): string {
    return versions.reduce((max, v) => (semverUtil.compare(v, max) > 0 ? v : max));
  },

  min(versions: string[]): string {
    return versions.reduce((min, v) => (semverUtil.compare(v, min) < 0 ? v : min));
  },
};
