import { describe, expect, it } from "vitest";
import { createPolicyDefinition, mergePolicies } from "./policy.js";

describe("mergePolicies", () => {
  it("applies later rule values while retaining other rules and merged metadata", () => {
    const base = createPolicyDefinition(
      "base",
      "organization",
      ["security:no-critical-vulns", "license:approved-only"],
      { metadata: { owner: "security", retained: true } },
    );
    const baseRule = base.rules[0];
    if (!baseRule) throw new Error("Expected the base policy rule");

    const override = {
      ...base,
      rules: [{ ...baseRule, enabled: false }],
      metadata: { owner: "platform" },
    };

    const merged = mergePolicies(base, override);

    expect(merged.rules.find((rule) => rule.id === baseRule.id)?.enabled).toBe(false);
    expect(merged.rules).toHaveLength(2);
    expect(merged.metadata).toEqual({ owner: "platform", retained: true });
  });
});
