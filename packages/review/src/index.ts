import {
  reviewCodeImpact,
  reviewCompatibility,
  reviewRegression,
  reviewSecurity,
} from "./compatibility-review";
import {
  createInlineComments,
  deduplicateFindings,
  mapFindingsToDiffPositions,
} from "./deduplication";
import {
  reviewDependencies,
  reviewLockfileChanges,
  reviewManifestChanges,
} from "./dependency-review";
import { createReviewResult } from "./pr-summary";
import type { ReviewConfig, ReviewContext, ReviewFinding, ReviewResult } from "./types";
import { defaultReviewConfig } from "./types";

export interface ReviewEngineOptions {
  config?: Partial<ReviewConfig>;
  onProgress?: (stage: string, progress: number) => void;
}

export async function runReview(
  context: ReviewContext,
  options: ReviewEngineOptions = {},
): Promise<ReviewResult> {
  const config = { ...defaultReviewConfig, ...options.config };
  const allFindings: ReviewFinding[] = [];

  const reviewConfig = {
    enabled: config.enabledCategories.length > 0,
    maxFindings: config.maxFindingsPerCategory,
  };

  const securityConfig = {
    enabled: config.enabledCategories.includes("security"),
    maxFindings: config.maxFindingsPerCategory,
    severityThreshold: config.severityThreshold === "info" ? "low" : config.severityThreshold,
  };

  const regressionConfig = {
    enabled: config.enabledCategories.includes("regression"),
    maxFindings: config.maxFindingsPerCategory,
    confidenceThreshold: 0.7,
  };

  const codeImpactConfig = {
    enabled:
      config.enabledCategories.includes("compatibility") ||
      config.enabledCategories.includes("regression"),
    maxFindings: config.maxFindingsPerCategory,
  };

  // Extract breaking changes from packageImpacts
  const breakingChanges: Array<{
    symbol: { name: string; filePath: string };
    changeType: string;
    severity: string;
  }> =
    context.codeImpactAnalysis?.packageImpacts.flatMap(
      (pi: {
        breakingChanges: Array<{
          symbol: { name: string; filePath: string };
          changeType: string;
          severity: string;
        }>;
      }) => pi.breakingChanges,
    ) || [];
  const testImpacts: Array<{ testFile: string; riskLevel: string; affectedSourceFiles: string[] }> =
    context.codeImpactAnalysis?.testImpacts || [];

  const stages = [
    { name: "dependency", fn: () => reviewDependencies(context, reviewConfig) },
    { name: "manifest", fn: () => reviewManifestChanges(context, reviewConfig) },
    { name: "lockfile", fn: () => reviewLockfileChanges(context, reviewConfig) },
    { name: "compatibility", fn: () => reviewCompatibility([], reviewConfig) },
    { name: "security", fn: () => reviewSecurity([], securityConfig) },
    { name: "regression", fn: () => reviewRegression([], context, regressionConfig) },
    {
      name: "code-impact",
      fn: () =>
        reviewCodeImpact(
          context.codeImpactAnalysis
            ? {
                breakingChanges: breakingChanges.map((bc) => ({
                  symbol: bc.symbol.name,
                  filePath: bc.symbol.filePath,
                  changeType: bc.changeType,
                  severity: bc.severity,
                })),
                testImpacts: testImpacts.map((ti) => ({
                  testFile: ti.testFile,
                  riskLevel: ti.riskLevel,
                  impactedSourceFiles: ti.affectedSourceFiles,
                })),
              }
            : { breakingChanges: [], testImpacts: [] },
          context,
          codeImpactConfig,
        ),
    },
  ];

  let completed = 0;
  for (const stage of stages) {
    options.onProgress?.(stage.name, (completed / stages.length) * 100);
    try {
      const findings = await Promise.resolve(stage.fn());
      allFindings.push(...findings);
    } catch (error) {
      console.error(`Error in ${stage.name} review:`, error);
    }
    completed++;
    options.onProgress?.(stage.name, (completed / stages.length) * 100);
  }

  const deduplicated = deduplicateFindings(allFindings);
  const diffPositions = mapFindingsToDiffPositions(deduplicated, context.diffEntries);
  const inlineComments = createInlineComments(deduplicated, diffPositions);
  const result = createReviewResult(context, deduplicated, inlineComments, config);

  options.onProgress?.("complete", 100);

  return result;
}

export {
  reviewCodeImpact,
  reviewCompatibility,
  reviewRegression,
  reviewSecurity,
} from "./compatibility-review";
export {
  createInlineComments,
  deduplicateFindings,
  mapFindingsToDiffPositions,
} from "./deduplication";
export {
  reviewDependencies,
  reviewLockfileChanges,
  reviewManifestChanges,
} from "./dependency-review";
export {
  createReviewResult,
  formatPRSummaryJSON,
  formatPRSummaryMarkdown,
  generatePRSummary,
} from "./pr-summary";
export type {
  DependencyChange,
  ReviewCategory,
  ReviewConfig,
  ReviewContext,
  ReviewFinding,
  ReviewResult,
  ReviewSeverity,
} from "./types";
export { defaultReviewConfig } from "./types";
