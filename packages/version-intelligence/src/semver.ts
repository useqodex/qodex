// ---------------------------------------------------------------------------
// SemVer handling for version intelligence
// ---------------------------------------------------------------------------

/**
 * Parsed SemVer version: major.minor.patch with optional prerelease and build.
 */
export interface SemVer {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
  build: string[];
  raw: string;
}

const semverRegex =
  /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?(?:\+([0-9a-zA-Z-]+(?:\.[0-9a-zA-Z-]+)*))?$/;

/**
 * Parses a SemVer version string.
 * Returns undefined if the string is not valid SemVer.
 */
export function parseSemVer(version: string): SemVer | undefined {
  if (typeof version !== "string" || version.length === 0) {
    return undefined;
  }

  const match = semverRegex.exec(version);
  if (!match) {
    return undefined;
  }

  const major = parseInt(match[1] ?? "0", 10);
  const minor = parseInt(match[2] ?? "0", 10);
  const patch = parseInt(match[3] ?? "0", 10);
  const prerelease = match[4] ? match[4].split(".").filter((part) => part.length > 0) : [];
  const build = match[5] ? match[5].split(".") : [];

  return { major, minor, patch, prerelease, build, raw: version };
}

/**
 * Compares two SemVer versions.
 * Returns -1 if a < b, 0 if a === b, 1 if a > b.
 * Prerelease versions have lower precedence than the associated normal version.
 */
export function compareSemVer(a: SemVer, b: SemVer): number {
  const majorCmp = a.major - b.major;
  if (majorCmp !== 0) return majorCmp;

  const minorCmp = a.minor - b.minor;
  if (minorCmp !== 0) return minorCmp;

  const patchCmp = a.patch - b.patch;
  if (patchCmp !== 0) return patchCmp;

  // Compare prerelease
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  if (a.prerelease.length === 0) return 1; // a has no prerelease, a > b
  if (b.prerelease.length === 0) return -1; // b has no prerelease, a < b

  const maxLen = Math.max(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < maxLen; i++) {
    const aPart = a.prerelease[i];
    const bPart = b.prerelease[i];

    if (aPart === undefined) return -1; // a ran out, a < b
    if (bPart === undefined) return 1; // b ran out, a > b

    const aNumeric = /^\d+$/.test(aPart);
    const bNumeric = /^\d+$/.test(bPart);

    if (aNumeric && bNumeric) {
      const aNum = parseInt(aPart, 10);
      const bNum = parseInt(bPart, 10);
      if (aNum !== bNum) return aNum - bNum;
    } else if (aNumeric) {
      return -1; // numeric < alphanumeric
    } else if (bNumeric) {
      return 1; // alphanumeric > numeric
    } else {
      const strCmp = aPart.localeCompare(bPart);
      if (strCmp !== 0) return strCmp;
    }
  }

  return 0;
}

/**
 * Checks whether a version string is valid SemVer.
 */
export function isValidSemVer(version: unknown): version is string {
  if (typeof version !== "string") return false;
  return semverRegex.test(version);
}

/**
 * Checks whether a version is a prerelease (has prerelease tags).
 */
export function isPrerelease(version: SemVer): boolean {
  return version.prerelease.length > 0;
}

/**
 * Checks whether a version is a stable release (no prerelease tags).
 */
export function isStable(version: SemVer): boolean {
  return version.prerelease.length === 0;
}

/**
 * Formats a SemVer back to its string representation.
 */
export function formatSemVer(semver: SemVer): string {
  let result = `${semver.major}.${semver.minor}.${semver.patch}`;
  if (semver.prerelease.length > 0) {
    result += `-${semver.prerelease.join(".")}`;
  }
  if (semver.build.length > 0) {
    result += `+${semver.build.join(".")}`;
  }
  return result;
}
