// qodex hooks - Manage Git hook integration

import { ExitCode } from "../exit-codes.js";
import { formatJson } from "../output.js";

export interface HookOptions {
  install?: boolean;
  uninstall?: boolean;
  list?: boolean;
  preCommit?: boolean;
  prePush?: boolean;
  format?: "json" | "markdown" | undefined;
}

function parseHookArgs(args: string[]): HookOptions {
  const options: HookOptions = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--install" || arg === "-i") {
      options.install = true;
    } else if (arg === "--uninstall" || arg === "-u") {
      options.uninstall = true;
    } else if (arg === "--list" || arg === "-l") {
      options.list = true;
    } else if (arg === "--pre-commit") {
      options.preCommit = true;
    } else if (arg === "--pre-push") {
      options.prePush = true;
    } else if (arg === "--format") {
      options.format = args[++i] as "json" | "markdown";
    }
  }

  return options;
}

const HOOK_SCRIPTS = {
  "pre-commit": `#!/bin/sh
# qodex pre-commit hook
# Run qodex scan on staged files

# Exit on error
set -e

# Get staged files
STAGED_FILES=$(git diff --cached --name-only --diff-filter=ACMR | grep -E "\\.(js|ts|tsx|json|yaml|yml)$" || true)

if [ -z "$STAGED_FILES" ]; then
  exit 0
fi

# Run qodex scan on staged files
# Use --staged flag if available, otherwise scan all files
npx qodex scan --staged 2>/dev/null || npx qodex scan $STAGED_FILES

exit $?
`,
  "pre-push": `#!/bin/sh
# qodex pre-push hook
# Run qodex scan before pushing

# Exit on error
set -e

# Run quick scan
npx qodex scan --fail-on-findings 2>/dev/null || npx qodex scan

exit $?
`,
};

function getHookPath(hookName: string): string {
  return `.git/hooks/${hookName}`;
}

function _hookExists(hookName: string): boolean {
  const fs = require("node:fs");
  try {
    return fs.existsSync(getHookPath(hookName));
  } catch {
    return false;
  }
}

async function installHook(
  hookName: string,
  force = false,
): Promise<{ success: boolean; message: string }> {
  const fs = await import("node:fs/promises");
  const _path = await import("node:path");

  const hookPath = getHookPath(hookName);
  const script = HOOK_SCRIPTS[hookName as keyof typeof HOOK_SCRIPTS];

  if (!script) {
    return { success: false, message: `Unknown hook: ${hookName}` };
  }

  // Check if hook already exists
  try {
    const existing = await fs.readFile(hookPath, "utf-8");
    if (existing.includes("qodex") && !force) {
      return {
        success: false,
        message: `${hookName} already has qodex integration. Use --force to overwrite.`,
      };
    }
    // Backup existing hook
    await fs.writeFile(`${hookPath}.backup`, existing, "utf-8");
  } catch {
    // Hook doesn't exist, that's fine
  }

  // Write the hook script
  await fs.writeFile(hookPath, script, { mode: 0o755 });

  return { success: true, message: `Installed ${hookName} hook` };
}

async function uninstallHook(hookName: string): Promise<{ success: boolean; message: string }> {
  const fs = await import("node:fs/promises");

  const hookPath = getHookPath(hookName);
  const backupPath = `${hookPath}.backup`;

  try {
    const existing = await fs.readFile(hookPath, "utf-8");
    if (!existing.includes("qodex")) {
      return { success: false, message: `${hookName} does not appear to be a qodex hook` };
    }

    // Check if backup exists
    try {
      const backup = await fs.readFile(backupPath, "utf-8");
      await fs.writeFile(hookPath, backup, { mode: 0o755 });
      await fs.unlink(backupPath);
      return { success: true, message: `Restored original ${hookName} hook from backup` };
    } catch {
      // No backup, just remove the hook
      await fs.unlink(hookPath);
      return { success: true, message: `Removed ${hookName} hook` };
    }
  } catch {
    return { success: false, message: `${hookName} hook not found` };
  }
}

function listHooks(): { hook: string; installed: boolean; isQodex: boolean }[] {
  const fs = require("node:fs");
  const hooks = ["pre-commit", "pre-push"];
  return hooks.map((hook) => {
    const hookPath = getHookPath(hook);
    let installed = false;
    let isQodex = false;
    try {
      const content = fs.readFileSync(hookPath, "utf-8");
      installed = true;
      isQodex = content.includes("qodex");
    } catch {
      // not installed
    }
    return { hook, installed, isQodex };
  });
}

export async function cmdHooks(
  args: string[],
  format: "json" | "markdown" | undefined,
  _dryRun: boolean,
  _config: unknown,
  _progressEnabled: boolean,
  _diagnostics: unknown,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseHookArgs(args);

  if (
    options.list ||
    (!options.install && !options.uninstall && !options.preCommit && !options.prePush)
  ) {
    const hooks = listHooks();
    if (format === "json") {
      return { exitCode: ExitCode.Success, output: formatJson({ exitCode: 0, hooks }) };
    }
    let output = "🔗 **Git Hooks Status**\n\n";
    for (const h of hooks) {
      const status = h.installed ? (h.isQodex ? "✅ qodex" : "⚠️ custom") : "❌ not installed";
      output += `- **${h.hook}**: ${status}\n`;
    }
    return { exitCode: ExitCode.Success, output };
  }

  const results: { hook: string; success: boolean; message: string }[] = [];

  if (options.install) {
    const hooksToInstall = [];
    if (options.preCommit || (!options.preCommit && !options.prePush)) {
      hooksToInstall.push("pre-commit");
    }
    if (options.prePush || (!options.preCommit && !options.prePush)) {
      hooksToInstall.push("pre-push");
    }

    for (const hook of hooksToInstall) {
      const result = await installHook(hook);
      results.push({ hook, ...result });
    }
  }

  if (options.uninstall) {
    const hooksToUninstall = [];
    if (options.preCommit || (!options.preCommit && !options.prePush)) {
      hooksToUninstall.push("pre-commit");
    }
    if (options.prePush || (!options.preCommit && !options.prePush)) {
      hooksToUninstall.push("pre-push");
    }

    for (const hook of hooksToUninstall) {
      const result = await uninstallHook(hook);
      results.push({ hook, ...result });
    }
  }

  if (format === "json") {
    return { exitCode: ExitCode.Success, output: formatJson({ exitCode: 0, results }) };
  }

  let output = "";
  for (const r of results) {
    const icon = r.success ? "✅" : "❌";
    output += `${icon} ${r.hook}: ${r.message}\n`;
  }

  return { exitCode: ExitCode.Success, output };
}
