// Qodex Update Planner - public API

export type { ExecutionBackend, ExecutionResult as BackendExecutionResult } from "./backends";
// Execution backends
export * as backends from "./backends";
export {
  detectExecutionBackend,
  type ExecutionSummary,
  type ExecutorOptions,
  executeSingleUpdate,
  executeUpdatePlan,
} from "./executor";
export {
  generateUpdatePlan,
  summarizePlan,
  validateUpdatePlan,
} from "./planner";
export { evaluatePolicy, type PolicyInput } from "./policy";
export {
  defaultStrategyConfig,
  determineUpdateType,
  filterCandidates,
  requiresApproval,
  resolveTargetVersion,
  type StrategyConfig,
  type UpdateStrategy,
} from "./strategy";
