// Qodex Distribution - GitHub Packages & Releases

import { execSync } from "node:child_process";
import { writeFileSync, readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  type GitHubReleaseArtifact,
  GitHubReleaseArtifactSchema,
  type ArtifactMetadata,
  ArtifactMetadataSchema,
  type DistributionChannel,
  type ReleaseChannel,
} from "./types.js";
import { z } from "zod";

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
  } = {}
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
      env: { ...process.env, GH_TOKEN: token },
    });
    return { success: true, output, releaseUrl: `https://github.com/${repo}/releases/tag/${release.tagName}` };
  } catch (e: any) {
    return {
      success: false,
      output: e.stdout ?? "",
      error: e.stderr ?? e.message,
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
  } = {}
): { success: boolean; output: string; error?: string } {
  const repo = options.repo ?? process.env.GITHUB_REPOSITORY;
  const token = options.token ?? process.env.GITHUB_TOKEN;

  if (!repo || !token) {
    return { success: false, output: "", error: "Missing repo or token" };
  }

  if (!existsSync(assetPath)) {
    return { success: false, output: "", error: `Asset not found: ${assetPath}` };
  }

  const args = [
    "release",
    "upload",
    releaseTag,
    assetPath,
    "--repo",
    repo,
    "--clobber",
  ];

  if (options.name) args.push("--name", options.name);
  if (options.contentType) args.push("--content-type", options.contentType);

  try {
    const output = execSync(`gh ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 120000,
      env: { ...process.env, GH_TOKEN: token },
    });
    return { success: true, output };
  } catch (e: any) {
    return {
      success: false,
      output: e.stdout ?? "",
      error: e.stderr ?? e.message,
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
  } = {}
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
  } catch (e: any) {
    return {
      success: false,
      output: e.stdout ?? "",
      error: e.stderr ?? e.message,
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
  }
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
  options: {
    token?: string;
    repo?: string;
    limit?: number;
  } = {}
): { success: boolean; releases: Array<{ tag: string; name: string; publishedAt: string; prerelease: boolean }>; error?: string } {
  const repo = options.repo ?? process.env.GITHUB_REPOSITORY;
  const token = options.token ?? process.env.GITHUB_TOKEN;

  if (!repo || !token) {
    return { success: false, releases: [], error: "Missing repo or token" };
  }

  const args = ["release", "list", "--repo", repo, "--limit", String(options.limit ?? 50), "--json", "tagName,name,publishedAt,isPrerelease"];

  try {
    const output = execSync(`gh ${args.join(" ")}`, {
      encoding: "utf-8",
      stdio: "pipe",
      timeout: 60000,
      env: { ...process.env, GH_TOKEN: token },
    });
    const releases = JSON.parse(output);
    return {
      success: true,
      releases: releases.map((r: any) => ({
        tag: r.tagName,
        name: r.name,
        publishedAt: r.publishedAt,
        prerelease: r.isPrerelease,
      })),
    };
  } catch (e: any) {
    return { success: false, releases: [], error: e.stderr ?? e.message };
  }
}