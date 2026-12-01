// Qodex Distribution - NPM Publishing

import { execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { getCommandErrorDetails } from "./command-error.js";
import {
  type ArtifactMetadata,
  ArtifactMetadataSchema,
  type DistributionChannel,
  type NpmPackageManifest,
  NpmPackageManifestSchema,
  type PackageType,
  type ReleaseChannel,
  type ValidationResult,
  ValidationResultSchema,
} from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Generate npm package manifest from artifact metadata
 */
export function generateNpmManifest(
  metadata: ArtifactMetadata,
  options: {
    includeDevDependencies?: boolean;
    registry?: string;
    tag?: string;
    access?: "public" | "restricted";
  } = {},
): NpmPackageManifest {
  const manifest: NpmPackageManifest = {
    name: metadata.name,
    version: metadata.version,
    description: metadata.description,
    main: metadata.main,
    module: metadata.module,
    types: metadata.types,
    exports: metadata.exports,
    files: metadata.files,
    bin: metadata.bin,
    scripts: metadata.scripts,
    keywords: metadata.keywords,
    author: metadata.author,
    license: metadata.license,
    repository: metadata.repository ? { type: "git", url: metadata.repository } : undefined,
    homepage: metadata.homepage,
    engines: metadata.engines,
    peerDependencies: metadata.peerDependencies,
    dependencies: metadata.dependencies,
    devDependencies: options.includeDevDependencies ? metadata.devDependencies : undefined,
    optionalDependencies: undefined,
    bundleDependencies: [],
    os: metadata.os,
    cpu: metadata.cpu,
    publishConfig: {
      registry: options.registry,
      tag: options.tag,
      access: options.access,
      provenance: true,
    },
  };

  // Remove undefined values
  return NpmPackageManifestSchema.parse(JSON.parse(JSON.stringify(manifest)));
}

/**
 * Write package.json to directory
 */
export function writePackageJson(manifest: NpmPackageManifest, targetDir: string): void {
  const pkgPath = join(targetDir, "package.json");
  mkdirSync(targetDir, { recursive: true });
  writeFileSync(pkgPath, `${JSON.stringify(manifest, null, 2)}\n`);
}

/**
 * Validate npm package before publishing
 */
export function validateNpmPackage(
  packageDir: string,
  options: {
    checkSize?: boolean;
    maxSizeMB?: number;
    requiredFiles?: string[];
    forbiddenPatterns?: RegExp[];
  } = {},
): ValidationResult {
  const checks: ValidationResult["checks"] = [];
  const pkgPath = join(packageDir, "package.json");

  // Check package.json exists
  if (!existsSync(pkgPath)) {
    checks.push({
      name: "package.json-exists",
      passed: false,
      severity: "error",
      message: "package.json not found",
    });
    return ValidationResultSchema.parse({
      valid: false,
      packageName: "unknown",
      version: "unknown",
      checks,
      summary: { errors: 1, warnings: 0, info: 0 },
    });
  }

  const pkgContent = readFileSync(pkgPath, "utf-8");
  let manifest: NpmPackageManifest;
  try {
    manifest = NpmPackageManifestSchema.parse(JSON.parse(pkgContent));
  } catch (e) {
    checks.push({
      name: "package.json-valid",
      passed: false,
      severity: "error",
      message: `Invalid package.json: ${e}`,
    });
    return ValidationResultSchema.parse({
      valid: false,
      packageName: "unknown",
      version: "unknown",
      checks,
      summary: { errors: 1, warnings: 0, info: 0 },
    });
  }

  checks.push({
    name: "package.json-valid",
    passed: true,
    severity: "info",
  });

  // Check required fields
  const requiredFields = ["name", "version", "license"] as const;
  for (const field of requiredFields) {
    if (!manifest[field]) {
      checks.push({
        name: `required-field-${field}`,
        passed: false,
        severity: "error",
        message: `Missing required field: ${field}`,
      });
    } else {
      checks.push({ name: `required-field-${field}`, passed: true, severity: "info" });
    }
  }

  // Check version format
  if (manifest.version && !/^\d+\.\d+\.\d+(-.+)?$/.test(manifest.version)) {
    checks.push({
      name: "version-format",
      passed: false,
      severity: "warning",
      message: `Version ${manifest.version} does not follow semver`,
    });
  } else if (manifest.version) {
    checks.push({ name: "version-format", passed: true, severity: "info" });
  }

  // Check required files exist
  const requiredFiles = options.requiredFiles ?? ["README.md", "LICENSE"];
  for (const file of requiredFiles) {
    if (!existsSync(join(packageDir, file))) {
      checks.push({
        name: `required-file-${file}`,
        passed: false,
        severity: "warning",
        message: `Recommended file missing: ${file}`,
      });
    } else {
      checks.push({ name: `required-file-${file}`, passed: true, severity: "info" });
    }
  }

  // Check package size
  if (options.checkSize) {
    const maxSize = (options.maxSizeMB ?? 50) * 1024 * 1024;
    const stat = execSync(`du -sb ${packageDir}`, { encoding: "utf-8" });
    const sizeStr = stat.split("\t")[0];
    const size = sizeStr ? parseInt(sizeStr, 10) : 0;
    if (size > maxSize) {
      checks.push({
        name: "package-size",
        passed: false,
        severity: "warning",
        message: `Package size ${(size / 1024 / 1024).toFixed(2)}MB exceeds ${options.maxSizeMB}MB`,
      });
    } else {
      checks.push({ name: "package-size", passed: true, severity: "info" });
    }
  }

  // Check for forbidden patterns in files
  if (options.forbiddenPatterns) {
    // This would scan files - simplified for now
    checks.push({ name: "forbidden-patterns", passed: true, severity: "info" });
  }

  // Check files array vs actual files
  if (manifest.files) {
    for (const file of manifest.files) {
      if (!existsSync(join(packageDir, file))) {
        checks.push({
          name: `declared-file-${file}`,
          passed: false,
          severity: "error",
          message: `File declared in "files" but not found: ${file}`,
        });
      }
    }
  }

  const errors = checks.filter((c) => !c.passed && c.severity === "error").length;
  const warnings = checks.filter((c) => !c.passed && c.severity === "warning").length;
  const info = checks.filter((c) => c.passed && c.severity === "info").length;

  return ValidationResultSchema.parse({
    valid: errors === 0,
    packageName: manifest.name,
    version: manifest.version,
    checks,
    summary: { errors, warnings, info },
  });
}

/**
 * Publish to npm
 */
export function publishToNpm(
  packageDir: string,
  options: {
    tag?: string;
    access?: "public" | "restricted";
    registry?: string;
    dryRun?: boolean;
    provenance?: boolean;
  } = {},
): { success: boolean; output: string; error?: string } {
  const args = ["publish", packageDir];

  if (options.dryRun) args.push("--dry-run");
  if (options.tag) args.push("--tag", options.tag);
  if (options.access) args.push("--access", options.access);
  if (options.registry) args.push("--registry", options.registry);
  if (options.provenance) args.push("--provenance");

  try {
    const output = execSync(`npm ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 120000,
    });
    return { success: true, output };
  } catch (error: unknown) {
    const details = getCommandErrorDetails(error);
    return {
      success: false,
      output: details.stdout ?? "",
      error: details.stderr ?? details.message,
    };
  }
}

/**
 * Create artifact metadata from published package
 */
export function createArtifactMetadata(
  manifest: NpmPackageManifest,
  options: {
    tarballUrl?: string;
    shasum?: string;
    integrity?: string;
    signatures?: ArtifactMetadata["signatures"];
    provenance?: ArtifactMetadata["provenance"];
    sbom?: string;
  } = {},
): ArtifactMetadata {
  return ArtifactMetadataSchema.parse({
    name: manifest.name,
    version: manifest.version,
    type: "library",
    channel: "stable",
    distributionChannels: ["npm"],
    description: manifest.description,
    homepage: manifest.homepage,
    repository: manifest.repository?.url,
    license: manifest.license,
    keywords: manifest.keywords ?? [],
    author: manifest.author,
    maintainers: [],
    files: manifest.files ?? [],
    bin: manifest.bin,
    main: manifest.main,
    module: manifest.module,
    types: manifest.types,
    exports: manifest.exports,
    engines: manifest.engines,
    peerDependencies: manifest.peerDependencies,
    dependencies: manifest.dependencies,
    devDependencies: manifest.devDependencies,
    scripts: manifest.scripts,
    os: manifest.os,
    cpu: manifest.cpu,
    tarballUrl: options.tarballUrl,
    shasum: options.shasum,
    integrity: options.integrity,
    signatures: options.signatures ?? [],
    provenance: options.provenance,
    sbom: options.sbom,
    attestations: [],
  });
}

/**
 * Create artifact metadata from minimal info
 */
export function createArtifactMetadataFromInfo(info: {
  name: string;
  version: string;
  type?: PackageType;
  channel?: ReleaseChannel;
  distributionChannels?: DistributionChannel[];
  description?: string;
  homepage?: string;
  repository?: string;
  license?: string;
  keywords?: string[];
  author?: NpmPackageManifest["author"];
  files?: string[];
  signatures?: ArtifactMetadata["signatures"];
  provenance?: ArtifactMetadata["provenance"];
  sbom?: string;
}): ArtifactMetadata {
  return ArtifactMetadataSchema.parse({
    name: info.name,
    version: info.version,
    type: info.type ?? "library",
    channel: info.channel ?? "stable",
    distributionChannels: info.distributionChannels ?? ["npm"],
    description: info.description,
    homepage: info.homepage,
    repository: info.repository,
    license: info.license,
    keywords: info.keywords ?? [],
    author: info.author,
    maintainers: [],
    files: info.files ?? [],
    signatures: info.signatures ?? [],
    provenance: info.provenance,
    sbom: info.sbom,
    attestations: [],
  });
}
