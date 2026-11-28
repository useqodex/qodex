// ---------------------------------------------------------------------------
// SemVer range resolution
// ---------------------------------------------------------------------------

import type { SemVer } from "./semver";
import { compareSemVer, isValidSemVer, parseSemVer } from "./semver";

/**
 * Parses a SemVer string that is guaranteed to be valid.
 * Throws if the string is not valid SemVer (programming error).
 */
function requireSemVer(version: string): SemVer {
  const parsed = parseSemVer(version);
  if (!parsed) {
    throw new Error(`Internal error: "${version}" should be valid SemVer`);
  }
  return parsed;
}

/**
 * Result of evaluating a version range against a candidate version.
 */
export interface RangeEvaluation {
  satisfies: boolean;
  matchedRange: string | undefined;
  reason: string;
}

/**
 * Parses a simple SemVer range and checks if a version satisfies it.
 * Supported range formats:
 *   - Exact: "1.2.3"
 *   - Caret: "^1.2.3" (>=1.2.3 <2.0.0)
 *   - Tilde: "~1.2.3" (>=1.2.3 <1.3.0)
 *   - Greater-than: ">1.2.3", ">=1.2.3"
 *   - Less-than: "<1.2.3", "<=1.2.3"
 *   - Hyphen: "1.2.3 - 2.3.4"
 *   - Or-ranges: "1.x", "1.*"
 */
export function satisfiesRange(version: string, range: string): RangeEvaluation {
  if (!isValidSemVer(version)) {
    return {
      satisfies: false,
      matchedRange: undefined,
      reason: `Version "${version}" is not valid SemVer`,
    };
  }

  const parsedVersion = requireSemVer(version);
  const trimmedRange = range.trim();

  // Parse the range into a predicate
  const predicate = parseRange(trimmedRange);
  const result = predicate(parsedVersion);

  return {
    satisfies: result,
    matchedRange: result ? trimmedRange : undefined,
    reason: result
      ? `Version ${version} satisfies range ${range}`
      : `Version ${version} does not satisfy range ${range}`,
  };
}

type RangePredicate = (semver: SemVer) => boolean;

function parseRange(range: string): RangePredicate {
  const trimmed = range.trim();

  // Handle OR ranges: "1.x || 2.x"
  if (trimmed.includes("||")) {
    const parts = trimmed.split("||").map((p) => p.trim());
    const predicates = parts.map((p) => parseRange(p));
    return (semver) => predicates.some((pred) => pred(semver));
  }

  // Handle hyphen ranges: "1.2.3 - 2.3.4"
  const hyphenMatch = trimmed.match(/^(.+?)\s*-\s*(.+?)$/);
  if (hyphenMatch?.[1] && hyphenMatch[2]) {
    const low = parseSemVer(hyphenMatch[1].trim());
    const high = parseSemVer(hyphenMatch[2].trim());
    if (low && high) {
      return (semver) => compareSemVer(semver, low) >= 0 && compareSemVer(semver, high) <= 0;
    }
  }

  // Handle x-ranges: "1.x", "1.*", "1.2.x"
  const xRangeMatch = trimmed.match(/^(\d+)(?:\.(\d+))?(?:\.([x*]))?$/);
  if (xRangeMatch?.[1]) {
    const major = parseInt(xRangeMatch[1], 10);
    const minorStr = xRangeMatch[2];
    const patchStr = xRangeMatch[3];

    if (patchStr !== undefined && minorStr !== undefined) {
      const minor = parseInt(minorStr, 10);
      const low: SemVer = {
        major,
        minor,
        patch: 0,
        prerelease: [],
        build: [],
        raw: `${major}.${minor}.0`,
      };
      const high: SemVer = {
        major,
        minor: minor + 1,
        patch: 0,
        prerelease: [],
        build: [],
        raw: `${major}.${minor + 1}.0`,
      };
      return (semver) => compareSemVer(semver, low) >= 0 && compareSemVer(semver, high) < 0;
    }

    if (minorStr !== undefined) {
      const low: SemVer = {
        major,
        minor: 0,
        patch: 0,
        prerelease: [],
        build: [],
        raw: `${major}.0.0`,
      };
      const high: SemVer = {
        major: major + 1,
        minor: 0,
        patch: 0,
        prerelease: [],
        build: [],
        raw: `${major + 1}.0.0`,
      };
      return (semver) => compareSemVer(semver, low) >= 0 && compareSemVer(semver, high) < 0;
    }

    const low: SemVer = {
      major,
      minor: 0,
      patch: 0,
      prerelease: [],
      build: [],
      raw: `${major}.0.0`,
    };
    const high: SemVer = {
      major: major + 1,
      minor: 0,
      patch: 0,
      prerelease: [],
      build: [],
      raw: `${major + 1}.0.0`,
    };
    return (semver) => compareSemVer(semver, low) >= 0 && compareSemVer(semver, high) < 0;
  }

  // Handle caret: "^1.2.3" -> >=1.2.3 <2.0.0 (or >=1.2.3 <1.0.0 if major is 0)
  const caretMatch = trimmed.match(/^\^(\d+\.\d+\.\d+)$/);
  if (caretMatch?.[1]) {
    const base = requireSemVer(caretMatch[1]);
    const low: SemVer = { ...base };
    const high: SemVer =
      base.major === 0
        ? {
            major: 0,
            minor: base.minor + 1,
            patch: 0,
            prerelease: [],
            build: [],
            raw: `${base.major}.${base.minor + 1}.0`,
          }
        : {
            major: base.major + 1,
            minor: 0,
            patch: 0,
            prerelease: [],
            build: [],
            raw: `${base.major + 1}.0.0`,
          };
    return (semver) => compareSemVer(semver, low) >= 0 && compareSemVer(semver, high) < 0;
  }

  // Handle tilde: "~1.2.3" -> >=1.2.3 <1.3.0
  const tildeMatch = trimmed.match(/^~(\d+\.\d+\.\d+)$/);
  if (tildeMatch?.[1]) {
    const base = requireSemVer(tildeMatch[1]);
    const low: SemVer = { ...base };
    const high: SemVer =
      base.major === 0 && base.minor === 0
        ? {
            major: 0,
            minor: 0,
            patch: base.patch + 1,
            prerelease: [],
            build: [],
            raw: `${base.major}.${base.minor}.${base.patch + 1}`,
          }
        : {
            major: base.major,
            minor: base.minor + 1,
            patch: 0,
            prerelease: [],
            build: [],
            raw: `${base.major}.${base.minor + 1}.0`,
          };
    return (semver) => compareSemVer(semver, low) >= 0 && compareSemVer(semver, high) < 0;
  }

  // Handle exact version: "1.2.3"
  const exactMatch = trimmed.match(/^(\d+\.\d+\.\d+)$/);
  if (exactMatch?.[1]) {
    const target = requireSemVer(exactMatch[1]);
    return (semver) => compareSemVer(semver, target) === 0;
  }

  // Handle >=, >, <=, <
  const gteMatch = trimmed.match(/^>=(\d+\.\d+\.\d+)$/);
  if (gteMatch?.[1]) {
    const low = requireSemVer(gteMatch[1]);
    return (semver) => compareSemVer(semver, low) >= 0;
  }

  const gtMatch = trimmed.match(/^>(\d+\.\d+\.\d+)$/);
  if (gtMatch?.[1]) {
    const low = requireSemVer(gtMatch[1]);
    return (semver) => compareSemVer(semver, low) > 0;
  }

  const lteMatch = trimmed.match(/^<=(\d+\.\d+\.\d+)$/);
  if (lteMatch?.[1]) {
    const high = requireSemVer(lteMatch[1]);
    return (semver) => compareSemVer(semver, high) <= 0;
  }

  const ltMatch = trimmed.match(/^<(\d+\.\d+\.\d+)$/);
  if (ltMatch?.[1]) {
    const high = requireSemVer(ltMatch[1]);
    return (semver) => compareSemVer(semver, high) < 0;
  }

  // Unknown range: only exact match
  return (semver) => {
    if (!isValidSemVer(trimmed)) return false;
    const target = requireSemVer(trimmed);
    return compareSemVer(semver, target) === 0;
  };
}

/**
 * Filters a list of versions to those that satisfy the given range.
 * Returns versions sorted by SemVer comparison (descending = newest first).
 */
export function filterVersionsByRange(
  versions: string[],
  range: string,
): { satisfied: string[]; unsatisfied: string[] } {
  const predicate = parseRange(range);
  const satisfied: string[] = [];
  const unsatisfied: string[] = [];

  for (const version of versions) {
    if (!isValidSemVer(version)) {
      unsatisfied.push(version);
      continue;
    }
    const semver = requireSemVer(version);
    if (predicate(semver)) {
      satisfied.push(version);
    } else {
      unsatisfied.push(version);
    }
  }

  // Sort satisfied versions descending (newest first)
  satisfied.sort((a, b) => {
    const aParsed = requireSemVer(a);
    const bParsed = requireSemVer(b);
    return compareSemVer(bParsed, aParsed);
  });

  return { satisfied, unsatisfied };
}

/**
 * Finds the highest version that satisfies the range.
 * Returns undefined if no version satisfies.
 */
export function maxSatisfying(versions: string[], range: string): string | undefined {
  const { satisfied } = filterVersionsByRange(versions, range);
  return satisfied.length > 0 ? satisfied[0] : undefined;
}

/**
 * Finds the lowest version that satisfies the range.
 * Returns undefined if no version satisfies.
 */
export function minSatisfying(versions: string[], range: string): string | undefined {
  const { satisfied } = filterVersionsByRange(versions, range);
  return satisfied.length > 0 ? satisfied[satisfied.length - 1] : undefined;
}
