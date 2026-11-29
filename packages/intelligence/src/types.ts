import type { PackageIdentity, RepositorySnapshot } from "@qodex/domain";

export type Language = "typescript" | "javascript" | "python" | "rust" | "go" | "java" | "unknown";

export type FileType = "source" | "test" | "config" | "documentation" | "asset" | "unknown";

export type SymbolKind =
  | "function"
  | "method"
  | "class"
  | "interface"
  | "type"
  | "variable"
  | "constant"
  | "enum"
  | "module"
  | "namespace"
  | "property"
  | "parameter";

export interface CodeSymbol {
  name: string;
  kind: SymbolKind;
  filePath: string;
  startLine: number;
  endLine: number;
  signature?: string;
  isExported: boolean;
  isDefaultExport: boolean;
  parentSymbol?: string;
  language: Language;
}

export interface ImportStatement {
  source: string;
  specifiers: ImportSpecifier[];
  filePath: string;
  line: number;
  isTypeOnly: boolean;
  isSideEffect: boolean;
}

export interface ImportSpecifier {
  imported: string;
  local: string;
  isDefault: boolean;
  isNamespace: boolean;
}

export interface FileClassification {
  filePath: string;
  language: Language;
  fileType: FileType;
  isTestFile: boolean;
  isConfigFile: boolean;
  imports: ImportStatement[];
  exports: CodeSymbol[];
  symbols: CodeSymbol[];
  packageReferences: PackageReference[];
  testRelationships: TestRelationship[];
}

export interface PackageReference {
  packageName: string;
  importPath: string;
  filePath: string;
  line: number;
  isDevDependency: boolean;
  isTypeOnly: boolean;
}

export interface TestRelationship {
  testFile: string;
  sourceFile: string;
  confidence: number;
  relationshipType: "direct" | "indirect" | "shared-imports" | "naming-convention";
}

export interface GitDiffEntry {
  filePath: string;
  oldFilePath?: string;
  changeType: "added" | "modified" | "deleted" | "renamed";
  hunks: DiffHunk[];
  language: Language;
}

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  lines: DiffLine[];
}

export interface DiffLine {
  type: "context" | "added" | "removed";
  content: string;
  oldLineNumber?: number;
  newLineNumber?: number;
}

export interface AffectedSymbol {
  symbol: CodeSymbol;
  changeType: "added" | "modified" | "deleted";
  affectedLines: number[];
  impact: "breaking" | "non-breaking" | "unknown";
  relatedTests: string[];
}

export interface CodeImpactAnalysis {
  analysisId: string;
  repositorySnapshot: RepositorySnapshot;
  baseCommit: string;
  headCommit: string;
  changedFiles: FileClassification[];
  affectedSymbols: AffectedSymbol[];
  packageImpacts: PackageImpact[];
  testImpacts: TestImpact[];
  summary: {
    totalFilesChanged: number;
    sourceFilesChanged: number;
    testFilesChanged: number;
    configFilesChanged: number;
    symbolsAffected: number;
    packagesAffected: number;
    testsAffected: number;
  };
  createdAt: string;
}

export interface PackageImpact {
  packageIdentity: PackageIdentity;
  affectedFiles: string[];
  affectedSymbols: CodeSymbol[];
  impactLevel: "high" | "medium" | "low";
  breakingChanges: BreakingChange[];
}

export interface BreakingChange {
  symbol: CodeSymbol;
  changeType: "removed" | "signature-changed" | "type-changed" | "behavior-changed";
  description: string;
  severity: "critical" | "high" | "medium" | "low";
}

export interface TestImpact {
  testFile: string;
  affectedSourceFiles: string[];
  affectedSymbols: CodeSymbol[];
  riskLevel: "high" | "medium" | "low";
  recommendedAction: "run" | "update" | "investigate";
}

export interface LanguageAdapter {
  language: Language;
  parseFile(filePath: string, content: string): Promise<FileClassification>;
  extractSymbols(filePath: string, content: string): Promise<CodeSymbol[]>;
  extractImports(filePath: string, content: string): Promise<ImportStatement[]>;
  classifyFile(filePath: string): FileType;
  isTestFile(filePath: string): boolean;
  getTestRelationships(
    filePath: string,
    allFiles: Map<string, FileClassification>,
  ): TestRelationship[];
}

export interface CodeIntelligenceConfig {
  enabledLanguages: Language[];
  testFilePatterns: string[];
  configFilePatterns: string[];
  ignorePatterns: string[];
  maxFileSize: number;
  parallelism: number;
}

export const defaultCodeIntelligenceConfig: CodeIntelligenceConfig = {
  enabledLanguages: ["typescript", "javascript", "python", "rust", "go", "java"],
  testFilePatterns: [
    "**/*.test.ts",
    "**/*.test.tsx",
    "**/*.spec.ts",
    "**/*.spec.tsx",
    "**/test/**/*.ts",
    "**/tests/**/*.ts",
    "**/__tests__/**/*.ts",
  ],
  configFilePatterns: [
    "package.json",
    "tsconfig.json",
    "*.config.ts",
    "*.config.js",
    ".eslintrc*",
    "prettier.config.*",
    "jest.config.*",
    "vitest.config.*",
    "webpack.config.*",
    "vite.config.*",
  ],
  ignorePatterns: [
    "node_modules/**",
    "dist/**",
    "build/**",
    ".git/**",
    "*.min.js",
    "*.d.ts",
    "coverage/**",
    ".next/**",
  ],
  maxFileSize: 1024 * 1024,
  parallelism: 4,
};
