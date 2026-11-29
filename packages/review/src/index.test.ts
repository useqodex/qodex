import { describe, expect, it } from "vitest";
import { reviewCompatibility, reviewRegression, reviewSecurity } from "./compatibility-review";
import {
  createInlineComments,
  deduplicateFindings,
  mapFindingsToDiffPositions,
} from "./deduplication";
import {
  reviewDependencies,
  reviewLockfileChanges,
  reviewManifestChanges,
} from "./dependency-review";
import { formatPRSummaryMarkdown, generatePRSummary } from "./pr-summary";
import type {
  CompatibilityResult,
  DependencyChange,
  GitDiffEntry,
  ReviewContext,
  ReviewFinding,
} from "./types";

function createMockContext(overrides: Partial<ReviewContext> = {}): ReviewContext {
  return {
    repositorySnapshot: {
      path: "/test",
      commit: "abc123",
      branch: "main",
      digest: "sha256:abc",
      capturedAt: new Date().toISOString(),
    },
    baseCommit: "base",
    headCommit: "head",
    diffEntries: [],
    dependencyChanges: [],
    riskFindings: [],
    ciFindings: [],
    ...overrides,
  };
}

function createMockDependencyChange(overrides: Partial<DependencyChange> = {}): DependencyChange {
  return {
    packageIdentity: {
      ecosystem: "npm",
      registry: "https://registry.npmjs.org",
      namespace: undefined,
      name: "lodash",
      source: "npm",
      canonicalId: "npm/lodash",
    },
    changeType: "updated",
    currentVersion: "4.17.21",
    previousVersion: "4.17.20",
    isDirect: true,
    isDevDependency: false,
    isPeerDependency: false,
    ...overrides,
  };
}

function createMockDiffEntry(overrides: Partial<GitDiffEntry> = {}): GitDiffEntry {
  return {
    filePath: "package.json",
    changeType: "modified",
    hunks: [
      {
        oldStart: 1,
        oldLines: 10,
        newStart: 1,
        newLines: 12,
        lines: [
          { type: "context", content: '  "dependencies": {', oldLineNumber: 1, newLineNumber: 1 },
          { type: "added", content: '    "lodash": "^4.17.21",', newLineNumber: 2 },
          {
            type: "context",
            content: '    "react": "^18.0.0"',
            oldLineNumber: 2,
            newLineNumber: 3,
          },
        ],
      },
    ],
    language: "javascript",
    ...overrides,
  };
}

describe("dependency-review", () => {
  it("should detect added dependency", () => {
    const context = createMockContext({
      dependencyChanges: [
        createMockDependencyChange({
          changeType: "added",
          previousVersion: undefined,
          currentVersion: "1.0.0",
        }),
      ],
    });

    const findings = reviewDependencies(context);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].category).toBe("dependency");
    expect(findings[0].ruleId).toBe("dependency-added");
  });

  it("should detect updated dependency with major version", () => {
    const context = createMockContext({
      dependencyChanges: [
        createMockDependencyChange({
          changeType: "updated",
          previousVersion: "3.0.0",
          currentVersion: "4.0.0",
        }),
      ],
    });

    const findings = reviewDependencies(context);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].severity).toBe("high");
    expect(findings[0].ruleId).toBe("dependency-updated");
  });

  it("should detect removed dependency", () => {
    const context = createMockContext({
      dependencyChanges: [
        createMockDependencyChange({
          changeType: "removed",
          currentVersion: undefined,
          previousVersion: "1.0.0",
        }),
      ],
    });

    const findings = reviewDependencies(context);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].ruleId).toBe("dependency-removed");
  });

  it("should review manifest changes", () => {
    const context = createMockContext({
      diffEntries: [
        {
          filePath: "package.json",
          changeType: "modified",
          hunks: [],
          language: "json",
        },
      ],
      dependencyChanges: Array.from({ length: 15 }, (_, i) =>
        createMockDependencyChange({
          changeType: "added",
          currentVersion: "1.0.0",
          previousVersion: undefined,
          packageIdentity: { ...createMockDependencyChange().packageIdentity, name: `pkg-${i}` },
        }),
      ),
    });

    const findings = reviewManifestChanges(context);
    const bulkFinding = findings.find((f) => f.ruleId === "manifest-bulk-add");
    expect(bulkFinding).toBeDefined();
    expect(bulkFinding?.severity).toBe("medium");
  });

  it("should review lockfile changes", () => {
    const context = createMockContext({
      diffEntries: [
        {
          filePath: "package-lock.json",
          changeType: "modified",
          hunks: [
            {
              oldStart: 1,
              oldLines: 10,
              newStart: 1,
              newLines: 30,
              lines: Array.from({ length: 25 }, (_, i) => ({
                type: "added" as const,
                content: `    "pkg-${i}": { "version": "1.0.0" }`,
                newLineNumber: i + 2,
              })),
            },
          ],
          language: "json",
        },
      ],
    });

    const findings = reviewLockfileChanges(context);
    const bulkFinding = findings.find((f) => f.ruleId === "lockfile-bulk-add");
    expect(bulkFinding).toBeDefined();
  });
});

describe("compatibility-review", () => {
  it("should detect unsatisfied peer dependency", () => {
    const compatResults: CompatibilityResult[] = [
      {
        packageName: "react",
        currentVersion: "17.0.0",
        requiredRange: ">=18.0.0",
        satisfied: false,
        peerDependencies: [],
      },
    ];

    const findings = reviewCompatibility(compatResults);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].category).toBe("compatibility");
    expect(findings[0].severity).toBe("high");
    expect(findings[0].ruleId).toBe("peer-dep-unsatisfied");
  });

  it("should detect peer dependency conflict", () => {
    const compatResults: CompatibilityResult[] = [
      {
        packageName: "react",
        currentVersion: "18.0.0",
        requiredRange: ">=18.0.0",
        satisfied: true,
        peerDependencies: [
          {
            packageName: "react-dom",
            requiredRange: "17.x",
            installedVersion: "18.0.0",
            dependentPackage: "some-package",
          },
        ],
      },
    ];

    const findings = reviewCompatibility(compatResults);
    expect(findings.length).toBeGreaterThan(0);
    expect(findings[0].ruleId).toBe("peer-dep-conflict");
  });

  it("should filter security advisories by severity threshold", () => {
    const advisories = [
      {
        packageName: "lodash",
        version: "4.17.20",
        advisories: [
          {
            id: "CVE-1",
            source: "npm",
            severity: "critical" as const,
            title: "Critical vuln",
            description: "desc",
            affectedVersions: "<4.17.21",
            fixedVersions: ["4.17.21"],
            references: [],
            publishedAt: "2024-01-01",
          },
          {
            id: "CVE-2",
            source: "npm",
            severity: "low" as const,
            title: "Low vuln",
            description: "desc",
            affectedVersions: "<4.17.20",
            fixedVersions: ["4.17.20"],
            references: [],
            publishedAt: "2024-01-01",
          },
        ],
      },
    ];

    const findingsHigh = reviewSecurity(advisories, { severityThreshold: "high" });
    expect(findingsHigh.length).toBe(1);
    expect(findingsHigh[0].severity).toBe("critical");

    const findingsLow = reviewSecurity(advisories, { severityThreshold: "low" });
    expect(findingsLow.length).toBe(2);
  });

  it("should detect regression signals above confidence threshold", () => {
    const signals = [
      {
        type: "test-failure" as const,
        description: "Test failed",
        confidence: 0.9,
        affectedTests: ["test1"],
        affectedFiles: ["src/file.ts"],
      },
      {
        type: "flaky-test" as const,
        description: "Flaky test",
        confidence: 0.5,
        affectedTests: ["test2"],
        affectedFiles: ["src/file2.ts"],
      },
    ];

    const findings = reviewRegression(signals, createMockContext(), { confidenceThreshold: 0.7 });
    expect(findings.length).toBe(1);
    expect(findings[0].ruleId).toBe("regression-test-failure");
  });
});

describe("deduplication", () => {
  it("should deduplicate findings with same key", () => {
    const findings: ReviewFinding[] = [
      {
        id: "1",
        category: "dependency",
        severity: "high",
        title: "Test",
        description: "Test",
        ruleId: "dep-test",
        metadata: { packageName: "lodash" },
        evidence: [],
      },
      {
        id: "2",
        category: "dependency",
        severity: "medium",
        title: "Test",
        description: "Test",
        ruleId: "dep-test",
        metadata: { packageName: "lodash" },
        evidence: [],
      },
    ];

    const deduplicated = deduplicateFindings(findings);
    expect(deduplicated.length).toBe(1);
    expect(deduplicated[0].severity).toBe("high");
  });

  it("should map findings to diff positions", () => {
    const findings: ReviewFinding[] = [
      {
        id: "1",
        category: "dependency",
        severity: "high",
        title: "Test",
        description: "Test",
        filePath: "package.json",
        line: 2,
        ruleId: "dep-test",
        evidence: [],
        metadata: {},
      },
    ];

    const diffEntries = [createMockDiffEntry()];
    const positions = mapFindingsToDiffPositions(findings, diffEntries);
    expect(positions.has("1")).toBe(true);
    expect(positions.get("1")?.length).toBeGreaterThan(0);
  });

  it("should create inline comments", () => {
    const findings: ReviewFinding[] = [
      {
        id: "1",
        category: "dependency",
        severity: "high",
        title: "Test finding",
        description: "Test description",
        filePath: "package.json",
        line: 2,
        suggestion: "Test suggestion",
        ruleId: "dep-test",
        evidence: [{ evidenceId: "ev1", source: "test", description: "Evidence 1" }],
        metadata: {},
      },
    ];

    const diffEntries = [createMockDiffEntry()];
    const positions = mapFindingsToDiffPositions(findings, diffEntries);
    const comments = createInlineComments(findings, positions);

    expect(comments.length).toBeGreaterThan(0);
    expect(comments[0].findingId).toBe("1");
    expect(comments[0].body).toContain("Test finding");
    expect(comments[0].body).toContain("Test suggestion");
  });
});

describe("pr-summary", () => {
  it("should generate PR summary with correct counts", () => {
    const findings: ReviewFinding[] = [
      {
        id: "1",
        category: "dependency",
        severity: "critical",
        title: "t",
        description: "d",
        evidence: [],
        ruleId: "r1",
        metadata: {},
      },
      {
        id: "2",
        category: "security",
        severity: "high",
        title: "t",
        description: "d",
        evidence: [],
        ruleId: "r2",
        metadata: {},
      },
      {
        id: "3",
        category: "dependency",
        severity: "medium",
        title: "t",
        description: "d",
        evidence: [],
        ruleId: "r3",
        metadata: {},
      },
      {
        id: "4",
        category: "regression",
        severity: "low",
        title: "t",
        description: "d",
        evidence: [],
        ruleId: "r4",
        metadata: {},
      },
    ];

    const context = createMockContext();
    const summary = generatePRSummary(findings, context);

    expect(summary.totalFindings).toBe(4);
    expect(summary.findingsBySeverity.critical).toBe(1);
    expect(summary.findingsBySeverity.high).toBe(1);
    expect(summary.findingsBySeverity.medium).toBe(1);
    expect(summary.findingsBySeverity.low).toBe(1);
    expect(summary.findingsByCategory.dependency).toBe(2);
    expect(summary.findingsByCategory.security).toBe(1);
    expect(summary.findingsByCategory.regression).toBe(1);
  });

  it("should format markdown summary", () => {
    const findings: ReviewFinding[] = [
      {
        id: "1",
        category: "dependency",
        severity: "high",
        title: "Test",
        description: "Test",
        evidence: [],
        ruleId: "r1",
        metadata: {},
      },
    ];

    const context = createMockContext();
    const summary = generatePRSummary(findings, context);
    const markdown = formatPRSummaryMarkdown(summary);

    expect(markdown).toContain("Qodex / Code Review");
    expect(markdown).toContain("Total findings        1");
    expect(markdown).toContain("high                1");
  });

  it("should recommend request-changes for critical findings", () => {
    const findings: ReviewFinding[] = [
      {
        id: "1",
        category: "security",
        severity: "critical",
        title: "Critical",
        description: "Critical vuln",
        evidence: [],
        ruleId: "r1",
        metadata: {},
      },
    ];

    const context = createMockContext();
    const summary = generatePRSummary(findings, context);
    expect(summary.recommendation).toBe("request-changes");
  });

  it("should recommend approve for low findings", () => {
    const findings: ReviewFinding[] = [
      {
        id: "1",
        category: "dependency",
        severity: "low",
        title: "Minor",
        description: "Minor dep",
        evidence: [],
        ruleId: "r1",
        metadata: {},
      },
    ];

    const context = createMockContext();
    const summary = generatePRSummary(findings, context);
    expect(summary.recommendation).toBe("approve");
  });
});
