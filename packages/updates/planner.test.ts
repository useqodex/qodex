import type { PackageIdentity, RepositorySnapshot, UpdateCandidate } from "@qodex/domain";
import { describe, expect, it } from "vitest";
import { generateUpdatePlan, summarizePlan } from "./src/planner";

function makeIdentity(name: string): PackageIdentity {
  return {
    ecosystem: "npm",
    registry: "https://registry.npmjs.org",
    namespace: undefined,
    name,
    source: "registry",
    canonicalId: `npm:${name}`,
  };
}

function makeCandidate(
  name: string,
  currentVersion: string,
  targetVersion: string,
  updateType: "patch" | "minor" | "major" | "security" = "patch",
): UpdateCandidate {
  return {
    packageIdentity: makeIdentity(name),
    currentVersion,
    targetVersion,
    updateType,
    releaseChannel: "stable",
    registrySource: "https://registry.npmjs.org",
    releaseMetadata: { version: targetVersion },
    eligibility: "eligible",
    exclusionReasons: [],
  };
}

const snapshot: RepositorySnapshot = {
  path: "/repo",
  digest: "sha256:abcdef",
  capturedAt: "2026-01-01T00:00:00Z",
};

describe("generateUpdatePlan", () => {
  it("creates a plan from candidates", () => {
    const candidates = [
      makeCandidate("lodash", "4.17.20", "4.17.21", "patch"),
      makeCandidate("typescript", "5.0.0", "5.1.0", "minor"),
    ];

    const plan = generateUpdatePlan(candidates, snapshot, "0.1.0", undefined);

    expect(plan.planId).toBeDefined();
    expect(plan.engineVersion).toBe("0.1.0");
    expect(plan.updates.length).toBe(2);
    expect(plan.updates[0].packageIdentity.name).toBe("lodash");
    expect(plan.updates[0].fromVersion).toBe("4.17.20");
    expect(plan.updates[0].toVersion).toBe("4.17.21");
    expect(plan.updates[1].packageIdentity.name).toBe("typescript");
    expect(plan.updates[1].fromVersion).toBe("5.0.0");
    expect(plan.updates[1].toVersion).toBe("5.1.0");
  });

  it("detects conflicts when same package has different targets", () => {
    const candidates = [
      makeCandidate("lodash", "4.17.20", "4.17.21", "patch"),
      makeCandidate("lodash", "4.17.20", "4.17.22", "patch"),
    ];

    const plan = generateUpdatePlan(candidates, snapshot, "0.1.0", undefined);

    expect(plan.conflicts.length).toBeGreaterThan(0);
    expect(plan.updates.length).toBe(1);
  });

  it("marks major updates as requiring approval", () => {
    const candidates = [
      makeCandidate("lodash", "4.17.20", "5.0.0", "major"),
      makeCandidate("typescript", "5.0.0", "5.1.0", "minor"),
    ];

    const plan = generateUpdatePlan(candidates, snapshot, "0.1.0", undefined);

    const majorUpdate = plan.updates.find((u) => u.packageIdentity.name === "lodash");
    const minorUpdate = plan.updates.find((u) => u.packageIdentity.name === "typescript");

    expect(majorUpdate?.requiresApproval).toBe(true);
    expect(minorUpdate?.requiresApproval).toBe(false);
  });

  it("groups updates by type", () => {
    const candidates = [
      makeCandidate("pkg-a", "1.0.0", "1.0.1", "patch"),
      makeCandidate("pkg-b", "1.0.0", "1.1.0", "minor"),
      makeCandidate("pkg-c", "1.0.0", "1.0.2", "patch"),
    ];

    const plan = generateUpdatePlan(candidates, snapshot, "0.1.0", undefined);

    const patchGroup = plan.groups.find((g) => g.strategy === "patch");
    const minorGroup = plan.groups.find((g) => g.strategy === "minor");

    expect(patchGroup?.updates).toContain("pkg-a");
    expect(patchGroup?.updates).toContain("pkg-c");
    expect(minorGroup?.updates).toContain("pkg-b");
  });
});

describe("summarizePlan", () => {
  it("produces a correct summary", () => {
    const candidates = [
      makeCandidate("pkg-a", "1.0.0", "1.0.1", "patch"),
      makeCandidate("pkg-b", "1.0.0", "1.1.0", "minor"),
      makeCandidate("pkg-c", "1.0.0", "2.0.0", "major"),
    ];

    const plan = generateUpdatePlan(candidates, snapshot, "0.1.0", undefined);

    const summary = summarizePlan(plan);

    expect(summary.totalUpdates).toBe(3);
    expect(summary.byType.patch).toBe(1);
    expect(summary.byType.minor).toBe(1);
    expect(summary.byType.major).toBe(1);
    expect(summary.requiresApproval).toBe(1);
  });
});
