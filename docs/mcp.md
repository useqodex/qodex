# Qodex MCP Server

The Qodex MCP Server exposes Qodex operations to coding agents via the Model Context Protocol (MCP).

## Quick Start

```bash
# Run via npx (recommended)
npx @qodex/mcp

# Or run locally after build
node packages/mcp/dist/index.js
```

## Available Tools

| Tool                      | Description                                                 |
| ------------------------- | ----------------------------------------------------------- |
| `qodex_scan`              | Scan repository for dependencies and build dependency graph |
| `qodex_inspect`           | Inspect package metadata from registry                      |
| `qodex_graph`             | Get dependency graph (JSON, Mermaid, DOT)                   |
| `qodex_versions`          | Get available version candidates for a package              |
| `qodex_plan_update`       | Create update plan with strategy (patch/minor/major/latest) |
| `qodex_execute_update`    | Execute update plan                                         |
| `qodex_risk_scan`         | Scan for security advisories and risk findings              |
| `qodex_ci_analyze`        | Analyze CI/CD logs for regressions and failures             |
| `qodex_review`            | Review dependency and source changes in a PR                |
| `qodex_policy_evaluate`   | Evaluate repository against policies                        |
| `qodex_intelligence_scan` | Analyze code impact: breaking changes, test mapping         |
| `qodex_mutation_approval` | Approve or reject update plan execution                     |

## Agent Skills

Pre-defined agent skills for coding agents:

| Skill                   | Description                               | Tools                                                                     |
| ----------------------- | ----------------------------------------- | ------------------------------------------------------------------------- |
| `dependency-analyst`    | Analyze and manage dependency updates     | scan, inspect, versions, risk_scan, plan_update, mutation_approval        |
| `ci-regression-analyst` | Analyze CI/CD regressions and flaky tests | ci_analyze, scan, risk_scan                                               |
| `code-reviewer`         | Review dependency and source changes      | review, scan, risk_scan, ci_analyze, intelligence_scan                    |
| `policy-enforcer`       | Enforce security and update policies      | scan, risk_scan, policy_evaluate                                          |
| `update-orchestrator`   | Orchestrate complete update workflow      | scan, versions, risk_scan, plan_update, execute_update, mutation_approval |
| `intelligence-analyst`  | Analyze code impact of dependency changes | intelligence_scan, scan, versions                                         |

## Client Configuration

### VS Code (`mcp-vscode.json`)

```json
{
  "servers": {
    "qodex": {
      "command": "npx",
      "args": ["@qodex/mcp"],
      "env": { "NODE_ENV": "production" }
    }
  }
}
```

### Cursor (`mcp-cursor.json`)

```json
{
  "mcpServers": {
    "qodex": {
      "command": "npx",
      "args": ["@qodex/mcp"],
      "env": { "NODE_ENV": "production" }
    }
  }
}
```

### Generic (`mcp.json`)

```json
{
  "mcpServers": {
    "qodex": {
      "command": "npx",
      "args": ["@qodex/mcp"],
      "env": { "NODE_ENV": "production" }
    }
  }
}
```

### Local Development (`mcp-dev.json`)

```json
{
  "mcpServers": {
    "qodex-dev": {
      "command": "node",
      "args": ["dist/index.js"],
      "cwd": "/path/to/qodex/packages/mcp",
      "env": {
        "NODE_ENV": "development",
        "LOG_LEVEL": "debug"
      }
    }
  }
}
```

## Tool Details

### qodex_scan

Scan a repository for dependencies.

```typescript
{
  rootPath: string;
  includeTransitive?: boolean; // default: true
  includeDev?: boolean;        // default: true
  includeOptional?: boolean;   // default: false
}
```

### qodex_inspect

Inspect package metadata from registry.

```typescript
{
  packageName: string;
  registry?: string; // default: https://registry.npmjs.org
}
```

### qodex_versions

Get version candidates for a package.

```typescript
{
  packageName: string;
  currentVersion: string;
  strategy?: "patch" | "minor" | "major" | "latest"; // default: "latest"
  registry?: string;
}
```

### qodex_plan_update

Create update plan.

```typescript
{
  rootPath: string;
  strategy?: "patch" | "minor" | "major" | "latest"; // default: "latest"
  exclude?: string[];
  includeDev?: boolean; // default: true
  dryRun?: boolean;     // default: true
}
```

### qodex_risk_scan

Scan for security advisories.

```typescript
{
  rootPath: string;
  includeTransitive?: boolean; // default: true
  severityThreshold?: "critical" | "high" | "medium" | "low"; // default: "medium"
}
```

### qodex_ci_analyze

Analyze CI/CD logs.

```typescript
{
  rootPath: string;
  workflowRunId?: string;
  logsPath?: string;
  junitPaths?: string[];
}
```

### qodex_review

Review dependency and source changes.

```typescript
{
  rootPath: string;
  baseCommit: string;
  headCommit: string;
  dependencyChanges?: unknown[];
  riskFindings?: unknown[];
  ciFindings?: unknown[];
}
```

### qodex_intelligence_scan

Analyze code impact of changes.

```typescript
{
  rootPath: string;
  baseCommit?: string;
  headCommit?: string;
}
```

### qodex_mutation_approval

Approve or reject update execution.

```typescript
{
  rootPath: string;
  plan: UpdatePlan;
  action: "approve" | "reject";
  reason?: string; // required if action is "reject"
}
```

## Development

```bash
# Build
cd packages/mcp && npm run build

# Type check
npm run check-types

# Lint
npm run lint

# Test
npm run test
```

## Architecture

- **STDIO Transport**: Uses `@modelcontextprotocol/sdk` v1.x
- **Tools**: 12 tools covering scan, inspect, graph, versions, plan, execute, risk, CI, review, policy, intelligence, mutation approval
- **Skills**: 6 agent skills with system prompts
- **Dependencies**: @qodex/domain, @qodex/graph, @qodex/registry, @qodex/updates, @qodex/risk, @qodex/ci, @qodex/intelligence, @qodex/review
