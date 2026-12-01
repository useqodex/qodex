import type {
  CiAnalyzerConfig,
  ConfidenceLevel,
  InfrastructureSignal,
  WorkflowJob,
  WorkflowLog,
} from "./contracts";
import { defaultCiAnalyzerConfig } from "./contracts";

export function classifyInfrastructureSignals(
  log: WorkflowLog,
  config: CiAnalyzerConfig = defaultCiAnalyzerConfig,
): InfrastructureSignal[] {
  const signals: InfrastructureSignal[] = [];

  for (const entry of log.entries) {
    for (const [signalType, pattern] of Object.entries(config.infrastructurePatterns)) {
      if (pattern.test(entry.message)) {
        const signal: InfrastructureSignal = {
          type: signalType as InfrastructureSignal["type"],
          confidence: determineConfidence(entry.message, signalType),
          evidence: [entry.message],
          jobName: entry.job || "unknown",
          timestamp: entry.timestamp,
        };
        if (entry.step) signal.stepName = entry.step;
        signals.push(signal);
      }
    }
  }

  for (const job of log.jobs) {
    const jobSignals = analyzeJobInfrastructure(job, config);
    signals.push(...jobSignals);
  }

  return deduplicateSignals(signals);
}

function analyzeJobInfrastructure(
  job: WorkflowJob,
  config: CiAnalyzerConfig,
): InfrastructureSignal[] {
  const signals: InfrastructureSignal[] = [];

  if (job.conclusion === "failure" && job.steps.length === 0) {
    signals.push({
      type: "unknown",
      confidence: "low",
      evidence: [`Job ${job.name} failed with no steps`],
      jobName: job.name,
      timestamp: job.startedAt,
    });
  }

  for (const step of job.steps) {
    if (step.conclusion === "failure" && step.output) {
      for (const [signalType, pattern] of Object.entries(config.infrastructurePatterns)) {
        if (pattern.test(step.output)) {
          const signal: InfrastructureSignal = {
            type: signalType as InfrastructureSignal["type"],
            confidence: determineConfidence(step.output, signalType),
            evidence: [step.output],
            jobName: job.name,
            timestamp: step.startedAt,
          };
          if (step.name) signal.stepName = step.name;
          signals.push(signal);
        }
      }
    }

    if (step.conclusion === "failure") {
      const duration = step.completedAt
        ? new Date(step.completedAt).getTime() - new Date(step.startedAt).getTime()
        : 0;
      if (duration > 300000) {
        const signal: InfrastructureSignal = {
          type: "timeout",
          confidence: "medium",
          evidence: [`Step ${step.name} took ${Math.round(duration / 1000)}s`],
          jobName: job.name,
          timestamp: step.startedAt,
        };
        if (step.name) signal.stepName = step.name;
        signals.push(signal);
      }
    }
  }

  return signals;
}

function determineConfidence(message: string, signalType: string): ConfidenceLevel {
  const strongPatterns: Record<string, RegExp[]> = {
    runner_restart: [/runner (restart|reboot|terminated|shutdown)/i],
    network_timeout: [/connection (reset|refused)/i, /dns (lookup|resolve) failed/i],
    disk_full: [/no space left|ENOSPC/i],
    memory_pressure: [/out of memory|OOM killed/i],
    rate_limit: [/rate limit exceeded|429 too many requests/i],
    dependency_install_failure: [/npm (install|ci) failed|yarn install failed/i],
    cache_corruption: [/cache (corrupt|invalid)/i],
  };

  const mediumPatterns: Record<string, RegExp[]> = {
    runner_restart: [/runner/i],
    network_timeout: [/timeout|connection timed out/i],
    disk_full: [/disk full/i],
    memory_pressure: [/memory limit/i],
    rate_limit: [/throttle/i],
    dependency_install_failure: [/install failed/i],
    cache_corruption: [/tar (corrupt|invalid)/i],
  };

  const strong = strongPatterns[signalType] || [];
  const medium = mediumPatterns[signalType] || [];

  for (const pattern of strong) {
    if (pattern.test(message)) return "high";
  }
  for (const pattern of medium) {
    if (pattern.test(message)) return "medium";
  }
  return "low";
}

function deduplicateSignals(signals: InfrastructureSignal[]): InfrastructureSignal[] {
  const seen = new Set<string>();
  const unique: InfrastructureSignal[] = [];

  for (const signal of signals) {
    const key = `${signal.type}:${signal.jobName}:${signal.stepName || "none"}:${signal.timestamp.substring(0, 16)}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(signal);
    }
  }

  return unique;
}

export function classifyOverallInfrastructureHealth(signals: InfrastructureSignal[]): {
  health: "healthy" | "degraded" | "critical";
  criticalIssues: number;
  warningIssues: number;
  infoIssues: number;
} {
  const highConfidence = signals.filter((s) => s.confidence === "high").length;
  const mediumConfidence = signals.filter((s) => s.confidence === "medium").length;

  if (highConfidence > 0) {
    return {
      health: "critical",
      criticalIssues: highConfidence,
      warningIssues: mediumConfidence,
      infoIssues: 0,
    };
  }
  if (mediumConfidence > 2) {
    return {
      health: "degraded",
      criticalIssues: 0,
      warningIssues: mediumConfidence,
      infoIssues: 0,
    };
  }
  if (mediumConfidence > 0) {
    return {
      health: "degraded",
      criticalIssues: 0,
      warningIssues: mediumConfidence,
      infoIssues: 0,
    };
  }
  return { health: "healthy", criticalIssues: 0, warningIssues: 0, infoIssues: 0 };
}
