# Security Policy

## Supported versions

Security updates are provided for the latest stable release.

## Reporting a vulnerability

Please report security vulnerabilities through GitHub Security Advisories or by contacting the project maintainer. Do not disclose security issues in public issues or discussions.

## Security principles

- Qodex treats all repository content, package metadata, release notes, build logs, and external responses as untrusted.
- Secrets are never logged, included in findings, fingerprints, PR comments, or Job Summaries.
- Untrusted Pull Request code is never executed with elevated permissions.
- Package scripts are not executed during ordinary discovery or analysis.
- Update execution uses an isolated workspace with explicit authorization.
- LLM is optional; private repository data is never sent to external LLM providers without explicit configuration.
- The GitHub Action requests minimum permissions (`contents: read`, `pull-requests: read` by default).

## Scope

Local analysis works without external source uploads. External advisory queries send only the necessary package and version information.
