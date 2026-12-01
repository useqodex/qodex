import type { UpdatePlan } from "@qodex/domain";
import { describe, expect, it } from "vitest";
import { MutationApprovalStore } from "./mutation-approval.js";
import { toolDefinitions } from "./types.js";

function createTestPlan(planId: string = "plan-1"): UpdatePlan {
  return {
    planId,
    schemaVersion: "1.0.0",
    engineVersion: "0.1.0",
    repositorySnapshot: {
      path: "/repo",
      digest: "sha256-test",
      capturedAt: "2026-12-01T00:00:00.000Z",
    },
    policyVersion: undefined,
    generatedAt: "2026-12-01T00:00:00.000Z",
    updates: [],
    groups: [],
    conflicts: [],
    exclusions: [],
    warnings: [],
    validationRequirements: [],
  };
}

describe("MCP Security Tests", () => {
  it("should have all required tool definitions", () => {
    const toolNames = toolDefinitions.map((t) => t.name);
    const requiredTools = [
      "qodex_scan",
      "qodex_inspect",
      "qodex_graph",
      "qodex_versions",
      "qodex_plan_update",
      "qodex_execute_update",
      "qodex_risk_scan",
      "qodex_ci_analyze",
      "qodex_review",
      "qodex_policy_evaluate",
      "qodex_intelligence_scan",
      "qodex_mutation_approval",
    ];

    for (const tool of requiredTools) {
      expect(toolNames).toContain(tool);
    }
  });

  it("should have proper input schemas for all tools", () => {
    for (const toolDef of toolDefinitions) {
      expect(toolDef.inputSchema).toBeDefined();
      expect(toolDef.inputSchema.type).toBe("object");
      expect(toolDef.inputSchema.properties).toBeDefined();
      expect(toolDef.inputSchema.required).toBeDefined();
      expect(Array.isArray(toolDef.inputSchema.required)).toBe(true);
    }
  });

  it("should validate rootPath is required for all tools that operate on repositories", () => {
    // Tools that don't require rootPath: qodex_inspect, qodex_versions
    const toolsWithoutRootPath = ["qodex_inspect", "qodex_versions"];

    for (const toolDef of toolDefinitions) {
      if (!toolsWithoutRootPath.includes(toolDef.name)) {
        expect(toolDef.inputSchema.required).toContain("rootPath");
      }
    }
  });

  it("should have proper tool descriptions", () => {
    for (const toolDef of toolDefinitions) {
      expect(toolDef.description).toBeDefined();
      expect(typeof toolDef.description).toBe("string");
      expect(toolDef.description.length).toBeGreaterThan(10);
    }
  });

  it("should have consistent naming convention", () => {
    for (const toolDef of toolDefinitions) {
      expect(toolDef.name).toMatch(/^qodex_[a-z_]+$/);
    }
  });

  it("should not expose internal implementation details in schemas", () => {
    for (const toolDef of toolDefinitions) {
      const schemaStr = JSON.stringify(toolDef.inputSchema);
      // Should not contain internal paths or implementation details
      expect(schemaStr).not.toContain("node_modules");
      expect(schemaStr).not.toContain("dist/");
      expect(schemaStr).not.toContain("src/");
      expect(schemaStr).not.toContain("private");
      expect(schemaStr).not.toContain("secret");
      expect(schemaStr).not.toContain("password");
      expect(schemaStr).not.toContain("token");
    }
  });

  it("should validate string enums are properly constrained", () => {
    for (const toolDef of toolDefinitions) {
      const checkEnums = (obj: Record<string, unknown>) => {
        for (const [, value] of Object.entries(obj)) {
          if (value && typeof value === "object") {
            if ("enum" in value && Array.isArray(value.enum)) {
              // Enum values should be strings
              for (const enumVal of value.enum) {
                expect(typeof enumVal).toBe("string");
              }
            }
            checkEnums(value as Record<string, unknown>);
          }
        }
      };
      checkEnums(toolDef.inputSchema.properties as Record<string, unknown>);
    }
  });

  it("should have mutation approval tool with approve/reject enum", () => {
    const mutationTool = toolDefinitions.find((t) => t.name === "qodex_mutation_approval");
    expect(mutationTool).toBeDefined();

    if (mutationTool) {
      const actionProp = mutationTool.inputSchema.properties?.action;
      expect(actionProp).toBeDefined();
      if (actionProp && "enum" in actionProp) {
        expect(actionProp.enum).toEqual(["approve", "reject"]);
      }
    }
  });

  it("should have risk scan with severity threshold enum", () => {
    const riskTool = toolDefinitions.find((t) => t.name === "qodex_risk_scan");
    expect(riskTool).toBeDefined();

    if (riskTool) {
      const severityProp = riskTool.inputSchema.properties?.severityThreshold;
      expect(severityProp).toBeDefined();
      if (severityProp && "enum" in severityProp) {
        expect(severityProp.enum).toEqual(["critical", "high", "medium", "low"]);
      }
    }
  });

  it("should have versions tool with strategy enum", () => {
    const versionsTool = toolDefinitions.find((t) => t.name === "qodex_versions");
    expect(versionsTool).toBeDefined();

    if (versionsTool) {
      const strategyProp = versionsTool.inputSchema.properties?.strategy;
      expect(strategyProp).toBeDefined();
      if (strategyProp && "enum" in strategyProp) {
        expect(strategyProp.enum).toEqual(["patch", "minor", "major", "latest"]);
      }
    }
  });

  it("should have plan_update tool with strategy enum", () => {
    const planTool = toolDefinitions.find((t) => t.name === "qodex_plan_update");
    expect(planTool).toBeDefined();

    if (planTool) {
      const strategyProp = planTool.inputSchema.properties?.strategy;
      expect(strategyProp).toBeDefined();
      if (strategyProp && "enum" in strategyProp) {
        expect(strategyProp.enum).toEqual(["patch", "minor", "major", "latest"]);
      }
    }
  });

  it("should have graph tool with format enum", () => {
    const graphTool = toolDefinitions.find((t) => t.name === "qodex_graph");
    expect(graphTool).toBeDefined();

    if (graphTool) {
      const formatProp = graphTool.inputSchema.properties?.format;
      expect(formatProp).toBeDefined();
      if (formatProp && "enum" in formatProp) {
        expect(formatProp.enum).toEqual(["json", "mermaid", "dot"]);
      }
    }
  });

  it("should require approval before consuming an update plan", () => {
    const store = new MutationApprovalStore();
    const plan = createTestPlan();
    const { approvalId } = store.create("/repo", plan);

    expect(store.consume(approvalId, "/repo", plan)).toBe(false);
    expect(store.approve(approvalId, "/repo", plan)).toBe(true);
    expect(store.consume(approvalId, "/repo", plan)).toBe(true);
    expect(store.consume(approvalId, "/repo", plan)).toBe(false);
  });

  it("should bind approval to repository and exact canonical plan", () => {
    const store = new MutationApprovalStore();
    const plan = createTestPlan();
    const { approvalId } = store.create("/repo", plan);

    expect(store.approve(approvalId, "/other-repo", plan)).toBe(false);
    expect(store.approve(approvalId, "/repo", createTestPlan("plan-2"))).toBe(false);
  });

  it("should require approvalId on mutating MCP tools", () => {
    const executeTool = toolDefinitions.find((t) => t.name === "qodex_execute_update");
    const approvalTool = toolDefinitions.find((t) => t.name === "qodex_mutation_approval");

    expect(executeTool?.inputSchema.required).toContain("approvalId");
    expect(executeTool?.inputSchema.required).toContain("plan");
    expect(approvalTool?.inputSchema.required).toContain("approvalId");
    expect(approvalTool?.inputSchema.required).toContain("plan");
  });
});
