import { describe, expect, it } from "vitest";
import { buildInventory } from "./normalize.js";
import type { ComponentIdentity, SbomDocument } from "./types.js";

function component(version: string): ComponentIdentity {
  return {
    name: "shared-library",
    version,
    purl: "",
    cpe: "",
    bomRef: "",
    type: "library",
    supplier: { name: "", url: "", contact: "" },
    publisher: { name: "", url: "", contact: "" },
    group: "",
    description: "",
    hashes: [],
    licenses: [],
    copyright: "",
    externalReferences: [],
    properties: [],
    components: [],
  };
}

describe("buildInventory", () => {
  it("identifies multiple versions and missing license and hash data", () => {
    const document: SbomDocument = {
      metadata: { timestamp: "2026-01-01T00:00:00.000Z", tools: [] },
      components: [component("1.0.0"), component("2.0.0")],
      relationships: [],
      services: [],
    };

    const inventory = buildInventory(document);

    expect(inventory.duplicates).toHaveLength(1);
    expect(inventory.duplicates[0]?.versions).toEqual(["1.0.0", "2.0.0"]);
    expect(inventory.missingLicenses).toHaveLength(2);
    expect(inventory.missingHashes).toHaveLength(2);
  });
});
