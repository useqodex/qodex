import { describe, expect, it } from "vitest";
import { renderWorkflowRunSummary } from "./workflow-summary.js";

describe("workflow run summary", () => {
  it("renders a wide native table with Qodex icons and escapes cell delimiters", () => {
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
    expect(summary).toContain("| --- | --- | --- | --- | --- | --- | --- |");
    expect(summary).toContain("12345678");
    expect(summary).toContain(
      "https://raw.githubusercontent.com/useqodex/qodex/main/.github/assets/qodex/check.svg",
    );
    expect(summary).toContain("[Open run](https://github.com/useqodex/qodex/actions/runs/42)");
  });

  it("renders failure and cancellation states with their corresponding icons", () => {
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

    expect(failed).toContain("circle-x.svg");
    expect(failed).toContain("Failed");
    expect(cancelled).toContain("git-branch-minus.svg");
    expect(cancelled).toContain("Cancelled");
  });
});
