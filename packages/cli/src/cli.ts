import { cmdCi } from "./commands/ci";
import { cmdDiff } from "./commands/diff";
import { cmdExplain } from "./commands/explain";
import { cmdGraph } from "./commands/graph";
import { cmdInspect } from "./commands/inspect";
import { cmdPolicy } from "./commands/policy";
import { cmdReport } from "./commands/report";
import { cmdReview } from "./commands/review";
import { cmdRisk } from "./commands/risk";
import { cmdScan } from "./commands/scan";
import { cmdUpdate } from "./commands/update";
import { cmdVersions } from "./commands/versions";
import { ExitCode } from "./exit-codes";
import { formatJson } from "./output";

interface ParsedArgs {
  command: string | undefined;
  args: string[];
  format: "json" | "markdown" | undefined;
  help: boolean;
  version: boolean;
  dryRun: boolean;
}

function parseArgs(argv: string[]): ParsedArgs {
  const result: ParsedArgs = {
    command: undefined,
    args: [],
    format: undefined,
    help: false,
    version: false,
    dryRun: false,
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

Options:
  --format <json|markdown>  Output format
  --dry-run                 Plan without applying changes
  --help, -h                Show help
  --version, -V             Show version

Examples:
  qodex scan
  qodex inspect lodash
  qodex update --dry-run --format json`);
}

function printVersion(): void {
  console.log("qodex 0.1.0");
}

async function runCommand(parsed: ParsedArgs): Promise<{ exitCode: ExitCode; output?: string }> {
  switch (parsed.command) {
    case "scan":
      return cmdScan(parsed.args, parsed.format, parsed.dryRun);
    case "inspect":
      return cmdInspect(parsed.args, parsed.format);
    case "graph":
      return cmdGraph(parsed.args, parsed.format);
    case "versions":
      return cmdVersions(parsed.args, parsed.format);
    case "update":
      return cmdUpdate(parsed.args, parsed.format, parsed.dryRun);
    case "diff":
      return cmdDiff(parsed.args, parsed.format);
    case "explain":
      return cmdExplain(parsed.args, parsed.format);
    case "risk":
      return cmdRisk(parsed.args, parsed.format);
    case "report":
      return cmdReport(parsed.args, parsed.format);
    case "policy":
      return cmdPolicy(parsed.args, parsed.format);
    case "ci":
      return cmdCi(parsed.args, parsed.format);
    case "review":
      return cmdReview(parsed.args, parsed.format);
    default:
      return {
        exitCode: ExitCode.Misuse,
        output: "Unknown command. Run 'qodex --help' for usage.",
      };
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

  const result = await runCommand(parsed);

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
