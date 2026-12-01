import { qodexProvidedIcons, qodexStatusIcons } from "./qodex-icons.js";

export type WorkflowRunStatus = "success" | "failure" | "cancelled" | "unknown";

export interface WorkflowRunSummaryInput {
  workflow: string;
  job: string;
  status: WorkflowRunStatus;
  event: string;
  ref: string;
  commit: string;
  runUrl: string;
}

const statusLabels: Record<WorkflowRunStatus, string> = {
  success: "Passed",
  failure: "Failed",
  cancelled: "Cancelled",
  unknown: "Unknown",
};

const statusIcons: Record<WorkflowRunStatus, string> = {
  success: qodexStatusIcons.passed,
  failure: qodexStatusIcons.failed,
  cancelled: qodexStatusIcons.cancelled,
  unknown: qodexStatusIcons["not-applicable"],
};

function escapeTableCell(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\|/g, "&#124;")
    .replace(/[\r\n]+/g, " ");
}

export function renderWorkflowRunSummary(input: WorkflowRunSummaryInput): string {
  const workflow = escapeTableCell(input.workflow);
  const job = escapeTableCell(input.job);
  const event = escapeTableCell(input.event);
  const ref = escapeTableCell(input.ref || "—");
  const commit = escapeTableCell(input.commit.slice(0, 8));
  const runUrl = escapeTableCell(input.runUrl);
  const result = statusLabels[input.status];

  return [
    `## ${statusIcons[input.status]} ${workflow}`,
    "",
    `| ${qodexProvidedIcons.check} Result | ${qodexProvidedIcons.code} Workflow | Job | Event | ${qodexProvidedIcons["git-branch"]} Ref | ${qodexProvidedIcons["git-commit-horizontal"]} Commit | ${qodexProvidedIcons.link} Run |`,
    "| --- | --- | --- | --- | --- | --- | --- |",
    `| ${statusIcons[input.status]} ${result} | ${workflow} | ${job} | ${event} | \`${ref}\` | \`${commit}\` | [Open run](${runUrl}) |`,
  ].join("\n");
}
