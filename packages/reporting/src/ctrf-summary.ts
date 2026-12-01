export function normalizeCtrfGithubSummary(summary: string): string {
  const statusLabels = ["passed", "failed", "alert", "skipped", "pending", "other"] as const;
  const lines = summary.split(/\r?\n/);
  const isStatusLine = (line: string) =>
    statusLabels.some((label) => line.startsWith(`![${label}](`));
  const statusLines = lines.filter(isStatusLine);
  const contentLines = lines.filter(
    (line) => !isStatusLine(line) && !/^#{1,6}[ \t]+(?:Test Results|Details)[ \t]*$/i.test(line),
  );
  const hasNonPassedTests = statusLines.some((line) =>
    ["failed", "skipped", "pending", "other"].some((label) => line.startsWith(`![${label}](`)),
  );
  const orderedStatusLines = statusLabels.flatMap((label) =>
    statusLines.filter((line) => line.startsWith(`![${label}](`)),
  );
  const plainSummary = [...orderedStatusLines, ...contentLines]
    .map((line) => line.trim())
    .filter(Boolean)
    .join("<br>\n")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/<\/?(?:details|summary|strong)>/gi, "")
    .replace(/<pre>/gi, "")
    .replace(/<\/pre>/gi, "\n")
    .replace(/^(!\[tool\]\([^)\r\n]+\)[ \t]+).+$/gm, "$1Vitest");

  return hasNonPassedTests
    ? plainSummary.trim()
    : plainSummary.replace(/^(!\[passed\]\([^)\r\n]+\)[ \t]+)\d+ passed\b/m, "$1All passed").trim();
}
