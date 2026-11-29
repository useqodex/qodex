import type {
  DependencyChange,
  EvidenceReference,
  ReviewCategory,
  ReviewContext,
  ReviewFinding,
  ReviewSeverity,
} from "./types";

function createFinding(
  base: {
    id: string;
    category: ReviewCategory;
    severity: ReviewSeverity;
    title: string;
    description: string;
    evidence: EvidenceReference[];
    ruleId: string;
    metadata: Record<string, unknown>;
    suggestion?: string;
  },
  options?: { filePath?: string; line?: number },
): ReviewFinding {
  const finding: ReviewFinding = { ...base };
  if (options?.filePath) finding.filePath = options.filePath;
  if (options?.line !== undefined) finding.line = options.line;
  return finding;
}

function makeOptions(filePath: string | undefined): { filePath?: string } | undefined {
  return filePath ? { filePath } : undefined;
}

export function reviewDependencies(
  context: ReviewContext,
  config: { enabled: boolean; maxFindings: number } = { enabled: true, maxFindings: 50 },
): ReviewFinding[] {
  if (!config.enabled) return [];

  const findings: ReviewFinding[] = [];

  for (const change of context.dependencyChanges) {
    if (findings.length >= config.maxFindings) break;

    const _category: ReviewCategory = "dependency";

    if (change.changeType === "added") {
      findings.push(createAddedDependencyFinding(change, context));
    } else if (change.changeType === "updated" || change.changeType === "downgraded") {
      findings.push(createUpdatedDependencyFinding(change, context));
    } else if (change.changeType === "removed") {
      findings.push(createRemovedDependencyFinding(change, context));
    }
  }

  return findings;
}

function createAddedDependencyFinding(
  change: DependencyChange,
  context: ReviewContext,
): ReviewFinding {
  const isMajor = isMajorVersionChange(change.previousVersion, change.currentVersion);
  const severity: ReviewSeverity = isMajor ? "high" : change.isDevDependency ? "low" : "medium";
  const manifestPath = getManifestPath(context);

  const suggestion = isMajor
    ? "Review major version addition carefully for breaking changes."
    : undefined;
  const baseFinding: {
    id: string;
    category: ReviewCategory;
    severity: ReviewSeverity;
    title: string;
    description: string;
    evidence: EvidenceReference[];
    ruleId: string;
    metadata: Record<string, unknown>;
    suggestion?: string;
  } = {
    id: `dep-added-${change.packageIdentity.name}-${Date.now()}`,
    category: "dependency",
    severity,
    title: `New dependency added: ${change.packageIdentity.name}`,
    description: `Dependency ${change.packageIdentity.name}@${change.currentVersion} was added as a ${change.isDevDependency ? "dev" : change.isPeerDependency ? "peer" : "runtime"} dependency${isMajor ? " (major version)" : ""}.`,
    evidence: createDependencyEvidence(change, context),
    ruleId: "dependency-added",
    metadata: {
      packageName: change.packageIdentity.name,
      version: change.currentVersion,
      changeType: "added",
      isDirect: change.isDirect,
      isDevDependency: change.isDevDependency,
    },
  };
  if (suggestion !== undefined) baseFinding.suggestion = suggestion;
  return createFinding(baseFinding, makeOptions(manifestPath));
}

function createUpdatedDependencyFinding(
  change: DependencyChange,
  context: ReviewContext,
): ReviewFinding {
  const isMajor = isMajorVersionChange(change.previousVersion, change.currentVersion);
  const isMinor = isMinorVersionChange(change.previousVersion, change.currentVersion);
  const isPatch = isPatchVersionChange(change.previousVersion, change.currentVersion);
  const manifestPath = getManifestPath(context);

  let severity: ReviewSeverity = "low";
  if (isMajor) severity = "high";
  else if (isMinor) severity = "medium";
  else if (isPatch) severity = "low";

  if (change.isDevDependency) {
    severity = severity === "high" ? "medium" : "low";
  }

  const direction = change.changeType === "downgraded" ? "downgraded" : "updated";

  const suggestion = isMajor
    ? "Review breaking changes in release notes before merging."
    : isMinor
      ? "Verify new features don't introduce unintended behavior."
      : undefined;
  const baseFinding: {
    id: string;
    category: ReviewCategory;
    severity: ReviewSeverity;
    title: string;
    description: string;
    evidence: EvidenceReference[];
    ruleId: string;
    metadata: Record<string, unknown>;
    suggestion?: string;
  } = {
    id: `dep-${direction}-${change.packageIdentity.name}-${Date.now()}`,
    category: "dependency",
    severity,
    title: `Dependency ${direction}: ${change.packageIdentity.name}`,
    description: `Dependency ${change.packageIdentity.name} was ${direction} from ${change.previousVersion} to ${change.currentVersion}${isMajor ? " (major version change)" : isMinor ? " (minor version change)" : isPatch ? " (patch version change)" : ""}.`,
    evidence: createDependencyEvidence(change, context),
    ruleId: `dependency-${direction}`,
    metadata: {
      packageName: change.packageIdentity.name,
      previousVersion: change.previousVersion,
      currentVersion: change.currentVersion,
      changeType: direction,
      isDirect: change.isDirect,
      isDevDependency: change.isDevDependency,
    },
  };
  if (suggestion !== undefined) baseFinding.suggestion = suggestion;
  return createFinding(baseFinding, makeOptions(manifestPath));
}

function createRemovedDependencyFinding(
  change: DependencyChange,
  context: ReviewContext,
): ReviewFinding {
  const severity: ReviewSeverity = change.isDevDependency ? "low" : "medium";
  const manifestPath = getManifestPath(context);

  const baseFinding: {
    id: string;
    category: ReviewCategory;
    severity: ReviewSeverity;
    title: string;
    description: string;
    evidence: EvidenceReference[];
    suggestion?: string;
    ruleId: string;
    metadata: Record<string, unknown>;
  } = {
    id: `dep-removed-${change.packageIdentity.name}-${Date.now()}`,
    category: "dependency",
    severity,
    title: `Dependency removed: ${change.packageIdentity.name}`,
    description: `Dependency ${change.packageIdentity.name}@${change.previousVersion} was removed.`,
    evidence: createDependencyEvidence(change, context),
    suggestion: "Ensure removal doesn't break functionality. Check for unused imports.",
    ruleId: "dependency-removed",
    metadata: {
      packageName: change.packageIdentity.name,
      version: change.previousVersion,
      changeType: "removed",
      isDirect: change.isDirect,
      isDevDependency: change.isDevDependency,
    },
  };
  return createFinding(baseFinding, makeOptions(manifestPath));
}

function isMajorVersionChange(prev?: string, curr?: string): boolean {
  if (!prev || !curr) return false;
  const prevMajor = parseInt(prev.split(".")[0]?.replace(/^\D+/, "") || "0", 10);
  const currMajor = parseInt(curr.split(".")[0]?.replace(/^\D+/, "") || "0", 10);
  return currMajor > prevMajor;
}

function isMinorVersionChange(prev?: string, curr?: string): boolean {
  if (!prev || !curr) return false;
  const prevParts = prev.split(".").map((p) => parseInt(p.replace(/^\D+/, ""), 10));
  const currParts = curr.split(".").map((p) => parseInt(p.replace(/^\D+/, ""), 10));
  return prevParts[0] === currParts[0] && (prevParts[1] ?? 0) < (currParts[1] ?? 0);
}

function isPatchVersionChange(prev?: string, curr?: string): boolean {
  if (!prev || !curr) return false;
  const prevParts = prev.split(".").map((p) => parseInt(p.replace(/^\D+/, ""), 10));
  const currParts = curr.split(".").map((p) => parseInt(p.replace(/^\D+/, ""), 10));
  return (
    prevParts[0] === currParts[0] &&
    prevParts[1] === currParts[1] &&
    (prevParts[2] ?? 0) < (currParts[2] ?? 0)
  );
}

function getManifestPath(context: ReviewContext): string | undefined {
  for (const entry of context.diffEntries) {
    if (entry.filePath.includes("package.json")) return entry.filePath;
  }
  return undefined;
}

function createDependencyEvidence(
  change: DependencyChange,
  _context: ReviewContext,
): EvidenceReference[] {
  return [
    {
      evidenceId: `dep-change-${change.packageIdentity.name}`,
      source: "dependency-diff",
      description: `${change.changeType}: ${change.packageIdentity.name}@${change.previousVersion || "none"} -> ${change.currentVersion || "none"}`,
    },
  ];
}

export function reviewManifestChanges(
  context: ReviewContext,
  config: { enabled: boolean; maxFindings: number } = { enabled: true, maxFindings: 50 },
): ReviewFinding[] {
  if (!config.enabled) return [];

  const findings: ReviewFinding[] = [];
  const manifestChanges = detectManifestChanges(context);

  for (const change of manifestChanges) {
    if (findings.length >= config.maxFindings) break;

    if (change.addedDependencies.length > 10) {
      findings.push(
        createFinding(
          {
            id: `manifest-bulk-add-${Date.now()}`,
            category: "manifest",
            severity: "medium",
            title: "Large number of dependencies added",
            description: `${change.addedDependencies.length} dependencies were added in a single change. Consider splitting into smaller PRs.`,
            evidence: change.addedDependencies.map((d) => ({
              evidenceId: `dep-added-${d.packageIdentity.name}`,
              source: "manifest-diff",
              description: `Added: ${d.packageIdentity.name}@${d.currentVersion}`,
            })),
            suggestion: "Split large dependency additions into multiple PRs for easier review.",
            ruleId: "manifest-bulk-add",
            metadata: { count: change.addedDependencies.length },
          },
          { filePath: change.filePath },
        ),
      );
    }

    for (const dep of change.removedDependencies) {
      findings.push(
        createFinding(
          {
            id: `manifest-removed-${dep.packageIdentity.name}-${Date.now()}`,
            category: "manifest",
            severity: dep.isDevDependency ? "low" : "medium",
            title: `Dependency removed from manifest: ${dep.packageIdentity.name}`,
            description: `${dep.packageIdentity.name}@${dep.previousVersion} was removed from ${change.filePath}.`,
            evidence: [
              {
                evidenceId: `manifest-removed-${dep.packageIdentity.name}`,
                source: "manifest-diff",
                description: `Removed: ${dep.packageIdentity.name}@${dep.previousVersion}`,
              },
            ],
            ruleId: "manifest-removed",
            metadata: { packageName: dep.packageIdentity.name, version: dep.previousVersion },
          },
          { filePath: change.filePath },
        ),
      );
    }
  }

  return findings;
}

function detectManifestChanges(context: ReviewContext): Array<{
  filePath: string;
  addedDependencies: DependencyChange[];
  removedDependencies: DependencyChange[];
  updatedDependencies: DependencyChange[];
}> {
  const changes: Array<{
    filePath: string;
    addedDependencies: DependencyChange[];
    removedDependencies: DependencyChange[];
    updatedDependencies: DependencyChange[];
  }> = [];

  for (const entry of context.diffEntries) {
    if (!entry.filePath.includes("package.json")) continue;

    const added: DependencyChange[] = [];
    const removed: DependencyChange[] = [];
    const updated: DependencyChange[] = [];

    for (const dep of context.dependencyChanges) {
      if (dep.changeType === "added") added.push(dep);
      else if (dep.changeType === "removed") removed.push(dep);
      else if (dep.changeType === "updated" || dep.changeType === "downgraded") updated.push(dep);
    }

    if (added.length > 0 || removed.length > 0 || updated.length > 0) {
      changes.push({
        filePath: entry.filePath,
        addedDependencies: added,
        removedDependencies: removed,
        updatedDependencies: updated,
      });
    }
  }

  return changes;
}

export function reviewLockfileChanges(
  context: ReviewContext,
  config: { enabled: boolean; maxFindings: number } = { enabled: true, maxFindings: 50 },
): ReviewFinding[] {
  if (!config.enabled) return [];

  const findings: ReviewFinding[] = [];
  const lockfileChanges = detectLockfileChanges(context);

  for (const change of lockfileChanges) {
    if (findings.length >= config.maxFindings) break;

    if (change.addedEntries.length > 20) {
      findings.push(
        createFinding(
          {
            id: `lockfile-bulk-add-${Date.now()}`,
            category: "lockfile",
            severity: "medium",
            title: "Large number of lockfile entries added",
            description: `${change.addedEntries.length} new entries added to ${change.filePath}. This may indicate transitive dependency changes.`,
            evidence: change.addedEntries.slice(0, 10).map((e) => ({
              evidenceId: `lockfile-added-${e.name}`,
              source: "lockfile-diff",
              description: `Added: ${e.name}@${e.version}`,
            })),
            suggestion: "Review transitive dependency changes for unexpected additions.",
            ruleId: "lockfile-bulk-add",
            metadata: { count: change.addedEntries.length },
          },
          { filePath: change.filePath },
        ),
      );
    }

    for (const entry of change.updatedEntries) {
      const prevEntry = change.removedEntries.find((e) => e.name === entry.name);
      if (prevEntry && prevEntry.version !== entry.version) {
        const isMajor = isMajorVersionChange(prevEntry.version, entry.version);
        findings.push(
          createFinding(
            {
              id: `lockfile-updated-${entry.name}-${Date.now()}`,
              category: "lockfile",
              severity: isMajor ? "high" : "low",
              title: `Lockfile entry updated: ${entry.name}`,
              description: `${entry.name} updated from ${prevEntry.version} to ${entry.version}${isMajor ? " (major)" : ""}.`,
              evidence: [
                {
                  evidenceId: `lockfile-updated-${entry.name}`,
                  source: "lockfile-diff",
                  description: `Updated: ${entry.name}@${prevEntry.version} -> ${entry.version}`,
                },
              ],
              ruleId: "lockfile-updated",
              metadata: {
                packageName: entry.name,
                previousVersion: prevEntry.version,
                currentVersion: entry.version,
                isMajor,
              },
            },
            { filePath: change.filePath },
          ),
        );
      }
    }
  }

  return findings;
}

function detectLockfileChanges(context: ReviewContext): Array<{
  filePath: string;
  addedEntries: LockfileEntry[];
  removedEntries: LockfileEntry[];
  updatedEntries: LockfileEntry[];
}> {
  const changes: Array<{
    filePath: string;
    addedEntries: LockfileEntry[];
    removedEntries: LockfileEntry[];
    updatedEntries: LockfileEntry[];
  }> = [];

  for (const entry of context.diffEntries) {
    if (
      !entry.filePath.includes("lock") &&
      !entry.filePath.includes("pnpm-lock") &&
      !entry.filePath.includes("yarn.lock")
    )
      continue;

    const added: LockfileEntry[] = [];
    const removed: LockfileEntry[] = [];
    const updated: LockfileEntry[] = [];

    for (const hunk of entry.hunks) {
      for (const line of hunk.lines) {
        if (line.type === "added" && line.content.includes("version")) {
          const match = line.content.match(/"([^"]+)":\s*\{\s*"version":\s*"([^"]+)"/);
          if (match?.[1] && match[2]) added.push({ name: match[1], version: match[2] });
        } else if (line.type === "removed" && line.content.includes("version")) {
          const match = line.content.match(/"([^"]+)":\s*\{\s*"version":\s*"([^"]+)"/);
          if (match?.[1] && match[2]) removed.push({ name: match[1], version: match[2] });
        }
      }
    }

    if (added.length > 0 || removed.length > 0 || updated.length > 0) {
      changes.push({
        filePath: entry.filePath,
        addedEntries: added,
        removedEntries: removed,
        updatedEntries: updated,
      });
    }
  }

  return changes;
}

export interface LockfileEntry {
  name: string;
  version: string;
  resolved?: string;
  integrity?: string;
  dependencies?: Record<string, string>;
  dev?: boolean;
  optional?: boolean;
  peer?: boolean;
}
