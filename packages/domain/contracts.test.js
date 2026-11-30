import { describe, expect, it } from "vitest";
import { contractSchemaVersions, domainSchemaVersion, validateAnalysisResult, validateCiFinding, validateDependencyRecord, validateEvidenceRecord, validatePackageIdentity, validatePolicyDecision, validateReleaseMetadata, validateReviewFinding, validateRiskFinding, validateUpdateCandidate, validateUpdatePlan, validateUpdateResult, } from "./src/index";
import { fromJson, toJson } from "./src/serialize";
const baseIdentity = {
    ecosystem: "npm",
    registry: "https://registry.npmjs.org",
    namespace: undefined,
    name: "lodash",
    source: "registry",
    canonicalId: "npm:lodash",
};
const baseSnapshot = {
    path: "/repo",
    digest: "sha256:abcdef",
    capturedAt: "2026-01-01T00:00:00Z",
};
describe("domain contracts", () => {
    it("exposes schema versions", () => {
        expect(domainSchemaVersion).toBe("1.0.0");
        expect(contractSchemaVersions.packageIdentity).toBe("1.0.0");
        expect(contractSchemaVersions.analysisResult).toBe("1.0.0");
    });
    it("validates a valid package identity", () => {
        const result = validatePackageIdentity(baseIdentity);
        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([]);
    });
    it("rejects a package identity with missing name", () => {
        const result = validatePackageIdentity({ ...baseIdentity, name: "" });
        expect(result.valid).toBe(false);
        expect(result.errors.length).toBeGreaterThan(0);
    });
    it("validates a valid dependency record", () => {
        const record = {
            identity: baseIdentity,
            currentVersion: "4.17.21",
            requestedRange: "^4.17.0",
            resolvedVersion: "4.17.21",
            dependencyType: "direct",
            direct: true,
            workspace: false,
            sourceManifest: "package.json",
            sourceLockfile: "package-lock.json",
        };
        const result = validateDependencyRecord(record);
        expect(result.valid).toBe(true);
        expect(result.errors).toEqual([]);
    });
    it("rejects a dependency record with an invalid dependency type", () => {
        const record = {
            identity: baseIdentity,
            currentVersion: "4.17.21",
            requestedRange: "^4.17.0",
            resolvedVersion: undefined,
            dependencyType: "unknown",
            direct: true,
            workspace: false,
            sourceManifest: "package.json",
            sourceLockfile: undefined,
        };
        const result = validateDependencyRecord(record);
        expect(result.valid).toBe(false);
    });
    it("validates a valid update candidate", () => {
        const candidate = {
            packageIdentity: baseIdentity,
            currentVersion: "4.17.21",
            targetVersion: "4.17.22",
            updateType: "patch",
            releaseChannel: "stable",
            registrySource: "https://registry.npmjs.org",
            releaseMetadata: { version: "4.17.22" },
            eligibility: "eligible",
            exclusionReasons: [],
        };
        const result = validateUpdateCandidate(candidate);
        expect(result.valid).toBe(true);
    });
    it("validates a valid evidence record", () => {
        const evidence = {
            evidenceId: "ev-1",
            evidenceType: "advisory",
            source: "OSV",
            sourceReference: "GHSA-xxxx",
            repositorySnapshot: "sha256:abcdef",
            observedAt: "2026-01-01T00:00:00Z",
            contentDigest: "sha256:digest",
            excerpt: undefined,
            metadata: {},
        };
        const result = validateEvidenceRecord(evidence);
        expect(result.valid).toBe(true);
    });
    it("validates a valid risk finding", () => {
        const finding = {
            findingId: "rf-1",
            category: "security",
            severity: "high",
            score: 75,
            confidence: "confirmed",
            packageIdentity: baseIdentity,
            evidence: [],
            sources: ["OSV"],
            affectedFiles: ["package.json"],
            recommendation: "Update to 4.17.22",
            ruleId: "qodex/risk/security-advisory",
        };
        const result = validateRiskFinding(finding);
        expect(result.valid).toBe(true);
    });
    it("rejects a risk finding with a score out of range", () => {
        const finding = {
            findingId: "rf-1",
            category: "security",
            severity: "high",
            score: 150,
            confidence: "confirmed",
            packageIdentity: baseIdentity,
            evidence: [],
            sources: [],
            affectedFiles: [],
            recommendation: "Update",
            ruleId: "qodex/risk/1",
        };
        const result = validateRiskFinding(finding);
        expect(result.valid).toBe(false);
    });
    it("validates a valid CI finding", () => {
        const finding = {
            findingId: "ci-1",
            fingerprint: "fp-1",
            classification: "confirmed_regression",
            failedTest: "test/foo.test.ts",
            failureType: "test",
            affectedPackage: undefined,
            relatedCommit: undefined,
            evidence: [],
            confidence: "confirmed",
        };
        const result = validateCiFinding(finding);
        expect(result.valid).toBe(true);
    });
    it("validates a valid review finding", () => {
        const finding = {
            findingId: "rv-1",
            title: "Major version bump",
            description: "lodash moves from 4.x to 5.x",
            category: "compatibility",
            severity: "high",
            confidence: "medium_confidence",
            filePath: "package.json",
            line: 5,
            evidence: [],
            recommendation: "Review breaking changes",
            relatedFindingIds: [],
        };
        const result = validateReviewFinding(finding);
        expect(result.valid).toBe(true);
    });
    it("validates a valid policy decision", () => {
        const decision = {
            decision: "WARN",
            reasonCodes: ["risk-score-high"],
            findingIds: ["rf-1"],
            policyIds: ["pol-1"],
            engineVersion: "0.1.0",
            generatedAt: "2026-01-01T00:00:00Z",
        };
        const result = validatePolicyDecision(decision);
        expect(result.valid).toBe(true);
    });
    it("validates a valid update plan", () => {
        const plan = {
            planId: "plan-1",
            schemaVersion: "1.0.0",
            engineVersion: "0.1.0",
            repositorySnapshot: baseSnapshot,
            policyVersion: undefined,
            generatedAt: "2026-01-01T00:00:00Z",
            updates: [],
            groups: [],
            conflicts: [],
            exclusions: [],
            warnings: [],
            validationRequirements: [],
        };
        const result = validateUpdatePlan(plan);
        expect(result.valid).toBe(true);
    });
    it("validates a valid update result", () => {
        const result = validateUpdateResult({
            planId: "plan-1",
            success: true,
            appliedUpdates: [],
            failedUpdates: [],
            lockfileRegenerated: true,
            validationPassed: true,
            error: undefined,
            executedAt: "2026-01-01T00:00:00Z",
        });
        expect(result.valid).toBe(true);
    });
    it("validates release metadata", () => {
        const result = validateReleaseMetadata({ version: "4.17.22" });
        expect(result.valid).toBe(true);
        const empty = validateReleaseMetadata({});
        expect(empty.valid).toBe(false);
    });
    it("validates a full analysis result", () => {
        const result = validateAnalysisResult({
            schemaVersion: "1.0.0",
            engineVersion: "0.1.0",
            repositorySnapshot: baseSnapshot,
            configurationDigest: "sha256:cfg",
            analysisTimestamp: "2026-01-01T00:00:00Z",
            dependencySummary: {
                totalPackages: 10,
                directPackages: 4,
                outdatedPackages: 2,
                vulnerablePackages: 1,
            },
            updatePlan: undefined,
            riskFindings: [],
            ciFindings: [],
            reviewFindings: [],
            policyDecision: undefined,
            warnings: [],
            errors: [],
            metadata: {},
        });
        expect(result.valid).toBe(true);
    });
});
describe("serialization", () => {
    it("round-trips a package identity through JSON", () => {
        const json = toJson(baseIdentity);
        const parsed = fromJson(json, validatePackageIdentity);
        expect(parsed.errors).toEqual([]);
        expect(parsed.data).toEqual(baseIdentity);
    });
    it("reports invalid JSON", () => {
        const parsed = fromJson("not json", validatePackageIdentity);
        expect(parsed.data).toBeUndefined();
        expect(parsed.errors.length).toBeGreaterThan(0);
    });
});
//# sourceMappingURL=contracts.test.js.map