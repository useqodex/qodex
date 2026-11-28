import { describe, expect, it } from "vitest";
import {
  compareSemVer,
  formatSemVer,
  isPrerelease,
  isStable,
  isValidSemVer,
  parseSemVer,
} from "./src/semver";

function unwrap<T>(value: T | undefined, message = "expected value to be defined"): T {
  if (value === undefined) {
    throw new Error(message);
  }
  return value;
}

describe("parseSemVer", () => {
  it("parses a valid SemVer", () => {
    const result = unwrap(parseSemVer("1.2.3"));
    expect(result).toEqual({
      major: 1,
      minor: 2,
      patch: 3,
      prerelease: [],
      build: [],
      raw: "1.2.3",
    });
  });

  it("parses a SemVer with prerelease", () => {
    const result = unwrap(parseSemVer("1.2.3-alpha.1"));
    expect(result.prerelease).toEqual(["alpha", "1"]);
    expect(result.raw).toBe("1.2.3-alpha.1");
  });

  it("parses a SemVer with build metadata", () => {
    const result = unwrap(parseSemVer("1.2.3+build.1"));
    expect(result.build).toEqual(["build", "1"]);
  });

  it("returns undefined for invalid SemVer", () => {
    expect(parseSemVer("not-a-version")).toBeUndefined();
    expect(parseSemVer("1.2")).toBeUndefined();
    expect(parseSemVer("")).toBeUndefined();
  });

  it("parses leading zeros correctly", () => {
    expect(parseSemVer("0.0.0")).toBeDefined();
    expect(parseSemVer("01.2.3")).toBeUndefined();
  });
});

describe("compareSemVer", () => {
  it("returns 0 for equal versions", () => {
    const a = unwrap(parseSemVer("1.2.3"));
    const b = unwrap(parseSemVer("1.2.3"));
    expect(compareSemVer(a, b)).toBe(0);
  });

  it("returns -1 when a < b", () => {
    const a = unwrap(parseSemVer("1.2.3"));
    const b = unwrap(parseSemVer("1.2.4"));
    expect(compareSemVer(a, b)).toBe(-1);
  });

  it("returns 1 when a > b", () => {
    const a = unwrap(parseSemVer("1.2.4"));
    const b = unwrap(parseSemVer("1.2.3"));
    expect(compareSemVer(a, b)).toBe(1);
  });

  it("compares major versions", () => {
    const a = unwrap(parseSemVer("1.0.0"));
    const b = unwrap(parseSemVer("2.0.0"));
    expect(compareSemVer(a, b)).toBe(-1);
  });

  it("treats prerelease as lower than release", () => {
    const a = unwrap(parseSemVer("1.0.0-alpha"));
    const b = unwrap(parseSemVer("1.0.0"));
    expect(compareSemVer(a, b)).toBe(-1);
  });

  it("compares prerelease identifiers", () => {
    const a = unwrap(parseSemVer("1.0.0-alpha"));
    const b = unwrap(parseSemVer("1.0.0-beta"));
    expect(compareSemVer(a, b)).toBe(-1);
  });
});

describe("isValidSemVer", () => {
  it("returns true for valid SemVer", () => {
    expect(isValidSemVer("1.2.3")).toBe(true);
    expect(isValidSemVer("0.0.0")).toBe(true);
  });

  it("returns false for invalid input", () => {
    expect(isValidSemVer("not-a-version")).toBe(false);
    expect(isValidSemVer(undefined)).toBe(false);
    expect(isValidSemVer(null)).toBe(false);
  });
});

describe("isStable / isPrerelease", () => {
  it("detects stable versions", () => {
    expect(isStable(unwrap(parseSemVer("1.2.3")))).toBe(true);
    expect(isStable(unwrap(parseSemVer("1.2.3-alpha")))).toBe(false);
  });

  it("detects prerelease versions", () => {
    expect(isPrerelease(unwrap(parseSemVer("1.2.3-alpha")))).toBe(true);
    expect(isPrerelease(unwrap(parseSemVer("1.2.3")))).toBe(false);
  });
});

describe("formatSemVer", () => {
  it("formats a SemVer back to string", () => {
    expect(formatSemVer(unwrap(parseSemVer("1.2.3")))).toBe("1.2.3");
    expect(formatSemVer(unwrap(parseSemVer("1.2.3-alpha.1+build.2")))).toBe(
      "1.2.3-alpha.1+build.2",
    );
  });
});
