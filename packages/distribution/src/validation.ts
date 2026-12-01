// Qodex Distribution - Validation

import { execSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  ArtifactMetadataSchema,
  type NpmPackageManifest,
  NpmPackageManifestSchema,
  type ValidationResult,
  ValidationResultSchema,
} from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

function getStringProperty(value: unknown, key: string): string | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const property = Reflect.get(value, key);
  return typeof property === "string" ? property : undefined;
}

/**
 * Validate artifact metadata
 */
export function validateArtifactMetadata(metadata: unknown): ValidationResult {
  const checks: ValidationResult["checks"] = [];

  try {
    const artifact = ArtifactMetadataSchema.parse(metadata);

    checks.push({ name: "schema-valid", passed: true, severity: "info" });

    // Check required fields
    if (!artifact.name) {
      checks.push({ name: "name", passed: false, severity: "error", message: "Missing name" });
    } else {
      checks.push({ name: "name", passed: true, severity: "info" });
    }

    if (!artifact.version) {
      checks.push({
        name: "version",
        passed: false,
        severity: "error",
        message: "Missing version",
      });
    } else if (!/^\d+\.\d+\.\d+(-.+)?$/.test(artifact.version)) {
      checks.push({
        name: "version-format",
        passed: false,
        severity: "warning",
        message: "Version does not follow semver",
      });
    } else {
      checks.push({ name: "version", passed: true, severity: "info" });
    }

    if (!artifact.license) {
      checks.push({
        name: "license",
        passed: false,
        severity: "warning",
        message: "Missing license",
      });
    } else {
      checks.push({ name: "license", passed: true, severity: "info" });
    }

    if (!artifact.repository) {
      checks.push({
        name: "repository",
        passed: false,
        severity: "warning",
        message: "Missing repository URL",
      });
    } else {
      checks.push({ name: "repository", passed: true, severity: "info" });
    }

    // Check integrity
    if (artifact.distributionChannels.includes("npm") && !artifact.integrity) {
      checks.push({
        name: "integrity",
        passed: false,
        severity: "warning",
        message: "Missing npm integrity hash",
      });
    } else if (artifact.integrity) {
      checks.push({ name: "integrity", passed: true, severity: "info" });
    }

    // Check provenance
    if (!artifact.provenance) {
      checks.push({
        name: "provenance",
        passed: false,
        severity: "warning",
        message: "Missing build provenance",
      });
    } else {
      checks.push({ name: "provenance", passed: true, severity: "info" });
    }

    // Check SBOM
    if (!artifact.sbom) {
      checks.push({ name: "sbom", passed: false, severity: "info", message: "No SBOM attached" });
    } else {
      checks.push({ name: "sbom", passed: true, severity: "info" });
    }

    // Check signatures
    if (artifact.signatures.length === 0) {
      checks.push({
        name: "signatures",
        passed: false,
        severity: "info",
        message: "No signatures",
      });
    } else {
      checks.push({ name: "signatures", passed: true, severity: "info" });
    }
  } catch (e) {
    checks.push({
      name: "schema-valid",
      passed: false,
      severity: "error",
      message: `Schema validation failed: ${e}`,
    });
  }

  const errors = checks.filter((c) => !c.passed && c.severity === "error").length;
  const warnings = checks.filter((c) => !c.passed && c.severity === "warning").length;

  return ValidationResultSchema.parse({
    valid: errors === 0,
    packageName: getStringProperty(metadata, "name") ?? "unknown",
    version: getStringProperty(metadata, "version") ?? "unknown",
    checks,
    summary: { errors, warnings, info: checks.length - errors - warnings },
  });
}

/**
 * Validate package directory comprehensively
 */
export function validatePackageDirectory(
  packageDir: string,
  options: {
    checkTestCoverage?: boolean;
    minCoverage?: number;
    checkDependencies?: boolean;
    checkLicenses?: boolean;
    allowedLicenses?: string[];
    checkBundleSize?: boolean;
    maxBundleSizeKB?: number;
  } = {},
): ValidationResult {
  const checks: ValidationResult["checks"] = [];

  // Package.json validation
  const pkgPath = join(packageDir, "package.json");
  if (!existsSync(pkgPath)) {
    checks.push({
      name: "package-json-exists",
      passed: false,
      severity: "error",
      message: "package.json not found",
    });
    return createResult("unknown", "unknown", checks);
  }

  let manifest: NpmPackageManifest;
  try {
    manifest = NpmPackageManifestSchema.parse(JSON.parse(readFileSync(pkgPath, "utf-8")));
  } catch (e) {
    checks.push({
      name: "package-json-valid",
      passed: false,
      severity: "error",
      message: `Invalid package.json: ${e}`,
    });
    return createResult("unknown", "unknown", checks);
  }

  checks.push({ name: "package-json-valid", passed: true, severity: "info" });

  // Required fields
  for (const field of ["name", "version", "license"] as const) {
    if (!manifest[field]) {
      checks.push({
        name: `required-${field}`,
        passed: false,
        severity: "error",
        message: `Missing required field: ${field}`,
      });
    } else {
      checks.push({ name: `required-${field}`, passed: true, severity: "info" });
    }
  }

  // Version format
  if (manifest.version && !/^\d+\.\d+\.\d+(-.+)?$/.test(manifest.version)) {
    checks.push({
      name: "version-format",
      passed: false,
      severity: "warning",
      message: "Version does not follow semver",
    });
  } else if (manifest.version) {
    checks.push({ name: "version-format", passed: true, severity: "info" });
  }

  // Check files exist
  const filesToCheck = ["README.md", "LICENSE", "CHANGELOG.md"];
  for (const file of filesToCheck) {
    if (existsSync(join(packageDir, file))) {
      checks.push({ name: `file-${file}`, passed: true, severity: "info" });
    } else {
      checks.push({
        name: `file-${file}`,
        passed: false,
        severity: "warning",
        message: `Recommended file missing: ${file}`,
      });
    }
  }

  // Check declared files
  if (manifest.files) {
    for (const file of manifest.files) {
      if (existsSync(join(packageDir, file))) {
        checks.push({ name: `declared-file-${file}`, passed: true, severity: "info" });
      } else {
        checks.push({
          name: `declared-file-${file}`,
          passed: false,
          severity: "error",
          message: `File in "files" not found: ${file}`,
        });
      }
    }
  }

  // Check for test coverage
  if (options.checkTestCoverage) {
    const coveragePath = join(packageDir, "coverage", "coverage-summary.json");
    if (existsSync(coveragePath)) {
      try {
        const coverage = JSON.parse(readFileSync(coveragePath, "utf-8"));
        const total = coverage.total;
        if (total?.lines && total.lines.pct >= (options.minCoverage ?? 80)) {
          checks.push({ name: "test-coverage", passed: true, severity: "info" });
        } else {
          checks.push({
            name: "test-coverage",
            passed: false,
            severity: "warning",
            message: `Coverage ${total?.lines?.pct ?? 0}% below ${options.minCoverage ?? 80}%`,
          });
        }
      } catch {
        checks.push({
          name: "test-coverage",
          passed: false,
          severity: "info",
          message: "Could not parse coverage",
        });
      }
    } else {
      checks.push({
        name: "test-coverage",
        passed: false,
        severity: "info",
        message: "No coverage data found",
      });
    }
  }

  // Check dependencies
  if (options.checkDependencies) {
    try {
      const auditOutput = execSync("npm audit --json", {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 120000,
      });
      const audit = JSON.parse(auditOutput);
      const vulns = audit.metadata?.vulnerabilities ?? {};
      const high = (vulns.high ?? 0) + (vulns.critical ?? 0);
      if (high === 0) {
        checks.push({ name: "dependencies-audit", passed: true, severity: "info" });
      } else {
        checks.push({
          name: "dependencies-audit",
          passed: false,
          severity: "warning",
          message: `${high} high/critical vulnerabilities found`,
        });
      }
    } catch {
      checks.push({
        name: "dependencies-audit",
        passed: false,
        severity: "info",
        message: "Could not run audit",
      });
    }
  }

  // Check licenses
  if (options.checkLicenses && options.allowedLicenses) {
    try {
      const licenseOutput = execSync("npx license-checker --json", {
        cwd: packageDir,
        encoding: "utf-8",
        stdio: "pipe",
        timeout: 60000,
      });
      const licenses: unknown = JSON.parse(licenseOutput);
      if (typeof licenses !== "object" || licenses === null || Array.isArray(licenses)) {
        throw new Error("License checker returned an invalid response.");
      }
      const disallowed: string[] = [];
      for (const info of Object.values(licenses)) {
        if (typeof info !== "object" || info === null || Array.isArray(info)) {
          throw new Error("License checker returned an invalid package entry.");
        }
        const licenseValue = Reflect.get(info, "licenses");
        let packageLicenses: string[];
        if (typeof licenseValue === "string") {
          packageLicenses = [licenseValue];
        } else if (
          Array.isArray(licenseValue) &&
          licenseValue.every((license): license is string => typeof license === "string")
        ) {
          packageLicenses = licenseValue;
        } else if (licenseValue === undefined || licenseValue === null) {
          packageLicenses = [];
        } else {
          throw new Error("License checker returned an invalid license value.");
        }

        for (const license of packageLicenses) {
          if (!options.allowedLicenses?.includes(license)) {
            disallowed.push(license);
          }
        }
      }
      if (disallowed.length === 0) {
        checks.push({ name: "licenses", passed: true, severity: "info" });
      } else {
        checks.push({
          name: "licenses",
          passed: false,
          severity: "error",
          message: `Disallowed licenses: ${[...new Set(disallowed)].join(", ")}`,
        });
      }
    } catch {
      checks.push({
        name: "licenses",
        passed: false,
        severity: "info",
        message: "Could not check licenses",
      });
    }
  }

  // Check bundle size
  if (options.checkBundleSize) {
    const distPath = join(packageDir, "dist");
    if (existsSync(distPath)) {
      let totalSize = 0;
      function calcSize(dir: string) {
        for (const file of readdirSync(dir)) {
          const full = join(dir, file);
          const stat = statSync(full);
          if (stat.isDirectory()) {
            calcSize(full);
          } else {
            totalSize += stat.size;
          }
        }
      }
      calcSize(distPath);
      const sizeKB = totalSize / 1024;
      if (sizeKB <= (options.maxBundleSizeKB ?? 5000)) {
        checks.push({ name: "bundle-size", passed: true, severity: "info" });
      } else {
        checks.push({
          name: "bundle-size",
          passed: false,
          severity: "warning",
          message: `Bundle size ${sizeKB.toFixed(0)}KB exceeds ${options.maxBundleSizeKB}KB`,
        });
      }
    } else {
      checks.push({
        name: "bundle-size",
        passed: false,
        severity: "info",
        message: "No dist directory",
      });
    }
  }

  // Check for .npmignore or files field
  if (!manifest.files && !existsSync(join(packageDir, ".npmignore"))) {
    checks.push({
      name: "npmignore",
      passed: false,
      severity: "warning",
      message: "No .npmignore or files field - all files will be published",
    });
  } else {
    checks.push({ name: "npmignore", passed: true, severity: "info" });
  }

  return createResult(manifest.name, manifest.version, checks);
}

function createResult(
  packageName: string,
  version: string,
  checks: ValidationResult["checks"],
): ValidationResult {
  const errors = checks.filter((c) => !c.passed && c.severity === "error").length;
  const warnings = checks.filter((c) => !c.passed && c.severity === "warning").length;
  const info = checks.filter((c) => c.passed && c.severity === "info").length;

  return ValidationResultSchema.parse({
    valid: errors === 0,
    packageName,
    version,
    checks,
    summary: { errors, warnings, info },
  });
}

/**
 * Validate release result
 */
export function validateReleaseResult(result: unknown): ValidationResult {
  const checks: ValidationResult["checks"] = [];
  let version = "unknown";

  try {
    const release = z
      .object({
        success: z.boolean(),
        version: z.string(),
        tag: z.string(),
        timestamp: z.string(),
        packages: z.array(
          z.object({
            name: z.string(),
            version: z.string(),
            channel: z.string(),
            artifact: z.unknown(),
            errors: z.array(z.string()),
          }),
        ),
        errors: z.array(z.string()),
      })
      .parse(result);
    version = release.version;

    checks.push({ name: "schema-valid", passed: true, severity: "info" });

    if (!release.success) {
      checks.push({
        name: "release-success",
        passed: false,
        severity: "error",
        message: "Release marked as failed",
      });
    } else {
      checks.push({ name: "release-success", passed: true, severity: "info" });
    }

    for (const pkg of release.packages) {
      if (pkg.errors.length > 0) {
        checks.push({
          name: `package-${pkg.name}-errors`,
          passed: false,
          severity: "error",
          message: `Package ${pkg.name} has errors: ${pkg.errors.join(", ")}`,
        });
      } else {
        checks.push({ name: `package-${pkg.name}-errors`, passed: true, severity: "info" });
      }

      const artifactValidation = validateArtifactMetadata(pkg.artifact);
      checks.push(...artifactValidation.checks);
    }

    if (release.errors.length > 0) {
      checks.push({
        name: "release-errors",
        passed: false,
        severity: "error",
        message: `Release errors: ${release.errors.join(", ")}`,
      });
    } else {
      checks.push({ name: "release-errors", passed: true, severity: "info" });
    }
  } catch (e) {
    checks.push({
      name: "schema-valid",
      passed: false,
      severity: "error",
      message: `Invalid release result: ${e}`,
    });
  }

  const errors = checks.filter((c) => !c.passed && c.severity === "error").length;
  const warnings = checks.filter((c) => !c.passed && c.severity === "warning").length;
  const info = checks.filter((c) => c.passed && c.severity === "info").length;

  return ValidationResultSchema.parse({
    valid: errors === 0,
    packageName: "release",
    version,
    checks,
    summary: { errors, warnings, info },
  });
}
