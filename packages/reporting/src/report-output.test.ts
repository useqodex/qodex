import { describe, expect, it } from "vitest";
import { renderCheckRunOutput } from "./checks.js";
import { DashboardRenderer } from "./dashboard.js";
import { renderGitHubSummary } from "./github.js";
import { renderPRComment } from "./pr-comment.js";
import { PRUpdateRenderer } from "./pr-update.js";
import { ReleaseNoteRenderer } from "./release.js";
import type { Report } from "./types.js";

describe("report output", () => {
  it("renders findings as text without Qodex icons or tables", () => {
    const report = {
      title: "Qodex / Risk Assessment",
      status: "failed",
      summary: [{ label: "Risk score", value: "high" }],
      sections: [],
      findings: [
        {
          id: "finding-1",
          category: "vulnerability",
          severity: "high",
          package: "example",
          title: "Upgrade required",
        },
        {
          id: "update-1",
          category: "update",
          severity: "moderate",
          package: "sample-package",
          title: "sample-package: 1.0.0 -> 2.0.0",
          recommendation: "Update to the target version",
        },
      ],
      execution: {
        version: "0.1.0",
        startTime: "2025-01-01T00:00:00.000Z",
        durationMs: 1200,
        mode: "risk",
      },
    } satisfies Report;

    const checkRun = renderCheckRunOutput(report);
    const outputs = [
      checkRun.summary,
      checkRun.text,
      renderGitHubSummary(report),
      renderPRComment(report),
    ];

    for (const output of outputs) {
      expect(output).not.toMatch(
        /<table|<img|\.github\/assets\/qodex|raw\.githubusercontent\.com\/useqodex\/qodex/i,
      );
      expect(output).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    }
    for (const output of outputs.slice(1)) {
      expect(output).toContain("Upgrade required");
    }
  });

  it("renders update, dashboard, and release reports without tables or icons", () => {
    const update = new PRUpdateRenderer().render({
      header: {
        title: "Dependency updates",
        strategy: "security-first",
        mode: "dry-run",
        baseBranch: "main",
        headBranch: "updates",
        repository: "useqodex/qodex",
      },
      dependencies: [
        {
          package: "sample-package",
          type: "production",
          updateType: "minor",
          currentVersion: "1.0.0",
          targetVersion: "2.0.0",
          change: "1.0.0 -> 2.0.0",
          pending: "ready",
        },
      ],
      warnings: [],
      notes: [],
      changelogs: [],
      configuration: {
        updateRules: [{ pattern: "*", rule: "group", value: "dependencies" }],
        groupRules: [],
        approvalRules: [],
      },
      controls: [],
      footer: {
        generatedBy: "Qodex",
        version: "0.1.0",
        timestamp: "2025-01-01T00:00:00.000Z",
        links: [],
      },
    });
    const dashboard = new DashboardRenderer().render({
      title: "Dependency Dashboard",
      header: {
        repository: "useqodex/qodex",
        lastUpdated: "2025-01-01",
        configurationStatus: "ok",
        configurationWarnings: [],
      },
      sections: [
        {
          id: "open-updates",
          title: "Open Updates",
          condition: "always",
          items: [
            {
              id: "sample-package",
              package: "sample-package",
              type: "production",
              updateType: "minor",
              currentVersion: "1.0.0",
              targetVersion: "2.0.0",
              status: "Ready",
            },
          ],
        },
      ],
      footer: {
        generatedBy: "Qodex",
        version: "0.1.0",
        timestamp: "2025-01-01T00:00:00.000Z",
        links: [],
      },
    });
    const release = new ReleaseNoteRenderer().render({
      version: "1.0.0",
      releaseType: "minor",
      title: "Qodex 1.0.0",
      highlights: [],
      newFeatures: [],
      improvements: [],
      bugFixes: [],
      securityChanges: [],
      breakingChanges: [],
      dependencies: [{ title: "sample-package", description: "Updated" }],
      documentation: [],
      otherChanges: [],
      assets: [
        {
          name: "qodex.zip",
          url: "https://example.com/qodex.zip",
          platform: "Windows",
          size: 1024,
        },
      ],
      knownIssues: [],
      contributors: [],
      date: "2025-01-01",
    });

    for (const output of [update, dashboard, release]) {
      expect(output).toContain("sample-package");
      expect(output).not.toMatch(
        /<table|<img|https:\/\/raw\.githubusercontent\.com\/useqodex\/qodex/i,
      );
      expect(output).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
      expect(output).not.toMatch(/\|[ \t]*[-:]{3,}[ \t]*\|/);
    }
  });
});
