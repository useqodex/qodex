export type OutputFormat = "json" | "markdown";

export function formatJson(data: unknown): string {
  return JSON.stringify(data, null, 2);
}

export function formatMarkdownTitle(title: string): string {
  return `# ${title}`;
}

export function formatMarkdownSection(title: string, body: string): string {
  return `## ${title}\n\n${body}`;
}

export function formatMarkdownList(items: string[]): string {
  if (items.length === 0) {
    return "_(none)_";
  }
  return items.map((item) => `- ${item}`).join("\n");
}

export function formatMarkdownTable(headers: string[], rows: string[][]): string {
  const headerRow = `| ${headers.join(" | ")} |`;
  const separatorRow = `| ${headers.map(() => "---").join(" | ")} |`;
  const dataRows = rows.map((row) => `| ${row.join(" | ")} |`);
  return [headerRow, separatorRow, ...dataRows].join("\n");
}
