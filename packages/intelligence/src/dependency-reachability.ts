import type { Dirent } from "node:fs";
import { readdir, readFile, realpath, stat } from "node:fs/promises";
import path from "node:path";
import * as ts from "typescript";

const sourceExtensions = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const ignoredDirectories = new Set([
  ".git",
  ".next",
  ".turbo",
  "build",
  "coverage",
  "dist",
  "node_modules",
  "vendor",
]);
const testFilePattern = /\.(?:test|spec)\.[cm]?[jt]sx?$/i;

export interface DependencyReachabilityFinding {
  packageName?: string;
  name?: string;
  package?: string | { name: string; version?: string };
  identity?: { name: string; version?: string };
  packageIdentity?: { name: string };
  evidence?: Array<{
    source?: string;
    sourceReference?: string;
    metadata?: Record<string, unknown>;
  }>;
  version?: string;
  advisory?: string;
  cve?: string;
  CVE?: string;
}

export type DependencyReachabilityTarget = string | DependencyReachabilityFinding;

export interface DependencyReachabilityOptions {
  workspaceRoot: string;
  targets?: DependencyReachabilityTarget[];
  findings?: DependencyReachabilityFinding[];
  entrypoints?: string[];
}

export interface DependencyReachabilityCallSite {
  file: string;
  line: number;
  location: string;
  importPath: string;
  entrypoint: string;
}

export interface DependencyReachabilityResult {
  packageName: string;
  version?: string;
  advisory?: string;
  cve?: string;
  reachable: boolean;
  entrypoints: string[];
  callSites: DependencyReachabilityCallSite[];
}

export type DependencyReachabilityErrorCode =
  | "INVALID_INPUT"
  | "PACKAGE_JSON_INVALID"
  | "WORKSPACE_READ_FAILED"
  | "ENTRYPOINTS_NOT_FOUND";

export class DependencyReachabilityError extends Error {
  readonly code: DependencyReachabilityErrorCode;
  readonly filePath?: string;

  constructor(
    code: DependencyReachabilityErrorCode,
    message: string,
    filePath?: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = "DependencyReachabilityError";
    this.code = code;
    if (filePath !== undefined) this.filePath = filePath;
  }
}

interface NormalizedTarget {
  packageName: string;
  version?: string;
  advisory?: string;
  cve?: string;
}

interface ModuleImport {
  source: string;
  line: number;
  isTypeOnly: boolean;
}

function isWithinRoot(root: string, filePath: string): boolean {
  const relative = path.relative(root, filePath);
  return (
    relative === "" ||
    (!relative.startsWith(`..${path.sep}`) && relative !== ".." && !path.isAbsolute(relative))
  );
}

function containsIgnoredDirectory(root: string, filePath: string): boolean {
  return path
    .relative(root, filePath)
    .split(path.sep)
    .some((segment) => ignoredDirectories.has(segment));
}

function normalizeTarget(target: DependencyReachabilityTarget): NormalizedTarget {
  if (typeof target === "string") {
    if (!target.trim()) {
      throw new DependencyReachabilityError("INVALID_INPUT", "Package names must not be empty.");
    }
    return { packageName: target };
  }

  const packageName =
    target.packageName ??
    target.name ??
    (typeof target.package === "string" ? target.package : target.package?.name) ??
    target.identity?.name ??
    target.packageIdentity?.name;
  if (!packageName?.trim()) {
    throw new DependencyReachabilityError(
      "INVALID_INPUT",
      "Each target must provide a package name or identity.",
    );
  }

  const normalized: NormalizedTarget = { packageName };
  const evidence = target.evidence ?? [];
  const evidenceMetadata = evidence.map((record) => record.metadata ?? {});
  const version =
    target.version ??
    (typeof target.package === "object" && target.package !== null
      ? target.package.version
      : undefined) ??
    target.identity?.version ??
    evidenceMetadata
      .map((metadata) => metadata.currentVersion)
      .find((value): value is string => typeof value === "string");
  if (version !== undefined) normalized.version = version;
  const advisory =
    target.advisory ??
    evidenceMetadata
      .map((metadata) => metadata.advisoryId)
      .find((value): value is string => typeof value === "string") ??
    evidence
      .map((record) => record.sourceReference ?? record.source)
      .find((value): value is string => typeof value === "string");
  if (advisory !== undefined) normalized.advisory = advisory;
  const cve = target.cve ?? target.CVE;
  const inferredCve = evidence
    .map((record) => record.sourceReference ?? record.source)
    .find((value): value is string => typeof value === "string" && /^CVE-\d{4}-\d+/i.test(value));
  const resolvedCve = cve ?? inferredCve;
  if (resolvedCve !== undefined) normalized.cve = resolvedCve;
  return normalized;
}

function isStringModuleSpecifier(node: ts.Expression): node is ts.StringLiteralLike {
  return ts.isStringLiteralLike(node);
}

function collectImports(filePath: string, content: string): ModuleImport[] {
  const extension = path.extname(filePath).toLowerCase();
  const scriptKind =
    extension === ".tsx"
      ? ts.ScriptKind.TSX
      : extension === ".jsx"
        ? ts.ScriptKind.JSX
        : [".js", ".mjs", ".cjs"].includes(extension)
          ? ts.ScriptKind.JS
          : ts.ScriptKind.TS;
  const sourceFile = ts.createSourceFile(
    filePath,
    content,
    ts.ScriptTarget.Latest,
    true,
    scriptKind,
  );
  const imports: ModuleImport[] = [];

  function add(source: ts.Expression, node: ts.Node, isTypeOnly = false): void {
    if (!isStringModuleSpecifier(source)) return;
    imports.push({
      source: source.text,
      line: sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line + 1,
      isTypeOnly,
    });
  }

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindingsAreTypeOnly =
        clause?.namedBindings !== undefined &&
        ts.isNamedImports(clause.namedBindings) &&
        clause.name === undefined &&
        clause.namedBindings.elements.length > 0 &&
        clause.namedBindings.elements.every((element) => element.isTypeOnly);
      add(node.moduleSpecifier, node, clause?.isTypeOnly === true || bindingsAreTypeOnly);
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier) {
      add(node.moduleSpecifier, node, node.isTypeOnly);
    } else if (
      ts.isImportEqualsDeclaration(node) &&
      ts.isExternalModuleReference(node.moduleReference) &&
      node.moduleReference.expression
    ) {
      add(node.moduleReference.expression, node);
    } else if (ts.isCallExpression(node)) {
      if (node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0]) {
        add(node.arguments[0], node);
      } else if (
        ts.isIdentifier(node.expression) &&
        node.expression.text === "require" &&
        node.arguments[0]
      ) {
        add(node.arguments[0], node);
      }
    }
    ts.forEachChild(node, visit);
  }

  visit(sourceFile);
  return imports;
}

function packageNameFromSpecifier(specifier: string): string | undefined {
  if (
    !specifier ||
    specifier.startsWith(".") ||
    specifier.startsWith("/") ||
    specifier.startsWith("#")
  ) {
    return undefined;
  }
  const parts = specifier.split("/");
  if (specifier.startsWith("@")) {
    return parts.length >= 2 ? `${parts[0]}/${parts[1]}` : undefined;
  }
  return parts[0];
}

function packageExportPaths(value: unknown): string[] {
  if (typeof value === "string") return value.startsWith("./") ? [value] : [];
  if (Array.isArray(value)) return value.flatMap(packageExportPaths);
  if (value && typeof value === "object") {
    return Object.values(value).flatMap(packageExportPaths);
  }
  return [];
}

async function readJsonFile(filePath: string): Promise<Record<string, unknown> | undefined> {
  let content: string;
  try {
    content = await readFile(filePath, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new DependencyReachabilityError(
      "WORKSPACE_READ_FAILED",
      `Could not read ${filePath}.`,
      filePath,
      { cause: error },
    );
  }

  try {
    const parsed: unknown = JSON.parse(content);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch (error) {
    throw new DependencyReachabilityError(
      "PACKAGE_JSON_INVALID",
      `Could not parse ${filePath}.`,
      filePath,
      { cause: error },
    );
  }
}

async function isSourceFile(root: string, candidate: string): Promise<boolean> {
  if (
    !isWithinRoot(root, candidate) ||
    containsIgnoredDirectory(root, candidate) ||
    /\.d\.[cm]?ts$/i.test(candidate) ||
    !sourceExtensions.includes(path.extname(candidate).toLowerCase())
  ) {
    return false;
  }
  try {
    const [fileStats, resolved] = await Promise.all([stat(candidate), realpath(candidate)]);
    return fileStats.isFile() && isWithinRoot(root, resolved);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR" || code === "ELOOP") return false;
    throw new DependencyReachabilityError(
      "WORKSPACE_READ_FAILED",
      `Could not inspect ${candidate}.`,
      candidate,
      { cause: error },
    );
  }
}

async function resolveSourceFile(root: string, requestedPath: string): Promise<string | undefined> {
  const candidates = new Set<string>();
  const extension = path.extname(requestedPath);
  if (extension) {
    candidates.add(requestedPath);
    if ([".js", ".jsx", ".mjs", ".cjs"].includes(extension.toLowerCase())) {
      const stem = requestedPath.slice(0, -extension.length);
      for (const alternate of [".ts", ".tsx", ".mts", ".cts"]) {
        candidates.add(`${stem}${alternate}`);
      }
    }
  } else {
    candidates.add(requestedPath);
    for (const candidateExtension of sourceExtensions) {
      candidates.add(`${requestedPath}${candidateExtension}`);
    }
    for (const candidateExtension of sourceExtensions) {
      candidates.add(path.join(requestedPath, `index${candidateExtension}`));
    }
  }

  for (const candidate of candidates) {
    if (await isSourceFile(root, candidate)) return candidate;
  }
  return undefined;
}

async function listSourceFiles(root: string, directory = root): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await readdir(directory, { withFileTypes: true, encoding: "utf8" });
  } catch (error) {
    throw new DependencyReachabilityError(
      "WORKSPACE_READ_FAILED",
      `Could not read directory ${directory}.`,
      directory,
      { cause: error },
    );
  }

  const files: string[] = [];
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (ignoredDirectories.has(entry.name)) continue;
      files.push(...(await listSourceFiles(root, path.join(directory, entry.name))));
    } else if (entry.isFile()) {
      const candidate = path.join(directory, entry.name);
      if (sourceExtensions.includes(path.extname(entry.name).toLowerCase())) files.push(candidate);
    }
  }
  return files;
}

function isTestSource(filePath: string): boolean {
  const normalized = filePath.split(path.sep).join("/");
  return (
    testFilePattern.test(path.basename(filePath)) ||
    /\/(?:__tests__|tests?|fixtures?)\//i.test(`/${normalized}/`)
  );
}

async function discoverEntrypoints(
  root: string,
  explicitEntrypoints: string[] | undefined,
): Promise<string[]> {
  const candidates = new Set<string>();
  if (explicitEntrypoints) {
    for (const entrypoint of explicitEntrypoints) {
      candidates.add(path.resolve(root, entrypoint));
    }
  } else {
    const packageJson = await readJsonFile(path.join(root, "package.json"));
    if (packageJson) {
      for (const field of ["main", "module", "browser"]) {
        const value = packageJson[field];
        if (typeof value === "string") candidates.add(path.resolve(root, value));
      }
      for (const exportPath of packageExportPaths(packageJson.exports)) {
        candidates.add(path.resolve(root, exportPath));
      }
    }

    const allFiles = await listSourceFiles(root);
    const commonEntryPattern = /^(?:src\/)?(?:index|main|server|client|app|App)\.[cm]?[jt]sx?$/i;
    const frameworkEntryPattern =
      /^(?:src\/)?(?:app\/(?:.*\/)?(?:page|layout|route|template|loading|error|not-found|default)|pages\/.+)\.[cm]?[jt]sx?$/i;
    for (const file of allFiles) {
      const relative = path.relative(root, file).split(path.sep).join("/");
      if (
        (commonEntryPattern.test(relative) || frameworkEntryPattern.test(relative)) &&
        !isTestSource(file) &&
        !/(?:^|\/)(?:_document|_error)\.[cm]?[jt]sx?$/i.test(relative)
      ) {
        candidates.add(file);
      }
    }
  }

  const resolved: string[] = [];
  for (const candidate of candidates) {
    const sourcePath = await resolveSourceFile(root, candidate);
    if (sourcePath && !isTestSource(sourcePath)) resolved.push(sourcePath);
  }
  return [...new Set(resolved)].sort();
}

function relativeFile(root: string, filePath: string): string {
  return path.relative(root, filePath).split(path.sep).join("/");
}

/**
 * Traces workspace-local TypeScript and JavaScript modules from package entrypoints.
 * Package source under node_modules is intentionally not traversed.
 */
export async function analyzeDependencyReachability(
  options: DependencyReachabilityOptions,
): Promise<DependencyReachabilityResult[]> {
  if (!options.workspaceRoot.trim()) {
    throw new DependencyReachabilityError("INVALID_INPUT", "workspaceRoot must not be empty.");
  }
  if (options.targets !== undefined && options.findings !== undefined) {
    throw new DependencyReachabilityError(
      "INVALID_INPUT",
      "Provide targets or findings, not both.",
    );
  }
  const providedTargets = options.targets ?? options.findings;
  if (!providedTargets || providedTargets.length === 0) {
    throw new DependencyReachabilityError(
      "INVALID_INPUT",
      "At least one target package or finding is required.",
    );
  }
  const targets = providedTargets.map(normalizeTarget);
  let root: string;
  try {
    root = await realpath(path.resolve(options.workspaceRoot));
  } catch (error) {
    throw new DependencyReachabilityError(
      "WORKSPACE_READ_FAILED",
      `Could not resolve workspace root ${options.workspaceRoot}.`,
      options.workspaceRoot,
      { cause: error },
    );
  }

  const entrypoints = await discoverEntrypoints(root, options.entrypoints);
  if (entrypoints.length === 0) {
    throw new DependencyReachabilityError(
      "ENTRYPOINTS_NOT_FOUND",
      "No TypeScript or JavaScript application entrypoints were found.",
      root,
    );
  }

  const targetNames = new Set(targets.map((target) => target.packageName));
  const sourceImportCache = new Map<string, ModuleImport[]>();
  const resultsByPackage = new Map<string, DependencyReachabilityCallSite[]>();
  for (const name of targetNames) resultsByPackage.set(name, []);

  async function importsIn(filePath: string): Promise<ModuleImport[]> {
    const cached = sourceImportCache.get(filePath);
    if (cached) return cached;
    let content: string;
    try {
      content = await readFile(filePath, "utf8");
    } catch (error) {
      throw new DependencyReachabilityError(
        "WORKSPACE_READ_FAILED",
        `Could not read source file ${filePath}.`,
        filePath,
        { cause: error },
      );
    }
    const imports = collectImports(filePath, content);
    sourceImportCache.set(filePath, imports);
    return imports;
  }

  for (const entrypoint of entrypoints) {
    const visited = new Set<string>();
    const queue = [entrypoint];
    while (queue.length > 0) {
      const currentFile = queue.shift();
      if (!currentFile || visited.has(currentFile)) continue;
      visited.add(currentFile);

      for (const imported of await importsIn(currentFile)) {
        if (imported.isTypeOnly) continue;
        const packageName = packageNameFromSpecifier(imported.source);
        if (packageName && targetNames.has(packageName)) {
          resultsByPackage.get(packageName)?.push({
            file: relativeFile(root, currentFile),
            line: imported.line,
            location: `${relativeFile(root, currentFile)}:${imported.line}`,
            importPath: imported.source,
            entrypoint: relativeFile(root, entrypoint),
          });
        } else if (imported.source.startsWith(".") || imported.source.startsWith("/")) {
          const dependencyPath = path.resolve(path.dirname(currentFile), imported.source);
          const resolved = await resolveSourceFile(root, dependencyPath);
          if (resolved) queue.push(resolved);
        }
      }
    }
  }

  return targets.map((target) => {
    const callSites = resultsByPackage
      .get(target.packageName)
      ?.sort(
        (left, right) =>
          left.file.localeCompare(right.file) ||
          left.line - right.line ||
          left.entrypoint.localeCompare(right.entrypoint),
      );
    const uniqueCallSites = [
      ...new Map(
        (callSites ?? []).map((site) => [
          `${site.file}:${site.line}:${site.importPath}:${site.entrypoint}`,
          site,
        ]),
      ).values(),
    ];
    const result: DependencyReachabilityResult = {
      packageName: target.packageName,
      reachable: uniqueCallSites.length > 0,
      entrypoints: entrypoints.map((entrypoint) => relativeFile(root, entrypoint)),
      callSites: uniqueCallSites,
    };
    if (target.version !== undefined) result.version = target.version;
    if (target.advisory !== undefined) result.advisory = target.advisory;
    if (target.cve !== undefined) result.cve = target.cve;
    return result;
  });
}
