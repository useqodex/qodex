// Maven Central Registry Client Implementation

import type {
  DistributionTagMap,
  PackageMetadataResponse,
  RegistryClient,
  RegistryRequestOptions,
  ReleaseMetadataResponse,
} from "../../registry.js";
import { RegistryError } from "../../registry.js";

export class MavenRegistryClient implements RegistryClient {
  readonly registryId = "maven-central";
  readonly baseUrl: string;
  private cache = new Map<string, PackageMetadataResponse>();

  constructor(baseUrl?: string) {
    this.baseUrl = baseUrl || "https://repo1.maven.org/maven2";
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
      // Maven Central doesn't have a simple JSON API like npm
      // We'll use the Maven Indexer or search.maven.org API
      const coords = packageName.split(":");
      if (coords.length !== 2) {
        return undefined;
      }
      const [pkgGroup, pkgArtifact] = coords;
      if (!pkgGroup || !pkgArtifact) {
        return undefined;
      }
      const searchUrl = `https://search.maven.org/solrsearch/select?q=g:${encodeURIComponent(pkgGroup)}+AND+a:${encodeURIComponent(pkgArtifact)}&rows=1&wt=json`;

      const response = await fetch(searchUrl, {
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
      const docs = data.response?.docs || [];

      if (docs.length === 0) {
        return undefined;
      }

      const doc = docs[0];
      const group = doc.g;
      const artifact = doc.a;

      if (!group || !artifact) {
        return undefined;
      }

      // Get all versions
      const versionsUrl = `https://search.maven.org/solrsearch/select?q=g:${encodeURIComponent(group)}+AND+a:${encodeURIComponent(artifact)}&rows=200&wt=json&core=gav`;
      const versionsResponse = await fetch(versionsUrl, {
        headers: { Accept: "application/json" },
        signal: options?.signal || AbortSignal.timeout(10000),
      });

      const versionsData = await versionsResponse.json();
      const versionDocs = versionsData.response?.docs || [];

      const versions: Record<string, unknown> = {};
      const time: Record<string, string> = {};

      for (const vDoc of versionDocs) {
        if (vDoc.v) {
          versions[vDoc.v] = {};
          time[vDoc.v] = vDoc.timestamp || "";
        }
      }

      // Convert to PackageMetadataResponse format
      const converted: PackageMetadataResponse = {
        name: `${group}:${artifact}`,
        "dist-tags": { latest: doc.latestVersion || doc.v || "" },
        versions,
        time,
        description: doc.p ?? "",
        license: doc.l ?? "",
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
