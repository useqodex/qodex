# Qodex Bot Implementation Checklist

## Architecture Overview

```
┌─────────────────────────────────────────────────────────────────┐
│                      QODEX BOT PIPELINE                         │
├─────────────────────────────────────────────────────────────────┤
│                                                                 │
│  ┌──────────────┐     ┌──────────────┐     ┌──────────────┐   │
│  │   DETECTOR   │────▶│  EXECUTOR    │────▶│  GATEKEEPER  │   │
│  │  (Read-only) │     │  (Sandbox)   │     │   (CI Gate)  │   │
│  └──────────────┘     └──────────────┘     └──────────────┘   │
│        │                    │                    │              │
│        ▼                    ▼                    ▼              │
│  ┌──────────────────────────────────────────────────────────┐  │
│  │                    AUDIT LOG (Tamper-evident)            │  │
│  └──────────────────────────────────────────────────────────┘  │
│                                                                 │
└─────────────────────────────────────────────────────────────────┘
```

## Implementation Checklist

### Phase 1: Core Infrastructure ✅

- [x] **Bot Package Structure**
  - [x] `@qodex/bot` package with TypeScript configuration
  - [x] Shared types (`types.ts`)
  - [x] Build script (`scripts/bundle.ts`)
  - [x] Vitest configuration

- [x] **Detector Component** (`src/detector/index.ts`)
  - [x] Read-only dependency scanning
  - [x] Registry version discovery
  - [x] Update candidate generation
  - [x] Cooldown mechanism (7-14 days)
  - [x] Structured JSON output
  - [x] Error handling and logging

- [x] **Executor Component** (`src/executor/index.ts`)
  - [x] Isolated workspace (git worktree)
  - [x] Default `--ignore-scripts` for npm installs
  - [x] Dry-run mode (default: true)
  - [x] PR creation with descriptive metadata
  - [x] Labels: `bot:dependency`, `needs-review`
  - [x] No auto-merge
  - [x] Cleanup on completion

- [x] **Gatekeeper Component** (`src/gatekeeper/index.ts`)
  - [x] CI status checks (tests, lint, security)
  - [x] Human review requirement (min 1 approval)
  - [x] Decision: approve / request_changes / pending
  - [x] Integration with GitHub Checks API

- [x] **Orchestrator** (`src/index.ts`)
  - [x] Full cycle execution
  - [x] Configuration loading
  - [x] Environment variable handling
  - [x] CLI entry point

### Phase 2: Security & Compliance ✅

- [x] **Audit Logging** (`src/shared/audit-log.ts`)
  - [x] Tamper-evident hash chaining
  - [x] JSONL format for streaming
  - [x] Log rotation (size + retention)
  - [x] Integrity verification
  - [x] Query API with filters

- [x] **Cooldown Mechanism**
  - [x] Per-package, per-repository tracking
  - [x] Configurable days (default: 7)
  - [x] Persistent storage (JSON file)
  - [x] Automatic cleanup

- [x] **GitHub App Configuration** (`docs/github-app.md`)
  - [x] Minimum permissions documented
  - [x] Authentication flow
  - [x] Token generation
  - [x] Webhook verification

- [x] **Self-Hosted Runner Setup** (`docs/self-hosted-runner.md`)
  - [x] Hardware/software requirements
  - [x] Network egress controls
  - [x] Container isolation option
  - [x] Monitoring & maintenance
  - [x] Disaster recovery

### Phase 3: CI/CD Integration ✅

- [x] **Bot Workflow** (`.github/workflows/qodex-bot.yml`)
  - [x] Detector: every 6 hours (cron)
  - [x] Executor: weekly Sunday 3 AM (cron)
  - [x] Manual trigger with mode selection
  - [x] Artifact passing between jobs
  - [x] SHA-pinned actions

- [x] **Release Pipeline Hardening** (`.github/workflows/release.yml`)
  - [x] SBOM generation (SPDX-JSON)
  - [x] SHA256 checksums
  - [x] npm provenance (`--provenance`)
  - [x] Signed git tags (`git tag -s`)
  - [x] OIDC trusted publishing

### Phase 4: Documentation ✅

- [x] **README.md** - Updated installation URL
- [x] **SECURITY.md** - Comprehensive policy
- [x] **release-verification.md** - Verification guide
- [x] **Bot Documentation**
  - [x] GitHub App setup
  - [x] Self-hosted runner setup
  - [x] Configuration example
  - [x] Audit log usage

## Pre-Deployment Checklist

### GitHub App Setup

- [ ] Create GitHub App with documented permissions
- [ ] Generate and securely store private key
- [ ] Install on target organization/repositories
- [ ] Record App ID, Installation ID
- [ ] Configure webhook (optional)

### Runner Provisioning

- [ ] Provision self-hosted runner(s) per `docs/self-hosted-runner.md`
- [ ] Apply network egress controls
- [ ] Register runner with labels: `qodex,bot,dependency-updates`
- [ ] Verify runner comes online
- [ ] Test with sample workflow

### Secrets Configuration

Add to GitHub repository/organization secrets:

- [ ] `QODEX_APP_ID` - GitHub App ID
- [ ] `QODEX_PRIVATE_KEY` - GitHub App private key (PEM)
- [ ] `QODEX_INSTALLATION_ID` - Installation ID
- [ ] `GITHUB_TOKEN` - For bot operations (or use App auth)
- [ ] `NPM_TOKEN` - For publishing (release workflow)

### Configuration

- [ ] Create `config.json` from `config.example.json`
- [ ] Set `cooldownDays` (7-14)
- [ ] Set `dryRunDefault: true`
- [ ] Configure `repositories` array
- [ ] Set `schedules` for detector/executor

### Testing

- [ ] Run detector manually: `npm run detector`
- [ ] Run executor in dry-run: `npm run executor`
- [ ] Verify PR creation with labels
- [ ] Verify gatekeeper checks CI status
- [ ] Verify audit log entries created
- [ ] Verify cooldown prevents rapid re-updates

### Monitoring

- [ ] Set up alerts for:
  - [ ] Runner offline
  - [ ] Workflow failures
  - [ ] Audit log integrity failures
  - [ ] Cooldown store corruption
- [ ] Configure log aggregation
- [ ] Document runbook for common issues

## Post-Deployment

### Week 1

- [ ] Monitor detector runs (every 6 hours)
- [ ] Verify executor creates PRs correctly
- [ ] Check gatekeeper blocks unapproved PRs
- [ ] Review audit log for completeness

### Month 1

- [ ] Review cooldown effectiveness
- [ ] Analyze update success rate
- [ ] Adjust schedules if needed
- [ ] Rotate GitHub App private key

### Ongoing

- [ ] Monthly runner updates
- [ ] Quarterly disaster recovery test
- [ ] Annual threat model review
- [ ] Dependency updates for bot itself

## Rollback Plan

If issues detected:

1. Disable bot workflow: `gh workflow disable qodex-bot.yml`
2. Revoke GitHub App installation
3. Stop self-hosted runners
4. Investigate via audit log
5. Fix and redeploy

## Success Metrics

| Metric                   | Target   |
| ------------------------ | -------- |
| Detector scan latency    | < 5 min  |
| Executor PR creation     | < 10 min |
| Gatekeeper check latency | < 2 min  |
| Audit log write latency  | < 100 ms |
| Cooldown compliance      | 100%     |
| False positive rate      | < 5%     |
| Mean time to merge       | < 24 hrs |

## Forbidden Actions (Enforced)

- [ ] No `npm install` without `--ignore-scripts` (default in executor)
- [ ] No write tokens for detector (read-only)
- [ ] No auto-merge on bot PRs (enforced by labels + gatekeeper)
- [ ] No mutable tags (`@v1`, `latest`) for actions/images (all pinned to SHA)
- [ ] No external data exfiltration (egress controls)
