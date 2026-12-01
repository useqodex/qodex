import * as fs from "node:fs";
import * as path from "node:path";
import * as ts from "typescript";

const repoRoot = process.cwd();

// Directories excluded from the source policy scan.
const excludedDirs = new Set([
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".git",
  ".turbo",
  ".cache",
  "internal",
]);

// Framework-required filenames exempt from kebab-case naming.
const frameworkRequiredFiles = new Set([
  "page.tsx",
  "layout.tsx",
  "loading.tsx",
  "error.tsx",
  "not-found.tsx",
  "route.ts",
  "README.md",
  "LICENSE",
  "CHANGELOG.md",
  "CONTRIBUTING.md",
  "SECURITY.md",
  "config.example.json",
  "SKILL.md",
  "next.config.ts",
  "tsconfig.json",
  "tsconfig.base.json",
  "package.json",
  "package-lock.json",
  "biome.json",
  "turbo.json",
  "vitest.config.ts",
  ".postcssrc.json",
  "pnpm-workspace.yaml",
  ".yarnrc.yml",
  ".gitignore",
  "next-env.d.ts",
]);

// Authored JavaScript extensions that Qodex prohibits as source.
const forbiddenSourceExtensions = new Set([".js", ".jsx", ".cjs", ".mjs"]);

// Identifier naming patterns.
const camelCasePattern = /^[a-z][a-zA-Z0-9]*$/;
const pascalCasePattern = /^[A-Z][a-zA-Z0-9]*$/;
const screamingSnakePattern = /^[A-Z][A-Z0-9_]*_[A-Z0-9_]*$/;
const unusedIdentifierPattern = /^_[a-z][a-zA-Z0-9]*$/;
const wireFieldPattern =
  /^(?:\$schema|[a-z][a-z0-9]*(?:_[a-z0-9]+)+|[A-Z][A-Z0-9_]*|[A-Z][a-zA-Z0-9]*)$/;

interface Violation {
  file: string;
  rule: string;
  message: string;
  line?: number;
  column?: number;
}

const violations: Violation[] = [];

function addViolation(
  file: string,
  rule: string,
  message: string,
  line?: number,
  column?: number,
): void {
  violations.push({
    file,
    rule,
    message,
    ...(line === undefined ? {} : { line }),
    ...(column === undefined ? {} : { column }),
  });
}

function relativeFile(file: string): string {
  return path.relative(repoRoot, file);
}

function isExcludedDir(dirName: string): boolean {
  return excludedDirs.has(dirName) || dirName.startsWith(".");
}

function isFrameworkRequired(fileName: string): boolean {
  return frameworkRequiredFiles.has(fileName);
}

function isKebabCase(name: string): boolean {
  return /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name);
}

function nodeContainsJsx(node: ts.Node): boolean {
  let found = false;
  ts.forEachChild(node, function walk(child: ts.Node): void {
    if (found) {
      return;
    }
    switch (child.kind) {
      case ts.SyntaxKind.JsxElement:
      case ts.SyntaxKind.JsxSelfClosingElement:
      case ts.SyntaxKind.JsxFragment:
        found = true;
        return;
      default:
        ts.forEachChild(child, walk);
        break;
    }
  });
  return found;
}

function nameStem(fileName: string): string {
  const dotIndex = fileName.lastIndexOf(".");
  if (dotIndex <= 0) {
    return fileName;
  }
  return fileName.slice(0, dotIndex);
}

function checkFileNaming(filePath: string): void {
  const fileName = path.basename(filePath);

  if (fileName.startsWith(".") || isFrameworkRequired(fileName)) {
    return;
  }

  // Test files (e.g. contracts.test.ts) are checked without the .test suffix.
  let stem = nameStem(fileName);
  if (stem.endsWith(".test")) {
    stem = stem.slice(0, -".test".length);
  }

  if (!isKebabCase(stem)) {
    addViolation(
      filePath,
      "file-naming",
      `File name "${fileName}" is not kebab-case (stem "${stem}").`,
    );
  }
}

function isGeneratedArtifact(filePath: string): boolean {
  const fileName = path.basename(filePath);
  if (fileName.endsWith(".map")) {
    return isGeneratedArtifact(filePath.slice(0, -".map".length));
  }

  let sourceStem: string;
  if (fileName.endsWith(".d.ts")) {
    sourceStem = filePath.slice(0, -".d.ts".length);
  } else if (/\.(?:js|jsx|cjs|mjs)$/.test(fileName)) {
    sourceStem = filePath.slice(0, path.extname(filePath).length * -1);
  } else {
    return false;
  }

  return [".ts", ".tsx"].some((extension) => fs.existsSync(`${sourceStem}${extension}`));
}

function checkDirectoryNaming(dirPath: string): void {
  const dirName = path.basename(dirPath);
  if (isExcludedDir(dirName)) {
    return;
  }
  if (!isKebabCase(dirName)) {
    addViolation(dirPath, "directory-naming", `Directory name "${dirName}" is not kebab-case.`);
  }
}

function checkForbiddenExtension(filePath: string): void {
  const ext = path.extname(filePath);
  if (!forbiddenSourceExtensions.has(ext)) {
    return;
  }
  // Generated distribution artifacts under dist/ or build/ are exempt.
  const relative = relativeFile(filePath);
  const parts = relative.split(path.sep);
  if (parts.includes("dist") || parts.includes("build")) {
    return;
  }
  addViolation(
    filePath,
    "no-authored-javascript",
    `Authored JavaScript source file "${path.basename(filePath)}" is prohibited. Use TypeScript (.ts/.tsx).`,
  );
}

function reportIdentifier(
  node: ts.Node,
  sourceFile: ts.SourceFile,
  expected: "camelCase" | "PascalCase",
): void {
  const identifier = node as ts.Identifier;
  const name = identifier.text;
  if (!name) {
    return;
  }

  const lineAndChar = ts.getLineAndCharacterOfPosition(sourceFile, identifier.getStart(sourceFile));

  if (
    (camelCasePattern.test(name) ||
      unusedIdentifierPattern.test(name) ||
      name === "_" ||
      name === "__dirname" ||
      name === "__filename") &&
    expected === "camelCase"
  ) {
    return;
  }

  if (screamingSnakePattern.test(name)) {
    addViolation(
      sourceFile.fileName,
      "no-screaming-snake-case",
      `Identifier "${name}" uses prohibited SCREAMING_SNAKE_CASE naming.`,
      lineAndChar.line + 1,
      lineAndChar.character + 1,
    );
    return;
  }

  const valid =
    expected === "camelCase" ? camelCasePattern.test(name) : pascalCasePattern.test(name);
  if (!valid) {
    addViolation(
      sourceFile.fileName,
      expected === "camelCase" ? "camelCase-identifier" : "PascalCase-identifier",
      `Identifier "${name}" is not ${expected}.`,
      lineAndChar.line + 1,
      lineAndChar.character + 1,
    );
  }
}

function isPascalCaseSchema(decl: ts.VariableDeclaration): boolean {
  if (decl.name.kind !== ts.SyntaxKind.Identifier || !pascalCasePattern.test(decl.name.text)) {
    return false;
  }

  const schemaBuilders = new Set([
    "array",
    "boolean",
    "discriminatedUnion",
    "enum",
    "literal",
    "nativeEnum",
    "number",
    "object",
    "record",
    "string",
    "union",
  ]);
  if (!decl.initializer) return false;

  let containsSchemaBuilder = false;
  function visit(node: ts.Node): void {
    if (containsSchemaBuilder) return;
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.expression) &&
      node.expression.expression.text === "z" &&
      schemaBuilders.has(node.expression.name.text)
    ) {
      containsSchemaBuilder = true;
      return;
    }
    ts.forEachChild(node, visit);
  }
  visit(decl.initializer);
  return containsSchemaBuilder;
}

function visitNode(node: ts.Node, sourceFile: ts.SourceFile): void {
  switch (node.kind) {
    case ts.SyntaxKind.VariableDeclaration: {
      const decl = node as ts.VariableDeclaration;
      if (decl.name.kind === ts.SyntaxKind.Identifier) {
        const name = decl.name.text;
        const isComponent =
          pascalCasePattern.test(name) &&
          decl.initializer !== undefined &&
          nodeContainsJsx(decl.initializer);
        const isSchema = isPascalCaseSchema(decl);
        reportIdentifier(
          decl.name,
          sourceFile,
          isComponent || isSchema ? "PascalCase" : "camelCase",
        );
      }
      break;
    }
    case ts.SyntaxKind.MethodDeclaration:
    case ts.SyntaxKind.MethodSignature: {
      const method = node as ts.MethodDeclaration | ts.MethodSignature;
      if (method.name && method.name.kind === ts.SyntaxKind.Identifier) {
        reportIdentifier(method.name, sourceFile, "camelCase");
      }
      break;
    }
    case ts.SyntaxKind.FunctionDeclaration:
    case ts.SyntaxKind.FunctionExpression:
    case ts.SyntaxKind.ArrowFunction: {
      const func = node as ts.FunctionDeclaration | ts.FunctionExpression | ts.ArrowFunction;
      const isComponent = nodeContainsJsx(func);
      const expected: "camelCase" | "PascalCase" = isComponent ? "PascalCase" : "camelCase";
      if (func.name && func.name.kind === ts.SyntaxKind.Identifier) {
        reportIdentifier(func.name, sourceFile, expected);
      }
      break;
    }
    case ts.SyntaxKind.Parameter: {
      const param = node as ts.ParameterDeclaration;
      if (param.name.kind === ts.SyntaxKind.Identifier) {
        reportIdentifier(param.name, sourceFile, "camelCase");
      }
      break;
    }
    case ts.SyntaxKind.PropertyDeclaration:
    case ts.SyntaxKind.PropertySignature: {
      const prop = node as ts.PropertyDeclaration | ts.PropertySignature;
      if (prop.name && prop.name.kind === ts.SyntaxKind.Identifier) {
        if (ts.isPropertySignature(prop) && wireFieldPattern.test(prop.name.text)) {
          break;
        }
        reportIdentifier(prop.name, sourceFile, "camelCase");
      }
      break;
    }
    case ts.SyntaxKind.ClassDeclaration:
    case ts.SyntaxKind.InterfaceDeclaration:
    case ts.SyntaxKind.TypeAliasDeclaration: {
      const decl = node as ts.ClassDeclaration | ts.InterfaceDeclaration | ts.TypeAliasDeclaration;
      if (decl.name && decl.name.kind === ts.SyntaxKind.Identifier) {
        reportIdentifier(decl.name, sourceFile, "PascalCase");
      }
      break;
    }
    case ts.SyntaxKind.EnumDeclaration: {
      const enumDecl = node as ts.EnumDeclaration;
      if (enumDecl.name && enumDecl.name.kind === ts.SyntaxKind.Identifier) {
        reportIdentifier(enumDecl.name, sourceFile, "PascalCase");
      }
      break;
    }
    case ts.SyntaxKind.EnumMember: {
      const member = node as ts.EnumMember;
      if (member.name.kind === ts.SyntaxKind.Identifier) {
        reportIdentifier(member.name, sourceFile, "PascalCase");
      }
      break;
    }
    default:
      break;
  }

  ts.forEachChild(node, (child) => visitNode(child, sourceFile));
}

function checkSourceFile(filePath: string): void {
  const sourceText = fs.readFileSync(filePath, "utf8");
  const sourceFile = ts.createSourceFile(
    filePath,
    sourceText,
    ts.ScriptTarget.ES2022,
    true,
    filePath.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  ts.forEachChild(sourceFile, (node) => visitNode(node, sourceFile));
}

function walk(directory: string): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(directory, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);

    if (entry.isDirectory()) {
      if (isExcludedDir(entry.name)) {
        continue;
      }
      checkDirectoryNaming(fullPath);
      walk(fullPath);
    } else {
      if (!isGeneratedArtifact(fullPath)) {
        checkFileNaming(fullPath);
        checkForbiddenExtension(fullPath);
      }
      const ext = path.extname(entry.name);
      if (!isGeneratedArtifact(fullPath) && (ext === ".ts" || ext === ".tsx")) {
        checkSourceFile(fullPath);
      }
    }
  }
}

function printReport(): void {
  if (violations.length === 0) {
    console.log("policy: no violations found.");
    return;
  }

  console.error(`policy: ${violations.length} violation(s) found.\n`);
  for (const violation of violations) {
    const location = violation.line
      ? `${violation.file}:${violation.line}:${violation.column ?? 1}`
      : violation.file;
    console.error(`  [${violation.rule}] ${location} — ${violation.message}`);
  }
  console.error("\nPolicy check failed. Fix the violations above.");
}

function main(): void {
  walk(repoRoot);
  printReport();
  process.exit(violations.length === 0 ? 0 : 1);
}

main();
