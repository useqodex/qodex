# Qodex Verifiable Release Process

This document describes how to verify the authenticity and integrity of Qodex releases.

## Release Artifacts

Each Qodex release includes:

1. **Signed Git tags** - All release tags are signed with the maintainer's GPG key
2. **SBOM (SPDX-JSON)** - Software Bill of Materials for each release
3. **SHA256 Checksums** - Checksums for all published npm packages
4. **npm Provenance** - npm registry provenance attestations
5. **GitHub Release** - Release notes and artifacts on GitHub

## Verification Steps

### 1. Verify Git Tag Signature

```bash
# Clone the repository
git clone https://github.com/useqodex/qodex.git
cd qodex

# Fetch tags
git fetch --tags

# Verify the tag signature
git tag -v v<version>
```

Expected output: `gpg: Good signature from "Qodex Maintainer <maintainer@qodex.dev>"`

### 2. Verify npm Package Provenance

```bash
# Check provenance for a specific package
npm provenance @qodex/<package>@<version>

# Or verify all packages in the workspace
npm ls @qodex/
```

The provenance attestation links the package to the GitHub Actions workflow that built it.

### 3. Verify SBOM

```bash
# Download the SBOM from the release artifacts
# Or generate locally:
npm install -g @cyclonedx/bom
cyclonedx-bom -o sbom.json
```

Compare the generated SBOM with the one published in the release.

### 4. Verify SHA256 Checksums

```bash
# Download the checksums.txt from the release artifacts
# Verify a specific package
sha256sum -c checksums.txt
```

### 5. Verify GitHub Release Attestation

The GitHub Release includes the workflow run ID that created it. You can verify this by:

1. Going to the release page on GitHub
2. Checking the "Assets" section for the workflow run reference
3. Verifying the workflow run in the Actions tab

## Trusted Publisher (OIDC)

Qodex uses npm's trusted publishing with OIDC. This means:

- No npm tokens are stored in GitHub secrets
- Publishing is tied to the specific GitHub Actions workflow
- The provenance attestation is automatically generated

To verify OIDC publishing:

1. Check the workflow file `.github/workflows/release.yml` uses `id-token: write` and `attestations: write` permissions
2. Verify the `npm publish --provenance` command is used
3. Check the npm package page for the "Published from GitHub Actions" badge

## GPG Public Key

The maintainer's GPG public key is available at:

- GitHub: `https://github.com/<maintainer>.gpg`
- Keyserver: `keys.openpgp.org` (search for `maintainer@qodex.dev`)

## Release Checklist

Before marking a release as verified, ensure:

- [ ] Git tag is signed (`git tag -s`)
- [ ] SBOM is generated and uploaded
- [ ] SHA256 checksums are generated for all packages
- [ ] npm packages published with `--provenance`
- [ ] GitHub Release created with correct artifacts
- [ ] Changelog accurately reflects changes
- [ ] Version numbers match across all packages

## Reporting Issues

If you discover any verification issues, please report them through GitHub Security Advisories.
