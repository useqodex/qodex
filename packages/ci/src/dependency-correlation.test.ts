import { describe, expect, it } from "vitest";
import type {
  DependencyRecord,
  FailureFingerprint,
  PackageIdentity,
  TestCase,
  TestRun,
} from "./contracts";
import {
  correlateDependenciesWithFailures,
  extractDependencyChanges,
} from "./dependency-correlation";

describe("dependency-correlation", () => {
  const createTestRun = (tests: TestCase[]): TestRun => ({
    suites: [
      {
        name: "test",
        file: "test.ts",
        tests,
        totalTests: tests.length,
        passed: 0,
        failed: 0,
        skipped: 0,
        duration: 0,
        timestamp: new Date().toISOString(),
        framework: "jest",
      },
    ],
    totalTests: tests.length,
    totalPassed: 0,
    totalFailed: 0,
    totalSkipped: 0,
    totalDuration: 0,
    framework: "jest",
    timestamp: new Date().toISOString(),
  });

  const createFailureFingerprint = (
    testName: string,
    dep: PackageIdentity,
  ): FailureFingerprint => ({
    id: `fp-${testName}`,
    hash: "hash",
    testName,
    failureType: "Error",
    failureMessage: "test failed",
    normalizedMessage: "test failed",
    category: "assertion",
    framework: "jest",
    firstSeen: new Date().toISOString(),
    lastSeen: new Date().toISOString(),
    occurrences: 1,
    associatedDependencies: [dep],
    isFlaky: false,
  });

  const createPackageIdentity = (name: string): PackageIdentity => ({
    ecosystem: "npm",
    registry: "registry.npmjs.org",
    namespace: undefined,
    name,
    source: "npm",
    canonicalId: `npm:${name}`,
  });

  it("should correlate dependency changes with failures", () => {
    const dep = createPackageIdentity("lodash");
    const testRun = createTestRun([
      {
        name: "test1",
        status: "failed",
        duration: 10,
        failure: { message: "err", type: "Error", category: "assertion", isFlaky: false },
        framework: "jest",
      },
    ]);
    const fingerprints = [createFailureFingerprint("test1", dep)];
    const changes = [
      {
        dependency: dep,
        changeType: "updated" as const,
        versionChange: { from: "4.17.20", to: "4.17.21", updateType: "patch" as const },
      },
    ];

    const result = correlateDependenciesWithFailures(testRun, changes, fingerprints);
    expect(result.length).toBe(1);
    expect(result[0].dependency.canonicalId).toBe("npm:lodash");
    expect(result[0].correlatedFailures.length).toBe(1);
  });

  it("should return empty array when no correlations", () => {
    const dep = createPackageIdentity("lodash");
    const testRun = createTestRun([
      { name: "test1", status: "passed", duration: 10, framework: "jest" },
    ]);
    const fingerprints: FailureFingerprint[] = [];
    const changes = [
      {
        dependency: dep,
        changeType: "updated" as const,
        versionChange: { from: "4.17.20", to: "4.17.21", updateType: "patch" as const },
      },
    ];

    const result = correlateDependenciesWithFailures(testRun, changes, fingerprints);
    expect(result.length).toBe(0);
  });

  it("should extract dependency changes", () => {
    const dep1 = createPackageIdentity("lodash");
    const dep2 = createPackageIdentity("express");
    const baseline: DependencyRecord[] = [
      {
        identity: dep1,
        currentVersion: "4.17.20",
        requestedRange: "^4.0.0",
        resolvedVersion: "4.17.20",
        dependencyType: "direct",
        direct: true,
        workspace: false,
        sourceManifest: "package.json",
        sourceLockfile: "package-lock.json",
      },
    ];
    const candidate: DependencyRecord[] = [
      {
        identity: dep1,
        currentVersion: "4.17.21",
        requestedRange: "^4.0.0",
        resolvedVersion: "4.17.21",
        dependencyType: "direct",
        direct: true,
        workspace: false,
        sourceManifest: "package.json",
        sourceLockfile: "package-lock.json",
      },
      {
        identity: dep2,
        currentVersion: "4.18.0",
        requestedRange: "^4.0.0",
        resolvedVersion: "4.18.0",
        dependencyType: "direct",
        direct: true,
        workspace: false,
        sourceManifest: "package.json",
        sourceLockfile: "package-lock.json",
      },
    ];

    const changes = extractDependencyChanges(baseline, candidate);
    expect(changes.length).toBe(2);
    const updated = changes.find((c) => c.changeType === "updated");
    expect(updated).toBeDefined();
    expect(updated?.dependency.canonicalId).toBe("npm:lodash");
    const added = changes.find((c) => c.changeType === "added");
    expect(added).toBeDefined();
    expect(added?.dependency.canonicalId).toBe("npm:express");
  });
});
