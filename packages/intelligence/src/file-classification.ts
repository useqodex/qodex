import type {
  FileClassification,
  FileType,
  ImportStatement,
  Language,
  PackageReference,
  TestRelationship,
} from "./types";

const TEST_PATTERNS = [
  /\.test\.(ts|tsx|js|jsx)$/,
  /\.spec\.(ts|tsx|js|jsx)$/,
  /^test\//,
  /\/tests?\//,
  /\/__tests__\//,
  /_test\.(ts|tsx|js|jsx)$/,
  /_spec\.(ts|tsx|js|jsx)$/,
];

const CONFIG_PATTERNS = [
  /^package\.json$/,
  /^tsconfig\.json$/,
  /\.config\.(ts|js)$/,
  /^\.eslintrc/,
  /^prettier\.config/,
  /^jest\.config/,
  /^vitest\.config/,
  /^webpack\.config/,
  /^vite\.config/,
  /^babel\.config/,
  /^\.prettierrc/,
  /^\.babelrc/,
  /^karma\.config/,
  /^cypress\.config/,
  /^playwright\.config/,
];

const SOURCE_EXTENSIONS = new Set([
  "ts",
  "tsx",
  "js",
  "jsx",
  "py",
  "rs",
  "go",
  "java",
  "cpp",
  "cc",
  "cxx",
  "c",
  "h",
  "hpp",
]);

export function classifyFile(filePath: string, _language: Language): FileType {
  const normalized = filePath.replace(/\\/g, "/");

  for (const pattern of TEST_PATTERNS) {
    if (pattern.test(normalized)) return "test";
  }

  for (const pattern of CONFIG_PATTERNS) {
    if (pattern.test(normalized)) return "config";
  }

  const ext = filePath.split(".").pop()?.toLowerCase();
  if (ext && SOURCE_EXTENSIONS.has(ext)) return "source";

  if (/\.(md|txt|rst|adoc)$/i.test(filePath)) return "documentation";
  if (/\.(png|jpg|jpeg|gif|svg|ico|woff|woff2|ttf|eot)$/i.test(filePath)) return "asset";

  return "unknown";
}

export function isTestFile(filePath: string): boolean {
  const normalized = filePath.replace(/\\/g, "/");
  for (const pattern of TEST_PATTERNS) {
    if (pattern.test(normalized)) return true;
  }
  return false;
}

export function extractPackageReferences(
  imports: ImportStatement[],
  filePath: string,
  isDevDependency: (pkg: string) => boolean,
): PackageReference[] {
  const references: PackageReference[] = [];

  for (const imp of imports) {
    if (imp.isSideEffect) continue;

    const pkgName = resolvePackageName(imp.source);
    if (!pkgName) continue;

    references.push({
      packageName: pkgName,
      importPath: imp.source,
      filePath,
      line: imp.line,
      isDevDependency: isDevDependency(pkgName),
      isTypeOnly: imp.isTypeOnly,
    });
  }

  return references;
}

function resolvePackageName(source: string): string | null {
  if (source.startsWith(".") || source.startsWith("/")) return null;
  if (source.startsWith("@")) {
    const parts = source.split("/");
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : source;
  }
  const parts = source.split("/");
  return parts[0] || null;
}

export function findTestRelationships(
  testFile: string,
  allFiles: Map<string, FileClassification>,
): TestRelationship[] {
  const relationships: TestRelationship[] = [];
  const testClassification = allFiles.get(testFile);
  if (!testClassification) return relationships;

  const testImports = new Set(testClassification.imports.map((i) => i.source));
  const testName = testFile.replace(/\.(test|spec)\.(ts|tsx|js|jsx)$/, "");

  for (const [sourcePath, classification] of allFiles) {
    if (sourcePath === testFile) continue;
    if (classification.fileType !== "source") continue;

    let confidence = 0;
    let type: TestRelationship["relationshipType"] = "indirect";

    if (sourcePath === testName || sourcePath === testName.replace("/src/", "/")) {
      confidence = 0.9;
      type = "naming-convention";
    }

    const sourceImports = new Set(classification.imports.map((i) => i.source));
    const sharedImports = [...testImports].filter((i) => sourceImports.has(i)).length;
    if (sharedImports > 0) {
      const importConfidence = Math.min(sharedImports * 0.15, 0.7);
      if (importConfidence > confidence) {
        confidence = importConfidence;
        type = "shared-imports";
      }
    }

    if (
      testClassification.imports.some((imp) =>
        sourcePath.includes(resolvePackageName(imp.source) || ""),
      )
    ) {
      confidence = Math.max(confidence, 0.8);
      type = "direct";
    }

    if (confidence > 0.3) {
      relationships.push({
        testFile,
        sourceFile: sourcePath,
        confidence,
        relationshipType: type,
      });
    }
  }

  return relationships.sort((a, b) => b.confidence - a.confidence);
}

export function createEmptyClassification(
  filePath: string,
  language: Language,
): FileClassification {
  return {
    filePath,
    language,
    fileType: classifyFile(filePath, language),
    isTestFile: isTestFile(filePath),
    isConfigFile: classifyFile(filePath, language) === "config",
    imports: [],
    exports: [],
    symbols: [],
    packageReferences: [],
    testRelationships: [],
  };
}
