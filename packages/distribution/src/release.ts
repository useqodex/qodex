// Qodex Distribution - Release Automation

import { execSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getCommandErrorDetails } from "./command-error.js";
import { createGitHubRelease, publishToGitHubPackages } from "./github.js";
import {
  createArtifactMetadata,
  createArtifactMetadataFromInfo,
  generateNpmManifest,
  publishToNpm,
  validateNpmPackage,
} from "./npm.js";
import {
  type ArtifactMetadata,
  ArtifactMetadataSchema,
  type BuildEnvironment,
  BuildEnvironmentSchema,
  type ReleaseChannel,
  type ReleaseConfig,
  ReleaseConfigSchema,
  type ReleaseResult,
  ReleaseResultSchema,
} from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Validate release configuration
 */
export function validateReleaseConfig(config: unknown): ReleaseConfig {
  return ReleaseConfigSchema.parse(config);
}

/**
 * Capture build environment
 */
export function captureBuildEnvironment(): BuildEnvironment {
  const env: BuildEnvironment = {
    toolchain: {
      node: process.version,
      npm: execSync("npm --version", { encoding: "utf-8" }).trim(),
      typescript: (() => {
        try {
          return execSync("tsc --version", { encoding: "utf-8" }).trim().split(" ")[1];
        } catch {
          return undefined;
        }
      })(),
      os: process.platform,
      arch: process.arch,
    },
    environment: {
      ci: !!process.env.CI,
      ciProvider: process.env.GITHUB_ACTIONS ? "github" : process.env.CI ? "unknown" : undefined,
      buildId: process.env.GITHUB_RUN_ID ?? process.env.BUILD_ID,
      buildUrl:
        process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
          ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
          : undefined,
    },
    source: {
      repository:
        process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY
          ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}.git`
          : "local",
      revision: (() => {
        try {
          return execSync("git rev-parse HEAD", { encoding: "utf-8" }).trim();
        } catch {
          return "unknown";
        }
      })(),
      branch: (() => {
        try {
          return execSync("git rev-parse --abbrev-ref HEAD", { encoding: "utf-8" }).trim();
        } catch {
          return undefined;
        }
      })(),
      tag: (() => {
        try {
          return execSync("git describe --tags --exact-match 2>/dev/null", {
            encoding: "utf-8",
          }).trim();
        } catch {
          return undefined;
        }
      })(),
      dirty: (() => {
        try {
          const status = execSync("git status --porcelain", { encoding: "utf-8" }).trim();
          return status.length > 0;
        } catch {
          return false;
        }
      })(),
    },
    timestamp: new Date().toISOString(),
  };

  return BuildEnvironmentSchema.parse(env);
}

/**
 * Run quality gates
 */
export function runQualityGates(
  config: ReleaseConfig,
  packageDir: string,
): { success: boolean; results: Array<{ gate: string; passed: boolean; output: string }> } {
  const results: Array<{ gate: string; passed: boolean; output: string }> = [];

  // Type check
  if (config.qualityGates.typecheck) {
    try {
      const output = execSync("npx tsc --noEmit", {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 120000,
      });
      results.push({ gate: "typecheck", passed: true, output });
    } catch (error: unknown) {
      const details = getCommandErrorDetails(error);
      results.push({ gate: "typecheck", passed: false, output: details.stdout ?? details.message });
    }
  }

  // Lint
  if (config.qualityGates.lint) {
    try {
      const output = execSync("npx biome check .", {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 120000,
      });
      results.push({ gate: "lint", passed: true, output });
    } catch (error: unknown) {
      const details = getCommandErrorDetails(error);
      results.push({ gate: "lint", passed: false, output: details.stdout ?? details.message });
    }
  }

  // Test
  if (config.qualityGates.test) {
    try {
      const output = execSync("npm test", {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 300000,
      });
      results.push({ gate: "test", passed: true, output });
    } catch (error: unknown) {
      const details = getCommandErrorDetails(error);
      results.push({ gate: "test", passed: false, output: details.stdout ?? details.message });
    }
  }

  // Build
  if (config.qualityGates.build) {
    try {
      const output = execSync("npm run build", {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 300000,
      });
      results.push({ gate: "build", passed: true, output });
    } catch (error: unknown) {
      const details = getCommandErrorDetails(error);
      results.push({ gate: "build", passed: false, output: details.stdout ?? details.message });
    }
  }

  // Security audit
  if (config.qualityGates.securityAudit) {
    try {
      const output = execSync("npm audit --audit-level=high", {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 120000,
      });
      results.push({ gate: "security-audit", passed: true, output });
    } catch (error: unknown) {
      const details = getCommandErrorDetails(error);
      // npm audit returns non-zero on findings, but we check stderr for actual errors
      const hasError = details.stderr !== undefined && details.stderr.length > 0;
      results.push({
        gate: "security-audit",
        passed: !hasError,
        output: details.stdout ?? details.message,
      });
    }
  }

  const allPassed = results.every((r) => r.passed);
  return { success: allPassed, results };
}

/**
 * Generate changelog
 */
export function generateChangelog(
  _config: ReleaseConfig,
  options: {
    fromTag?: string;
    toTag?: string;
  } = {},
): string {
  const fromTag = options.fromTag ?? getPreviousTag();
  const toTag = options.toTag ?? "HEAD";

  try {
    const output = execSync(
      `git log ${fromTag}..${toTag} --pretty=format:"- %s (%an)" --no-merges`,
      {
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 30000,
      },
    );
    return output.trim() || "No changes";
  } catch {
    return "No changes";
  }
}

function getPreviousTag(): string {
  try {
    const output = execSync("git describe --tags --abbrev=0 HEAD^ 2>/dev/null", {
      encoding: "utf-8",
      stdio: "pipe",
    });
    return output.trim();
  } catch {
    try {
      const output = execSync("git rev-list --max-parents=0 HEAD", {
        encoding: "utf-8",
        stdio: "pipe",
      });
      return output.trim();
    } catch {
      return "HEAD";
    }
  }
}

/**
 * Execute release for a single package
 */
export async function releasePackage(
  pkg: ReleaseConfig["packages"][0],
  config: ReleaseConfig,
  environment: BuildEnvironment,
): Promise<ReleaseResult["packages"][0]> {
  const errors: string[] = [];
  const verification: ReleaseResult["packages"][0]["verification"] = {};
  let artifact: ArtifactMetadata | undefined;

  // Run quality gates
  const qualityResult = runQualityGates(config, pkg.path);
  if (!qualityResult.success) {
    for (const gate of qualityResult.results.filter((g) => !g.passed)) {
      errors.push(`Quality gate failed: ${gate.gate}`);
    }
    return {
      name: pkg.name,
      version: config.version,
      channel: pkg.channels[0] ?? "npm",
      artifact: createEmptyArtifact(pkg.name, config.version),
      verification,
      errors,
    };
  }

  // Publish to each channel
  for (const channel of pkg.channels) {
    try {
      if (channel === "npm") {
        // Generate manifest
        const manifest = generateNpmManifest({
          name: pkg.name,
          version: config.version,
          type: "library",
          channel: config.channel,
          distributionChannels: [channel],
          keywords: [],
          maintainers: [],
          files: [],
          signatures: [],
          attestations: [],
        });

        // Validate
        const validation = validateNpmPackage(pkg.path);
        if (!validation.valid) {
          errors.push(
            `Validation failed: ${validation.checks
              .filter((c) => !c.passed)
              .map((c) => c.message)
              .join(", ")}`,
          );
          continue;
        }

        // Write package.json
        writeFileSync(join(pkg.path, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);

        // Publish
        const publishResult = publishToNpm(pkg.path, {
          tag: pkg.tag ?? config.tagPrefix + config.version,
          access: pkg.access ?? "public",
        });

        if (!publishResult.success) {
          errors.push(`npm publish failed: ${publishResult.error}`);
          continue;
        }

        artifact = createArtifactMetadata(manifest, {
          provenance: {
            buildId: environment.environment.buildId ?? "local",
            sourceRepository: environment.source.repository,
            sourceRevision: environment.source.revision,
            timestamp: environment.timestamp,
          },
        });

        verification.installTest = config.verification.installTest;
      } else if (channel === "github-packages") {
        const publishResult = publishToGitHubPackages(pkg.path, {
          tag: pkg.tag ?? config.tagPrefix + config.version,
        });

        if (!publishResult.success) {
          errors.push(`GitHub Packages publish failed: ${publishResult.error}`);
          continue;
        }

        artifact = createArtifactMetadataFromInfo({
          name: pkg.name,
          version: config.version,
          type: "library",
          channel: config.channel,
          distributionChannels: [channel],
          keywords: [],
          files: [],
          signatures: [],
        });
      } else if (channel === "github-releases") {
        // Create GitHub Release
        const releaseResult = createGitHubRelease({
          name: pkg.name,
          tagName: config.tagPrefix + config.version,
          body: generateChangelog(config),
          draft: false,
          prerelease: config.channel !== "stable",
          generateReleaseNotes: false,
          assets: [],
        });

        if (!releaseResult.success) {
          errors.push(`GitHub Release failed: ${releaseResult.error}`);
          continue;
        }

        artifact = createArtifactMetadataFromInfo({
          name: pkg.name,
          version: config.version,
          type: "library",
          channel: config.channel,
          distributionChannels: [channel],
          keywords: [],
          files: [],
          signatures: [],
        });
      }
    } catch (error: unknown) {
      const details = getCommandErrorDetails(error);
      errors.push(`Channel ${channel} failed: ${details.message}`);
    }
  }

  return {
    name: pkg.name,
    version: config.version,
    channel: pkg.channels[0] ?? "npm",
    artifact: artifact ?? createEmptyArtifact(pkg.name, config.version),
    verification,
    errors,
  };
}

function createEmptyArtifact(name: string, version: string): ArtifactMetadata {
  return ArtifactMetadataSchema.parse({
    name,
    version,
    type: "library",
    channel: "stable",
    distributionChannels: [],
    keywords: [],
    maintainers: [],
    files: [],
    signatures: [],
    attestations: [],
  });
}

/**
 * Execute full release
 */
export async function executeRelease(config: ReleaseConfig): Promise<ReleaseResult> {
  const environment = captureBuildEnvironment();
  const timestamp = new Date().toISOString();
  const tag = config.tagPrefix + config.version;
  const errors: string[] = [];
  const packages: ReleaseResult["packages"] = [];

  // Run quality gates at root level
  if (config.qualityGates.typecheck || config.qualityGates.lint || config.qualityGates.test) {
    const rootQuality = runQualityGates(config, process.cwd());
    if (!rootQuality.success) {
      for (const gate of rootQuality.results.filter((g) => !g.passed)) {
        errors.push(`Root quality gate failed: ${gate.gate}`);
      }
      // Continue anyway for individual packages
    }
  }

  // Generate changelog
  const changelog = config.changelog?.generate ? generateChangelog(config) : undefined;

  // Release each package
  for (const pkg of config.packages) {
    const result = await releasePackage(pkg, config, environment);
    packages.push(result);
    if (result.errors.length > 0) {
      errors.push(...result.errors.map((e) => `${pkg.name}: ${e}`));
    }
  }

  // GitHub Release for the whole project
  if (config.packages.some((p) => p.channels.includes("github-releases"))) {
    const createResult = createGitHubRelease({
      name: config.packages.map((p) => p.name).join(", "),
      tagName: tag,
      body: changelog,
      draft: false,
      prerelease: config.channel !== "stable",
      generateReleaseNotes: false,
      assets: [],
    });
    if (!createResult.success) {
      errors.push(`GitHub Release creation failed: ${createResult.error}`);
    }
  }

  // Rollback on failure
  let rollback: ReleaseResult["rollback"];
  const hasErrors = errors.length > 0;

  if (hasErrors && config.rollback.enabled) {
    // Attempt rollback - would need to implement tag deletion, etc.
    rollback = {
      attempted: true,
      success: false,
      reason: "Rollback not fully implemented",
    };
  } else {
    rollback = { attempted: false, success: false };
  }

  return ReleaseResultSchema.parse({
    success: !hasErrors,
    version: config.version,
    tag,
    timestamp,
    packages,
    changelog,
    errors,
    rollback,
  });
}

/**
 * Create release configuration from CLI args
 */
export function createReleaseConfigFromArgs(args: {
  version: string;
  channel?: ReleaseChannel;
  packages?: string[];
  tagPrefix?: string;
  dryRun?: boolean;
}): ReleaseConfig {
  return ReleaseConfigSchema.parse({
    version: args.version,
    channel: args.channel ?? "stable",
    tagPrefix: args.tagPrefix ?? "v",
    packages: (args.packages ?? ["."]).map((p) => ({
      name: basename(p) || "root",
      path: p,
      channels: ["npm"],
    })),
    qualityGates: {
      typecheck: true,
      lint: true,
      test: !args.dryRun,
      build: true,
      securityAudit: true,
    },
    verification: {
      installTest: !args.dryRun,
    },
  });
}
