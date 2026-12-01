// Qodex Distribution - Core Types

import { z } from "zod";

/**
 * Supported package distribution channels
 */
export const DistributionChannel = z.enum([
  "npm",
  "github-packages",
  "github-releases",
  "container-registry",
  "custom",
]);
export type DistributionChannel = z.infer<typeof DistributionChannel>;

/**
 * Package types
 */
export const PackageType = z.enum(["library", "cli", "container", "binary", "documentation"]);
export type PackageType = z.infer<typeof PackageType>;

/**
 * Release channels
 */
export const ReleaseChannel = z.enum(["stable", "beta", "alpha", "canary", "latest"]);
export type ReleaseChannel = z.infer<typeof ReleaseChannel>;

/**
 * Platform targets
 */
export const PlatformTarget = z.enum([
  "linux-x64",
  "linux-arm64",
  "darwin-x64",
  "darwin-arm64",
  "win32-x64",
  "win32-arm64",
]);
export type PlatformTarget = z.infer<typeof PlatformTarget>;

/**
 * Artifact metadata
 */
export const ArtifactMetadataSchema = z.object({
  name: z.string(),
  version: z.string(),
  type: PackageType,
  channel: ReleaseChannel,
  distributionChannels: z.array(DistributionChannel).default(["npm"]),
  description: z.string().optional(),
  homepage: z.string().url().optional(),
  repository: z.string().url().optional(),
  license: z.string().optional(),
  keywords: z.array(z.string()).default([]),
  author: z
    .object({
      name: z.string(),
      email: z.string().email().optional(),
      url: z.string().url().optional(),
    })
    .optional(),
  maintainers: z
    .array(
      z.object({
        name: z.string(),
        email: z.string().email().optional(),
      }),
    )
    .default([]),
  files: z.array(z.string()).default([]),
  bin: z.record(z.string(), z.string()).optional(),
  main: z.string().optional(),
  module: z.string().optional(),
  types: z.string().optional(),
  exports: z.record(z.string(), z.unknown()).optional(),
  engines: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  scripts: z.record(z.string(), z.string()).optional(),
  os: z.array(z.string()).optional(),
  cpu: z.array(z.string()).optional(),
  tarballUrl: z.string().url().optional(),
  shasum: z.string().optional(),
  integrity: z.string().optional(),
  signatures: z
    .array(
      z.object({
        algorithm: z.string(),
        signature: z.string(),
        keyId: z.string().optional(),
      }),
    )
    .default([]),
  provenance: z
    .object({
      buildId: z.string(),
      buildUrl: z.string().url().optional(),
      sourceRepository: z.string().url(),
      sourceRevision: z.string(),
      timestamp: z.string().datetime(),
      builder: z.string().optional(),
    })
    .optional(),
  sbom: z.string().optional(),
  attestations: z.array(z.string()).default([]),
});
export type ArtifactMetadata = z.infer<typeof ArtifactMetadataSchema>;

/**
 * Package manifest for npm
 */
export const NpmPackageManifestSchema = z.object({
  name: z.string(),
  version: z.string(),
  description: z.string().optional(),
  main: z.string().optional(),
  module: z.string().optional(),
  types: z.string().optional(),
  exports: z.record(z.string(), z.unknown()).optional(),
  files: z.array(z.string()).default([]),
  bin: z.record(z.string(), z.string()).optional(),
  scripts: z.record(z.string(), z.string()).optional(),
  keywords: z.array(z.string()).default([]),
  author: z
    .object({
      name: z.string(),
      email: z.string().email().optional(),
      url: z.string().url().optional(),
    })
    .optional(),
  license: z.string().optional(),
  repository: z
    .object({
      type: z.string(),
      url: z.string().url(),
      directory: z.string().optional(),
    })
    .optional(),
  bugs: z
    .object({
      url: z.string().url().optional(),
      email: z.string().email().optional(),
    })
    .optional(),
  homepage: z.string().url().optional(),
  engines: z.record(z.string(), z.string()).optional(),
  peerDependencies: z.record(z.string(), z.string()).optional(),
  dependencies: z.record(z.string(), z.string()).optional(),
  devDependencies: z.record(z.string(), z.string()).optional(),
  optionalDependencies: z.record(z.string(), z.string()).optional(),
  bundleDependencies: z.array(z.string()).default([]),
  os: z.array(z.string()).optional(),
  cpu: z.array(z.string()).optional(),
  publishConfig: z
    .object({
      registry: z.string().url().optional(),
      access: z.enum(["public", "restricted"]).optional(),
      tag: z.string().optional(),
      provenance: z.boolean().optional(),
    })
    .optional(),
  workspaces: z.array(z.string()).optional(),
});
export type NpmPackageManifest = z.infer<typeof NpmPackageManifestSchema>;

/**
 * GitHub Release artifact
 */
export const GitHubReleaseArtifactSchema = z.object({
  name: z.string(),
  tagName: z.string(),
  targetCommitish: z.string().optional(),
  body: z.string().optional(),
  draft: z.boolean().default(false),
  prerelease: z.boolean().default(false),
  generateReleaseNotes: z.boolean().default(false),
  assets: z
    .array(
      z.object({
        name: z.string(),
        path: z.string(),
        contentType: z.string().optional(),
        label: z.string().optional(),
      }),
    )
    .default([]),
});
export type GitHubReleaseArtifact = z.infer<typeof GitHubReleaseArtifactSchema>;

/**
 * Container image configuration
 */
export const ContainerImageConfigSchema = z.object({
  name: z.string(),
  tag: z.string(),
  registry: z.string().url().optional(),
  dockerfile: z.string().default("Dockerfile"),
  context: z.string().default("."),
  platforms: z.array(PlatformTarget).default(["linux-x64", "linux-arm64"]),
  buildArgs: z.record(z.string(), z.string()).default({}),
  labels: z.record(z.string(), z.string()).default({}),
  baseImage: z.string().optional(),
  sbom: z.boolean().default(true),
  sign: z.boolean().default(false),
  provenance: z.boolean().default(true),
});
export type ContainerImageConfig = z.infer<typeof ContainerImageConfigSchema>;

/**
 * Release configuration
 */
export const ReleaseConfigSchema = z.object({
  version: z.string(),
  channel: ReleaseChannel,
  tagPrefix: z.string().default("v"),
  changelog: z
    .object({
      path: z.string().default("CHANGELOG.md"),
      generate: z.boolean().default(true),
      template: z.string().optional(),
    })
    .optional(),
  packages: z.array(
    z.object({
      name: z.string(),
      path: z.string(),
      channels: z.array(DistributionChannel).default(["npm"]),
      tag: z.string().optional(),
      access: z.enum(["public", "restricted"]).optional(),
    }),
  ),
  qualityGates: z
    .object({
      typecheck: z.boolean().default(true),
      lint: z.boolean().default(true),
      test: z.boolean().default(true),
      build: z.boolean().default(true),
      securityAudit: z.boolean().default(true),
      provenance: z.boolean().default(false),
    })
    .prefault({}),
  signing: z
    .object({
      enabled: z.boolean().default(false),
      keyId: z.string().optional(),
      algorithm: z.string().optional(),
    })
    .optional(),
  verification: z
    .object({
      installTest: z.boolean().default(true),
      smokeTest: z.boolean().default(false),
      compatibilityTest: z.boolean().default(false),
    })
    .prefault({}),
  rollback: z
    .object({
      enabled: z.boolean().default(true),
      maxRetries: z.number().int().positive().default(3),
    })
    .prefault({}),
});
export type ReleaseConfig = z.infer<typeof ReleaseConfigSchema>;

/**
 * Release result
 */
export const ReleaseResultSchema = z.object({
  success: z.boolean(),
  version: z.string(),
  tag: z.string(),
  timestamp: z.string().datetime(),
  packages: z.array(
    z.object({
      name: z.string(),
      version: z.string(),
      channel: DistributionChannel,
      artifact: ArtifactMetadataSchema,
      verification: z
        .object({
          installTest: z.boolean().optional(),
          smokeTest: z.boolean().optional(),
          compatibilityTest: z.boolean().optional(),
        })
        .optional(),
      errors: z.array(z.string()).default([]),
    }),
  ),
  changelog: z.string().optional(),
  errors: z.array(z.string()).default([]),
  rollback: z
    .object({
      attempted: z.boolean(),
      success: z.boolean(),
      reason: z.string().optional(),
    })
    .optional(),
});
export type ReleaseResult = z.infer<typeof ReleaseResultSchema>;

/**
 * Build environment info
 */
export const BuildEnvironmentSchema = z.object({
  toolchain: z.object({
    node: z.string(),
    npm: z.string(),
    typescript: z.string().optional(),
    os: z.string(),
    arch: z.string(),
  }),
  environment: z
    .object({
      ci: z.boolean().default(false),
      ciProvider: z.string().optional(),
      buildId: z.string().optional(),
      buildUrl: z.string().url().optional(),
    })
    .prefault({}),
  source: z.object({
    repository: z.string().url(),
    revision: z.string(),
    branch: z.string().optional(),
    tag: z.string().optional(),
    dirty: z.boolean().default(false),
  }),
  timestamp: z.string().datetime(),
});
export type BuildEnvironment = z.infer<typeof BuildEnvironmentSchema>;

/**
 * Reproducibility result
 */
export const ReproducibilityResultSchema = z.object({
  reproducible: z.boolean(),
  builds: z.array(
    z.object({
      buildId: z.string(),
      environment: BuildEnvironmentSchema,
      artifacts: z.array(
        z.object({
          path: z.string(),
          hash: z.string(),
          algorithm: z.string().default("sha256"),
        }),
      ),
    }),
  ),
  differences: z.array(
    z.object({
      artifact: z.string(),
      buildA: z.string(),
      buildB: z.string(),
      diff: z.string().optional(),
    }),
  ),
  summary: z.object({
    totalArtifacts: z.number(),
    matchingArtifacts: z.number(),
    mismatchedArtifacts: z.number(),
  }),
});
export type ReproducibilityResult = z.infer<typeof ReproducibilityResultSchema>;

/**
 * Validation result
 */
export const ValidationResultSchema = z.object({
  valid: z.boolean(),
  packageName: z.string(),
  version: z.string(),
  checks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      severity: z.enum(["error", "warning", "info"]),
      message: z.string().optional(),
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  ),
  summary: z.object({
    errors: z.number(),
    warnings: z.number(),
    info: z.number(),
  }),
});
export type ValidationResult = z.infer<typeof ValidationResultSchema>;

/**
 * Publication authorization
 */
export const PublicationAuthSchema = z.object({
  packageName: z.string(),
  version: z.string(),
  channel: DistributionChannel,
  requestedBy: z.string(),
  requestedAt: z.string().datetime(),
  approvedBy: z.string().optional(),
  approvedAt: z.string().datetime().optional(),
  status: z.enum(["pending", "approved", "rejected", "expired"]),
  reason: z.string().optional(),
  policyVersion: z.string().optional(),
});
export type PublicationAuth = z.infer<typeof PublicationAuthSchema>;
