import { describe, expect, it } from "vitest";
import type { FileClassification, ImportStatement } from "./contracts";
import {
  classifyFile,
  createEmptyClassification,
  extractPackageReferences,
  findTestRelationships,
  isTestFile,
} from "./file-classification";

describe("file-classification", () => {
  describe("classifyFile", () => {
    it("should classify test files", () => {
      expect(classifyFile("src/utils.test.ts", "typescript")).toBe("test");
      expect(classifyFile("src/utils.spec.ts", "typescript")).toBe("test");
      expect(classifyFile("test/unit.ts", "typescript")).toBe("test");
      expect(classifyFile("src/tests/integration.ts", "typescript")).toBe("test");
      expect(classifyFile("src/__tests__/helper.ts", "typescript")).toBe("test");
      expect(classifyFile("component_test.tsx", "typescript")).toBe("test");
      expect(classifyFile("component_spec.jsx", "javascript")).toBe("test");
    });

    it("should classify config files", () => {
      expect(classifyFile("package.json", "json")).toBe("config");
      expect(classifyFile("tsconfig.json", "json")).toBe("config");
      expect(classifyFile("vite.config.ts", "typescript")).toBe("config");
      expect(classifyFile(".eslintrc.js", "javascript")).toBe("config");
      expect(classifyFile("prettier.config.js", "javascript")).toBe("config");
      expect(classifyFile("jest.config.ts", "typescript")).toBe("config");
      expect(classifyFile("webpack.config.js", "javascript")).toBe("config");
      expect(classifyFile(".prettierrc", "json")).toBe("config");
      expect(classifyFile("babel.config.js", "javascript")).toBe("config");
    });

    it("should classify source files", () => {
      expect(classifyFile("src/index.ts", "typescript")).toBe("source");
      expect(classifyFile("src/app.tsx", "typescript")).toBe("source");
      expect(classifyFile("lib/utils.js", "javascript")).toBe("source");
      expect(classifyFile("main.py", "python")).toBe("source");
      expect(classifyFile("main.rs", "rust")).toBe("source");
      expect(classifyFile("main.go", "go")).toBe("source");
    });

    it("should classify documentation files", () => {
      expect(classifyFile("README.md", "markdown")).toBe("documentation");
      expect(classifyFile("docs/guide.txt", "text")).toBe("documentation");
      expect(classifyFile("CHANGELOG.rst", "restructuredtext")).toBe("documentation");
    });

    it("should classify asset files", () => {
      expect(classifyFile("assets/logo.png", "unknown")).toBe("asset");
      expect(classifyFile("images/photo.jpg", "unknown")).toBe("asset");
      expect(classifyFile("fonts/icon.svg", "unknown")).toBe("asset");
      expect(classifyFile("styles/fonts.woff2", "unknown")).toBe("asset");
    });

    it("should return unknown for unrecognized files", () => {
      expect(classifyFile("random.xyz", "unknown")).toBe("unknown");
      expect(classifyFile("data.bin", "unknown")).toBe("unknown");
    });

    it("should handle Windows paths", () => {
      expect(classifyFile("src\\utils.test.ts", "typescript")).toBe("test");
      expect(classifyFile("src\\components\\Button.tsx", "typescript")).toBe("source");
    });
  });

  describe("isTestFile", () => {
    it("should return true for test files", () => {
      expect(isTestFile("src/utils.test.ts")).toBe(true);
      expect(isTestFile("src/utils.spec.ts")).toBe(true);
      expect(isTestFile("test/unit.ts")).toBe(true);
      expect(isTestFile("src/tests/integration.ts")).toBe(true);
      expect(isTestFile("src/__tests__/helper.ts")).toBe(true);
      expect(isTestFile("component_test.tsx")).toBe(true);
    });

    it("should return false for non-test files", () => {
      expect(isTestFile("src/index.ts")).toBe(false);
      expect(isTestFile("src/app.tsx")).toBe(false);
      expect(isTestFile("package.json")).toBe(false);
      expect(isTestFile("README.md")).toBe(false);
    });
  });

  describe("extractPackageReferences", () => {
    const mockIsDevDependency = (pkg: string) => pkg.startsWith("@types/") || pkg === "typescript";

    it("should extract package references from imports", () => {
      const imports: ImportStatement[] = [
        { source: "lodash", line: 1, isTypeOnly: false, isSideEffect: false },
        { source: "@types/node", line: 2, isTypeOnly: true, isSideEffect: false },
        { source: "react", line: 3, isTypeOnly: false, isSideEffect: false },
      ];

      const refs = extractPackageReferences(imports, "src/index.ts", mockIsDevDependency);

      expect(refs.length).toBe(3);
      expect(refs[0]).toEqual({
        packageName: "lodash",
        importPath: "lodash",
        filePath: "src/index.ts",
        line: 1,
        isDevDependency: false,
        isTypeOnly: false,
      });
      expect(refs[1].isDevDependency).toBe(true);
      expect(refs[1].isTypeOnly).toBe(true);
    });

    it("should skip side effect imports", () => {
      const imports: ImportStatement[] = [
        { source: "lodash", line: 1, isTypeOnly: false, isSideEffect: false },
        { source: "polyfill", line: 2, isTypeOnly: false, isSideEffect: true },
      ];

      const refs = extractPackageReferences(imports, "src/index.ts", mockIsDevDependency);
      expect(refs.length).toBe(1);
      expect(refs[0].packageName).toBe("lodash");
    });

    it("should skip relative imports", () => {
      const imports: ImportStatement[] = [
        { source: "./utils", line: 1, isTypeOnly: false, isSideEffect: false },
        { source: "../helpers", line: 2, isTypeOnly: false, isSideEffect: false },
        { source: "/absolute/path", line: 3, isTypeOnly: false, isSideEffect: false },
        { source: "lodash", line: 4, isTypeOnly: false, isSideEffect: false },
      ];

      const refs = extractPackageReferences(imports, "src/index.ts", mockIsDevDependency);
      expect(refs.length).toBe(1);
      expect(refs[0].packageName).toBe("lodash");
    });

    it("should resolve scoped package names", () => {
      const imports: ImportStatement[] = [
        { source: "@scope/package", line: 1, isTypeOnly: false, isSideEffect: false },
        { source: "@scope/package/subpath", line: 2, isTypeOnly: false, isSideEffect: false },
      ];

      const refs = extractPackageReferences(imports, "src/index.ts", mockIsDevDependency);
      expect(refs[0].packageName).toBe("@scope/package");
      expect(refs[1].packageName).toBe("@scope/package");
    });
  });

  describe("findTestRelationships", () => {
    const createMockClassification = (
      filePath: string,
      imports: string[] = [],
      fileType: "source" | "test" = "source",
    ): FileClassification => ({
      filePath,
      language: "typescript",
      fileType,
      isTestFile: fileType === "test",
      isConfigFile: false,
      imports: imports.map((source, i) => ({
        source,
        line: i + 1,
        isTypeOnly: false,
        isSideEffect: false,
      })),
      exports: [],
      symbols: [],
      packageReferences: [],
      testRelationships: [],
    });

    it("should find direct naming convention relationships", () => {
      const allFiles = new Map<string, FileClassification>([
        ["src/utils", createMockClassification("src/utils")],
        ["src/utils.test.ts", createMockClassification("src/utils.test.ts", ["lodash"], "test")],
      ]);

      const relationships = findTestRelationships("src/utils.test.ts", allFiles);
      expect(relationships.length).toBe(1);
      expect(relationships[0].sourceFile).toBe("src/utils");
      expect(relationships[0].relationshipType).toBe("naming-convention");
      expect(relationships[0].confidence).toBe(0.9);
    });

    it("should find shared imports relationships", () => {
      const allFiles = new Map<string, FileClassification>([
        ["src/utils", createMockClassification("src/utils", ["lodash", "fs", "path", "os"])],
        ["src/helper", createMockClassification("src/helper", ["lodash", "path", "os"])],
        [
          "src/utils.test.ts",
          createMockClassification(
            "src/utils.test.ts",
            ["lodash", "fs", "path", "os", "jest"],
            "test",
          ),
        ],
      ]);

      const relationships = findTestRelationships("src/utils.test.ts", allFiles);
      expect(relationships.length).toBe(2);
      const utilsRel = relationships.find((r) => r.sourceFile === "src/utils");
      expect(utilsRel).toBeDefined();
      // naming-convention takes precedence with higher confidence
      expect(utilsRel?.relationshipType).toBe("naming-convention");
      const helperRel = relationships.find((r) => r.sourceFile === "src/helper");
      expect(helperRel).toBeDefined();
      expect(helperRel?.relationshipType).toBe("shared-imports");
    });

    it("should find direct import relationships", () => {
      const allFiles = new Map<string, FileClassification>([
        ["src/utils.ts", createMockClassification("src/utils.ts", ["lodash"])],
        ["src/helper.ts", createMockClassification("src/helper.ts", ["lodash"])],
        ["src/utils.test.ts", createMockClassification("src/utils.test.ts", ["src/utils"], "test")],
      ]);

      const relationships = findTestRelationships("src/utils.test.ts", allFiles);
      expect(relationships.length).toBeGreaterThan(0);
      const utilsRel = relationships.find((r) => r.sourceFile === "src/utils.ts");
      expect(utilsRel).toBeDefined();
      expect(utilsRel?.relationshipType).toBe("direct");
      expect(utilsRel?.confidence).toBeGreaterThanOrEqual(0.8);
    });

    it("should return empty for non-existent test file", () => {
      const allFiles = new Map<string, FileClassification>([
        ["src/utils.ts", createMockClassification("src/utils.ts")],
      ]);

      const relationships = findTestRelationships("src/nonexistent.test.ts", allFiles);
      expect(relationships.length).toBe(0);
    });

    it("should sort by confidence descending", () => {
      const allFiles = new Map<string, FileClassification>([
        ["src/a.ts", createMockClassification("src/a.ts", ["lodash"])],
        ["src/b.ts", createMockClassification("src/b.ts", ["lodash", "fs", "path", "os"])],
        [
          "src/test.test.ts",
          createMockClassification(
            "src/test.test.ts",
            ["lodash", "fs", "path", "os", "util"],
            "test",
          ),
        ],
      ]);

      const relationships = findTestRelationships("src/test.test.ts", allFiles);
      for (let i = 1; i < relationships.length; i++) {
        expect(relationships[i - 1].confidence).toBeGreaterThanOrEqual(relationships[i].confidence);
      }
    });
  });

  describe("createEmptyClassification", () => {
    it("should create classification with correct defaults", () => {
      const classification = createEmptyClassification("src/index.ts", "typescript");

      expect(classification.filePath).toBe("src/index.ts");
      expect(classification.language).toBe("typescript");
      expect(classification.fileType).toBe("source");
      expect(classification.isTestFile).toBe(false);
      expect(classification.isConfigFile).toBe(false);
      expect(classification.imports).toEqual([]);
      expect(classification.exports).toEqual([]);
      expect(classification.symbols).toEqual([]);
      expect(classification.packageReferences).toEqual([]);
      expect(classification.testRelationships).toEqual([]);
    });

    it("should mark test files correctly", () => {
      const classification = createEmptyClassification("src/utils.test.ts", "typescript");
      expect(classification.isTestFile).toBe(true);
      expect(classification.fileType).toBe("test");
    });

    it("should mark config files correctly", () => {
      const classification = createEmptyClassification("package.json", "json");
      expect(classification.isConfigFile).toBe(true);
      expect(classification.fileType).toBe("config");
    });
  });
});
