import type { AffectedSymbol, CodeSymbol, FileClassification, GitDiffEntry } from "./contracts";

export function mapSymbolsToDiff(symbols: CodeSymbol[], diffEntry: GitDiffEntry): AffectedSymbol[] {
  const affected: AffectedSymbol[] = [];
  const changedLines = getChangedLineNumbers(diffEntry);

  for (const symbol of symbols) {
    const impact = calculateSymbolImpact(symbol, changedLines);
    if (impact !== "unknown") {
      affected.push({
        symbol,
        changeType: "modified",
        affectedLines: getSymbolChangedLines(symbol, changedLines),
        impact,
        relatedTests: [],
      });
    }
  }

  return affected;
}

function getChangedLineNumbers(diffEntry: GitDiffEntry): Set<number> {
  const lines = new Set<number>();

  for (const hunk of diffEntry.hunks) {
    let currentNewLine = hunk.newStart;

    for (const line of hunk.lines) {
      if (line.type === "added" || line.type === "context") {
        lines.add(currentNewLine);
        currentNewLine++;
      }
    }
  }

  return lines;
}

function calculateSymbolImpact(
  symbol: CodeSymbol,
  changedLines: Set<number>,
): AffectedSymbol["impact"] {
  const symbolLines = new Set<number>();
  for (let i = symbol.startLine; i <= symbol.endLine; i++) {
    symbolLines.add(i);
  }

  const intersection = [...symbolLines].filter((l) => changedLines.has(l));

  if (intersection.length === 0) return "unknown";
  if (intersection.length >= symbolLines.size * 0.8) return "breaking";
  if (intersection.length >= symbolLines.size * 0.3) return "breaking";
  return "non-breaking";
}

function getSymbolChangedLines(symbol: CodeSymbol, changedLines: Set<number>): number[] {
  const result: number[] = [];
  for (let i = symbol.startLine; i <= symbol.endLine; i++) {
    if (changedLines.has(i)) result.push(i);
  }
  return result;
}

export function findAffectedFiles(
  diffEntries: GitDiffEntry[],
  allClassifications: Map<string, FileClassification>,
): Map<string, { classification: FileClassification; diffEntry: GitDiffEntry }> {
  const result = new Map<string, { classification: FileClassification; diffEntry: GitDiffEntry }>();

  for (const entry of diffEntries) {
    const classification = allClassifications.get(entry.filePath);
    if (classification) {
      result.set(entry.filePath, { classification, diffEntry: entry });
    }
  }

  return result;
}

export function mapDiffToSymbols(
  diffEntries: GitDiffEntry[],
  fileSymbols: Map<string, CodeSymbol[]>,
): Map<string, AffectedSymbol[]> {
  const result = new Map<string, AffectedSymbol[]>();

  for (const entry of diffEntries) {
    const symbols = fileSymbols.get(entry.filePath) || [];
    const affected = mapSymbolsToDiff(symbols, entry);
    if (affected.length > 0) {
      result.set(entry.filePath, affected);
    }
  }

  return result;
}

export function getImpactedTestFiles(
  affectedSymbols: Map<string, AffectedSymbol[]>,
  allClassifications: Map<string, FileClassification>,
): string[] {
  const testFiles = new Set<string>();

  for (const [filePath, _symbols] of affectedSymbols) {
    const classification = allClassifications.get(filePath);
    if (classification?.testRelationships) {
      for (const rel of classification.testRelationships) {
        testFiles.add(rel.testFile);
      }
    }
  }

  return Array.from(testFiles).sort();
}
