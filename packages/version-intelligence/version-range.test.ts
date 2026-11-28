import { describe, expect, it } from "vitest";
import {
  filterVersionsByRange,
  maxSatisfying,
  minSatisfying,
  satisfiesRange,
} from "./src/version-range";

describe("satisfiesRange", () => {
  it("exact match", () => {
    const result = satisfiesRange("1.2.3", "1.2.3");
    expect(result.satisfies).toBe(true);
  });

  it("exact non-match", () => {
    const result = satisfiesRange("1.2.3", "1.2.4");
    expect(result.satisfies).toBe(false);
  });

  it("caret range: ^1.2.3", () => {
    expect(satisfiesRange("1.2.3", "^1.2.3").satisfies).toBe(true);
    expect(satisfiesRange("1.3.0", "^1.2.3").satisfies).toBe(true);
    expect(satisfiesRange("2.0.0", "^1.2.3").satisfies).toBe(false);
    expect(satisfiesRange("1.2.2", "^1.2.3").satisfies).toBe(false);
  });

  it("caret range with zero major: ^0.2.3", () => {
    expect(satisfiesRange("0.2.3", "^0.2.3").satisfies).toBe(true);
    expect(satisfiesRange("0.3.0", "^0.2.3").satisfies).toBe(false);
    expect(satisfiesRange("0.2.4", "^0.2.3").satisfies).toBe(true);
  });

  it("tilde range: ~1.2.3", () => {
    expect(satisfiesRange("1.2.3", "~1.2.3").satisfies).toBe(true);
    expect(satisfiesRange("1.2.4", "~1.2.3").satisfies).toBe(true);
    expect(satisfiesRange("1.3.0", "~1.2.3").satisfies).toBe(false);
    expect(satisfiesRange("1.2.2", "~1.2.3").satisfies).toBe(false);
  });

  it("greater-than range", () => {
    expect(satisfiesRange("2.0.0", ">1.0.0").satisfies).toBe(true);
    expect(satisfiesRange("1.0.0", ">1.0.0").satisfies).toBe(false);
  });

  it("greater-than-or-equal range", () => {
    expect(satisfiesRange("1.0.0", ">=1.0.0").satisfies).toBe(true);
    expect(satisfiesRange("2.0.0", ">=1.0.0").satisfies).toBe(true);
    expect(satisfiesRange("0.9.0", ">=1.0.0").satisfies).toBe(false);
  });

  it("less-than range", () => {
    expect(satisfiesRange("1.0.0", "<2.0.0").satisfies).toBe(true);
    expect(satisfiesRange("2.0.0", "<2.0.0").satisfies).toBe(false);
  });

  it("less-than-or-equal range", () => {
    expect(satisfiesRange("1.0.0", "<=1.0.0").satisfies).toBe(true);
    expect(satisfiesRange("2.0.0", "<=1.0.0").satisfies).toBe(false);
  });

  it("x-range: 1.x", () => {
    expect(satisfiesRange("1.2.3", "1.x").satisfies).toBe(true);
    expect(satisfiesRange("2.0.0", "1.x").satisfies).toBe(false);
  });

  it("x-range: 1.2.x", () => {
    expect(satisfiesRange("1.2.3", "1.2.x").satisfies).toBe(true);
    expect(satisfiesRange("1.3.0", "1.2.x").satisfies).toBe(false);
  });

  it("hyphen range: 1.2.3 - 2.3.4", () => {
    expect(satisfiesRange("1.5.0", "1.2.3 - 2.3.4").satisfies).toBe(true);
    expect(satisfiesRange("1.1.0", "1.2.3 - 2.3.4").satisfies).toBe(false);
    expect(satisfiesRange("3.0.0", "1.2.3 - 2.3.4").satisfies).toBe(false);
  });

  it("rejects invalid version", () => {
    const result = satisfiesRange("not-a-version", "1.x");
    expect(result.satisfies).toBe(false);
    expect(result.matchedRange).toBeUndefined();
  });
});

describe("filterVersionsByRange", () => {
  const versions = ["1.0.0", "1.2.3", "2.0.0", "2.1.0", "3.0.0-beta"];

  it("filters versions by caret range", () => {
    const result = filterVersionsByRange(versions, "^1.2.3");
    expect(result.satisfied).toEqual(["1.2.3"]);
    expect(result.unsatisfied).toEqual(["1.0.0", "2.0.0", "2.1.0", "3.0.0-beta"]);
  });

  it("sorts satisfied versions descending", () => {
    const all = ["1.0.0", "1.5.0", "1.2.0", "2.0.0"];
    const result = filterVersionsByRange(all, "1.x");
    expect(result.satisfied).toEqual(["1.5.0", "1.2.0", "1.0.0"]);
  });
});

describe("maxSatisfying", () => {
  const versions = ["1.0.0", "1.2.3", "2.0.0", "2.1.0"];

  it("returns the highest matching version", () => {
    expect(maxSatisfying(versions, "^1.0.0")).toBe("1.2.3");
    expect(maxSatisfying(versions, "2.x")).toBe("2.1.0");
    expect(maxSatisfying(versions, "3.x")).toBeUndefined();
  });
});

describe("minSatisfying", () => {
  const versions = ["1.0.0", "1.2.3", "2.0.0", "2.1.0"];

  it("returns the lowest matching version", () => {
    expect(minSatisfying(versions, "^1.0.0")).toBe("1.0.0");
    expect(minSatisfying(versions, "2.x")).toBe("2.0.0");
    expect(minSatisfying(versions, "3.x")).toBeUndefined();
  });
});
