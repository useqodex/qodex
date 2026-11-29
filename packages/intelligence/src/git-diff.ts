import type { DiffHunk, DiffLine, GitDiffEntry, Language } from "./types";

const GIT_DIFF_HEADER = /^diff --git a\/(.+) b\/(.+)$/;
const FILE_MODE = /^(new|deleted) file mode \d+$/;
const _RENAME_HEADER = /^similarity index \d+%$/;
const RENAME_FROM = /^rename from (.+)$/;
const RENAME_TO = /^rename to (.+)$/;
const HUNK_HEADER = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const BINARY_FILE = /^Binary files .+ and .+ differ$/;

export function parseGitDiff(diffContent: string): GitDiffEntry[] {
  const entries: GitDiffEntry[] = [];
  const lines = diffContent.split("\n");
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    if (!line) {
      i++;
      continue;
    }

    if (!line.startsWith("diff --git")) {
      i++;
      continue;
    }

    const headerMatch = GIT_DIFF_HEADER.exec(line);
    if (!headerMatch?.[1] || !headerMatch[2]) {
      i++;
      continue;
    }

    const _oldPath = headerMatch[1];
    const newPath = headerMatch[2];
    i++;

    let changeType: GitDiffEntry["changeType"] = "modified";
    let oldFilePath: string | undefined;
    let _newFilePath: string | undefined;
    let isBinary = false;

    while (i < lines.length && !lines[i]?.startsWith("diff --git")) {
      const currentLine = lines[i];
      if (!currentLine) {
        i++;
        continue;
      }

      if (FILE_MODE.test(currentLine)) {
        if (currentLine.startsWith("new file mode")) {
          changeType = "added";
        } else if (currentLine.startsWith("deleted file mode")) {
          changeType = "deleted";
        }
      } else if (RENAME_FROM.test(currentLine)) {
        changeType = "renamed";
        const match = RENAME_FROM.exec(currentLine);
        if (match?.[1]) oldFilePath = match[1];
      } else if (RENAME_TO.test(currentLine)) {
        const match = RENAME_TO.exec(currentLine);
        if (match?.[1]) _newFilePath = match[1];
      } else if (BINARY_FILE.test(currentLine)) {
        isBinary = true;
        break;
      } else if (currentLine.startsWith("@@")) {
        break;
      }
      i++;
    }

    if (isBinary) {
      const entry: GitDiffEntry = {
        filePath: newPath,
        changeType,
        hunks: [],
        language: detectLanguage(newPath),
      };
      if (oldFilePath) entry.oldFilePath = oldFilePath;
      entries.push(entry);
      continue;
    }

    const hunks: DiffHunk[] = [];

    while (i < lines.length) {
      const currentLine = lines[i];
      if (!currentLine || currentLine.startsWith("diff --git")) break;
      const hunkMatch = HUNK_HEADER.exec(currentLine);
      if (!hunkMatch) {
        i++;
        continue;
      }

      const oldStartStr = hunkMatch[1];
      const newStartStr = hunkMatch[3];
      if (!oldStartStr || !newStartStr) {
        i++;
        continue;
      }
      const oldStart = parseInt(oldStartStr, 10);
      const oldLines = hunkMatch[2] ? parseInt(hunkMatch[2], 10) : 1;
      const newStart = parseInt(newStartStr, 10);
      const newLines = hunkMatch[4] ? parseInt(hunkMatch[4], 10) : 1;

      i++;
      const hunkLines: DiffLine[] = [];
      let currentOldLine = oldStart;
      let currentNewLine = newStart;

      while (i < lines.length) {
        const hunkLine = lines[i];
        if (!hunkLine || hunkLine.startsWith("@@") || hunkLine.startsWith("diff --git")) break;
        i++;

        if (hunkLine.startsWith("+")) {
          hunkLines.push({
            type: "added",
            content: hunkLine.slice(1),
            newLineNumber: currentNewLine,
          });
          currentNewLine++;
        } else if (hunkLine.startsWith("-")) {
          hunkLines.push({
            type: "removed",
            content: hunkLine.slice(1),
            oldLineNumber: currentOldLine,
          });
          currentOldLine++;
        } else if (hunkLine.startsWith(" ")) {
          hunkLines.push({
            type: "context",
            content: hunkLine.slice(1),
            oldLineNumber: currentOldLine,
            newLineNumber: currentNewLine,
          });
          currentOldLine++;
          currentNewLine++;
        } else if (hunkLine.startsWith("\\")) {
        } else {
          break;
        }
        i++;
      }

      hunks.push({
        oldStart,
        oldLines,
        newStart,
        newLines,
        lines: hunkLines,
      });
    }

    const entry: GitDiffEntry = {
      filePath: newPath,
      changeType,
      hunks,
      language: detectLanguage(newPath),
    };
    if (changeType === "renamed" && oldFilePath) entry.oldFilePath = oldFilePath;
    entries.push(entry);
  }

  return entries;
}

function detectLanguage(filePath: string): Language {
  const ext = filePath.split(".").pop()?.toLowerCase();
  switch (ext) {
    case "ts":
    case "tsx":
      return "typescript";
    case "js":
    case "jsx":
    case "mjs":
    case "cjs":
      return "javascript";
    case "py":
      return "python";
    case "rs":
      return "rust";
    case "go":
      return "go";
    case "java":
      return "java";
    default:
      return "unknown";
  }
}

export function getChangedLines(diffEntry: GitDiffEntry): { added: number[]; removed: number[] } {
  const added: number[] = [];
  const removed: number[] = [];

  for (const hunk of diffEntry.hunks) {
    for (const line of hunk.lines) {
      if (line.type === "added" && line.newLineNumber !== undefined) {
        added.push(line.newLineNumber);
      } else if (line.type === "removed" && line.oldLineNumber !== undefined) {
        removed.push(line.oldLineNumber);
      }
    }
  }

  return { added, removed };
}

export function getHunkLineRanges(diffEntry: GitDiffEntry): { start: number; end: number }[] {
  return diffEntry.hunks.map((hunk) => ({
    start: hunk.newStart,
    end: hunk.newStart + hunk.newLines - 1,
  }));
}
