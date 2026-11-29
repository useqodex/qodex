import type { PolicyDecision } from "@qodex/domain";

export interface PolicyInput {
  riskFindings?: { findingId?: string; severity?: string }[];
  securityFindings?: { findingId?: string; severity?: string }[];
}

export function evaluatePolicy(input: PolicyInput): PolicyDecision {
  const secHigh = (input.securityFindings ?? []).filter(
    (f) => f.severity === "high" || f.severity === "critical",
  );
  const riskHigh = (input.riskFindings ?? []).filter(
    (f) => f.severity === "high" || f.severity === "critical",
  );
  if (secHigh.length > 0) {
    return {
      decision: "BLOCK",
      reasonCodes: ["SECURITY_HIGH"],
      findingIds: secHigh.map((f) => f.findingId ?? ""),
      policyIds: ["security-threshold"],
      engineVersion: "0.1.0",
      generatedAt: new Date().toISOString(),
    };
  }
  if (riskHigh.length > 0) {
    return {
      decision: "REVIEW_REQUIRED",
      reasonCodes: ["RISK_HIGH"],
      findingIds: riskHigh.map((f) => f.findingId ?? ""),
      policyIds: ["risk-threshold"],
      engineVersion: "0.1.0",
      generatedAt: new Date().toISOString(),
    };
  }
  return {
    decision: "PASS",
    reasonCodes: [],
    findingIds: [],
    policyIds: [],
    engineVersion: "0.1.0",
    generatedAt: new Date().toISOString(),
  };
}
