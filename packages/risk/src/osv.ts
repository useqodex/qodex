// OSV (Open Source Vulnerabilities) adapter

import {
  type RetryOptions,
  type TimeoutOptions,
  withRetry,
  withTimeout,
} from "@qodex/common/async";
import {
  createDiagnostics,
  type Diagnostics,
  type DiagnosticsOptions,
} from "@qodex/common/diagnostics";
import { type ErrorContext, isQodexError, QodexError } from "@qodex/common/errors";
import type {
  Advisory,
  AdvisoryErrorCode,
  AdvisoryProvider,
  AdvisoryRequestOptions,
  AffectedRange,
  BatchAdvisoryResult,
  Reference,
  SeverityRating,
} from "./advisory";
import { AdvisoryError } from "./advisory";

const osvApiBase = "https://api.osv.dev/v1";

const defaultMaxCacheSize = 500;

interface OsvResponse {
  vulns?: OsvVulnerability[];
}

interface OsvVulnerability {
  id: string;
  summary?: string;
  details?: string;
  affected: OsvAffected[];
  severity?: OsvSeverity[];
  references?: OsvReference[];
  published?: string;
  modified?: string;
  withdrawn?: string;
}

interface OsvAffected {
  package: {
    name: string;
    ecosystem: string;
    purl?: string;
  };
  ranges?: OsvRange[];
  versions?: string[];
  ecosystemSpecific?: {
    severity?: string;
  };
}

interface OsvRange {
  type: "ECOSYSTEM" | "SEMVER" | "GIT";
  events: OsvEvent[];
}

interface OsvEvent {
  introduced?: string;
  fixed?: string;
  lastAffected?: string;
  limit?: string;
}

interface OsvSeverity {
  type: string;
  score?: string;
}

interface OsvReference {
  type: string;
  url: string;
}

interface OsvBatchRequest {
  queries: Array<{
    package: {
      name: string;
      ecosystem: string;
    };
    version?: string;
  }>;
}

interface OsvBatchResponse {
  results: Array<{
    vulns?: OsvVulnerability[];
  }>;
}

/**
 * OSV advisory provider implementation.
 */
export class OsvProvider implements AdvisoryProvider {
  readonly providerId = "osv";
  private baseUrl: string;
  private cache: Map<string, Advisory[]> = new Map();
  private readonly maxCacheSize: number;
  private diagnostics: Diagnostics;

  constructor(
    baseUrl = osvApiBase,
    diagnosticsOptions?: DiagnosticsOptions,
    options?: { maxCacheSize?: number },
  ) {
    this.baseUrl = baseUrl;
    this.diagnostics = createDiagnostics("risk:osv", diagnosticsOptions);
    this.maxCacheSize = options?.maxCacheSize ?? defaultMaxCacheSize;
  }

  async getAdvisories(
    packageName: string,
    ecosystem: string,
    options?: AdvisoryRequestOptions,
  ): Promise<Advisory[]> {
    const cacheKey = `${ecosystem}:${packageName}`;
    const cached = this.cache.get(cacheKey);
    if (cached) {
      return cached;
    }

    const url = `${this.baseUrl}/query?package=${encodeURIComponent(packageName)}&ecosystem=${encodeURIComponent(ecosystem)}`;
    const response = await this.fetchWithRetry<OsvResponse>(url, options);

    if (!response.vulns || response.vulns.length === 0) {
      this.setCache(cacheKey, []);
      return [];
    }

    const advisories = response.vulns
      .map((v) => this.mapOsvVulnerability(v, packageName, ecosystem))
      .filter((a): a is Advisory => a !== null);

    this.setCache(cacheKey, advisories);
    return advisories;
  }

  async getAdvisoriesBatch(
    packages: Array<{ name: string; ecosystem: string }>,
    options?: AdvisoryRequestOptions,
  ): Promise<BatchAdvisoryResult> {
    const results = new Map<string, Advisory[]>();
    const errors = new Map<string, string>();

    // OSV batch endpoint accepts up to 100 queries
    const chunks = this.chunkArray(packages, 100);

    for (const chunk of chunks) {
      const requestBody: OsvBatchRequest = {
        queries: chunk.map((p) => ({
          package: { name: p.name, ecosystem: p.ecosystem },
        })),
      };

      try {
        const url = `${this.baseUrl}/querybatch`;
        const response = await this.fetchWithRetry<OsvBatchResponse>(url, options, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(requestBody),
        });

        for (let i = 0; i < chunk.length; i++) {
          const pkg = chunk[i];
          if (!pkg) continue;
          const key = `${pkg.ecosystem}:${pkg.name}`;
          const result = response.results[i];

          if (result?.vulns && result.vulns.length > 0) {
            const advisories = result.vulns
              .map((v) => this.mapOsvVulnerability(v, pkg.name, pkg.ecosystem))
              .filter((a): a is Advisory => a !== null);
            results.set(key, advisories);
          } else {
            results.set(key, []);
          }
        }
      } catch (error) {
        for (const pkg of chunk) {
          if (!pkg) continue;
          const key = `${pkg.ecosystem}:${pkg.name}`;
          errors.set(key, error instanceof Error ? error.message : String(error));
        }
      }
    }

    return { results, errors };
  }

  private setCache(key: string, value: Advisory[]): void {
    // Implement LRU: remove oldest entry if at capacity
    if (this.cache.size >= this.maxCacheSize && !this.cache.has(key)) {
      const firstKey = this.cache.keys().next().value;
      if (firstKey !== undefined) {
        this.cache.delete(firstKey);
      }
    }
    this.cache.set(key, value);
  }

  private async fetchWithRetry<T>(
    url: string,
    options: AdvisoryRequestOptions | undefined,
    init?: RequestInit,
  ): Promise<T> {
    const maxRetries = 3;
    const retryCount = options?.retryCount ?? 0;
    const timeout = options?.timeout ?? 30000;

    this.diagnostics.debug("Fetching OSV data", {
      operation: "fetchWithRetry",
      metadata: { url, retryCount },
    });

    const fetchOperation = async (signal: AbortSignal): Promise<T> => {
      const response = await fetch(url, {
        ...init,
        signal,
      });

      if (!response.ok) {
        if (response.status === 429 && retryCount < maxRetries) {
          const retryAfter = response.headers.get("Retry-After");
          const delay = retryAfter ? parseInt(retryAfter, 10) * 1000 : 2 ** retryCount * 1000;
          this.diagnostics.warn("OSV rate limited, retrying", {
            operation: "fetchWithRetry",
            metadata: {
              status: response.status,
              retryCount,
              delay,
            },
          });
          await this.sleep(delay);
          return this.fetchWithRetry<T>(url, { ...options, retryCount: retryCount + 1 }, init);
        }

        const code = this.mapHttpStatusToCode(response.status);
        this.diagnostics.error("OSV API error", {
          operation: "fetchWithRetry",
          metadata: {
            status: response.status,
            statusText: response.statusText,
            code,
          },
        });
        throw new AdvisoryError(
          `OSV API error: ${response.status} ${response.statusText}`,
          code,
          code === "rate_limited" || code === "server_error" || code === "network_error",
          response.status,
        );
      }

      return (await response.json()) as T;
    };

    try {
      const retryOptions: Partial<RetryOptions> = {
        maxAttempts: maxRetries,
        baseDelayMs: 1000,
        maxDelayMs: 10000,
        backoffMultiplier: 2,
        retryableCategories: ["network", "timeout"],
      };

      const timeoutOptions: TimeoutOptions = {
        timeoutMs: timeout,
        operationName: `osv:fetch:${new URL(url).pathname}`,
      };

      const result = await withRetry(async (signal) => {
        const operationPromise = fetchOperation(signal);
        return withTimeout(operationPromise, timeoutOptions);
      }, retryOptions);

      return result.value;
    } catch (error) {
      if (isQodexError(error)) {
        throw error;
      }
      if (error instanceof AdvisoryError) {
        throw error;
      }

      if (error instanceof DOMException && error.name === "AbortError") {
        throw new AdvisoryError("Request timeout or aborted", "timeout", true);
      }

      if (retryCount < maxRetries) {
        const delay = 2 ** retryCount * 1000;
        await this.sleep(delay);
        return this.fetchWithRetry<T>(url, { ...options, retryCount: retryCount + 1 }, init);
      }

      const cause = error instanceof Error ? error : new Error(String(error));
      const context: ErrorContext = { operation: "fetchWithRetry", cause };
      throw new QodexError(cause.message, "network", "transient", "NETWORK_ERROR", context);
    }
  }

  private mapOsvVulnerability(
    vuln: OsvVulnerability,
    packageName: string,
    ecosystem: string,
  ): Advisory | null {
    const firstAffected = vuln.affected[0];
    if (!firstAffected) {
      return null;
    }

    const affectedRanges: AffectedRange[] = [];

    if (firstAffected.ranges) {
      for (const range of firstAffected.ranges) {
        const events = range.events;
        let rangeStr = "";

        for (const event of events) {
          if (event.introduced) {
            rangeStr += `>=${event.introduced} `;
          }
          if (event.fixed) {
            rangeStr += `<${event.fixed} `;
          }
          if (event.lastAffected) {
            rangeStr += `<=${event.lastAffected} `;
          }
        }

        affectedRanges.push({
          type: range.type.toLowerCase() as AffectedRange["type"],
          range: rangeStr.trim(),
        });
      }
    }

    if (firstAffected.versions && firstAffected.versions.length > 0) {
      affectedRanges.push({
        type: "ecosystem",
        range: firstAffected.versions.join(","),
        affectedVersions: firstAffected.versions,
      });
    }

    const fixedVersions: string[] = [];
    if (firstAffected.ranges) {
      for (const range of firstAffected.ranges) {
        for (const event of range.events) {
          if (event.fixed && !fixedVersions.includes(event.fixed)) {
            fixedVersions.push(event.fixed);
          }
        }
      }
    }

    const severities: SeverityRating[] = [];
    if (vuln.severity) {
      for (const sev of vuln.severity) {
        const score = sev.score ? parseFloat(sev.score) : undefined;
        const rating: SeverityRating = { system: sev.type };
        if (score !== undefined) rating.score = score;
        rating.label = this.normalizeSeverityLabel(sev.type, score);
        severities.push(rating);
      }
    }

    const references: Reference[] = [];
    if (vuln.references) {
      for (const ref of vuln.references) {
        references.push({
          type: ref.type,
          url: ref.url,
        });
      }
    }

    // Add CVE/GHSA references from ID
    if (vuln.id.startsWith("CVE-")) {
      references.push({
        type: "CVE",
        url: `https://cve.mitre.org/cgi-bin/cvename.cgi?name=${vuln.id}`,
      });
    } else if (vuln.id.startsWith("GHSA-")) {
      references.push({ type: "GHSA", url: `https://github.com/advisories/${vuln.id}` });
    }

    const result: Advisory = {
      id: vuln.id,
      summary: vuln.summary ?? "",
      ecosystem,
      packageName,
      affectedRanges,
      severities,
      references,
    };

    if (vuln.details !== undefined) result.details = vuln.details;
    if (vuln.published !== undefined) result.publishedAt = vuln.published;
    if (vuln.modified !== undefined) result.modifiedAt = vuln.modified;
    if (vuln.withdrawn !== undefined) result.withdrawn = !!vuln.withdrawn;

    return result;
  }

  private normalizeSeverityLabel(type: string, score?: number): string {
    if (type === "CVSS_V3" || type === "CVSS_V4") {
      if (score === undefined) return "UNKNOWN";
      if (score >= 9.0) return "CRITICAL";
      if (score >= 7.0) return "HIGH";
      if (score >= 4.0) return "MEDIUM";
      if (score > 0.0) return "LOW";
      return "NONE";
    }
    if (type === "GITHUB") {
      return score ? (score >= 7 ? "HIGH" : score >= 4 ? "MEDIUM" : "LOW") : "UNKNOWN";
    }
    return "UNKNOWN";
  }

  private mapHttpStatusToCode(status: number): AdvisoryErrorCode {
    if (status === 404) return "not_found";
    if (status === 429) return "rate_limited";
    if (status === 401) return "unauthorized";
    if (status === 403) return "forbidden";
    if (status >= 500) return "server_error";
    return "unknown";
  }

  private chunkArray<T>(array: T[], size: number): T[][] {
    const chunks: T[][] = [];
    for (let i = 0; i < array.length; i += size) {
      chunks.push(array.slice(i, i + size));
    }
    return chunks;
  }

  private sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  clearCache(): void {
    this.cache.clear();
  }
}
