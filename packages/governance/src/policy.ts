import type {
  OrganizationPolicy,
  PolicyDefinition,
  PolicyRule,
  PolicyScope,
  RepositoryPolicy,
} from "./types.js";
import {
  OrganizationPolicySchema,
  PolicyDefinitionSchema,
  RepositoryPolicySchema,
} from "./types.js";

/**
 * Built-in policy rule templates
 */
export const BUILTIN_RULES: Record<string, PolicyRule> = {
  "security:no-critical-vulns": {
    id: "security:no-critical-vulns",
    name: "No Critical Vulnerabilities",
    description: "Block dependencies with critical severity vulnerabilities",
    category: "security",
    severity: "error",
    enabled: true,
    configuration: { maxSeverity: "high" },
  },
  "security:no-high-vulns": {
    id: "security:no-high-vulns",
    name: "No High Vulnerabilities",
    description: "Warn on dependencies with high severity vulnerabilities",
    category: "security",
    severity: "warning",
    enabled: true,
    configuration: { maxSeverity: "medium" },
  },
  "security:block-malicious": {
    id: "security:block-malicious",
    name: "Block Malicious Packages",
    description: "Block known malicious packages",
    category: "security",
    severity: "error",
    enabled: true,
    configuration: {},
  },
  "license:approved-only": {
    id: "license:approved-only",
    name: "Approved Licenses Only",
    description: "Only allow dependencies with approved licenses",
    category: "license",
    severity: "error",
    enabled: true,
    configuration: { allowedLicenses: ["MIT", "Apache-2.0", "BSD-3-Clause", "ISC"] },
  },
  "license:require-approval": {
    id: "license:require-approval",
    name: "Require License Approval",
    description: "Require approval for certain licenses",
    category: "license",
    severity: "warning",
    enabled: true,
    configuration: { requireApproval: ["GPL-3.0", "AGPL-3.0", "LGPL-3.0"] },
  },
  "dependency:no-deprecated": {
    id: "dependency:no-deprecated",
    name: "No Deprecated Dependencies",
    description: "Warn on deprecated packages",
    category: "dependency",
    severity: "warning",
    enabled: true,
    configuration: {},
  },
  "dependency:pin-versions": {
    id: "dependency:pin-versions",
    name: "Pin Dependency Versions",
    description: "Require pinned (exact) versions for dependencies",
    category: "dependency",
    severity: "warning",
    enabled: true,
    configuration: { allowRanges: false },
  },
  "dependency:consistent-versions": {
    id: "dependency:consistent-versions",
    name: "Consistent Dependency Versions",
    description: "Ensure consistent versions across repositories",
    category: "dependency",
    severity: "info",
    enabled: true,
    configuration: {},
  },
  "supply-chain:verify-signatures": {
    id: "supply-chain:verify-signatures",
    name: "Verify Package Signatures",
    description: "Require verified package signatures",
    category: "supply-chain",
    severity: "warning",
    enabled: true,
    configuration: {},
  },
  "supply-chain:provenance": {
    id: "supply-chain:provenance",
    name: "Require Provenance",
    description: "Require build provenance for packages",
    category: "supply-chain",
    severity: "info",
    enabled: true,
    configuration: {},
  },
  "quality:no-duplicates": {
    id: "quality:no-duplicates",
    name: "No Duplicate Dependencies",
    description: "Warn on duplicate dependencies in the graph",
    category: "quality",
    severity: "info",
    enabled: true,
    configuration: {},
  },
};

/**
 * Create a policy definition from built-in rules
 */
export function createPolicyDefinition(
  name: string,
  scope: PolicyScope,
  ruleIds: string[],
  options: {
    version?: string;
    description?: string;
    extends?: string[];
    metadata?: Record<string, unknown>;
  } = {},
): PolicyDefinition {
  const rules = ruleIds.map((id) => {
    const builtin = BUILTIN_RULES[id];
    if (!builtin) {
      throw new Error(`Unknown built-in rule: ${id}`);
    }
    return { ...builtin };
  });

  return PolicyDefinitionSchema.parse({
    version: options.version ?? "1.0.0",
    name,
    description: options.description,
    scope,
    rules,
    extends: options.extends ?? [],
    metadata: options.metadata ?? {},
  });
}

/**
 * Default organization policy
 */
export const DEFAULT_ORG_POLICY = createPolicyDefinition(
  "qodex-default",
  "organization",
  [
    "security:no-critical-vulns",
    "security:no-high-vulns",
    "security:block-malicious",
    "license:approved-only",
    "license:require-approval",
    "dependency:no-deprecated",
    "dependency:pin-versions",
    "supply-chain:verify-signatures",
    "quality:no-duplicates",
  ],
  {
    description: "Default Qodex organization policy",
    metadata: { preset: "recommended" },
  },
);

/**
 * Strict organization policy
 */
export const STRICT_ORG_POLICY = createPolicyDefinition(
  "qodex-strict",
  "organization",
  [
    "security:no-critical-vulns",
    "security:no-high-vulns",
    "security:block-malicious",
    "license:approved-only",
    "dependency:no-deprecated",
    "dependency:pin-versions",
    "supply-chain:verify-signatures",
    "supply-chain:provenance",
    "quality:no-duplicates",
  ],
  {
    description: "Strict Qodex organization policy",
    metadata: { preset: "strict" },
  },
);

/**
 * Validate a policy definition
 */
export function validatePolicyDefinition(policy: unknown): PolicyDefinition {
  return PolicyDefinitionSchema.parse(policy);
}

/**
 * Validate an organization policy
 */
export function validateOrganizationPolicy(policy: unknown): OrganizationPolicy {
  return OrganizationPolicySchema.parse(policy);
}

/**
 * Validate a repository policy
 */
export function validateRepositoryPolicy(policy: unknown): RepositoryPolicy {
  return RepositoryPolicySchema.parse(policy);
}

/**
 * Merge policies with precedence (later policies override earlier)
 */
export function mergePolicies(
  base: PolicyDefinition,
  ...overrides: PolicyDefinition[]
): PolicyDefinition {
  let merged = { ...base };
  for (const override of overrides) {
    merged = {
      ...merged,
      ...override,
      rules: mergeRules(merged.rules, override.rules),
      extends: [...new Set([...merged.extends, ...override.extends])],
      metadata: { ...merged.metadata, ...override.metadata },
    };
  }
  return merged;
}

/**
 * Merge rule arrays with precedence
 */
function mergeRules(base: PolicyRule[], overrides: PolicyRule[]): PolicyRule[] {
  const ruleMap = new Map(base.map((r) => [r.id, r]));
  for (const rule of overrides) {
    ruleMap.set(rule.id, rule);
  }
  return Array.from(ruleMap.values());
}

/**
 * Get built-in rule by ID
 */
export function getBuiltinRule(id: string): PolicyRule | undefined {
  return BUILTIN_RULES[id];
}

/**
 * List all built-in rule IDs
 */
export function listBuiltinRules(): string[] {
  return Object.keys(BUILTIN_RULES);
}
