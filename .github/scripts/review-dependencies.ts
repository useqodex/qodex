// biome-ignore-all lint/suspicious/noUndeclaredEnvVars: This script runs directly in GitHub Actions.

import { execFileSync } from "node:child_process";
import { appendFile, readFile } from "node:fs/promises";
import { qodexProvidedIcons, qodexStatusIcons } from "../../packages/reporting/src/qodex-icons.js";

interface LockEntry {
  name?: string;
  version?: string;
  license?: string | string[];
}

interface Lockfile {
  packages: Record<string, LockEntry>;
}

interface DependencyChange {
  name: string;
  change: "Added" | "Updated" | "Removed";
  previousVersion: string;
  currentVersion: string;
  license: string;
  allowed: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseLockfile(value: unknown): Lockfile {
  if (!isRecord(value) || !isRecord(value.packages)) {
    throw new Error("Invalid npm package-lock.json structure");
  }

  const packages: Record<string, LockEntry> = {};
  for (const [path, entry] of Object.entries(value.packages)) {
    if (path === "") continue;
    if (!isRecord(entry)) {
      throw new Error(`Invalid package-lock entry: ${path}`);
    }

    const rawLicense = entry.license;
    if (rawLicense !== undefined && typeof rawLicense !== "string" && !Array.isArray(rawLicense)) {
      throw new Error(`Invalid license metadata for ${path}`);
    }
    if (Array.isArray(rawLicense) && !rawLicense.every((item) => typeof item === "string")) {
      throw new Error(`Invalid license metadata for ${path}`);
    }
    const license =
      typeof rawLicense === "string"
        ? rawLicense
        : Array.isArray(rawLicense)
          ? rawLicense.filter((item): item is string => typeof item === "string")
          : undefined;

    packages[path] = {
      name: typeof entry.name === "string" ? entry.name : undefined,
      version: typeof entry.version === "string" ? entry.version : undefined,
      license,
    };
  }

  return { packages };
}

function packageName(path: string, entry: LockEntry): string {
  if (entry.name) return entry.name;
  const marker = "node_modules/";
  const index = path.lastIndexOf(marker);
  return index < 0 ? path : path.slice(index + marker.length);
}

function licenseText(entry: LockEntry | undefined): string {
  if (!entry?.license) return "Unknown";
  return Array.isArray(entry.license) ? entry.license.join(" OR ") : entry.license;
}

function licenseIsAllowed(license: string, allowedLicenses: Set<string>): boolean {
  if (license === "Unknown") return false;
  const choices = license.split(/\s+OR\s+/).map((option) => option.split(/\s+AND\s+/));
  return (
    choices.length > 0 &&
    choices.some(
      (option) => option.length > 0 && option.every((value) => allowedLicenses.has(value.trim())),
    )
  );
}

function compareLocks(
  previous: Lockfile,
  current: Lockfile,
  allowedLicenses: Set<string>,
): DependencyChange[] {
  const paths = new Set([...Object.keys(previous.packages), ...Object.keys(current.packages)]);
  const changes: DependencyChange[] = [];

  for (const path of paths) {
    const oldEntry = previous.packages[path];
    const newEntry = current.packages[path];
    if (!oldEntry && !newEntry) continue;

    const change = !oldEntry ? "Added" : !newEntry ? "Removed" : "Updated";
    if (
      change === "Updated" &&
      oldEntry?.version === newEntry?.version &&
      licenseText(oldEntry) === licenseText(newEntry)
    ) {
      continue;
    }

    const license = licenseText(newEntry ?? oldEntry);
    changes.push({
      name: packageName(path, newEntry ?? oldEntry ?? {}),
      change,
      previousVersion: oldEntry?.version ?? "—",
      currentVersion: newEntry?.version ?? "—",
      license,
      allowed: change === "Removed" || licenseIsAllowed(license, allowedLicenses),
    });
  }

  return changes.sort((left, right) => left.name.localeCompare(right.name));
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function parseAllowedLicenses(yaml: string): Set<string> {
  const lines = yaml.split(/\r?\n/);
  const sectionIndex = lines.findIndex((line) => /^\s*allow-licenses:\s*$/.test(line));
  if (sectionIndex < 0) {
    throw new Error("License policy does not define allow-licenses");
  }

  const allowed: string[] = [];
  for (const line of lines.slice(sectionIndex + 1)) {
    if (!/^\s+-\s+/.test(line)) {
      if (line.trim() && !/^\s*#/.test(line)) break;
      continue;
    }
    const value = line
      .replace(/^\s+-\s+/, "")
      .replace(/\s+#.*$/, "")
      .trim();
    if (value) allowed.push(value.replace(/^['"]|['"]$/g, ""));
  }
  if (allowed.length === 0) {
    throw new Error("License policy allow-licenses list is empty");
  }
  return new Set(allowed);
}

const baseSha = process.env.BASE_SHA;
if (!baseSha) {
  throw new Error("BASE_SHA is not available");
}

const previousLockText = execFileSync("git", ["show", `${baseSha}:package-lock.json`], {
  encoding: "utf8",
});
const currentLockText = await readFile("package-lock.json", "utf8");
const policyText = await readFile(".github/qodex-license.yml", "utf8");
const changes = compareLocks(
  parseLockfile(JSON.parse(previousLockText) as unknown),
  parseLockfile(JSON.parse(currentLockText) as unknown),
  parseAllowedLicenses(policyText),
);
const violations = changes.filter((change) => !change.allowed);
const rows = changes.map(
  (change) =>
    `<tr><td>${change.allowed ? qodexStatusIcons.passed : qodexStatusIcons.failed} ${escapeHtml(change.allowed ? "Allowed" : "Review required")}</td><td>${escapeHtml(change.name)}</td><td>${change.change}</td><td>${escapeHtml(change.previousVersion)}</td><td>${escapeHtml(change.currentVersion)}</td><td>${escapeHtml(change.license)}</td></tr>`,
);
const table = `<table><thead><tr><th>Policy</th><th>Package</th><th>Change</th><th>Previous</th><th>Current</th><th>License</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
const summary = [
  `## ${qodexProvidedIcons["boxes-linked"]} Dependency License Review`,
  "",
  `**Packages reviewed:** ${changes.length} | **Policy violations:** ${violations.length}`,
  "",
  table,
  "",
  violations.length === 0
    ? "No license policy violations detected."
    : "One or more changed dependencies require license review.",
].join("\n");
const summaryPath = process.env.GITHUB_STEP_SUMMARY;
if (!summaryPath) {
  throw new Error("GITHUB_STEP_SUMMARY is not available");
}

await appendFile(summaryPath, `\n${summary}\n`, "utf8");
if (violations.length > 0) {
  console.error(
    `Dependency license policy violations: ${violations.map((item) => item.name).join(", ")}`,
  );
  process.exitCode = 1;
}
