export interface ExecutionResult {
  planId: string;
  executed: boolean;
  commands: string[][];
  errors: string[];
}

export function executeUpdatePlan(plan: any, options: { dryRun?: boolean } = {}): ExecutionResult {
  const dryRun = options.dryRun ?? true;
  const commands: string[][] = [];
  const errors: string[] = [];
  if (!plan || !Array.isArray(plan.updates)) {
    errors.push("Invalid plan");
    return { planId: plan?.planId ?? "", executed: false, commands, errors };
  }
  for (const u of plan.updates) {
    commands.push(["npm", "install", `${u.packageName}@${u.targetVersion}`]);
  }
  return { planId: plan.planId, executed: !dryRun && commands.length > 0, commands: dryRun ? [] : commands, errors };
}
