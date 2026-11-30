# Qodex Reusable Workflows

This directory contains reusable GitHub Actions workflows for common Qodex operations.

## Available Workflows

### 1. Scan (`qodex-scan-reusable.yml`)

Scans a repository for dependencies.

**Usage:**

```yaml
jobs:
  scan:
    uses: qodex/.github/workflows/qodex-scan-reusable.yml@main
    with:
      node-version: "22.x"
      fail-on-findings: false
      output-format: "json"
    secrets:
      github-token: ${{ secrets.GITHUB_TOKEN }}
```

### 2. Risk Analysis (`qodex-risk-reusable.yml`)

Analyzes dependency risks.

**Usage:**

```yaml
jobs:
  risk:
    uses: qodex/.github/workflows/qodex-risk-reusable.yml@main
    with:
      node-version: "22.x"
      fail-on-risk: true
      risk-min-severity: "moderate"
    secrets:
      github-token: ${{ secrets.GITHUB_TOKEN }}
```

### 3. Update Planning (`qodex-update-reusable.yml`)

Plans and applies dependency updates.

**Usage:**

```yaml
jobs:
  update:
    uses: qodex/.github/workflows/qodex-update-reusable.yml@main
    with:
      node-version: "22.x"
      strategy: "balanced"
      dry-run: true
      create-pr: true
    secrets:
      github-token: ${{ secrets.GITHUB_TOKEN }}
```

### 4. Review (`qodex-review-reusable.yml`)

Reviews dependency changes in a PR.

**Usage:**

```yaml
jobs:
  review:
    uses: qodex/.github/workflows/qodex-review-reusable.yml@main
    with:
      node-version: "22.x"
      fail-on-breaking: true
    secrets:
      github-token: ${{ secrets.GITHUB_TOKEN }}
```

### 5. Full Pipeline (`qodex-full-reusable.yml`)

Complete pipeline combining all operations.

**Usage:**

```yaml
jobs:
  qodex-pipeline:
    uses: qodex/.github/workflows/qodex-full-reusable.yml@main
    with:
      node-version: "22.x"
      scan-fail-on-findings: false
      risk-fail-on-risk: true
      update-strategy: "balanced"
      update-dry-run: true
    secrets:
      github-token: ${{ secrets.GITHUB_TOKEN }}
```

## Inputs

All workflows support these common inputs:

| Input               | Description          | Default       |
| ------------------- | -------------------- | ------------- |
| `node-version`      | Node.js version      | `"22.x"`      |
| `config-path`       | Path to Qodex config | Auto-detected |
| `working-directory` | Working directory    | `"."`         |

## Outputs

Each workflow provides outputs for chaining:

- **Scan**: `findings-count`, `scan-result-path`
- **Risk**: `risk-score`, `risk-result-path`
- **Update**: `updates-planned`, `update-result-path`
- **Review**: `breaking-changes`, `review-result-path`

## Permissions

Workflows use least-privilege permissions:

- `contents: read` - Required for checkout
- `pull-requests: write` - For PR comments and creation
- `checks: write` - For GitHub Checks annotations
- `security-events: write` - For code scanning alerts (risk workflow)

## Version Compatibility

These workflows are compatible with:

- Qodex Action v1+
- Node.js 20.x, 22.x
- npm, pnpm, yarn

## Testing

To test locally:

```bash
# Using act (https://github.com/nektos/act)
act -j scan -W .github/workflows/qodex-scan-reusable.yml
```
