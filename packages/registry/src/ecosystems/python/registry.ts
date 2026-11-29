// PyPI Registry Client Implementation

import type {
  DistributionTagMap,
  PackageMetadataResponse,
  RegistryClient,
  RegistryRequestOptions,
  ReleaseMetadataResponse,
} from "../../registry.js";
import { RegistryError } from "../../registry.js";

export class PyPiRegistryClient implements RegistryClient {
  readonly registryId = "pypi";
  readonly baseUrl: string;
  private cache = new Map<string, PackageMetadataResponse>();

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || "https://pypi.org/pypi";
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
      const response = await fetch(`${this.baseUrl}/${encodeURIComponent(packageName)}/json`, {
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

      const data = await response.json();
      // Convert PyPI response to PackageMetadataResponse format
      const author = data.info.author
        ? ({ name: data.info.author } as { name?: string; email?: string })
        : undefined;
      const repository = data.info.project_url?.Repository
        ? { url: data.info.project_url.Repository }
        : undefined;
      const converted: PackageMetadataResponse = {
        name: data.info.name,
        "dist-tags": { latest: data.info.version },
        versions: data.releases,
        time: {},
        readme: data.info.readme,
        ...(author ? { author } : {}),
        license: data.info.license,
        description: data.info.summary,
        homepage: data.info.home_page,
        ...(repository ? { repository } : {}),
      };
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
    const vd = versionData as unknown as Array<{ yanked?: boolean; upload_time?: string }>;
    const result: ReleaseMetadataResponse = {
      name: metadata.name,
      version,
      time: vd[0]?.upload_time || "",
    };
    // PyPI doesn't have deprecated/description in release data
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
