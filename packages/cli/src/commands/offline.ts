// qodex offline - Offline mode support

import { ExitCode } from "../exit-codes.js";
import { formatJson } from "../output.js";

export interface OfflineOptions {
  enable?: boolean | undefined;
  disable?: boolean | undefined;
  status?: boolean | undefined;
  clear?: boolean | undefined;
  cacheDir?: string | undefined;
  format?: "json" | "markdown" | undefined;
}

function parseOfflineArgs(args: string[]): OfflineOptions {
  const options: OfflineOptions = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--enable" || arg === "-e") {
      options.enable = true;
    } else if (arg === "--disable" || arg === "-d") {
      options.disable = true;
    } else if (arg === "--status" || arg === "-s") {
      options.status = true;
    } else if (arg === "--clear" || arg === "-c") {
      options.clear = true;
    } else if (arg === "--cache-dir") {
      options.cacheDir = args[++i];
    } else if (arg === "--format") {
      options.format = args[++i] as "json" | "markdown";
    }
  }

  return options;
}

const DEFAULT_CACHE_DIR = ".qodex/cache";

function getCacheDir(customDir?: string): string {
  const path = require("node:path");
  return path.resolve(process.cwd(), customDir ?? DEFAULT_CACHE_DIR);
}

async function getCacheStatus(cacheDir?: string): Promise<{
  enabled: boolean;
  cacheDir: string;
  exists: boolean;
  size: number;
  entries: number;
  lastUpdated: string | null;
}> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  const resolvedDir = getCacheDir(cacheDir);
  let exists = false;
  let size = 0;
  let entries = 0;
  let lastUpdated: string | null = null;

  try {
    const stats = await fs.stat(resolvedDir);
    exists = stats.isDirectory();
    if (exists) {
      const files = await fs.readdir(resolvedDir, { recursive: true });
      entries = files.filter((f: string) => !f.endsWith("/")).length;
      for (const file of files) {
        if (!file.endsWith("/")) {
          try {
            const stat = await fs.stat(path.join(resolvedDir, file));
            size += stat.size;
            if (!lastUpdated || stat.mtime > new Date(lastUpdated)) {
              lastUpdated = stat.mtime.toISOString();
            }
          } catch {
            // ignore
          }
        }
      }
    }
  } catch {
    // directory doesn't exist
  }

  return {
    enabled: process.env.QODEX_OFFLINE === "true",
    cacheDir: resolvedDir,
    exists,
    size,
    entries,
    lastUpdated,
  };
}

async function clearCache(cacheDir?: string): Promise<{ success: boolean; message: string }> {
  const fs = await import("node:fs/promises");
  const _path = await import("node:path");

  const resolvedDir = getCacheDir(cacheDir);

  try {
    await fs.rm(resolvedDir, { recursive: true, force: true });
    return { success: true, message: `Cleared cache at ${resolvedDir}` };
  } catch (error) {
    return {
      success: false,
      message: `Failed to clear cache: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

async function enableOfflineMode(): Promise<void> {
  process.env.QODEX_OFFLINE = "true";
}

async function disableOfflineMode(): Promise<void> {
  delete process.env.QODEX_OFFLINE;
}

export async function cmdOffline(
  args: string[],
  format: "json" | "markdown" | undefined,
  _dryRun: boolean,
  _config: unknown,
  _progressEnabled: boolean,
  _diagnostics: unknown,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseOfflineArgs(args);

  if (options.enable) {
    await enableOfflineMode();
    return {
      exitCode: ExitCode.Success,
      output:
        format === "json"
          ? formatJson({ exitCode: 0, message: "Offline mode enabled", offline: true })
          : "📴 Offline mode enabled. Qodex will use cached data only.",
    };
  }

  if (options.disable) {
    await disableOfflineMode();
    return {
      exitCode: ExitCode.Success,
      output:
        format === "json"
          ? formatJson({ exitCode: 0, message: "Offline mode disabled", offline: false })
          : "🌐 Offline mode disabled. Qodex will fetch remote data when needed.",
    };
  }

  if (options.clear) {
    const result = await clearCache(options.cacheDir);
    return {
      exitCode: result.success ? ExitCode.Success : ExitCode.GeneralError,
      output:
        format === "json"
          ? formatJson({ exitCode: result.success ? 0 : 1, message: result.message })
          : result.message,
    };
  }

  // Default: show status
  const status = await getCacheStatus(options.cacheDir);

  if (format === "json") {
    return {
      exitCode: ExitCode.Success,
      output: formatJson({ exitCode: 0, ...status }),
    };
  }

  const sizeMB = (status.size / 1024 / 1024).toFixed(2);
  let output = "📴 **Offline Mode Status**\n\n";
  output += `- **Enabled**: ${status.enabled ? "✅ Yes" : "❌ No"}\n`;
  output += `- **Cache Directory**: ${status.cacheDir}\n`;
  output += `- **Cache Exists**: ${status.exists ? "✅ Yes" : "❌ No"}\n`;
  if (status.exists) {
    output += `- **Cache Size**: ${sizeMB} MB (${status.entries} entries)\n`;
    output += `- **Last Updated**: ${status.lastUpdated ?? "Unknown"}\n`;
  }
  output += "\n**Usage**:\n";
  output += "- `qodex offline --enable` - Enable offline mode\n";
  output += "- `qodex offline --disable` - Disable offline mode\n";
  output += "- `qodex offline --clear` - Clear cache\n";
  output += "- `qodex offline --status` - Show this status\n";

  return { exitCode: ExitCode.Success, output };
}

export function isOfflineMode(): boolean {
  return process.env.QODEX_OFFLINE === "true";
}

export function getOfflineCacheDir(): string {
  return getCacheDir();
}
