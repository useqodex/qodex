interface VitestAssertion {
  fullName: string;
  status: string;
  duration: number;
  failureMessages: string[];
}

interface VitestSuite {
  name: string;
  endTime: number;
  status: string;
  message: string;
  assertionResults: VitestAssertion[];
}

interface VitestReport {
  startTime: number;
  success: boolean;
  numTotalTests: number;
  numPassedTests: number;
  numFailedTests: number;
  numFailedTestSuites: number;
  numPendingTests: number;
  testResults: VitestSuite[];
}

interface TestRow {
  status: string;
  name: string;
  file: string;
  duration: string;
  failure: string;
}

export interface VitestSummaryResult {
  markdown: string;
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  pending: number;
  other: number;
  durationMs: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requiredNumber(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new Error(`Vitest JSON report is missing a valid ${name}`);
  }
  return value;
}

function parseAssertion(value: unknown): VitestAssertion {
  if (!isRecord(value) || typeof value.status !== "string") {
    throw new Error("Vitest JSON report contains an invalid test result");
  }

  const failureMessages = value.failureMessages;
  if (
    failureMessages !== undefined &&
    (!Array.isArray(failureMessages) ||
      !failureMessages.every((message) => typeof message === "string"))
  ) {
    throw new Error("Vitest JSON report contains invalid failure messages");
  }

  return {
    fullName:
      typeof value.fullName === "string"
        ? value.fullName
        : typeof value.title === "string"
          ? value.title
          : "(unnamed test)",
    status: value.status,
    duration: typeof value.duration === "number" ? value.duration : 0,
    failureMessages: failureMessages ?? [],
  };
}

function parseReport(value: unknown): VitestReport {
  if (!isRecord(value) || !Array.isArray(value.testResults)) {
    throw new Error("Invalid Vitest JSON report structure");
  }

  return {
    startTime: requiredNumber(value.startTime, "startTime"),
    success: typeof value.success === "boolean" ? value.success : false,
    numTotalTests: requiredNumber(value.numTotalTests, "numTotalTests"),
    numPassedTests: requiredNumber(value.numPassedTests, "numPassedTests"),
    numFailedTests: requiredNumber(value.numFailedTests, "numFailedTests"),
    numFailedTestSuites: requiredNumber(value.numFailedTestSuites, "numFailedTestSuites"),
    numPendingTests: requiredNumber(value.numPendingTests, "numPendingTests"),
    testResults: value.testResults.map((suite) => {
      if (!isRecord(suite) || !Array.isArray(suite.assertionResults)) {
        throw new Error("Vitest JSON report contains an invalid test suite");
      }

      return {
        name: typeof suite.name === "string" ? suite.name : "(unknown file)",
        endTime: requiredNumber(suite.endTime, "suite endTime"),
        status: typeof suite.status === "string" ? suite.status : "unknown",
        message: typeof suite.message === "string" ? suite.message : "",
        assertionResults: suite.assertionResults.map(parseAssertion),
      };
    }),
  };
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function createVitestSummary(input: readonly unknown[]): VitestSummaryResult {
  if (input.length === 0) {
    throw new Error("No Vitest JSON reports were found");
  }

  const reports = input.map(parseReport);
  const totals = reports.reduce(
    (result, report) => ({
      total: result.total + report.numTotalTests,
      passed: result.passed + report.numPassedTests,
      failed: result.failed + report.numFailedTests,
      failedSuites: result.failedSuites + report.numFailedTestSuites,
      pending: result.pending + report.numPendingTests,
    }),
    { total: 0, passed: 0, failed: 0, failedSuites: 0, pending: 0 },
  );
  const rows: TestRow[] = reports.flatMap((report) =>
    report.testResults.flatMap((suite) => {
      if (suite.status === "failed" && suite.assertionResults.length === 0) {
        return [
          {
            status: "failed",
            name: "Test suite failed to collect",
            file: suite.name,
            duration: "0.00 ms",
            failure: suite.message || "Vitest could not collect tests from this suite",
          },
        ];
      }

      return suite.assertionResults.map((assertion) => ({
        status: assertion.status,
        name: assertion.fullName,
        file: suite.name,
        duration: `${assertion.duration.toFixed(2)} ms`,
        failure: assertion.failureMessages.join("\n"),
      }));
    }),
  );
  const skipped = rows.filter((row) => row.status === "skipped" || row.status === "todo").length;
  const other = Math.max(
    0,
    totals.total - totals.passed - totals.failed - totals.pending - skipped,
  );
  const firstStartedAt = Math.min(...reports.map((report) => report.startTime));
  const lastEndedAt = Math.max(
    ...reports.flatMap((report) => report.testResults.map((suite) => suite.endTime)),
  );
  const duration = Math.max(0, lastEndedAt - firstStartedAt);
  if (totals.total === 0 && totals.failedSuites === 0) {
    throw new Error("Vitest reports did not contain any tests");
  }
  const hasFailures = totals.failed > 0 || totals.failedSuites > 0;
  const resultLabel = hasFailures ? "Failed" : "Passed";
  const failedRows = rows
    .filter((row) => row.status === "failed")
    .map(
      (row) =>
        `- **${escapeHtml(row.name)}** (\`${escapeHtml(row.file)}\`)\n\n  <pre>${escapeHtml(row.failure || "No failure output")}</pre>`,
    );
  const failedTests =
    failedRows.length > 0 ? `\n\n## Failed tests\n\n${failedRows.join("\n\n")}` : "";
  const testCases = rows.map(
    (row) =>
      `- **${escapeHtml(row.status)}**: ${escapeHtml(row.name)} (\`${escapeHtml(row.file)}\`, ${escapeHtml(row.duration)})`,
  );

  const markdown = [
    "# Qodex / Tests",
    "",
    "## Summary",
    "",
    `- **Result**: ${resultLabel}`,
    `- **Total**: ${totals.total}`,
    `- **Passed**: ${totals.passed}`,
    `- **Failed**: ${totals.failed}`,
    `- **Skipped**: ${skipped}`,
    `- **Pending**: ${totals.pending}`,
    `- **Other**: ${other}`,
    `- **Duration**: ${(duration / 1000).toFixed(2)} s`,
    "",
    `## Test cases (${totals.total})`,
    "",
    ...testCases,
    failedTests,
  ].join("\n");

  return {
    markdown,
    total: totals.total,
    passed: totals.passed,
    failed: totals.failed,
    skipped,
    pending: totals.pending,
    other,
    durationMs: duration,
  };
}

export function renderVitestSummary(input: readonly unknown[]): string {
  return createVitestSummary(input).markdown;
}
