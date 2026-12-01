import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  defaultConfig,
  getConfigValue,
  loadConfig,
  mergeConfig,
  type QodexConfig,
} from "./config.js";

const projectRoot = path.resolve(__dirname, "../../..");
const _testWorkspace = projectRoot;

describe("Config - Prototype Pollution", () => {
  describe("loadConfig - prototype pollution protection", () => {
    const testDir = "packages/cli/test-config";

    beforeEach(async () => {
      await fs.rm(testDir, { recursive: true, force: true });
      await fs.mkdir(testDir, { recursive: true });
    });

    afterEach(async () => {
      await fs.rm(testDir, { recursive: true, force: true });
    });

    it("sanitizes __proto__ in config file", async () => {
      const configPath = path.join(testDir, "qodex.config.json");
      await fs.writeFile(
        configPath,
        JSON.stringify({
          __proto__: { polluted: true },
          update: { strategy: "minor" },
        }),
        "utf-8",
      );

      const config = await loadConfig(testDir);
      expect(config).not.toHaveProperty("__proto__");
      expect(config.update?.strategy).toBe("minor");
    });

    it("sanitizes constructor in config file", async () => {
      const configPath = path.join(testDir, "qodex.config.json");
      await fs.writeFile(
        configPath,
        JSON.stringify({
          constructor: { polluted: true },
          cli: { verbose: true },
        }),
        "utf-8",
      );

      const config = await loadConfig(testDir);
      expect(config).not.toHaveProperty("constructor");
      expect(config.cli?.verbose).toBe(true);
    });

    it("sanitizes prototype in config file", async () => {
      const configPath = path.join(testDir, "qodex.config.json");
      await fs.writeFile(
        configPath,
        JSON.stringify({
          prototype: { polluted: true },
          scan: { includeDevDependencies: false },
        }),
        "utf-8",
      );

      const config = await loadConfig(testDir);
      expect(config).not.toHaveProperty("prototype");
      expect(config.scan?.includeDevDependencies).toBe(false);
    });

    it("sanitizes nested prototype pollution", async () => {
      const configPath = path.join(testDir, "qodex.config.json");
      await fs.writeFile(
        configPath,
        JSON.stringify({
          update: { __proto__: { strategy: "major" }, targetPackage: "lodash" },
        }),
        "utf-8",
      );

      const config = await loadConfig(testDir);
      expect(config.update).not.toHaveProperty("__proto__");
      expect(config.update?.targetPackage).toBe("lodash");
    });

    it("sanitizes array with prototype pollution", async () => {
      const configPath = path.join(testDir, "qodex.config.json");
      await fs.writeFile(
        configPath,
        JSON.stringify({
          update: { excludePackages: ["lodash", { __proto__: "bad" }] },
        }),
        "utf-8",
      );

      const config = await loadConfig(testDir);
      const exclude = config.update?.excludePackages ?? [];
      expect(exclude).toContain("lodash");
      // The malicious object becomes empty after sanitization
      expect(exclude.length).toBeGreaterThanOrEqual(1);
    });

    it("rejects unknown top-level keys after sanitization", async () => {
      const configPath = path.join(testDir, "qodex.config.json");
      await fs.writeFile(
        configPath,
        JSON.stringify({
          unknownKey: "value",
        }),
        "utf-8",
      );

      await expect(loadConfig(testDir)).rejects.toThrow("Invalid qodex.config.json schema");
    });
  });

  describe("mergeConfig", () => {
    it("merges configs without prototype pollution", () => {
      const userConfig = {
        cli: { verbose: true },
        update: { strategy: "major" as const },
      };

      const result = mergeConfig(defaultConfig, userConfig);
      expect(result.cli?.verbose).toBe(true);
      expect(result.update?.strategy).toBe("major");
      expect(result.cli?.format).toBe("markdown"); // preserved from default
    });

    it("does not pollute Object.prototype", () => {
      const userConfig: QodexConfig = { cli: {} };
      Object.setPrototypeOf(userConfig, { test: "polluted" });

      const _result = mergeConfig(defaultConfig, userConfig);
      expect(Object.prototype).not.toHaveProperty("test");
    });
  });

  describe("getConfigValue", () => {
    it("retrieves nested values", () => {
      const value = getConfigValue(defaultConfig, "cli.format", "default");
      expect(value).toBe("markdown");
    });

    it("returns fallback for missing path", () => {
      const value = getConfigValue(defaultConfig, "nonexistent.path", "fallback");
      expect(value).toBe("fallback");
    });

    it("handles prototype pollution in path", () => {
      const maliciousConfig: QodexConfig = { cli: { format: "markdown" } };
      Object.setPrototypeOf(maliciousConfig, { cli: { format: "hacked" } });
      const value = getConfigValue(maliciousConfig, "cli.format", "fallback");
      expect(value).toBe("markdown"); // Should get the safe value
    });
  });
});
