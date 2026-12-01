# Qodex

Independent dependency management, intelligence, automation, and code review ecosystem.

Qodex enables developers to discover, update, analyze, test, review, and maintain software dependencies and related source code changes — locally first, without mandatory SaaS, dashboards, or cloud infrastructure.

## What Qodex does

- Discovers direct, transitive, dev, optional, peer, and workspace dependencies
- Builds and queries a typed dependency graph
- Discovers registry versions and plans safe dependency updates
- Executes updates through official package managers as controlled backends
- Regenerates and validates lockfiles
- Analyzes security advisories and dependency risk with explainable evidence
- Detects and classifies CI regressions
- Provides evidence-based dependency-aware code review
- Runs through a shared CLI, GitHub Action, MCP server, and agent skills

## Installation

Qodex is not yet published to the npm registry. The CLI is currently available from a source checkout:

```bash
git clone https://github.com/useqodex/qodex.git
cd qodex
npm ci
npm run build
node packages/cli/dist/cli.js --help
```

## Usage

```bash
# Scan a repository for dependencies
qodex scan

# Inspect a package
qodex inspect <package>

# View the dependency graph
qodex graph

# Discover available versions
qodex versions <package>

# Plan and apply updates (dry-run first)
qodex update --dry-run
qodex update --patch

# Analyze risk
qodex risk

# Analyze CI results
qodex ci analyze <file>

# Review changes
qodex review

# Generate reports
qodex report --format json
qodex report --format markdown
```

## Ecosystem

Initial ecosystem support: JavaScript, TypeScript, npm.  
Planned: pnpm, Yarn, Python, Rust, Go, Java, and more — each through an independent ecosystem adapter.

Qodex does not use Dependabot or Renovate as its updater. Qodex owns update discovery, planning, execution, validation, and recovery.

## Interfaces

- Local CLI (`qodex`)
- GitHub Action
- Native GitHub Job Summary components (headings, lists, links, collapsible details) and workflow annotations
- Pull Request comments and reviews
- MCP server (STDIO)
- Agent skills
- Reusable GitHub workflows

LLM is optional and never required for core operation.

## License

Apache-2.0

## Security

See [SECURITY.md](./SECURITY.md) for security policy and disclosure instructions.
