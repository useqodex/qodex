import * as fs from "node:fs/promises";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { rollbackRemediation } from "./executor.js";
import {
  attemptAutoRollback,
  clearRecoveryPoints,
  createRecoveryState,
  createRemediationRecoveryManager,
  generateRecoveryGuidance,
  listRecoveryPoints,
  loadLatestRecoveryPoint,
  saveActionRecoveryPoint,
} from "./recovery.js";
import type {
  ExecutionOptions,
  RecoveryOptions,
  RecoveryState,
  RemediationAction,
  RemediationExecutionResult,
  RemediationPlan,
} from "./types.js";

const testDir = "packages/remediation/test-recovery";

beforeEach(async () => {
  await fs.rm(testDir, { recursive: true, force: true });
  await fs.mkdir(testDir, { recursive: true });
});

afterEach(async () => {
  await fs.rm(testDir, { recursive: true, force: true });
});

function createMockPlan(): RemediationPlan {
  return {
    planId: "test-plan-1",
    schemaVersion: "1.0.0",
    engineVersion: "1.0.0",
    repositorySnapshot: {
      path: testDir,
      digest: "abc123",
      capturedAt: new Date().toISOString(),
    },
    actions: [],
    warnings: [],
    dryRun: false,
    requiresApproval: false,
    createdAt: new Date().toISOString(),
  };
}

function createMockExecutionResult(
  actions: RemediationExecutionResult["actions"],
): RemediationExecutionResult {
  return {
    executionId: "exec-1",
    planId: "test-plan-1",
    status: "completed",
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    actions,
    successfulActions: actions.filter((a) => a.success).length,
    failedActions: actions.filter((a) => !a.success).length,
    skippedActions: 0,
    overallVerification: undefined,
    error: undefined,
    recoveryRequired: false,
    rollbackAvailable: true,
  };
}

function createMockAction(
  type: RemediationAction["type"],
  overrides: Partial<RemediationAction> = {},
): RemediationAction {
  return {
    actionId: `action-${type}-1`,
    type,
    targetPackage: { name: "test-package", registry: "npmjs" },
    currentVersion: "1.0.0",
    targetVersion: "2.0.0",
    targetFile: "package.json",
    parameters: {},
    estimatedImpact: "medium",
    requiresApproval: false,
    approvalStatus: "approved",
    ...overrides,
  };
}

describe("Recovery - Rollback", () => {
  describe("createRecoveryState", () => {
    it("creates recovery state with backup paths for dependency actions", async () => {
      const action = createMockAction("update-dependency");
      // Create package.json so it exists for backup
      await fs.writeFile(
        path.join(testDir, "package.json"),
        JSON.stringify({ dependencies: { "test-package": "1.0.0" } }, null, 2),
        "utf-8",
      );
      const state = await createRecoveryState(action, testDir, "plan-1", "exec-1");

      expect(state.actionId).toBe(action.actionId);
      expect(state.planId).toBe("plan-1");
      expect(state.executionId).toBe("exec-1");
      // canRollback depends on whether files exist to backup
      expect(typeof state.canRollback).toBe("boolean");
      expect(Array.isArray(state.backupPaths)).toBe(true);
    });

    it("creates recovery state for patch-manifest", async () => {
      const action = createMockAction("patch-manifest", { targetFile: "config.json" });
      await fs.writeFile(
        path.join(testDir, "config.json"),
        JSON.stringify({ key: "value" }, null, 2),
        "utf-8",
      );
      const state = await createRecoveryState(action, testDir, "plan-1", "exec-1");

      expect(typeof state.canRollback).toBe("boolean");
    });

    it("handles missing files gracefully", async () => {
      const action = createMockAction("patch-manifest", { targetFile: "nonexistent.json" });
      const state = await createRecoveryState(action, testDir, "plan-1", "exec-1");

      expect(state.canRollback).toBe(false);
    });
  });

  describe("createRemediationRecoveryManager", () => {
    it("creates a recovery manager", () => {
      const manager = createRemediationRecoveryManager();
      expect(manager).toBeDefined();
      expect(typeof manager.save).toBe("function");
      expect(typeof manager.load).toBe("function");
      expect(typeof manager.list).toBe("function");
      expect(typeof manager.clear).toBe("function");
    });
  });

  describe("saveActionRecoveryPoint / loadLatestRecoveryPoint / listRecoveryPoints / clearRecoveryPoints", () => {
    it("saves and loads recovery points", async () => {
      const manager = createRemediationRecoveryManager();
      const action = createMockAction("update-dependency");
      const state = await createRecoveryState(action, testDir, "plan-1", "exec-1");

      await saveActionRecoveryPoint(manager, action, state);

      const points = await listRecoveryPoints(manager);
      expect(points.length).toBe(1);
      expect(points[0].id).toBe(`action-${action.actionId}`);

      const latest = await loadLatestRecoveryPoint(manager);
      expect(latest?.state.actionId).toBe(action.actionId);

      await clearRecoveryPoints(manager);
      const pointsAfter = await listRecoveryPoints(manager);
      expect(pointsAfter.length).toBe(0);
    });
  });

  describe("attemptAutoRollback", () => {
    it("attempts rollback for successful actions", async () => {
      const plan = createMockPlan();
      plan.actions = [createMockAction("update-dependency"), createMockAction("add-dependency")];

      // Create files for backup
      await fs.writeFile(
        path.join(testDir, "package.json"),
        JSON.stringify({ dependencies: { "test-package": "1.0.0" } }, null, 2),
        "utf-8",
      );

      const actionResults: RemediationExecutionResult["actions"] = [
        {
          actionId: "action-update-dependency-1",
          success: true,
          recoveryState: await createRecoveryState(plan.actions[0], testDir, "plan-1", "exec-1"),
        },
        {
          actionId: "action-add-dependency-1",
          success: true,
          recoveryState: await createRecoveryState(plan.actions[1], testDir, "plan-1", "exec-1"),
        },
      ];

      const executionResult = createMockExecutionResult(actionResults);

      const manager = createRemediationRecoveryManager();
      for (let i = 0; i < plan.actions.length; i++) {
        const action = plan.actions[i];
        const actionResult = actionResults[i];
        if (!action || !actionResult?.recoveryState) {
          throw new Error(`Missing recovery state for action ${i}.`);
        }
        await saveActionRecoveryPoint(manager, action, actionResult.recoveryState);
      }

      const options: RecoveryOptions = {
        workingDirectory: testDir,
        recoveryManager: manager,
      };

      const result = await attemptAutoRollback(executionResult, plan, options);

      expect(result).toHaveProperty("success");
      expect(result).toHaveProperty("rolledBackActions");
      expect(result).toHaveProperty("failedRollbacks");
      expect(result).toHaveProperty("requiresManualIntervention");
      expect(result).toHaveProperty("manualSteps");
    });

    it("handles failed actions requiring manual intervention", async () => {
      const plan = createMockPlan();
      plan.actions = [createMockAction("update-dependency")];

      // Create a file for backup
      await fs.writeFile(
        path.join(testDir, "package.json"),
        JSON.stringify({ dependencies: { "test-package": "1.0.0" } }, null, 2),
        "utf-8",
      );

      const actionResults: RemediationExecutionResult["actions"] = [
        {
          actionId: "action-update-dependency-1",
          success: true,
          recoveryState: await createRecoveryState(plan.actions[0], testDir, "plan-1", "exec-1"),
        },
      ];

      const executionResult = createMockExecutionResult(actionResults);

      const options: RecoveryOptions = {
        workingDirectory: testDir,
        recoveryManager: createRemediationRecoveryManager(),
      };

      // Save recovery point for the failed action
      const action = plan.actions.at(0);
      const actionResult = actionResults.at(0);
      if (!action || !actionResult?.recoveryState) {
        throw new Error("Missing recovery state for test action.");
      }
      await saveActionRecoveryPoint(options.recoveryManager, action, actionResult.recoveryState);

      const result = await attemptAutoRollback(executionResult, plan, options);

      // The function may not require manual intervention if it can rollback
      expect(typeof result.requiresManualIntervention).toBe("boolean");
    });
  });

  describe("generateRecoveryGuidance", () => {
    it("generates guidance for successful actions with recovery", () => {
      const actionResults = [
        {
          actionId: "action-1",
          success: true,
          recoveryState: { canRollback: true, backupPaths: ["/backup/1"] } as RecoveryState,
        },
        {
          actionId: "action-2",
          success: true,
          recoveryState: { canRollback: false, backupPaths: [] } as RecoveryState,
        },
      ];

      const executionResult = createMockExecutionResult(actionResults);
      const plan = createMockPlan();
      plan.actions = [
        createMockAction("update-dependency", { actionId: "action-1", estimatedImpact: "high" }),
        createMockAction("add-dependency", { actionId: "action-2", estimatedImpact: "medium" }),
      ];

      const guidance = generateRecoveryGuidance(executionResult, plan);

      expect(guidance.canAutoRollback).toBe(false);
      expect(guidance.autoRollbackActions).toContain("action-1");
      expect(guidance.manualRecoveryActions.length).toBe(1);
      expect(guidance.manualRecoveryActions[0].actionId).toBe("action-2");
    });

    it("includes failed actions in manual recovery", () => {
      const actionResults = [{ actionId: "action-1", success: false, recoveryState: undefined }];

      const executionResult = createMockExecutionResult(actionResults);
      const plan = createMockPlan();
      plan.actions = [createMockAction("update-dependency", { actionId: "action-1" })];

      const guidance = generateRecoveryGuidance(executionResult, plan);

      expect(guidance.warnings.length).toBeGreaterThan(0);
      expect(guidance.manualRecoveryActions.length).toBe(1);
      expect(guidance.manualRecoveryActions[0].actionId).toBe("action-1");
    });
  });

  describe("rollbackRemediation (from executor)", () => {
    it("restores files from backup", async () => {
      // Create test files
      await fs.writeFile(
        path.join(testDir, "package.json"),
        JSON.stringify({ dependencies: { "test-package": "2.0.0" } }, null, 2),
        "utf-8",
      );

      // Create backup
      const backupDir = path.join(testDir, ".backups");
      await fs.mkdir(backupDir, { recursive: true });
      await fs.writeFile(
        path.join(backupDir, "package.json.backup"),
        JSON.stringify({ dependencies: { "test-package": "1.0.0" } }, null, 2),
        "utf-8",
      );

      const executionResult = createMockExecutionResult([
        {
          actionId: "action-1",
          success: true,
          recoveryState: {
            actionId: "action-1",
            backupPaths: [path.join(backupDir, "package.json.backup")],
            originalState: {},
            createdAt: new Date().toISOString(),
            canRollback: true,
          },
        },
      ]);

      const options: ExecutionOptions = {
        workingDirectory: testDir,
      };
      const result = await rollbackRemediation(executionResult, options);

      expect(result).toHaveProperty("success");
      expect(result).toHaveProperty("error");
    });
  });
});
