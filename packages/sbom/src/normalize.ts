// Qodex SBOM - Normalization
// Cross-format normalization and component inventory

import { generateCycloneDx, parseCycloneDx, validateCycloneDx } from "./cyclonedx";
import { generateSpdx, parseSpdx, validateSpdx } from "./spdx";
import type {
  ComponentIdentity,
  ComponentType,
  NormalizedComponent,
  Relationship,
  SbomDocument,
  SbomFormat,
  SbomMetadata,
  SbomParseResult,
} from "./types";
import { normalizeComponent } from "./types";

export interface SbomParser {
  parse(json: string): SbomParseResult;
  generate(doc: SbomDocument, options?: { specVersion?: string }): string;
  validate(json: string): { valid: boolean; errors: string[] };
}

export const parsers: Record<SbomFormat, SbomParser> = {
  spdx: {
    parse: parseSpdx,
    generate: generateSpdx,
    validate: validateSpdx,
  },
  cyclonedx: {
    parse: parseCycloneDx,
    generate: generateCycloneDx,
    validate: validateCycloneDx,
  },
};

export function detectFormat(json: string): SbomFormat | null {
  try {
    const parsed = JSON.parse(json);
    if (parsed.spdxVersion) return "spdx";
    if (parsed.bomFormat === "CycloneDX") return "cyclonedx";
    return null;
  } catch {
    return null;
  }
}

export function parseSbom(json: string): SbomParseResult {
  const format = detectFormat(json);
  if (!format) {
    throw new Error("Unable to detect SBOM format (not SPDX or CycloneDX)");
  }
  return parsers[format].parse(json);
}

export function generateSbom(
  doc: SbomDocument,
  format: SbomFormat,
  specVersion: string = "",
): string {
  const options: { specVersion?: string } = specVersion ? { specVersion } : {};
  return parsers[format].generate(doc, options);
}

export function convertSbom(
  json: string,
  targetFormat: SbomFormat,
  targetSpecVersion?: string,
): string {
  const result = parseSbom(json);
  return generateSbom(result.document, targetFormat, targetSpecVersion);
}

export function validateSbom(json: string): {
  valid: boolean;
  errors: string[];
  format?: SbomFormat;
} {
  const format = detectFormat(json);
  if (!format) {
    return { valid: false, errors: ["Unknown SBOM format"] };
  }
  const result = parsers[format].validate(json);
  return { ...result, format };
}

export interface ComponentInventory {
  components: NormalizedComponent[];
  relationships: Relationship[];
  metadata: SbomMetadata;
  duplicates: DuplicateGroup[];
  missingLicenses: NormalizedComponent[];
  missingHashes: NormalizedComponent[];
}

export interface DuplicateGroup {
  name: string;
  versions: string[];
  components: NormalizedComponent[];
}

export function buildInventory(doc: SbomDocument): ComponentInventory {
  const normalized = doc.components.map(normalizeComponent);
  const duplicates = findDuplicates(normalized);
  const missingLicenses = normalized.filter((c) => c.licenses.length === 0);
  const missingHashes = normalized.filter((c) => c.hashes.length === 0);

  return {
    components: normalized,
    relationships: doc.relationships ?? [],
    metadata: doc.metadata,
    duplicates,
    missingLicenses,
    missingHashes,
  };
}

function findDuplicates(components: NormalizedComponent[]): DuplicateGroup[] {
  const byName = new Map<string, NormalizedComponent[]>();
  for (const comp of components) {
    const existing = byName.get(comp.name) ?? [];
    existing.push(comp);
    byName.set(comp.name, existing);
  }

  const duplicates: DuplicateGroup[] = [];
  for (const [name, comps] of byName.entries()) {
    if (comps.length > 1) {
      const versions = [...new Set(comps.map((c) => c.version).filter(Boolean))];
      if (versions.length > 1) {
        duplicates.push({ name, versions, components: comps });
      }
    }
  }
  return duplicates;
}

export function filterInventory(
  inventory: ComponentInventory,
  options: {
    types?: ComponentIdentity["type"][];
    hasLicense?: boolean;
    hasHash?: boolean;
    namePattern?: RegExp;
  },
): ComponentInventory {
  let filtered = inventory.components;

  if (options.types) {
    filtered = filtered.filter((c) => options.types?.includes(c.type));
  }
  if (options.hasLicense === true) {
    filtered = filtered.filter((c) => c.licenses.length > 0);
  } else if (options.hasLicense === false) {
    filtered = filtered.filter((c) => c.licenses.length === 0);
  }
  if (options.hasHash === true) {
    filtered = filtered.filter((c) => c.hashes.length > 0);
  } else if (options.hasHash === false) {
    filtered = filtered.filter((c) => c.hashes.length === 0);
  }
  if (options.namePattern) {
    filtered = filtered.filter((c) => options.namePattern?.test(c.name));
  }

  return {
    ...inventory,
    components: filtered,
    duplicates: inventory.duplicates.filter((d) => filtered.some((c) => c.name === d.name)),
    missingLicenses: inventory.missingLicenses.filter((c) =>
      filtered.some((f) => f.name === c.name),
    ),
    missingHashes: inventory.missingHashes.filter((c) => filtered.some((f) => f.name === c.name)),
  };
}

export function mergeInventories(...inventories: ComponentInventory[]): ComponentInventory {
  const allComponents = new Map<string, NormalizedComponent>();
  const allRelationships: Relationship[] = [];

  for (const inv of inventories) {
    for (const comp of inv.components) {
      const key = `${comp.name}@${comp.version}`;
      if (!allComponents.has(key)) {
        allComponents.set(key, comp);
      }
    }
    allRelationships.push(...inv.relationships);
  }

  const mergedComponents = Array.from(allComponents.values());
  return buildInventory({
    components: mergedComponents.map((c) => ({
      name: c.name,
      version: c.version,
      purl: c.purl,
      cpe: "",
      bomRef: "",
      type: c.type,
      licenses: c.licenses.map((l) => ({
        expression: l,
        license: { id: l, name: "", text: "", url: "" },
      })),
      hashes: c.hashes,
      supplier: c.supplier,
      publisher: { name: "", url: "", contact: "" },
      group: "",
      copyright: "",
      description: c.description,
      externalReferences: c.externalRefs,
      properties: Object.entries(c.metadata).map(([k, v]) => ({ name: k, value: String(v) })),
      components: [],
    })),
    relationships: allRelationships,
    services: [],
    metadata: inventories[0]?.metadata ?? {
      timestamp: new Date().toISOString(),
      tools: [],
      authors: [],
      component: {
        name: "",
        version: "",
        purl: "",
        cpe: "",
        bomRef: "",
        type: "library" as ComponentType,
        description: "",
        hashes: [],
        licenses: [],
        copyright: "",
        externalReferences: [],
        properties: [],
        supplier: { name: "", url: "", contact: "" },
        publisher: { name: "", url: "", contact: "" },
        group: "",
        components: [],
      },
    },
  });
}

export interface SbomDiff {
  added: NormalizedComponent[];
  removed: NormalizedComponent[];
  changed: { from: NormalizedComponent; to: NormalizedComponent }[];
  versionChanges: { name: string; from: string; to: string }[];
}

export function diffInventories(
  baseline: ComponentInventory,
  target: ComponentInventory,
): SbomDiff {
  const baselineMap = new Map<string, NormalizedComponent>(
    baseline.components.map((c) => [`${c.name}@${c.version}`, c] as [string, NormalizedComponent]),
  );
  const targetMap = new Map<string, NormalizedComponent>(
    target.components.map((c) => [`${c.name}@${c.version}`, c] as [string, NormalizedComponent]),
  );
  const _baselineByName = new Map<string, string>(
    baseline.components.map((c) => [c.name, c.version] as [string, string]),
  );

  const added: NormalizedComponent[] = [];
  const removed: NormalizedComponent[] = [];
  const changed: { from: NormalizedComponent; to: NormalizedComponent }[] = [];
  const versionChanges: { name: string; from: string; to: string }[] = [];

  for (const [key, comp] of targetMap.entries()) {
    if (!baselineMap.has(key)) {
      const parts = key.split("@");
      const name = parts[0];
      const version = parts.slice(1).join("@");
      const baselineComponents = baseline.components;
      let found = false;
      for (const c of baselineComponents) {
        if (c.name === name) {
          versionChanges.push({ name, from: c.version as string, to: version });
          found = true;
          break;
        }
      }
      if (!found) {
        added.push(comp);
      }
    }
  }

  for (const [key, comp] of baselineMap.entries()) {
    if (!targetMap.has(key)) {
      removed.push(comp);
    }
  }

  for (const [key, comp] of targetMap.entries()) {
    const baselineComp = baselineMap.get(key);
    if (baselineComp && JSON.stringify(baselineComp) !== JSON.stringify(comp)) {
      changed.push({ from: baselineComp, to: comp });
    }
  }

  return { added, removed, changed, versionChanges };
}

export function generateComponentReport(inventory: ComponentInventory): string {
  const lines: string[] = [
    "# Component Inventory Report",
    "",
    `Generated: ${new Date().toISOString()}`,
    `Total Components: ${inventory.components.length}`,
    `Relationships: ${inventory.relationships.length}`,
    `Duplicates: ${inventory.duplicates.length}`,
    `Missing Licenses: ${inventory.missingLicenses.length}`,
    `Missing Hashes: ${inventory.missingHashes.length}`,
    "",
    "## Components",
    "",
  ];

  for (const comp of inventory.components) {
    lines.push(`- **${comp.name}@${comp.version}** (${comp.type})`);
    if (comp.purl) lines.push(`  - PURL: ${comp.purl}`);
    if (comp.licenses.length > 0) lines.push(`  - Licenses: ${comp.licenses.join(", ")}`);
    else lines.push(`  - Licenses: *none detected*`);
    if (comp.hashes.length > 0)
      lines.push(`  - Hashes: ${comp.hashes.map((h) => `${h.algorithm}:${h.value}`).join(", ")}`);
    else lines.push(`  - Hashes: *none*`);
    if (comp.description) lines.push(`  - Description: ${comp.description}`);
    lines.push("");
  }

  if (inventory.duplicates.length > 0) {
    lines.push("## Duplicate Components (Multiple Versions)", "");
    for (const dup of inventory.duplicates) {
      lines.push(`- **${dup.name}**: ${dup.versions.join(", ")}`);
    }
    lines.push("");
  }

  if (inventory.missingLicenses.length > 0) {
    lines.push("## Components Missing License Information", "");
    for (const comp of inventory.missingLicenses) {
      lines.push(`- ${comp.name}@${comp.version}`);
    }
    lines.push("");
  }

  if (inventory.missingHashes.length > 0) {
    lines.push("## Components Missing Integrity Hashes", "");
    for (const comp of inventory.missingHashes) {
      lines.push(`- ${comp.name}@${comp.version}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}
