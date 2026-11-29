import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: [],
    exclude: ["node_modules", "dist", "build", "coverage"],
    passWithNoTests: true,
  },
});
