// Content hashing utilities

import { createHash } from "node:crypto";

/**
 * Computes a SHA256 hash of the given content.
 * Returns the hash prefixed with "sha256:".
 */
export function computeContentHash(content: string | Buffer): string {
  const hash = createHash("sha256").update(content).digest("hex");
  return `sha256:${hash}`;
}

/**
 * Computes a SHA256 hash of the given object (JSON stringified).
 * Returns the hash prefixed with "sha256:".
 */
export function computeObjectHash(obj: unknown): string {
  const content = JSON.stringify(
    obj,
    obj && typeof obj === "object" ? Object.keys(obj as object).sort() : undefined,
  );
  return computeContentHash(content);
}

/**
 * Computes a SHA256 hash of the given file.
 * Returns the hash prefixed with "sha256:".
 */
export async function computeFileHash(filePath: string): Promise<string> {
  const fs = await import("node:fs/promises");
  const content = await fs.readFile(filePath);
  return computeContentHash(content);
}
