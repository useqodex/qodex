import { describe, expect, it } from "vitest";
import { validatePluginConfig } from "./manifest";

describe("validatePluginConfig", () => {
  const schema = {
    type: "object",
    properties: {
      endpoint: { type: "string" },
      retries: { type: "integer" },
    },
    required: ["endpoint"],
    additionalProperties: false,
  };

  it("accepts a config matching its JSON schema", () => {
    const result = validatePluginConfig({ endpoint: "https://example.com", retries: 2 }, schema);

    expect(result.warnings).toEqual([]);
  });

  it("reports missing, invalid, and additional config properties", () => {
    const result = validatePluginConfig({ retries: "many", extra: true }, schema);

    expect(result.warnings.map((warning) => warning.code)).toEqual([
      "CONFIG_REQUIRED_MISSING",
      "CONFIG_TYPE_INVALID",
      "CONFIG_ADDITIONAL_PROPERTY",
    ]);
  });
});
