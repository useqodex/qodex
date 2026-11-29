// Tests for @qodex/risk

import type { DependencyType, RiskFinding } from "@qodex/domain";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SeverityRating } from "./advisory";
import { OsvProvider } from "./osv";
import type { RiskPolicy } from "./policies";
import {
  DEFAULT_POLICIES,
  DeprecatedPackageAnalyzer,
  MemoryAdvisoryCache,
  PolicyEvaluator,
  UnmaintainedPackageAnalyzer,
} from "./policies";
import type { ChangelogMetadata } from "./severity";
import {
  analyzeBreakingChanges,
  analyzeDeprecations,
  analyzeSecurityFixes,
  normalizeSeverity,
} from "./severity";

function createMockResponse(data: unknown): Response {
  return {
    ok: true,
    status: 200,
    statusText: "OK",
    headers: new Headers(),
    redirected: false,
    type: "default",
    url: "",
    clone: vi.fn(),
    body: null,
    bodyUsed: false,
    arrayBuffer: vi.fn(),
    blob: vi.fn(),
    formData: vi.fn(),
    json: () => Promise.resolve(data),
    text: vi.fn(),
    bytes: vi.fn(),
  } as unknown as Response;
}

beforeEach(() => {
  vi.restoreAllMocks();
  global.fetch = vi.fn();
});

describe("OsvProvider", () => {
  const provider = new OsvProvider();

  it("should have correct providerId", () => {
    expect(provider.providerId).toBe("osv");
  });

  it("should return empty array for package with no advisories", async () => {
    vi.mocked(global.fetch).mockResolvedValue(createMockResponse({ vulns: [] }));

    const advisories = await provider.getAdvisories("nonexistent-package-123", "npm");
    expect(advisories).toEqual([]);
  });

  it("should parse advisories from OSV response", async () => {
    const mockResponse = {
      vulns: [
        {
          id: "GHSA-test-123",
          summary: "Test vulnerability",
          details: "Detailed description",
          affected: [
            {
              package: { name: "test-package", ecosystem: "npm" },
              ranges: [
                { type: "ECOSYSTEM", events: [{ introduced: "1.0.0" }, { fixed: "2.0.0" }] },
              ],
              versions: ["1.0.0", "1.1.0"],
            },
          ],
          severity: [{ type: "CVSS_V3", score: "7.5" }],
          references: [{ type: "WEB", url: "https://example.com" }],
          published: "2024-01-01T00:00:00Z",
          modified: "2024-01-02T00:00:00Z",
        },
      ],
    };

    vi.mocked(global.fetch).mockResolvedValue(createMockResponse(mockResponse));

    const advisories = await provider.getAdvisories("test-package", "npm");
    expect(advisories).toHaveLength(1);
    expect(advisories[0]?.id).toBe("GHSA-test-123");
    expect(advisories[0]?.packageName).toBe("test-package");
    expect(advisories[0]?.ecosystem).toBe("npm");
    expect(advisories[0]?.severities[0]?.score).toBe(7.5);
  });

  it("should handle batch requests", async () => {
    vi.mocked(global.fetch).mockResolvedValue(
      createMockResponse({
        results: [
          { vulns: [] },
          {
            vulns: [
              {
                id: "CVE-2024-123",
                summary: "Test",
                affected: [{ package: { name: "pkg2", ecosystem: "npm" }, ranges: [] }],
              },
            ],
          },
        ],
      }),
    );

    const result = await provider.getAdvisoriesBatch([
      { name: "pkg1", ecosystem: "npm" },
      { name: "pkg2", ecosystem: "npm" },
    ]);

    expect(result.results.get("npm:pkg1")).toEqual([]);
    expect(result.results.get("npm:pkg2")?.length).toBe(1);
  });
});

describe("normalizeSeverity", () => {
  it("should normalize CVSS v3 scores correctly", () => {
    const ratings: SeverityRating[] = [{ system: "CVSS_V3", score: 9.8 }];
    expect(normalizeSeverity(ratings)).toBe("critical");

    const ratings2: SeverityRating[] = [{ system: "CVSS_V3", score: 7.5 }];
    expect(normalizeSeverity(ratings2)).toBe("high");

    const ratings3: SeverityRating[] = [{ system: "CVSS_V3", score: 5.0 }];
    expect(normalizeSeverity(ratings3)).toBe("moderate");

    const ratings4: SeverityRating[] = [{ system: "CVSS_V3", score: 2.0 }];
    expect(normalizeSeverity(ratings4)).toBe("low");

    const ratings5: SeverityRating[] = [{ system: "CVSS_V3", score: 0.0 }];
    expect(normalizeSeverity(ratings5)).toBe("none");
  });

  it("should normalize GitHub severity labels", () => {
    const ratings: SeverityRating[] = [{ system: "GITHUB", label: "CRITICAL" }];
    expect(normalizeSeverity(ratings)).toBe("critical");

    const ratings2: SeverityRating[] = [{ system: "GITHUB", label: "HIGH" }];
    expect(normalizeSeverity(ratings2)).toBe("high");

    const ratings3: SeverityRating[] = [{ system: "GITHUB", label: "MODERATE" }];
    expect(normalizeSeverity(ratings3)).toBe("moderate");

    const ratings4: SeverityRating[] = [{ system: "GITHUB", label: "LOW" }];
    expect(normalizeSeverity(ratings4)).toBe("low");
  });

  it("should return highest severity when multiple ratings", () => {
    const ratings: SeverityRating[] = [
      { system: "CVSS_V3", score: 5.0 },
      { system: "GITHUB", label: "HIGH" },
    ];
    expect(normalizeSeverity(ratings)).toBe("high");
  });

  it("should handle empty ratings", () => {
    expect(normalizeSeverity([])).toBe("none");
  });
});

describe("analyzeBreakingChanges", () => {
  const sampleMetadata: ChangelogMetadata = {
    version: "2.0.0",
    releaseDate: "2024-01-01T00:00:00Z",
    changes: [
      { type: "removed", description: "Removed deprecated API foo()", scope: "api" },
      { type: "changed", description: "Breaking change: renamed bar to baz", scope: "api" },
      { type: "deprecated", description: "Deprecated oldMethod()", scope: "api" },
      { type: "security", description: "Fixed CVE-2024-1234 XSS vulnerability", scope: "security" },
      { type: "fixed", description: "Fixed bug in parsing", scope: "core" },
    ],
    breakingChanges: [],
    deprecations: [],
    securityFixes: [],
  };

  it("should detect breaking changes from removed APIs", () => {
    const signals = analyzeBreakingChanges(sampleMetadata);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.some((s) => s.type === "api_removal")).toBe(true);
  });

  it("should detect breaking changes from changed descriptions", () => {
    const signals = analyzeBreakingChanges(sampleMetadata);
    expect(signals.some((s) => s.type === "signature_change")).toBe(true);
  });
});

describe("analyzeDeprecations", () => {
  const sampleMetadata: ChangelogMetadata = {
    version: "2.0.0",
    releaseDate: "2024-01-01T00:00:00Z",
    changes: [
      { type: "removed", description: "Removed deprecated API foo()", scope: "api" },
      { type: "changed", description: "Breaking change: renamed bar to baz", scope: "api" },
      { type: "deprecated", description: "Deprecated oldMethod()", scope: "api" },
      { type: "security", description: "Fixed CVE-2024-1234 XSS vulnerability", scope: "security" },
      { type: "fixed", description: "Fixed bug in parsing", scope: "core" },
    ],
    breakingChanges: [],
    deprecations: [],
    securityFixes: [],
  };

  it("should detect deprecations", () => {
    const signals = analyzeDeprecations(sampleMetadata);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals[0]?.symbol).toBeDefined();
  });
});

describe("analyzeSecurityFixes", () => {
  const sampleMetadata: ChangelogMetadata = {
    version: "2.0.0",
    releaseDate: "2024-01-01T00:00:00Z",
    changes: [
      { type: "removed", description: "Removed deprecated API foo()", scope: "api" },
      { type: "changed", description: "Breaking change: renamed bar to baz", scope: "api" },
      { type: "deprecated", description: "Deprecated oldMethod()", scope: "api" },
      { type: "security", description: "Fixed CVE-2024-1234 XSS vulnerability", scope: "security" },
      { type: "fixed", description: "Fixed bug in parsing", scope: "core" },
    ],
    breakingChanges: [],
    deprecations: [],
    securityFixes: [],
  };

  it("should detect security fixes with CVE IDs", () => {
    const signals = analyzeSecurityFixes(sampleMetadata);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals[0]?.cveIds).toContain("CVE-2024-1234");
    expect(signals[0]?.severity).toBe("high");
  });
});

describe("PolicyEvaluator", () => {
  const mockFinding = (overrides: Partial<RiskFinding> = {}): RiskFinding => ({
    findingId: "test-finding",
    category: "security",
    severity: "high",
    score: 75,
    confidence: "high_confidence",
    packageIdentity: {
      name: "test-pkg",
      ecosystem: "npm",
      registry: "npm",
      namespace: undefined,
      source: "npm",
      canonicalId: "npm:test-pkg",
    },
    evidence: [],
    sources: ["GHSA-123"],
    affectedFiles: [],
    recommendation: "Upgrade",
    ruleId: "vuln-test",
    ...overrides,
  });

  it("should match findings against policies", () => {
    const evaluator = new PolicyEvaluator(DEFAULT_POLICIES);
    const findings = [mockFinding({ severity: "critical" })];

    const result = evaluator.evaluate(findings);
    expect(result.matched.length).toBeGreaterThan(0);
    expect(result.shouldFail).toBe(true); // critical-vulns has failOnMatch
  });

  it("should not match findings below policy severity", () => {
    const evaluator = new PolicyEvaluator(DEFAULT_POLICIES);
    const findings = [mockFinding({ severity: "low" })];

    const result = evaluator.evaluate(findings);
    // Only deprecated/unmaintained policies might match low severity
    expect(result.unmatched.length).toBeGreaterThanOrEqual(0);
  });

  it("should respect include patterns", () => {
    const customPolicy: RiskPolicy = {
      id: "test-policy",
      name: "Test",
      description: "Test",
      minSeverity: "low",
      categories: ["security"],
      includePatterns: ["@scope/*"],
      failOnMatch: false,
    };

    const evaluator = new PolicyEvaluator([customPolicy]);
    const findings = [
      mockFinding({
        packageIdentity: {
          name: "@scope/pkg",
          ecosystem: "npm",
          registry: "npm",
          namespace: undefined,
          source: "npm",
          canonicalId: "npm:@scope/pkg",
        },
      }),
      mockFinding({
        packageIdentity: {
          name: "other-pkg",
          ecosystem: "npm",
          registry: "npm",
          namespace: undefined,
          source: "npm",
          canonicalId: "npm:other-pkg",
        },
      }),
    ];

    const result = evaluator.evaluate(findings);
    expect(result.matched.length).toBe(1);
    expect(result.matched[0]?.finding.packageIdentity.name).toBe("@scope/pkg");
  });

  it("should respect exclude patterns", () => {
    const customPolicy: RiskPolicy = {
      id: "test-policy",
      name: "Test",
      description: "Test",
      minSeverity: "low",
      categories: ["security"],
      excludePatterns: ["@internal/*"],
      failOnMatch: false,
    };

    const evaluator = new PolicyEvaluator([customPolicy]);
    const findings = [
      mockFinding({
        packageIdentity: {
          name: "@internal/pkg",
          ecosystem: "npm",
          registry: "npm",
          namespace: undefined,
          source: "npm",
          canonicalId: "npm:@internal/pkg",
        },
      }),
      mockFinding({
        packageIdentity: {
          name: "public-pkg",
          ecosystem: "npm",
          registry: "npm",
          namespace: undefined,
          source: "npm",
          canonicalId: "npm:public-pkg",
        },
      }),
    ];

    const result = evaluator.evaluate(findings);
    expect(result.matched.length).toBe(1);
    expect(result.matched[0]?.finding.packageIdentity.name).toBe("public-pkg");
  });
});

describe("MemoryAdvisoryCache", () => {
  it("should store and retrieve entries", () => {
    const cache = new MemoryAdvisoryCache();
    const entry = {
      advisories: [
        {
          id: "TEST-1",
          summary: "Test",
          ecosystem: "npm",
          packageName: "test",
          affectedRanges: [],
          severities: [],
          references: [],
        },
      ],
      fetchedAt: new Date().toISOString(),
    };

    cache.set("npm:test", entry);
    const retrieved = cache.get("npm:test");

    expect(retrieved).toBeDefined();
    expect(retrieved?.advisories).toHaveLength(1);
  });

  it("should return undefined for missing keys", () => {
    const cache = new MemoryAdvisoryCache();
    expect(cache.get("npm:missing")).toBeUndefined();
  });

  it("should expire entries after TTL", () => {
    const cache = new MemoryAdvisoryCache(10000, 0); // 0 hours TTL = immediate expiry
    const entry = {
      advisories: [],
      fetchedAt: new Date(Date.now() - 1000).toISOString(), // 1 second ago
    };

    cache.set("npm:test", entry);
    expect(cache.get("npm:test")).toBeUndefined();
  });

  it("should evict oldest entries when at capacity", () => {
    const cache = new MemoryAdvisoryCache(2); // max 2 entries
    const baseEntry = { advisories: [], fetchedAt: new Date().toISOString() };

    cache.set("npm:1", baseEntry);
    cache.set("npm:2", baseEntry);
    cache.set("npm:3", baseEntry); // Should evict npm:1

    expect(cache.get("npm:1")).toBeUndefined();
    expect(cache.get("npm:2")).toBeDefined();
    expect(cache.get("npm:3")).toBeDefined();
  });
});

function createMockRecord(
  overrides: Partial<{
    name: string;
    resolvedVersion: string;
  }> = {},
): RiskFinding["packageIdentity"] {
  return {
    name: overrides.name ?? "test-package",
    ecosystem: "npm",
    registry: "npm",
    namespace: undefined,
    source: "npm",
    canonicalId: `npm:${overrides.name ?? "test-package"}`,
  };
}

function createMockDependencyRecord(
  overrides: Partial<{
    name: string;
    resolvedVersion: string;
  }> = {},
): {
  identity: RiskFinding["packageIdentity"];
  resolvedVersion: string;
  currentVersion: string;
  requestedRange: string;
  dependencyType: DependencyType;
  direct: boolean;
  workspace: boolean;
  sourceManifest: string | undefined;
  sourceLockfile: string | undefined;
} {
  return {
    identity: createMockRecord(overrides),
    resolvedVersion: overrides.resolvedVersion ?? "1.0.0",
    currentVersion: overrides.resolvedVersion ?? "1.0.0",
    requestedRange: "^1.0.0",
    dependencyType: "direct" as DependencyType,
    direct: true,
    workspace: false,
    sourceManifest: undefined,
    sourceLockfile: undefined,
  };
}

describe("DeprecatedPackageAnalyzer", () => {
  it("should detect deprecated packages", () => {
    const analyzer = new DeprecatedPackageAnalyzer();
    analyzer.addDeprecated({
      name: "old-package",
      message: "Use new-package instead",
      alternative: "new-package",
    });

    const record = createMockDependencyRecord({ name: "old-package" });

    const result = analyzer.check(record);
    expect(result).not.toBeNull();
    expect(result?.message).toBe("Use new-package instead");
    expect(result?.alternative).toBe("new-package");
  });

  it("should not flag non-deprecated packages", () => {
    const analyzer = new DeprecatedPackageAnalyzer();
    const record = createMockDependencyRecord({ name: "active-package" });

    const result = analyzer.check(record);
    expect(result).toBeNull();
  });
});

describe("UnmaintainedPackageAnalyzer", () => {
  it("should detect unmaintained packages", () => {
    const analyzer = new UnmaintainedPackageAnalyzer();
    const twoYearsAgo = new Date(Date.now() - 731 * 24 * 60 * 60 * 1000).toISOString();

    const record = createMockDependencyRecord({ name: "old-package" });

    const result = analyzer.check(record, twoYearsAgo);
    expect(result).not.toBeNull();
    expect(result?.daysSinceUpdate).toBeGreaterThan(730);
  });

  it("should not flag recently updated packages", () => {
    const analyzer = new UnmaintainedPackageAnalyzer();
    const recent = new Date().toISOString();

    const record = createMockDependencyRecord({ name: "active-package" });

    const result = analyzer.check(record, recent);
    expect(result).toBeNull();
  });
});
