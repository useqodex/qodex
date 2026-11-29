import type { CiContext, WorkflowJob, WorkflowLog, WorkflowLogEntry, WorkflowStep } from "./types";

const GITHUB_LOG_PATTERNS = {
  stepStart: /^##\[group\](.+)$/,
  stepEnd: /^##\[endgroup\]$/,
  command: /^##\[command\](.+)$/,
  error: /^##\[error\](.+)$/,
  warning: /^##\[warning\](.+)$/,
  notice: /^##\[notice\](.+)$/,
  setOutput: /^##\[set-output name=(.+)\](.+)$/,
  setEnv: /^##\[set-env name=(.+)\](.+)$/,
  addPath: /^##\[add-path\](.+)$/,
  debug: /^##\[debug\](.+)$/,
};

export function parseGitHubWorkflowLog(logContent: string): WorkflowLog {
  const lines = logContent.split("\n");
  const entries: WorkflowLogEntry[] = [];
  const jobs = new Map<string, WorkflowJob>();

  let currentJob: WorkflowJob | null = null;
  let currentStep: WorkflowStep | null = null;
  let startTime = new Date().toISOString();
  let endTime = new Date().toISOString();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;
    let timestamp: string;
    const isoMatch = line.match(
      /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/,
    );
    if (isoMatch?.[1]) {
      timestamp = isoMatch[1];
    } else {
      const bracketMatch = line.match(
        /^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\]/,
      );
      if (bracketMatch?.[1]) {
        timestamp = bracketMatch[1];
      } else {
        timestamp = new Date().toISOString();
      }
    }

    if (!startTime) startTime = timestamp;
    endTime = timestamp;

    const entry = parseLogLine(line, timestamp);
    if (entry) {
      entries.push(entry);

      const entryStep = entry.step;
      const entryJob = entry.job;
      if (entryStep && entryJob) {
        if (!currentJob || currentJob.name !== entryJob) {
          if (currentJob) {
            jobs.set(currentJob.id, currentJob);
          }
          currentJob = createJob(entryJob, timestamp);
          jobs.set(currentJob.id, currentJob);
        }

        if (currentJob && entryStep !== currentStep?.name) {
          if (currentStep) {
            currentJob.steps.push(currentStep);
          }
          currentStep = createStep(entryStep, timestamp);
        }
      }
    }
  }

  if (currentStep && currentJob) {
    currentJob.steps.push(currentStep);
  }
  if (currentJob) {
    jobs.set(currentJob.id, currentJob);
  }

  const jobArray = Array.from(jobs.values());
  const conclusion = determineConclusion(jobArray);

  return {
    entries,
    startTime,
    endTime,
    duration: calculateDuration(startTime, endTime),
    conclusion,
    jobs: jobArray,
  };
}

function _extractTimestamp(line: string): string {
  const isoMatch = line.match(
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/,
  );
  if (isoMatch?.[1]) {
    return isoMatch[1];
  }

  const bracketMatch = line.match(
    /^\[(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)\]/,
  );
  if (bracketMatch?.[1]) {
    return bracketMatch[1];
  }

  return new Date().toISOString();
}

function parseLogLine(line: string, timestamp: string): WorkflowLogEntry | null {
  const cleanLine = line
    .replace(/^\[.*?\]\s*/, "")
    .replace(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?\s*/, "");

  let level: WorkflowLogEntry["level"] = "info";
  let message = cleanLine;
  let step: string | undefined;
  let job: string | undefined;
  let runner: string | undefined;

  if (GITHUB_LOG_PATTERNS.error.test(cleanLine)) {
    level = "error";
    message = cleanLine.replace(GITHUB_LOG_PATTERNS.error, "$1");
  } else if (GITHUB_LOG_PATTERNS.warning.test(cleanLine)) {
    level = "warn";
    message = cleanLine.replace(GITHUB_LOG_PATTERNS.warning, "$1");
  } else if (GITHUB_LOG_PATTERNS.notice.test(cleanLine)) {
    level = "info";
    message = cleanLine.replace(GITHUB_LOG_PATTERNS.notice, "$1");
  } else if (GITHUB_LOG_PATTERNS.debug.test(cleanLine)) {
    level = "debug";
    message = cleanLine.replace(GITHUB_LOG_PATTERNS.debug, "$1");
  } else if (GITHUB_LOG_PATTERNS.stepStart.test(cleanLine)) {
    message = cleanLine.replace(GITHUB_LOG_PATTERNS.stepStart, "$1");
    step = message;
  } else if (GITHUB_LOG_PATTERNS.command.test(cleanLine)) {
    message = cleanLine.replace(GITHUB_LOG_PATTERNS.command, "$1");
  }

  const jobMatch = cleanLine.match(/^Job\s+(.+?)\s+(started|completed|failed)/i);
  if (jobMatch?.[1]) {
    job = jobMatch[1];
  }

  const stepMatch = cleanLine.match(/^Step\s+(\d+)\s*[/:]\s*(.+)/i);
  if (stepMatch?.[2]) {
    step = stepMatch[2];
  }

  const runnerMatch = cleanLine.match(/Runner\s+name:\s*(.+)/i);
  if (runnerMatch?.[1]) {
    runner = runnerMatch[1];
  }

  const entry: WorkflowLogEntry = {
    timestamp,
    level,
    message,
  };
  if (step) entry.step = step;
  if (job) entry.job = job;
  if (runner) entry.runner = runner;

  return entry;
}

function createJob(jobName: string, timestamp: string): WorkflowJob {
  const job: WorkflowJob = {
    id: `job-${jobName}-${Date.now()}`,
    name: jobName,
    status: "in_progress",
    steps: [],
    startedAt: timestamp,
  };
  return job;
}

function createStep(stepName: string, timestamp: string): WorkflowStep {
  return {
    name: stepName,
    status: "in_progress",
    startedAt: timestamp,
  };
}

function determineConclusion(jobs: WorkflowJob[]): WorkflowLog["conclusion"] {
  if (jobs.length === 0) return "success";

  const hasFailure = jobs.some((j) => j.conclusion === "failure");
  const hasCancelled = jobs.some((j) => j.conclusion === "cancelled");
  const allSuccess = jobs.every((j) => j.conclusion === "success");

  if (hasFailure) return "failure";
  if (hasCancelled) return "cancelled";
  if (allSuccess) return "success";
  return "failure";
}

function calculateDuration(start: string | null, end: string | null): number {
  if (!start || !end) return 0;
  return new Date(end).getTime() - new Date(start).getTime();
}

export function parseGitHubActionsJobLog(jobLog: string): WorkflowJob {
  const log = parseGitHubWorkflowLog(jobLog);
  return log.jobs[0] || createJob("unknown", new Date().toISOString());
}

export function extractCiContext(log: WorkflowLog): CiContext {
  const _firstEntry = log.entries[0];
  const job = log.jobs[0];

  return {
    provider: "github",
    repository: {
      owner: "unknown",
      name: "unknown",
      defaultBranch: "main",
    },
    workflow: {
      id: "unknown",
      name: "unknown",
      runNumber: 0,
      runAttempt: 1,
    },
    commit: {
      sha: "unknown",
      branch: "unknown",
      author: "unknown",
      message: "unknown",
    },
    environment: {
      os: job?.runner?.os || "unknown",
      architecture: job?.runner?.architecture || "unknown",
    },
    timestamp: log.startTime,
  };
}
