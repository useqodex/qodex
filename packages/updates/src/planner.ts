// Update planner: generates UpdatePlan from candidates

import { computeObjectHash } from "@qodex/common/hash";
import type {
  Conflict,
  Exclusion,
  PackageIdentity,
  RepositorySnapshot,
  UpdateCandidate,
  UpdateEntry,
  UpdateGroup,
  UpdatePlan,
} from "@qodex/domain";

/**
 * Maps ecosystem to execution backend.
 */
function getExecutionBackend(
  ecosystem: PackageIdentity["ecosystem"],
): UpdateEntry["executionBackend"] {
  switch (ecosystem) {
    case "pnpm":
      return "pnpm";
    case "yarn":
      return "yarn";
    case "python":
      return "python";
    case "rust":
      return "rust";
    case "go":
      return "go";
    case "java":
      return "java";
    default:
      return "npm";
  }
}

/**
 * Generates an immutable UpdatePlan from filtered candidates.
 * Each candidate becomes an UpdateEntry; conflicts and exclusions are tracked.
 */
export function generateUpdatePlan(
  candidates: UpdateCandidate[],
  repositorySnapshot: RepositorySnapshot,
  engineVersion: string,
  policyVersion: string | undefined,
): UpdatePlan {
  // Generate deterministic planId based on plan content for reproducibility
  const planContent = {
    candidates: candidates.map((c) => ({
      name: c.packageIdentity.name,
      ecosystem: c.packageIdentity.ecosystem,
      currentVersion: c.currentVersion,
      targetVersion: c.targetVersion,
      updateType: c.updateType,
    })),
    engineVersion,
    policyVersion,
  };
  const planId = `plan-${computeObjectHash(planContent).slice(7, 19)}`;
  const generatedAt = new Date().toISOString();

  const entries: UpdateEntry[] = [];
  const conflicts: Conflict[] = [];
  const exclusions: Exclusion[] = [];
  const warnings: string[] = [];
  const validationRequirements: string[] = [];

  // Track versions per package to detect conflicts
  const versionByPackage = new Map<string, string>();

  for (const candidate of candidates) {
    const { packageIdentity, currentVersion, targetVersion, updateType } = candidate;

    // Conflict detection: same package with different target versions
    const existingTarget = versionByPackage.get(packageIdentity.name);
    if (existingTarget && existingTarget !== targetVersion) {
      conflicts.push({
        conflictId: `conflict-${packageIdentity.name}`,
        packages: [packageIdentity.name],
        reason: `Conflicting target versions for ${packageIdentity.name}: ${existingTarget} vs ${targetVersion}`,
      });
      continue;
    }
    versionByPackage.set(packageIdentity.name, targetVersion);

    // Determine if approval is required
    const requiresApproval =
      candidate.updateType === "major" || candidate.updateType === "security";

    // Determine execution backend from package ecosystem
    const executionBackend = getExecutionBackend(packageIdentity.ecosystem);

    entries.push({
      packageIdentity,
      fromVersion: currentVersion,
      toVersion: targetVersion,
      updateType,
      executionBackend,
      evidence: [],
      riskReferences: [],
      requiresApproval,
    });

    // Add validation requirements for major updates
    if (updateType === "major") {
      validationRequirements.push(`${packageIdentity.name}: review breaking changes`);
    }

    // Collect exclusion reasons
    if (candidate.exclusionReasons.length > 0) {
      exclusions.push({
        packageIdentity,
        reason: candidate.exclusionReasons.join("; "),
      });
    }
  }

  // Group entries by update type
  const groups = groupEntries(entries);

  return {
    planId,
    schemaVersion: "1.0.0",
    engineVersion,
    repositorySnapshot,
    policyVersion,
    generatedAt,
    updates: entries,
    groups,
    conflicts,
    exclusions,
    warnings,
    validationRequirements,
  };
}

/**
 * Groups update entries by their update type.
 */
function groupEntries(entries: UpdateEntry[]): UpdateGroup[] {
  const byType = new Map<string, UpdateEntry[]>();

  for (const entry of entries) {
    const existing = byType.get(entry.updateType);
    if (existing) {
      existing.push(entry);
    } else {
      byType.set(entry.updateType, [entry]);
    }
  }

  const groups: UpdateGroup[] = [];
  let groupIndex = 0;

  for (const [updateType, typeEntries] of byType) {
    groups.push({
      groupId: `group-${++groupIndex}`,
      name: `${updateType} updates`,
      updates: typeEntries.map((e) => e.packageIdentity.name),
      strategy: updateType,
    });
  }

  return groups;
}

/**
 * Creates a summary of the update plan for reporting.
 */
export function summarizePlan(plan: UpdatePlan): {
  totalUpdates: number;
  byType: Record<string, number>;
  requiresApproval: number;
  conflicts: number;
  exclusions: number;
} {
  const byType: Record<string, number> = {};
  let requiresApproval = 0;

  for (const entry of plan.updates) {
    byType[entry.updateType] = (byType[entry.updateType] || 0) + 1;
    if (entry.requiresApproval) {
      requiresApproval++;
    }
  }

  return {
    totalUpdates: plan.updates.length,
    byType,
    requiresApproval,
    conflicts: plan.conflicts.length,
    exclusions: plan.exclusions.length,
  };
}

/**
 * Validates an UpdatePlan before execution.
 * Returns validation errors if any.
 */
export function validateUpdatePlan(plan: UpdatePlan): { valid: boolean; errors: string[] } {
  const errors: string[] = [];

  if (!plan || !plan.planId) {
    errors.push("Plan ID is required");
  }

  if (!plan.updates || !Array.isArray(plan.updates)) {
    errors.push("Plan must have an updates array");
    return { valid: false, errors };
  }

  if (plan.updates.length === 0) {
    errors.push("Plan has no updates to execute");
  }

  const seenPackages = new Set<string>();
  for (const entry of plan.updates) {
    if (!entry.packageIdentity?.name) {
      errors.push("Update entry missing package identity name");
      continue;
    }

    if (seenPackages.has(entry.packageIdentity.name)) {
      errors.push(`Duplicate package in plan: ${entry.packageIdentity.name}`);
    }
    seenPackages.add(entry.packageIdentity.name);

    if (!entry.fromVersion) {
      errors.push(`${entry.packageIdentity.name}: fromVersion is required`);
    }

    if (!entry.toVersion) {
      errors.push(`${entry.packageIdentity.name}: toVersion is required`);
    }

    if (entry.fromVersion === entry.toVersion) {
      errors.push(`${entry.packageIdentity.name}: fromVersion and toVersion are identical`);
    }

    if (!entry.executionBackend) {
      errors.push(`${entry.packageIdentity.name}: executionBackend is required`);
    }
  }

  if (plan.conflicts.length > 0) {
    errors.push(`Plan has ${plan.conflicts.length} unresolved conflicts`);
  }

  return { valid: errors.length === 0, errors };
}
