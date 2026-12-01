// Qodex Governance - Exceptions & Approval Workflows

import { z } from "zod";
import type { AuditRecord, PolicyException } from "./types.js";
import { AuditRecordSchema, PolicyExceptionSchema } from "./types.js";

/**
 * Exception request input
 */
export const ExceptionRequestSchema = z.object({
  policyId: z.string(),
  ruleId: z.string(),
  reason: z.string().min(10, "Reason must be at least 10 characters"),
  scope: z.enum(["repository", "organization", "workspace"]),
  target: z.string(),
  requestedBy: z.string(),
  expiresInDays: z.number().int().positive().max(365).optional(),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type ExceptionRequest = z.infer<typeof ExceptionRequestSchema>;

/**
 * Exception approval
 */
export const ExceptionApprovalSchema = z.object({
  exceptionId: z.string(),
  approvedBy: z.string(),
  approvedAt: z.string().datetime(),
  conditions: z.string().optional(),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type ExceptionApproval = z.infer<typeof ExceptionApprovalSchema>;

/**
 * Exception revocation
 */
export const ExceptionRevocationSchema = z.object({
  exceptionId: z.string(),
  revokedBy: z.string(),
  revokedAt: z.string().datetime(),
  reason: z.string(),
});
export type ExceptionRevocation = z.infer<typeof ExceptionRevocationSchema>;

/**
 * Create an exception request
 */
export function createExceptionRequest(input: ExceptionRequest): PolicyException {
  const now = new Date();
  const expiresAt = input.expiresInDays
    ? new Date(now.getTime() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
    : undefined;

  return PolicyExceptionSchema.parse({
    id: `exc-${crypto.randomUUID()}`,
    policyId: input.policyId,
    ruleId: input.ruleId,
    reason: input.reason,
    scope: input.scope,
    target: input.target,
    approvedBy: input.requestedBy,
    approvedAt: now.toISOString(),
    expiresAt,
    status: "pending",
    metadata: input.metadata,
  });
}

/**
 * Approve an exception
 */
export function approveException(
  exception: PolicyException,
  approval: ExceptionApproval,
): PolicyException {
  return PolicyExceptionSchema.parse({
    ...exception,
    approvedBy: approval.approvedBy,
    approvedAt: approval.approvedAt,
    status: "active",
    metadata: {
      ...exception.metadata,
      approvalConditions: approval.conditions,
      ...approval.metadata,
    },
  });
}

/**
 * Revoke an exception
 */
export function revokeException(
  exception: PolicyException,
  revocation: ExceptionRevocation,
): PolicyException {
  return PolicyExceptionSchema.parse({
    ...exception,
    status: "revoked",
    metadata: {
      ...exception.metadata,
      revokedBy: revocation.revokedBy,
      revokedAt: revocation.revokedAt,
      revocationReason: revocation.reason,
    },
  });
}

/**
 * Check if exception is expired
 */
export function isExceptionExpired(exception: PolicyException): boolean {
  if (!exception.expiresAt) return false;
  return new Date(exception.expiresAt) < new Date();
}

/**
 * Check if exception is active
 */
export function isExceptionActive(exception: PolicyException): boolean {
  return exception.status === "active" && !isExceptionExpired(exception);
}

/**
 * Get exceptions needing review (expiring soon)
 */
export function getExceptionsNeedingReview(
  exceptions: PolicyException[],
  daysAhead = 30,
): PolicyException[] {
  const cutoff = new Date(Date.now() + daysAhead * 24 * 60 * 60 * 1000);
  return exceptions.filter(
    (e) => e.status === "active" && e.expiresAt && new Date(e.expiresAt) < cutoff,
  );
}

/**
 * Filter active exceptions for a target
 */
export function getActiveExceptionsForTarget(
  exceptions: PolicyException[],
  target: string,
  ruleId?: string,
): PolicyException[] {
  return exceptions.filter(
    (e) => isExceptionActive(e) && e.target === target && (!ruleId || e.ruleId === ruleId),
  );
}

/**
 * Create audit record
 */
export function createAuditRecord(input: Omit<AuditRecord, "id" | "timestamp">): AuditRecord {
  return AuditRecordSchema.parse({
    ...input,
    id: `audit-${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Exception workflow status
 */
export type ExceptionWorkflowStatus =
  | "draft"
  | "submitted"
  | "under_review"
  | "approved"
  | "rejected"
  | "expired"
  | "revoked";

/**
 * Exception workflow state
 */
export interface ExceptionWorkflowState {
  exception: PolicyException;
  status: ExceptionWorkflowStatus;
  reviewers: string[];
  approvals: ExceptionApproval[];
  comments: Array<{
    author: string;
    text: string;
    timestamp: string;
  }>;
  history: Array<{
    status: ExceptionWorkflowStatus;
    actor: string;
    timestamp: string;
    reason?: string;
  }>;
}

/**
 * Initialize exception workflow
 */
export function initializeExceptionWorkflow(request: ExceptionRequest): ExceptionWorkflowState {
  const exception = createExceptionRequest(request);
  return {
    exception,
    status: "submitted",
    reviewers: [],
    approvals: [],
    comments: [],
    history: [
      {
        status: "submitted",
        actor: request.requestedBy,
        timestamp: new Date().toISOString(),
      },
    ],
  };
}

/**
 * Transition workflow status
 */
export function transitionWorkflowStatus(
  state: ExceptionWorkflowState,
  newStatus: ExceptionWorkflowStatus,
  actor: string,
  reason?: string,
): ExceptionWorkflowState {
  const validTransitions: Record<ExceptionWorkflowStatus, ExceptionWorkflowStatus[]> = {
    draft: ["submitted"],
    submitted: ["under_review", "rejected"],
    under_review: ["approved", "rejected"],
    approved: ["expired", "revoked"],
    rejected: [],
    expired: [],
    revoked: [],
  };

  const allowed = validTransitions[state.status] || [];
  if (!allowed.includes(newStatus)) {
    throw new Error(`Invalid status transition: ${state.status} -> ${newStatus}`);
  }

  return {
    ...state,
    exception: {
      ...state.exception,
      status: newStatus === "approved" ? "active" : newStatus,
    } as typeof state.exception,
    status: newStatus,
    history: [
      ...state.history,
      { status: newStatus, actor, timestamp: new Date().toISOString(), reason: reason ?? "" },
    ],
  };
}

/**
 * Add approval to workflow
 */
export function addApprovalToWorkflow(
  state: ExceptionWorkflowState,
  approval: ExceptionApproval,
): ExceptionWorkflowState {
  if (state.status !== "under_review") {
    throw new Error("Cannot add approval: not under review");
  }

  return {
    ...state,
    approvals: [...state.approvals, approval],
  };
}

/**
 * Add comment to workflow
 */
export function addCommentToWorkflow(
  state: ExceptionWorkflowState,
  author: string,
  text: string,
): ExceptionWorkflowState {
  return {
    ...state,
    comments: [...state.comments, { author, text, timestamp: new Date().toISOString() }],
  };
}
