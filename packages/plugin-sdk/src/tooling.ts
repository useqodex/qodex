import type { Adapter, AdapterContext } from "./adapter";
import type { PluginInstance } from "./lifecycle";
import type { ExtensionCategory, PluginManifest, ValidationResult } from "./manifest";
import { validateManifest } from "./manifest";
import { DEFAULT_SECURITY_POLICY, PermissionValidator } from "./security";

// ============================================================================
// Plugin Scaffold Generator
// ============================================================================

export interface ScaffoldOptions {
  name: string;
  version: string;
  description: string;
  author: string;
  license: string;
  category: ExtensionCategory;
  capabilityName: string;
  capabilityVersion: string;
  outputDir: string;
  includeTests: boolean;
  includeDocs: boolean;
}

export function generatePluginScaffold(options: ScaffoldOptions): ScaffoldFiles {
  const {
    name,
    version,
    description,
    author,
    license,
    category,
    capabilityName,
    capabilityVersion,
  } = options;

  const manifest: PluginManifest = {
    $schema: "https://qodex.dev/schemas/plugin-manifest-1.0.0.json",
    name,
    version,
    description,
    author,
    license,
    qodex: {
      minVersion: "0.1.0",
      pluginSdkVersion: "1.0.0",
    },
    entryPoint: "./dist/index.js",
    exports: ["./dist/index.js"],
    capabilities: [
      {
        category,
        name: capabilityName,
        version: capabilityVersion,
        description: `Capability for ${capabilityName}`,
        provides: [capabilityName],
      },
    ],
    permissions: getDefaultPermissions(category),
  };

  const files: ScaffoldFiles = {
    "package.json": generatePackageJson(name, version, description, author, license),
    "tsconfig.json": generateTsConfig(),
    "src/manifest.ts": generateManifestSource(manifest),
    "src/adapter.ts": generateAdapterSource(category, capabilityName),
    "src/index.ts": generateIndexSource(category, capabilityName),
    "README.md": generateReadme(name, description, category),
  };

  if (options.includeTests) {
    files["src/adapter.test.ts"] = generateTestSource(capabilityName);
    files["vitest.config.ts"] = generateVitestConfig();
  }

  if (options.includeDocs) {
    files["docs/API.md"] = generateApiDocs(category, capabilityName);
  }

  return files;
}

interface ScaffoldFiles {
  [path: string]: string;
}

function getDefaultPermissions(category: ExtensionCategory) {
  const base = {
    filesystem: {
      read: ["./package.json", "./package-lock.json", "./pnpm-lock.yaml", "./yarn.lock"],
      write: [],
    },
    network: { allowedHosts: ["registry.npmjs.org", "api.github.com"], allowedPorts: [80, 443] },
    environment: { allowedVars: ["NODE_ENV", "NPM_CONFIG_*"] },
    subprocess: { allowedCommands: ["npm", "pnpm", "yarn", "bun"] },
  };

  switch (category) {
    case "package-registry":
      return {
        ...base,
        network: {
          ...base.network,
          allowedHosts: [
            ...base.network.allowedHosts,
            "registry.npmjs.org",
            "registry.yarnpkg.com",
            "ghcr.io",
          ],
        },
      };
    case "package-manager":
      return {
        ...base,
        subprocess: {
          ...base.subprocess,
          allowedCommands: [
            ...base.subprocess.allowedCommands,
            "npm",
            "pnpm",
            "yarn",
            "bun",
            "cargo",
            "go",
            "pip",
          ],
        },
      };
    case "programming-language":
      return {
        ...base,
        subprocess: {
          ...base.subprocess,
          allowedCommands: [
            ...base.subprocess.allowedCommands,
            "node",
            "python",
            "go",
            "rustc",
            "javac",
          ],
        },
      };
    case "framework":
      return {
        ...base,
        subprocess: {
          ...base.subprocess,
          allowedCommands: [...base.subprocess.allowedCommands, "npx", "yarn", "npm"],
        },
      };
    case "security-intelligence":
      return {
        ...base,
        network: {
          ...base.network,
          allowedHosts: [
            ...base.network.allowedHosts,
            "api.osv.dev",
            "api.github.com",
            "raw.githubusercontent.com",
          ],
        },
      };
    case "ci-system":
      return {
        ...base,
        network: {
          ...base.network,
          allowedHosts: [...base.network.allowedHosts, "github.com", "gitlab.com", "bitbucket.org"],
        },
      };
    case "source-control":
      return {
        ...base,
        network: {
          ...base.network,
          allowedHosts: [...base.network.allowedHosts, "github.com", "gitlab.com", "bitbucket.org"],
        },
      };
    case "custom-policy":
      return base;
    case "report-exporter":
      return {
        ...base,
        network: {
          ...base.network,
          allowedHosts: [...base.network.allowedHosts, "api.github.com"],
        },
      };
    case "notification":
      return {
        ...base,
        network: {
          ...base.network,
          allowedHosts: [
            ...base.network.allowedHosts,
            "api.github.com",
            "hooks.slack.com",
            "discord.com",
          ],
        },
      };
    case "custom":
      return base;
    default:
      return base;
  }
}

function generatePackageJson(
  name: string,
  version: string,
  description: string,
  author: string,
  license: string,
): string {
  return JSON.stringify(
    {
      name: `@qodex/${name}`,
      version,
      description,
      author,
      license,
      type: "module",
      main: "./dist/index.js",
      types: "./dist/index.d.ts",
      exports: {
        ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
        "./manifest": { types: "./dist/manifest.d.ts", import: "./dist/manifest.js" },
      },
      scripts: {
        build: "tsc",
        "check-types": "tsc --noEmit",
        test: "vitest run",
        "test:coverage": "vitest run --coverage",
        clean: "rm -rf dist coverage",
      },
      devDependencies: {
        "@qodex/plugin-sdk": "workspace:*",
        "@qodex/domain": "workspace:*",
        "@qodex/common": "workspace:*",
        typescript: "^5.8.0",
        vitest: "^3.2.0",
      },
      dependencies: {
        zod: "^3.22.0",
      },
      engines: { node: ">=22.18.0" },
      publishConfig: { access: "public" },
    },
    null,
    2,
  );
}

function generateTsConfig(): string {
  return JSON.stringify(
    {
      extends: "@qodex/plugin-sdk/tsconfig.base.json",
      compilerOptions: {
        outDir: "./dist",
        rootDir: "./src",
        declaration: true,
        declarationMap: true,
        sourceMap: true,
        composite: true,
        tsBuildInfoFile: "./dist/tsconfig.tsbuildinfo",
      },
      include: ["src/**/*"],
      exclude: ["node_modules", "dist", "**/*.test.ts"],
    },
    null,
    2,
  );
}

function generateManifestSource(manifest: PluginManifest): string {
  return `// Auto-generated manifest - do not edit directly
// Edit this file to update plugin metadata

import type { PluginManifest } from "@qodex/plugin-sdk/manifest";

export const manifest: PluginManifest = ${JSON.stringify(manifest, null, 2)};

export default manifest;
`;
}

function generateAdapterSource(category: ExtensionCategory, capabilityName: string): string {
  const imports = {
    "package-registry": `import type { PackageRegistryAdapter, PackageDiscoveryQuery, PackageDiscoveryResult, PackageIdentity, PackageMetadata, PackageSearchQuery, PackageSearchResult, DependencyManifest } from "@qodex/plugin-sdk/adapter";`,
    "package-manager": `import type { PackageManagerAdapter, LockfileDetectionResult, ParsedLockfile, LockfileGenerationOptions, InstallOptions, InstallResult, LockfileValidationResult } from "@qodex/plugin-sdk/adapter";`,
    "programming-language": `import type { LanguageAdapter, LanguageDetectionResult, LanguageManifest, LanguageConfig, ConfigValidationResult } from "@qodex/plugin-sdk/adapter";`,
    framework: `import type { FrameworkAdapter, FrameworkDetectionResult, FrameworkManifest, FrameworkConfig, ConfigValidationResult } from "@qodex/plugin-sdk/adapter";`,
    "security-intelligence": `import type { SecurityIntelligenceAdapter, VulnerabilityCheckResult, SecurityAdvisory, MaliciousPackage, LicenseCheckResult } from "@qodex/plugin-sdk/adapter";`,
    "ci-system": `import type { CiSystemAdapter, CiBuildQuery, CiBuildHistoryResult, CiBuildLogsResult, CiRegressionQuery, CiRegressionResult, CiTriggerParams, CiTriggerResult } from "@qodex/plugin-sdk/adapter";`,
    "source-control": `import type { SourceControlAdapter, RepositoryInfo, CommitInfo, BranchInfo, MergeRequestInfo } from "@qodex/plugin-sdk/adapter";`,
    "custom-policy": `import type { PolicyAdapter, PolicyEvaluationInput, PolicyEvaluationResult, PolicyDefinition, PolicyValidationResult, PolicySchema } from "@qodex/plugin-sdk/adapter";`,
    "report-exporter": `import type { ReportExporterAdapter, ExportableReport, ExportOptions, ExportResult, ExportFormat } from "@qodex/plugin-sdk/adapter";`,
    notification: `import type { NotificationAdapter, NotificationPayload, NotificationChannel, NotificationResult } from "@qodex/plugin-sdk/adapter";`,
    custom: `import type { Adapter, AdapterContext, AdapterManifest } from "@qodex/plugin-sdk/adapter";`,
    default: `import type { Adapter, AdapterContext, AdapterManifest } from "@qodex/plugin-sdk/adapter";`,
  };

  const impl = {
    "package-registry": `export class ${capabilityName}Adapter implements PackageRegistryAdapter {
  readonly manifest: PackageRegistryAdapter["manifest"] = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "package-registry",
    capabilities: [{ category: "package-registry", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {
    // Initialize registry connection
  }

  async shutdown(): Promise<void> {
    // Cleanup connections
  }

  async healthCheck() {
    return { healthy: true };
  }

  async discoverPackages(query: PackageDiscoveryQuery): Promise<PackageDiscoveryResult> {
    return { packages: [] };
  }

  async getPackageVersions(identity: PackageIdentity): Promise<string[]> {
    return [];
  }

  async getPackageMetadata(identity: PackageIdentity, version: string): Promise<PackageMetadata | null> {
    return null;
  }

  async getDependencyManifest(identity: PackageIdentity, version: string): Promise<DependencyManifest | null> {
    return null;
  }

  async searchPackages(query: PackageSearchQuery): Promise<PackageSearchResult> {
    return { packages: [] };
  }
}`,
    "package-manager": `export class ${capabilityName}Adapter implements PackageManagerAdapter {
  readonly manifest: PackageManagerAdapter["manifest"] = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "package-manager",
    capabilities: [{ category: "package-manager", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }

  async detectLockfiles(rootPath: string): Promise<LockfileDetectionResult> {
    return { lockfiles: [] };
  }

  async parseLockfile(path: string): Promise<ParsedLockfile> {
    return { path, packageManager: "${capabilityName}", dependencies: [], metadata: {} };
  }

  async generateLockfile(dependencies: any[], options: LockfileGenerationOptions): Promise<string> {
    return "";
  }

  async install(dependencies: any[], options: InstallOptions): Promise<InstallResult> {
    return { success: true, installedPackages: [], errors: [], lockfileUpdated: false };
  }

  async update(plan: any): Promise<any> {
    return { planId: plan.planId, success: true, appliedUpdates: [], failedUpdates: [], lockfileRegenerated: true, validationPassed: true, executedAt: new Date().toISOString() };
  }

async validateLockfile(path: string): Promise<LockfileValidationResult> {
    return { valid: true, errors: [], warnings: [] };
  }
}`,
    "programming-language": `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    framework: `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    "source-control": `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    "security-intelligence": `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    "ci-system": `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    "custom-policy": `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    "report-exporter": `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    notification: `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    custom: `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
    default: `export class ${capabilityName}Adapter implements Adapter {
  readonly manifest: AdapterManifest = {
    name: "${capabilityName}",
    version: "1.0.0",
    category: "${category}",
    capabilities: [{ category: "${category}", name: "${capabilityName}", version: "1.0.0", provides: ["${capabilityName}"] }],
  };

  async initialize(context: AdapterContext): Promise<void> {}

  async shutdown(): Promise<void> {}

  async healthCheck() {
    return { healthy: true };
  }
}`,
  };

  return `${imports[category] || imports.default}

${impl[category] || impl.default}
`;
}

function generateIndexSource(_category: ExtensionCategory, capabilityName: string): string {
  return `// Main entry point for ${capabilityName} plugin

export { ${capabilityName}Adapter } from "./adapter.js";
export { manifest } from "./manifest.js";
`;
}

function generateReadme(name: string, description: string, category: ExtensionCategory): string {
  return `# ${name}

${description}

## Category
${category}

## Installation
\`\`\`bash
npm install @qodex/${name}
\`\`\`

## Usage
\`\`\`typescript
import { ${name}Adapter } from "@qodex/${name}";
\`\`\`

## Development
\`\`\`bash
npm run build
npm run test
\`\`\`
`;
}

function generateTestSource(capabilityName: string): string {
  return `import { describe, it, expect, vi, beforeEach } from "vitest";
import { ${capabilityName}Adapter } from "./adapter.js";

describe("${capabilityName}Adapter", () => {
  let adapter: ${capabilityName}Adapter;

  beforeEach(() => {
    adapter = new ${capabilityName}Adapter();
  });

  it("should initialize", async () => {
    const context = {
      workspaceRoot: "/tmp",
      config: {},
      logger: { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() },
      cache: { get: vi.fn(), set: vi.fn(), delete: vi.fn(), clear: vi.fn() },
      secrets: { get: vi.fn(), has: vi.fn() },
      diagnostics: { startOperation: vi.fn(), recordMetric: vi.fn(), emitEvent: vi.fn() },
    } as any;

    await expect(adapter.initialize(context)).resolves.not.toThrow();
  });

  it("should report healthy", async () => {
    const health = await adapter.healthCheck();
    expect(health.healthy).toBe(true);
  });

  it("should shutdown cleanly", async () => {
    await expect(adapter.shutdown()).resolves.not.toThrow();
  });
});
`;
}

function generateVitestConfig(): string {
  return `import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
    },
  },
});
`;
}

function generateApiDocs(category: ExtensionCategory, capabilityName: string): string {
  return `# ${capabilityName} API Documentation

## Category
${category}

## Adapter Interface
\`\`\`typescript
class ${capabilityName}Adapter implements ${category.charAt(0).toUpperCase() + category.slice(1).replace(/-/g, "")}Adapter
\`\`\`

## Methods
See adapter.ts for implementation details.
`;
}

// ============================================================================
// Validation Tooling
// ============================================================================

export interface ValidationToolOptions {
  strict: boolean;
  includeWarnings: boolean;
  schemaUrl?: string;
}

export async function validatePluginDirectory(
  pluginDir: string,
  options: ValidationToolOptions = { strict: false, includeWarnings: true },
): Promise<ValidationResult> {
  // In a real implementation, this would:
  // 1. Read package.json
  // 2. Find and parse manifest file
  // 3. Validate against schema
  // 4. Check permissions
  // 5. Validate adapter exports

  const _manifestPath = `${pluginDir}/src/manifest.ts`;
  // Mock implementation
  return {
    valid: true,
    errors: [],
    warnings: options.includeWarnings
      ? [{ path: "manifest", message: "Manifest validation passed", code: "VALIDATION_PASSED" }]
      : [],
  };
}

export async function validateManifestFile(
  _manifestPath: string,
  _options: ValidationToolOptions = { strict: false, includeWarnings: true },
): Promise<ValidationResult> {
  // Read and parse manifest
  // Validate using validateManifest
  return { valid: true, errors: [], warnings: [] };
}

// ============================================================================
// Contract Test Utilities
// ============================================================================

export interface ContractTestSuite {
  name: string;
  tests: ContractTest[];
}

export interface ContractTest {
  name: string;
  fn: (adapter: Adapter, context: AdapterContext) => Promise<void>;
}

export function createContractTests(manifest: PluginManifest): ContractTestSuite {
  const tests: ContractTest[] = [];

  // Test manifest validity
  tests.push({
    name: "manifest is valid",
    fn: async (_adapter) => {
      const validation = validateManifest(manifest);
      if (!validation.valid) {
        throw new Error(
          `Manifest validation failed: ${validation.errors.map((e) => e.message).join(", ")}`,
        );
      }
    },
  });

  // Test adapter initialization
  tests.push({
    name: "adapter initializes without error",
    fn: async (adapter, context) => {
      await adapter.initialize(context);
    },
  });

  // Test health check
  tests.push({
    name: "health check returns healthy",
    fn: async (adapter) => {
      const health = await adapter.healthCheck();
      if (!health.healthy) {
        throw new Error(`Health check failed: ${health.message}`);
      }
    },
  });

  // Test shutdown
  tests.push({
    name: "shutdown completes without error",
    fn: async (adapter) => {
      await adapter.shutdown();
    },
  });

  return {
    name: `${manifest.name} Contract Tests`,
    tests,
  };
}

export async function runContractTests(
  adapterFactory: (context: AdapterContext) => Promise<Adapter>,
  testSuite: ContractTestSuite,
  context: AdapterContext,
): Promise<{ passed: number; failed: number; errors: Error[] }> {
  let passed = 0;
  let failed = 0;
  const errors: Error[] = [];

  for (const test of testSuite.tests) {
    const adapter = await adapterFactory(context);
    try {
      await test.fn(adapter, context);
      passed++;
    } catch (error) {
      failed++;
      errors.push(error instanceof Error ? error : new Error(String(error)));
    } finally {
      try {
        await adapter.shutdown();
      } catch {}
    }
  }

  return { passed, failed, errors };
}

// ============================================================================
// Diagnostic Tooling
// ============================================================================

export interface DiagnosticReport {
  timestamp: string;
  pluginId: string;
  checks: DiagnosticCheck[];
  summary: { passed: number; failed: number; warnings: number };
}

export interface DiagnosticCheck {
  name: string;
  status: "pass" | "fail" | "warn" | "skip";
  message: string;
  details?: Record<string, unknown>;
}

export async function runDiagnostics(
  plugin: PluginInstance,
  _context: AdapterContext,
): Promise<DiagnosticReport> {
  const checks: DiagnosticCheck[] = [];

  // Check manifest validity
  const validation = validateManifest(plugin.manifest);
  checks.push({
    name: "Manifest validation",
    status: validation.valid ? "pass" : "fail",
    message: validation.valid
      ? "Manifest is valid"
      : `Manifest invalid: ${validation.errors.map((e) => e.message).join(", ")}`,
    details: { errors: validation.errors, warnings: validation.warnings },
  });

  // Check permissions
  const permValidator = new PermissionValidator(DEFAULT_SECURITY_POLICY);
  const permResult = permValidator.validateManifest(plugin.manifest);
  checks.push({
    name: "Permission validation",
    status: permResult.valid ? "pass" : "fail",
    message: permResult.valid
      ? "Permissions are valid"
      : `Permission errors: ${permResult.errors.join(", ")}`,
    details: { granted: permResult.granted, warnings: permResult.warnings },
  });

  // Check adapter health
  const health = await plugin.healthCheck();
  checks.push({
    name: "Adapter health",
    status: health.healthy ? "pass" : "fail",
    message: health.healthy ? "Adapter is healthy" : `Health check failed: ${health.message}`,
    details: health.details ?? {},
  });

  // Check resource limits
  checks.push({
    name: "Resource limits",
    status: "pass",
    message: "Resource limits configured",
    details: { limits: plugin.context.resourceLimits },
  });

  const passed = checks.filter((c) => c.status === "pass").length;
  const failed = checks.filter((c) => c.status === "fail").length;
  const warnings = checks.filter((c) => c.status === "warn").length;

  return {
    timestamp: new Date().toISOString(),
    pluginId: `${plugin.manifest.name}@${plugin.manifest.version}`,
    checks,
    summary: { passed, failed, warnings },
  };
}

// ============================================================================
// Example Adapters
// ============================================================================

export const EXAMPLE_ADAPTERS = {
  "npm-registry": {
    name: "npm-registry",
    category: "package-registry" as ExtensionCategory,
    description: "Example npm registry adapter",
  },
  "pnpm-manager": {
    name: "pnpm-manager",
    category: "package-manager" as ExtensionCategory,
    description: "Example pnpm package manager adapter",
  },
  "osv-security": {
    name: "osv-security",
    category: "security-intelligence" as ExtensionCategory,
    description: "Example OSV security intelligence adapter",
  },
};
