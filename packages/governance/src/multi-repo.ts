// Qodex Governance - Multi-Repository Analysis

import type { MultiRepoAnalysis, OrganizationCompliance, RepositoryCompliance } from "./types.js";
import { MultiRepoAnalysisSchema } from "./types.js";

/**
 * Repository data for multi-repo analysis
 */
export interface RepositoryData {
  repository: string;
  accessible: boolean;
  dependencies: Array<{
    name: string;
    version: string;
    licenses: string[];
    vulnerabilities: Array<{ id: string; severity: string }>;
  }>;
  compliance?: RepositoryCompliance;
  error?: string;
}

/**
 * Analyze multiple repositories for governance
 */
export function analyzeMultiRepo(
  organizationId: string,
  repositories: RepositoryData[],
): MultiRepoAnalysis {
  const analyzedAt = new Date().toISOString();

  const repoResults = repositories.map((repo) => {
    if (!repo.accessible) {
      return {
        repository: repo.repository,
        accessible: false,
        dependencyCount: 0,
        vulnerabilityCount: 0,
        licenseViolations: 0,
        policyViolations: 0,
      };
    }

    const depCount = repo.dependencies.length;
    const vulnCount = repo.dependencies.reduce((sum, d) => sum + d.vulnerabilities.length, 0);

    let licenseViolations = 0;
    let policyViolations = 0;

    if (repo.compliance) {
      licenseViolations = repo.compliance.results.filter(
        (r) => r.category === "license" && !r.passed,
      ).length;
      policyViolations = repo.compliance.results.filter(
        (r) => !r.passed && r.severity === "error",
      ).length;
    }

    return {
      repository: repo.repository,
      accessible: true,
      dependencyCount: depCount,
      vulnerabilityCount: vulnCount,
      licenseViolations,
      policyViolations,
    };
  });

  // Find inconsistent dependencies across repos
  const depVersions = new Map<string, Map<string, string>>(); // package -> repo -> version

  for (const repo of repositories) {
    if (!repo.accessible) continue;
    for (const dep of repo.dependencies) {
      if (!depVersions.has(dep.name)) {
        depVersions.set(dep.name, new Map());
      }
      depVersions.get(dep.name)?.set(repo.repository, dep.version);
    }
  }

  const inconsistentDependencies = Array.from(depVersions.entries())
    .filter(([, versions]) => versions.size > 1)
    .map(([packageName, versions]) => ({
      package: packageName,
      versions: Array.from(versions.entries()).map(([repository, version]) => ({
        repository,
        version,
      })),
    }));

  // Calculate risk trends
  const accessibleRepos = repositories.filter((r) => r.accessible);
  const totalVulns = accessibleRepos.reduce(
    (sum, r) => sum + r.dependencies.reduce((s, d) => s + d.vulnerabilities.length, 0),
    0,
  );
  const criticalVulns = accessibleRepos.reduce(
    (sum, r) =>
      sum +
      r.dependencies.reduce(
        (s, d) => s + d.vulnerabilities.filter((v) => v.severity === "critical").length,
        0,
      ),
    0,
  );
  const highVulns = accessibleRepos.reduce(
    (sum, r) =>
      sum +
      r.dependencies.reduce(
        (s, d) => s + d.vulnerabilities.filter((v) => v.severity === "high").length,
        0,
      ),
    0,
  );

  let overallRisk: "critical" | "high" | "medium" | "low" = "low";
  if (criticalVulns > 0) overallRisk = "critical";
  else if (highVulns > 5) overallRisk = "high";
  else if (totalVulns > 10) overallRisk = "medium";

  const topRisks = [
    { type: "critical-vulnerabilities", count: criticalVulns, repositories: [] as string[] },
    { type: "high-vulnerabilities", count: highVulns, repositories: [] as string[] },
    {
      type: "inconsistent-dependencies",
      count: inconsistentDependencies.length,
      repositories: [] as string[],
    },
    {
      type: "license-violations",
      count: repoResults.reduce((s, r) => s + r.licenseViolations, 0),
      repositories: [] as string[],
    },
  ].filter((r) => r.count > 0);

  return MultiRepoAnalysisSchema.parse({
    organizationId,
    analyzedAt,
    repositories: repoResults,
    inconsistentDependencies,
    riskTrends: {
      overallRisk,
      trend: "stable", // Would need historical data
      topRisks,
    },
  });
}

/**
 * Compare policy compliance across repositories
 */
export function comparePolicyCompliance(repositories: RepositoryCompliance[]): {
  commonViolations: Array<{ ruleId: string; count: number; repositories: string[] }>;
  uniqueViolations: Array<{ repository: string; ruleId: string }>;
  complianceScores: Array<{ repository: string; score: number }>;
} {
  const ruleToRepos = new Map<string, Set<string>>();

  for (const repo of repositories) {
    for (const result of repo.results) {
      if (!result.passed && result.severity === "error") {
        if (!ruleToRepos.has(result.ruleId)) {
          ruleToRepos.set(result.ruleId, new Set());
        }
        ruleToRepos.get(result.ruleId)?.add(repo.repository);
      }
    }
  }

  const commonViolations = Array.from(ruleToRepos.entries())
    .filter(([, repos]) => repos.size > 1)
    .map(([ruleId, repos]) => ({
      ruleId,
      count: repos.size,
      repositories: Array.from(repos),
    }))
    .sort((a, b) => b.count - a.count);

  const uniqueViolations = Array.from(ruleToRepos.entries())
    .filter(([, repos]) => repos.size === 1)
    .flatMap(([ruleId, repos]) => Array.from(repos).map((repository) => ({ repository, ruleId })));

  const complianceScores = repositories
    .map((repo) => ({
      repository: repo.repository,
      score: repo.summary.total > 0 ? repo.summary.passed / repo.summary.total : 1,
    }))
    .sort((a, b) => a.score - b.score);

  return { commonViolations, uniqueViolations, complianceScores };
}

/**
 * Generate governance dashboard data
 */
export function generateGovernanceDashboard(
  orgCompliance: OrganizationCompliance,
  multiRepoAnalysis: MultiRepoAnalysis,
): {
  overview: {
    totalRepos: number;
    accessibleRepos: number;
    compliantRepos: number;
    complianceRate: number;
    totalDependencies: number;
    totalVulnerabilities: number;
    criticalVulns: number;
    inconsistentDeps: number;
  };
  riskHeatmap: Array<{
    repository: string;
    riskLevel: "critical" | "high" | "medium" | "low";
    factors: string[];
  }>;
  actionItems: Array<{
    priority: "critical" | "high" | "medium" | "low";
    title: string;
    description: string;
    repositories: string[];
  }>;
} {
  const accessibleRepos = multiRepoAnalysis.repositories.filter((r) => r.accessible);
  const totalDependencies = accessibleRepos.reduce((s, r) => s + r.dependencyCount, 0);
  const totalVulnerabilities = accessibleRepos.reduce((s, r) => s + r.vulnerabilityCount, 0);

  const riskHeatmap = accessibleRepos.map((repo) => {
    const factors: string[] = [];
    let riskLevel: "critical" | "high" | "medium" | "low" = "low";

    if (repo.vulnerabilityCount > 10) {
      riskLevel = "critical";
      factors.push(`${repo.vulnerabilityCount} vulnerabilities`);
    } else if (repo.vulnerabilityCount > 5) {
      riskLevel = "high";
      factors.push(`${repo.vulnerabilityCount} vulnerabilities`);
    } else if (repo.vulnerabilityCount > 0) {
      riskLevel = "medium";
      factors.push(`${repo.vulnerabilityCount} vulnerabilities`);
    }

    if (repo.licenseViolations > 0) {
      if (riskLevel === "low") riskLevel = "medium";
      else if (riskLevel === "medium") riskLevel = "high";
      factors.push(`${repo.licenseViolations} license violations`);
    }

    if (repo.policyViolations > 0) {
      if (riskLevel === "low") riskLevel = "medium";
      factors.push(`${repo.policyViolations} policy violations`);
    }

    return {
      repository: repo.repository,
      riskLevel,
      factors,
    };
  });

  const actionItems: Array<{
    priority: "critical" | "high" | "medium" | "low";
    title: string;
    description: string;
    repositories: string[];
  }> = [];

  // Critical vulnerabilities
  const criticalRepos = accessibleRepos.filter(
    (r) => r.vulnerabilityCount > 0, // Would need severity breakdown
  );
  if (criticalRepos.length > 0) {
    actionItems.push({
      priority: "critical",
      title: "Address Critical Vulnerabilities",
      description: `${criticalRepos.length} repositories have vulnerabilities`,
      repositories: criticalRepos.map((r) => r.repository),
    });
  }

  // Inconsistent dependencies
  if (multiRepoAnalysis.inconsistentDependencies.length > 0) {
    actionItems.push({
      priority: "high",
      title: "Resolve Inconsistent Dependencies",
      description: `${multiRepoAnalysis.inconsistentDependencies.length} packages have version mismatches across repositories`,
      repositories: multiRepoAnalysis.inconsistentDependencies.flatMap((d) =>
        d.versions.map((v) => v.repository),
      ),
    });
  }

  // Non-compliant repos
  const nonCompliant = orgCompliance.repositories.filter(
    (repository) => repository.summary.failed > 0,
  );
  if (nonCompliant.length > 0) {
    actionItems.push({
      priority: "high",
      title: "Fix Policy Violations",
      description: `${nonCompliant.length} repositories have policy violations`,
      repositories: nonCompliant.map((repository) => repository.repository),
    });
  }

  // Expiring exceptions
  // Would need exception data

  return {
    overview: {
      totalRepos: multiRepoAnalysis.repositories.length,
      accessibleRepos: accessibleRepos.length,
      compliantRepos: orgCompliance.summary.compliantRepositories,
      complianceRate: orgCompliance.trends?.complianceRate ?? 0,
      totalDependencies,
      totalVulnerabilities,
      criticalVulns:
        multiRepoAnalysis.riskTrends.topRisks.find((r) => r.type === "critical-vulnerabilities")
          ?.count ?? 0,
      inconsistentDeps: multiRepoAnalysis.inconsistentDependencies.length,
    },
    riskHeatmap,
    actionItems,
  };
}
