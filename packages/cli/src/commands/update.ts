import type { Conflict, Exclusion, UpdateCandidate, UpdateEntry, UpdateGroup } from "@qodex/domain";
import { discoverDependencies } from "@qodex/registry";
import { defaultStrategyConfig, generateUpdatePlan, summarizePlan } from "@qodex/updates";
import { ExitCode } from "../exit-codes";
import type { OutputFormat } from "../output";
import { formatJson } from "../output";

export async function cmdUpdate(
  args: string[],
  format: OutputFormat | undefined,
  dryRun: boolean,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const startPath = args[0] ?? process.cwd();

  let discovery: ReturnType<typeof discoverDependencies>;
  try {
    discovery = discoverDependencies({ startPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      exitCode: ExitCode.GeneralError,
      output: `update failed: ${message}`,
    };
  }

  const unusedConfig = defaultStrategyConfig();
  void unusedConfig;
  const snapshot = {
    path: discovery.repository.path,
    digest: "sha256:placeholder",
    capturedAt: new Date().toISOString(),
  };

  // Convert discovery records to update candidates (current version = target,
  // since registry discovery is not yet integrated).
  const candidates: UpdateCandidate[] = discovery.records.map(
    (record: (typeof discovery.records)[0]) => ({
      packageIdentity: record.identity,
      currentVersion: record.currentVersion ?? "",
      targetVersion: record.resolvedVersion ?? record.currentVersion ?? "",
      updateType: "patch",
      releaseChannel: "stable",
      registrySource: record.identity.registry,
      releaseMetadata: { version: record.resolvedVersion ?? record.currentVersion ?? "" },
      eligibility: "eligible",
      exclusionReasons: [],
    }),
  );

  const plan = generateUpdatePlan(candidates, snapshot, "0.1.0", undefined);

  const outputData = {
    command: "update",
    dryRun,
    planId: plan.planId,
    generatedAt: plan.generatedAt,
    summary: summarizePlan(plan),
    updates: plan.updates,
    groups: plan.groups,
    conflicts: plan.conflicts,
    exclusions: plan.exclusions,
    warnings: plan.warnings,
    validationRequirements: plan.validationRequirements,
    errors: discovery.errors,
  };

  const output = format === "json" ? formatJson(outputData) : renderUpdateMarkdown(outputData);

  return {
    exitCode: discovery.errors.length > 0 ? ExitCode.ValidationError : ExitCode.Success,
    output,
  };
}

function renderUpdateMarkdown(data: {
  command: string;
  dryRun: boolean;
  planId: string;
  generatedAt: string;
  summary: {
    totalUpdates: number;
    byType: Record<string, number>;
    requiresApproval: number;
    conflicts: number;
    exclusions: number;
  };
  updates: UpdateEntry[];
  groups: UpdateGroup[];
  conflicts: Conflict[];
  exclusions: Exclusion[];
  warnings: string[];
  validationRequirements: string[];
  errors: string[];
}): string {
  const lines: string[] = [];
  lines.push(`# Dependency Update Plan`);
  lines.push(``);
  lines.push(`- Plan ID: ${data.planId}`);
  lines.push(`- Generated at: ${data.generatedAt}`);
  lines.push(`- Dry run: ${data.dryRun}`);
  lines.push(``);
  lines.push(`## Summary`);
  lines.push(`- Total updates: ${data.summary.totalUpdates}`);
  lines.push(`- Requires approval: ${data.summary.requiresApproval}`);
  lines.push(`- Conflicts: ${data.summary.conflicts}`);
  lines.push(`- Exclusions: ${data.summary.exclusions}`);
  lines.push(``);
  lines.push(`### By type`);
  for (const [type, count] of Object.entries(data.summary.byType)) {
    lines.push(`- ${type}: ${count}`);
  }
  lines.push(``);
  lines.push(`## Updates`);
  for (const update of data.updates) {
    lines.push(
      `- ${update.packageIdentity.name}: ${update.fromVersion} -> ${update.toVersion} (${update.updateType})`,
    );
  }
  if (data.conflicts.length > 0) {
    lines.push(``);
    lines.push(`## Conflicts`);
    for (const conflict of data.conflicts) {
      lines.push(`- ${conflict.reason}`);
    }
  }
  if (data.warnings.length > 0) {
    lines.push(``);
    lines.push(`## Warnings`);
    for (const warning of data.warnings) {
      lines.push(`- ${warning}`);
    }
  }
  if (data.errors.length > 0) {
    lines.push(``);
    lines.push(`## Errors`);
    for (const error of data.errors) {
      lines.push(`- ${error}`);
    }
  }
  return lines.join("\n");
}
