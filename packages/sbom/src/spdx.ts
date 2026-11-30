// Qodex SBOM - SPDX Implementation
// SPDX 2.3 support for SBOM generation and parsing

import { z } from "zod";
import type {
  ComponentIdentity,
  ExternalReference,
  Hash,
  LicenseInfo,
  Party,
  Property,
  Relationship,
  RelationshipType,
  SbomDocument,
  SbomGenerationOptions,
  SbomParseResult,
} from "./types";

// SPDX 2.3 Schema
const SpdxPackageSchema = z
  .object({
    SPDXID: z.string(),
    name: z.string(),
    versionInfo: z.string().optional(),
    downloadLocation: z.string().optional(),
    filesAnalyzed: z.boolean().optional(),
    licenseConcluded: z.string().optional(),
    licenseDeclared: z.string().optional(),
    copyrightText: z.string().optional(),
    licenseComments: z.string().optional(),
    licenseInfoFromFiles: z.array(z.string()).optional(),
    supplier: z.string().optional(),
    originator: z.string().optional(),
    homepage: z.string().optional(),
    packageVerificationCode: z
      .object({
        packageVerificationCodeValue: z.string(),
        packageVerificationCodeExcludedFiles: z.array(z.string()).optional(),
      })
      .optional(),
    checkSum: z
      .array(
        z.object({
          algorithm: z.string(),
          value: z.string(),
        }),
      )
      .optional(),
    externalRefs: z
      .array(
        z.object({
          referenceCategory: z.string(),
          referenceType: z.string(),
          referenceLocator: z.string(),
          comment: z.string().optional(),
        }),
      )
      .optional(),
    annotations: z
      .array(
        z.object({
          annotator: z.string(),
          annotationDate: z.string(),
          annotationType: z.string(),
          annotationComment: z.string(),
        }),
      )
      .optional(),
    files: z
      .array(
        z.object({
          fileName: z.string(),
          SPDXID: z.string(),
          checksums: z
            .array(
              z.object({
                algorithm: z.string(),
                value: z.string(),
              }),
            )
            .optional(),
          licenseConcluded: z.string().optional(),
          licenseInfoInFile: z.array(z.string()).optional(),
          copyrightText: z.string().optional(),
          licenseComments: z.string().optional(),
          fileContributors: z.array(z.string()).optional(),
          noticeText: z.string().optional(),
          attributionTexts: z.array(z.string()).optional(),
          fileType: z.array(z.string()).optional(),
          fileDependency: z.array(z.string()).optional(),
        }),
      )
      .optional(),
    snippets: z
      .array(
        z.object({
          SPDXID: z.string(),
          snippetFromFileSPDXID: z.string(),
          byteRange: z.array(z.number()).optional(),
          lineRange: z
            .object({
              startLine: z.number(),
              endLine: z.number(),
            })
            .optional(),
          licenseConcluded: z.string().optional(),
          licenseInfoInSnippet: z.array(z.string()).optional(),
          copyrightText: z.string().optional(),
          licenseComments: z.string().optional(),
          comment: z.string().optional(),
          name: z.string().optional(),
          attributionTexts: z.array(z.string()).optional(),
        }),
      )
      .optional(),
  })
  .passthrough();

const SpdxDocumentSchema = z
  .object({
    spdxVersion: z.string(),
    dataLicense: z.string(),
    SPDXID: z.string(),
    name: z.string(),
    documentNamespace: z.string(),
    creationInfo: z.object({
      created: z.string(),
      creators: z.array(z.string()),
      licenseListVersion: z.string().optional(),
      creatorsComment: z.string().optional(),
    }),
    packages: z.array(SpdxPackageSchema),
    relationships: z
      .array(
        z.object({
          spdxElementId: z.string(),
          relatedSpdxElement: z.string(),
          relationshipType: z.string(),
        }),
      )
      .optional(),
    annotations: z
      .array(
        z.object({
          annotator: z.string(),
          annotationDate: z.string(),
          annotationType: z.string(),
          annotationComment: z.string(),
        }),
      )
      .optional(),
    snippets: z.array(z.any()).optional(),
    licenseList: z
      .array(
        z.object({
          licenseId: z.string(),
          name: z.string(),
          extractedText: z.string().optional(),
          seeAlso: z.array(z.string()).optional(),
        }),
      )
      .optional(),
  })
  .passthrough();

export type SpdxDocument = z.infer<typeof SpdxDocumentSchema>;
export type SpdxPackage = z.infer<typeof SpdxPackageSchema>;

// Helper functions (defined before use to avoid hoisting issues)
function mapSpdxRelationshipType(type: string): RelationshipType {
  const map: Record<string, RelationshipType> = {
    DESCRIBES: "depends-on",
    DEPENDS_ON: "depends-on",
    CONTAINS: "contains",
    ANCESTOR_OF: "ancestor-of",
    DESCENDANT_OF: "descendant-of",
    VARIANT_OF: "variant-of",
    EQUIVALENT_TO: "equivalent-to",
    BUILD_DEPENDENCY_OF: "build-dependency-of",
    TEST_DEPENDENCY_OF: "test-dependency-of",
    PROVIDED_DEPENDENCY_OF: "provided-dependency-of",
    OPTIONAL_DEPENDENCY_OF: "optional-dependency-of",
    DEV_DEPENDENCY_OF: "dev-dependency-of",
  };
  return map[type] ?? "depends-on";
}

function mapSpdxAlgorithm(algo: string): string {
  const map: Record<string, string> = {
    SHA1: "SHA-1",
    SHA256: "SHA-256",
    SHA384: "SHA-384",
    SHA512: "SHA-512",
    MD5: "MD5",
  };
  return map[algo] ?? algo;
}

function extractPurlFromExternalRefs(refs: SpdxPackage["externalRefs"]): string | undefined {
  if (!refs) return undefined;
  for (const ref of refs) {
    if (ref.referenceType === "purl" || ref.referenceLocator.startsWith("pkg:")) {
      return ref.referenceLocator;
    }
  }
  return undefined;
}

function mapInternalRelationshipType(type: RelationshipType): string {
  const map: Record<RelationshipType, string> = {
    "depends-on": "DEPENDS_ON",
    contains: "CONTAINS",
    "ancestor-of": "ANCESTOR_OF",
    "descendant-of": "DESCENDANT_OF",
    "variant-of": "VARIANT_OF",
    "equivalent-to": "EQUIVALENT_TO",
    "build-dependency-of": "BUILD_DEPENDENCY_OF",
    "test-dependency-of": "TEST_DEPENDENCY_OF",
    "provided-dependency-of": "PROVIDED_DEPENDENCY_OF",
    "optional-dependency-of": "OPTIONAL_DEPENDENCY_OF",
    "dev-dependency-of": "DEV_DEPENDENCY_OF",
  };
  return map[type] ?? "DEPENDS_ON";
}

function mapInternalAlgorithm(algo: string): string {
  const map: Record<string, string> = {
    "SHA-1": "SHA1",
    "SHA-256": "SHA256",
    "SHA-384": "SHA384",
    "SHA-512": "SHA512",
    MD5: "MD5",
  };
  return map[algo] ?? algo.toUpperCase();
}

export function parseSpdx(json: string): SbomParseResult {
  const parsed = JSON.parse(json);
  const result = SpdxDocumentSchema.safeParse(parsed);

  const warnings: string[] = [];

  if (!result.success) {
    for (const issue of result.error.issues) {
      warnings.push(`SPDX validation: ${issue.path.join(".")} - ${issue.message}`);
    }
    // Return partial result
    return {
      format: "spdx",
      specVersion: parsed.spdxVersion ?? "SPDX-2.3",
      document: convertSpdxToInternal(parsed),
      warnings,
    };
  }

  return {
    format: "spdx",
    specVersion: result.data.spdxVersion,
    document: convertSpdxToInternal(result.data),
    warnings,
  };
}

function convertSpdxToInternal(spdx: SpdxDocument): SbomDocument {
  const components: ComponentIdentity[] = spdx.packages.map((pkg, idx) =>
    convertSpdxPackage(pkg, idx === 0),
  );
  const relationships: Relationship[] = (spdx.relationships ?? []).map((rel) => ({
    parent: rel.spdxElementId,
    child: rel.relatedSpdxElement,
    type: mapSpdxRelationshipType(rel.relationshipType),
  }));

  return {
    metadata: {
      timestamp: spdx.creationInfo.created,
      tools: spdx.creationInfo.creators.filter((c) => c.startsWith("Tool:")).map((c) => c.slice(6)),
      authors: spdx.creationInfo.creators
        .filter((c) => c.startsWith("Person:"))
        .map((c) => c.slice(8)),
      component: components[0],
    },
    components,
    relationships,
    services: [],
  };
}

function convertSpdxPackage(pkg: SpdxPackage, isRoot: boolean): ComponentIdentity {
  const hashes: Hash[] = (pkg.checkSum ?? []).map((cs) => ({
    algorithm: mapSpdxAlgorithm(cs.algorithm),
    value: cs.value,
  }));

  const licenses: LicenseInfo[] = [];
  if (pkg.licenseDeclared && pkg.licenseDeclared !== "NOASSERTION") {
    licenses.push({
      expression: pkg.licenseDeclared,
      license: { id: pkg.licenseDeclared, name: "", text: "", url: "" },
    });
  }
  if (pkg.licenseConcluded && pkg.licenseConcluded !== "NOASSERTION") {
    licenses.push({
      expression: pkg.licenseConcluded,
      license: { id: pkg.licenseConcluded, name: "", text: "", url: "" },
    });
  }
  for (const lic of pkg.licenseInfoFromFiles ?? []) {
    if (lic !== "NOASSERTION") {
      licenses.push({ expression: lic, license: { id: lic, name: "", text: "", url: "" } });
    }
  }

  const externalReferences: ExternalReference[] = (pkg.externalRefs ?? []).map((ref) => ({
    type: ref.referenceCategory,
    url: ref.referenceLocator,
    comment: ref.comment ?? "",
    hashes: [],
  }));

  const properties: Property[] = [];
  if (pkg.downloadLocation && pkg.downloadLocation !== "NOASSERTION") {
    properties.push({ name: "downloadLocation", value: pkg.downloadLocation });
  }
  if (pkg.homepage && pkg.homepage !== "NOASSERTION") {
    properties.push({ name: "homepage", value: pkg.homepage });
  }
  if (pkg.originator && pkg.originator !== "NOASSERTION") {
    properties.push({ name: "originator", value: pkg.originator });
  }
  if (pkg.supplier && pkg.supplier !== "NOASSERTION") {
    properties.push({ name: "supplier", value: pkg.supplier });
  }
  for (const ann of pkg.annotations ?? []) {
    properties.push({ name: `annotation:${ann.annotationType}`, value: ann.annotationComment });
  }

  let supplier: Party = { name: "UNKNOWN", url: "", contact: "" };
  if (pkg.supplier && pkg.supplier !== "NOASSERTION") {
    supplier = { name: pkg.supplier, url: "", contact: "" };
  }

  return {
    name: pkg.name,
    version: pkg.versionInfo ?? "0.0.0",
    purl: extractPurlFromExternalRefs(pkg.externalRefs) ?? "",
    cpe: "",
    bomRef: "",
    type: isRoot ? "application" : "library",
    hashes,
    licenses:
      licenses.length > 0
        ? licenses
        : [
            {
              expression: "NOASSERTION",
              license: { id: "NOASSERTION", name: "", text: "", url: "" },
            },
          ],
    copyright: pkg.copyrightText && pkg.copyrightText !== "NOASSERTION" ? pkg.copyrightText : "",
    externalReferences,
    properties,
    supplier,
    publisher: { name: "", url: "", contact: "" },
    group: "",
    description: pkg.licenseComments ?? "",
    components: [],
  };
}

export function generateSpdx(
  document: SbomDocument,
  options: SbomGenerationOptions = { format: "spdx" },
): string {
  const spdxId = "SPDXRef-DOCUMENT";
  const now = new Date().toISOString();

  const packages: SpdxPackage[] = document.components.map((comp, idx) =>
    convertToSpdxPackage(comp, idx, document),
  );

  const relationships = (document.relationships ?? []).map((rel) => ({
    spdxElementId: rel.parent,
    relatedSpdxElement: rel.child,
    relationshipType: mapInternalRelationshipType(rel.type),
  }));

  const doc: SpdxDocument = {
    spdxVersion: options.specVersion ?? "SPDX-2.3",
    dataLicense: "CC0-1.0",
    SPDXID: spdxId,
    name: document.metadata.component?.name ?? "Qodex SBOM",
    documentNamespace: `https://qodex.dev/sbom/${document.metadata.component?.name ?? "unknown"}/${now}`,
    creationInfo: {
      created: now,
      creators: [
        "Tool: qodex-sbom",
        ...(document.metadata.authors?.map((a) => `Person: ${a}`) ?? []),
      ],
      licenseListVersion: "3.24",
    },
    packages,
    relationships,
  };

  return JSON.stringify(doc, null, 2);
}

function convertToSpdxPackage(
  comp: ComponentIdentity,
  idx: number,
  _doc: SbomDocument,
): SpdxPackage {
  const spdxId = `SPDXRef-Package-${idx}`;
  const _isRoot = idx === 0;

  return {
    SPDXID: spdxId,
    name: comp.name,
    versionInfo: comp.version,
    downloadLocation:
      comp.externalReferences.find((r) => r.type === "website")?.url ?? "NOASSERTION",
    filesAnalyzed: false,
    licenseConcluded: comp.licenses[0]?.expression ?? "NOASSERTION",
    licenseDeclared: comp.licenses[0]?.expression ?? "NOASSERTION",
    copyrightText: comp.copyright ?? "NOASSERTION",
    licenseComments: comp.description,
    licenseInfoFromFiles: comp.licenses.map((l) => l.expression).filter(Boolean),
    supplier: comp.supplier.name ?? "NOASSERTION",
    originator: comp.supplier.name ?? "NOASSERTION",
    homepage: comp.externalReferences.find((r) => r.type === "website")?.url,
    packageVerificationCode:
      comp.hashes.length > 0
        ? {
            packageVerificationCodeValue: comp.hashes[0]?.value ?? "",
          }
        : undefined,
    checkSum: comp.hashes.map((h) => ({
      algorithm: mapInternalAlgorithm(h.algorithm),
      value: h.value,
    })),
    externalRefs: comp.externalReferences.map((ref) => ({
      referenceCategory: ref.type,
      referenceType: ref.type === "purl" ? "purl" : "other",
      referenceLocator: ref.url,
      comment: ref.comment,
    })),
    annotations: comp.properties.map((p) => ({
      annotator: "Tool: qodex-sbom",
      annotationDate: new Date().toISOString(),
      annotationType: "OTHER",
      annotationComment: `${p.name}=${p.value}`,
    })),
  };
}

export function validateSpdx(json: string): { valid: boolean; errors: string[] } {
  try {
    const parsed = JSON.parse(json);
    const result = SpdxDocumentSchema.safeParse(parsed);
    if (!result.success) {
      return {
        valid: false,
        errors: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`),
      };
    }
    return { valid: true, errors: [] };
  } catch (e) {
    return {
      valid: false,
      errors: [`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`],
    };
  }
}
