import type { PackageIdentity, UpdateCandidate } from "@qodex/domain";
import { describe, expect, it } from "vitest";
import {
  defaultStrategyConfig,
  determineUpdateType,
  filterCandidates,
  requiresApproval,
  resolveTargetVersion,
} from "./src/strategy";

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
  eligibility: "eligible" | "excluded" | "blocked" | "pending" = "eligible",
  exclusionReasons: string[] = [],
  deprecated: boolean = false,
): UpdateCandidate {
  return {
    packageIdentity: makeIdentity(name),
    currentVersion,
    targetVersion,
    updateType,
    releaseChannel: "stable",
    registrySource: "https://registry.npmjs.org",
    releaseMetadata: { version: targetVersion, deprecated },
    eligibility,
    exclusionReasons,
  };
}

describe("defaultStrategyConfig", () => {
  it("returns a default config with patch strategy", () => {
    const config = defaultStrategyConfig();
    expect(config.strategy).toBe("patch");
    expect(config.includePrereleases).toBe(false);
    expect(config.excludeDeprecated).toBe(true);
    expect(config.excludePackages).toEqual([]);
  });
});

describe("determineUpdateType", () => {
  it("returns patch for patch-level changes", () => {
    expect(determineUpdateType("1.2.3", "1.2.4")).toBe("patch");
  });

  it("returns minor for minor-level changes", () => {
    expect(determineUpdateType("1.2.3", "1.3.0")).toBe("minor");
  });

  it("returns major for major-level changes", () => {
    expect(determineUpdateType("1.2.3", "2.0.0")).toBe("major");
  });
});

describe("resolveTargetVersion", () => {
  const versions = ["1.0.0", "1.1.0", "1.2.0", "1.2.1", "2.0.0", "2.1.0"];

  it("patch strategy returns highest patch within minor", () => {
    expect(resolveTargetVersion("1.2.0", versions, "patch")).toBe("1.2.1");
  });

  it("minor strategy returns highest minor within major", () => {
    expect(resolveTargetVersion("1.2.0", versions, "minor")).toBe("1.2.1");
  });

  it("major strategy returns highest version within major", () => {
    expect(resolveTargetVersion("1.2.0", versions, "major")).toBe("2.1.0");
  });

  it("latest strategy returns highest stable version", () => {
    expect(resolveTargetVersion("1.0.0", versions, "latest")).toBe("2.1.0");
  });

  it("explicit target version is respected when available", () => {
    expect(resolveTargetVersion("1.0.0", versions, "patch", "2.0.0")).toBe("2.0.0");
  });

  it("returns undefined when no version satisfies", () => {
    expect(resolveTargetVersion("1.0.0", ["1.0.0"], "patch")).toBeUndefined();
  });
});

describe("filterCandidates", () => {
  const config = defaultStrategyConfig();

  it("excludes blocked packages", () => {
    const candidates = [
      makeCandidate("pkg-a", "1.0.0", "1.0.1", "patch", "blocked"),
      makeCandidate("pkg-b", "1.0.0", "1.0.1", "patch", "eligible"),
    ];
    const result = filterCandidates(candidates, config);
    expect(result.length).toBe(1);
    expect(result[0].packageIdentity.name).toBe("pkg-b");
  });

  it("excludes packages in excludePackages list", () => {
    const configWithExclusions = { ...config, excludePackages: ["pkg-a"] };
    const candidates = [
      makeCandidate("pkg-a", "1.0.0", "1.0.1", "patch"),
      makeCandidate("pkg-b", "1.0.0", "1.0.1", "patch"),
    ];
    const result = filterCandidates(candidates, configWithExclusions);
    expect(result.length).toBe(1);
    expect(result[0].packageIdentity.name).toBe("pkg-b");
  });

  it("excludes deprecated packages when excludeDeprecated is true", () => {
    const candidates = [
      makeCandidate("pkg-a", "1.0.0", "1.0.1", "patch", "eligible", [], true),
      makeCandidate("pkg-b", "1.0.0", "1.0.1", "patch", "eligible", [], false),
    ];
    const result = filterCandidates(candidates, config);
    expect(result.length).toBe(1);
    expect(result[0].packageIdentity.name).toBe("pkg-b");
  });

  it("filters to target package when strategy is package", () => {
    const packageConfig = { ...config, strategy: "package" as const, targetPackage: "pkg-a" };
    const candidates = [
      makeCandidate("pkg-a", "1.0.0", "1.0.1", "patch"),
      makeCandidate("pkg-b", "1.0.0", "1.0.1", "patch"),
    ];
    const result = filterCandidates(candidates, packageConfig);
    expect(result.length).toBe(1);
    expect(result[0].packageIdentity.name).toBe("pkg-a");
  });
});

describe("requiresApproval", () => {
  it("returns true for major updates", () => {
    const candidate = makeCandidate("pkg", "1.0.0", "2.0.0", "major");
    expect(requiresApproval(candidate)).toBe(true);
  });

  it("returns true for security updates", () => {
    const candidate = makeCandidate("pkg", "1.0.0", "1.0.1", "security");
    expect(requiresApproval(candidate)).toBe(true);
  });

  it("returns false for patch updates", () => {
    const candidate = makeCandidate("pkg", "1.0.0", "1.0.1", "patch");
    expect(requiresApproval(candidate)).toBe(false);
  });
});
