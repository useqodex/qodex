// Qodex SBOM - Core Types
// Shared types for SPDX and CycloneDX

export interface SbomMetadata {
  timestamp: string;
  tools: string[];
  authors?: string[];
  component?: ComponentIdentity | undefined;
}

export interface ComponentIdentity {
  name: string;
  version: string;
  purl: string;
  cpe: string;
  bomRef: string;
  type: ComponentType;
  supplier: Party;
  publisher: Party;
  group: string;
  description: string;
  hashes: Hash[];
  licenses: LicenseInfo[];
  copyright: string;
  externalReferences: ExternalReference[];
  properties: Property[];
  components: ComponentIdentity[];
}

export type ComponentType =
  | "application"
  | "framework"
  | "library"
  | "container"
  | "operating-system"
  | "device"
  | "firmware"
  | "file";

export interface Party {
  name: string;
  url: string;
  contact: string;
}

export interface Hash {
  algorithm: string;
  value: string;
}

export interface LicenseInfo {
  license: {
    id: string;
    name: string;
    text: string;
    url: string;
  };
  expression: string;
}

export interface ExternalReference {
  type: string;
  url: string;
  comment: string;
  hashes: Hash[];
}

export interface Property {
  name: string;
  value: string;
}

export interface Relationship {
  parent: string;
  child: string;
  type: RelationshipType;
}

export type RelationshipType =
  | "depends-on"
  | "contains"
  | "ancestor-of"
  | "descendant-of"
  | "variant-of"
  | "equivalent-to"
  | "build-dependency-of"
  | "test-dependency-of"
  | "provided-dependency-of"
  | "optional-dependency-of"
  | "dev-dependency-of";

export interface SbomDocument {
  metadata: SbomMetadata;
  components: ComponentIdentity[];
  relationships: Relationship[];
  services: Service[];
}

export interface Service {
  name: string;
  version: string;
  description: string;
  bomRef: string;
  supplier: Party;
  licenses: LicenseInfo[];
  externalReferences: ExternalReference[];
  properties: Property[];
  services: Service[];
  data: ServiceData[];
}

export interface ServiceData {
  type: string;
  value: string;
  content: string;
}

export type SbomFormat = "spdx" | "cyclonedx";

export interface SbomParseResult {
  format: SbomFormat;
  specVersion: string;
  document: SbomDocument;
  warnings: string[];
}

export interface SbomGenerationOptions {
  format: SbomFormat;
  specVersion?: string;
  includeDevDependencies?: boolean;
  includeOptionalDependencies?: boolean;
  normalizeLicenses?: boolean;
  includeFileHashes?: boolean;
}

export const SPDX_LICENSE_IDS = [
  "Apache-2.0",
  "MIT",
  "BSD-3-Clause",
  "BSD-2-Clause",
  "GPL-3.0-only",
  "GPL-2.0-only",
  "LGPL-3.0-only",
  "LGPL-2.0-only",
  "MPL-2.0",
  "CDDL-1.1",
  "EPL-2.0",
  "ISC",
  "Zlib",
  "Python-2.0",
  "Ruby",
  "Unicode-DFS-2016",
  "Unlicense",
  "0BSD",
] as const;

export type SpdxLicenseId = (typeof SPDX_LICENSE_IDS)[number];

export function isValidSpdxLicenseId(id: string): id is SpdxLicenseId {
  return SPDX_LICENSE_IDS.includes(id as SpdxLicenseId);
}

export function normalizeLicenseId(id: string): string {
  if (isValidSpdxLicenseId(id)) return id;
  const lower = id.toLowerCase();
  const aliasMap: Record<string, SpdxLicenseId> = {
    "apache 2.0": "Apache-2.0",
    "apache-2.0": "Apache-2.0",
    "mit license": "MIT",
    "bsd 3-clause": "BSD-3-Clause",
    "bsd-3-clause": "BSD-3-Clause",
    "bsd 2-clause": "BSD-2-Clause",
    "bsd-2-clause": "BSD-2-Clause",
    "gpl 3.0": "GPL-3.0-only",
    "gpl-3.0": "GPL-3.0-only",
    "gpl 2.0": "GPL-2.0-only",
    "gpl-2.0": "GPL-2.0-only",
    "lgpl 3.0": "LGPL-3.0-only",
    "lgpl-3.0": "LGPL-3.0-only",
    "lgpl 2.0": "LGPL-2.0-only",
    "lgpl-2.0": "LGPL-2.0-only",
    "mpl 2.0": "MPL-2.0",
    "mpl-2.0": "MPL-2.0",
    "isc license": "ISC",
    "public domain": "Unlicense",
    "public-domain": "Unlicense",
    "0bsd": "0BSD",
  };
  return aliasMap[lower] ?? id;
}

export interface NormalizedComponent {
  name: string;
  version: string;
  purl: string;
  type: ComponentType;
  licenses: string[];
  hashes: Hash[];
  supplier: Party;
  description: string;
  externalRefs: ExternalReference[];
  dependencies: string[];
  metadata: Record<string, unknown>;
}

export function normalizeComponent(comp: ComponentIdentity): NormalizedComponent {
  return {
    name: comp.name,
    version: comp.version,
    purl: comp.purl,
    type: comp.type,
    licenses: comp.licenses.map((l) => l.expression ?? l.license.id ?? ""),
    hashes: comp.hashes,
    supplier: comp.supplier,
    description: comp.description,
    externalRefs: comp.externalReferences,
    dependencies: comp.components.map((c) => c.name),
    metadata: comp.properties.reduce(
      (acc, p) => {
        acc[p.name] = p.value;
        return acc;
      },
      {} as Record<string, unknown>,
    ),
  };
}
