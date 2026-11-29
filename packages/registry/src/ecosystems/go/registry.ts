// Go Module Proxy Registry Client Implementation

import type {
  DistributionTagMap,
  PackageMetadataResponse,
  RegistryClient,
  RegistryRequestOptions,
  ReleaseMetadataResponse,
} from "../../registry.js";
import { RegistryError } from "../../registry.js";

export class GoRegistryClient implements RegistryClient {
  readonly registryId = "goproxy";
  readonly baseUrl: string;
  private cache = new Map<string, PackageMetadataResponse>();

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || "https://proxy.golang.org";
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
      // Go module proxy uses @v/list for versions
      const response = await fetch(`${this.baseUrl}/${encodeURIComponent(packageName)}/@v/list`, {
        headers: { Accept: "text/plain" },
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

      const versionList = (await response.text()).trim().split("\n").filter(Boolean);

      // Get info for latest version
      const latestVersion = versionList[versionList.length - 1] || "";
      const infoResponse = await fetch(
        `${this.baseUrl}/${encodeURIComponent(packageName)}/@v/${latestVersion}.info`,
        {
          headers: { Accept: "application/json" },
          signal: options?.signal || AbortSignal.timeout(10000),
        },
      );

      let info: { Name?: string; Version?: string; Description?: string; License?: string } = {};
      if (infoResponse.ok) {
        info = await infoResponse.json();
      }

      // Convert to PackageMetadataResponse format
      const versions: Record<string, unknown> = {};
      const time: Record<string, string> = {};

      for (const ver of versionList) {
        versions[ver] = {};
        // Get timestamp for each version
        try {
          const modResponse = await fetch(
            `${this.baseUrl}/${encodeURIComponent(packageName)}/@v/${ver}.mod`,
            {
              signal: AbortSignal.timeout(5000),
            },
          );
          if (modResponse.ok) {
            const modText = await modResponse.text();
            const _modMatch = modText.match(/module\s+\S+\s+(\S+)/);
            // We can't easily get timestamps, use empty
            time[ver] = "";
          }
        } catch {
          // Ignore errors for individual versions
        }
      }

      const converted: PackageMetadataResponse = {
        name: info.Name || packageName,
        "dist-tags": { latest: latestVersion },
        versions,
        time,
        description: info.Description ?? "",
        license: info.License ?? "",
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
    return {
      name: metadata.name,
      version,
      time: metadata.time[version] ?? "",
    };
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
