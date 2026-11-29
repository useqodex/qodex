# Qodex MCP Server - Client Configurations

This directory contains example MCP client configurations for the Qodex MCP Server.

## Available Configurations

| File              | Client      | Description                       |
| ----------------- | ----------- | --------------------------------- |
| `mcp.json`        | Generic     | Standard MCP configuration format |
| `mcp-vscode.json` | VS Code     | VS Code MCP extension format      |
| `mcp-cursor.json` | Cursor      | Cursor IDE MCP format             |
| `mcp-dev.json`    | Development | Local development configuration   |

## Usage

### VS Code

1. Install the MCP extension for VS Code
2. Copy `mcp-vscode.json` to your VS Code settings or workspace
3. Restart VS Code

Or add to your VS Code `settings.json`:

```json
{
  "mcp.servers": {
    "qodex": {
      "command": "npx",
      "args": ["@qodex/mcp"],
      "env": {
        "NODE_ENV": "production"
      }
    }
  }
}
```

### Cursor

1. Open Cursor Settings
2. Go to MCP Servers
3. Add new server with the configuration from `mcp-cursor.json`

Or add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "qodex": {
      "command": "npx",
      "args": ["@qodex/mcp"],
      "env": {
        "NODE_ENV": "production"
      }
    }
  }
}
```

### Generic MCP Client

Most MCP clients use the standard format in `mcp.json`. Copy this file to your client's configuration directory.

### Local Development

For local development, use `mcp-dev.json` and update the `cwd` path to your local clone:

```json
{
  "mcpServers": {
    "qodex-dev": {
      "command": "node",
      "args": ["dist/index.js"],
      "cwd": "/path/to/your/qodex/packages/mcp",
      "env": {
        "NODE_ENV": "development",
        "LOG_LEVEL": "debug"
      }
    }
  }
}
```

## Available Tools

Once connected, the following tools are available:

- `qodex_scan` - Scan repository for dependencies
- `qodex_inspect` - Inspect package metadata from registry
- `qodex_graph` - Get dependency graph in various formats
- `qodex_versions` - Get available version candidates
- `qodex_plan_update` - Create update plan
- `qodex_execute_update` - Execute update plan
- `qodex_risk_scan` - Scan for security advisories
- `qodex_ci_analyze` - Analyze CI/CD logs
- `qodex_review` - Review dependency/source changes
- `qodex_policy_evaluate` - Evaluate against policies
- `qodex_intelligence_scan` - Analyze code impact
- `qodex_mutation_approval` - Approve/reject update execution

## Agent Skills

The following agent skills are available for coding agents:

- `dependency-analyst` - Analyze and manage dependency updates
- `ci-regression-analyst` - Analyze CI/CD regressions
- `code-reviewer` - Review dependency and source changes
- `policy-enforcer` - Enforce security and update policies
- `update-orchestrator` - Orchestrate complete update workflow
- `intelligence-analyst` - Analyze code impact of changes

Skills can be invoked by name in compatible agents.
