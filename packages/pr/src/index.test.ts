// Tests for @qodex/pr

import type { ReleaseChannel, UpdateType } from "@qodex/domain";
import type { UpdateStrategy } from "@qodex/updates";
import { describe, expect, it } from "vitest";
import {
  defaultBranchNamingConfig,
  detectManifestType,
  generateBranchName,
  generateCommitMessage,
  generateSingleCommitMessage,
  groupUpdatesForPrs,
  PrError,
  PrErrorCode,
  updatePackageJson,
  updatePackageLockJson,
} from "./index";

function createTestIdentity(name: string) {
  return {
    ecosystem: "npm",
    registry: "https://registry.npmjs.org",
    namespace: undefined,
    name,
    source: "registry",
    canonicalId: `npm/${name}`,
  };
}

describe("branch naming", () => {
  it("generates branch name for single update", () => {
    const updates = [
      {
        identity: createTestIdentity("lodash"),
        currentVersion: "4.17.21",
        targetVersion: "4.17.22",
        updateType: "patch" as UpdateType,
        strategy: "patch" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
    ];

    const branchName = generateBranchName(updates);
    expect(branchName).toContain("qodex/update");
    expect(branchName).toContain("patch");
    expect(branchName).toContain("lodash");
    expect(branchName).toContain("4.17.22");
  });

  it("generates branch name for multiple updates", () => {
    const updates = [
      {
        identity: createTestIdentity("lodash"),
        currentVersion: "4.17.21",
        targetVersion: "4.17.22",
        updateType: "patch" as UpdateType,
        strategy: "patch" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
      {
        identity: createTestIdentity("express"),
        currentVersion: "4.18.2",
        targetVersion: "4.19.0",
        updateType: "minor" as UpdateType,
        strategy: "minor" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
    ];

    const branchName = generateBranchName(updates);
    expect(branchName).toContain("qodex/update");
    expect(branchName).toContain("2-packages");
  });

  it("respects custom prefix", () => {
    const updates = [
      {
        identity: createTestIdentity("lodash"),
        currentVersion: "4.17.21",
        targetVersion: "4.17.22",
        updateType: "patch" as UpdateType,
        strategy: "patch" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
    ];

    const config = { ...defaultBranchNamingConfig, prefix: "custom/prefix" };
    const branchName = generateBranchName(updates, config);
    expect(branchName).toContain("custom/prefix");
  });
});

describe("grouping updates", () => {
  it("groups single updates when maxUpdatesPerPr is 1", () => {
    const updates = [
      {
        identity: createTestIdentity("lodash"),
        currentVersion: "4.17.21",
        targetVersion: "4.17.22",
        updateType: "patch" as UpdateType,
        strategy: "patch" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
      {
        identity: createTestIdentity("express"),
        currentVersion: "4.18.2",
        targetVersion: "4.19.0",
        updateType: "minor" as UpdateType,
        strategy: "minor" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
    ];

    const groups = groupUpdatesForPrs(updates, 1);
    expect(groups.length).toBe(2);
    expect(groups[0]?.updates.length).toBe(1);
    expect(groups[1]?.updates.length).toBe(1);
  });

  it("groups multiple updates when maxUpdatesPerPr > 1", () => {
    const updates = [
      {
        identity: createTestIdentity("lodash"),
        currentVersion: "4.17.21",
        targetVersion: "4.17.22",
        updateType: "patch" as UpdateType,
        strategy: "patch" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
      {
        identity: createTestIdentity("express"),
        currentVersion: "4.18.2",
        targetVersion: "4.19.0",
        updateType: "minor" as UpdateType,
        strategy: "minor" as UpdateStrategy,
        channel: "stable" as ReleaseChannel,
        manifestUpdates: [],
        lockfileUpdates: [],
      },
    ];

    const groups = groupUpdatesForPrs(updates, 2);
    expect(groups.length).toBe(2); // Grouped by update type
  });
});

describe("commit messages", () => {
  it("generates commit message for single update", () => {
    const message = generateSingleCommitMessage("lodash", "4.17.21", "4.17.22", "patch");
    expect(message).toBe("chore(deps): update lodash from 4.17.21 to 4.17.22 (patch)");
  });

  it("generates commit message for group", () => {
    const group = {
      updates: [
        {
          identity: createTestIdentity("lodash"),
          currentVersion: "4.17.21",
          targetVersion: "4.17.22",
          updateType: "patch" as UpdateType,
          strategy: "patch" as UpdateStrategy,
          channel: "stable" as ReleaseChannel,
          manifestUpdates: [],
          lockfileUpdates: [],
        },
        {
          identity: createTestIdentity("express"),
          currentVersion: "4.18.2",
          targetVersion: "4.19.0",
          updateType: "minor" as UpdateType,
          strategy: "minor" as UpdateStrategy,
          channel: "stable" as ReleaseChannel,
          manifestUpdates: [],
          lockfileUpdates: [],
        },
      ],
      branchName: "test",
      prTitle: "test",
      prBody: "test",
    };

    const message = generateCommitMessage(group);
    expect(message).toBe("chore(deps): update 2 minor/patch dependencies");
  });
});

describe("package.json updates", () => {
  it("updates dependency in package.json", () => {
    const content = JSON.stringify(
      {
        name: "test",
        dependencies: { lodash: "^4.17.21" },
        devDependencies: { typescript: "^5.0.0" },
      },
      null,
      2,
    );

    const updated = updatePackageJson(content, {
      type: "package.json",
      path: "package.json",
      packageName: "lodash",
      newVersion: "^4.17.22",
      dependencyType: "dependencies",
    });

    const parsed = JSON.parse(updated);
    expect(parsed.dependencies.lodash).toBe("^4.17.22");
    expect(parsed.devDependencies.typescript).toBe("^5.0.0");
  });

  it("updates devDependency in package.json", () => {
    const content = JSON.stringify(
      {
        name: "test",
        devDependencies: { typescript: "^5.0.0" },
      },
      null,
      2,
    );

    const updated = updatePackageJson(content, {
      type: "package.json",
      path: "package.json",
      packageName: "typescript",
      newVersion: "^5.1.0",
      dependencyType: "devDependencies",
    });

    const parsed = JSON.parse(updated);
    expect(parsed.devDependencies.typescript).toBe("^5.1.0");
  });

  it("finds package in any dependency section", () => {
    const content = JSON.stringify(
      {
        name: "test",
        dependencies: {},
        devDependencies: { lodash: "^4.17.21" },
        peerDependencies: {},
        optionalDependencies: {},
      },
      null,
      2,
    );

    const updated = updatePackageJson(content, {
      type: "package.json",
      path: "package.json",
      packageName: "lodash",
      newVersion: "^4.17.22",
      dependencyType: "dependencies",
    });

    const parsed = JSON.parse(updated);
    expect(parsed.devDependencies.lodash).toBe("^4.17.22");
  });
});

describe("package-lock.json updates", () => {
  it("updates version in packages section", () => {
    const content = JSON.stringify({
      name: "test",
      version: "1.0.0",
      packages: {
        "": { name: "test", version: "1.0.0", dependencies: { lodash: "^4.17.21" } },
        "node_modules/lodash": { name: "lodash", version: "4.17.21", dependencies: {} },
      },
    });

    const updated = updatePackageLockJson(content, {
      type: "package-lock.json",
      path: "package-lock.json",
      packageName: "lodash",
      newVersion: "4.17.22",
      dependencyType: "dependencies",
    });

    const parsed = JSON.parse(updated);
    expect(parsed.packages["node_modules/lodash"].version).toBe("4.17.22");
  });
});

describe("manifest type detection", () => {
  it("detects package.json", () => {
    expect(detectManifestType("package.json")).toBe("package.json");
    expect(detectManifestType("/path/to/package.json")).toBe("package.json");
  });

  it("detects package-lock.json", () => {
    expect(detectManifestType("package-lock.json")).toBe("package-lock.json");
  });

  it("detects pnpm-lock.yaml", () => {
    expect(detectManifestType("pnpm-lock.yaml")).toBe("pnpm-lock.yaml");
  });

  it("detects yarn.lock", () => {
    expect(detectManifestType("yarn.lock")).toBe("yarn.lock");
  });

  it("detects bun.lockb", () => {
    expect(detectManifestType("bun.lockb")).toBe("bun.lockb");
  });

  it("throws for unknown files", () => {
    expect(() => detectManifestType("unknown.txt")).toThrow(PrError);
    try {
      detectManifestType("unknown.txt");
    } catch (error) {
      expect(error).toBeInstanceOf(PrError);
      expect((error as PrError).code).toBe(PrErrorCode.ManifestUpdateFailed);
    }
  });
});

describe("PrError", () => {
  it("creates error with code and message", () => {
    const error = new PrError(PrErrorCode.BranchExists, "Branch already exists");
    expect(error.code).toBe(PrErrorCode.BranchExists);
    expect(error.message).toBe("Branch already exists");
    expect(error.name).toBe("PrError");
  });

  it("includes cause when provided", () => {
    const cause = new Error("Network error");
    const error = new PrError(PrErrorCode.NetworkError, "Request failed", cause);
    expect(error.cause).toBe(cause);
  });
});
