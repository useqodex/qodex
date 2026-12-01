import type { TestCase, TestCaseChange, TestDiff, TestRun } from "./contracts";

export function computeTestDiff(baseline: TestRun, candidate: TestRun): TestDiff {
  const baselineTests = flattenTests(baseline);
  const candidateTests = flattenTests(candidate);

  const baselineMap = new Map<string, TestCase>();
  for (const tc of baselineTests) {
    const key = testCaseKey(tc);
    baselineMap.set(key, tc);
  }

  const candidateMap = new Map<string, TestCase>();
  for (const tc of candidateTests) {
    const key = testCaseKey(tc);
    candidateMap.set(key, tc);
  }

  const added: TestCase[] = [];
  const removed: TestCase[] = [];
  const changed: TestCaseChange[] = [];
  const unchanged: TestCase[] = [];
  const newFailures: TestCase[] = [];
  const fixedFailures: TestCase[] = [];
  const flakyCandidates: TestCase[] = [];

  for (const [key, candidateTc] of candidateMap) {
    const baselineTc = baselineMap.get(key);

    if (!baselineTc) {
      added.push(candidateTc);
      if (candidateTc.status === "failed" || candidateTc.status === "error") {
        newFailures.push(candidateTc);
      }
      continue;
    }

    const change = compareTestCases(baselineTc, candidateTc);
    if (change) {
      changed.push(change);

      if (
        baselineTc.status === "passed" &&
        (candidateTc.status === "failed" || candidateTc.status === "error")
      ) {
        newFailures.push(candidateTc);
      } else if (
        (baselineTc.status === "failed" || baselineTc.status === "error") &&
        candidateTc.status === "passed"
      ) {
        fixedFailures.push(candidateTc);
      }

      if (isFlakyCandidate(baselineTc, candidateTc)) {
        flakyCandidates.push(candidateTc);
      }
    } else {
      unchanged.push(candidateTc);
    }
  }

  for (const [key, baselineTc] of baselineMap) {
    if (!candidateMap.has(key)) {
      removed.push(baselineTc);
    }
  }

  return {
    added,
    removed,
    changed,
    unchanged,
    newFailures,
    fixedFailures,
    flakyCandidates,
  };
}

function flattenTests(testRun: TestRun): TestCase[] {
  const tests: TestCase[] = [];
  for (const suite of testRun.suites) {
    tests.push(...suite.tests);
  }
  return tests;
}

function testCaseKey(tc: TestCase): string {
  const parts = [];
  if (tc.file) parts.push(tc.file);
  if (tc.className) parts.push(tc.className);
  parts.push(tc.name);
  return parts.join("::");
}

function compareTestCases(baseline: TestCase, candidate: TestCase): TestCaseChange | null {
  const statusChanged = baseline.status !== candidate.status;
  const durationChanged = Math.abs(baseline.duration - candidate.duration) > 10;
  const durationDelta = candidate.duration - baseline.duration;

  if (!statusChanged && !durationChanged) {
    return null;
  }

  return {
    before: baseline,
    after: candidate,
    statusChanged,
    durationChanged,
    durationDelta,
  };
}

function isFlakyCandidate(baseline: TestCase, candidate: TestCase): boolean {
  const baselineFailed = baseline.status === "failed" || baseline.status === "error";
  const candidateFailed = candidate.status === "failed" || candidate.status === "error";
  const baselinePassed = baseline.status === "passed";
  const candidatePassed = candidate.status === "passed";

  return (baselineFailed && candidatePassed) || (baselinePassed && candidateFailed);
}

export function computeFailureDiff(
  baselineFailures: TestCase[],
  candidateFailures: TestCase[],
): {
  newFailures: TestCase[];
  fixedFailures: TestCase[];
  persistentFailures: TestCase[];
  changedFailures: TestCaseChange[];
} {
  const baselineMap = new Map<string, TestCase>();
  for (const tc of baselineFailures) {
    baselineMap.set(testCaseKey(tc), tc);
  }

  const newFailures: TestCase[] = [];
  const fixedFailures: TestCase[] = [];
  const persistentFailures: TestCase[] = [];
  const changedFailures: TestCaseChange[] = [];

  for (const candidateTc of candidateFailures) {
    const key = testCaseKey(candidateTc);
    const baselineTc = baselineMap.get(key);

    if (!baselineTc) {
      newFailures.push(candidateTc);
      continue;
    }

    const change = compareTestCases(baselineTc, candidateTc);
    if (change) {
      changedFailures.push(change);
      if (change.after.status === "passed") {
        fixedFailures.push(candidateTc);
      }
    } else {
      persistentFailures.push(candidateTc);
    }
  }

  for (const [key, baselineTc] of baselineMap) {
    if (!candidateFailures.some((tc) => testCaseKey(tc) === key)) {
      fixedFailures.push(baselineTc);
    }
  }

  return {
    newFailures,
    fixedFailures,
    persistentFailures,
    changedFailures,
  };
}

export function summarizeTestDiff(diff: TestDiff): string {
  const lines = [
    `Test Diff Summary:`,
    `  Added: ${diff.added.length}`,
    `  Removed: ${diff.removed.length}`,
    `  Changed: ${diff.changed.length}`,
    `  Unchanged: ${diff.unchanged.length}`,
    `  New Failures: ${diff.newFailures.length}`,
    `  Fixed Failures: ${diff.fixedFailures.length}`,
    `  Flaky Candidates: ${diff.flakyCandidates.length}`,
  ];
  return lines.join("\n");
}
