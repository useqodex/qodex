// Crates.io Registry Client Implementation

import type {
  DistributionTagMap,
  PackageMetadataResponse,
  RegistryClient,
  RegistryRequestOptions,
  ReleaseMetadataResponse,
} from "../../registry.js";
import { RegistryError } from "../../registry.js";

export class CargoRegistryClient implements RegistryClient {
  readonly registryId = "crates.io";
  readonly baseUrl: string;
  private cache = new Map<string, PackageMetadataResponse>();

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || "https://crates.io/api/v1";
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
      const response = await fetch(`${this.baseUrl}/crates/${encodeURIComponent(packageName)}`, {
        headers: { Accept: "application/json", "User-Agent": "qodex" },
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

      const data = await response.json();
      const crate = data.crate;
      const versions = data.versions || [];

      // Convert crates.io response to PackageMetadataResponse format
      const author = crate.authors
        ? ({ name: crate.authors.join(", ") } as { name?: string; email?: string })
        : undefined;
      const repository = crate.repository ? { type: "git", url: crate.repository } : undefined;
      const converted: PackageMetadataResponse = {
        name: crate.name,
        "dist-tags": { latest: crate.max_version },
        versions: {},
        time: {},
        readme: crate.readme,
        ...(author ? { author } : {}),
        license: crate.license,
        description: crate.description,
        homepage: crate.homepage,
        ...(repository ? { repository } : {}),
      };

      // Convert versions
      for (const ver of versions) {
        converted.versions[ver.num] = {
          yanked: ver.yanked,
          upload_time: ver.created_at,
        };
        converted.time[ver.num] = ver.created_at;
      }

      this.cache.set(packageName, converted);
      return converted;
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
    if (typeof vd.yanked === "boolean") {
      result.deprecated = vd.yanked;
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
