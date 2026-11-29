// Qodex MCP Server - Main entry point

export {
  type CiAnalyzeHandlerInput,
  type ExecuteUpdateHandlerInput,
  type GraphHandlerInput,
  handlers,
  type InspectHandlerInput,
  type IntelligenceScanHandlerInput,
  type MutationApprovalHandlerInput,
  type PlanUpdateHandlerInput,
  type PolicyEvaluateHandlerInput,
  type ReviewHandlerInput,
  type RiskScanHandlerInput,
  type ScanHandlerInput,
  type VersionsHandlerInput,
} from "./handlers.js";
export { createMcpServer, startServer } from "./server.js";
export {
  AGENT_SKILLS,
  type AgentSkill,
  getAllSkills,
  getSkill,
  getSkillNames,
} from "./skills.js";
export type {
  CiAnalyzeRequest,
  CiAnalyzeResponse,
  GraphEdgeMcp,
  GraphNodeMcp,
  GraphRequest,
  GraphResponse,
  InspectRequest,
  InspectResponse,
  IntelligenceScanRequest,
  IntelligenceScanResponse,
  McpToolResult,
  MutationApprovalRequest,
  MutationApprovalResponse,
  PolicyEvaluateRequest,
  PolicyEvaluateResponse,
  ReviewRequest,
  ReviewResponse,
  RiskScanRequest,
  RiskScanResponse,
  ScanRequest,
  ScanResponse,
  UpdateExecuteRequest,
  UpdateExecuteResponse,
  UpdatePlanRequest,
  UpdatePlanResponse,
  VersionCandidateMcp,
  VersionsRequest,
  VersionsResponse,
} from "./types.js";
export { TOOL_DEFINITIONS } from "./types.js";

// Start server if run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const { startServer } = await import("./server.js");
  await startServer();
}
