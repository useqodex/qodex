// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script runs directly in GitHub Actions.

import { writeFile } from "node:fs/promises";
import { normalizeCtrfGithubSummary } from "../../packages/reporting/src/ctrf-summary.js";

const reporterSummary = process.env.CTRF_SUMMARY;
const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (!reporterSummary || !summaryPath) {
  throw new Error("The CTRF report summary or GITHUB_STEP_SUMMARY is unavailable");
}

const attribution =
  /^\[Github Test Reporter\]\(https:\/\/github\.com\/ctrf-io\/github-test-reporter\) by \[CTRF\]\(https:\/\/ctrf\.io\/?\)(?:[ \t]+[^\r\n]*)?$/gm;
const cleanSummary = normalizeCtrfGithubSummary(reporterSummary.replace(attribution, ""));
if (!cleanSummary) {
  throw new Error("The CTRF report summary is empty after attribution removal");
}

await writeFile(summaryPath, `${cleanSummary}\n`, "utf8");

if (process.env.UPDATE_CHECK === "true") {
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

  const apiBase = `${apiUrl.replace(/\/+$/, "")}/`;
  const checkRunsUrl = new URL(
    `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits/${encodeURIComponent(sha)}/check-runs?check_name=${encodeURIComponent("Qodex / Tests")}&per_page=100`,
    apiBase,
  );
  const checkRunsResponse = await fetch(checkRunsUrl, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
  if (!checkRunsResponse.ok) {
    throw new Error(
      `Failed to read the Qodex test check run (${checkRunsResponse.status}): ${await checkRunsResponse.text()}`,
    );
  }
  const checkRunsPayload: unknown = await checkRunsResponse.json();
  if (
    typeof checkRunsPayload !== "object" ||
    checkRunsPayload === null ||
    !("check_runs" in checkRunsPayload) ||
    !Array.isArray(checkRunsPayload.check_runs)
  ) {
    throw new Error("GitHub returned an invalid check-runs response");
  }
  const checkRun = checkRunsPayload.check_runs.find(
    (run) =>
      typeof run === "object" &&
      run !== null &&
      "name" in run &&
      run.name === "Qodex / Tests" &&
      "id" in run &&
      typeof run.id === "number" &&
      "output" in run &&
      typeof run.output === "object" &&
      run.output !== null &&
      "title" in run.output &&
      typeof run.output.title === "string",
  );
  if (
    typeof checkRun !== "object" ||
    checkRun === null ||
    !("id" in checkRun) ||
    typeof checkRun.id !== "number" ||
    !("output" in checkRun) ||
    typeof checkRun.output !== "object" ||
    checkRun.output === null ||
    !("title" in checkRun.output) ||
    typeof checkRun.output.title !== "string"
  ) {
    throw new Error("The Qodex / Tests check run was not created by CTRF");
  }

  const response = await fetch(
    new URL(
      `repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/check-runs/${checkRun.id}`,
      apiBase,
    ),
    {
      method: "PATCH",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        output: {
          title: checkRun.output.title,
          summary: cleanSummary.slice(0, 65000),
        },
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to remove CTRF attribution from the Qodex test check run (${response.status}): ${await response.text()}`,
    );
  }
}
