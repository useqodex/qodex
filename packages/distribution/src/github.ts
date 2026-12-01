// Qodex Distribution - GitHub Packages & Releases

import { execSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { getCommandErrorDetails } from "./command-error.js";
import {
  type ArtifactMetadata,
  ArtifactMetadataSchema,
  type GitHubReleaseArtifact,
} from "./types.js";

const __dirname = dirname(fileURLToPath(import.meta.url));

/**
 * Create GitHub Release
 */
export function createGitHubRelease(
  release: GitHubReleaseArtifact,
  options: {
    token?: string;
    repo?: string; // owner/repo
    draft?: boolean;
  } = {},
): { success: boolean; output: string; error?: string; releaseUrl?: string } {
  const repo = options.repo ?? process.env.GITHUB_REPOSITORY;
  if (!repo) {
    return {
      success: false,
      output: "",
      error: "Repository not specified (use GITHUB_REPOSITORY or options.repo)",
    };
  }

  const token = options.token ?? process.env.GITHUB_TOKEN;
  if (!token) {
    return {
      success: false,
      output: "",
      error: "GitHub token not provided",
    };
  }

  // Use gh CLI
  const args = ["release", "create", release.tagName, "--repo", repo];

  if (release.name) args.push("--title", release.name);
  if (release.body) args.push("--notes", release.body);
  if (release.draft || options.draft) args.push("--draft");
  if (release.prerelease) args.push("--prerelease");
  if (release.generateReleaseNotes) args.push("--generate-notes");

  // Add assets
  for (const asset of release.assets) {
    if (existsSync(asset.path)) {
      args.push(asset.path);
    }
  }

  try {
    const output = execSync(`gh ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 120000,
      env: { GH_TOKEN: token },
    });
    return {
      success: true,
      output,
      releaseUrl: `https://github.com/${repo}/releases/tag/${release.tagName}`,
    };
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
 * Upload release asset
 */
export function uploadReleaseAsset(
  releaseTag: string,
  assetPath: string,
  options: {
    token?: string;
    repo?: string;
    name?: string;
    contentType?: string;
  } = {},
): { success: boolean; output: string; error?: string } {
  const repo = options.repo ?? process.env.GITHUB_REPOSITORY;
  const token = options.token ?? process.env.GITHUB_TOKEN;

  if (!repo || !token) {
    return { success: false, output: "", error: "Missing repo or token" };
  }

  if (!existsSync(assetPath)) {
    return { success: false, output: "", error: `Asset not found: ${assetPath}` };
  }

  const args = ["release", "upload", releaseTag, assetPath, "--repo", repo, "--clobber"];

  if (options.name) args.push("--name", options.name);
  if (options.contentType) args.push("--content-type", options.contentType);

  try {
    const output = execSync(`gh ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 120000,
      env: { GH_TOKEN: token },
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
 * Publish to GitHub Packages (npm registry)
 */
export function publishToGitHubPackages(
  packageDir: string,
  options: {
    token?: string;
    registry?: string;
    tag?: string;
    dryRun?: boolean;
  } = {},
): { success: boolean; output: string; error?: string } {
  const token = options.token ?? process.env.GITHUB_TOKEN;
  const registry = options.registry ?? "https://npm.pkg.github.com";

  if (!token) {
    return { success: false, output: "", error: "GitHub token not provided" };
  }

  // Configure npm for GitHub Packages
  execSync(`npm config set //npm.pkg.github.com/:_authToken ${token}`, {
    stdio: "ignore",
  });
  execSync(`npm config set @${packageDir}:registry ${registry}`, {
    stdio: "ignore",
  });

  const args = ["publish", packageDir, "--registry", registry];
  if (options.dryRun) args.push("--dry-run");
  if (options.tag) args.push("--tag", options.tag);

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
 * Create artifact metadata for GitHub Release
 */
export function createGitHubReleaseMetadata(
  release: GitHubReleaseArtifact,
  options: {
    repository: string;
    artifacts: Array<{ name: string; path: string; size: number; sha256: string }>;
  },
): ArtifactMetadata {
  return ArtifactMetadataSchema.parse({
    name: release.name,
    version: release.tagName.replace(/^v/, ""),
    type: "library",
    channel: release.prerelease ? "beta" : "stable",
    distributionChannels: ["github-releases"],
    description: release.body,
    repository: `https://github.com/${options.repository}`,
    files: release.assets.map((a) => a.name),
    tarballUrl: `https://github.com/${options.repository}/releases/download/${release.tagName}/${release.assets[0]?.name}`,
    provenance: {
      buildId: `gh-release-${release.tagName}`,
      sourceRepository: `https://github.com/${options.repository}`,
      sourceRevision: release.targetCommitish ?? "HEAD",
      timestamp: new Date().toISOString(),
    },
  });
}

/**
 * List GitHub Releases
 */
export function listGitHubReleases(
  options: { token?: string; repo?: string; limit?: number } = {},
): {
  success: boolean;
  releases: Array<{ tag: string; name: string; publishedAt: string; prerelease: boolean }>;
  error?: string;
} {
  const repo = options.repo ?? process.env.GITHUB_REPOSITORY;
  const token = options.token ?? process.env.GITHUB_TOKEN;

  if (!repo || !token) {
    return { success: false, releases: [], error: "Missing repo or token" };
  }

  const args = [
    "release",
    "list",
    "--repo",
    repo,
    "--limit",
    String(options.limit ?? 50),
    "--json",
    "tagName,name,publishedAt,isPrerelease",
  ];

  try {
    const output = execSync(`gh ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 60000,
      env: { GH_TOKEN: token },
    });
    const parsed: unknown = JSON.parse(output);
    if (!Array.isArray(parsed)) {
      throw new Error("GitHub CLI returned an invalid release list.");
    }

    const releases = parsed.map((value) => {
      if (typeof value !== "object" || value === null) {
        throw new Error("GitHub CLI returned an invalid release entry.");
      }
      const tagName = Reflect.get(value, "tagName");
      const name = Reflect.get(value, "name");
      const publishedAt = Reflect.get(value, "publishedAt");
      const prerelease = Reflect.get(value, "isPrerelease");
      if (
        typeof tagName !== "string" ||
        typeof publishedAt !== "string" ||
        typeof prerelease !== "boolean"
      ) {
        throw new Error("GitHub CLI returned a release entry with missing fields.");
      }

      return {
        tag: tagName,
        name: typeof name === "string" ? name : tagName,
        publishedAt,
        prerelease,
      };
    });
    return {
      success: true,
      releases,
    };
  } catch (error: unknown) {
    const details = getCommandErrorDetails(error);
    return { success: false, releases: [], error: details.stderr ?? details.message };
  }
}
