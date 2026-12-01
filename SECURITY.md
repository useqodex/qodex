# Security Policy

## Supported Versions

| Version | Supported          |
| ------- | ------------------ |
| 0.1.x   | :white_check_mark: |
| < 0.1   | :x:                |

Security updates are provided for the latest stable release series.

## Reporting a Vulnerability

Please report security vulnerabilities through GitHub Security Advisories or by contacting the project maintainer at security@qodex.dev. Do not disclose security issues in public issues or discussions.

We aim to:

- Acknowledge receipt within 48 hours
- Provide initial assessment within 7 days
- Release patches for critical vulnerabilities within 30 days

## Security Principles

- Qodex treats all repository content, package metadata, release notes, build logs, and external responses as untrusted.
- Secrets are never logged, included in findings, fingerprints, PR comments, or Job Summaries.
- Untrusted Pull Request code is never executed with elevated permissions.
- Package scripts are not executed during ordinary discovery or analysis.
- Update execution uses an isolated workspace with explicit authorization.
- LLM is optional; private repository data is never sent to external LLM providers without explicit configuration.
- The GitHub Action requests minimum permissions (`contents: read`, `pull-requests: read` by default).
- All GitHub Actions are pinned to immutable commit SHAs.
- Dependency updates default to `--ignore-scripts` to prevent supply chain attacks.
- Dry-run mode is the default for all update operations.

## Threat Model

### Assets

- User repository source code and dependency manifests
- GitHub tokens (GITHUB_TOKEN, PATs)
- npm registry credentials (for publishing)
- Release artifacts and provenance

### Threat Actors

- Compromised dependencies (supply chain)
- Malicious pull requests (CI/CD injection)
- Compromised GitHub Actions (tag mutation)
- Malicious registry packages (typosquatting, dependency confusion)
- Insider threats

### Mitigations

| Threat                  | Mitigation                                                          |
| ----------------------- | ------------------------------------------------------------------- |
| Supply chain compromise | Pin all Actions to SHA; `--ignore-scripts` default; SBOM generation |
| CI/CD injection         | Fork PR isolation; minimum permissions; no secrets in logs          |
| Tag mutation            | All Actions pinned to 40-char SHA; immutable references             |
| Typosquatting           | Package name validation; registry verification; lockfile validation |
| Registry compromise     | npm provenance; OIDC trusted publishing; checksum verification      |

## Scope

Local analysis works without external source uploads. External advisory queries send only the necessary package and version information to OSV.dev and GitHub Advisory Database.

### Data Sent to External Services

| Service                  | Data Sent                        | Purpose                  |
| ------------------------ | -------------------------------- | ------------------------ |
| OSV.dev                  | Package name, version, ecosystem | Vulnerability lookup     |
| GitHub Advisory Database | Package name, version            | Security advisory lookup |
| npm Registry             | Package name, version range      | Version resolution       |

No source code, file paths, or repository metadata is sent to external services during normal operation.

## Custom Scanner Policy

Qodex supports custom security scanners through the plugin interface. Custom scanners:

- Must be explicitly configured in qodex.config.ts
- Run in the same isolated workspace as other operations
- Cannot access secrets or elevated permissions
- Output is treated as untrusted and validated

## Execution Boundaries

| Operation            | Isolation                | Network Access      | Scripts                                  |
| -------------------- | ------------------------ | ------------------- | ---------------------------------------- |
| Dependency discovery | Process                  | Registry API only   | Disabled                                 |
| Risk analysis        | Process                  | OSV.dev, GitHub API | Disabled                                 |
| Update planning      | Process                  | Registry API only   | Disabled                                 |
| Update execution     | Workspace (git worktree) | Registry API only   | Disabled by default (`--ignore-scripts`) |

## Release Security

All releases follow the verifiable release process documented in [release-verification.md](./release-verification.md):

- Signed Git tags (GPG)
- SBOM (SPDX-JSON)
- SHA256 checksums for all artifacts
- npm provenance attestations
- OIDC trusted publishing (no long-lived tokens)

## Security Audit Log

Security-relevant events are logged to GitHub Actions workflow runs and include:

- Dependency scan results
- Risk assessment findings
- Update execution logs (redacted)
- Release workflow runs

Logs are retained for 90 days per GitHub's default retention policy.

## Contact

For security concerns: security@qodex.dev
For general questions: GitHub Discussions
