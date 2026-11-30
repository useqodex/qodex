// qodex config - View and modify Qodex configuration

import type { QodexConfig } from "../config.js";
import { defaultConfig, getConfigValue } from "../config.js";
import { ExitCode } from "../exit-codes.js";
import { formatJson } from "../output.js";

export interface ConfigOptions {
  get?: string | undefined;
  set?: string | undefined;
  value?: string | undefined;
  list?: boolean;
  edit?: boolean;
  reset?: boolean;
  format?: "json" | "markdown" | undefined;
}

function parseConfigArgs(args: string[]): ConfigOptions {
  const options: ConfigOptions = {};

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--get" || arg === "-g") {
      options.get = args[++i];
    } else if (arg === "--set" || arg === "-s") {
      options.set = args[++i];
      options.value = args[++i];
    } else if (arg === "--list" || arg === "-l") {
      options.list = true;
    } else if (arg === "--edit" || arg === "-e") {
      options.edit = true;
    } else if (arg === "--reset" || arg === "-r") {
      options.reset = true;
    } else if (arg === "--format") {
      options.format = args[++i] as "json" | "markdown";
    }
  }

  return options;
}

function setNestedValue(obj: Record<string, unknown>, path: string, value: unknown): void {
  const keys = path.split(".");
  let current: Record<string, unknown> = obj;

  for (let i = 0; i < keys.length - 1; i++) {
    const key = keys[i];
    if (key === undefined) continue;
    if (!(key in current) || typeof current[key] !== "object" || current[key] === null) {
      current[key] = {};
    }
    current = current[key] as Record<string, unknown>;
  }

  const lastKey = keys[keys.length - 1];
  if (lastKey !== undefined) {
    current[lastKey] = value;
  }
}

function parseConfigValue(value: string): unknown {
  // Try to parse as JSON first
  try {
    return JSON.parse(value);
  } catch {
    // Return as string
    return value;
  }
}

async function writeConfigFile(configPath: string, config: QodexConfig): Promise<void> {
  const fs = await import("node:fs/promises");
  const content = JSON.stringify(config, null, 2);
  await fs.writeFile(configPath, content, "utf-8");
}

async function findConfigFile(startPath: string): Promise<string | undefined> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");

  let currentDir = startPath;
  const root = path.parse(currentDir).root;

  while (currentDir !== root) {
    const configPath = path.join(currentDir, "qodex.config.json");
    try {
      await fs.access(configPath);
      return configPath;
    } catch {
      currentDir = path.dirname(currentDir);
    }
  }

  return undefined;
}

async function openInEditor(filePath: string): Promise<void> {
  const { spawn } = await import("node:child_process");
  const editor = process.env.EDITOR || process.env.VISUAL || "code";

  return new Promise((resolve, reject) => {
    const child = spawn(editor, [filePath], { stdio: "inherit" });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`Editor exited with code ${code}`));
    });
    child.on("error", reject);
  });
}

export async function cmdConfig(
  args: string[],
  format: "json" | "markdown" | undefined,
  _dryRun: boolean,
  config: QodexConfig,
  _progressEnabled: boolean,
  _diagnostics: unknown,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const options = parseConfigArgs(args);
  const rootPath = process.cwd();

  // Find or create config file
  let configPath = await findConfigFile(rootPath);

  if (!configPath && (options.set || options.reset || options.edit)) {
    const path = await import("node:path");
    configPath = path.join(rootPath, "qodex.config.json");
  }

  if (options.reset) {
    if (!configPath) {
      return { exitCode: ExitCode.GeneralError, output: "No configuration file to reset" };
    }

    await writeConfigFile(configPath, defaultConfig);
    return {
      exitCode: ExitCode.Success,
      output:
        format === "json"
          ? formatJson({ exitCode: 0, message: "Configuration reset to defaults", configPath })
          : `✅ Configuration reset to defaults at ${configPath}`,
    };
  }

  if (options.edit) {
    if (!configPath) {
      // Create default config first
      configPath = (await import("node:path")).join(rootPath, "qodex.config.json");
      await writeConfigFile(configPath, defaultConfig);
    }

    try {
      await openInEditor(configPath);
      return {
        exitCode: ExitCode.Success,
        output: `Opened ${configPath} in editor`,
      };
    } catch (error) {
      return {
        exitCode: ExitCode.GeneralError,
        output: `Failed to open editor: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }

  if (options.get) {
    const value = getConfigValue(config, options.get, undefined);
    if (value === undefined) {
      return {
        exitCode: ExitCode.GeneralError,
        output:
          format === "json"
            ? formatJson({ exitCode: 1, error: `Config key not found: ${options.get}` })
            : `❌ Config key not found: ${options.get}`,
      };
    }

    return {
      exitCode: ExitCode.Success,
      output:
        format === "json"
          ? formatJson({ exitCode: 0, key: options.get, value })
          : `${options.get} = ${JSON.stringify(value)}`,
    };
  }

  if (options.set) {
    if (!configPath) {
      configPath = (await import("node:path")).join(rootPath, "qodex.config.json");
    }

    // Load existing config or use default
    let currentConfig = config;
    if (configPath) {
      try {
        const fs = await import("node:fs/promises");
        const content = await fs.readFile(configPath, "utf-8");
        currentConfig = JSON.parse(content);
      } catch {
        currentConfig = defaultConfig;
      }
    }

    // Set the value
    if (options.value !== undefined) {
      setNestedValue(
        currentConfig as Record<string, unknown>,
        options.set,
        parseConfigValue(options.value),
      );

      // Write back
      if (configPath !== undefined) {
        await writeConfigFile(configPath, currentConfig);
      }
    }

    return {
      exitCode: ExitCode.Success,
      output:
        format === "json"
          ? formatJson({
              exitCode: 0,
              message: `Set ${options.set} = ${options.value}`,
              configPath,
            })
          : `✅ Set ${options.set} = ${options.value} in ${configPath}`,
    };
  }

  // Default: list all config
  if (options.list || (!options.get && !options.set && !options.edit && !options.reset)) {
    return {
      exitCode: ExitCode.Success,
      output: formatConfig(config, format ?? "markdown"),
    };
  }

  return { exitCode: ExitCode.Success, output: "" };
}

function formatConfig(config: QodexConfig, format: "json" | "markdown"): string {
  if (format === "json") {
    return formatJson({ exitCode: 0, config });
  }

  let output = "⚙️ **Qodex Configuration**\n\n";

  for (const [section, values] of Object.entries(config)) {
    output += `### ${section.charAt(0).toUpperCase() + section.slice(1)}\n`;
    output += "```json\n";
    output += JSON.stringify(values, null, 2);
    output += "\n```\n\n";
  }

  return output;
}
