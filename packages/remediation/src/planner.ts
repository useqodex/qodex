// Remediation planner: converts findings into actionable remediation plans

import type {
  PackageIdentity,
  RepositorySnapshot,
  RiskFinding,
  RiskSeverity,
  UpdateEntry,
  UpdatePlan,
} from "@qodex/domain";
import type { RiskEngine } from "@qodex/risk";
import {
  type RemediationAction,
  type RemediationCategory,
  type RemediationConflict,
  type RemediationFinding,
  type RemediationPlan,
  type RemediationPolicy,
  type RemediationStatus,
  remediationSchemaVersion,
} from "./types";

/**
 * Generates a remediation plan from findings, risk analysis, and update plans.
 */
export function generateRemediationPlan(options: {
  repositorySnapshot: RepositorySnapshot;
  findings: RemediationFinding[];
  updatePlan: UpdatePlan | undefined;
  riskFindings: RiskFinding[];
  policy: RemediationPolicy | undefined;
  engineVersion: string;
  dryRun: boolean;
  trigger: RemediationPlan["trigger"];
  triggerReference: string | undefined;
}): RemediationPlan {
  const planId = `remediation-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
  const generatedAt = new Date().toISOString();

  const actions: RemediationAction[] = [];
  const affectedPackages = new Set<PackageIdentity>();
  const affectedFiles = new Set<string>();
  const conflicts: RemediationConflict[] = [];
  const warnings: string[] = [];

  // Process update plan entries as dependency update actions
  if (options.updatePlan) {
    for (const entry of options.updatePlan.updates) {
      const action = createUpdateDependencyAction(entry, options.riskFindings);
      actions.push(action);
      affectedPackages.add(entry.packageIdentity);
      if (action.targetFile) affectedFiles.add(action.targetFile);
    }
  }

  // Process findings into remediation actions
  for (const finding of options.findings) {
    const findingActions = createActionsFromFinding(
      finding,
      options.riskFindings,
      options.updatePlan,
    );
    for (const action of findingActions) {
      actions.push(action);
      if (action.targetPackage) affectedPackages.add(action.targetPackage);
      if (action.targetFile) affectedFiles.add(action.targetFile);
    }
  }

  // Detect conflicts between actions
  const actionConflicts = detectActionConflicts(actions);
  conflicts.push(...actionConflicts);

  // Apply policy rules
  const { actions: filteredActions, warnings: policyWarnings } = applyPolicy(
    actions,
    options.policy,
  );
  warnings.push(...policyWarnings);

  // Determine overall risk
  const overallRisk = calculateOverallRisk(filteredActions, options.riskFindings);

  // Determine if approval is required
  const requiresApproval =
    filteredActions.some((a) => a.requiresApproval) ||
    (options.policy?.defaultApprovalRequired ?? false);

  // Set initial status
  const status: RemediationStatus = requiresApproval ? "pending-approval" : "planned";

  return {
    planId,
    schemaVersion: remediationSchemaVersion,
    engineVersion: options.engineVersion,
    repositorySnapshot: options.repositorySnapshot,
    generatedAt,
    trigger: options.trigger,
    triggerReference: options.triggerReference,
    actions: filteredActions,
    affectedPackages: Array.from(affectedPackages),
    affectedFiles: Array.from(affectedFiles),
    conflicts,
    warnings,
    requiresApproval,
    overallRisk,
    dryRun: options.dryRun,
    status,
    executionId: undefined,
  };
}

/**
 * Creates a dependency update action from an UpdateEntry.
 */
function createUpdateDependencyAction(
  entry: UpdateEntry,
  riskFindings: RiskFinding[],
): RemediationAction {
  const actionId = `action-${entry.packageIdentity.name}-${Date.now()}`;
  const relatedRisks = riskFindings
    .filter((r) => r.packageIdentity.canonicalId === entry.packageIdentity.canonicalId)
    .map((r) => r.findingId);

  const requiresApproval =
    entry.requiresApproval ||
    entry.updateType === "major" ||
    entry.updateType === "security" ||
    relatedRisks.some((id) => {
      const risk = riskFindings.find((r) => r.findingId === id);
      return risk && (risk.severity === "high" || risk.severity === "critical");
    });

  return {
    actionId,
    type: "update-dependency",
    category: entry.updateType === "security" ? "security-fix" : "dependency-update",
    description: `Update ${entry.packageIdentity.name} from ${entry.fromVersion} to ${entry.toVersion} (${entry.updateType})`,
    targetPackage: entry.packageIdentity,
    targetFile: undefined, // Will be resolved by executor
    targetVersion: entry.toVersion,
    currentVersion: entry.fromVersion,
    requiredVersion: undefined,
    parameters: {
      updateType: entry.updateType,
      executionBackend: entry.executionBackend,
      evidence: entry.evidence,
      riskReferences: entry.riskReferences,
    },
    prerequisites: [],
    risks: relatedRisks.length > 0 ? [`Related risk findings: ${relatedRisks.join(", ")}`] : [],
    estimatedImpact: estimateImpact(entry.updateType, relatedRisks.length > 0),
    requiresApproval,
    approvalStatus: requiresApproval ? "pending" : "not-required",
    approvalReason: requiresApproval ? `${entry.updateType} update requires approval` : undefined,
  };
}

/**
 * Creates remediation actions from a finding.
 */
function createActionsFromFinding(
  finding: RemediationFinding,
  _riskFindings: RiskFinding[],
  updatePlan: UpdatePlan | undefined,
): RemediationAction[] {
  const actions: RemediationAction[] = [];

  switch (finding.category) {
    case "security-fix": {
      if (finding.packageIdentity) {
        // Check if there's already an update action for this package
        const existingUpdate = updatePlan?.updates.find(
          (u) => u.packageIdentity.canonicalId === finding.packageIdentity?.canonicalId,
        );
        if (existingUpdate) {
          // Action already exists from update plan
          break;
        }
        // Create security update action
        actions.push(createSecurityFixAction(finding));
      }
      break;
    }
    case "compatibility-fix": {
      if (finding.packageIdentity) {
        actions.push(createCompatibilityFixAction(finding));
      }
      break;
    }
    case "migration": {
      if (finding.filePath) {
        actions.push(createMigrationAction(finding));
      }
      break;
    }
    case "configuration-fix": {
      if (finding.filePath) {
        actions.push(createConfigFixAction(finding));
      }
      break;
    }
    case "code-fix": {
      if (finding.filePath) {
        actions.push(createCodeFixAction(finding));
      }
      break;
    }
  }

  return actions;
}

function createSecurityFixAction(finding: RemediationFinding): RemediationAction {
  const actionId = `action-security-${finding.packageIdentity?.name}-${Date.now()}`;
  const requiresApproval = finding.severity === "high" || finding.severity === "critical";

  return {
    actionId,
    type: "update-dependency",
    category: "security-fix",
    description: `Security fix for ${finding.packageIdentity?.name}: ${finding.recommendation}`,
    targetPackage: finding.packageIdentity,
    targetFile: undefined,
    targetVersion: undefined, // Will be resolved from advisory
    currentVersion: undefined,
    requiredVersion: undefined,
    parameters: {
      findingId: finding.findingId,
      severity: finding.severity,
      confidence: finding.confidence,
      evidence: finding.evidence,
    },
    prerequisites: [],
    risks: finding.evidence,
    estimatedImpact: severityToImpact(finding.severity),
    requiresApproval,
    approvalStatus: requiresApproval ? "pending" : "not-required",
    approvalReason: requiresApproval
      ? `Security fix with ${finding.severity} severity requires approval`
      : undefined,
  };
}

function createCompatibilityFixAction(finding: RemediationFinding): RemediationAction {
  const actionId = `action-compat-${finding.packageIdentity?.name}-${Date.now()}`;
  const requiresApproval = finding.severity === "high" || finding.severity === "critical";

  return {
    actionId,
    type: "update-dependency",
    category: "compatibility-fix",
    description: `Compatibility fix for ${finding.packageIdentity?.name}: ${finding.recommendation}`,
    targetPackage: finding.packageIdentity,
    targetFile: undefined,
    targetVersion: undefined,
    currentVersion: undefined,
    requiredVersion: undefined,
    parameters: {
      findingId: finding.findingId,
      confidence: finding.confidence,
      evidence: finding.evidence,
    },
    prerequisites: [],
    risks: finding.evidence,
    estimatedImpact: severityToImpact(finding.severity),
    requiresApproval,
    approvalStatus: requiresApproval ? "pending" : "not-required",
    approvalReason: requiresApproval
      ? `Compatibility fix with ${finding.severity} severity requires approval`
      : undefined,
  };
}

function createMigrationAction(finding: RemediationFinding): RemediationAction {
  const actionId = `action-migration-${Date.now()}`;
  const requiresApproval = finding.severity === "high" || finding.severity === "critical";

  return {
    actionId,
    type: "apply-code-transform",
    category: "migration",
    description: `Migration: ${finding.recommendation}`,
    targetPackage: finding.packageIdentity,
    targetFile: finding.filePath,
    targetVersion: undefined,
    currentVersion: undefined,
    requiredVersion: undefined,
    parameters: {
      findingId: finding.findingId,
      transformType: "migration",
      evidence: finding.evidence,
    },
    prerequisites: [],
    risks: ["Code transformations may be incomplete", "Manual review recommended"],
    estimatedImpact: severityToImpact(finding.severity),
    requiresApproval,
    approvalStatus: requiresApproval ? "pending" : "not-required",
    approvalReason: requiresApproval
      ? `Migration with ${finding.severity} severity requires approval`
      : undefined,
  };
}

function createConfigFixAction(finding: RemediationFinding): RemediationAction {
  const actionId = `action-config-${Date.now()}`;
  const requiresApproval = finding.severity === "high" || finding.severity === "critical";

  return {
    actionId,
    type: "patch-manifest",
    category: "configuration-fix",
    description: `Configuration fix: ${finding.recommendation}`,
    targetPackage: finding.packageIdentity,
    targetFile: finding.filePath,
    targetVersion: undefined,
    currentVersion: undefined,
    requiredVersion: undefined,
    parameters: {
      findingId: finding.findingId,
      patchType: "config",
      evidence: finding.evidence,
    },
    prerequisites: [],
    risks: finding.evidence,
    estimatedImpact: severityToImpact(finding.severity),
    requiresApproval,
    approvalStatus: requiresApproval ? "pending" : "not-required",
    approvalReason: requiresApproval
      ? `Config fix with ${finding.severity} severity requires approval`
      : undefined,
  };
}

function createCodeFixAction(finding: RemediationFinding): RemediationAction {
  const actionId = `action-codefix-${Date.now()}`;
  const requiresApproval = finding.severity === "high" || finding.severity === "critical";

  return {
    actionId,
    type: "apply-code-transform",
    category: "code-fix",
    description: `Code fix: ${finding.recommendation}`,
    targetPackage: finding.packageIdentity,
    targetFile: finding.filePath,
    targetVersion: undefined,
    currentVersion: undefined,
    requiredVersion: undefined,
    parameters: {
      findingId: finding.findingId,
      transformType: "code-fix",
      evidence: finding.evidence,
    },
    prerequisites: [],
    risks: ["Automated code fixes may not cover all cases", "Manual review recommended"],
    estimatedImpact: severityToImpact(finding.severity),
    requiresApproval,
    approvalStatus: requiresApproval ? "pending" : "not-required",
    approvalReason: requiresApproval
      ? `Code fix with ${finding.severity} severity requires approval`
      : undefined,
  };
}

function severityToImpact(
  severity: "low" | "medium" | "high" | "critical",
): "low" | "medium" | "high" | "critical" {
  return severity;
}

function estimateImpact(
  updateType: string,
  hasRisks: boolean,
): "low" | "medium" | "high" | "critical" {
  if (updateType === "major" || hasRisks) return "high";
  if (updateType === "minor") return "medium";
  return "low";
}

/**
 * Detects conflicts between remediation actions.
 */
function detectActionConflicts(actions: RemediationAction[]): RemediationConflict[] {
  const conflicts: RemediationConflict[] = [];
  const byPackage = new Map<string, RemediationAction[]>();

  // Group actions by target package
  for (const action of actions) {
    if (action.targetPackage) {
      const key = action.targetPackage.canonicalId;
      const existing = byPackage.get(key);
      if (existing) {
        existing.push(action);
      } else {
        byPackage.set(key, [action]);
      }
    }
  }

  // Check for multiple actions on the same package
  for (const [packageId, packageActions] of byPackage) {
    if (packageActions.length > 1) {
      const updateActions = packageActions.filter((a) => a.type === "update-dependency");
      if (updateActions.length > 1) {
        // Multiple version targets for the same package
        const versions = updateActions.map((a) => a.targetVersion).filter(Boolean);
        if (new Set(versions).size > 1) {
          conflicts.push({
            conflictId: `conflict-${packageId}-${Date.now()}`,
            actionIds: updateActions.map((a) => a.actionId),
            reason: `Conflicting target versions for ${packageId}: ${versions.join(", ")}`,
            severity: "error",
            resolution: "manual",
          });
        }
      }

      // Check for mixed action types on same package
      const actionTypes = new Set(packageActions.map((a) => a.type));
      if (actionTypes.size > 1) {
        conflicts.push({
          conflictId: `conflict-${packageId}-mixed-${Date.now()}`,
          actionIds: packageActions.map((a) => a.actionId),
          reason: `Mixed action types for ${packageId}: ${Array.from(actionTypes).join(", ")}`,
          severity: "warning",
          resolution: "manual",
        });
      }
    }
  }

  // Check for file-level conflicts
  const byFile = new Map<string, RemediationAction[]>();
  for (const action of actions) {
    if (action.targetFile) {
      const existing = byFile.get(action.targetFile);
      if (existing) {
        existing.push(action);
      } else {
        byFile.set(action.targetFile, [action]);
      }
    }
  }

  for (const [file, fileActions] of byFile) {
    if (fileActions.length > 1) {
      conflicts.push({
        conflictId: `conflict-file-${file.replace(/[^a-zA-Z0-9]/g, "-")}-${Date.now()}`,
        actionIds: fileActions.map((a) => a.actionId),
        reason: `Multiple actions targeting the same file: ${file}`,
        severity: "warning",
        resolution: "manual",
      });
    }
  }

  return conflicts;
}

/**
 * Applies remediation policy rules to filter and modify actions.
 */
function applyPolicy(
  actions: RemediationAction[],
  policy: RemediationPolicy | undefined,
): { actions: RemediationAction[]; warnings: string[] } {
  if (!policy) return { actions, warnings: [] };

  const filtered: RemediationAction[] = [];
  const warnings: string[] = [];

  for (const action of actions) {
    let allowed = true;
    let requiresApproval = action.requiresApproval;
    let ruleMatched = false;

    for (const rule of policy.rules) {
      const categoryMatch = rule.category === "all" || rule.category === action.category;
      const typeMatch = rule.actionTypes === "all" || rule.actionTypes.includes(action.type);

      if (categoryMatch && typeMatch) {
        ruleMatched = true;
        if (!rule.allowed) {
          allowed = false;
          warnings.push(`Action ${action.actionId} blocked by policy rule ${rule.ruleId}`);
          break;
        }
        if (rule.requiresApproval) {
          requiresApproval = true;
        }
        // Check risk threshold
        const riskOrder = { low: 0, medium: 1, high: 2, critical: 3 };
        if (riskOrder[action.estimatedImpact] > riskOrder[rule.riskThreshold]) {
          allowed = false;
          warnings.push(`Action ${action.actionId} exceeds risk threshold ${rule.riskThreshold}`);
          break;
        }
      }
    }

    // If no rule matched, use default
    if (!ruleMatched) {
      if (policy.defaultApprovalRequired) {
        requiresApproval = true;
      }
      const riskOrder = { low: 0, medium: 1, high: 2, critical: 3 };
      if (riskOrder[action.estimatedImpact] > riskOrder[policy.maxRiskThreshold]) {
        allowed = false;
        warnings.push(`Action ${action.actionId} exceeds default max risk threshold`);
      }
    }

    if (allowed) {
      const updatedAction = { ...action };
      if (requiresApproval !== action.requiresApproval) {
        updatedAction.requiresApproval = requiresApproval;
        updatedAction.approvalStatus = requiresApproval ? "pending" : "not-required";
        if (requiresApproval) {
          updatedAction.approvalReason = "Policy requires approval";
        }
      }
      filtered.push(updatedAction);
    }
  }

  return { actions: filtered, warnings };
}

/**
 * Calculates overall risk level for the plan.
 */
function calculateOverallRisk(
  actions: RemediationAction[],
  riskFindings: RiskFinding[],
): "low" | "medium" | "high" | "critical" {
  const riskOrder = { "very-low": 0, low: 1, moderate: 2, medium: 2, high: 3, critical: 4 };
  let maxRisk = 0;

  for (const action of actions) {
    maxRisk = Math.max(maxRisk, riskOrder[action.estimatedImpact as keyof typeof riskOrder] ?? 0);
  }

  for (const finding of riskFindings) {
    maxRisk = Math.max(maxRisk, riskOrder[finding.severity as keyof typeof riskOrder] ?? 0);
  }

  const reverseOrder = ["very-low", "low", "moderate", "medium", "high", "critical"] as const;
  // Map very-low to low, moderate to medium for remediation purposes
  const result = reverseOrder[maxRisk];
  if (result === "very-low") return "low";
  if (result === "moderate") return "medium";
  return result as "low" | "medium" | "high" | "critical";
}

/**
 * Creates findings from risk analysis results.
 */
export function createFindingsFromRiskAnalysis(
  riskAnalysis: Awaited<ReturnType<typeof RiskEngine.prototype.analyze>>,
  _updatePlan: UpdatePlan | undefined,
): RemediationFinding[] {
  const findings: RemediationFinding[] = [];

  for (const risk of riskAnalysis.findings) {
    const category = mapRiskCategoryToRemediationCategory(risk.category);
    const finding: RemediationFinding = {
      findingId: `finding-${risk.findingId}`,
      category,
      severity: mapRiskSeverity(risk.severity),
      packageIdentity: risk.packageIdentity,
      filePath: risk.affectedFiles[0],
      description: risk.recommendation,
      recommendation: risk.recommendation,
      evidence: risk.evidence.map((e) => e.excerpt ?? e.evidenceId),
      relatedFindingIds: [],
      source: "risk",
      confidence: risk.confidence,
    };
    findings.push(finding);
  }

  // Add security findings as security-fix
  for (const risk of riskAnalysis.findings.filter((r) => r.category === "security")) {
    const finding: RemediationFinding = {
      findingId: `finding-security-${risk.findingId}`,
      category: "security-fix",
      severity: mapRiskSeverity(risk.severity),
      packageIdentity: risk.packageIdentity,
      filePath: risk.affectedFiles[0],
      description: risk.recommendation,
      recommendation: risk.recommendation,
      evidence: risk.evidence.map((e) => e.excerpt ?? e.evidenceId),
      relatedFindingIds: [],
      source: "security",
      confidence: risk.confidence,
    };
    findings.push(finding);
  }

  return findings;
}

function mapRiskCategoryToRemediationCategory(category: string): RemediationCategory {
  switch (category) {
    case "security":
      return "security-fix";
    case "compatibility":
      return "compatibility-fix";
    case "package-health":
    case "change-complexity":
    case "source-impact":
      return "dependency-update";
    default:
      return "dependency-update";
  }
}

function mapRiskSeverity(severity: RiskSeverity): "low" | "medium" | "high" | "critical" {
  switch (severity) {
    case "very-low":
      return "low";
    case "low":
      return "low";
    case "moderate":
      return "medium";
    case "high":
      return "high";
    case "critical":
      return "critical";
    default:
      return "medium";
  }
}

/**
 * Default remediation policy.
 */
export const defaultRemediationPolicy: RemediationPolicy = {
  policyId: "default",
  name: "Default Remediation Policy",
  version: "1.0.0",
  description: "Default policy for automated remediation",
  rules: [
    {
      ruleId: "security-high-requires-approval",
      category: "security-fix",
      actionTypes: "all",
      riskThreshold: "critical",
      requiresApproval: true,
      approvalTimeoutMs: 3600000, // 1 hour
      allowed: true,
      conditions: {},
    },
    {
      ruleId: "major-updates-require-approval",
      category: "dependency-update",
      actionTypes: ["update-dependency"],
      riskThreshold: "high",
      requiresApproval: true,
      approvalTimeoutMs: 86400000, // 24 hours
      allowed: true,
      conditions: { updateType: "major" },
    },
    {
      ruleId: "code-transforms-require-approval",
      category: "code-fix",
      actionTypes: ["apply-code-transform"],
      riskThreshold: "medium",
      requiresApproval: true,
      approvalTimeoutMs: 86400000,
      allowed: true,
      conditions: {},
    },
    {
      ruleId: "migrations-require-approval",
      category: "migration",
      actionTypes: ["apply-code-transform", "apply-config-transform"],
      riskThreshold: "high",
      requiresApproval: true,
      approvalTimeoutMs: 86400000,
      allowed: true,
      conditions: {},
    },
  ],
  defaultApprovalRequired: false,
  maxRiskThreshold: "high",
};
