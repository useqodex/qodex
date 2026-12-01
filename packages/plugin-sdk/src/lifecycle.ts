// Qodex Plugin & Adapter SDK - Lifecycle Management
// Plugin loading, initialization, execution, and cleanup

import { createSemaphore, type ResourceLimits, type Semaphore } from "@qodex/common";
import type { Diagnostics } from "@qodex/common/diagnostics";
import { QodexError } from "@qodex/common/errors";
import type {
  Adapter,
  AdapterCache,
  AdapterContext,
  AdapterDiagnostics,
  AdapterFactory,
  AdapterHealth,
  AdapterLogger,
  AdapterSecrets,
} from "./adapter";
import type {
  ExtensionCapability,
  ExtensionCategory,
  PluginConfig,
  PluginManifest,
  PluginPermissions,
  ValidatedPluginConfig,
  ValidationResult,
} from "./manifest";
import { validateManifest, validatePluginConfig } from "./manifest";

// ============================================================================
// Plugin Lifecycle States
// ============================================================================

export type PluginState =
  | "discovered"
  | "validating"
  | "validated"
  | "loading"
  | "initializing"
  | "ready"
  | "running"
  | "error"
  | "stopping"
  | "stopped"
  | "unloading";

export interface PluginStatus {
  manifest: PluginManifest;
  state: PluginState;
  error?: Error;
  startedAt?: string;
  lastHealthCheck?: string;
  health?: { healthy: boolean; message?: string };
  metrics: PluginMetrics;
}

export interface PluginMetrics {
  operationsTotal: number;
  operationsSuccessful: number;
  operationsFailed: number;
  totalDurationMs: number;
  lastOperationAt?: string;
  memoryUsageBytes?: number;
}

// ============================================================================
// Plugin Instance
// ============================================================================

export interface PluginInstance {
  readonly manifest: PluginManifest;
  readonly adapter: Adapter;
  readonly context: AdapterContext;
  state: PluginState;
  readonly metrics: PluginMetrics;
  readonly validation: ValidationResult;
  readonly config: ValidatedPluginConfig;
  initialize(): Promise<void>;
  execute<T>(operation: (adapter: Adapter) => Promise<T>): Promise<T>;
  shutdown(): Promise<void>;
  healthCheck(): Promise<AdapterHealth>;
}

// ============================================================================
// Plugin Loader
// ============================================================================

export interface PluginLoaderOptions {
  workspaceRoot: string;
  pluginDirs: string[];
  globalConfig: Record<string, unknown>;
  secrets: AdapterSecrets;
  diagnostics: Diagnostics;
  defaultResourceLimits?: Partial<ResourceLimits>;
  defaultPermissions?: Partial<PluginPermissions>;
}

export class PluginLoader {
  private plugins = new Map<string, PluginInstance>();
  private options: PluginLoaderOptions;
  private discoveryCache: PluginManifest[] = [];
  private semaphore: Semaphore;

  constructor(options: PluginLoaderOptions) {
    this.options = options;
    this.semaphore = createSemaphore({ maxConcurrency: 4 });
  }

  async discover(): Promise<PluginManifest[]> {
    // In a real implementation, this would scan pluginDirs for manifest files
    // For now, return cached discoveries
    return this.discoveryCache;
  }

  async load(manifest: PluginManifest, config?: PluginConfig): Promise<PluginInstance> {
    const release = await this.semaphore.acquire();
    try {
      return await this.loadInternal(manifest, config);
    } finally {
      release();
    }
  }

  private async loadInternal(
    manifest: PluginManifest,
    config?: PluginConfig,
  ): Promise<PluginInstance> {
    const pluginId = `${manifest.name}@${manifest.version}`;

    // Check if already loaded
    const existing = this.plugins.get(pluginId);
    if (existing) {
      return existing;
    }

    // Validate manifest
    const validation = validateManifest(manifest);
    if (!validation.valid) {
      throw new QodexError(
        `Plugin manifest validation failed: ${validation.errors.map((e) => e.message).join(", ")}`,
        "validation",
        "fatal",
        "PLUGIN_MANIFEST_INVALID",
        { metadata: { plugin: pluginId, errors: validation.errors } },
      );
    }

    // Validate config
    const validatedConfig = validatePluginConfig(config ?? {}, manifest.configSchema);
    if (validatedConfig.warnings.length > 0) {
      throw new QodexError(
        `Plugin config validation failed: ${validatedConfig.warnings
          .map((warning) => `${warning.path || "config"}: ${warning.message}`)
          .join(", ")}`,
        "validation",
        "fatal",
        "PLUGIN_CONFIG_INVALID",
        { metadata: { plugin: pluginId, warnings: validatedConfig.warnings } },
      );
    }

    // Create execution context
    const context = await this.createExecutionContext(manifest, validatedConfig.config);

    // Load adapter module
    const adapter = await this.loadAdapter(manifest, context);

    // Create plugin instance
    const instance: PluginInstance = {
      manifest,
      adapter,
      context,
      state: "loading",
      metrics: {
        operationsTotal: 0,
        operationsSuccessful: 0,
        operationsFailed: 0,
        totalDurationMs: 0,
      },
      validation,
      config: validatedConfig,
      async initialize() {
        instance.state = "initializing";
        await adapter.initialize(context);
        instance.state = "ready";
      },
      async execute<T>(operation: (adapter: Adapter) => Promise<T>) {
        instance.state = "running";
        instance.metrics.operationsTotal++;
        const start = Date.now();
        try {
          const result = await operation(adapter);
          instance.metrics.operationsSuccessful++;
          instance.metrics.totalDurationMs += Date.now() - start;
          instance.metrics.lastOperationAt = new Date().toISOString();
          instance.state = "ready";
          return result;
        } catch (error) {
          instance.metrics.operationsFailed++;
          instance.metrics.totalDurationMs += Date.now() - start;
          instance.state = "error";
          throw error;
        }
      },
      async shutdown() {
        instance.state = "stopping";
        try {
          await adapter.shutdown();
        } finally {
          instance.state = "stopped";
        }
      },
      async healthCheck() {
        return adapter.healthCheck();
      },
    };

    // Initialize
    await instance.initialize();

    this.plugins.set(pluginId, instance);
    return instance;
  }

  private async createExecutionContext(
    manifest: PluginManifest,
    config: PluginConfig,
  ): Promise<AdapterContext> {
    const _pluginDir = `${this.options.workspaceRoot}/.qodex/plugins/${manifest.name}`;

    const permissions: PluginPermissions = {
      filesystem: {
        read: manifest.permissions?.filesystem?.read ?? [],
        write: manifest.permissions?.filesystem?.write ?? [],
      },
      network: {
        allowedHosts: manifest.permissions?.network?.allowedHosts ?? [],
        allowedPorts: manifest.permissions?.network?.allowedPorts ?? [],
      },
      environment: {
        allowedVars: manifest.permissions?.environment?.allowedVars ?? [],
      },
      subprocess: {
        allowedCommands: manifest.permissions?.subprocess?.allowedCommands ?? [],
      },
    };

    const resourceLimits: ResourceLimits = {
      maxConcurrentOperations: 10,
      maxMemoryBytes: 100 * 1024 * 1024, // 100MB
      ...this.options.defaultResourceLimits,
    };

    // Create AdapterDiagnostics wrapper around Diagnostics
    const adapterDiagnostics: AdapterDiagnostics = {
      startOperation: (name: string) => {
        const childDiagnostics = this.options.diagnostics.child(`op:${name}`);
        let ended = false;
        return {
          end: (success: boolean, error?: Error) => {
            if (ended) return;
            ended = true;
            if (success) {
              childDiagnostics.info(`Operation ${name} completed`);
            } else {
              childDiagnostics.error(`Operation ${name} failed`, {
                metadata: { error: error?.message },
              });
            }
          },
          addMetadata: (_key: string, _value: unknown) => {
            // Metadata is attached via context in log calls
          },
        };
      },
      recordMetric: (name: string, value: number, tags?: Record<string, string>) => {
        this.options.diagnostics.info(`metric:${name}`, { metadata: { value, tags } });
      },
      emitEvent: (name: string, data: Record<string, unknown>) => {
        this.options.diagnostics.info(`event:${name}`, { metadata: data });
      },
    };

    return {
      workspaceRoot: this.options.workspaceRoot,
      config,
      logger: this.createLogger(manifest.name),
      cache: this.createCache(),
      secrets: this.options.secrets,
      diagnostics: adapterDiagnostics,
      permissions,
      resourceLimits,
      semaphore: createSemaphore({ maxConcurrency: resourceLimits.maxConcurrentOperations }),
    };
  }

  private createLogger(pluginName: string): AdapterLogger {
    return {
      debug: (msg, meta) => this.options.diagnostics.debug(`[plugin:${pluginName}] ${msg}`, meta),
      info: (msg, meta) => this.options.diagnostics.info(`[plugin:${pluginName}] ${msg}`, meta),
      warn: (msg, meta) => this.options.diagnostics.warn(`[plugin:${pluginName}] ${msg}`, meta),
      error: (msg, meta) => this.options.diagnostics.error(`[plugin:${pluginName}] ${msg}`, meta),
    };
  }

  private createCache(): AdapterCache {
    const store = new Map<string, { value: unknown; expiresAt: number }>();
    return {
      async get<T>(key: string) {
        const entry = store.get(key);
        if (!entry) return undefined;
        if (Date.now() > entry.expiresAt) {
          store.delete(key);
          return undefined;
        }
        return entry.value as T;
      },
      async set<T>(key: string, value: T, ttlMs = 300000) {
        store.set(key, { value, expiresAt: Date.now() + ttlMs });
      },
      async delete(key: string) {
        store.delete(key);
      },
      async clear() {
        store.clear();
      },
    };
  }

  private async loadAdapter(manifest: PluginManifest, _context: AdapterContext): Promise<Adapter> {
    // In a real implementation, this would dynamically import the adapter module
    // For now, return a mock adapter
    const capabilities: ExtensionCapability[] = manifest.capabilities.map((c) => {
      const cap: ExtensionCapability = {
        category: c.category,
        name: c.name,
        version: c.version,
        description: c.description ?? "",
        provides: c.provides,
        requires: c.requires ?? [],
      };
      if (c.configSchema) {
        cap.configSchema = c.configSchema;
      }
      return cap;
    });
    return {
      manifest: {
        name: manifest.name,
        version: manifest.version,
        category: manifest.capabilities[0]?.category ?? "custom",
        capabilities,
      },
      async initialize() {},
      async shutdown() {},
      async healthCheck() {
        return { healthy: true };
      },
    };
  }

  getPlugin(pluginId: string): PluginInstance | undefined {
    return this.plugins.get(pluginId);
  }

  getAllPlugins(): PluginInstance[] {
    return Array.from(this.plugins.values());
  }

  async unload(pluginId: string): Promise<void> {
    const plugin = this.plugins.get(pluginId);
    if (plugin) {
      await plugin.shutdown();
      this.plugins.delete(pluginId);
    }
  }

  async unloadAll(): Promise<void> {
    for (const plugin of this.plugins.values()) {
      await plugin.shutdown();
    }
    this.plugins.clear();
  }
}

// ============================================================================
// Plugin Registry
// ============================================================================

export interface PluginRegistryEntry {
  manifest: PluginManifest;
  factory: AdapterFactory;
  installedAt: string;
  enabled: boolean;
}

export class PluginRegistry {
  private entries = new Map<string, PluginRegistryEntry>();

  register(manifest: PluginManifest, factory: AdapterFactory): void {
    const key = `${manifest.name}@${manifest.version}`;
    this.entries.set(key, {
      manifest,
      factory,
      installedAt: new Date().toISOString(),
      enabled: true,
    });
  }

  unregister(pluginId: string): boolean {
    return this.entries.delete(pluginId);
  }

  get(pluginId: string): PluginRegistryEntry | undefined {
    return this.entries.get(pluginId);
  }

  list(): PluginRegistryEntry[] {
    return Array.from(this.entries.values());
  }

  findByCapability(category: ExtensionCategory, name: string): PluginRegistryEntry | undefined {
    for (const entry of this.entries.values()) {
      if (entry.manifest.capabilities.some((c) => c.category === category && c.name === name)) {
        return entry;
      }
    }
    return undefined;
  }

  findAllByCategory(category: ExtensionCategory): PluginRegistryEntry[] {
    return Array.from(this.entries.values()).filter((e) =>
      e.manifest.capabilities.some((c) => c.category === category),
    );
  }
}
