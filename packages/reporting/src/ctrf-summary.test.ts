import { describe, expect, it } from "vitest";
import { normalizeCtrfGithubSummary } from "./ctrf-summary.js";

describe("normalizeCtrfGithubSummary", () => {
  it("uses the test runner name and renders report labels as plain text", () => {
    const summary = [
      "### Test Results",
      "",
      "![passed](https://ctrf.io/assets/github/check-circle.svg)  **377 passed**",
      "",
      "#### Details",
      "",
      "![tool](https://ctrf.io/assets/github/tools.svg)  junit-to-ctrf",
      "",
      "<details><summary><strong> Failed Tests </strong></summary>",
      "Failure details",
      "</details>",
    ].join("\n");

    const normalized = normalizeCtrfGithubSummary(summary);

    expect(normalized).toContain("Test Results");
    expect(normalized).toContain("Details");
    expect(normalized).toContain(
      "![passed](https://ctrf.io/assets/github/check-circle.svg)  377 passed",
    );
    expect(normalized).toContain("![tool](https://ctrf.io/assets/github/tools.svg)  Vitest");
    expect(normalized).toContain(" Failed Tests ");
    expect(normalized).toContain("Failure details");
    expect(normalized).not.toMatch(/^#{1,6}\s|\*\*|\*[^*]+\*|<\/?(?:details|summary|strong)>/m);
  });
});
