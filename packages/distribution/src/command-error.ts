function getCommandOutput(error: unknown, stream: "stdout" | "stderr"): string | undefined {
  if (typeof error !== "object" || error === null) {
    return undefined;
  }

  const output = Reflect.get(error, stream);
  if (typeof output === "string") {
    return output;
  }
  if (output instanceof Uint8Array) {
    return Buffer.from(output).toString("utf8");
  }
  return undefined;
}

export function getCommandErrorDetails(error: unknown): {
  message: string;
  stdout?: string;
  stderr?: string;
} {
  const details: { message: string; stdout?: string; stderr?: string } = {
    message: error instanceof Error ? error.message : String(error),
  };
  const stdout = getCommandOutput(error, "stdout");
  const stderr = getCommandOutput(error, "stderr");
  if (stdout !== undefined) details.stdout = stdout;
  if (stderr !== undefined) details.stderr = stderr;
  return details;
}
