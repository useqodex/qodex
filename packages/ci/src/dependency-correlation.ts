import type {
  ConfidenceLevel,
  DependencyCorrelation,
  DependencyRecord,
  FailureFingerprint,
  PackageIdentity,
  TestRun,
  UpdateType,
} from "./contracts";

interface DependencyChange {
  dependency: PackageIdentity;
  changeType: "added" | "updated" | "removed" | "unchanged";
  versionChange?: {
    from: string;
    to: string;
    updateType: UpdateType;
  };
}

export function correlateDependenciesWithFailures(
  testRun: TestRun,
  dependencyChanges: DependencyChange[],
  fingerprints: FailureFingerprint[],
): DependencyCorrelation[] {
  const correlations: DependencyCorrelation[] = [];

  for (const change of dependencyChanges) {
    if (change.changeType === "unchanged") continue;

    const correlatedFailures = findCorrelatedFailures(change, fingerprints);
    if (correlatedFailures.length === 0) continue;

    const correlation = calculateCorrelationStrength(change, correlatedFailures, testRun);

    if (correlation > 0.1) {
      const correlationObj: DependencyCorrelation = {
        dependency: change.dependency,
        correlatedFailures,
        correlationStrength: correlation,
        confidence: determineConfidence(correlation, correlatedFailures.length),
        changeType: change.changeType,
        evidence: generateEvidence(change, correlatedFailures),
      };
      if (change.versionChange) {
        correlationObj.versionChange = change.versionChange;
      }
      correlations.push(correlationObj);
    }
  }

  return correlations.sort((a, b) => b.correlationStrength - a.correlationStrength);
}

function findCorrelatedFailures(
  change: DependencyChange,
  fingerprints: FailureFingerprint[],
): FailureFingerprint[] {
  return fingerprints.filter((fp) =>
    fp.associatedDependencies.some((dep) => dep.canonicalId === change.dependency.canonicalId),
  );
}

function calculateCorrelationStrength(
  change: DependencyChange,
  correlatedFailures: FailureFingerprint[],
  testRun: TestRun,
): number {
  if (correlatedFailures.length === 0) return 0;

  const totalFailures = countTotalFailures(testRun);
  if (totalFailures === 0) return 0;

  let score = 0;

  const directCorrelation = correlatedFailures.length / totalFailures;
  score += directCorrelation * 0.5;

  const uniqueTests = new Set(correlatedFailures.map((f) => f.testName)).size;
  const testCoverage = uniqueTests / countTotalTests(testRun);
  score += testCoverage * 0.3;

  const timingFactor = calculateTimingFactor(change, testRun);
  score += timingFactor * 0.2;

  return Math.min(score, 1.0);
}

function countTotalFailures(testRun: TestRun): number {
  let count = 0;
  for (const suite of testRun.suites) {
    for (const test of suite.tests) {
      if (test.status === "failed" || test.status === "error") count++;
    }
  }
  return count;
}

function countTotalTests(testRun: TestRun): number {
  return testRun.totalTests;
}

function calculateTimingFactor(change: DependencyChange, _testRun: TestRun): number {
  if (!change.versionChange) return 0.1;

  const majorUpdate = change.versionChange.updateType === "major";
  const breakingChangeRisk = majorUpdate ? 0.3 : 0.1;

  return breakingChangeRisk;
}

function determineConfidence(correlation: number, failureCount: number): ConfidenceLevel {
  if (correlation >= 0.7 && failureCount >= 3) return "high";
  if (correlation >= 0.4 && failureCount >= 2) return "medium";
  if (correlation >= 0.2) return "low";
  return "none";
}

function generateEvidence(change: DependencyChange, failures: FailureFingerprint[]): string[] {
  const evidence: string[] = [];

  evidence.push(`Dependency ${change.dependency.name} ${change.changeType}`);
  if (change.versionChange) {
    evidence.push(
      `Version: ${change.versionChange.from} \u2192 ${change.versionChange.to} (${change.versionChange.updateType})`,
    );
  }

  const uniqueFailures = new Set(failures.map((f) => f.failureType));
  evidence.push(
    `Correlated with ${failures.length} failures of types: ${Array.from(uniqueFailures).join(", ")}`,
  );

  const testNames = new Set(failures.map((f) => f.testName)).size;
  evidence.push(`Affects ${testNames} unique test(s)`);

  return evidence;
}

export function extractDependencyChanges(
  baseline: DependencyRecord[],
  candidate: DependencyRecord[],
): DependencyChange[] {
  const changes: DependencyChange[] = [];

  const baselineDeps = new Map<string, DependencyRecord>();
  for (const dep of baseline) {
    baselineDeps.set(dep.identity.canonicalId, dep);
  }

  const candidateDeps = new Map<string, DependencyRecord>();
  for (const dep of candidate) {
    candidateDeps.set(dep.identity.canonicalId, dep);
  }

  for (const [canonicalId, baselineDep] of baselineDeps) {
    const candidateDep = candidateDeps.get(canonicalId);
    if (!candidateDep) {
      changes.push({
        dependency: baselineDep.identity,
        changeType: "removed",
      });
    } else if (baselineDep.resolvedVersion !== candidateDep.resolvedVersion) {
      changes.push({
        dependency: baselineDep.identity,
        changeType: "updated",
        versionChange: {
          from: baselineDep.resolvedVersion || "",
          to: candidateDep.resolvedVersion || "",
          updateType: determineUpdateType(
            baselineDep.resolvedVersion || "",
            candidateDep.resolvedVersion || "",
          ),
        },
      });
    } else {
      changes.push({
        dependency: baselineDep.identity,
        changeType: "unchanged",
      });
    }
  }

  for (const [canonicalId, candidateDep] of candidateDeps) {
    if (!baselineDeps.has(canonicalId)) {
      changes.push({
        dependency: candidateDep.identity,
        changeType: "added",
        versionChange: {
          from: "",
          to: candidateDep.resolvedVersion || "",
          updateType: "patch",
        },
      });
    }
  }

  return changes;
}

function determineUpdateType(from: string, to: string): UpdateType {
  if (!from || !to) return "patch";

  const fromParts = from.split(".").map(Number);
  const toParts = to.split(".").map(Number);

  const fromMajor = fromParts[0] ?? 0;
  const fromMinor = fromParts[1] ?? 0;
  const toMajor = toParts[0] ?? 0;
  const toMinor = toParts[1] ?? 0;

  if (toMajor > fromMajor) return "major";
  if (toMinor > fromMinor) return "minor";
  return "patch";
}
