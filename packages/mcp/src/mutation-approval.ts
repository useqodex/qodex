import { createHash, randomBytes } from "node:crypto";
import type { UpdatePlan } from "@qodex/domain";

export type MutationApprovalStatus = "pending" | "approved" | "rejected";

export interface PendingMutation {
  approvalId: string;
  rootPath: string;
  planDigest: string;
  status: MutationApprovalStatus;
  expiresAt: number;
  reason?: string;
}

function stableStringify(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(",")}]`;
  }
  if (value && typeof value === "object") {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${stableStringify(record[key])}`)
      .join(",")}}`;
  }
  if (value === undefined) return "undefined";
  return JSON.stringify(value) ?? "null";
}

function planDigest(plan: UpdatePlan): string {
  return createHash("sha256").update(stableStringify(plan)).digest("hex");
}

export class MutationApprovalStore {
  private readonly mutations = new Map<string, PendingMutation>();

  constructor(private readonly ttlMs: number = 10 * 60 * 1000) {}

  create(rootPath: string, plan: UpdatePlan): { approvalId: string; planDigest: string } {
    const digest = planDigest(plan);
    const approvalId = randomBytes(16).toString("hex");

    this.mutations.set(approvalId, {
      approvalId,
      rootPath,
      planDigest: digest,
      status: "pending",
      expiresAt: Date.now() + this.ttlMs,
    });

    return { approvalId, planDigest: digest };
  }

  approve(approvalId: string, rootPath: string, plan: UpdatePlan): boolean {
    const mutation = this.getValid(approvalId, rootPath, plan);
    if (!mutation) return false;
    mutation.status = "approved";
    return true;
  }

  reject(approvalId: string, rootPath: string, plan: UpdatePlan, reason?: string): boolean {
    const mutation = this.getValid(approvalId, rootPath, plan);
    if (!mutation) return false;
    mutation.status = "rejected";
    if (reason !== undefined) {
      mutation.reason = reason;
    }
    return true;
  }

  consume(approvalId: string, rootPath: string, plan: UpdatePlan): boolean {
    const mutation = this.getValid(approvalId, rootPath, plan);
    if (mutation?.status !== "approved") return false;
    this.mutations.delete(approvalId);
    return true;
  }

  private getValid(
    approvalId: string,
    rootPath: string,
    plan: UpdatePlan,
  ): PendingMutation | undefined {
    const mutation = this.mutations.get(approvalId);
    if (!mutation) return undefined;
    if (mutation.expiresAt <= Date.now()) {
      this.mutations.delete(approvalId);
      return undefined;
    }
    if (mutation.rootPath !== rootPath) return undefined;
    if (mutation.planDigest !== planDigest(plan)) return undefined;
    return mutation;
  }
}
