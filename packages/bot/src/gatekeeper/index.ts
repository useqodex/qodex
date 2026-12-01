// Gatekeeper: Enforces CI gates and human review before merge
// Checks CI status, requires human approval

import { Octokit } from "@octokit/rest";
import { createDiagnostics, type Diagnostics } from "@qodex/common/diagnostics";
import type { AuditLogEntry, BotConfig, GatekeeperCheck, GatekeeperOptions } from "../shared/types";

interface CheckRun {
  name: string;
  conclusion: string | null;
}

export type { GatekeeperCheck, GatekeeperOptions } from "../shared/types";

export class Gatekeeper {
  private config: BotConfig;
  private githubToken: string;
  private owner: string;
  private repo: string;
  private diagnostics: Diagnostics;
  private octokit: Octokit;
  private auditLog: AuditLogEntry[] = [];

  constructor(options: GatekeeperOptions) {
    this.config = options.config;
    this.githubToken = options.githubToken;
    this.owner = options.owner;
    this.repo = options.repo;
    this.diagnostics =
      options.diagnostics ?? createDiagnostics("bot:gatekeeper", { minLevel: "info" });
    this.octokit = new Octokit({ auth: this.githubToken });
  }

  async checkPR(prNumber: number): Promise<GatekeeperCheck> {
    this.diagnostics.info("Checking PR gates", { metadata: { prNumber } });

    const [_pr, checks, reviews, _statusCheckRollup] = await Promise.all([
      this.getPR(prNumber),
      this.getCheckRuns(prNumber),
      this.getReviews(prNumber),
      this.getStatusCheckRollup(prNumber),
    ]);

    const ciPassed = this.evaluateCI(checks);
    const testsPassed = this.evaluateTests(checks);
    const lintPassed = this.evaluateLint(checks);
    const securityScanPassed = this.evaluateSecurity(checks);

    const humanReviewed = reviews.some((r) => r.state === "APPROVED");
    const approvedBy = reviews
      .filter((r) => r.state === "APPROVED")
      .map((r) => r.user?.login)
      .filter(Boolean) as string[];

    const changesRequested = reviews.some((r) => r.state === "CHANGES_REQUESTED");

    let decision: GatekeeperCheck["decision"] = "pending";

    if (changesRequested) {
      decision = "request_changes";
    } else if (ciPassed && testsPassed && lintPassed && securityScanPassed && humanReviewed) {
      decision = "approve";
    }

    const result: GatekeeperCheck = {
      prNumber,
      repository: `${this.owner}/${this.repo}`,
      checks: {
        ciPassed,
        testsPassed,
        lintPassed,
        securityScanPassed,
        humanReviewed,
        approvedBy,
      },
      decision,
    };

    await this.logAudit({
      component: "gatekeeper",
      action: "pr_check",
      repository: `${this.owner}/${this.repo}`,
      details: { prNumber, decision, checks: result.checks },
      prNumber,
    });

    return result;
  }

  async enforceGates(prNumber: number): Promise<{ allowed: boolean; reason: string }> {
    const check = await this.checkPR(prNumber);

    if (check.decision === "approve") {
      // Enable auto-merge if configured (but bot PRs should not auto-merge per policy)
      // This is just for reporting
      return { allowed: true, reason: "All gates passed" };
    }

    if (check.decision === "request_changes") {
      return { allowed: false, reason: "Changes requested by reviewer" };
    }

    const failedChecks: string[] = [];
    if (!check.checks.ciPassed) failedChecks.push("CI");
    if (!check.checks.testsPassed) failedChecks.push("Tests");
    if (!check.checks.lintPassed) failedChecks.push("Lint");
    if (!check.checks.securityScanPassed) failedChecks.push("Security Scan");
    if (!check.checks.humanReviewed) failedChecks.push("Human Review");

    return {
      allowed: false,
      reason: `Pending: ${failedChecks.join(", ")}`,
    };
  }

  private async getPR(prNumber: number) {
    const { data } = await this.octokit.rest.pulls.get({
      owner: this.owner,
      repo: this.repo,
      pull_number: prNumber,
    });
    return data;
  }

  private async getCheckRuns(prNumber: number): Promise<CheckRun[]> {
    const { data: pr } = await this.octokit.rest.pulls.get({
      owner: this.owner,
      repo: this.repo,
      pull_number: prNumber,
    });

    const { data } = await this.octokit.rest.checks.listForRef({
      owner: this.owner,
      repo: this.repo,
      ref: pr.head.sha,
      per_page: 100,
    });

    return data.check_runs;
  }

  private async getReviews(prNumber: number) {
    const { data } = await this.octokit.rest.pulls.listReviews({
      owner: this.owner,
      repo: this.repo,
      pull_number: prNumber,
      per_page: 100,
    });
    return data;
  }

  private async getStatusCheckRollup(prNumber: number) {
    const { data: pr } = await this.octokit.rest.pulls.get({
      owner: this.owner,
      repo: this.repo,
      pull_number: prNumber,
    });

    const { data } = await this.octokit.rest.repos.getCombinedStatusForRef({
      owner: this.owner,
      repo: this.repo,
      ref: pr.head.sha,
    });

    return data;
  }

  private evaluateCI(checks: CheckRun[]): boolean {
    const ciChecks = checks.filter(
      (c) => c.name.toLowerCase().includes("ci") || c.name.toLowerCase().includes("validate"),
    );
    if (ciChecks.length === 0) return true; // No CI checks defined
    return ciChecks.every((c) => c.conclusion === "success");
  }

  private evaluateTests(checks: CheckRun[]): boolean {
    const testChecks = checks.filter((c) => c.name.toLowerCase().includes("test"));
    if (testChecks.length === 0) return true;
    return testChecks.every((c) => c.conclusion === "success");
  }

  private evaluateLint(checks: CheckRun[]): boolean {
    const lintChecks = checks.filter(
      (c) => c.name.toLowerCase().includes("lint") || c.name.toLowerCase().includes("format"),
    );
    if (lintChecks.length === 0) return true;
    return lintChecks.every((c) => c.conclusion === "success");
  }

  private evaluateSecurity(checks: CheckRun[]): boolean {
    const securityChecks = checks.filter(
      (c) =>
        c.name.toLowerCase().includes("security") ||
        c.name.toLowerCase().includes("risk") ||
        c.name.toLowerCase().includes("scan"),
    );
    if (securityChecks.length === 0) return true;
    return securityChecks.every((c) => c.conclusion === "success" || c.conclusion === "neutral");
  }

  private async logAudit(entry: Omit<AuditLogEntry, "id" | "timestamp" | "hash">): Promise<void> {
    const timestamp = new Date().toISOString();
    const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    // Create hash for tamper evidence
    const content = JSON.stringify({ ...entry, id, timestamp });
    const { createHash } = await import("node:crypto");
    const hash = createHash("sha256").update(content).digest("hex");

    const auditEntry: AuditLogEntry = {
      ...entry,
      id,
      timestamp,
      hash,
    };

    this.auditLog.push(auditEntry);

    // In production, write to persistent store (file, database, etc.)
    this.diagnostics.debug("Audit log entry", { metadata: { id, action: entry.action } });
  }

  getAuditLog(): AuditLogEntry[] {
    return [...this.auditLog];
  }

  async exportAuditLog(path: string): Promise<void> {
    const { writeFile } = await import("node:fs/promises");
    await writeFile(path, JSON.stringify(this.auditLog, null, 2), "utf-8");
  }
}

export async function runGatekeeper(
  options: GatekeeperOptions,
  prNumber: number,
): Promise<GatekeeperCheck> {
  const gatekeeper = new Gatekeeper(options);
  return gatekeeper.checkPR(prNumber);
}
