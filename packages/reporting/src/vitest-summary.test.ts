import { describe, expect, it } from "vitest";
import { renderVitestSummary } from "./vitest-summary.js";

describe("Vitest report summary", () => {
  it("renders test metrics and cases using Qodex icons and native tables", () => {
    const summary = renderVitestSummary([
      {
        startTime: 1000,
        success: false,
        numTotalTests: 2,
        numPassedTests: 1,
        numFailedTests: 1,
        numFailedTestSuites: 1,
        numPendingTests: 0,
        testResults: [
          {
            name: "src/example.test.ts",
            endTime: 4000,
            status: "failed",
            message: "",
            assertionResults: [
              {
                fullName: "passes",
                status: "passed",
                duration: 12.5,
                failureMessages: [],
              },
              {
                fullName: "fails <safely>",
                status: "failed",
                duration: 7,
                failureMessages: ["<script>failure</script>"],
              },
            ],
          },
        ],
      },
    ]);

    expect(summary).toContain("<table><thead><tr>");
    expect(summary).toContain("<img src=");
    expect(summary).toContain("fails &lt;safely&gt;");
    expect(summary).toContain("&lt;script&gt;failure&lt;/script&gt;");
    expect(summary).toContain("Failed tests");
    expect(summary).toContain("<td>3.00 s</td>");
  });

  it("fails explicitly when no Vitest report files are available", () => {
    expect(() => renderVitestSummary([])).toThrow("No Vitest JSON reports were found");
  });

  it("reports failed test collection even when no individual test assertion ran", () => {
    const summary = renderVitestSummary([
      {
        startTime: 1000,
        success: false,
        numTotalTests: 0,
        numPassedTests: 0,
        numFailedTests: 0,
        numFailedTestSuites: 1,
        numPendingTests: 0,
        testResults: [
          {
            name: "src/broken.test.ts",
            endTime: 2000,
            status: "failed",
            message: "Syntax error in test file",
            assertionResults: [],
          },
        ],
      },
    ]);

    expect(summary).toContain("Test suite failed to collect");
    expect(summary).toContain("Syntax error in test file");
    expect(summary).toContain("circle-x.svg");
    expect(summary).toContain("Failed tests");
  });
});
