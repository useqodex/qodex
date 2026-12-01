import type {
  ConfidenceLevel,
  FailureFingerprint,
  FlakyTestHeuristic,
  TestCase,
  TestRun,
} from "./contracts";

interface TestHistoryEntry {
  testCase: TestCase;
  timestamp: string;
  runId: string;
}

export class FlakyTestDetector {
  private history: Map<string, TestHistoryEntry[]> = new Map();
  private readonly maxHistoryPerTest: number;
  private readonly flakyThreshold: number;

  constructor(maxHistoryPerTest = 100, flakyThreshold = 0.1) {
    this.maxHistoryPerTest = maxHistoryPerTest;
    this.flakyThreshold = flakyThreshold;
  }

  addTestRun(run: TestRun, runId: string): void {
    for (const suite of run.suites) {
      for (const testCase of suite.tests) {
        const key = this.getTestKey(testCase);
        const entry: TestHistoryEntry = { testCase, timestamp: run.timestamp, runId };

        const history = this.history.get(key) || [];
        history.push(entry);
        if (history.length > this.maxHistoryPerTest) {
          history.shift();
        }
        this.history.set(key, history);
      }
    }
  }

  detectFlakyTests(): FlakyTestHeuristic[] {
    const heuristics: FlakyTestHeuristic[] = [];

    for (const [key, history] of this.history) {
      if (history.length < 2) continue;

      const heuristic = this.analyzeTestHistory(key, history);
      if (heuristic) {
        heuristics.push(heuristic);
      }
    }

    return heuristics.sort((a, b) => b.flakyRate - a.flakyRate);
  }

  private analyzeTestHistory(_key: string, history: TestHistoryEntry[]): FlakyTestHeuristic | null {
    const totalRuns = history.length;
    let failureCount = 0;
    let _passedCount = 0;
    let _skippedCount = 0;

    for (const entry of history) {
      switch (entry.testCase.status) {
        case "failed":
        case "error":
          failureCount++;
          break;
        case "passed":
          _passedCount++;
          break;
        case "skipped":
          _skippedCount++;
          break;
      }
    }

    const flakyRate = failureCount / totalRuns;
    if (flakyRate < this.flakyThreshold) return null;

    const firstEntry = history[0];
    if (!firstEntry) return null;
    const patterns = this.detectFailurePatterns(history);
    const recentOccurrences = this.countRecentFailures(history, 10);

    let confidence: ConfidenceLevel = "low";
    if (totalRuns >= 20 && flakyRate >= 0.3) confidence = "high";
    else if (totalRuns >= 10 && flakyRate >= 0.2) confidence = "medium";
    else if (totalRuns >= 5 && flakyRate >= 0.15) confidence = "low";

    return {
      testName: firstEntry.testCase.name,
      framework: firstEntry.testCase.framework,
      failureCount,
      totalRuns,
      flakyRate,
      confidence,
      patterns,
      recentOccurrences,
      associatedFingerprints: [],
    };
  }

  private detectFailurePatterns(history: TestHistoryEntry[]): string[] {
    const patterns: string[] = [];
    const failureMessages = history
      .filter((e) => e.testCase.failure)
      .map((e) => e.testCase.failure?.message)
      .filter((m): m is string => m !== undefined);

    if (failureMessages.length === 0) return patterns;

    const commonWords = this.findCommonWords(failureMessages);
    if (commonWords.length > 0) {
      patterns.push(`Common failure terms: ${commonWords.join(", ")}`);
    }

    const errorTypes = new Set(failureMessages.map((m) => this.extractErrorType(m)));
    if (errorTypes.size > 1) {
      patterns.push(`Multiple error types: ${Array.from(errorTypes).join(", ")}`);
    }

    const hasTimeout = failureMessages.some((m) => /timeout/i.test(m));
    if (hasTimeout) patterns.push("Timeout-related failures");

    const hasAssertion = failureMessages.some((m) => /assert|expect.*to/i.test(m));
    if (hasAssertion) patterns.push("Assertion failures");

    return patterns;
  }

  private findCommonWords(messages: string[]): string[] {
    const wordCounts = new Map<string, number>();
    const stopWords = new Set([
      "the",
      "and",
      "or",
      "but",
      "in",
      "on",
      "at",
      "to",
      "for",
      "of",
      "a",
      "an",
      "is",
      "was",
      "were",
      "been",
      "be",
      "have",
      "has",
      "had",
      "do",
      "does",
      "did",
      "will",
      "would",
      "could",
      "should",
      "may",
      "might",
      "must",
      "can",
      "this",
      "that",
      "these",
      "those",
      "it",
      "its",
      "as",
      "by",
      "from",
      "with",
      "about",
      "into",
      "through",
      "during",
      "before",
      "after",
      "above",
      "below",
      "between",
      "under",
      "again",
      "further",
      "then",
      "once",
    ]);

    for (const message of messages) {
      const words = message.toLowerCase().match(/\b\w{4,}\b/g) || [];
      for (const word of words) {
        if (!stopWords.has(word)) {
          wordCounts.set(word, (wordCounts.get(word) || 0) + 1);
        }
      }
    }

    return Array.from(wordCounts.entries())
      .filter(([, count]) => count >= Math.ceil(messages.length * 0.3))
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([word]) => word);
  }

  private extractErrorType(message: string): string {
    const match = message.match(/^(\s*)([A-Z][a-zA-Z]*Error|[A-Z][a-zA-Z]*Exception):/);
    if (match?.[2]) return match[2];
    return "Error";
  }

  private countRecentFailures(history: TestHistoryEntry[], recentCount: number): number {
    const recent = history.slice(-recentCount);
    return recent.filter((e) => e.testCase.status === "failed" || e.testCase.status === "error")
      .length;
  }

  private getTestKey(testCase: TestCase): string {
    const parts = [];
    if (testCase.file) parts.push(testCase.file);
    if (testCase.className) parts.push(testCase.className);
    parts.push(testCase.name);
    return parts.join("::");
  }

  getHistory(key: string): TestHistoryEntry[] {
    return this.history.get(key) || [];
  }

  clear(): void {
    this.history.clear();
  }
}

export function detectFlakyTestsFromRuns(
  runs: TestRun[],
  flakyThreshold = 0.1,
): FlakyTestHeuristic[] {
  const detector = new FlakyTestDetector(100, flakyThreshold);

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    if (run) detector.addTestRun(run, `run-${i}`);
  }

  return detector.detectFlakyTests();
}

export function correlateFlakyWithFingerprints(
  heuristics: FlakyTestHeuristic[],
  fingerprints: FailureFingerprint[],
): FlakyTestHeuristic[] {
  return heuristics.map((heuristic) => {
    const related = fingerprints.filter((fp) => {
      return (
        fp.testName === heuristic.testName ||
        fp.testName.includes(heuristic.testName) ||
        heuristic.testName.includes(fp.testName)
      );
    });
    return {
      ...heuristic,
      associatedFingerprints: related.map((fp) => fp.id),
    };
  });
}
