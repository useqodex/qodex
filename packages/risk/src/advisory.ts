// Advisory provider interface

/**
 * AdvisoryProvider abstracts a vulnerability advisory source.
 * Implementations must fetch and normalize advisory data.
 */
export interface AdvisoryProvider {
  /** Unique identifier for the provider (e.g. "osv", "github", "npm"). */
  readonly providerId: string;

  /**
   * Retrieves advisories affecting the given package.
   * Returns empty array if none found.
   * Throws on network errors after exhausting retries.
   */
  getAdvisories(
    packageName: string,
    ecosystem: string,
    options?: AdvisoryRequestOptions,
  ): Promise<Advisory[]>;

  /**
   * Batch lookup for multiple packages.
   * Reduces round-trips when checking many dependencies.
   */
  getAdvisoriesBatch(
    packages: Array<{ name: string; ecosystem: string }>,
    options?: AdvisoryRequestOptions,
  ): Promise<BatchAdvisoryResult>;
}

/**
 * Request options for advisory queries.
 */
export interface AdvisoryRequestOptions {
  /** Abort signal for cancellation. */
  signal?: AbortSignal;
  /** Maximum time in milliseconds to wait for a response. */
  timeout?: number;
  /** Number of retry attempts already made (internal use). */
  retryCount?: number;
}

/**
 * Normalized advisory data from any provider.
 */
export interface Advisory {
  /** Provider-specific advisory ID (e.g. "GHSA-xxxx", "CVE-2024-xxxx"). */
  id: string;
  /** Human-readable summary. */
  summary: string;
  /** Detailed description. */
  details?: string;
  /** Affected package ecosystem (e.g. "npm", "pypi", "go"). */
  ecosystem: string;
  /** Affected package name. */
  packageName: string;
  /** Affected version ranges. */
  affectedRanges: AffectedRange[];
  /** Severity ratings from the provider. */
  severities: SeverityRating[];
  /** References to related resources (CVE, GHSA, commit URLs, etc.). */
  references: Reference[];
  /** Published timestamp. */
  publishedAt?: string;
  /** Last modified timestamp. */
  modifiedAt?: string;
  /** Whether the advisory has been withdrawn. */
  withdrawn?: boolean;
}

/**
 * An affected version range in an advisory.
 */
export interface AffectedRange {
  /** The type of range specification. */
  type: "ecosystem" | "semver" | "git";
  /** The range string (e.g. "<=1.2.3", ">=1.0.0 <2.0.0"). */
  range: string;
  /** Specific affected versions if enumerated. */
  affectedVersions?: string[];
  /** Fixed versions if available. */
  fixedVersions?: string[];
}

/**
 * A severity rating from a provider.
 */
export interface SeverityRating {
  /** The severity system (e.g. "CVSS_V3", "CVSS_V4", "GITHUB"). */
  system: string;
  /** The severity score (e.g. 7.5 for CVSS). */
  score?: number;
  /** The severity label (e.g. "HIGH", "CRITICAL"). */
  label?: string;
  /** Raw vector string if available (e.g. "CVSS:3.1/AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:H/A:H"). */
  vector?: string;
}

/**
 * A reference to an external resource.
 */
export interface Reference {
  /** Type of reference (e.g. "CVE", "GHSA", "ADVISORY", "FIX", "WEB"). */
  type: string;
  /** URL of the reference. */
  url: string;
}

/**
 * Result of a batch advisory lookup.
 */
export interface BatchAdvisoryResult {
  /** Map of package key (ecosystem:name) to advisories. */
  results: Map<string, Advisory[]>;
  /** Packages that errored during lookup. */
  errors: Map<string, string>;
}

/**
 * Advisory provider errors.
 */
export class AdvisoryError extends Error {
  constructor(
    message: string,
    public readonly code: AdvisoryErrorCode,
    public readonly retryable: boolean = false,
    public readonly statusCode?: number,
  ) {
    super(message);
    this.name = "AdvisoryError";
  }
}

export type AdvisoryErrorCode =
  | "not_found"
  | "network_error"
  | "timeout"
  | "rate_limited"
  | "invalid_response"
  | "unauthorized"
  | "forbidden"
  | "server_error"
  | "unknown";

/**
 * Advisory cache entry.
 */
export interface AdvisoryCacheEntry {
  advisories: Advisory[];
  fetchedAt: string;
  etag?: string;
}

/**
 * Advisory cache interface.
 */
export interface AdvisoryCache {
  get(key: string): AdvisoryCacheEntry | undefined;
  set(key: string, entry: AdvisoryCacheEntry): void;
  delete(key: string): void;
  clear(): void;
}
