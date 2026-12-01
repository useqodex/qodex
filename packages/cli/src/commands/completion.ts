// qodex completion - Generate shell completion scripts

import { ExitCode } from "../exit-codes.js";

const commands = [
  "scan",
  "inspect",
  "graph",
  "versions",
  "update",
  "diff",
  "explain",
  "risk",
  "report",
  "policy",
  "ci",
  "reachability",
  "review",
  "init",
  "config",
  "completion",
];

const globalOptions = [
  "--format",
  "--dry-run",
  "--progress",
  "--no-progress",
  "--offline",
  "--config",
  "--help",
  "--version",
];

const commandOptions: Record<string, string[]> = {
  scan: ["--include-transitive", "--include-dev", "--include-optional"],
  inspect: ["--registry"],
  graph: ["--format", "--depth", "--focus"],
  versions: ["--strategy", "--registry"],
  update: ["--strategy", "--exclude", "--include-dev", "--dry-run"],
  diff: ["--base", "--head"],
  explain: [],
  risk: ["--include-transitive", "--severity-threshold"],
  report: ["--type", "--output"],
  policy: ["--policy"],
  ci: ["--workflow-run-id", "--logs-path", "--junit-paths"],
  review: ["--base-commit", "--head-commit"],
  init: ["--force", "--no-hooks"],
  config: ["--get", "--set", "--list", "--edit", "--reset", "--format"],
  completion: ["--shell", "--install"],
};

function generateBashCompletion(): string {
  return `# qodex bash completion
_qodex_completion() {
  local cur prev opts
  COMPREPLY=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"

  # Global options
  local global_opts="${globalOptions.join(" ")}"

  # Commands
  local commands="${commands.join(" ")}"

  # Complete commands
  if [[ \${COMP_CWORD} -eq 1 ]]; then
    COMPREPLY=( $(compgen -W "\${commands}" -- \${cur}) )
    return 0
  fi

  # Complete global options
  if [[ \${cur} == -* ]]; then
    COMPREPLY=( $(compgen -W "\${global_opts}" -- \${cur}) )
    return 0
  fi

  # Command-specific options
  local cmd="\${COMP_WORDS[1]}"
  local cmd_opts="\${commandOptions[cmd] || ''}"
  if [[ \${cmd_opts} ]]; then
    COMPREPLY=( $(compgen -W "\${cmd_opts}" -- \${cur}) )
    return 0
  fi

  return 0
}

complete -F _qodex_completion qodex
`;
}

function generateZshCompletion(): string {
  return `# qodex zsh completion
#compdef qodex

_qodex() {
  local -a commands
  local -a global_opts
  local -a completions
  local -a response
  local curcontext="$curcontext" context state state_descr line

  _arguments -C \\
    '${globalOptions.join(" ")}' \\
    '*:command:->cmds' \\
    '*::arg:->args'

  case $state in
    cmds)
      commands=(
        ${commands.map((c) => `"${c}:${getCommandDescription(c)}"`).join(" ")}
      )
      _describe -t commands "qodex commands" commands
      ;;
    args)
      case $words[1] in
${Object.entries(commandOptions)
  .map(
    ([cmd, opts]) =>
      `        ${cmd})
          _arguments ${opts.map((o) => `'${o}'`).join(" ")}
          ;;`,
  )
  .join("\n")}
      esac
      ;;
  esac
}

compdef _qodex qodex
`;
}

function getCommandDescription(cmd: string): string {
  const descriptions: Record<string, string> = {
    scan: "Scan repository for dependencies",
    inspect: "Inspect a package",
    graph: "View dependency graph",
    versions: "Discover available versions",
    update: "Plan and apply dependency updates",
    diff: "Show diff between states",
    explain: "Explain a finding",
    risk: "Analyze dependency risk",
    report: "Generate reports",
    policy: "Check policies",
    ci: "Analyze CI results",
    review: "Review changes",
    init: "Initialize Qodex in repository",
    config: "View/modify configuration",
    completion: "Generate shell completion",
  };
  return descriptions[cmd] || "";
}

function generateFishCompletion(): string {
  return `# qodex fish completion
complete -c qodex -f -n "__fish_use_subcommand" -a "${commands.join(" ")}"

# Global options
complete -c qodex -f -n "not __fish_seen_subcommand" -l format -d "Output format (json/markdown)" -a "json markdown"
complete -c qodex -f -n "not __fish_seen_subcommand" -s d -l dry-run -d "Plan without applying changes"
complete -c qodex -f -n "not __fish_seen_subcommand" -l progress -d "Enable progress output"
complete -c qodex -f -n "not __fish_seen_subcommand" -l no-progress -d "Disable progress output"
complete -c qodex -f -n "not __fish_seen_subcommand" -l offline -d "Use cached data only"
complete -c qodex -f -n "not __fish_seen_subcommand" -l config -d "Path to config file"
complete -c qodex -f -n "not __fish_seen_subcommand" -s h -l help -d "Show help"
complete -c qodex -f -n "not __fish_seen_subcommand" -s V -l version -d "Show version"
`;
}

function generatePowerShellCompletion(): string {
  return `Register-ArgumentCompleter -Native -CommandName qodex -ScriptBlock {
  param($commandName, $wordToComplete, $cursorPosition)

  $commands = @(${commands.map((c) => `"${c}"`).join(", ")})
  $globalOpts = @(${globalOptions.map((o) => `"${o}"`).join(", ")})

  # Get the current command line
  $line = $wordToComplete

  # If we're at the first position, complete commands
  if ($cursorPosition -le 6) {
    $commands | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
      [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
    }
    return
  }

  # Complete global options
  if ($wordToComplete -like '-*') {
    $globalOpts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
      [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
    }
    return
  }

  # Command-specific completions would go here
}
`;
}

export async function cmdCompletion(
  args: string[],
  _format: "json" | "markdown" | undefined,
  _dryRun: boolean,
  _config: unknown,
  _progressEnabled: boolean,
  _diagnostics: unknown,
): Promise<{ exitCode: ExitCode; output?: string }> {
  const parsedArgs = parseCompletionArgs(args);
  const shell = parsedArgs.shell ?? detectShell();

  let output: string;

  switch (shell) {
    case "bash":
      output = generateBashCompletion();
      break;
    case "zsh":
      output = generateZshCompletion();
      break;
    case "fish":
      output = generateFishCompletion();
      break;
    case "powershell":
      output = generatePowerShellCompletion();
      break;
    default:
      return {
        exitCode: ExitCode.GeneralError,
        output: `Unsupported shell: ${shell}. Supported: bash, zsh, fish, powershell`,
      };
  }

  if (parsedArgs.install) {
    const installed = await installCompletion(shell, output);
    if (installed) {
      return { exitCode: ExitCode.Success, output: `Completion installed for ${shell}` };
    } else {
      return {
        exitCode: ExitCode.GeneralError,
        output: `Failed to install completion for ${shell}`,
      };
    }
  }

  return { exitCode: ExitCode.Success, output };
}

function parseCompletionArgs(args: string[]): { shell?: string; install: boolean } {
  let shell: string | undefined;
  let install = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--shell" || arg === "-s") {
      shell = args[++i];
    } else if (arg === "--install" || arg === "-i") {
      install = true;
    }
  }

  return shell !== undefined ? { shell, install } : { install };
}

function detectShell(): string {
  const shell = process.env.SHELL || "";
  if (shell.includes("zsh")) return "zsh";
  if (shell.includes("fish")) return "fish";
  if (shell.includes("bash")) return "bash";
  if (process.platform === "win32") return "powershell";
  return "bash";
}

async function installCompletion(shell: string, content: string): Promise<boolean> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const os = await import("node:os");

  try {
    switch (shell) {
      case "bash": {
        const bashrc = path.join(os.homedir(), ".bashrc");
        const marker = "# qodex completion";
        let contentStr = await fs.readFile(bashrc, "utf-8").catch(() => "");
        if (!contentStr.includes(marker)) {
          contentStr += `\n${marker}\nsource <(qodex completion --shell bash)\n`;
          await fs.writeFile(bashrc, contentStr);
        }
        return true;
      }
      case "zsh": {
        const zshrc = path.join(os.homedir(), ".zshrc");
        const marker = "# qodex completion";
        let contentStr = await fs.readFile(zshrc, "utf-8").catch(() => "");
        if (!contentStr.includes(marker)) {
          contentStr += `\n${marker}\nsource <(qodex completion --shell zsh)\n`;
          await fs.writeFile(zshrc, contentStr);
        }
        return true;
      }
      case "fish": {
        const fishDir = path.join(os.homedir(), ".config", "fish", "completions");
        await fs.mkdir(fishDir, { recursive: true });
        const completionFile = path.join(fishDir, "qodex.fish");
        await fs.writeFile(completionFile, content);
        return true;
      }
      case "powershell": {
        const profilePath = path.join(
          os.homedir(),
          "Documents",
          "WindowsPowerShell",
          "Microsoft.PowerShell_profile.ps1",
        );
        const marker = "# qodex completion";
        let contentStr = await fs.readFile(profilePath, "utf-8").catch(() => "");
        if (!contentStr.includes(marker)) {
          contentStr += `\n${marker}\n${content}\n`;
          await fs.writeFile(profilePath, contentStr);
        }
        return true;
      }
    }
    return false;
  } catch {
    return false;
  }
}
