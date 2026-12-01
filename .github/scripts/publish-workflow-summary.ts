// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script runs directly in GitHub Actions.

import { appendFile } from "node:fs/promises";
import {
  renderWorkflowRunSummary,
  type WorkflowRunStatus,
} from "../../packages/reporting/src/workflow-summary.js";

function requiredEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`${name} is not available`);
  }
  return value;
}

const rawStatus = requiredEnv("QODEX_JOB_STATUS");
const status: WorkflowRunStatus =
  rawStatus === "success" || rawStatus === "failure" || rawStatus === "cancelled"
    ? rawStatus
    : "unknown";
const repository = requiredEnv("GITHUB_REPOSITORY");
const runUrl = `${requiredEnv("GITHUB_SERVER_URL")}/${repository}/actions/runs/${requiredEnv("GITHUB_RUN_ID")}`;
const summary = renderWorkflowRunSummary({
  workflow: requiredEnv("GITHUB_WORKFLOW"),
  job: requiredEnv("GITHUB_JOB"),
  status,
  event: requiredEnv("GITHUB_EVENT_NAME"),
  ref: process.env.GITHUB_REF_NAME ?? "",
  commit: requiredEnv("GITHUB_SHA"),
  runUrl,
});

await appendFile(requiredEnv("GITHUB_STEP_SUMMARY"), `\n${summary}\n`, "utf8");
