// Qodex Plugin & Adapter SDK - Semver Utilities
// Minimal semver implementation for version comparison

export interface ParsedVersion {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  build: string[];
}

export function parse(version: string): ParsedVersion {
  const match = version.match(
    /^v?(\d+)\.(\d+)\.(\d+)(?:-([a-zA-Z0-9.-]+))?(?:\+([a-zA-Z0-9.-]+))?$/,
  );
  if (!match) {
    throw new Error(`Invalid version format: ${version}`);
  }
  const major = match[1];
  const minor = match[2];
  const patch = match[3];
  if (major === undefined || minor === undefined || patch === undefined) {
    throw new Error(`Invalid version format: ${version}`);
  }
  return {
    major: parseInt(major, 10),
    minor: parseInt(minor, 10),
    patch: parseInt(patch, 10),
    prerelease: match[4] ? match[4].split(".") : [],
    build: match[5] ? match[5].split(".") : [],
  };
}

export function compare(a: ParsedVersion | string, b: ParsedVersion | string): number {
  const vA = typeof a === "string" ? parse(a) : a;
  const vB = typeof b === "string" ? parse(b) : b;

  if (vA.major !== vB.major) return vA.major - vB.major;
  if (vA.minor !== vB.minor) return vA.minor - vB.minor;
  if (vA.patch !== vB.patch) return vA.patch - vB.patch;

  // Prerelease handling
  if (vA.prerelease.length > 0 && vB.prerelease.length === 0) return -1;
  if (vA.prerelease.length === 0 && vB.prerelease.length > 0) return 1;
  if (vA.prerelease.length > 0 && vB.prerelease.length > 0) {
    for (let i = 0; i < Math.max(vA.prerelease.length, vB.prerelease.length); i++) {
      const partA = vA.prerelease[i];
      const partB = vB.prerelease[i];
      if (partA === undefined) return -1;
      if (partB === undefined) return 1;

      const numA = parseInt(partA, 10);
      const numB = parseInt(partB, 10);
      const isNumA = !Number.isNaN(numA);
      const isNumB = !Number.isNaN(numB);

      if (isNumA && isNumB) {
        if (numA !== numB) return numA - numB;
      } else if (isNumA) {
        return -1;
      } else if (isNumB) {
        return 1;
      } else {
        if (partA !== partB) return partA.localeCompare(partB);
      }
    }
  }

  return 0;
}

export function satisfies(version: string, range: string): boolean {
  const parsed = parse(version);
  return satisfiesRange(parsed, range);
}

function satisfiesRange(version: ParsedVersion, range: string): boolean {
  const trimmed = range.trim();

  // Handle operators
  if (trimmed.startsWith("^")) {
    const target = parse(trimmed.slice(1));
    return version.major === target.major && compare(version, target) >= 0;
  }
  if (trimmed.startsWith("~")) {
    const target = parse(trimmed.slice(1));
    return (
      version.major === target.major &&
      version.minor === target.minor &&
      compare(version, target) >= 0
    );
  }
  if (trimmed.startsWith(">=")) {
    const target = parse(trimmed.slice(2));
    return compare(version, target) >= 0;
  }
  if (trimmed.startsWith(">")) {
    const target = parse(trimmed.slice(1));
    return compare(version, target) > 0;
  }
  if (trimmed.startsWith("<=")) {
    const target = parse(trimmed.slice(2));
    return compare(version, target) <= 0;
  }
  if (trimmed.startsWith("<")) {
    const target = parse(trimmed.slice(1));
    return compare(version, target) < 0;
  }
  if (trimmed.startsWith("=") || trimmed.startsWith("==")) {
    const target = parse(trimmed.replace(/^=?=?/, ""));
    return compare(version, target) === 0;
  }
  if (trimmed.startsWith("!=")) {
    const target = parse(trimmed.slice(2));
    return compare(version, target) !== 0;
  }

  // Handle ranges like "1.0.0 - 2.0.0" or ">=1.0.0 <2.0.0"
  const orParts = trimmed.split("||").map((p) => p.trim());
  for (const orPart of orParts) {
    const andParts = orPart.split(/\s+/).filter((p) => p.length > 0);
    let allSatisfied = true;
    for (const andPart of andParts) {
      if (!checkSingleRange(version, andPart)) {
        allSatisfied = false;
        break;
      }
    }
    if (allSatisfied) return true;
  }

  return false;
}

function checkSingleRange(version: ParsedVersion, range: string): boolean {
  if (range.startsWith(">=")) return compare(version, parse(range.slice(2))) >= 0;
  if (range.startsWith(">")) return compare(version, parse(range.slice(1))) > 0;
  if (range.startsWith("<=")) return compare(version, parse(range.slice(2))) <= 0;
  if (range.startsWith("<")) return compare(version, parse(range.slice(1))) < 0;
  if (range.startsWith("=") || range.startsWith("=="))
    return compare(version, parse(range.replace(/^=?=?/, ""))) === 0;
  if (range.startsWith("!=")) return compare(version, parse(range.slice(2))) !== 0;
  return compare(version, parse(range)) === 0;
}

export function maxSatisfying(versions: string[], range: string): string | null {
  let max: string | null = null;
  for (const v of versions) {
    if (satisfies(v, range)) {
      if (!max || compare(v, max) > 0) {
        max = v;
      }
    }
  }
  return max;
}

export function minSatisfying(versions: string[], range: string): string | null {
  let min: string | null = null;
  for (const v of versions) {
    if (satisfies(v, range)) {
      if (!min || compare(v, min) < 0) {
        min = v;
      }
    }
  }
  return min;
}

export function inc(
  version: string,
  release: "major" | "minor" | "patch" | "premajor" | "preminor" | "prepatch" | "prerelease",
  prereleaseId?: string,
): string {
  const parsed = parse(version);

  switch (release) {
    case "major":
      return `${parsed.major + 1}.0.0`;
    case "minor":
      return `${parsed.major}.${parsed.minor + 1}.0`;
    case "patch":
      return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}`;
    case "premajor":
      return `${parsed.major + 1}.0.0-${prereleaseId ?? "alpha"}.0`;
    case "preminor":
      return `${parsed.major}.${parsed.minor + 1}.0-${prereleaseId ?? "alpha"}.0`;
    case "prepatch":
      return `${parsed.major}.${parsed.minor}.${parsed.patch + 1}-${prereleaseId ?? "alpha"}.0`;
    case "prerelease":
      if (parsed.prerelease.length > 0) {
        const last = parsed.prerelease.at(-1);
        if (last === undefined) {
          return `${parsed.major}.${parsed.minor}.${parsed.patch}-${prereleaseId ?? "alpha"}.0`;
        }
        const num = parseInt(last, 10);
        if (!Number.isNaN(num)) {
          return `${parsed.major}.${parsed.minor}.${parsed.patch}-${parsed.prerelease.slice(0, -1).join(".")}.${num + 1}`;
        }
        return `${parsed.major}.${parsed.minor}.${parsed.patch}-${parsed.prerelease.join(".")}.0`;
      }
      return `${parsed.major}.${parsed.minor}.${parsed.patch}-${prereleaseId ?? "alpha"}.0`;
  }
}

export function clean(version: string): string | null {
  const match = version.match(/v?(\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?)(?:\+[a-zA-Z0-9.-]+)?/);
  return match?.[1] ?? null;
}

export function gte(a: string, b: string): boolean {
  return compare(a, b) >= 0;
}

export function gt(a: string, b: string): boolean {
  return compare(a, b) > 0;
}

export function lte(a: string, b: string): boolean {
  return compare(a, b) <= 0;
}

export function lt(a: string, b: string): boolean {
  return compare(a, b) < 0;
}

export function eq(a: string, b: string): boolean {
  return compare(a, b) === 0;
}

export function neq(a: string, b: string): boolean {
  return compare(a, b) !== 0;
}

export function cmp(a: string, b: string): number {
  return compare(a, b);
}

export function sort(versions: string[]): string[] {
  return [...versions].sort((a, b) => compare(a, b));
}

export function rsort(versions: string[]): string[] {
  return [...versions].sort((a, b) => -compare(a, b));
}

export function diff(a: string, b: string): "major" | "minor" | "patch" | "prerelease" | null {
  const parsedA = parse(a);
  const parsedB = parse(b);

  if (parsedA.major !== parsedB.major) return "major";
  if (parsedA.minor !== parsedB.minor) return "minor";
  if (parsedA.patch !== parsedB.patch) return "patch";
  if ((parsedA.prerelease?.length ?? 0) !== (parsedB.prerelease?.length ?? 0)) return "prerelease";
  return null;
}

export const semver = {
  parse,
  compare,
  satisfies,
  maxSatisfying,
  minSatisfying,
  inc,
  clean,
  gte,
  gt,
  lte,
  lt,
  eq,
  neq,
  cmp,
  sort,
  rsort,
  diff,
};
