import type { ValidationResult } from "./validate";
/**
 * Serialize any contract value to a JSON string.
 * Contracts are plain data, so JSON.stringify is the canonical serialization.
 */
export declare function toJson(value: unknown): string;
/**
 * Deserialize a JSON string into a value, optionally validating it against a
 * contract validator. Returns the parsed value and any validation errors.
 */
export declare function fromJson<T>(
  json: string,
  validate?: (value: unknown) => ValidationResult,
): {
  data: T | undefined;
  errors: string[];
};
//# sourceMappingURL=serialize.d.ts.map
