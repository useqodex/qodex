// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script runs directly in GitHub Actions.

import { appendFile, readdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createVitestSummary } from "../../packages/reporting/src/vitest-summary.js";

const workspaceRoot = process.env.GITHUB_WORKSPACE ?? process.cwd();
const packagesDirectory = resolve(workspaceRoot, "packages");
const packages = await readdir(packagesDirectory, { withFileTypes: true });
const reportPaths = await Promise.all(
  packages
    .filter((entry) => entry.isDirectory())
    .map(async (entry) => {
      const path = resolve(packagesDirectory, entry.name, "test-results", "results.json");
      try {
        await readFile(path);
        return path;
      } catch (error) {
        if (
          typeof error === "object" &&
          error !== null &&
          "code" in error &&
          error.code === "ENOENT"
        ) {
          return undefined;
        }
        throw error;
      }
    }),
);
const reports = await Promise.all(
  reportPaths
    .filter((path): path is string => path !== undefined)
    .map(async (path) => JSON.parse(await readFile(path, "utf8")) as unknown),
);
const summary = createVitestSummary(reports);
const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (!summaryPath) {
  throw new Error("GITHUB_STEP_SUMMARY is not available");
}

await appendFile(summaryPath, `\n${summary.markdown}\n`, "utf8");

if (process.env.UPDATE_CHECK === "true") {
  const repository = process.env.GITHUB_REPOSITORY;
  const sha = process.env.GITHUB_SHA;
  const token = process.env.GITHUB_TOKEN;
  const apiUrl = process.env.GITHUB_API_URL;
  const serverUrl = process.env.GITHUB_SERVER_URL;
  const runId = process.env.GITHUB_RUN_ID;
  if (!repository || !sha || !token || !apiUrl || !serverUrl || !runId) {
    throw new Error("GitHub check-run environment is incomplete");
  }

  const [owner, repo] = repository.split("/");
  if (!owner || !repo) {
    throw new Error(`Invalid GITHUB_REPOSITORY value: ${repository}`);
  }

  const checkSummary =
    summary.markdown.length <= 65000
      ? summary.markdown
      : `${summary.markdown.split("<details>", 1)[0]?.slice(0, 64000).trimEnd()}\n\nFull test cases are available in the workflow summary.`;
  const apiBase = `${apiUrl.replace(/\/+$/, "")}/`;
  const response = await fetch(
    new URL(`repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/check-runs`, apiBase),
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        name: "Qodex / Tests",
        head_sha: sha,
        status: "completed",
        conclusion: summary.failed > 0 ? "failure" : "success",
        details_url: `${serverUrl}/${repository}/actions/runs/${runId}`,
        output: {
          title: `${summary.total} tests`,
          summary: checkSummary,
        },
      }),
    },
  );
  if (!response.ok) {
    throw new Error(
      `Failed to publish the Qodex test check run (${response.status}): ${await response.text()}`,
    );
  }
}
