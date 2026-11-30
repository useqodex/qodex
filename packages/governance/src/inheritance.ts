// Qodex Governance - Policy Inheritance & Precedence

import type {
  EffectivePolicy,
  OrganizationPolicy,
  PolicyDefinition,
  PolicyRule,
  PolicyScope,
  RepositoryPolicy,
} from "./types.js";

/**
 * Inheritance resolution result
 */
export interface InheritanceResult {
  effectivePolicy: EffectivePolicy;
  conflicts: InheritanceConflict[];
  warnings: string[];
}

/**
 * Inheritance conflict
 */
export interface InheritanceConflict {
  ruleId: string;
  sources: ConflictSource[];
  resolution: "organization" | "repository" | "manual";
  resolvedRule: PolicyRule;
}

/**
 * Conflict source
 */
export interface ConflictSource {
  scope: PolicyScope;
  sourceId: string;
  rule: PolicyRule;
  precedence: number;
}

/**
 * Precedence levels (higher = more specific)
 */
const PRECEDENCE = {
  organization: 10,
  workspace: 20,
  repository: 30,
  local: 40,
} as const;

/**
 * Resolve effective policy for a repository
 */
export function resolveEffectivePolicy(
  orgPolicy: OrganizationPolicy | null,
  repoPolicy: RepositoryPolicy,
  workspacePolicies: OrganizationPolicy[] = [],
): InheritanceResult {
  const conflicts: InheritanceConflict[] = [];
  const warnings: string[] = [];

  // Build policy chain from least to most specific
  const policyChain: Array<{
    policy: PolicyDefinition;
    scope: PolicyScope;
    sourceId: string;
    precedence: number;
  }> = [];

  // Organization policies (base)
  if (orgPolicy) {
    for (const policy of orgPolicy.policies) {
      policyChain.push({
        policy,
        scope: "organization",
        sourceId: orgPolicy.id,
        precedence: PRECEDENCE.organization,
      });
    }
  }

  // Workspace policies
  for (const wp of workspacePolicies) {
    for (const policy of wp.policies) {
      policyChain.push({
        policy,
        scope: "workspace",
        sourceId: wp.id,
        precedence: PRECEDENCE.workspace,
      });
    }
  }

  // Repository policies
  for (const policy of repoPolicy.policies) {
    policyChain.push({
      policy,
      scope: "repository",
      sourceId: repoPolicy.repository,
      precedence: PRECEDENCE.repository,
    });
  }

  // Local overrides (highest precedence)
  for (const rule of repoPolicy.localOverrides) {
    policyChain.push({
      policy: {
        version: "1.0.0",
        name: "local-overrides",
        scope: "repository",
        rules: [rule],
        extends: [],
        metadata: {},
      },
      scope: "repository",
      sourceId: `${repoPolicy.repository}:local`,
      precedence: PRECEDENCE.local,
    });
  }

  // Sort by precedence
  policyChain.sort((a, b) => a.precedence - b.precedence);

  // Detect conflicts and merge
  const ruleSources = new Map<string, ConflictSource[]>();
  const mergedRules = new Map<string, PolicyRule>();

  for (const { policy, scope, sourceId, precedence } of policyChain) {
    for (const rule of policy.rules) {
      if (!ruleSources.has(rule.id)) {
        ruleSources.set(rule.id, []);
      }
      ruleSources.get(rule.id)?.push({
        scope,
        sourceId,
        rule,
        precedence,
      });

      // Check for conflicts (same rule from different scopes with different config)
      const sources = ruleSources.get(rule.id)!;
      if (sources.length > 1) {
        const configs = sources.map((s) => JSON.stringify(s.rule.configuration));
        if (new Set(configs).size > 1) {
          // Conflict detected
          const highest = sources.reduce((max, s) => (s.precedence > max.precedence ? s : max));
          conflicts.push({
            ruleId: rule.id,
            sources,
            resolution:
              highest.scope === "repository"
                ? "repository"
                : highest.scope === "workspace"
                  ? "repository"
                  : // workspace treated as org-level for conflict
                    highest.scope === "organization"
                    ? "organization"
                    : "manual",
            resolvedRule: highest.rule,
          });
        }
      }

      // Higher precedence wins
      mergedRules.set(rule.id, rule);
    }
  }

  // Apply exceptions (filter out excepted rules)
  const effectiveRules = Array.from(mergedRules.values()).filter(
    (rule) => !repoPolicy.exceptions.includes(rule.id),
  );

  // Build inheritance trace
  const inheritedFrom = [...new Set(policyChain.map((p) => `${p.scope}:${p.sourceId}`))];
  const overriddenRules = conflicts.map((c) => c.ruleId);

  const effectivePolicy: EffectivePolicy = {
    repository: repoPolicy.repository,
    organizationId: orgPolicy?.id,
    rules: effectiveRules,
    inheritedFrom,
    overriddenRules,
    resolvedAt: new Date().toISOString(),
  };

  // Generate warnings
  if (conflicts.length > 0) {
    warnings.push(`${conflicts.length} policy conflict(s) resolved by precedence`);
  }
  if (repoPolicy.exceptions.length > 0) {
    warnings.push(`${repoPolicy.exceptions.length} exception(s) applied`);
  }

  return { effectivePolicy, conflicts, warnings };
}

/**
 * Check if a rule is mandatory (cannot be overridden)
 */
export function isMandatoryRule(rule: PolicyRule): boolean {
  return rule.configuration.mandatory === true;
}

/**
 * Validate that mandatory rules are not bypassed
 */
export function validateMandatoryRules(
  effectivePolicy: EffectivePolicy,
  repoPolicy: RepositoryPolicy,
): string[] {
  const violations: string[] = [];

  for (const rule of effectivePolicy.rules) {
    if (isMandatoryRule(rule)) {
      // Check if this rule was overridden by local config
      const localOverride = repoPolicy.localOverrides.find((r) => r.id === rule.id);
      if (localOverride && localOverride.enabled === false) {
        violations.push(
          `Mandatory rule "${rule.id}" (${rule.name}) cannot be disabled by local configuration`,
        );
      }
      // Check if exception applies to mandatory rule
      if (repoPolicy.exceptions.includes(rule.id)) {
        violations.push(`Mandatory rule "${rule.id}" (${rule.name}) cannot have exceptions`);
      }
    }
  }

  return violations;
}

/**
 * Get policy precedence explanation
 */
export function explainPrecedence(effectivePolicy: EffectivePolicy): Array<{
  ruleId: string;
  ruleName: string;
  source: string;
  precedence: number;
  overridden: boolean;
}> {
  const results: Array<{
    ruleId: string;
    ruleName: string;
    source: string;
    precedence: number;
    overridden: boolean;
  }> = [];

  for (const rule of effectivePolicy.rules) {
    // Find the source from inheritedFrom
    const source =
      effectivePolicy.inheritedFrom.find((s) => s.includes(rule.id) || s === "repository") ||
      "unknown";

    results.push({
      ruleId: rule.id,
      ruleName: rule.name,
      source,
      precedence: PRECEDENCE[source.split(":")[0] as keyof typeof PRECEDENCE] || 0,
      overridden: effectivePolicy.overriddenRules.includes(rule.id),
    });
  }

  return results.sort((a, b) => b.precedence - a.precedence);
}

/**
 * Create a minimal effective policy for testing
 */
export function createTestEffectivePolicy(
  repository: string,
  rules: PolicyRule[],
  organizationId?: string,
): EffectivePolicy {
  return {
    repository,
    organizationId,
    rules,
    inheritedFrom: organizationId ? [`organization:${organizationId}`] : ["repository:local"],
    overriddenRules: [],
    resolvedAt: new Date().toISOString(),
  };
}
