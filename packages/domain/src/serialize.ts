import type { ValidationResult } from "./validate";

/**
 * Serialize any contract value to a JSON string.
 * Contracts are plain data, so JSON.stringify is the canonical serialization.
 */
export function toJson(value: unknown): string {
  return JSON.stringify(value, null, 2);
}

/**
 * Deserialize a JSON string into a value, optionally validating it against a
 * contract validator. Returns the parsed value and any validation errors.
 */
export function fromJson<T>(
  json: string,
  validate?: (value: unknown) => ValidationResult,
): { data: T | undefined; errors: string[] } {
  const errors: string[] = [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (error) {
    errors.push(
      error instanceof Error ? error.message : "Invalid JSON",
    );
    return { data: undefined, errors };
  }

  if (validate !== undefined) {
    const result = validate(parsed);
    errors.push(...result.errors);
    if (!result.valid) {
      return { data: undefined, errors };
    }
  }

  return { data: parsed as T, errors };
}
