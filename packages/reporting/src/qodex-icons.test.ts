import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { renderCheckRunOutput } from "./checks.js";
import { renderGitHubSummary } from "./github.js";
import {
  createFindingTableRows,
  qodexProvidedIcons,
  qodexReportIcons,
  qodexSeverityIcons,
  qodexStatusIcons,
  renderFindingTableHtml,
} from "./qodex-icons.js";
import type { Report } from "./types.js";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../../");

describe("Qodex GitHub icons and finding tables", () => {
  it("includes local SVG assets for every provided icon", () => {
    const iconSources = Object.values(qodexProvidedIcons)
      .flatMap((markup) => [...markup.matchAll(/src="[^"]*\/([^/"]+\.svg)"/g)])
      .map((match) => match[1]);

    expect(iconSources.length).toBeGreaterThan(0);
    for (const source of iconSources.filter((value): value is string => value !== undefined)) {
      expect(existsSync(resolve(repositoryRoot, ".github", "assets", "qodex", source))).toBe(true);
    }
  });

  it("uses transparent Lucide SVGs without icon backgrounds", () => {
    const iconSources = Object.values(qodexProvidedIcons)
      .flatMap((markup) => [...markup.matchAll(/src="[^"]*\/([^/"]+\.svg)"/g)])
      .map((match) => match[1])
      .filter((source): source is string => source !== undefined);

    for (const source of iconSources) {
      const svg = readFileSync(
        resolve(repositoryRoot, ".github", "assets", "qodex", source),
        "utf8",
      );
      expect(svg).toContain('fill="none"');
      expect(svg).toContain('stroke="currentColor"');
      expect(svg).not.toMatch(/background(?:-color)?=/i);
      expect(svg).not.toMatch(/<rect[^>]*width="24"[^>]*height="24"/);
    }
  });

  it("uses Qodex-hosted SVG icons rather than emoji or third-party URLs", () => {
    const icons = [
      ...Object.values(qodexStatusIcons),
      ...Object.values(qodexSeverityIcons),
      ...Object.values(qodexProvidedIcons),
      ...Object.values(qodexReportIcons),
    ];

    for (const icon of icons) {
      expect(icon).toContain("https://raw.githubusercontent.com/useqodex/qodex/");
      expect(icon).toContain("/.github/assets/qodex/");
      expect(icon).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
      expect(icon).not.toContain("raw.githubusercontent.com/ctrf-io");
      expect(icon).not.toMatch(/background|border-radius|box-shadow/i);
    }

    const testTemplate = readFileSync(
      resolve(repositoryRoot, ".github", "templates", "qodex-test-report.hbs"),
      "utf8",
    );
    expect(testTemplate).not.toMatch(/background|border-radius|box-shadow/i);
  });

  it("renders detailed findings into native table rows and escapes cell markup", () => {
    const rows = createFindingTableRows([
      {
        id: "finding-1",
        category: "vulnerability",
        severity: "high",
        package: "pkg <one>",
        title: "Unsafe | release",
        file: "package-lock.json",
        line: 12,
        description: "<script>bad()</script>",
        recommendation: "Upgrade",
      },
    ]);

    expect(rows).toHaveLength(2);
    expect(rows[0]).toEqual([
      { data: "Severity", header: true },
      { data: "Category", header: true },
      { data: "Package", header: true },
      { data: "Finding", header: true },
      { data: "Location", header: true },
      { data: "Details", header: true },
      { data: "Recommendation", header: true },
    ]);
    expect(rows[1]).toEqual([
      `${qodexSeverityIcons.high} high`,
      "vulnerability",
      "pkg &lt;one&gt;",
      "Unsafe | release",
      "package-lock.json:12",
      "&lt;script&gt;bad()&lt;/script&gt;",
      "Upgrade",
    ]);

    const html = renderFindingTableHtml([
      {
        id: "finding-1",
        category: "vulnerability",
        severity: "high",
        package: "pkg <one>",
        title: "Unsafe | release",
        description: "<script>bad()</script>",
      },
    ]);
    expect(html).toContain("<table>");
    expect(html).toContain(qodexSeverityIcons.high);
    expect(html).toContain("pkg &lt;one&gt;");
    expect(html).not.toContain("<script>");
  });

  it("uses Qodex icons and a wide findings table in GitHub reports", () => {
    const report = {
      title: "Qodex / Risk Assessment",
      status: "failed",
      summary: [],
      sections: [],
      findings: [
        {
          id: "finding-1",
          category: "vulnerability",
          severity: "high",
          package: "example",
          title: "Upgrade required",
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
    const jobSummary = renderGitHubSummary(report);

    expect(checkRun.summary).toContain(qodexStatusIcons.failed);
    expect(checkRun.text).toContain("<table>");
    expect(checkRun.text).toContain(qodexSeverityIcons.high);
    expect(jobSummary).toContain(qodexStatusIcons.failed);
    expect(jobSummary).toContain("<table>");
    expect(jobSummary).toContain(qodexSeverityIcons.high);
    expect(checkRun.text).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
    expect(jobSummary).not.toMatch(/[\u{1F300}-\u{1FAFF}]/u);
  });
});
