# Qodex GitHub Workflows

Workflows are grouped by category to keep the repository at ten or fewer files
without dropping useful behavior. Every file follows `qodex-<category>.yml`
and uses a `Qodex / ...` display name.

| Workflow                                           | Responsibilities                                                                                             |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| [`qodex-ci.yml`](./qodex-ci.yml)                   | Lint, type checks, locally rendered Qodex test report, build, and source policy.                             |
| [`qodex-analysis.yml`](./qodex-analysis.yml)       | Dependency scan, risk assessment, graph report, PR review, and report artifacts.                             |
| [`qodex-updates.yml`](./qodex-updates.yml)         | Registry-backed dry-run plans and an explicitly requested bot dry run. No automatic mutation or PR creation. |
| [`qodex-reusable.yml`](./qodex-reusable.yml)       | Reusable scan, risk, update-plan, review, and full-pipeline entry point.                                     |
| [`qodex-repair.yml`](./qodex-repair.yml)           | Manually requested, package-targeted repair plans. It does not modify the repository.                        |
| [`qodex-governance.yml`](./qodex-governance.yml)   | Governance/risk-engine tests and license review for changed dependencies.                                    |
| [`qodex-maintenance.yml`](./qodex-maintenance.yml) | Scheduled and change-triggered tests for update grouping, cooldowns, and bot behavior.                       |
| [`qodex-playground.yml`](./qodex-playground.yml)   | Safe, manual package-version inspection with validated input and one-day artifact retention.                 |
| [`qodex-docs.yml`](./qodex-docs.yml)               | Documentation-site build.                                                                                    |
| [`qodex-release.yml`](./qodex-release.yml)         | Manually prepared release and publication.                                                                   |

The earlier scan/risk/full, bot/update, and reusable workflow files are folded
into these categories. Graph reports and job summaries replace placeholder
dashboard output; ownership remains in `CODEOWNERS`.

Every workflow job appends a Qodex-branded summary with a wide native table.
Test results and dependency-license reviews are rendered by local Qodex scripts,
without CTRF or Dependency Review third-party reporting actions.

## Reusable workflow

Call the reusable pipeline from another workflow and pin `qodex-ref` to a
reviewed Qodex release or commit:

```yaml
jobs:
  qodex:
    uses: useqodex/qodex/.github/workflows/qodex-reusable.yml@<reviewed-ref>
    with:
      operation: full
      qodex_ref: <reviewed-ref>
    permissions:
      contents: read
      issues: write
      pull-requests: write
      checks: write
```

`operation` accepts `full`, `scan`, `risk`, `update`, or `review`. Update
operations are always dry-run; applying a plan is intentionally not exposed.
