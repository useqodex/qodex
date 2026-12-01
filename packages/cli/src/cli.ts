import { pathToFileURL } from "node:url";
import {
  createDiagnostics,
  type Diagnostics,
  type DiagnosticsOptions,
} from "@qodex/common/diagnostics";
import { cmdCi } from "./commands/ci.js";
import { cmdCompletion } from "./commands/completion.js";
import { cmdConfig } from "./commands/config.js";
import { cmdDiff } from "./commands/diff.js";
import { cmdExplain } from "./commands/explain.js";
import { cmdGraph } from "./commands/graph.js";
import { cmdHooks } from "./commands/hooks.js";
import { cmdInit } from "./commands/init.js";
import { cmdInspect } from "./commands/inspect.js";
import { cmdKnowledge } from "./commands/knowledge.js";
import { cmdOffline } from "./commands/offline.js";
import { cmdPolicy } from "./commands/policy.js";
import { cmdReachability } from "./commands/reachability.js";
import { cmdReport } from "./commands/report.js";
import { cmdReview } from "./commands/review.js";
import { cmdRisk } from "./commands/risk.js";
import { cmdScan } from "./commands/scan.js";
import { cmdUpdate } from "./commands/update.js";
import { cmdVersions } from "./commands/versions.js";
import { loadConfig } from "./config.js";
import { ExitCode } from "./exit-codes.js";
import { formatJson } from "./output.js";
import { endProgress, isProgressEnabled, startProgress } from "./progress.js";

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

export function parseArgs(argv: string[]): ParsedArgs {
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
      result.args.push(arg);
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
  reachability      Trace dependency imports to application entrypoints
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
  qodex reachability --findings qodex-risk-result.json --format json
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
      case "reachability":
        return cmdReachability(parsed.args, format, diagnostics);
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

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((exitCode) => {
      process.exitCode = exitCode;
    })
    .catch((error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = ExitCode.GeneralError;
    });
}
