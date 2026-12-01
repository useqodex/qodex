import * as ts from "typescript";
import type {
  CodeSymbol,
  ImportSpecifier,
  ImportStatement,
  Language,
  PackageReference,
} from "./contracts";

const languageExtensions: Record<Language, string[]> = {
  typescript: ["ts", "tsx"],
  javascript: ["js", "jsx", "mjs", "cjs"],
  python: ["py"],
  rust: ["rs"],
  go: ["go"],
  java: ["java"],
  unknown: [],
};

export function detectLanguage(filePath: string): Language {
  const ext = filePath.split(".").pop()?.toLowerCase() || "";
  for (const [lang, extensions] of Object.entries(languageExtensions)) {
    if (extensions.includes(ext)) return lang as Language;
  }
  return "unknown";
}

function isTypeScriptOrJavaScript(language: Language): boolean {
  return language === "typescript" || language === "javascript";
}

function toImportSpecifier(
  imported: string,
  local: string,
  isDefault: boolean,
  isNamespace: boolean,
): ImportSpecifier {
  return { imported, local, isDefault, isNamespace };
}

export function parseImports(
  content: string,
  filePath: string,
  language: Language,
): ImportStatement[] {
  if (!isTypeScriptOrJavaScript(language)) {
    return [];
  }

  try {
    const sourceFile = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      language === "typescript" ? ts.ScriptKind.TS : ts.ScriptKind.JS,
    );

    const imports: ImportStatement[] = [];

    function visit(node: ts.Node) {
      if (ts.isImportDeclaration(node)) {
        const importDecl = node as ts.ImportDeclaration;
        const moduleSpecifier = importDecl.moduleSpecifier.getText(sourceFile).replace(/['"]/g, "");
        const importClause = importDecl.importClause;

        if (importClause) {
          const specifiers: ImportSpecifier[] = [];

          if (importClause.name) {
            specifiers.push(toImportSpecifier("default", importClause.name.text, true, false));
          }

          if (importClause.namedBindings) {
            if (ts.isNamedImports(importClause.namedBindings)) {
              for (const element of importClause.namedBindings.elements) {
                const importedName = element.propertyName?.text || element.name.text;
                specifiers.push(toImportSpecifier(importedName, element.name.text, false, false));
              }
            } else if (ts.isNamespaceImport(importClause.namedBindings)) {
              specifiers.push(
                toImportSpecifier("*", importClause.namedBindings.name.text, false, true),
              );
            }
          }

          imports.push({
            source: moduleSpecifier,
            specifiers,
            filePath,
            line: sourceFile.getLineAndCharacterOfPosition(importDecl.getStart()).line + 1,
            isTypeOnly: importClause.isTypeOnly ?? false,
            isSideEffect: false,
          });
        }
      } else if (ts.isExportDeclaration(node)) {
        const exportDecl = node as ts.ExportDeclaration;
        if (!exportDecl.moduleSpecifier) return;
        const moduleSpecifier = exportDecl.moduleSpecifier.getText(sourceFile).replace(/['"]/g, "");
        const exportClause = exportDecl.exportClause;

        if (exportClause) {
          const specifiers: ImportSpecifier[] = [];

          if (ts.isNamedExports(exportClause)) {
            for (const element of exportClause.elements) {
              const importedName = element.propertyName?.text || element.name.text;
              specifiers.push(toImportSpecifier(importedName, element.name.text, false, false));
            }
          } else if (ts.isNamespaceExport(exportClause)) {
            specifiers.push(toImportSpecifier("*", exportClause.name.text, false, true));
          }

          imports.push({
            source: moduleSpecifier,
            specifiers,
            filePath,
            line: sourceFile.getLineAndCharacterOfPosition(exportDecl.getStart()).line + 1,
            isTypeOnly: exportDecl.isTypeOnly ?? false,
            isSideEffect: false,
          });
        }
      }

      ts.forEachChild(node, visit);
    }

    visit(sourceFile);
    return imports;
  } catch {
    return [];
  }
}

export function extractPackageReferencesFromImports(
  imports: ImportStatement[],
): PackageReference[] {
  const packages = new Map<string, PackageReference>();

  for (const imp of imports) {
    const source = imp.source;
    if (source.startsWith(".") || source.startsWith("/")) continue;

    let packageName: string;
    if (source.startsWith("@")) {
      const parts = source.split("/");
      if (parts.length >= 2) {
        packageName = `${parts[0]}/${parts[1]}`;
      } else {
        continue;
      }
    } else {
      const firstPart = source.split("/")[0];
      packageName = firstPart ?? source;
    }

    if (!packages.has(packageName)) {
      packages.set(packageName, {
        packageName,
        importPath: source,
        filePath: imp.filePath,
        line: imp.line,
        isDevDependency: false,
        isTypeOnly: imp.isTypeOnly,
      });
    }
  }

  return Array.from(packages.values()).sort((a, b) => a.packageName.localeCompare(b.packageName));
}

function getSymbolKind(kind: ts.SyntaxKind): CodeSymbol["kind"] {
  switch (kind) {
    case ts.SyntaxKind.FunctionDeclaration:
    case ts.SyntaxKind.FunctionExpression:
    case ts.SyntaxKind.ArrowFunction:
    case ts.SyntaxKind.MethodDeclaration:
    case ts.SyntaxKind.MethodSignature:
    case ts.SyntaxKind.Constructor:
      return "function";
    case ts.SyntaxKind.ClassDeclaration:
    case ts.SyntaxKind.ClassExpression:
      return "class";
    case ts.SyntaxKind.InterfaceDeclaration:
      return "interface";
    case ts.SyntaxKind.TypeAliasDeclaration:
      return "type";
    case ts.SyntaxKind.EnumDeclaration:
      return "enum";
    case ts.SyntaxKind.VariableDeclaration:
    case ts.SyntaxKind.VariableStatement:
      return "variable";
    case ts.SyntaxKind.ModuleDeclaration:
      return "namespace";
    case ts.SyntaxKind.PropertyDeclaration:
    case ts.SyntaxKind.PropertySignature:
      return "property";
    case ts.SyntaxKind.Parameter:
      return "parameter";
    default:
      return "variable";
  }
}

export function extractSymbols(
  content: string,
  filePath: string,
  language: Language,
): CodeSymbol[] {
  if (!isTypeScriptOrJavaScript(language)) {
    return [];
  }

  try {
    const sourceFile = ts.createSourceFile(
      filePath,
      content,
      ts.ScriptTarget.Latest,
      true,
      language === "typescript" ? ts.ScriptKind.TS : ts.ScriptKind.JS,
    );

    const symbols: CodeSymbol[] = [];

    function visit(node: ts.Node, parentSymbol?: string) {
      let currentParent = parentSymbol;

      if (
        ts.isFunctionDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isEnumDeclaration(node) ||
        ts.isModuleDeclaration(node)
      ) {
        const name = node.name?.getText(sourceFile);
        if (name) {
          const kind = getSymbolKind(node.kind);
          const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;

          const isExported = hasExportModifier(node);
          const isDefaultExport = isExported && hasDefaultModifier(node);

          const symbol: CodeSymbol = {
            name,
            kind,
            filePath,
            startLine,
            endLine,
            signature: getSignature(node, sourceFile),
            isExported,
            isDefaultExport,
            parentSymbol: parentSymbol ?? "",
            language,
          };
          symbols.push(symbol);
          currentParent = name;
        }
      } else if (ts.isVariableStatement(node)) {
        for (const decl of node.declarationList.declarations) {
          const name = decl.name?.getText(sourceFile);
          if (name) {
            const kind = "variable";
            const startLine = sourceFile.getLineAndCharacterOfPosition(decl.getStart()).line + 1;
            const endLine = sourceFile.getLineAndCharacterOfPosition(decl.getEnd()).line + 1;

            const isExported = hasExportModifier(node);
            const isDefaultExport = false;

            const symbol: CodeSymbol = {
              name,
              kind,
              filePath,
              startLine,
              endLine,
              signature: getSignature(decl, sourceFile),
              isExported,
              isDefaultExport,
              parentSymbol: parentSymbol ?? "",
              language,
            };
            symbols.push(symbol);
          }
        }
      }

      if (
        ts.isMethodDeclaration(node) ||
        ts.isPropertyDeclaration(node) ||
        ts.isGetAccessor(node) ||
        ts.isSetAccessor(node)
      ) {
        const name = node.name?.getText(sourceFile);
        if (name) {
          const kind =
            ts.isMethodDeclaration(node) || ts.isGetAccessor(node) || ts.isSetAccessor(node)
              ? "function"
              : "property";
          const startLine = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1;
          const endLine = sourceFile.getLineAndCharacterOfPosition(node.getEnd()).line + 1;

          const isExported = hasExportModifier(node);
          const isDefaultExport = false;

          const symbol: CodeSymbol = {
            name,
            kind,
            filePath,
            startLine,
            endLine,
            signature: getSignature(node, sourceFile),
            isExported,
            isDefaultExport,
            parentSymbol: parentSymbol ?? "",
            language,
          };
          symbols.push(symbol);
        }
      }

      ts.forEachChild(node, (child: ts.Node) => visit(child, currentParent));
    }

    visit(sourceFile);
    return symbols;
  } catch {
    return [];
  }
}

function hasExportModifier(node: ts.Node): boolean {
  const modifiers = (node as { modifiers?: readonly ts.ModifierLike[] }).modifiers;
  if (!modifiers) return false;
  return modifiers.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
}

function hasDefaultModifier(node: ts.Node): boolean {
  const modifiers = (node as { modifiers?: readonly ts.ModifierLike[] }).modifiers;
  if (!modifiers) return false;
  return modifiers.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);
}

function getSignature(node: ts.Node, sourceFile: ts.SourceFile): string {
  try {
    const text = node.getText(sourceFile);
    const lines = text.split("\n");
    const firstLine = lines[0];
    return firstLine ? firstLine.trim().slice(0, 200) : "";
  } catch {
    return "";
  }
}

export function parseFile(
  filePath: string,
  content: string,
  language?: Language,
): {
  imports: ImportStatement[];
  symbols: CodeSymbol[];
  packageReferences: PackageReference[];
  language: Language;
} {
  const detectedLanguage = language || detectLanguage(filePath);
  const imports = parseImports(content, filePath, detectedLanguage);
  const symbols = extractSymbols(content, filePath, detectedLanguage);
  const packageReferences = extractPackageReferencesFromImports(imports);

  return {
    imports,
    symbols,
    packageReferences,
    language: detectedLanguage,
  };
}
