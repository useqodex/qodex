// NPM Registry Client Implementation

import { type RetryOptions, withRetry, withTimeout } from "@qodex/common/async";
import { type ErrorContext, isQodexError, QodexError } from "@qodex/common/errors";
import type {
  DistributionTagMap,
  PackageMetadataResponse,
  RegistryClient,
  RegistryRequestOptions,
  ReleaseMetadataResponse,
} from "./registry.js";
import { RegistryError } from "./registry.js";

const DEFAULT_MAX_CACHE_SIZE = 500;

export class NpmRegistryClient implements RegistryClient {
  readonly registryId = "npmjs";
  readonly baseUrl: string;
  private cache = new Map<string, PackageMetadataResponse>();
  private readonly maxCacheSize: number;

  constructor(baseUrl?: string, options?: { maxCacheSize?: number }) {
    this.baseUrl = baseUrl || "https://registry.npmjs.org";
    this.maxCacheSize = options?.maxCacheSize ?? DEFAULT_MAX_CACHE_SIZE;
  }

  async getPackageMetadata(
    packageName: string,
    options?: RegistryRequestOptions,
  ): Promise<PackageMetadataResponse | undefined> {
    const cached = this.cache.get(packageName);
    if (cached) {
      return cached;
    }

    const externalSignal = options?.signal;

    const fetchOperation = async (
      signal: AbortSignal,
    ): Promise<PackageMetadataResponse | undefined> => {
      const response = await fetch(`${this.baseUrl}/${encodeURIComponent(packageName)}`, {
        headers: { Accept: "application/json" },
        signal,
      });

      if (!response.ok) {
        if (response.status === 404) {
          return undefined;
        }
        throw new RegistryError(
          `Registry request failed: ${response.status} ${response.statusText}`,
          "network_error",
          true,
          response.status,
        );
      }

      return (await response.json()) as PackageMetadataResponse;
    };

    try {
      const retryOptions: Partial<RetryOptions> = {
        maxAttempts: 3,
        baseDelayMs: 1000,
        maxDelayMs: 10000,
        backoffMultiplier: 2,
        retryableCategories: ["network", "timeout"],
      };

      // Use external signal if provided, otherwise create a timeout signal
      const timeoutMs = externalSignal ? undefined : 10000;

      const result = await withRetry(async (retrySignal) => {
        // Combine external signal with retry signal
        const combinedSignal = externalSignal
          ? AbortSignal.any([externalSignal, retrySignal])
          : retrySignal;

        const operationPromise = fetchOperation(combinedSignal);
        if (timeoutMs) {
          return withTimeout(operationPromise, {
            timeoutMs,
            operationName: `getPackageMetadata:${packageName}`,
          });
        }
        return operationPromise;
      }, retryOptions);

      if (result.value !== undefined) {
        this.setCache(packageName, result.value);
      }
      return result.value;
    } catch (error) {
      if (isQodexError(error)) {
        throw error;
      }
      if (error instanceof RegistryError) {
        throw error;
      }
      const cause = error instanceof Error ? error : new Error(String(error));
      const context: ErrorContext = {
        operation: "getPackageMetadata",
        packageManager: "npm",
        cause,
      };
      throw new QodexError(cause.message, "registry", "transient", "REGISTRY_ERROR", context);
    }
  }

  private setCache(key: string, value: PackageMetadataResponse): void {
    // Implement LRU: remove oldest entry if at capacity
    if (this.cache.size >= this.maxCacheSize && !this.cache.has(key)) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(key, value);
  }

  /** Clears the internal cache. */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * Gets all available versions for a package.
   * Returns an array of version strings sorted from newest to oldest.
   */
  async getAvailableVersions(packageName: string): Promise<string[]> {
    const metadata = await this.getPackageMetadata(packageName);
    if (!metadata) {
      return [];
    }
    const versions = Object.keys(metadata.versions ?? {});
    // Sort versions using semver (newest first)
    return versions.sort((a, b) => {
      const semverA = a.split(".").map(Number);
      const semverB = b.split(".").map(Number);
      for (let i = 0; i < Math.max(semverA.length, semverB.length); i++) {
        const aPart = semverA[i] ?? 0;
        const bPart = semverB[i] ?? 0;
        if (aPart !== bPart) return bPart - aPart; // descending
      }
      return 0;
    });
  }

  async getReleaseMetadata(
    packageName: string,
    version: string,
    options?: RegistryRequestOptions,
  ): Promise<ReleaseMetadataResponse | undefined> {
    const metadata = await this.getPackageMetadata(packageName, options);
    if (!metadata) {
      return undefined;
    }
    const versionData = metadata.versions[version];
    if (!versionData) {
      return undefined;
    }
    const vd = versionData as Record<string, unknown>;
    const result: ReleaseMetadataResponse = {
      name: metadata.name,
      version,
      time: metadata.time[version] ?? "",
    };
    if (typeof vd.deprecated === "string" || typeof vd.deprecated === "boolean") {
      result.deprecated = vd.deprecated as string | boolean;
    }
    if (typeof vd.description === "string") {
      result.description = vd.description;
    }
    return result;
  }

  async getDistributionTags(
    packageName: string,
    options?: RegistryRequestOptions,
  ): Promise<DistributionTagMap | undefined> {
    const metadata = await this.getPackageMetadata(packageName, options);
    if (!metadata) {
      return undefined;
    }
    return metadata["dist-tags"];
  }
}
