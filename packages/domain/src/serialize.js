/**
 * Serialize any contract value to a JSON string.
 * Contracts are plain data, so JSON.stringify is the canonical serialization.
 */
export function toJson(value) {
    return JSON.stringify(value, null, 2);
}
/**
 * Deserialize a JSON string into a value, optionally validating it against a
 * contract validator. Returns the parsed value and any validation errors.
 */
export function fromJson(json, validate) {
    const errors = [];
    let parsed;
    try {
        parsed = JSON.parse(json);
    }
    catch (error) {
        errors.push(error instanceof Error ? error.message : "Invalid JSON");
        return { data: undefined, errors };
    }
    if (validate !== undefined) {
        const result = validate(parsed);
        errors.push(...result.errors);
        if (!result.valid) {
            return { data: undefined, errors };
        }
    }
    return { data: parsed, errors };
}
//# sourceMappingURL=serialize.js.map