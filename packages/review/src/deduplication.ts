import type { DiffPosition, InlineComment, InlineCommentReply, ReviewFinding } from "./types";

export function deduplicateFindings(findings: ReviewFinding[]): ReviewFinding[] {
  const seen = new Map<string, ReviewFinding>();
  const deduplicated: ReviewFinding[] = [];

  for (const finding of findings) {
    const key = generateFindingKey(finding);

    if (!seen.has(key)) {
      seen.set(key, finding);
      deduplicated.push(finding);
    } else {
      const existing = seen.get(key);
      if (existing) mergeFindingMetadata(existing, finding);
    }
  }

  return deduplicated;
}

function generateFindingKey(finding: ReviewFinding): string {
  const parts = [
    finding.category,
    finding.ruleId || "",
    finding.filePath || "",
    finding.line?.toString() || "",
    finding.metadata?.packageName || "",
    finding.metadata?.symbol || "",
    finding.metadata?.advisoryId || "",
  ];
  return parts.filter(Boolean).join("|");
}

function mergeFindingMetadata(existing: ReviewFinding, newFinding: ReviewFinding): void {
  if (newFinding.severity !== existing.severity) {
    const severityOrder = { critical: 4, high: 3, medium: 2, low: 1, info: 0 };
    if (severityOrder[newFinding.severity] > severityOrder[existing.severity]) {
      existing.severity = newFinding.severity;
    }
  }

  if (newFinding.evidence) {
    for (const ev of newFinding.evidence) {
      if (!existing.evidence.some((e) => e.evidenceId === ev.evidenceId)) {
        existing.evidence.push(ev);
      }
    }
  }

  if (newFinding.metadata && existing.metadata) {
    for (const [key, value] of Object.entries(newFinding.metadata)) {
      if (!(key in existing.metadata)) {
        existing.metadata[key] = value;
      }
    }
  }
}

export function mapFindingsToDiffPositions(
  findings: ReviewFinding[],
  diffEntries: Array<{
    filePath: string;
    hunks: Array<{
      newStart: number;
      newLines: number;
      lines: Array<{ type: string; content: string; newLineNumber?: number }>;
    }>;
  }>,
): Map<string, DiffPosition[]> {
  const result = new Map<string, DiffPosition[]>();

  for (const finding of findings) {
    if (!finding.filePath) continue;

    const entry = diffEntries.find((e) => e.filePath === finding.filePath);
    if (!entry) continue;

    const positions = findPositionsInDiff(finding, entry);
    if (positions.length > 0) {
      result.set(finding.id, positions);
    }
  }

  return result;
}

function findPositionsInDiff(
  finding: ReviewFinding,
  entry: {
    filePath: string;
    hunks: Array<{
      newStart: number;
      newLines: number;
      lines: Array<{ type: string; content: string; newLineNumber?: number }>;
    }>;
  },
): DiffPosition[] {
  const positions: DiffPosition[] = [];

  if (!finding.line) return positions;

  for (const hunk of entry.hunks) {
    const hunkEndLine = hunk.newStart + hunk.newLines - 1;

    if (finding.line >= hunk.newStart && finding.line <= hunkEndLine) {
      for (const line of hunk.lines) {
        if (line.newLineNumber === finding.line) {
          positions.push({
            filePath: entry.filePath,
            newLine: finding.line,
            side: "right",
          });

          if (finding.endLine && finding.endLine > finding.line) {
            for (let l = finding.line + 1; l <= finding.endLine; l++) {
              const endLineMatch = hunk.lines.find((hl) => hl.newLineNumber === l);
              if (endLineMatch) {
                positions.push({
                  filePath: entry.filePath,
                  newLine: l,
                  side: "right",
                });
              }
            }
          }
          break;
        }
      }
    }
  }

  return positions;
}

export function createInlineComments(
  findings: ReviewFinding[],
  diffPositions: Map<string, DiffPosition[]>,
  author: string = "qodex-bot",
): InlineComment[] {
  const comments: InlineComment[] = [];

  for (const finding of findings) {
    const positions = diffPositions.get(finding.id);
    if (!positions || positions.length === 0) continue;

    for (const position of positions) {
      if (position.side !== "right") continue;

      comments.push({
        id: `comment-${finding.id}-${position.newLine}`,
        findingId: finding.id,
        diffPosition: position,
        body: formatCommentBody(finding),
        author,
        createdAt: new Date().toISOString(),
        status: "open",
        replies: [],
      });
    }
  }

  return comments;
}

function formatCommentBody(finding: ReviewFinding): string {
  const parts: string[] = [];

  parts.push(`**${finding.severity.toUpperCase()}** - ${finding.title}`);
  parts.push("");
  parts.push(finding.description);

  if (finding.suggestion) {
    parts.push("");
    parts.push(`> 💡 **Suggestion:** ${finding.suggestion}`);
  }

  if (finding.ruleId) {
    parts.push("");
    parts.push(`*Rule: ${finding.ruleId}*`);
  }

  if (finding.evidence && finding.evidence.length > 0) {
    parts.push("");
    parts.push("**Evidence:**");
    for (const ev of finding.evidence) {
      parts.push(`- ${ev.description} (${ev.source})`);
    }
  }

  return parts.join("\n");
}

export function addInlineCommentReply(
  comments: InlineComment[],
  commentId: string,
  reply: Omit<InlineCommentReply, "id" | "commentId">,
): InlineComment[] {
  return comments.map((comment) => {
    if (comment.id !== commentId) return comment;

    return {
      ...comment,
      replies: [
        ...comment.replies,
        {
          ...reply,
          commentId,
          id: `reply-${commentId}-${Date.now()}`,
        },
      ],
    };
  });
}

export function resolveInlineComment(
  comments: InlineComment[],
  commentId: string,
): InlineComment[] {
  return comments.map((comment) =>
    comment.id === commentId ? { ...comment, status: "resolved" as const } : comment,
  );
}

export function dismissInlineComment(
  comments: InlineComment[],
  commentId: string,
): InlineComment[] {
  return comments.map((comment) =>
    comment.id === commentId ? { ...comment, status: "dismissed" as const } : comment,
  );
}
