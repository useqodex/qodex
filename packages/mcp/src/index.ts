import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { discoverDependencies } from "@qodex/registry";
import { DependencyGraph } from "@qodex/graph";
import { RiskEngine, defaultRiskConfig } from "@qodex/risk";
import { parseJUnitXml } from "@qodex/ci";
import { runReview } from "@qodex/review";
import { generateUpdatePlan, executeUpdatePlan, evaluatePolicy } from "@qodex/updates";
import { extractSymbols, parseGitDiff, classifyFile } from "@qodex/intelligence";
import { readFileSync } from "node:fs";
import { TOOL_DEFINITIONS } from "./types.js";

const server = new McpServer({ name: "qodex", version: "0.1.0" });

for (const tool of TOOL_DEFINITIONS) {
  if (tool.name === "qodex_scan") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      const rootPath = String(args?.rootPath ?? "");
      if (!rootPath) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: "rootPath required" }) }], isError: true } as any;
      }
      try {
        const result = discoverDependencies({ startPath: rootPath });
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: result }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_graph") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      const rootPath = String(args?.rootPath ?? "");
      if (!rootPath) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: "rootPath required" }) }], isError: true } as any;
      }
      try {
        const result = discoverDependencies({ startPath: rootPath });
        const graph = DependencyGraph.fromRecords(result.records ?? []);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: graph.toSnapshot() }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_risk_scan") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      const rootPath = String(args?.rootPath ?? "");
      if (!rootPath) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: "rootPath required" }) }], isError: true } as any;
      }
      try {
        const discovery = discoverDependencies({ startPath: rootPath });
        const engine = new RiskEngine(defaultRiskConfig());
        const snapshot = { path: rootPath, digest: "", capturedAt: new Date().toISOString() };
        const result = await engine.analyze(discovery.records, snapshot);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: result }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_ci_analyze") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      try {
        const junitPaths: string[] = Array.isArray(args?.junitPaths) ? args.junitPaths : [];
        const runs = junitPaths.map((p) => parseJUnitXml(readFileSync(p, "utf8")));
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: { runs } }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_intelligence_scan") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      try {
        const diffPath = String(args?.diffPath ?? "");
        if (!diffPath) {
          return { content: [{ type: "text", text: JSON.stringify({ success: false, error: "diffPath required" }) }], isError: true } as any;
        }
        const entries = parseGitDiff(readFileSync(diffPath, "utf8"));
        const classified = entries.map((e) => ({ path: e.filePath, type: classifyFile(e.filePath, e.language) }));
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: { entries: classified } }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_review") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      try {
        const rootPath = String(args?.rootPath ?? "");
        const diffPath = String(args?.diffPath ?? "");
        if (!rootPath || !diffPath) {
          return { content: [{ type: "text", text: JSON.stringify({ success: false, error: "rootPath and diffPath required" }) }], isError: true } as any;
        }
        const diffEntries = parseGitDiff(readFileSync(diffPath, "utf8"));
        const context = {
          repositorySnapshot: { path: rootPath, digest: "", capturedAt: new Date().toISOString() },
          baseCommit: String(args?.baseCommit ?? "HEAD~1"),
          headCommit: String(args?.headCommit ?? "HEAD"),
          diffEntries,
          dependencyChanges: [],
          riskFindings: [],
          ciFindings: [],
        };
        const result = await runReview(context as any);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: result }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_inspect" || tool.name === "qodex_versions") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      try {
        const rootPath = String(args?.rootPath ?? "");
      if (rootPath.includes("..")) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: "path traversal not allowed" }) }], isError: true } as any;
      }
        const discovery = discoverDependencies({ startPath: rootPath });
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: discovery }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_plan_update") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      try {
        const rootPath = String(args?.rootPath ?? "");
        const candidates = Array.isArray(args?.candidates) ? args.candidates : [];
        const snapshot = { path: rootPath, digest: "", capturedAt: new Date().toISOString() };
        const plan = generateUpdatePlan(candidates, snapshot, "0.1.0", undefined);
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: plan }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_policy_evaluate") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      try {
        const decision = evaluatePolicy({
          riskFindings: Array.isArray(args?.riskFindings) ? args.riskFindings : [],
          securityFindings: Array.isArray(args?.securityFindings) ? args.securityFindings : [],
        });
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: decision }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else if (tool.name === "qodex_execute_update") {
    server.registerTool(tool.name, { description: tool.description }, async (args: any) => {
      try {
        const result = executeUpdatePlan(args?.plan, { dryRun: args?.dryRun !== false });
        return { content: [{ type: "text", text: JSON.stringify({ success: true, data: result }) }] } as any;
      } catch (e) {
        return { content: [{ type: "text", text: JSON.stringify({ success: false, error: String(e) }) }], isError: true } as any;
      }
    });
  } else {
    server.registerTool((tool as any).name, { description: (tool as any).description }, async () => ({
      content: [{ type: "text", text: JSON.stringify({ success: false, error: "not implemented" }) }],
      isError: true,
    } as any));
  }
}

const transport = new StdioServerTransport();
await server.connect(transport);

