# GitHub App Configuration for Qodex Bot

## Required Permissions

The Qodex Bot GitHub App requires the following minimum permissions:

### Repository Permissions

| Permission    | Access       | Reason                                    |
| ------------- | ------------ | ----------------------------------------- |
| Contents      | Read & Write | Clone repo, create branches, push commits |
| Pull Requests | Read & Write | Create PRs, read reviews, add labels      |
| Checks        | Read & Write | Read CI status, create check runs         |
| Metadata      | Read         | Basic repository info                     |

### Organization Permissions (if applicable)

| Permission     | Access | Reason                     |
| -------------- | ------ | -------------------------- |
| Members        | Read   | Verify reviewer membership |
| Administration | None   | Not needed                 |

### Events to Subscribe

- `pull_request` - For gatekeeper review checks
- `push` - For detector/executor triggers
- `workflow_run` - For CI status monitoring
- `check_run` - For CI check results

## Creating the GitHub App

1. Go to GitHub Settings → Developer settings → GitHub Apps → New GitHub App
2. Configure:
   - **App name**: `Qodex Bot`
   - **Homepage URL**: `https://github.com/useqodex/qodex`
   - **Webhook URL**: `https://your-domain.com/webhook` (optional, for real-time events)
   - **Webhook secret**: Generate a secure secret
3. Set permissions as listed above
4. Subscribe to events as listed above
5. Create the app

## Installation

1. Install the app on the target organization/user account
2. Select repositories (or all repositories)
3. Note the **Installation ID** from the URL after installation

## Authentication

The bot uses GitHub App authentication:

```bash
# Generate a private key (RSA, PEM format)
# Download from GitHub App settings → Private keys → Generate a private key

# Environment variables needed:
QODEX_APP_ID=123456
QODEX_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\n..."
QODEX_INSTALLATION_ID=789012
```

## Token Generation

The bot automatically generates installation tokens using the private key:

```typescript
import { createAppAuth } from "@octokit/auth-app";

const auth = createAppAuth({
  appId: process.env.QODEX_APP_ID,
  privateKey: process.env.QODEX_PRIVATE_KEY,
  installationId: process.env.QODEX_INSTALLATION_ID,
});

const { token } = await auth({ type: "installation" });
```

## Security Considerations

- Store private key in GitHub Secrets or a secrets manager (not in code)
- Rotate private key periodically (every 90 days)
- Use separate apps for different environments (dev/staging/prod)
- Monitor app activity in GitHub audit log
- Revoke installation immediately if compromise suspected

## Webhook Verification

If using webhooks, verify signatures:

```typescript
import { createHmac } from "node:crypto";

function verifyWebhook(payload: string, signature: string, secret: string): boolean {
  const expected = `sha256=${createHmac("sha256", secret).update(payload).digest("hex")}`;
  return expected === signature;
}
```
