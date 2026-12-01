# Self-Hosted Runner Setup for Qodex Bot

## Overview

The Qodex Bot runs on self-hosted runners to ensure:

- Network isolation (egress controls)
- No shared tenancy with other workloads
- Full control over runner environment
- Auditability of execution environment

## Runner Requirements

### Hardware

- **CPU**: 2+ vCPUs
- **RAM**: 4+ GB
- **Disk**: 20+ GB free space
- **Architecture**: x64 (amd64) or ARM64

### Software

- **OS**: Ubuntu 22.04 LTS or later (recommended)
- **Docker**: 24.0+ (for container isolation)
- **Git**: 2.40+
- **Node.js**: 22.18.0+ (matches `engines.node` in package.json)
- **npm**: 12.2.1+ (matches `packageManager` in package.json)

### Network

- **Egress**: Allow only:
  - `api.github.com` (443)
  - `registry.npmjs.org` (443)
  - `npm.pkg.github.com` (443)
  - `github.com` (443) - for git operations
  - `osv.dev` (443) - for vulnerability data
- **Ingress**: None required (pull-based)
- **Internal**: Block all internal network access (no VPC peering, no metadata service)

## Runner Setup Script

```bash
#!/bin/bash
# setup-runner.sh - Run as root on fresh Ubuntu 22.04+

set -euo pipefail

# Configuration
RUNNER_VERSION="2.319.1"
RUNNER_USER="qodex-runner"
RUNNER_GROUP="qodex-runner"
RUNNER_DIR="/opt/qodex-runner"
GITHUB_ORG="useqodex"
GITHUB_REPO="qodex"

# Create runner user
groupadd -r "$RUNNER_GROUP"
useradd -r -g "$RUNNER_GROUP" -d "$RUNNER_DIR" -s /bin/bash "$RUNNER_USER"

# Install dependencies
apt-get update
apt-get install -y --no-install-recommends \
  curl \
  git \
  jq \
  ca-certificates \
  gnupg \
  lsb-release \
  docker.io \
  docker-compose-plugin

# Install Node.js 22 (via NodeSource)
curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt-get install -y nodejs

# Verify versions
node --version  # Should be v22.18.0+
npm --version   # Should be 12.2.1+

# Configure npm
npm config set package-manager npm@12.2.1
npm config set ignore-scripts true

# Install Docker
systemctl enable docker
systemctl start docker
usermod -aG docker "$RUNNER_USER"

# Download and install GitHub Actions runner
cd /tmp
curl -fsSL -o runner.tar.gz "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-x64-${RUNNER_VERSION}.tar.gz"
echo "Verifying checksum..."
# TODO: Verify SHA256 checksum

mkdir -p "$RUNNER_DIR"
tar -xzf runner.tar.gz -C "$RUNNER_DIR"
chown -R "$RUNNER_USER:$RUNNER_GROUP" "$RUNNER_DIR"

# Configure runner (run as runner user)
sudo -u "$RUNNER_USER" bash << EOF
cd "$RUNNER_DIR"
./config.sh \
  --url "https://github.com/${GITHUB_ORG}/${GITHUB_REPO}" \
  --token "${RUNNER_TOKEN}" \
  --name "qodex-bot-runner-\$(hostname)" \
  --labels "qodex,bot,dependency-updates" \
  --work "_work" \
  --unattended \
  --replace
EOF

# Install as service
"$RUNNER_DIR/svc.sh" install "$RUNNER_USER"
"$RUNNER_DIR/svc.sh" start

# Verify
"$RUNNER_DIR/svc.sh" status
```

## Network Isolation (Egress Control)

### Using iptables (Linux)

```bash
#!/bin/bash
# egress-control.sh - Run as root

# Flush existing rules
iptables -F OUTPUT
iptables -P OUTPUT DROP

# Allow loopback
iptables -A OUTPUT -o lo -j ACCEPT

# Allow established/related connections
iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT

# Allow DNS
iptables -A OUTPUT -p udp --dport 53 -j ACCEPT
iptables -A OUTPUT -p tcp --dport 53 -j ACCEPT

# Allow GitHub API
iptables -A OUTPUT -p tcp -d api.github.com --dport 443 -j ACCEPT

# Allow npm registry
iptables -A OUTPUT -p tcp -d registry.npmjs.org --dport 443 -j ACCEPT

# Allow GitHub Packages
iptables -A OUTPUT -p tcp -d npm.pkg.github.com --dport 443 -j ACCEPT

# Allow GitHub git operations
iptables -A OUTPUT -p tcp -d github.com --dport 443 -j ACCEPT

# Allow OSV.dev for vulnerability data
iptables -A OUTPUT -p tcp -d osv.dev --dport 443 -j ACCEPT

# Allow NTP (time sync)
iptables -A OUTPUT -p udp --dport 123 -j ACCEPT

# Save rules
iptables-save > /etc/iptables/rules.v4
```

### Using systemd-networkd (Alternative)

Create `/etc/systemd/network/99-qodex-egress.network`:

```ini
[Match]
Name=eth0

[Network]
DHCP=yes

[Link]
RequiredForOnline=routable
```

And use `systemd-resolved` with DNS over HTTPS.

## Container Isolation (Optional)

For additional isolation, run the bot in a container:

```dockerfile
# Dockerfile.runner
FROM ubuntu:22.04

# Install dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    curl git jq ca-certificates gnupg lsb-release \
    && rm -rf /var/lib/apt/lists/*

# Install Node.js 22
RUN curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y nodejs \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user
RUN groupadd -r qodex && useradd -r -g qodex -d /home/qodex -s /bin/bash qodex

# Set up workspace
WORKDIR /workspace
RUN chown qodex:qodex /workspace

USER qodex

# Configure npm
RUN npm config set package-manager npm@12.2.1
RUN npm config set ignore-scripts true

# Default command
CMD ["/bin/bash"]
```

Build and run:

```bash
docker build -t qodex-bot-runner -f Dockerfile.runner .
docker run --rm -it \
  --network=host \
  --cap-drop=ALL \
  --security-opt=no-new-privileges \
  -v /path/to/workspace:/workspace \
  qodex-bot-runner
```

## Runner Registration

### Token Generation

Generate a runner token using the GitHub CLI:

```bash
gh api --method POST /repos/useqodex/qodex/actions/runners/registration-token \
  --jq .token
```

Or use a fine-grained PAT with `admin:repo_hook` and `admin:org_hook` scopes.

### Labels

Apply these labels to the runner:

- `qodex` - General Qodex workflows
- `bot` - Bot-specific workflows
- `dependency-updates` - Dependency update workflows
- `linux` - Linux runner
- `x64` or `arm64` - Architecture

## Monitoring & Maintenance

### Health Checks

```bash
# Check runner status
/opt/qodex-runner/svc.sh status

# Check runner logs
journalctl -u actions.runner.* -f

# Check disk space
df -h /opt/qodex-runner
```

### Updates

Update runner monthly:

```bash
/opt/qodex-runner/svc.sh stop
cd /opt/qodex-runner
./config.sh remove --token <token>
# Download new version, extract, re-configure
./config.sh --url ... --token ...
/opt/qodex-runner/svc.sh start
```

### Log Retention

Configure log rotation in `/etc/logrotate.d/qodex-runner`:

```
/opt/qodex-runner/_diag/*.log {
    daily
    rotate 30
    compress
    delaycompress
    missingok
    notifempty
}
```

## Security Hardening

1. **Disable password authentication**: Use SSH keys only
2. **Enable automatic security updates**: `unattended-upgrades`
3. **Audit logs**: Forward to centralized logging (e.g., Loki, Elasticsearch)
4. **File integrity monitoring**: Use AIDE or Tripwire
5. **Regular vulnerability scans**: Run Trivy/Grype on runner image

## Troubleshooting

| Issue                 | Solution                                         |
| --------------------- | ------------------------------------------------ |
| Runner offline        | Check network, GitHub status, runner logs        |
| Permission denied     | Verify runner user owns `/opt/qodex-runner`      |
| Docker not working    | Check `docker` group membership, restart service |
| Egress blocked        | Verify iptables rules, DNS resolution            |
| Node version mismatch | Reinstall Node.js 22 from NodeSource             |

## Disaster Recovery

1. Document runner setup in runbook
2. Backup runner configuration (`/opt/qodex-runner/.runner`, `.credentials`)
3. Test recovery procedure quarterly
4. Maintain spare runner capacity (N+1)
