import type {
  FailureCategory,
  TestCase,
  TestFailure,
  TestFramework,
  TestRun,
  TestStatus,
  TestSuite,
} from "./types";

const JEST_STATUS_MAP: Record<string, TestStatus> = {
  passed: "passed",
  failed: "failed",
  skipped: "skipped",
  pending: "skipped",
  todo: "skipped",
  disabled: "skipped",
};

const CATEGORY_PATTERNS: Array<{ pattern: RegExp; category: FailureCategory }> = [
  {
    pattern:
      /expect.*to.*equal|assert|expect.*toBe|expect.*toEqual|expect.*toMatch|expect.*toContain|expect.*toThrow/i,
    category: "assertion",
  },
  { pattern: /timeout|async.*timeout|test.*timeout/i, category: "timeout" },
  { pattern: /beforeAll|afterAll|beforeEach|afterEach/i, category: "setup" },
  { pattern: /tearDown|cleanup/i, category: "teardown" },
  { pattern: /flaky|intermittent|randomly fails/i, category: "flaky" },
];

function categorizeFailure(message: string, type: string): FailureCategory {
  const combined = `${message} ${type}`.toLowerCase();
  for (const { pattern, category } of CATEGORY_PATTERNS) {
    if (pattern.test(combined)) return category;
  }
  return "unknown";
}

function parseTestResults(results: unknown): TestRun {
  const data = results as {
    testResults?: Array<{
      name?: string;
      testFilePath?: string;
      testResults?: Array<{
        title?: string;
        fullName?: string;
        status?: string;
        duration?: number;
        failureMessages?: string[];
        ancestorTitles?: string[];
        location?: { line?: number };
      }>;
      numPassedTests?: number;
      numFailedTests?: number;
      numPendingTests?: number;
      numTotalTests?: number;
      startTime?: number;
      endTime?: number;
    }>;
    startTime?: number;
    endTime?: number;
    numTotalTests?: number;
    numPassedTests?: number;
    numFailedTests?: number;
    numPendingTests?: number;
  };

  const suites: TestSuite[] = [];
  let totalTests = 0;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalDuration = 0;

  const testResults = data.testResults || [];
  for (const tr of testResults) {
    const tests: TestCase[] = [];
    const testFilePath = tr.testFilePath || tr.name || "unknown";
    let suitePassed = 0;
    let suiteFailed = 0;
    let suiteSkipped = 0;

    const testCases = tr.testResults || [];
    for (const tc of testCases) {
      const name = tc.fullName || tc.title || "unknown";
      const status = JEST_STATUS_MAP[tc.status || ""] || "failed";
      const duration = tc.duration || 0;

      let failure: TestFailure | undefined;
      let skippedReason: string | undefined;

      if (status === "failed" && tc.failureMessages && tc.failureMessages.length > 0) {
        // biome-ignore lint/style/noNonNullAssertion: length checked above
        const message = tc.failureMessages[0]!;
        const type = extractErrorType(message);
        const failureObj: TestFailure = {
          message,
          type,
          category: categorizeFailure(message, type),
          isFlaky: false,
        };
        const stack = tc.failureMessages.slice(1).join("\n");
        if (stack) failureObj.stack = stack;
        failure = failureObj;
      } else if (status === "skipped") {
        skippedReason = "Test skipped";
      }

      const testCase: TestCase = {
        name,
        file: testFilePath,
        status,
        duration,
        framework: "jest",
      };
      if (skippedReason) testCase.skippedReason = skippedReason;
      if (failure) testCase.failure = failure;
      if (tc.ancestorTitles?.length) testCase.className = tc.ancestorTitles.join(" ");
      if (tc.location?.line !== undefined) testCase.line = tc.location.line;

      tests.push(testCase);

      switch (status) {
        case "passed":
          suitePassed++;
          break;
        case "failed":
          suiteFailed++;
          break;
        case "skipped":
          suiteSkipped++;
          break;
      }
    }

    const suiteDuration = (tr.endTime || 0) - (tr.startTime || 0);
    const suite: TestSuite = {
      name: testFilePath,
      file: testFilePath,
      tests,
      totalTests: tests.length,
      passed: suitePassed,
      failed: suiteFailed,
      skipped: suiteSkipped,
      duration: suiteDuration,
      timestamp: new Date(tr.startTime || Date.now()).toISOString(),
      framework: "jest",
    };

    suites.push(suite);
    totalTests += suite.totalTests;
    totalPassed += suite.passed;
    totalFailed += suite.failed;
    totalSkipped += suite.skipped;
    totalDuration += suite.duration;
  }

  return {
    suites,
    totalTests: data.numTotalTests || totalTests,
    totalPassed: data.numPassedTests || totalPassed,
    totalFailed: data.numFailedTests || totalFailed,
    totalSkipped: data.numPendingTests || totalSkipped,
    totalDuration,
    framework: "jest",
    timestamp: new Date(data.startTime || Date.now()).toISOString(),
  };
}

function extractErrorType(message: string): string {
  const lines = message.split("\n");
  for (const line of lines) {
    const match = line.match(/^(\s*)([A-Z][a-zA-Z]*Error|[A-Z][a-zA-Z]*Exception):/);
    if (match?.[2]) return match[2];
    const match2 = line.match(/^(\s*)(Error|TypeError|ReferenceError|SyntaxError|RangeError):/);
    if (match2?.[2]) return match2[2];
  }
  return "Error";
}

export function parseJestJson(jsonContent: string): TestRun {
  try {
    const data = JSON.parse(jsonContent);
    return parseTestResults(data);
  } catch (error) {
    throw new Error(`Invalid Jest JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function parseVitestJson(jsonContent: string): TestRun {
  try {
    const data = JSON.parse(jsonContent);
    return parseTestResults(data);
  } catch (error) {
    throw new Error(
      `Invalid Vitest JSON: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

export function parseJestOrVitestJson(
  jsonContent: string,
  framework: TestFramework = "jest",
): TestRun {
  if (framework === "vitest") {
    return parseVitestJson(jsonContent);
  }
  return parseJestJson(jsonContent);
}

export function mergeJestResults(jsonContents: string[]): TestRun {
  const runs = jsonContents.map(parseJestJson);
  if (runs.length === 0) return emptyTestRun();
  if (runs.length === 1) {
    const singleRun = runs[0];
    if (singleRun) return singleRun;
    return emptyTestRun();
  }

  const mergedSuites = new Map<string, TestSuite>();
  for (const run of runs) {
    for (const suite of run.suites) {
      const key = `${suite.file || ""}:${suite.name}`;
      const existing = mergedSuites.get(key);
      if (existing) {
        mergedSuites.set(key, mergeTestSuites(existing, suite));
      } else {
        mergedSuites.set(key, suite);
      }
    }
  }

  const suites = Array.from(mergedSuites.values());
  let totalTests = 0;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalDuration = 0;

  for (const suite of suites) {
    totalTests += suite.totalTests;
    totalPassed += suite.passed;
    totalFailed += suite.failed;
    totalSkipped += suite.skipped;
    totalDuration += suite.duration;
  }

  return {
    suites,
    totalTests,
    totalPassed,
    totalFailed,
    totalSkipped,
    totalDuration,
    framework: "jest",
    timestamp: new Date().toISOString(),
  };
}

function mergeTestSuites(a: TestSuite, b: TestSuite): TestSuite {
  const testMap = new Map<string, TestCase>();

  for (const tc of a.tests) {
    const key = `${tc.className || ""}:${tc.name}`;
    testMap.set(key, tc);
  }

  for (const tc of b.tests) {
    const key = `${tc.className || ""}:${tc.name}`;
    const existing = testMap.get(key);
    if (existing) {
      testMap.set(key, mergeTestCases(existing, tc));
    } else {
      testMap.set(key, tc);
    }
  }

  const tests = Array.from(testMap.values());
  let passed = 0;
  let failed = 0;
  let skipped = 0;
  let duration = 0;

  for (const tc of tests) {
    switch (tc.status) {
      case "passed":
        passed++;
        break;
      case "failed":
        failed++;
        break;
      case "skipped":
        skipped++;
        break;
    }
    duration += tc.duration;
  }

  return {
    ...a,
    tests,
    totalTests: tests.length,
    passed,
    failed,
    skipped,
    duration,
  };
}

function mergeTestCases(a: TestCase, b: TestCase): TestCase {
  if (b.duration > 0) {
    return { ...b, duration: b.duration };
  }
  return a;
}

function emptyTestRun(): TestRun {
  return {
    suites: [],
    totalTests: 0,
    totalPassed: 0,
    totalFailed: 0,
    totalSkipped: 0,
    totalDuration: 0,
    framework: "jest",
    timestamp: new Date().toISOString(),
  };
}
