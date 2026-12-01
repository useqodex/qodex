// qodex init - Initialize Qodex in a repository

import type { Diagnostics } from "@qodex/common/diagnostics";
import type { QodexConfig } from "../config.js";
import { defaultConfig } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import { formatJson } from "../output.js";

export interface InitOptions {
  force?: boolean;
  format?: "json" | "markdown";
}

async function createConfigFile(
  rootPath: string,
  options: InitOptions,
): Promise<{ success: boolean; configPath: string; output: string }> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const configPath = path.join(rootPath, "qodex.config.json");

  // Check if config already exists
  if (!options.force) {
    try {
      await fs.access(configPath);
      return {
        success: false,
        configPath,
        output: `Configuration file already exists at ${configPath}. Use --force to overwrite.`,
      };
    } catch {
      // File doesn't exist, continue
    }
  }

  // Create config with comments explaining each section
  const configWithComments = {
    $schema: "https://qodex.dev/schema/qodex.config.json",
    ...defaultConfig,
  };

  const content = JSON.stringify(configWithComments, null, 2);
  await fs.writeFile(configPath, content, "utf-8");

  return {
    success: true,
    configPath,
    output: `Created Qodex configuration at ${configPath}`,
  };
}

async function detectPackageManagers(rootPath: string): Promise<string[]> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const managers: string[] = [];

  const checks = [
    { file: "package.json", manager: "npm" },
    { file: "pnpm-lock.yaml", manager: "pnpm" },
    { file: "yarn.lock", manager: "yarn" },
    { file: "bun.lockb", manager: "bun" },
    { file: "Cargo.toml", manager: "cargo" },
    { file: "go.mod", manager: "go" },
    { file: "requirements.txt", manager: "pip" },
    { file: "pyproject.toml", manager: "pip/poetry" },
    { file: "pom.xml", manager: "maven" },
    { file: "build.gradle", manager: "gradle" },
  ];

  for (const check of checks) {
    try {
      await fs.access(path.join(rootPath, check.file));
      managers.push(check.manager);
    } catch {
      // Not found
    }
  }

  return managers;
}

async function initializeGitHooks(rootPath: string): Promise<string[]> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const hooksCreated: string[] = [];

  const gitDir = path.join(rootPath, ".git");
  try {
    await fs.access(gitDir);
  } catch {
    return hooksCreated; // Not a git repo
  }

  const hooksDir = path.join(gitDir, "hooks");
  try {
    await fs.mkdir(hooksDir, { recursive: true });
  } catch {
    return hooksCreated;
  }

  const hookTemplates: Record<string, string> = {
    "pre-commit": `#!/bin/sh
# Qodex pre-commit hook
# Run quick dependency and policy checks before commit

echo "Running Qodex pre-commit checks..."

# Check for qodex binary
if command -v qodex >/dev/null 2>&1; then
  qodex scan --offline --format json >/dev/null 2>&1 || {
    echo "Warning: Qodex scan failed"
  }
  
  qodex policy --offline --format json >/dev/null 2>&1 || {
    echo "Warning: Qodex policy check failed"
  }
else
  echo "Qodex not found in PATH, skipping checks"
fi

exit 0
`,
    "pre-push": `#!/bin/sh
# Qodex pre-push hook
# Run more comprehensive checks before push

echo "Running Qodex pre-push checks..."

if command -v qodex >/dev/null 2>&1; then
  qodex risk --offline --format json >/dev/null 2>&1 || {
    echo "Warning: Qodex risk scan failed"
  }
else
  echo "Qodex not found in PATH, skipping checks"
fi

exit 0
`,
  };

  for (const [hookName, template] of Object.entries(hookTemplates)) {
    const hookPath = path.join(hooksDir, hookName);
    try {
      const existing = await fs.readFile(hookPath, "utf-8");
      if (!existing.includes("Qodex")) {
        // Append to existing hook
        await fs.appendFile(hookPath, `\n# Qodex hook\n${template}`);
        hooksCreated.push(hookName);
      }
    } catch {
      // Create new hook
      await fs.writeFile(hookPath, template, { mode: 0o755 });
      hooksCreated.push(hookName);
    }
  }

  return hooksCreated;
}

export async function cmdInit(
  args: string[],
  format: "json" | "markdown" | undefined,
  _dryRun: boolean,
  _config: QodexConfig,
  _progressEnabled: boolean,
  _diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const parsedArgs = parseInitArgs(args);
  const rootPath = process.cwd();

  const results = {
    config: null as { success: boolean; configPath: string; output: string } | null,
    packageManagers: [] as string[],
    gitHooks: [] as string[],
  };

  // Detect package managers
  results.packageManagers = await detectPackageManagers(rootPath);

  // Create config file
  results.config = await createConfigFile(rootPath, { force: parsedArgs.force });

  // Initialize git hooks if requested
  if (parsedArgs.hooks !== false) {
    results.gitHooks = await initializeGitHooks(rootPath);
  }

  const output = formatOutput(results, format ?? "markdown");

  if (!results.config?.success) {
    return { exitCode: ExitCode.GeneralError, output };
  }

  return { exitCode: ExitCode.Success, output };
}

function parseInitArgs(args: string[]): { force: boolean; hooks: boolean } {
  return {
    force: args.includes("--force") || args.includes("-f"),
    hooks: !args.includes("--no-hooks"),
  };
}

function formatOutput(
  results: {
    config: { success: boolean; configPath: string; output: string } | null;
    packageManagers: string[];
    gitHooks: string[];
  },
  format: "json" | "markdown",
): string {
  if (format === "json") {
    return formatJson({
      exitCode: results.config?.success ? 0 : 1,
      config: results.config,
      packageManagers: results.packageManagers,
      gitHooks: results.gitHooks,
    });
  }

  let output = "🔧 **Qodex Initialization Complete**\n\n";

  if (results.config?.success) {
    output += `✅ Configuration created: ${results.config.configPath}\n`;
  } else {
    output += `❌ ${results.config?.output}\n`;
  }

  if (results.packageManagers.length > 0) {
    output += `\n📦 Detected package managers: ${results.packageManagers.join(", ")}\n`;
  } else {
    output += "\n📦 No supported package managers detected\n";
  }

  if (results.gitHooks.length > 0) {
    output += `\n🔗 Git hooks installed: ${results.gitHooks.join(", ")}\n`;
  } else {
    output += "\n🔗 No git hooks installed (not a git repo or already configured)\n";
  }

  output += "\n🚀 **Next steps:**\n";
  output += "  1. Run `qodex scan` to analyze dependencies\n";
  output += "  2. Run `qodex update --dry-run` to see available updates\n";
  output += "  3. Run `qodex risk` to check for vulnerabilities\n";
  output += "  4. Review and customize `qodex.config.json`\n";

  return output;
}
