import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  test: {
    include: ["packages/**/*.test.ts", "tools/**/*.test.ts", "apps/**/*.test.ts"],
    exclude: ["node_modules", "dist", "build", "coverage", ".next"],
  },
});
