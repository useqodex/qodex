import type { PackageIdentity, RepositorySnapshot } from "@qodex/domain";
import type {
  BreakingChange,
  CodeImpactAnalysis,
  CodeIntelligenceConfig,
  CodeSymbol,
  FileClassification,
  GitDiffEntry,
  PackageImpact,
  TestImpact,
} from "./contracts";
import { defaultCodeIntelligenceConfig } from "./contracts";
import { parseFile } from "./import-parser";
import { getImpactedTestFiles, mapDiffToSymbols } from "./symbol-mapper";

export async function analyzeCodeImpact(
  diffEntries: GitDiffEntry[],
  fileContents: Map<string, string>,
  classifications: Map<string, FileClassification>,
  config: Partial<CodeIntelligenceConfig> = {},
): Promise<CodeImpactAnalysis> {
  const _mergedConfig = { ...defaultCodeIntelligenceConfig, ...config };
  const affectedPackages = new Set<string>();
  const packageImpacts = new Map<string, PackageImpact>();
  const breakingChanges: BreakingChange[] = [];
  const testImpacts: TestImpact[] = [];

  const fileSymbols = new Map<string, CodeSymbol[]>();

  for (const [filePath, content] of fileContents) {
    const language = classifications.get(filePath)?.language;
    const parsed = parseFile(filePath, content, language);
    fileSymbols.set(filePath, parsed.symbols);
    for (const pkg of parsed.packageReferences) {
      affectedPackages.add(pkg.packageName);
    }
  }

  const affectedSymbols = mapDiffToSymbols(diffEntries, fileSymbols);

  for (const [filePath, symbols] of affectedSymbols) {
    const classification = classifications.get(filePath);
    if (!classification) continue;

    for (const affected of symbols) {
      const pkgName = getPackageName(filePath, classification);
      if (!pkgName) continue;

      let impact = packageImpacts.get(pkgName);
      if (!impact) {
        impact = {
          packageIdentity: {
            ecosystem: "npm",
            registry: "https://registry.npmjs.org",
            namespace: undefined,
            name: pkgName,
            source: "npm",
            canonicalId: `npm/${pkgName}`,
          } as PackageIdentity,
          affectedFiles: [],
          affectedSymbols: [],
          impactLevel: "low",
          breakingChanges: [],
        };
        packageImpacts.set(pkgName, impact);
      }

      if (!impact.affectedFiles.includes(filePath)) {
        impact.affectedFiles.push(filePath);
      }

      impact.affectedSymbols.push(affected.symbol);

      if (affected.impact === "breaking") {
        if (affected.symbol.isExported) {
          const breaking: BreakingChange = {
            symbol: affected.symbol,
            changeType: "signature-changed",
            description: `Exported ${affected.symbol.kind} "${affected.symbol.name}" modified`,
            severity: "high",
          };
          impact.breakingChanges.push(breaking);
          breakingChanges.push(breaking);
        }
      }
    }
  }

  const impactedTestFiles = getImpactedTestFiles(affectedSymbols, classifications);

  for (const testFile of impactedTestFiles) {
    const testClassification = classifications.get(testFile);
    if (!testClassification) continue;

    const relatedSourceFiles = testClassification.testRelationships
      .filter((r) => r.relationshipType === "direct" || r.relationshipType === "shared-imports")
      .map((r) => r.sourceFile);

    const hasAffectedSource = relatedSourceFiles.some((f) => affectedSymbols.has(f));

    if (hasAffectedSource) {
      const affectedSourceFiles = relatedSourceFiles.filter((f) => affectedSymbols.has(f));
      const maxConfidence = testClassification.testRelationships
        .filter((r) => relatedSourceFiles.includes(r.sourceFile))
        .reduce((max, r) => Math.max(max, r.confidence), 0);

      testImpacts.push({
        testFile,
        affectedSourceFiles,
        affectedSymbols: [],
        riskLevel: maxConfidence > 0.7 ? "high" : maxConfidence > 0.3 ? "medium" : "low",
        recommendedAction: "run",
      });
    }
  }

  for (const impact of packageImpacts.values()) {
    impact.impactLevel = calculateRiskLevel(impact);
  }

  return {
    analysisId: crypto.randomUUID(),
    repositorySnapshot: {
      path: "",
      digest: "",
      capturedAt: new Date().toISOString(),
    } as RepositorySnapshot,
    baseCommit: "",
    headCommit: "",
    changedFiles: Array.from(classifications.values()),
    affectedSymbols: Array.from(affectedSymbols.values()).flat(),
    packageImpacts: Array.from(packageImpacts.values()),
    testImpacts,
    summary: generateSummary(
      packageImpacts,
      breakingChanges,
      testImpacts,
      diffEntries,
      classifications,
    ),
    createdAt: new Date().toISOString(),
  };
}

function getPackageName(filePath: string, classification: FileClassification): string | null {
  const firstRef = classification.packageReferences[0];
  if (firstRef) {
    return firstRef.packageName;
  }
  const parts = filePath.split("/");
  if (parts.length > 1 && parts[0] === "packages") {
    return `@qodex/${parts[1]}`;
  }
  return null;
}

function calculateRiskLevel(impact: PackageImpact): "high" | "medium" | "low" {
  const breakingCount = impact.breakingChanges.length;
  const affectedCount = impact.affectedSymbols.length;

  if (breakingCount > 0 || affectedCount > 20) return "high";
  if (affectedCount > 5) return "medium";
  return "low";
}

function generateSummary(
  packageImpacts: Map<string, PackageImpact>,
  _breakingChanges: BreakingChange[],
  testImpacts: TestImpact[],
  diffEntries: GitDiffEntry[],
  classifications: Map<string, FileClassification>,
): CodeImpactAnalysis["summary"] {
  const totalFilesChanged = diffEntries.length;
  const sourceFilesChanged = diffEntries.filter((e) => {
    const c = classifications.get(e.filePath);
    return c?.fileType === "source";
  }).length;
  const testFilesChanged = diffEntries.filter((e) => {
    const c = classifications.get(e.filePath);
    return c?.fileType === "test";
  }).length;
  const configFilesChanged = diffEntries.filter((e) => {
    const c = classifications.get(e.filePath);
    return c?.fileType === "config";
  }).length;
  const symbolsAffected = Array.from(packageImpacts.values()).reduce(
    (sum, p) => sum + p.affectedSymbols.length,
    0,
  );
  const packagesAffected = packageImpacts.size;
  const testsAffected = testImpacts.length;

  return {
    totalFilesChanged,
    sourceFilesChanged,
    testFilesChanged,
    configFilesChanged,
    symbolsAffected,
    packagesAffected,
    testsAffected,
  };
}
