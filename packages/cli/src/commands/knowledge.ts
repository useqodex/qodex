// qodex knowledge - Local knowledge index

import { ExitCode } from "../exit-codes.js";
import { formatJson } from "../output.js";

export interface KnowledgeOptions {
  build?: boolean | undefined;
  query?: string | undefined;
  type?: "symbols" | "dependencies" | "config" | "structure" | "all" | undefined;
  path?: string | undefined;
  format?: "json" | "markdown" | undefined;
  clear?: boolean | undefined;
  stats?: boolean | undefined;
}

function parseKnowledgeArgs(args: string[]): KnowledgeOptions {
  const options: KnowledgeOptions = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--build" || arg === "-b") {
      options.build = true;
    } else if (arg === "--query" || arg === "-q") {
      options.query = args[++i];
    } else if (arg === "--type" || arg === "-t") {
      options.type = args[++i] as KnowledgeOptions["type"];
    } else if (arg === "--path" || arg === "-p") {
      options.path = args[++i];
    } else if (arg === "--format") {
      options.format = args[++i] as "json" | "markdown";
    } else if (arg === "--clear" || arg === "-c") {
      options.clear = true;
    } else if (arg === "--stats" || arg === "-s") {
      options.stats = true;
    }
  }

  return options;
}

const knowledgeDir = ".qodex/knowledge";
const indexFile = "index.json";

interface KnowledgeIndex {
  version: number;
  createdAt: string;
  updatedAt: string;
  repository: {
    root: string;
    packageJsonPath: string;
    workspaces: string[];
  };
  symbols: SymbolEntry[];
  dependencies: DependencyEntry[];
  config: ConfigEntry[];
  structure: StructureEntry[];
}

interface SymbolEntry {
  name: string;
  type: "function" | "class" | "interface" | "type" | "variable" | "export";
  file: string;
  line: number;
  column: number;
  signature?: string | undefined;
  references: string[];
}

interface DependencyEntry {
  name: string;
  version: string;
  type: "production" | "development" | "peer" | "optional";
  workspace?: boolean | undefined;
  dependencies: string[];
  dependents: string[];
}

interface ConfigEntry {
  file: string;
  type: "qodex" | "typescript" | "eslint" | "prettier" | "other";
  keys: string[];
}

interface StructureEntry {
  path: string;
  type: "file" | "directory";
  size: number;
  language?: string | undefined;
  imports?: string[] | undefined;
  exports?: string[] | undefined;
}

function getKnowledgeDir(root?: string): string {
  const path = require("node:path");
  return path.resolve(root ?? process.cwd(), knowledgeDir);
}

function getIndexPath(root?: string): string {
  const path = require("node:path");
  return path.join(getKnowledgeDir(root), indexFile);
}

async function loadIndex(root?: string): Promise<KnowledgeIndex | null> {
  const fs = await import("node:fs/promises");
  const indexPath = getIndexPath(root);

  try {
    const content = await fs.readFile(indexPath, "utf-8");
    return JSON.parse(content) as KnowledgeIndex;
  } catch {
    return null;
  }
}

async function saveIndex(index: KnowledgeIndex, root?: string): Promise<void> {
  const fs = await import("node:fs/promises");
  const knowledgeDir = getKnowledgeDir(root);
  const indexPath = getIndexPath(root);

  await fs.mkdir(knowledgeDir, { recursive: true });
  await fs.writeFile(indexPath, JSON.stringify(index, null, 2), "utf-8");
}

async function clearIndex(root?: string): Promise<{ success: boolean; message: string }> {
  const fs = await import("node:fs/promises");
  const knowledgeDir = getKnowledgeDir(root);

  try {
    await fs.rm(knowledgeDir, { recursive: true, force: true });
    return { success: true, message: `Cleared knowledge index at ${knowledgeDir}` };
  } catch (error) {
    return {
      success: false,
      message: `Failed to clear index: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function getIndexStats(root?: string): Promise<{
  exists: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  symbols: number;
  dependencies: number;
  configFiles: number;
  structureEntries: number;
  size: number;
}> {
  const fs = await import("node:fs/promises");
  const index = await loadIndex(root);

  if (!index) {
    return {
      exists: false,
      version: 0,
      createdAt: "",
      updatedAt: "",
      symbols: 0,
      dependencies: 0,
      configFiles: 0,
      structureEntries: 0,
      size: 0,
    };
  }

  const indexPath = getIndexPath(root);
  const stats = await fs.stat(indexPath);

  return {
    exists: true,
    version: index.version,
    createdAt: index.createdAt,
    updatedAt: index.updatedAt,
    symbols: index.symbols.length,
    dependencies: index.dependencies.length,
    configFiles: index.config.length,
    structureEntries: index.structure.length,
    size: stats.size,
  };
}

async function buildIndex(
  root: string,
  types: KnowledgeOptions["type"] = "all",
): Promise<KnowledgeIndex> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const now = new Date().toISOString();
  const index: KnowledgeIndex = {
    version: 1,
    createdAt: now,
    updatedAt: now,
    repository: {
      root,
      packageJsonPath: path.join(root, "package.json"),
      workspaces: [],
    },
    symbols: [],
    dependencies: [],
    config: [],
    structure: [],
  };

  // Find package.json and workspaces
  try {
    const pkgContent = await fs.readFile(index.repository.packageJsonPath, "utf-8");
    const pkg = JSON.parse(pkgContent);
    if (pkg.workspaces) {
      const patterns = Array.isArray(pkg.workspaces) ? pkg.workspaces : pkg.workspaces.packages;
      for (const pattern of patterns) {
        const matches = await glob(pattern, { cwd: root });
        index.repository.workspaces.push(...matches);
      }
    }
  } catch {
    // no package.json or no workspaces
  }

  // Scan repository structure
  if (!types || types === "all" || types === "structure") {
    await scanStructure(root, index);
  }

  // Scan for TypeScript/JavaScript symbols
  if (!types || types === "all" || types === "symbols") {
    await scanSymbols(root, index);
  }

  // Scan dependencies
  if (!types || types === "all" || types === "dependencies") {
    await scanDependencies(root, index);
  }

  // Scan config files
  if (!types || types === "all" || types === "config") {
    await scanConfig(root, index);
  }

  index.updatedAt = new Date().toISOString();
  return index;
}

async function scanStructure(root: string, index: KnowledgeIndex): Promise<void> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  async function walk(dir: string, relative = ""): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPath = path.join(relative, entry.name);

      if (entry.isDirectory()) {
        // Skip node_modules, .git, dist, build, .next
        if (
          ["node_modules", ".git", "dist", "build", ".next", ".qodex", "coverage"].includes(
            entry.name,
          )
        ) {
          continue;
        }
        index.structure.push({
          path: relPath,
          type: "directory",
          size: 0,
          imports: [],
          exports: [],
        });
        await walk(fullPath, relPath);
      } else if (entry.isFile()) {
        const stats = await fs.stat(fullPath);
        const ext = path.extname(entry.name).toLowerCase();
        let language: string | undefined;

        if ([".ts", ".tsx"].includes(ext)) language = "typescript";
        else if ([".js", ".jsx", ".mjs", ".cjs"].includes(ext)) language = "javascript";
        else if ([".json"].includes(ext)) language = "json";
        else if ([".yaml", ".yml"].includes(ext)) language = "yaml";
        else if ([".md", ".mdx"].includes(ext)) language = "markdown";

        index.structure.push({
          path: relPath,
          type: "file",
          size: stats.size,
          language,
          imports: [],
          exports: [],
        });
      }
    }
  }

  await walk(root);
}

async function scanSymbols(root: string, index: KnowledgeIndex): Promise<void> {
  // This is a simplified implementation
  // In a real implementation, you'd use TypeScript compiler API or a parser
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  async function walk(dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);

      if (entry.isDirectory()) {
        if (
          ["node_modules", ".git", "dist", "build", ".next", ".qodex", "coverage"].includes(
            entry.name,
          )
        ) {
          continue;
        }
        await walk(fullPath);
      } else if (entry.isFile() && /\.(ts|tsx|js|jsx)$/.test(entry.name)) {
        try {
          const content = await fs.readFile(fullPath, "utf-8");
          const relPath = path.relative(root, fullPath);
          extractSymbols(content, relPath, index.symbols);
        } catch {
          // ignore parse errors
        }
      }
    }
  }

  await walk(root);
}

function extractSymbols(content: string, file: string, symbols: SymbolEntry[]): void {
  const lines = content.split("\n");

  for (let i = 0; i < lines.length; i++) {
    const lineText = lines[i];
    if (!lineText) continue;
    const lineNum = i + 1;

    // Export functions
    const exportFnMatch = lineText.match(/^export\s+(?:async\s+)?function\s+(\w+)/);
    if (exportFnMatch?.[1]) {
      const name = exportFnMatch[1];
      symbols.push({
        name,
        type: "function",
        file,
        line: lineNum,
        column: lineText.indexOf(name),
        signature: lineText.trim(),
        references: [],
      });
    }

    // Export classes
    const exportClassMatch = lineText.match(/^export\s+class\s+(\w+)/);
    if (exportClassMatch?.[1]) {
      const name = exportClassMatch[1];
      symbols.push({
        name,
        type: "class",
        file,
        line: lineNum,
        column: lineText.indexOf(name),
        signature: lineText.trim(),
        references: [],
      });
    }

    // Export interfaces
    const exportInterfaceMatch = lineText.match(/^export\s+interface\s+(\w+)/);
    if (exportInterfaceMatch?.[1]) {
      const name = exportInterfaceMatch[1];
      symbols.push({
        name,
        type: "interface",
        file,
        line: lineNum,
        column: lineText.indexOf(name),
        signature: lineText.trim(),
        references: [],
      });
    }

    // Export types
    const exportTypeMatch = lineText.match(/^export\s+type\s+(\w+)/);
    if (exportTypeMatch?.[1]) {
      const name = exportTypeMatch[1];
      symbols.push({
        name,
        type: "type",
        file,
        line: lineNum,
        column: lineText.indexOf(name),
        signature: lineText.trim(),
        references: [],
      });
    }

    // Export const/let/var
    const exportConstMatch = lineText.match(/^export\s+(?:const|let|var)\s+(\w+)/);
    if (exportConstMatch?.[1]) {
      const name = exportConstMatch[1];
      symbols.push({
        name,
        type: "variable",
        file,
        line: lineNum,
        column: lineText.indexOf(name),
        signature: lineText.trim(),
        references: [],
      });
    }

    // Default exports
    const defaultExportMatch = lineText.match(/^export\s+default\s+(?:function|class)?\s*(\w*)/);
    if (defaultExportMatch?.[1]) {
      const name = defaultExportMatch[1];
      symbols.push({
        name,
        type: "export",
        file,
        line: lineNum,
        column: lineText.indexOf(name),
        signature: lineText.trim(),
        references: [],
      });
    }
  }
}

async function scanDependencies(root: string, index: KnowledgeIndex): Promise<void> {
  const _fs = await import("node:fs/promises");
  const path = await import("node:path");

  // Scan root package.json
  await scanPackageJson(root, index, false);

  // Scan workspace package.jsons
  for (const workspace of index.repository.workspaces) {
    const workspacePath = path.join(root, workspace);
    await scanPackageJson(workspacePath, index, true);
  }
}

async function scanPackageJson(
  dir: string,
  index: KnowledgeIndex,
  isWorkspace: boolean,
): Promise<void> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const pkgPath = path.join(dir, "package.json");
  try {
    const content = await fs.readFile(pkgPath, "utf-8");
    const pkg = JSON.parse(content);

    const deps = {
      ...pkg.dependencies,
      ...pkg.devDependencies,
      ...pkg.peerDependencies,
      ...pkg.optionalDependencies,
    };

    for (const [name, version] of Object.entries(deps)) {
      let type: DependencyEntry["type"] = "production";
      if (pkg.devDependencies?.[name]) type = "development";
      else if (pkg.peerDependencies?.[name]) type = "peer";
      else if (pkg.optionalDependencies?.[name]) type = "optional";

      index.dependencies.push({
        name,
        version: version as string,
        type,
        workspace: isWorkspace,
        dependencies: [],
        dependents: [],
      });
    }
  } catch {
    // no package.json
  }
}

async function scanConfig(root: string, index: KnowledgeIndex): Promise<void> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const configFiles = [
    { name: "qodex.config.json", type: "qodex" as const },
    { name: "tsconfig.json", type: "typescript" as const },
    { name: "tsconfig.build.json", type: "typescript" as const },
    { name: ".eslintrc.json", type: "eslint" as const },
    { name: ".eslintrc.js", type: "eslint" as const },
    { name: ".eslintrc.cjs", type: "eslint" as const },
    { name: ".prettierrc", type: "prettier" as const },
    { name: ".prettierrc.json", type: "prettier" as const },
    { name: "prettier.config.js", type: "prettier" as const },
    { name: "biome.json", type: "other" as const },
    { name: "biome.jsonc", type: "other" as const },
  ];

  for (const { name, type } of configFiles) {
    const configPath = path.join(root, name);
    try {
      const content = await fs.readFile(configPath, "utf-8");
      const parsed = JSON.parse(content);
      const keys = Object.keys(parsed);
      index.config.push({
        file: name,
        type,
        keys,
      });
    } catch {
      // file doesn't exist or not valid JSON
    }
  }
}

async function queryIndex(
  index: KnowledgeIndex,
  query: string,
  type: KnowledgeOptions["type"] = "all",
): Promise<{
  symbols: SymbolEntry[];
  dependencies: DependencyEntry[];
  config: ConfigEntry[];
  structure: StructureEntry[];
}> {
  const lowerQuery = query.toLowerCase();
  const results = {
    symbols: [] as SymbolEntry[],
    dependencies: [] as DependencyEntry[],
    config: [] as ConfigEntry[],
    structure: [] as StructureEntry[],
  };

  if (!type || type === "all" || type === "symbols") {
    results.symbols = index.symbols.filter(
      (s) =>
        s.name.toLowerCase().includes(lowerQuery) ||
        s.signature?.toLowerCase().includes(lowerQuery),
    );
  }

  if (!type || type === "all" || type === "dependencies") {
    results.dependencies = index.dependencies.filter((d) =>
      d.name.toLowerCase().includes(lowerQuery),
    );
  }

  if (!type || type === "all" || type === "config") {
    results.config = index.config.filter(
      (c) =>
        c.file.toLowerCase().includes(lowerQuery) ||
        c.keys.some((k) => k.toLowerCase().includes(lowerQuery)),
    );
  }

  if (!type || type === "all" || type === "structure") {
    results.structure = index.structure.filter((s) => s.path.toLowerCase().includes(lowerQuery));
  }

  return results;
}

export async function cmdKnowledge(
  args: string[],
  format: "json" | "markdown" | undefined,
  _dryRun: boolean,
  _config: unknown,
  _progressEnabled: boolean,
  _diagnostics: unknown,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseKnowledgeArgs(args);
  const root = options.path ?? process.cwd();

  if (options.clear) {
    const result = await clearIndex(root);
    return {
      exitCode: result.success ? ExitCode.Success : ExitCode.GeneralError,
      output:
        format === "json"
          ? formatJson({ exitCode: result.success ? 0 : 1, message: result.message })
          : result.message,
    };
  }

  if (options.stats) {
    const stats = await getIndexStats(root);
    return {
      exitCode: ExitCode.Success,
      output: format === "json" ? formatJson({ exitCode: 0, ...stats }) : formatStats(stats),
    };
  }

  if (options.build) {
    const index = await buildIndex(root, options.type);
    await saveIndex(index, root);
    return {
      exitCode: ExitCode.Success,
      output:
        format === "json"
          ? formatJson({
              exitCode: 0,
              message: "Knowledge index built",
              updatedAt: index.updatedAt,
            })
          : `🧠 Knowledge index built at ${getIndexPath(root)} (${index.symbols.length} symbols, ${index.dependencies.length} deps, ${index.config.length} configs, ${index.structure.length} structure entries)`,
    };
  }

  if (options.query) {
    const index = await loadIndex(root);
    if (!index) {
      return {
        exitCode: ExitCode.GeneralError,
        output:
          format === "json"
            ? formatJson({
                exitCode: 1,
                error: "No knowledge index found. Run 'qodex knowledge --build' first.",
              })
            : "❌ No knowledge index found. Run 'qodex knowledge --build' first.",
      };
    }

    const results = await queryIndex(index, options.query, options.type);

    if (format === "json") {
      return {
        exitCode: ExitCode.Success,
        output: formatJson({ exitCode: 0, query: options.query, ...results }),
      };
    }

    return {
      exitCode: ExitCode.Success,
      output: formatQueryResults(results, options.query),
    };
  }

  // Default: show stats
  const stats = await getIndexStats(root);
  return {
    exitCode: ExitCode.Success,
    output: format === "json" ? formatJson({ exitCode: 0, ...stats }) : formatStats(stats),
  };
}

function formatStats(stats: {
  exists: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  symbols: number;
  dependencies: number;
  configFiles: number;
  structureEntries: number;
  size: number;
}): string {
  if (!stats.exists) {
    return "🧠 **Knowledge Index**\n\nNo index found. Run `qodex knowledge --build` to create one.";
  }

  const sizeKB = (stats.size / 1024).toFixed(1);
  let output = "🧠 **Knowledge Index**\n\n";
  output += `- **Version**: ${stats.version}\n`;
  output += `- **Created**: ${stats.createdAt}\n`;
  output += `- **Updated**: ${stats.updatedAt}\n`;
  output += `- **Size**: ${sizeKB} KB\n\n`;
  output += "**Contents**:\n";
  output += `- Symbols: ${stats.symbols}\n`;
  output += `- Dependencies: ${stats.dependencies}\n`;
  output += `- Config Files: ${stats.configFiles}\n`;
  output += `- Structure Entries: ${stats.structureEntries}\n\n`;
  output += "**Commands**:\n";
  output += "- `qodex knowledge --build` - Build/rebuild index\n";
  output += "- `qodex knowledge --query <term>` - Search index\n";
  output += "- `qodex knowledge --stats` - Show detailed stats\n";
  output += "- `qodex knowledge --clear` - Clear index\n";

  return output;
}

function formatQueryResults(
  results: {
    symbols: SymbolEntry[];
    dependencies: DependencyEntry[];
    config: ConfigEntry[];
    structure: StructureEntry[];
  },
  query: string,
): string {
  let output = `🔍 **Query Results for "${query}"**\n\n`;

  if (results.symbols.length > 0) {
    output += `**Symbols (${results.symbols.length})**:\n`;
    for (const s of results.symbols.slice(0, 10)) {
      output += `- \`${s.name}\` (${s.type}) in ${s.file}:${s.line}\n`;
    }
    if (results.symbols.length > 10) {
      output += `... and ${results.symbols.length - 10} more\n`;
    }
    output += "\n";
  }

  if (results.dependencies.length > 0) {
    output += `**Dependencies (${results.dependencies.length})**:\n`;
    for (const d of results.dependencies.slice(0, 10)) {
      output += `- ${d.name}@${d.version} (${d.type}${d.workspace ? ", workspace" : ""})\n`;
    }
    if (results.dependencies.length > 10) {
      output += `... and ${results.dependencies.length - 10} more\n`;
    }
    output += "\n";
  }

  if (results.config.length > 0) {
    output += `**Config Files (${results.config.length})**:\n`;
    for (const c of results.config) {
      output += `- ${c.file} (${c.type}): ${c.keys.join(", ")}\n`;
    }
    output += "\n";
  }

  if (results.structure.length > 0) {
    output += `**Structure (${results.structure.length})**:\n`;
    for (const s of results.structure.slice(0, 10)) {
      output += `- ${s.path} (${s.type}${s.language ? `, ${s.language}` : ""})\n`;
    }
    if (results.structure.length > 10) {
      output += `... and ${results.structure.length - 10} more\n`;
    }
    output += "\n";
  }

  if (
    results.symbols.length === 0 &&
    results.dependencies.length === 0 &&
    results.config.length === 0 &&
    results.structure.length === 0
  ) {
    output += "No results found.\n";
  }

  return output;
}

// glob function for workspace pattern matching
async function glob(pattern: string, options: { cwd: string }): Promise<string[]> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const results: string[] = [];
  const basePath = options.cwd;

  async function match(pattern: string, dir: string): Promise<void> {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      const relPath = path.relative(basePath, fullPath);

      if (entry.isDirectory()) {
        if (minimatch(`${relPath}/`, pattern) || minimatch(relPath, pattern)) {
          results.push(relPath);
        }
        await match(pattern, fullPath);
      } else if (entry.isFile()) {
        if (minimatch(relPath, pattern)) {
          results.push(relPath);
        }
      }
    }
  }

  await match(pattern, basePath);
  return results;
}

// Simple minimatch implementation for basic patterns
function minimatch(filepath: string, pattern: string): boolean {
  // Convert glob pattern to regex
  const regexPattern = pattern
    .replace(/\./g, "\\.")
    .replace(/\*\*/g, ".*")
    .replace(/\*/g, "[^/]*")
    .replace(/\?/g, ".");
  const regex = new RegExp(`^${regexPattern}$`);
  return regex.test(filepath);
}
