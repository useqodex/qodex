import type { Finding, Severity, Status } from "./types.js";

const iconRef = encodeURIComponent(process.env.QODEX_ICON_REF ?? "main");
const iconBaseUrl = `https://raw.githubusercontent.com/useqodex/qodex/${iconRef}/.github/assets/qodex`;

const iconNames = [
  "at-sign",
  "box-dashed",
  "boxes-linked",
  "building-complex-plus",
  "check",
  "circle-exclamation-point",
  "circle-fading-plus",
  "circle-x",
  "clock-4",
  "code",
  "corner-up-left",
  "flask-conical",
  "folder-plus-corner",
  "git-branch",
  "git-branch-minus",
  "git-branch-plus",
  "git-commit-horizontal",
  "git-compare",
  "git-compare-arrows",
  "git-fork",
  "git-graph",
  "git-merge",
  "git-merge-conflict",
  "git-pull-request-arrow",
  "git-pull-request-closed",
  "git-pull-request-create-arrow",
  "git-pull-request-draft",
  "globe-plus",
  "link",
  "package-plus",
  "paperclip",
  "plus",
  "qr-code",
  "rotate-cw-fading-clock",
  "settings",
  "shield-check",
  "tag-plus",
  "tags",
  "user",
  "users",
  "virus",
  "x",
] as const;

type IconName = (typeof iconNames)[number];

function icon(name: IconName, label: string): string {
  return `<img src="${iconBaseUrl}/${name}.svg" alt="${label}" width="14" height="14">`;
}

export const qodexProvidedIcons = {
  "at-sign": icon("at-sign", "actor"),
  "box-dashed": icon("box-dashed", "skipped"),
  "boxes-linked": icon("boxes-linked", "linked packages"),
  "building-complex-plus": icon("building-complex-plus", "organization"),
  check: icon("check", "passed"),
  "circle-exclamation-point": icon("circle-exclamation-point", "warning"),
  "circle-fading-plus": icon("circle-fading-plus", "informational"),
  "circle-x": icon("circle-x", "failed"),
  "clock-4": icon("clock-4", "duration"),
  code: icon("code", "analysis"),
  "corner-up-left": icon("corner-up-left", "back"),
  "flask-conical": icon("flask-conical", "tests"),
  "folder-plus-corner": icon("folder-plus-corner", "new workspace"),
  "git-branch": icon("git-branch", "branch"),
  "git-branch-minus": icon("git-branch-minus", "removed branch"),
  "git-branch-plus": icon("git-branch-plus", "new branch"),
  "git-commit-horizontal": icon("git-commit-horizontal", "commit"),
  "git-compare": icon("git-compare", "compare branches"),
  "git-compare-arrows": icon("git-compare-arrows", "comparison"),
  "git-fork": icon("git-fork", "fork"),
  "git-graph": icon("git-graph", "dependency graph"),
  "git-merge": icon("git-merge", "merge"),
  "git-merge-conflict": icon("git-merge-conflict", "merge conflict"),
  "git-pull-request-arrow": icon("git-pull-request-arrow", "pull request"),
  "git-pull-request-closed": icon("git-pull-request-closed", "closed pull request"),
  "git-pull-request-create-arrow": icon("git-pull-request-create-arrow", "create pull request"),
  "git-pull-request-draft": icon("git-pull-request-draft", "draft pull request"),
  "globe-plus": icon("globe-plus", "repository"),
  link: icon("link", "link"),
  "package-plus": icon("package-plus", "package"),
  paperclip: icon("paperclip", "artifact"),
  plus: icon("plus", "add"),
  "qr-code": icon("qr-code", "report code"),
  "rotate-cw-fading-clock": icon("rotate-cw-fading-clock", "refresh"),
  settings: icon("settings", "configuration"),
  "shield-check": icon("shield-check", "security passed"),
  "tag-plus": icon("tag-plus", "add tag"),
  tags: icon("tags", "tags"),
  user: icon("user", "user"),
  users: icon("users", "users"),
  virus: icon("virus", "vulnerability"),
  x: icon("x", "failed"),
} satisfies Record<IconName, string>;

export const qodexStatusIcons: Record<Status, string> = {
  passed: qodexProvidedIcons.check,
  "passed-with-warnings": qodexProvidedIcons["circle-exclamation-point"],
  failed: qodexProvidedIcons["circle-x"],
  cancelled: qodexProvidedIcons["git-branch-minus"],
  partial: qodexProvidedIcons["circle-exclamation-point"],
  skipped: qodexProvidedIcons["box-dashed"],
  "not-applicable": qodexProvidedIcons["circle-fading-plus"],
};

export const qodexSeverityIcons: Record<Severity, string> = {
  critical: qodexProvidedIcons.virus,
  high: qodexProvidedIcons["circle-x"],
  moderate: qodexProvidedIcons["circle-exclamation-point"],
  low: qodexProvidedIcons["circle-fading-plus"],
  info: qodexProvidedIcons["circle-fading-plus"],
};

export const qodexReportIcons = {
  analysis: qodexProvidedIcons.code,
  artifact: qodexProvidedIcons.paperclip,
  author: qodexProvidedIcons.user,
  branch: qodexProvidedIcons["git-branch"],
  branchCreate: qodexProvidedIcons["git-branch-plus"],
  branchRemove: qodexProvidedIcons["git-branch-minus"],
  clock: qodexProvidedIcons["clock-4"],
  commit: qodexProvidedIcons["git-commit-horizontal"],
  comparison: qodexProvidedIcons["git-compare-arrows"],
  conflict: qodexProvidedIcons["git-merge-conflict"],
  dependencies: qodexProvidedIcons["boxes-linked"],
  duration: qodexProvidedIcons["rotate-cw-fading-clock"],
  findings: qodexProvidedIcons["circle-exclamation-point"],
  fork: qodexProvidedIcons["git-fork"],
  graph: qodexProvidedIcons["git-graph"],
  link: qodexProvidedIcons.link,
  merge: qodexProvidedIcons["git-merge"],
  newPackage: qodexProvidedIcons["package-plus"],
  organization: qodexProvidedIcons["building-complex-plus"],
  pullRequest: qodexProvidedIcons["git-pull-request-arrow"],
  pullRequestClosed: qodexProvidedIcons["git-pull-request-closed"],
  pullRequestCreate: qodexProvidedIcons["git-pull-request-create-arrow"],
  pullRequestDraft: qodexProvidedIcons["git-pull-request-draft"],
  qrCode: qodexProvidedIcons["qr-code"],
  refresh: qodexProvidedIcons["rotate-cw-fading-clock"],
  repository: qodexProvidedIcons["globe-plus"],
  security: qodexProvidedIcons.virus,
  securityPassed: qodexProvidedIcons["shield-check"],
  settings: qodexProvidedIcons.settings,
  tags: qodexProvidedIcons.tags,
  tests: qodexProvidedIcons["flask-conical"],
  user: qodexProvidedIcons["at-sign"],
  users: qodexProvidedIcons.users,
  workspace: qodexProvidedIcons["folder-plus-corner"],
};

export type NativeTableCell = string | { data: string; header?: boolean };
export type NativeTableRows = NativeTableCell[][];

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function cell(value: string | undefined, maxLength: number): string {
  const trimmed = value?.trim();
  return escapeHtml(trimmed ? trimmed.slice(0, maxLength) : "—");
}

export function createFindingTableRows(findings: readonly Finding[]): NativeTableRows {
  return [
    [
      { data: "Severity", header: true },
      { data: "Category", header: true },
      { data: "Package", header: true },
      { data: "Finding", header: true },
      { data: "Location", header: true },
      { data: "Details", header: true },
      { data: "Recommendation", header: true },
    ],
    ...findings.map((finding) => {
      const location = finding.file
        ? `${finding.file}${finding.line ? `:${finding.line}` : ""}`
        : undefined;

      return [
        `${qodexSeverityIcons[finding.severity]} ${cell(finding.severity, 40)}`,
        cell(finding.category, 60),
        cell(finding.package, 200),
        cell(finding.title, 500),
        cell(location, 300),
        cell(finding.description, 1000),
        cell(finding.recommendation, 500),
      ];
    }),
  ];
}

export function renderFindingTableHtml(findings: readonly Finding[]): string {
  const [header, ...body] = createFindingTableRows(findings);
  if (!header) return "";

  const renderRow = (row: NativeTableCell[], tag: "th" | "td") =>
    `<tr>${row
      .map((value) => {
        const data = typeof value === "string" ? value : value.data;
        return `<${tag}>${data}</${tag}>`;
      })
      .join("")}</tr>`;

  return `<table><thead>${renderRow(header, "th")}</thead><tbody>${body
    .map((row) => renderRow(row, "td"))
    .join("")}</tbody></table>`;
}
