// YARN Registry Client Implementation

import type {
  DistributionTagMap,
  PackageMetadataResponse,
  RegistryClient,
  RegistryRequestOptions,
  ReleaseMetadataResponse,
} from "../../registry.js";
import { RegistryError } from "../../registry.js";

export class YarnRegistryClient implements RegistryClient {
  readonly registryId = "yarnpkg";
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

    try {
      const response = await fetch(`${this.baseUrl}/${encodeURIComponent(packageName)}`, {
        headers: { Accept: "application/json" },
        signal: options?.signal || AbortSignal.timeout(10000),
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

      const data = (await response.json()) as PackageMetadataResponse;
      this.cache.set(packageName, data);
      return data;
    } catch (error) {
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new RegistryError(`Registry request timeout for ${packageName}`, "timeout", true);
      }
      if (error instanceof RegistryError) {
        throw error;
      }
      throw new RegistryError(
        `Registry request failed: ${error instanceof Error ? error.message : String(error)}`,
        "unknown",
        false,
      );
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
