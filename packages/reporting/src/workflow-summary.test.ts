import { describe, expect, it } from "vitest";
import { renderWorkflowRunSummary } from "./workflow-summary.js";

describe("workflow run summary", () => {
  it("renders plain Markdown and escapes HTML and line breaks", () => {
    const summary = renderWorkflowRunSummary({
      workflow: "Qodex | CI",
      job: "Validate",
      status: "success",
      event: "pull_request",
      ref: "feature/reporting",
      commit: "1234567890abcdef",
      runUrl: "https://github.com/useqodex/qodex/actions/runs/42",
    });

    expect(summary).toContain("Qodex &#124; CI");
    expect(summary).toContain("- **Result**: Passed");
    expect(summary).toContain("12345678");
    expect(summary).not.toContain("| --- |");
    expect(summary).not.toContain("<img");
    expect(summary).toContain("[Open run](https://github.com/useqodex/qodex/actions/runs/42)");
  });

  it("renders failure and cancellation states as text", () => {
    const failed = renderWorkflowRunSummary({
      workflow: "Qodex / CI",
      job: "Validate",
      status: "failure",
      event: "push",
      ref: "main",
      commit: "12345678",
      runUrl: "https://github.com/useqodex/qodex/actions/runs/42",
    });
    const cancelled = renderWorkflowRunSummary({
      workflow: "Qodex / CI",
      job: "Validate",
      status: "cancelled",
      event: "push",
      ref: "main",
      commit: "12345678",
      runUrl: "https://github.com/useqodex/qodex/actions/runs/42",
    });

    expect(failed).toContain("- **Result**: Failed");
    expect(cancelled).toContain("- **Result**: Cancelled");
    expect(failed).not.toContain("<img");
    expect(cancelled).not.toContain("<img");
  });
});
