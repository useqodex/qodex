import { describe, expect, it } from "vitest";
import { normalizeCtrfGithubSummary } from "./ctrf-summary.js";

describe("normalizeCtrfGithubSummary", () => {
  it("shows a plain all-passed status without section headings", () => {
    const summary = [
      "### Test Results",
      "![passed](https://ctrf.io/assets/github/check-circle.svg)  **377 passed**",
      "",
      "#### Details",
      "",
      "![tests](https://ctrf.io/assets/github/beaker.svg)  377 tests",
      "![tool](https://ctrf.io/assets/github/tools.svg)  junit-to-ctrf",
    ].join("\n");

    const normalized = normalizeCtrfGithubSummary(summary);

    expect(normalized).not.toContain("Test Results");
    expect(normalized).not.toContain("Details");
    expect(normalized).toContain(
      "![passed](https://ctrf.io/assets/github/check-circle.svg)  All passed",
    );
    expect(normalized).toContain("All passed<br>\n![tests]");
    expect(normalized).toContain("![tests](https://ctrf.io/assets/github/beaker.svg)  377 tests");
    expect(normalized).toContain("![tool](https://ctrf.io/assets/github/tools.svg)  Vitest");
    expect(normalized).not.toContain("\n\n");
    expect(normalized).not.toMatch(/^#{1,6}\s|\*\*|\*[^*]+\*|<\/?(?:details|summary|strong)>/m);
  });

  it("orders the check, failures, and flaky warnings before test details", () => {
    const summary = [
      "### Test Results",
      "![failed](https://ctrf.io/assets/github/x-circle.svg)  **2 failed**",
      "![passed](https://ctrf.io/assets/github/check-circle.svg)  **375 passed**",
      "![alert](https://ctrf.io/assets/github/alert.svg)  **1 flaky**",
      "#### Details",
      "![tests](https://ctrf.io/assets/github/beaker.svg)  378 tests",
      "![tool](https://ctrf.io/assets/github/tools.svg)  junit-to-ctrf",
    ].join("\n");

    const normalized = normalizeCtrfGithubSummary(summary);
    const passedIndex = normalized.indexOf("check-circle.svg");
    const failedIndex = normalized.indexOf("x-circle.svg");
    const warningIndex = normalized.indexOf("alert.svg");
    const testsIndex = normalized.indexOf("beaker.svg");

    expect(passedIndex).toBeGreaterThanOrEqual(0);
    expect(failedIndex).toBeGreaterThan(passedIndex);
    expect(warningIndex).toBeGreaterThan(failedIndex);
    expect(testsIndex).toBeGreaterThan(warningIndex);
    expect(normalized).toContain("375 passed<br>\n![failed]");
    expect(normalized).toContain("1 flaky<br>\n![tests]");
    expect(normalized).toContain("375 passed");
    expect(normalized).toContain("2 failed");
    expect(normalized).toContain("1 flaky");
    expect(normalized).not.toContain("Test Results");
    expect(normalized).not.toContain("Details");
    expect(normalized).not.toContain("\n\n");
    expect(normalized).not.toMatch(/^#{1,6}\s|\*\*|\*[^*]+\*/m);
  });
});
