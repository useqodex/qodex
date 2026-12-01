export function normalizeCtrfGithubSummary(summary: string): string {
  return summary
    .replace(/^#{1,6}[ \t]+/gm, "")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\*([^*\n]+)\*/g, "$1")
    .replace(/<\/?(?:details|summary|strong)>/gi, "")
    .replace(/<pre>/gi, "")
    .replace(/<\/pre>/gi, "\n")
    .replace(/^(!\[tool\]\([^)\r\n]+\)[ \t]+).+$/gm, "$1Vitest")
    .trim();
}
