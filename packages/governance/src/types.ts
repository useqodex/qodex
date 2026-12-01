// Qodex Governance - Core Types

import { z } from "zod";

/**
 * Policy severity levels
 */
export const PolicySeverity = z.enum(["error", "warning", "info"]);
export type PolicySeverity = z.infer<typeof PolicySeverity>;

/**
 * Policy categories
 */
export const PolicyCategory = z.enum([
  "security",
  "license",
  "dependency",
  "quality",
  "supply-chain",
  "custom",
]);
export type PolicyCategory = z.infer<typeof PolicyCategory>;

/**
 * Policy scope
 */
export const PolicyScope = z.enum(["organization", "repository", "workspace"]);
export type PolicyScope = z.infer<typeof PolicyScope>;

/**
 * Policy source location
 */
export const PolicySourceSchema = z.object({
  type: z.enum(["file", "remote", "inline"]),
  path: z.string().optional(),
  url: z.string().optional(),
  hash: z.string().optional(),
});
export type PolicySource = z.infer<typeof PolicySourceSchema>;

/**
 * Base policy rule
 */
export const PolicyRuleSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().optional(),
  category: PolicyCategory,
  severity: PolicySeverity,
  enabled: z.boolean().default(true),
  configuration: z.record(z.string(), z.unknown()).default({}),
  source: PolicySourceSchema.optional(),
});
export type PolicyRule = z.infer<typeof PolicyRuleSchema>;

/**
 * Policy definition
 */
export const PolicyDefinitionSchema = z.object({
  version: z.string().default("1.0.0"),
  name: z.string(),
  description: z.string().optional(),
  scope: PolicyScope,
  rules: z.array(PolicyRuleSchema),
  extends: z.array(z.string()).default([]),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type PolicyDefinition = z.infer<typeof PolicyDefinitionSchema>;

/**
 * Organization policy configuration
 */
export const OrganizationPolicySchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.string(),
  policies: z.array(PolicyDefinitionSchema),
  createdAt: z.string().datetime(),
  updatedAt: z.string().datetime(),
  createdBy: z.string().optional(),
});
export type OrganizationPolicy = z.infer<typeof OrganizationPolicySchema>;

/**
 * Repository policy configuration
 */
export const RepositoryPolicySchema = z.object({
  repository: z.string(),
  organizationId: z.string().optional(),
  policies: z.array(PolicyDefinitionSchema),
  localOverrides: z.array(PolicyRuleSchema).default([]),
  exceptions: z.array(z.string()).default([]),
  updatedAt: z.string().datetime(),
});
export type RepositoryPolicy = z.infer<typeof RepositoryPolicySchema>;

/**
 * Effective policy after inheritance resolution
 */
export const EffectivePolicySchema = z.object({
  repository: z.string(),
  organizationId: z.string().optional(),
  rules: z.array(PolicyRuleSchema),
  inheritedFrom: z.array(z.string()),
  overriddenRules: z.array(z.string()),
  resolvedAt: z.string().datetime(),
});
export type EffectivePolicy = z.infer<typeof EffectivePolicySchema>;

/**
 * Policy exception
 */
export const PolicyExceptionSchema = z.object({
  id: z.string(),
  policyId: z.string(),
  ruleId: z.string(),
  reason: z.string(),
  scope: z.enum(["repository", "organization", "workspace"]),
  target: z.string(),
  approvedBy: z.string(),
  approvedAt: z.string().datetime(),
  expiresAt: z.string().datetime().optional(),
  status: z.enum(["active", "expired", "revoked", "pending"]),
  metadata: z.record(z.string(), z.unknown()).default({}),
});
export type PolicyException = z.infer<typeof PolicyExceptionSchema>;

/**
 * Policy evaluation result
 */
export const PolicyEvaluationResultSchema = z.object({
  ruleId: z.string(),
  ruleName: z.string(),
  category: PolicyCategory,
  severity: PolicySeverity,
  passed: z.boolean(),
  message: z.string().optional(),
  evidence: z.array(z.unknown()).default([]),
  exception: PolicyExceptionSchema.nullable().optional(),
});
export type PolicyEvaluationResult = z.infer<typeof PolicyEvaluationResultSchema>;

/**
 * Repository compliance summary
 */
export const RepositoryComplianceSchema = z.object({
  repository: z.string(),
  organizationId: z.string().optional(),
  evaluatedAt: z.string().datetime(),
  policyVersion: z.string(),
  results: z.array(PolicyEvaluationResultSchema),
  summary: z.object({
    total: z.number(),
    passed: z.number(),
    failed: z.number(),
    warnings: z.number(),
    info: z.number(),
    exceptions: z.number(),
  }),
  coverage: z.object({
    rulesEvaluated: z.number(),
    rulesTotal: z.number(),
    repositoriesCovered: z.number(),
    repositoriesTotal: z.number(),
  }),
});
export type RepositoryCompliance = z.infer<typeof RepositoryComplianceSchema>;

/**
 * Organization compliance summary
 */
export const OrganizationComplianceSchema = z.object({
  organizationId: z.string(),
  evaluatedAt: z.string().datetime(),
  policyVersion: z.string(),
  repositories: z.array(RepositoryComplianceSchema),
  summary: z.object({
    totalRepositories: z.number(),
    compliantRepositories: z.number(),
    nonCompliantRepositories: z.number(),
    totalRules: z.number(),
    totalViolations: z.number(),
    totalExceptions: z.number(),
  }),
  trends: z
    .object({
      complianceRate: z.number(),
      violationTrend: z.enum(["improving", "stable", "degrading"]),
      exceptionTrend: z.enum(["increasing", "stable", "decreasing"]),
    })
    .optional(),
});
export type OrganizationCompliance = z.infer<typeof OrganizationComplianceSchema>;

/**
 * Dependency governance rule
 */
export const DependencyGovernanceRuleSchema = z.object({
  id: z.string(),
  type: z.enum(["allow", "deny", "warn", "require"]),
  pattern: z.string(),
  reason: z.string().optional(),
  licenses: z.array(z.string()).optional(),
  severity: PolicySeverity,
  scope: PolicyScope,
});
export type DependencyGovernanceRule = z.infer<typeof DependencyGovernanceRuleSchema>;

/**
 * License policy
 */
export const LicensePolicySchema = z.object({
  allowed: z.array(z.string()),
  denied: z.array(z.string()),
  requireApproval: z.array(z.string()),
  exceptions: z
    .array(
      z.object({
        package: z.string(),
        license: z.string(),
        reason: z.string(),
        approvedBy: z.string(),
        approvedAt: z.string().datetime(),
      }),
    )
    .default([]),
});
export type LicensePolicy = z.infer<typeof LicensePolicySchema>;

/**
 * Security policy
 */
export const SecurityPolicySchema = z.object({
  maxSeverity: z.enum(["critical", "high", "medium", "low", "none"]),
  allowedVulnerabilities: z
    .array(
      z.object({
        id: z.string(),
        reason: z.string(),
        approvedBy: z.string(),
        approvedAt: z.string().datetime(),
        expiresAt: z.string().datetime().optional(),
      }),
    )
    .default([]),
  requireFixedVersion: z.boolean().default(true),
  blockMalicious: z.boolean().default(true),
});
export type SecurityPolicy = z.infer<typeof SecurityPolicySchema>;

/**
 * Multi-repository analysis result
 */
export const MultiRepoAnalysisSchema = z.object({
  organizationId: z.string(),
  analyzedAt: z.string().datetime(),
  repositories: z.array(
    z.object({
      repository: z.string(),
      accessible: z.boolean(),
      dependencyCount: z.number(),
      vulnerabilityCount: z.number(),
      licenseViolations: z.number(),
      policyViolations: z.number(),
    }),
  ),
  inconsistentDependencies: z.array(
    z.object({
      package: z.string(),
      versions: z.array(
        z.object({
          repository: z.string(),
          version: z.string(),
        }),
      ),
    }),
  ),
  riskTrends: z.object({
    overallRisk: z.enum(["critical", "high", "medium", "low"]),
    trend: z.enum(["improving", "stable", "degrading"]),
    topRisks: z.array(
      z.object({
        type: z.string(),
        count: z.number(),
        repositories: z.array(z.string()),
      }),
    ),
  }),
});
export type MultiRepoAnalysis = z.infer<typeof MultiRepoAnalysisSchema>;

/**
 * Audit record
 */
export const AuditRecordSchema = z.object({
  id: z.string(),
  timestamp: z.string().datetime(),
  actor: z.string(),
  action: z.enum([
    "policy_created",
    "policy_updated",
    "policy_deleted",
    "exception_created",
    "exception_approved",
    "exception_revoked",
    "exception_expired",
    "repository_added",
    "repository_removed",
    "compliance_evaluated",
  ]),
  target: z.object({
    type: z.enum(["policy", "exception", "repository", "organization"]),
    id: z.string(),
    name: z.string().optional(),
  }),
  details: z.record(z.string(), z.unknown()),
  context: z
    .object({
      ip: z.string().optional(),
      userAgent: z.string().optional(),
      ci: z.boolean().optional(),
    })
    .optional(),
});
export type AuditRecord = z.infer<typeof AuditRecordSchema>;
