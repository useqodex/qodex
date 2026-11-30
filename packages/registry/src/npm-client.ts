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

export class NpmRegistryClient implements RegistryClient {
  readonly registryId = "npmjs";
  readonly baseUrl: string;
  private cache = new Map<string, PackageMetadataResponse>();

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || "https://registry.npmjs.org";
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
        this.cache.set(packageName, result.value);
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
