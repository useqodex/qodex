import type {
  FailureCategory,
  TestCase,
  TestFailure,
  TestRun,
  TestStatus,
  TestSuite,
} from "./types";

const _STATUS_MAP: Record<string, TestStatus> = {
  passed: "passed",
  failed: "failed",
  error: "error",
  skipped: "skipped",
  failure: "failed",
};

const CATEGORY_PATTERNS: Array<{ pattern: RegExp; category: FailureCategory }> = [
  { pattern: /assert/i, category: "assertion" },
  { pattern: /timeout/i, category: "timeout" },
  { pattern: /setup/i, category: "setup" },
  { pattern: /teardown/i, category: "teardown" },
  { pattern: /flaky|intermittent/i, category: "flaky" },
];

function categorizeFailure(message: string, type: string): FailureCategory {
  const combined = `${message} ${type}`.toLowerCase();
  for (const { pattern, category } of CATEGORY_PATTERNS) {
    if (pattern.test(combined)) return category;
  }
  return "unknown";
}

function parseDuration(timeStr?: string): number {
  if (!timeStr) return 0;
  const parsed = parseFloat(timeStr);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function parseJUnitXml(xmlContent: string): TestRun {
  const parser = new DOMParser();
  const doc = parser.parseFromString(xmlContent, "application/xml");

  const parseError = doc.querySelector("parsererror");
  if (parseError) {
    throw new Error(`Invalid JUnit XML: ${parseError.textContent}`);
  }

  const testsuites = doc.querySelectorAll("testsuite");
  if (testsuites.length === 0) {
    const singleSuite = doc.querySelector("testsuite");
    if (!singleSuite) {
      throw new Error("No testsuite found in JUnit XML");
    }
    const suite = parseSingleTestSuite(singleSuite);
    return {
      suites: [suite],
      totalTests: suite.totalTests,
      totalPassed: suite.passed,
      totalFailed: suite.failed,
      totalSkipped: suite.skipped,
      totalDuration: suite.duration,
      framework: "junit",
      timestamp: new Date().toISOString(),
    };
  }

  const suites: TestSuite[] = [];
  let totalTests = 0;
  let totalPassed = 0;
  let totalFailed = 0;
  let totalSkipped = 0;
  let totalDuration = 0;

  for (const suiteEl of Array.from(testsuites)) {
    const suite = parseSingleTestSuite(suiteEl);
    suites.push(suite);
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
    framework: "junit",
    timestamp: new Date().toISOString(),
  };
}

function parseSingleTestSuite(suiteEl: Element): TestSuite {
  const name = suiteEl.getAttribute("name") || "unknown";
  const fileAttr = suiteEl.getAttribute("file") ?? undefined;
  const timestamp = suiteEl.getAttribute("timestamp") || new Date().toISOString();
  const timeAttr = suiteEl.getAttribute("time") ?? undefined;
  const duration = parseDuration(timeAttr);

  const testCases: TestCase[] = [];
  let passed = 0;
  let failed = 0;
  let skipped = 0;

  const testCaseElements = suiteEl.querySelectorAll("testcase");
  for (const tcEl of Array.from(testCaseElements)) {
    const testCase = parseTestCase(tcEl);
    testCases.push(testCase);

    switch (testCase.status) {
      case "passed":
        passed++;
        break;
      case "failed":
      case "error":
        failed++;
        break;
      case "skipped":
        skipped++;
        break;
    }
  }

  const suite: TestSuite = {
    name,
    tests: testCases,
    totalTests: testCases.length,
    passed,
    failed,
    skipped,
    duration,
    timestamp,
    framework: "junit",
  };
  if (fileAttr) suite.file = fileAttr;
  return suite;
}

function parseTestCase(tcEl: Element): TestCase {
  const name = tcEl.getAttribute("name") || "unknown";
  const classNameAttr = tcEl.getAttribute("classname") ?? undefined;
  const timeAttr = tcEl.getAttribute("time") ?? undefined;
  const time = parseDuration(timeAttr);
  const fileAttr = tcEl.getAttribute("file") ?? undefined;
  const lineStr = tcEl.getAttribute("line") ?? undefined;
  const _line = lineStr ? parseInt(lineStr, 10) : undefined;

  let status: TestStatus = "passed";
  let failure: TestFailure | undefined;
  let skippedReason: string | undefined;

  const failureEl = tcEl.querySelector("failure");
  const errorEl = tcEl.querySelector("error");
  const skippedEl = tcEl.querySelector("skipped");

  if (failureEl) {
    status = "failed";
    const message = failureEl.getAttribute("message") || "";
    const type = failureEl.getAttribute("type") || "AssertionError";
    const stack = failureEl.textContent || undefined;
    const failureObj: TestFailure = {
      message,
      type,
      category: categorizeFailure(message, type),
      isFlaky: false,
    };
    if (stack) failureObj.stack = stack;
    failure = failureObj;
  } else if (errorEl) {
    status = "error";
    const message = errorEl.getAttribute("message") || "";
    const type = errorEl.getAttribute("type") || "Error";
    const stack = errorEl.textContent || undefined;
    const failureObj: TestFailure = {
      message,
      type,
      category: categorizeFailure(message, type),
      isFlaky: false,
    };
    if (stack) failureObj.stack = stack;
    failure = failureObj;
  } else if (skippedEl) {
    status = "skipped";
    skippedReason = skippedEl.getAttribute("message") ?? skippedEl.textContent ?? undefined;
  }

  const testCase: TestCase = {
    name,
    status,
    duration: time,
    framework: "junit",
  };
  if (skippedReason) testCase.skippedReason = skippedReason;
  if (failure) testCase.failure = failure;
  if (classNameAttr) testCase.className = classNameAttr;
  if (fileAttr) testCase.file = fileAttr;
  if (lineStr) testCase.line = parseInt(lineStr, 10);

  return testCase;
}

export function mergeJUnitResults(xmlContents: string[]): TestRun {
  const runs = xmlContents.map(parseJUnitXml);
  if (runs.length === 0) {
    return emptyTestRun();
  }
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
    framework: "junit",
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
      case "error":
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
    framework: "junit",
    timestamp: new Date().toISOString(),
  };
}
