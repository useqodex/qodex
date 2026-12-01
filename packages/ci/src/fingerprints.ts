import type { FailureFingerprint, PackageIdentity, TestCase } from "./contracts";

const fingerprintSeparator = "|||";

export function generateFailureFingerprint(
  testCase: TestCase,
  dependencies: PackageIdentity[] = [],
): FailureFingerprint {
  if (!testCase.failure) {
    throw new Error("Cannot generate fingerprint for passing test");
  }

  const normalizedMessage = normalizeFailureMessage(testCase.failure.message);
  const hash = hashString(
    `${testCase.name}${fingerprintSeparator}${testCase.failure.type}${fingerprintSeparator}${normalizedMessage}`,
  );

  return {
    id: `fp-${hash.slice(0, 16)}`,
    hash,
    testName: testCase.name,
    failureType: testCase.failure.type,
    failureMessage: testCase.failure.message,
    normalizedMessage,
    category: testCase.failure.category,
    framework: testCase.framework,
    firstSeen: new Date().toISOString(),
    lastSeen: new Date().toISOString(),
    occurrences: 1,
    associatedDependencies: dependencies,
    isFlaky: testCase.failure.isFlaky,
  };
}

export function updateFailureFingerprint(
  existing: FailureFingerprint,
  testCase: TestCase,
  dependencies: PackageIdentity[] = [],
): FailureFingerprint {
  if (!testCase.failure) {
    return existing;
  }

  const newDeps = [...existing.associatedDependencies];
  for (const dep of dependencies) {
    if (!newDeps.some((d) => d.canonicalId === dep.canonicalId)) {
      newDeps.push(dep);
    }
  }

  return {
    ...existing,
    lastSeen: new Date().toISOString(),
    occurrences: existing.occurrences + 1,
    associatedDependencies: newDeps,
    isFlaky: existing.isFlaky || testCase.failure.isFlaky,
  };
}

export function generateFingerprintsFromTestRun(
  testRun: import("./contracts").TestRun,
  dependencies: PackageIdentity[] = [],
): FailureFingerprint[] {
  const fingerprints: FailureFingerprint[] = [];

  for (const suite of testRun.suites) {
    for (const testCase of suite.tests) {
      if (testCase.failure && (testCase.status === "failed" || testCase.status === "error")) {
        const fp = generateFailureFingerprint(testCase, dependencies);
        fingerprints.push(fp);
      }
    }
  }

  return fingerprints;
}

function normalizeFailureMessage(message: string): string {
  return message
    .replace(/\d+/g, "N")
    .replace(/0x[0-9a-fA-F]+/g, "HEX")
    .replace(/\/[^\s]+/g, "PATH")
    .replace(/\\?[A-Za-z]:\\[^\s]+/g, "WIN_PATH")
    .replace(/https?:\/\/[^\s]+/g, "URL")
    .replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, "IP")
    .replace(/[\w.-]+@[\w.-]+\.\w+/g, "EMAIL")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function hashString(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash).toString(16).padStart(8, "0");
}

export function compareFingerprints(a: FailureFingerprint, b: FailureFingerprint): number {
  if (a.hash === b.hash) return 1.0;

  let score = 0;
  let factors = 0;

  if (a.failureType === b.failureType) {
    score += 0.3;
  }
  factors += 0.3;

  if (a.category === b.category) {
    score += 0.2;
  }
  factors += 0.2;

  const nameSimilarity = stringSimilarity(a.testName, b.testName);
  score += nameSimilarity * 0.3;
  factors += 0.3;

  const msgSimilarity = stringSimilarity(a.normalizedMessage, b.normalizedMessage);
  score += msgSimilarity * 0.2;
  factors += 0.2;

  return factors > 0 ? score / factors : 0;
}

function stringSimilarity(a: string, b: string): number {
  if (a === b) return 1.0;
  if (a.length === 0 || b.length === 0) return 0.0;

  const longer = a.length > b.length ? a : b;
  const shorter = a.length > b.length ? b : a;

  const distance = levenshteinDistance(longer, shorter);
  return 1 - distance / longer.length;
}

function levenshteinDistance(a: string, b: string): number {
  const matrix: number[][] = [];

  for (let i = 0; i <= b.length; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= a.length; j++) {
    if (matrix[0]) matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      const row = matrix[i];
      const prevRow = matrix[i - 1];
      if (!row || !prevRow) continue;
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        row[j] = prevRow[j - 1] ?? 0;
      } else {
        row[j] = Math.min((prevRow[j - 1] ?? 0) + 1, (row[j - 1] ?? 0) + 1, (prevRow[j] ?? 0) + 1);
      }
    }
  }

  return matrix[b.length]?.[a.length] ?? 0;
}

export function clusterFingerprints(
  fingerprints: FailureFingerprint[],
  threshold = 0.7,
): FailureFingerprint[][] {
  const clusters: FailureFingerprint[][] = [];
  const used = new Set<number>();

  for (let i = 0; i < fingerprints.length; i++) {
    if (used.has(i)) continue;

    const fp = fingerprints[i];
    if (!fp) continue;

    const cluster = [fp];
    used.add(i);

    for (let j = i + 1; j < fingerprints.length; j++) {
      if (used.has(j)) continue;

      const otherFp = fingerprints[j];
      if (!otherFp) continue;

      const similarity = compareFingerprints(fp, otherFp);
      if (similarity >= threshold) {
        cluster.push(otherFp);
        used.add(j);
      }
    }

    clusters.push(cluster);
  }

  return clusters;
}
