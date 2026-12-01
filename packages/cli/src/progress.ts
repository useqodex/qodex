import type { OutputFormat } from "./output.js";

interface ProgressOptions {
  enabled: boolean;
  format: OutputFormat | undefined;
}

let progressState: { message: string; startTime: number } | null = null;

export function startProgress(message: string, options: ProgressOptions): void {
  if (!options.enabled || options.format === "json") {
    return;
  }
  progressState = { message, startTime: Date.now() };
  process.stderr.write(`\r${message} ...`);
}

export function updateProgress(message: string): void {
  if (!progressState) {
    return;
  }
  progressState.message = message;
  process.stderr.write(`\r${message} ...`);
}

export function endProgress(success = true, finalMessage?: string): void {
  if (!progressState) {
    return;
  }
  const elapsed = Date.now() - progressState.startTime;
  const msg = finalMessage ?? (success ? "Done" : "Failed");
  process.stderr.write(`\r${msg} (${elapsed}ms)\n`);
  progressState = null;
}

export function isProgressEnabled(options: ProgressOptions): boolean {
  return options.enabled && options.format !== "json";
}
