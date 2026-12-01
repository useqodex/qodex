import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendExecutionOptions, ExecutionBackend } from "./index";
import { detectExecutionBackend, executeBatchUpdate, executeInstall, executeUpdate } from "./index";

const mockOptions: BackendExecutionOptions = {
  workingDirectory: "/tmp/test",
  dryRun: true,
};

describe("execution backends", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  describe("executeUpdate", () => {
    it("should handle dry-run for npm backend", async () => {
      const result = await executeUpdate(
        {
          executionBackend: "npm",
          packageIdentity: { name: "lodash" },
          toVersion: "4.17.21",
        },
        mockOptions,
      );

      expect(result.success).toBe(true);
      expect(result.command).toEqual(["npm", "install", "lodash@4.17.21", "--ignore-scripts"]);
      expect(result.output).toContain("[dry-run]");
    });

    it("should handle dry-run for pnpm backend", async () => {
      const result = await executeUpdate(
        {
          executionBackend: "pnpm",
          packageIdentity: { name: "lodash" },
          toVersion: "4.17.21",
        },
        mockOptions,
      );

      expect(result.success).toBe(true);
      expect(result.command).toEqual(["pnpm", "add", "lodash@4.17.21", "--ignore-scripts"]);
      expect(result.output).toContain("[dry-run]");
    });

    it("should handle dry-run for yarn backend", async () => {
      const result = await executeUpdate(
        {
          executionBackend: "yarn",
          packageIdentity: { name: "lodash" },
          toVersion: "4.17.21",
        },
        mockOptions,
      );

      expect(result.success).toBe(true);
      expect(result.command).toEqual(["yarn", "add", "lodash@4.17.21", "--ignore-scripts"]);
      expect(result.output).toContain("[dry-run]");
    });

    it("should handle dry-run for python backend", async () => {
      const result = await executeUpdate(
        {
          executionBackend: "python",
          packageIdentity: { name: "requests" },
          toVersion: "2.31.0",
        },
        mockOptions,
      );

      expect(result.success).toBe(true);
      expect(result.command[0]).toBe("pip");
      expect(result.output).toContain("[dry-run]");
    });

    it("should handle dry-run for rust backend", async () => {
      const result = await executeUpdate(
        {
          executionBackend: "rust",
          packageIdentity: { name: "serde" },
          toVersion: "1.0.193",
        },
        mockOptions,
      );

      expect(result.success).toBe(true);
      expect(result.command[0]).toBe("cargo");
      expect(result.output).toContain("[dry-run]");
    });

    it("should handle dry-run for go backend", async () => {
      const result = await executeUpdate(
        {
          executionBackend: "go",
          packageIdentity: { name: "github.com/gin-gonic/gin" },
          toVersion: "v1.9.1",
        },
        mockOptions,
      );

      expect(result.success).toBe(true);
      expect(result.command[0]).toBe("go");
      expect(result.output).toContain("[dry-run]");
    });

    it("should handle dry-run for java backend", async () => {
      const result = await executeUpdate(
        {
          executionBackend: "java",
          packageIdentity: { name: "org.springframework:spring-core" },
          toVersion: "6.0.13",
        },
        mockOptions,
      );

      expect(result.success).toBe(true);
      expect(result.output).toContain("[dry-run]");
    });
  });

  describe("executeBatchUpdate", () => {
    it("should execute batch updates for npm", async () => {
      const entries = [
        {
          executionBackend: "npm" as ExecutionBackend,
          packageIdentity: { name: "lodash" },
          toVersion: "4.17.21",
        },
        {
          executionBackend: "npm" as ExecutionBackend,
          packageIdentity: { name: "express" },
          toVersion: "4.18.2",
        },
      ];

      const results = await executeBatchUpdate(entries, mockOptions);

      expect(results.length).toBe(2);
      expect(results.every((r) => r.success)).toBe(true);
      expect(results.every((r) => r.output?.includes("[dry-run]"))).toBe(true);
    });

    it("should execute batch updates for pnpm", async () => {
      const entries = [
        {
          executionBackend: "pnpm" as ExecutionBackend,
          packageIdentity: { name: "lodash" },
          toVersion: "4.17.21",
        },
        {
          executionBackend: "pnpm" as ExecutionBackend,
          packageIdentity: { name: "express" },
          toVersion: "4.18.2",
        },
      ];

      const results = await executeBatchUpdate(entries, mockOptions);

      expect(results.length).toBe(1);
      const result = results[0];
      expect(result).toBeDefined();
      if (result) {
        expect(result.success).toBe(true);
        expect(result.command).toContain("pnpm");
        expect(result.command).toContain("add");
        expect(result.output).toContain("[dry-run]");
      }
    });

    it("should execute batch updates grouped by backend", async () => {
      const entries = [
        {
          executionBackend: "npm" as ExecutionBackend,
          packageIdentity: { name: "lodash" },
          toVersion: "4.17.21",
        },
        {
          executionBackend: "pnpm" as ExecutionBackend,
          packageIdentity: { name: "express" },
          toVersion: "4.18.2",
        },
      ];

      const results = await executeBatchUpdate(entries, mockOptions);

      expect(results.length).toBe(2);
      expect(results.every((r) => r.success)).toBe(true);
    });

    it("should return empty array for empty entries", async () => {
      const results = await executeBatchUpdate([], mockOptions);
      expect(results).toEqual([]);
    });
  });

  describe("executeInstall", () => {
    it("should execute npm install", async () => {
      const result = await executeInstall("npm", mockOptions);
      expect(result.success).toBe(true);
      expect(result.command).toEqual(["npm", "install", "--ignore-scripts"]);
      expect(result.output).toContain("[dry-run]");
    });

    it("should execute pnpm install", async () => {
      const result = await executeInstall("pnpm", mockOptions);
      expect(result.success).toBe(true);
      expect(result.command).toEqual(["pnpm", "install", "--ignore-scripts"]);
      expect(result.output).toContain("[dry-run]");
    });

    it("should execute yarn install", async () => {
      const result = await executeInstall("yarn", mockOptions);
      expect(result.success).toBe(true);
      expect(result.command).toEqual(["yarn", "install", "--ignore-scripts"]);
      expect(result.output).toContain("[dry-run]");
    });
  });

  describe("detectExecutionBackend", () => {
    it("should return npm as default", async () => {
      const backend = await detectExecutionBackend("/nonexistent/path");
      expect(backend).toBe("npm");
    });
  });
});
