// Qodex Governance - Security & License Governance, Compliance

import type {
  DependencyGovernanceRule,
  LicensePolicy,
  OrganizationCompliance,
  PolicyEvaluationResult,
  PolicyException,
  PolicyRule,
  RepositoryCompliance,
  SecurityPolicy,
} from "./types.js";
import {
  LicensePolicySchema,
  OrganizationComplianceSchema,
  RepositoryComplianceSchema,
  SecurityPolicySchema,
} from "./types.js";

/**
 * Evaluate a dependency against governance rules
 */
export function evaluateDependencyGovernance(
  dependency: {
    name: string;
    version: string;
    licenses: string[];
    vulnerabilities: Array<{ id: string; severity: string }>;
    deprecated: boolean;
    hasSignature: boolean;
    hasProvenance: boolean;
  },
  rules: DependencyGovernanceRule[],
): PolicyEvaluationResult[] {
  const results: PolicyEvaluationResult[] = [];

  for (const rule of rules) {
    const matched = matchDependencyRule(dependency, rule);
    if (!matched) continue;

    let passed = true;
    let message: string | undefined;
    const evidence: unknown[] = [];

    switch (rule.type) {
      case "deny":
        passed = false;
        message = `Dependency ${dependency.name}@${dependency.version} is denied: ${rule.reason}`;
        break;
      case "warn":
        passed = true; // Warning doesn't fail
        message = `Dependency ${dependency.name}@${dependency.version}: ${rule.reason}`;
        break;
      case "require":
        // For require, we check if the requirement is met
        // This is a placeholder - actual implementation depends on requirement type
        passed = true;
        message = `Dependency ${dependency.name}@${dependency.version} requires: ${rule.reason}`;
        break;
      case "allow":
        passed = true;
        break;
    }

    results.push({
      ruleId: rule.id,
      ruleName: `governance:${rule.id}`,
      category: "dependency",
      severity: rule.severity,
      passed,
      message,
      evidence,
      exception: null,
    });
  }

  return results;
}

/**
 * Match dependency against rule pattern
 */
function matchDependencyRule(
  dependency: { name: string; version: string },
  rule: DependencyGovernanceRule,
): boolean {
  // Simple glob-style matching
  const pattern = rule.pattern.replace(/\*/g, ".*").replace(/\?/g, ".");
  const regex = new RegExp(`^${pattern}$`);
  return regex.test(dependency.name) || regex.test(`${dependency.name}@${dependency.version}`);
}

/**
 * Evaluate license compliance
 */
export function evaluateLicensePolicy(
  dependency: { name: string; version: string; licenses: string[] },
  policy: LicensePolicy,
): PolicyEvaluationResult[] {
  const results: PolicyEvaluationResult[] = [];

  for (const license of dependency.licenses) {
    // Check denied licenses
    if (policy.denied.includes(license)) {
      results.push({
        ruleId: "license:denied",
        ruleName: "Denied License",
        category: "license",
        severity: "error",
        passed: false,
        message: `Dependency ${dependency.name}@${dependency.version} uses denied license: ${license}`,
        evidence: [{ license, dependency: dependency.name }],
        exception: null,
      });
      continue;
    }

    // Check allowed licenses
    if (policy.allowed.length > 0 && !policy.allowed.includes(license)) {
      // Check if exception exists
      const exception = policy.exceptions.find(
        (e) => e.package === dependency.name && e.license === license,
      );
      if (exception) {
        results.push({
          ruleId: "license:exception",
          ruleName: "License Exception",
          category: "license",
          severity: "info",
          passed: true,
          message: `Exception granted for ${dependency.name}@${dependency.version} (${license})`,
          evidence: [{ license, dependency: dependency.name, exception }],
          exception: null,
        });
      } else if (policy.requireApproval.includes(license)) {
        results.push({
          ruleId: "license:requires-approval",
          ruleName: "License Requires Approval",
          category: "license",
          severity: "warning",
          passed: true, // Warning - doesn't fail but needs approval
          message: `Dependency ${dependency.name}@${dependency.version} uses license requiring approval: ${license}`,
          evidence: [{ license, dependency: dependency.name }],
          exception: null,
        });
      } else {
        results.push({
          ruleId: "license:not-allowed",
          ruleName: "License Not in Allowed List",
          category: "license",
          severity: "error",
          passed: false,
          message: `Dependency ${dependency.name}@${dependency.version} uses license not in allowed list: ${license}`,
          evidence: [{ license, dependency: dependency.name, allowed: policy.allowed }],
          exception: null,
        });
      }
    }
  }

  return results;
}

/**
 * Evaluate security policy
 */
export function evaluateSecurityPolicy(
  dependency: {
    name: string;
    version: string;
    vulnerabilities: Array<{ id: string; severity: string }>;
  },
  policy: SecurityPolicy,
): PolicyEvaluationResult[] {
  const results: PolicyEvaluationResult[] = [];

  const severityOrder = ["none", "low", "medium", "high", "critical"];
  const maxSeverityIndex = severityOrder.indexOf(policy.maxSeverity);

  for (const vuln of dependency.vulnerabilities) {
    const vulnSeverityIndex = severityOrder.indexOf(vuln.severity.toLowerCase());

    // Check if vulnerability is allowed
    const allowed = policy.allowedVulnerabilities.find((a) => a.id === vuln.id);
    if (allowed) {
      results.push({
        ruleId: "security:allowed-vuln",
        ruleName: "Allowed Vulnerability",
        category: "security",
        severity: "info",
        passed: true,
        message: `Vulnerability ${vuln.id} in ${dependency.name}@${dependency.version} is allowed: ${allowed.reason}`,
        evidence: [{ vulnerability: vuln, allowance: allowed }],
        exception: null,
      });
      continue;
    }

    if (vulnSeverityIndex > maxSeverityIndex) {
      results.push({
        ruleId: "security:max-severity-exceeded",
        ruleName: "Max Severity Exceeded",
        category: "security",
        severity: vuln.severity === "critical" ? "error" : "warning",
        passed: false,
        message: `Dependency ${dependency.name}@${dependency.version} has ${vuln.severity} vulnerability ${vuln.id} (max allowed: ${policy.maxSeverity})`,
        evidence: [{ vulnerability: vuln, maxSeverity: policy.maxSeverity }],
        exception: null,
      });
    }
  }

  if (policy.blockMalicious) {
    // This would check against a malicious package database
    // Placeholder for actual implementation
  }

  return results;
}

/**
 * Evaluate all policy rules against a repository's dependencies
 */
export function evaluateRepositoryCompliance(
  repository: string,
  organizationId: string | undefined,
  policyVersion: string,
  dependencies: Array<{
    name: string;
    version: string;
    licenses: string[];
    vulnerabilities: Array<{ id: string; severity: string }>;
    deprecated: boolean;
    hasSignature: boolean;
    hasProvenance: boolean;
  }>,
  policyRules: PolicyRule[],
  governanceRules: DependencyGovernanceRule[],
  licensePolicy: LicensePolicy,
  securityPolicy: SecurityPolicy,
  activeExceptions: Array<{ ruleId: string; exception: PolicyException }>,
): RepositoryCompliance {
  const allResults: PolicyEvaluationResult[] = [];

  for (const dep of dependencies) {
    // Evaluate built-in policy rules
    for (const rule of policyRules) {
      if (!rule.enabled) continue;

      let passed = true;
      let message: string | undefined;
      const evidence: unknown[] = [];

      switch (rule.id) {
        case "security:no-critical-vulns": {
          const criticalVulns = dep.vulnerabilities.filter((v) => v.severity === "critical");
          if (criticalVulns.length > 0) {
            passed = false;
            message = `${criticalVulns.length} critical vulnerabilities found`;
            evidence.push(...criticalVulns);
          }
          break;
        }
        case "security:no-high-vulns": {
          const highVulns = dep.vulnerabilities.filter((v) => v.severity === "high");
          if (highVulns.length > 0) {
            passed = false;
            message = `${highVulns.length} high vulnerabilities found`;
            evidence.push(...highVulns);
          }
          break;
        }
        case "security:block-malicious":
          // Placeholder
          break;
        case "license:approved-only":
          if (!licensePolicy.allowed.some((l) => dep.licenses.includes(l))) {
            const exception = licensePolicy.exceptions.find(
              (e) => e.package === dep.name && dep.licenses.includes(e.license),
            );
            if (!exception) {
              passed = false;
              message = `License(s) not in allowed list: ${dep.licenses.join(", ")}`;
              evidence.push({ licenses: dep.licenses, allowed: licensePolicy.allowed });
            }
          }
          break;
        case "license:require-approval": {
          const needsApproval = dep.licenses.filter((l) =>
            licensePolicy.requireApproval.includes(l),
          );
          if (needsApproval.length > 0) {
            passed = true; // Warning level
            message = `Licenses requiring approval: ${needsApproval.join(", ")}`;
            evidence.push({ licenses: needsApproval });
          }
          break;
        }
        case "dependency:no-deprecated":
          if (dep.deprecated) {
            passed = false;
            message = "Dependency is deprecated";
          }
          break;
        case "dependency:pin-versions":
          // Check if version is a range (contains ^, ~, >, <, etc.)
          if (/[\^~><]/.test(dep.version)) {
            passed = false;
            message = `Version range not pinned: ${dep.version}`;
          }
          break;
        case "supply-chain:verify-signatures":
          if (!dep.hasSignature) {
            passed = false;
            message = "Package signature not verified";
          }
          break;
        case "supply-chain:provenance":
          if (!dep.hasProvenance) {
            passed = false;
            message = "Build provenance not available";
          }
          break;
        case "quality:no-duplicates":
          // Handled at graph level
          break;
      }

      // Check for exception
      const exception = activeExceptions.find((e) => e.ruleId === rule.id);
      if (exception && !passed) {
        passed = true; // Exception overrides
        message = `Exception applied: ${message}`;
      }

      allResults.push({
        ruleId: rule.id,
        ruleName: rule.name,
        category: rule.category,
        severity: rule.severity,
        passed,
        message,
        evidence,
        exception: exception?.exception ?? null,
      });
    }

    // Evaluate governance rules
    allResults.push(...evaluateDependencyGovernance(dep, governanceRules));

    // Evaluate license policy
    allResults.push(...evaluateLicensePolicy(dep, licensePolicy));

    // Evaluate security policy
    allResults.push(...evaluateSecurityPolicy(dep, securityPolicy));
  }

  // Calculate summary
  const summary = {
    total: allResults.length,
    passed: allResults.filter((r) => r.passed).length,
    failed: allResults.filter((r) => !r.passed && r.severity === "error").length,
    warnings: allResults.filter((r) => !r.passed && r.severity === "warning").length,
    info: allResults.filter((r) => !r.passed && r.severity === "info").length,
    exceptions: allResults.filter((r) => r.exception).length,
  };

  return RepositoryComplianceSchema.parse({
    repository,
    organizationId,
    evaluatedAt: new Date().toISOString(),
    policyVersion,
    results: allResults,
    summary,
    coverage: {
      rulesEvaluated: policyRules.filter((r) => r.enabled).length,
      rulesTotal: policyRules.length,
      repositoriesCovered: 1,
      repositoriesTotal: 1,
    },
  });
}

/**
 * Aggregate organization compliance
 */
export function aggregateOrganizationCompliance(
  organizationId: string,
  policyVersion: string,
  repositoryCompliances: RepositoryCompliance[],
): OrganizationCompliance {
  const allResults = repositoryCompliances.flatMap((r) => r.results);
  const totalRepos = repositoryCompliances.length;
  const compliantRepos = repositoryCompliances.filter((r) => r.summary.failed === 0).length;

  const totalViolations = allResults.filter((r) => !r.passed && r.severity === "error").length;

  const totalExceptions = allResults.filter((r) => r.exception).length;

  // Simple trend calculation
  const complianceRate = totalRepos > 0 ? compliantRepos / totalRepos : 1;

  return OrganizationComplianceSchema.parse({
    organizationId,
    evaluatedAt: new Date().toISOString(),
    policyVersion,
    repositories: repositoryCompliances,
    summary: {
      totalRepositories: totalRepos,
      compliantRepositories: compliantRepos,
      nonCompliantRepositories: totalRepos - compliantRepos,
      totalRules: new Set(allResults.map((r) => r.ruleId)).size,
      totalViolations,
      totalExceptions,
    },
    trends: {
      complianceRate,
      violationTrend:
        complianceRate > 0.8 ? "improving" : complianceRate > 0.5 ? "stable" : "degrading",
      exceptionTrend: totalExceptions > 10 ? "increasing" : "stable",
    },
  });
}

/**
 * Create default governance rules
 */
export function createDefaultGovernanceRules(): DependencyGovernanceRule[] {
  return [
    {
      id: "gov:deny-known-malicious",
      type: "deny",
      pattern: "*",
      reason: "Known malicious package patterns",
      severity: "error",
      scope: "organization",
    },
    {
      id: "gov:warn-deprecated",
      type: "warn",
      pattern: "*",
      reason: "Package is deprecated",
      severity: "warning",
      scope: "organization",
    },
  ];
}

/**
 * Create default license policy
 */
export function createDefaultLicensePolicy(): LicensePolicy {
  return LicensePolicySchema.parse({
    allowed: ["MIT", "Apache-2.0", "BSD-3-Clause", "BSD-2-Clause", "ISC", "Unlicense"],
    denied: ["GPL-3.0-only", "AGPL-3.0-only"],
    requireApproval: ["LGPL-3.0", "MPL-2.0", "EPL-2.0"],
    exceptions: [],
  });
}

/**
 * Create default security policy
 */
export function createDefaultSecurityPolicy(): SecurityPolicy {
  return SecurityPolicySchema.parse({
    maxSeverity: "high",
    allowedVulnerabilities: [],
    requireFixedVersion: true,
    blockMalicious: true,
  });
}
