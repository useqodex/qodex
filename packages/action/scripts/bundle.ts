// Bundle script for GitHub Action distribution

import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const dirName = dirname(fileURLToPath(import.meta.url));
const packageRoot = join(dirName, "..");
const distDir = join(packageRoot, "dist");

async function bundle(): Promise<void> {
  // Clean dist directory
  if (existsSync(distDir)) {
    rmSync(distDir, { recursive: true });
  }
  mkdirSync(distDir, { recursive: true });

  // Build with esbuild
  await build({
    entryPoints: [join(packageRoot, "src/index.ts")],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    outfile: join(distDir, "index.js"),
    external: ["@actions/core", "@actions/github"],
    sourcemap: true,
    sourcesContent: false,
    treeShaking: true,
    minify: false,
  });

  // Copy action.yml to dist
  copyFileSync(join(packageRoot, "action.yml"), join(distDir, "action.yml"));

  // Copy package.json (for npm if needed)
  copyFileSync(join(packageRoot, "package.json"), join(distDir, "package.json"));

  console.log("Action bundled successfully!");
}

bundle().catch((error) => {
  console.error("Bundle failed:", error);
  process.exit(1);
});
