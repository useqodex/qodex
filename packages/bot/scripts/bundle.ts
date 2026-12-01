// Bundle script for Qodex Bot
// Uses esbuild to bundle the bot into a single file

import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const __dirname = dirname(fileURLToPath(import.meta.url));
const pkgDir = join(__dirname, "..");

async function main() {
  // Bundle with esbuild (tsc already run by turbo)
  await build({
    entryPoints: [join(pkgDir, "src/index.ts")],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "esm",
    outfile: join(pkgDir, "dist/index.js"),
    external: ["@actions/*", "@octokit/*"],
    sourcemap: true,
    packages: "external",
  });

  // Copy action.yml if exists
  const actionYml = join(pkgDir, "action.yml");
  if (existsSync(actionYml)) {
    copyFileSync(actionYml, join(pkgDir, "dist/action.yml"));
  }

  console.log("Bot bundled successfully");
}

main().catch((error) => {
  console.error("Bundle failed:", error);
  process.exit(1);
});
