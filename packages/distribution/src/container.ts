// Qodex Distribution - Container Images

import { execSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getCommandErrorDetails } from "./command-error.js";
import {
  type ArtifactMetadata,
  ArtifactMetadataSchema,
  type ContainerImageConfig,
  ContainerImageConfigSchema,
} from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Validate container image configuration
 */
export function validateContainerConfig(config: unknown): ContainerImageConfig {
  return ContainerImageConfigSchema.parse(config);
}

/**
 * Build container image with BuildKit
 */
export function buildContainerImage(
  config: ContainerImageConfig,
  options: {
    cacheFrom?: string[];
    cacheTo?: string;
    load?: boolean;
    push?: boolean;
    noCache?: boolean;
    buildArgs?: Record<string, string>;
  } = {},
): { success: boolean; imageId?: string; output: string; error?: string; digest?: string } {
  const args = ["buildx", "build"];

  // Platforms
  if (config.platforms.length > 0) {
    args.push("--platform", config.platforms.join(","));
  }

  // Dockerfile
  args.push("-f", config.dockerfile);

  // Context
  args.push(config.context);

  // Tags
  const fullTag = config.registry
    ? `${config.registry}/${config.name}:${config.tag}`
    : `${config.name}:${config.tag}`;
  args.push("-t", fullTag);

  // Build args
  const buildArgs = { ...config.buildArgs, ...options.buildArgs };
  for (const [key, value] of Object.entries(buildArgs)) {
    args.push("--build-arg", `${key}=${value}`);
  }

  // Labels
  for (const [key, value] of Object.entries(config.labels)) {
    args.push("--label", `${key}=${value}`);
  }

  // Cache
  if (options.cacheFrom) {
    for (const cache of options.cacheFrom) {
      args.push("--cache-from", cache);
    }
  }
  if (options.cacheTo) {
    args.push("--cache-to", options.cacheTo);
  }

  // Load/Push
  if (options.load) {
    args.push("--load");
  }
  if (options.push) {
    args.push("--push");
  }

  // No cache
  if (options.noCache) {
    args.push("--no-cache");
  }

  // SBOM
  if (config.sbom) {
    args.push("--sbom", "true");
  }

  // Provenance
  if (config.provenance) {
    args.push("--provenance", "true");
  }

  try {
    const output = execSync(`docker ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 600000,
    });

    // Extract image digest from output
    const digestMatch = output.match(/sha256:[a-f0-9]{64}/);
    const digest = digestMatch ? digestMatch[0] : undefined;

    const result: { success: true; output: string; imageId: string; digest?: string } = {
      success: true,
      output,
      imageId: fullTag,
    };
    if (digest) {
      result.digest = digest;
    }
    return result;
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
 * Push container image to registry
 */
export function pushContainerImage(
  imageRef: string,
  options: {
    allTags?: boolean;
  } = {},
): { success: boolean; output: string; error?: string } {
  const args = ["push"];
  if (options.allTags) args.push("-a");
  args.push(imageRef);

  try {
    const output = execSync(`docker ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 300000,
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
 * Sign container image with cosign
 */
export function signContainerImage(
  imageRef: string,
  options: {
    key?: string;
    password?: string;
    yes?: boolean;
  } = {},
): { success: boolean; output: string; error?: string } {
  const args = ["sign"];

  if (options.key) {
    args.push("--key", options.key);
  }
  if (options.password) {
    args.push("--password", options.password);
  }
  if (options.yes) {
    args.push("--yes");
  }

  args.push(imageRef);

  try {
    const output = execSync(`cosign ${args.join(" ")}`, {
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
 * Verify container image signature
 */
export function verifyContainerImage(
  imageRef: string,
  options: {
    key?: string;
    certificate?: string;
    certificateIdentity?: string;
    certificateOidcIssuer?: string;
  } = {},
): { success: boolean; output: string; error?: string } {
  const args = ["verify"];

  if (options.key) {
    args.push("--key", options.key);
  }
  if (options.certificate) {
    args.push("--certificate", options.certificate);
  }
  if (options.certificateIdentity) {
    args.push("--certificate-identity", options.certificateIdentity);
  }
  if (options.certificateOidcIssuer) {
    args.push("--certificate-oidc-issuer", options.certificateOidcIssuer);
  }

  args.push(imageRef);

  try {
    const output = execSync(`cosign ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 60000,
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
 * Generate SBOM for container image
 */
export function generateContainerSbom(
  imageRef: string,
  options: {
    format?: "spdx" | "cyclonedx" | "json";
    output?: string;
  } = {},
): { success: boolean; sbom?: string; output: string; error?: string } {
  const args = ["sbom", imageRef];

  if (options.format) {
    args.push("--format", options.format);
  }
  if (options.output) {
    args.push("--output", options.output);
  }

  try {
    const output = execSync(`docker ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 120000,
    });
    return { success: true, sbom: output, output };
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
 * Create artifact metadata for container image
 */
export function createContainerMetadata(
  config: ContainerImageConfig,
  options: {
    digest?: string;
    sbom?: string;
    signatures?: ArtifactMetadata["signatures"];
    provenance?: ArtifactMetadata["provenance"];
  } = {},
): ArtifactMetadata {
  const fullName = config.registry ? `${config.registry}/${config.name}` : config.name;

  return ArtifactMetadataSchema.parse({
    name: fullName,
    version: config.tag,
    type: "container",
    channel: config.tag.includes("-") ? "beta" : "stable",
    distributionChannels: ["container-registry"],
    repository: config.registry ? `https://${config.registry}/${config.name}` : undefined,
    labels: config.labels,
    tarballUrl: undefined,
    integrity: options.digest,
    signatures: options.signatures ?? [],
    provenance: options.provenance,
    sbom: options.sbom,
  });
}

/**
 * Scan container for vulnerabilities
 */
export function scanContainerImage(
  imageRef: string,
  options: {
    severity?: "critical" | "high" | "medium" | "low";
    format?: "table" | "json" | "sarif";
    output?: string;
  } = {},
): { success: boolean; output: string; error?: string } {
  const args = ["scan", imageRef];

  if (options.severity) {
    args.push("--severity", options.severity);
  }
  if (options.format) {
    args.push("--format", options.format);
  }
  if (options.output) {
    args.push("--output", options.output);
  }

  try {
    const output = execSync(`trivy ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 300000,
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
