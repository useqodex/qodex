// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script runs directly in GitHub Actions, not under Turbo.

import { writeFile } from "node:fs/promises";

interface CheckRun {
  id: number;
  name: string;
  output: { title: string } | null;
}

function isCheckRun(value: unknown): value is CheckRun {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  if (!("id" in value) || typeof value.id !== "number") {
    return false;
  }
  if (!("name" in value) || typeof value.name !== "string") {
    return false;
  }
  if (!("output" in value) || typeof value.output !== "object" || value.output === null) {
    return false;
  }
  return "title" in value.output && typeof value.output.title === "string";
}

function isCheckRunsResponse(value: unknown): value is { check_runs: unknown[] } {
  return (
    typeof value === "object" &&
    value !== null &&
    "check_runs" in value &&
    Array.isArray(value.check_runs)
  );
}

const attribution =
  "[Github Test Reporter](https://github.com/ctrf-io/github-test-reporter) by [CTRF](https://ctrf.io) 💚";
const summary = process.env.CTRF_SUMMARY;
const summaryFile = process.env.GITHUB_STEP_SUMMARY;

if (!summary?.includes(attribution)) {
  throw new Error("CTRF summary is missing its expected attribution footer");
}
if (!summaryFile) {
  throw new Error("GITHUB_STEP_SUMMARY is not available");
}

const cleanSummary = summary.replace(attribution, "").trimEnd();
await writeFile(summaryFile, `${cleanSummary}\n`, "utf8");

if (process.env.UPDATE_CHECK !== "true") {
  process.exit(0);
}

const repository = process.env.GITHUB_REPOSITORY;
const sha = process.env.GITHUB_SHA;
const token = process.env.GITHUB_TOKEN;
const apiUrl = process.env.GITHUB_API_URL;

if (!repository || !sha || !token || !apiUrl) {
  throw new Error("GitHub repository, SHA, API URL, or token is unavailable");
}

const [owner, repo] = repository.split("/");
if (!owner || !repo) {
  throw new Error(`Invalid GITHUB_REPOSITORY value: ${repository}`);
}

const headers = {
  Accept: "application/vnd.github+json",
  Authorization: `Bearer ${token}`,
  "X-GitHub-Api-Version": "2022-11-28",
};
const checkRunsUrl = new URL(
  `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(sha)}/check-runs?check_name=${encodeURIComponent("Qodex / Tests")}&per_page=100`,
  apiUrl,
);
const checkRunsResponse = await fetch(checkRunsUrl, { headers });
if (!checkRunsResponse.ok) {
  throw new Error(
    `Failed to read the Qodex test check run (${checkRunsResponse.status}): ${await checkRunsResponse.text()}`,
  );
}

const checkRunsPayload: unknown = await checkRunsResponse.json();
if (!isCheckRunsResponse(checkRunsPayload)) {
  throw new Error("GitHub returned an invalid check-runs response");
}
const checkRun = checkRunsPayload.check_runs.find(
  (run) => isCheckRun(run) && run.name === "Qodex / Tests",
);
if (!checkRun) {
  throw new Error("The Qodex / Tests check run was not created");
}

const updateResponse = await fetch(
  new URL(
    `/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/check-runs/${checkRun.id}`,
    apiUrl,
  ),
  {
    method: "PATCH",
    headers: { ...headers, "Content-Type": "application/json" },
    body: JSON.stringify({
      output: {
        title: checkRun.output.title,
        summary: cleanSummary.slice(0, 65000),
      },
    }),
  },
);
if (!updateResponse.ok) {
  throw new Error(
    `Failed to remove CTRF attribution from the Qodex test check run (${updateResponse.status}): ${await updateResponse.text()}`,
  );
}
