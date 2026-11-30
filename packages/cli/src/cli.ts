import {
  createDiagnostics,
  type Diagnostics,
  type DiagnosticsOptions,
} from "@qodex/common/diagnostics";
import { cmdCi } from "./commands/ci";
import { cmdCompletion } from "./commands/completion";
import { cmdConfig } from "./commands/config";
import { cmdDiff } from "./commands/diff";
import { cmdExplain } from "./commands/explain";
import { cmdGraph } from "./commands/graph";
import { cmdHooks } from "./commands/hooks";
import { cmdInit } from "./commands/init";
import { cmdInspect } from "./commands/inspect";
import { cmdKnowledge } from "./commands/knowledge";
import { cmdOffline } from "./commands/offline";
import { cmdPolicy } from "./commands/policy";
import { cmdReport } from "./commands/report";
import { cmdReview } from "./commands/review";
import { cmdRisk } from "./commands/risk";
import { cmdScan } from "./commands/scan";
import { cmdUpdate } from "./commands/update";
import { cmdVersions } from "./commands/versions";
import { loadConfig } from "./config";
import { ExitCode } from "./exit-codes";
import { formatJson } from "./output";
import { endProgress, isProgressEnabled, startProgress } from "./progress";

interface ParsedArgs {
  command: string | undefined;
  args: string[];
  format: "json" | "markdown" | undefined;
  help: boolean;
  version: boolean;
  dryRun: boolean;
  progress: boolean | undefined;
  offline: boolean | undefined;
  configPath: string | undefined;
}

function parseArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = {
    command: undefined,
    args: [],
    format: undefined,
    help: false,
    version: false,
    dryRun: false,
    progress: undefined,
    offline: undefined,
    configPath: undefined,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;
    if (arg === "--help" || arg === "-h") {
      result.help = true;
    } else if (arg === "--version" || arg === "-V") {
      result.version = true;
    } else if (arg === "--format") {
      const next = argv[i + 1];
      if (next === "json" || next === "markdown") {
        result.format = next;
        i++;
      }
    } else if (arg === "--dry-run") {
      result.dryRun = true;
    } else if (arg === "--progress") {
      result.progress = true;
    } else if (arg === "--no-progress") {
      result.progress = false;
    } else if (arg === "--offline") {
      result.offline = true;
    } else if (arg === "--config") {
      result.configPath = argv[i + 1];
      i++;
    } else if (arg.startsWith("--")) {
      // Unknown option, skip
    } else if (!result.command) {
      result.command = arg;
    } else {
      result.args.push(arg);
    }
  }

  return result;
}

function printHelp(): void {
  console.log(`qodex - Independent dependency management ecosystem

Usage:
  qodex <command> [options]

Commands:
  scan              Scan repository for dependencies
  inspect <pkg>     Inspect a package
  graph             View dependency graph
  versions <pkg>    Discover available versions
  update            Plan and apply dependency updates
  update --dry-run  Plan updates without applying
  diff              Show diff between states
  explain <id>      Explain a finding
  risk              Analyze dependency risk
  report            Generate reports
  policy            Check policies
  ci                Analyze CI results
  review            Review changes
  init              Initialize Qodex in repository
  config            View/modify configuration
  completion        Generate shell completion
  hooks             Manage Git hooks
  offline           Manage offline mode
  knowledge         Manage local knowledge index

Options:
  --format <json|markdown>  Output format
  --dry-run                 Plan without applying changes
  --progress                Enable progress output
  --no-progress             Disable progress output
  --offline                 Use cached data only
  --config <path>           Path to config file
  --help, -h                Show help
  --version, -V             Show version

Examples:
  qodex scan
  qodex inspect lodash
  qodex update --dry-run --format json
  qodex update --progress --offline
  qodex init --force
  qodex config --get cli.format
  qodex completion --shell bash --install
  qodex hooks --install --pre-commit
  qodex offline --enable
  qodex knowledge --build
  qodex knowledge --query "useState"`);
}

function printVersion(): void {
  console.log("qodex 0.1.0");
}

function createDiagnosticsInstance(options?: DiagnosticsOptions): Diagnostics {
  return createDiagnostics("cli", options);
}

async function runCommand(
  parsed: ParsedArgs,
  config: Awaited<ReturnType<typeof loadConfig>>,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const format = parsed.format ?? config.cli?.format;
  const progressEnabled = isProgressEnabled({
    enabled: parsed.progress ?? config.cli?.progress ?? true,
    format,
  });

  const diagnostics = createDiagnosticsInstance({
    minLevel: config.cli?.verbose ? "debug" : "info",
  });

  if (progressEnabled) {
    startProgress("Initializing", { enabled: true, format });
  }

  try {
    switch (parsed.command) {
      case "scan":
        return cmdScan(parsed.args, format, parsed.dryRun, config, progressEnabled, diagnostics);
      case "inspect":
        return cmdInspect(parsed.args, format, config, progressEnabled, diagnostics);
      case "graph":
        return cmdGraph(parsed.args, format, config, progressEnabled, diagnostics);
      case "versions":
        return cmdVersions(parsed.args, format, config, progressEnabled, diagnostics);
      case "update":
        return cmdUpdate(parsed.args, format, parsed.dryRun, config, progressEnabled, diagnostics);
      case "diff":
        return cmdDiff(parsed.args, format, config, progressEnabled, diagnostics);
      case "explain":
        return cmdExplain(parsed.args, format, config, progressEnabled, diagnostics);
      case "risk":
        return cmdRisk(parsed.args, format, config, progressEnabled, diagnostics);
      case "report":
        return cmdReport(parsed.args, format, config, progressEnabled, diagnostics);
      case "policy":
        return cmdPolicy(parsed.args, format, config, progressEnabled, diagnostics);
      case "ci":
        return cmdCi(parsed.args, format, config, progressEnabled, diagnostics);
      case "review":
        return cmdReview(parsed.args, format, config, progressEnabled, diagnostics);
      case "init":
        return cmdInit(parsed.args, format, parsed.dryRun, config, progressEnabled, diagnostics);
      case "config":
        return cmdConfig(parsed.args, format, parsed.dryRun, config, progressEnabled, diagnostics);
      case "completion":
        return cmdCompletion(
          parsed.args,
          format,
          parsed.dryRun,
          config,
          progressEnabled,
          diagnostics,
        );
      case "hooks":
        return cmdHooks(parsed.args, format, parsed.dryRun, config, progressEnabled, diagnostics);
      case "offline":
        return cmdOffline(parsed.args, format, parsed.dryRun, config, progressEnabled, diagnostics);
      case "knowledge":
        return cmdKnowledge(
          parsed.args,
          format,
          parsed.dryRun,
          config,
          progressEnabled,
          diagnostics,
        );
      default:
        return {
          exitCode: ExitCode.Misuse,
          output: "Unknown command. Run 'qodex --help' for usage.",
        };
    }
  } finally {
    if (progressEnabled) {
      endProgress(true);
    }
  }
}

export async function main(argv: string[]): Promise<number> {
  const parsed = parseArgs(argv);

  if (parsed.version) {
    printVersion();
    return ExitCode.Success;
  }

  if (parsed.help || !parsed.command) {
    printHelp();
    return ExitCode.Success;
  }

  const config = await loadConfig(parsed.configPath ?? process.cwd());

  // Apply offline mode from CLI flag or config
  if (parsed.offline ?? config.cli?.offline) {
    // Set env var for downstream use
    process.env.QODEX_OFFLINE = "true";
  }

  const result = await runCommand(parsed, config);

  if (result.output) {
    if (parsed.format === "json") {
      console.log(
        formatJson({
          exitCode: result.exitCode,
          output: result.output,
        }),
      );
    } else {
      console.log(result.output);
    }
  }

  return result.exitCode;
}
