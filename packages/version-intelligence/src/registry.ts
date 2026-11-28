// ---------------------------------------------------------------------------
// Registry client interface
// ---------------------------------------------------------------------------

/**
 * RegistryClient is the abstraction over a package registry.
 * All registry adapters must implement this interface.
 * Implementations must not trust registry responses blindly;
 * all external data is validated before conversion to internal contracts.
 */
export interface RegistryClient {
  /** The registry identifier (e.g. "npmjs", "npm"). */
  readonly registryId: string;

  /** The base URL of the registry. */
  readonly baseUrl: string;

  /**
   * Retrieves package metadata for the given package name.
   * Returns undefined if the package is not found.
   * Throws on network errors after exhausting retries.
   */
  getPackageMetadata(
    packageName: string,
    options?: RegistryRequestOptions,
  ): Promise<PackageMetadataResponse | undefined>;

  /**
   * Retrieves release metadata for a specific package version.
   * Returns undefined if the version is not found.
   */
  getReleaseMetadata(
    packageName: string,
    version: string,
    options?: RegistryRequestOptions,
  ): Promise<ReleaseMetadataResponse | undefined>;

  /**
   * Lists distribution tags for a package (e.g. "latest", "next", "beta").
   */
  getDistributionTags(
    packageName: string,
    options?: RegistryRequestOptions,
  ): Promise<DistributionTagMap | undefined>;
}

// ---------------------------------------------------------------------------
// Request options
// ---------------------------------------------------------------------------

export interface RegistryRequestOptions {
  /** Maximum time in milliseconds to wait for a response. */
  signal?: AbortSignal;
  /** Number of retry attempts already made (internal use). */
  retryCount?: number;
}

// ---------------------------------------------------------------------------
// Response types (raw registry responses, validated before conversion)
// ---------------------------------------------------------------------------

export interface PackageMetadataResponse {
  name: string;
  "dist-tags": Record<string, string>;
  versions: Record<string, unknown>;
  time: Record<string, string>;
  readme?: string;
  author?: { name?: string; email?: string };
  license?: string;
  description?: string;
  homepage?: string;
  repository?: { type?: string; url?: string };
  bugs?: { url?: string };
  maintainers?: Array<{ name: string; email: string }>;
}

export interface ReleaseMetadataResponse {
  name: string;
  version: string;
  deprecated?: boolean;
  description?: string;
  time?: string;
}

export interface DistributionTagMap {
  [tagName: string]: string;
}

// ---------------------------------------------------------------------------
// Registry errors
// ---------------------------------------------------------------------------

export class RegistryError extends Error {
  constructor(
    message: string,
    public readonly code: RegistryErrorCode,
    public readonly retryable: boolean = false,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = "RegistryError";
  }
}

export type RegistryErrorCode =
  | "not_found"
  | "network_error"
  | "timeout"
  | "rate_limited"
  | "invalid_response"
  | "unauthorized"
  | "forbidden"
  | "server_error"
  | "unknown";

// ---------------------------------------------------------------------------
// Rate limit info
// ---------------------------------------------------------------------------

export interface RateLimitInfo {
  limit: number;
  remaining: number;
  reset: number;
}

// ---------------------------------------------------------------------------
// Version range
// ---------------------------------------------------------------------------

export interface VersionRange {
  raw: string;
  includes(version: string): boolean;
  satisfies(version: string): boolean;
}

// ---------------------------------------------------------------------------
// Update candidate
// ---------------------------------------------------------------------------

export interface CandidateFilter {
  updateType: "patch" | "minor" | "major" | "security" | "compatible";
  includePrereleases: boolean;
  excludeDeprecated: boolean;
  maxRiskScore?: number;
}
