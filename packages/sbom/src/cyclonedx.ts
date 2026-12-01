// Qodex SBOM - CycloneDX Implementation
// CycloneDX 1.6 support for SBOM generation and parsing

import { z } from "zod";
import type {
  ComponentIdentity,
  ComponentType,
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
  Service,
} from "./types";

export interface CycloneDxComponent {
  type?: string | undefined;
  bomRef?: string | undefined;
  supplier?:
    | {
        name: string;
        url?: string[] | undefined;
        contact?:
          | Array<{ name: string; email?: string | undefined; phone?: string | undefined }>
          | undefined;
      }
    | undefined;
  publisher?: string | undefined;
  group?: string | undefined;
  name: string;
  version?: string | undefined;
  description?: string | undefined;
  hashes?: Array<{ alg: string; content: string }> | undefined;
  licenses?:
    | Array<{
        license?:
          | {
              id?: string | undefined;
              name?: string | undefined;
              url?: string | undefined;
            }
          | undefined;
        expression?: string | undefined;
      }>
    | undefined;
  copyright?: string | undefined;
  cpe?: string | undefined;
  purl?: string | undefined;
  externalReferences?:
    | Array<{
        type: string;
        url: string;
        comment?: string | undefined;
        hashes?: Array<{ alg: string; content: string }> | undefined;
      }>
    | undefined;
  properties?: Array<{ name: string; value: string }> | undefined;
  components?: CycloneDxComponent[] | undefined;
}

interface CycloneDxService {
  bomRef?: string | undefined;
  name: string;
  version?: string | undefined;
  description?: string | undefined;
  supplier?: { name: string; url?: string[] | undefined } | undefined;
  licenses?:
    | Array<{
        license?:
          | {
              id?: string | undefined;
              name?: string | undefined;
              url?: string | undefined;
            }
          | undefined;
        expression?: string | undefined;
      }>
    | undefined;
  externalReferences?:
    | Array<{
        type: string;
        url: string;
        comment?: string | undefined;
      }>
    | undefined;
  properties?: Array<{ name: string; value: string }> | undefined;
  services?: CycloneDxService[] | undefined;
  data?:
    | Array<{
        classification: string;
        content?: string | undefined;
      }>
    | undefined;
}

// CycloneDX 1.6 Schema
const CycloneDxComponentSchema: z.ZodType<CycloneDxComponent> = z
  .object({
    type: z.string().optional(),
    bomRef: z.string().optional(),
    supplier: z
      .object({
        name: z.string(),
        url: z.array(z.string()).optional(),
        contact: z
          .array(
            z.object({
              name: z.string(),
              email: z.string().optional(),
              phone: z.string().optional(),
            }),
          )
          .optional(),
      })
      .optional(),
    author: z.string().optional(),
    publisher: z.string().optional(),
    group: z.string().optional(),
    name: z.string(),
    version: z.string().optional(),
    description: z.string().optional(),
    scope: z.string().optional(),
    hashes: z
      .array(
        z.object({
          alg: z.string(),
          content: z.string(),
        }),
      )
      .optional(),
    licenses: z
      .array(
        z.object({
          license: z
            .object({
              id: z.string().optional(),
              name: z.string().optional(),
              text: z
                .object({
                  content: z.string(),
                  encoding: z.string().optional(),
                })
                .optional(),
              url: z.string().optional(),
            })
            .optional(),
          expression: z.string().optional(),
        }),
      )
      .optional(),
    copyright: z.string().optional(),
    cpe: z.string().optional(),
    purl: z.string().optional(),
    modified: z.boolean().optional(),
    pedigree: z
      .object({
        ancestors: z.array(z.any()).optional(),
        descendants: z.array(z.any()).optional(),
        variants: z.array(z.any()).optional(),
        commits: z.array(z.any()).optional(),
        patches: z.array(z.any()).optional(),
        diffs: z.array(z.any()).optional(),
      })
      .optional(),
    externalReferences: z
      .array(
        z.object({
          type: z.string(),
          url: z.string(),
          comment: z.string().optional(),
          hashes: z
            .array(
              z.object({
                alg: z.string(),
                content: z.string(),
              }),
            )
            .optional(),
        }),
      )
      .optional(),
    properties: z
      .array(
        z.object({
          name: z.string(),
          value: z.string(),
        }),
      )
      .optional(),
    components: z.array(z.lazy(() => CycloneDxComponentSchema)).optional(),
    evidence: z
      .object({
        identity: z
          .object({
            field: z.string(),
            confidence: z.number().optional(),
            methods: z.array(z.any()).optional(),
          })
          .optional(),
        occurrences: z.number().optional(),
      })
      .optional(),
    releaseNotes: z.string().optional(),
  })
  .passthrough();

const CycloneDxServiceSchema: z.ZodType<CycloneDxService> = z
  .object({
    bomRef: z.string().optional(),
    name: z.string(),
    version: z.string().optional(),
    description: z.string().optional(),
    supplier: z
      .object({
        name: z.string(),
        url: z.array(z.string()).optional(),
      })
      .optional(),
    licenses: z
      .array(
        z.object({
          license: z
            .object({
              id: z.string().optional(),
              name: z.string().optional(),
              text: z
                .object({
                  content: z.string(),
                  encoding: z.string().optional(),
                })
                .optional(),
              url: z.string().optional(),
            })
            .optional(),
          expression: z.string().optional(),
        }),
      )
      .optional(),
    externalReferences: z
      .array(
        z.object({
          type: z.string(),
          url: z.string(),
          comment: z.string().optional(),
        }),
      )
      .optional(),
    properties: z
      .array(
        z.object({
          name: z.string(),
          value: z.string(),
        }),
      )
      .optional(),
    services: z.array(z.lazy(() => CycloneDxServiceSchema)).optional(),
    data: z
      .array(
        z.object({
          classification: z.string(),
          content: z.string().optional(),
          encoding: z.string().optional(),
        }),
      )
      .optional(),
    releaseNotes: z.string().optional(),
  })
  .passthrough();

const CycloneDxDependencySchema = z.object({
  ref: z.string(),
  dependsOn: z.array(z.string()).optional(),
});

const CycloneDxDocumentSchema = z
  .object({
    bomFormat: z.string(),
    specVersion: z.string(),
    serialNumber: z.string().optional(),
    version: z.number(),
    metadata: z
      .object({
        timestamp: z.string().optional(),
        tools: z
          .array(
            z.object({
              vendor: z.string().optional(),
              name: z.string(),
              version: z.string().optional(),
              hashes: z
                .array(
                  z.object({
                    alg: z.string(),
                    content: z.string(),
                  }),
                )
                .optional(),
            }),
          )
          .optional(),
        authors: z
          .array(
            z.object({
              name: z.string(),
              email: z.string().optional(),
              phone: z.string().optional(),
            }),
          )
          .optional(),
        component: CycloneDxComponentSchema.optional(),
        manufacture: z
          .object({
            name: z.string(),
            url: z.string().optional(),
          })
          .optional(),
        licenses: z
          .array(
            z.object({
              license: z
                .object({
                  id: z.string().optional(),
                  name: z.string().optional(),
                  text: z
                    .object({
                      content: z.string(),
                      encoding: z.string().optional(),
                    })
                    .optional(),
                  url: z.string().optional(),
                })
                .optional(),
              expression: z.string().optional(),
            }),
          )
          .optional(),
        properties: z
          .array(
            z.object({
              name: z.string(),
              value: z.string(),
            }),
          )
          .optional(),
        aggregate: z
          .object({
            components: z.number().optional(),
            services: z.number().optional(),
            vulnerabilities: z.number().optional(),
          })
          .optional(),
      })
      .optional(),
    components: z.array(CycloneDxComponentSchema).optional(),
    services: z.array(CycloneDxServiceSchema).optional(),
    dependencies: z.array(CycloneDxDependencySchema).optional(),
    compositions: z
      .array(
        z.object({
          aggregate: z.string().optional(),
          assemblies: z
            .array(
              z.object({
                bomRef: z.string(),
                components: z.array(z.any()).optional(),
                dependencies: z.array(z.any()).optional(),
              }),
            )
            .optional(),
          dependencies: z.array(z.any()).optional(),
        }),
      )
      .optional(),
    vulnerabilities: z.array(z.any()).optional(),
  })
  .passthrough();

export type CycloneDxDocument = z.infer<typeof CycloneDxDocumentSchema>;
export function parseCycloneDx(json: string): SbomParseResult {
  const parsed = JSON.parse(json);
  const result = CycloneDxDocumentSchema.safeParse(parsed);

  const warnings: string[] = [];

  if (!result.success) {
    for (const issue of result.error.issues) {
      warnings.push(`CycloneDX validation: ${issue.path.join(".")} - ${issue.message}`);
    }
    return {
      format: "cyclonedx",
      specVersion: parsed.specVersion ?? "1.6",
      document: convertCycloneDxToInternal(parsed),
      warnings,
    };
  }

  return {
    format: "cyclonedx",
    specVersion: result.data.specVersion,
    document: convertCycloneDxToInternal(result.data),
    warnings,
  };
}

function convertCycloneDxToInternal(cdx: CycloneDxDocument): SbomDocument {
  const components: ComponentIdentity[] = (cdx.components ?? []).map((comp) =>
    convertCycloneDxComponent(comp),
  );
  const relationships: Relationship[] = (cdx.dependencies ?? []).flatMap((dep) =>
    (dep.dependsOn ?? []).map((child) => ({
      parent: dep.ref,
      child,
      type: "depends-on" as RelationshipType,
    })),
  );

  return {
    metadata: {
      timestamp: cdx.metadata?.timestamp ?? new Date().toISOString(),
      tools: cdx.metadata?.tools?.map((t) => t.name) ?? [],
      authors: cdx.metadata?.authors?.map((a) => a.name) ?? [],
      component: cdx.metadata?.component
        ? convertCycloneDxComponent(cdx.metadata.component)
        : {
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
    components,
    relationships,
    services: cdx.services?.map((s) => convertCycloneDxService(s)) ?? [],
  };
}

function convertCycloneDxComponent(comp: CycloneDxComponent): ComponentIdentity {
  const hashes: Hash[] = (comp.hashes ?? []).map((h) => ({
    algorithm: mapCdxAlgorithm(h.alg),
    value: h.content,
  }));

  const licenses: LicenseInfo[] = (comp.licenses ?? []).map((l) => {
    if (l.expression)
      return {
        expression: l.expression,
        license: { id: l.expression, name: "", text: "", url: "" },
      };
    if (l.license)
      return {
        expression: "",
        license: {
          id: l.license.id ?? "",
          name: l.license.name ?? "",
          text: "",
          url: l.license.url ?? "",
        },
      };
    return { expression: "", license: { id: "", name: "", text: "", url: "" } };
  });

  const externalReferences: ExternalReference[] = (comp.externalReferences ?? []).map((ref) => ({
    type: ref.type,
    url: ref.url,
    comment: ref.comment ?? "",
    hashes:
      ref.hashes?.map((h) => ({
        algorithm: mapCdxAlgorithm(h.alg),
        value: h.content,
      })) ?? [],
  }));

  const properties: Property[] = (comp.properties ?? []).map((p) => ({
    name: p.name,
    value: p.value,
  }));

  const supplier: Party = comp.supplier
    ? {
        name: comp.supplier.name,
        url: comp.supplier.url?.[0] ?? "",
        contact: comp.supplier.contact?.[0]?.name ?? "",
      }
    : { name: "", url: "", contact: "" };

  return {
    name: comp.name,
    version: comp.version ?? "",
    purl: comp.purl ?? "",
    cpe: comp.cpe ?? "",
    bomRef: comp.bomRef ?? "",
    type: mapCdxType(comp.type),
    description: comp.description ?? "",
    hashes,
    licenses,
    copyright: comp.copyright ?? "",
    externalReferences,
    properties,
    supplier,
    publisher: { name: comp.publisher ?? "", url: "", contact: "" },
    group: comp.group ?? "",
    components: comp.components?.map((c) => convertCycloneDxComponent(c)) ?? [],
  };
}

function convertCycloneDxService(svc: z.infer<typeof CycloneDxServiceSchema>): Service {
  return {
    name: svc.name,
    version: svc.version ?? "",
    description: svc.description ?? "",
    bomRef: svc.bomRef ?? "",
    supplier: svc.supplier
      ? { name: svc.supplier.name, url: "", contact: "" }
      : { name: "", url: "", contact: "" },
    licenses:
      svc.licenses?.map((l) =>
        l.expression
          ? { expression: l.expression, license: { id: l.expression, name: "", text: "", url: "" } }
          : {
              expression: "",
              license: {
                id: l.license?.id ?? "",
                name: l.license?.name ?? "",
                text: "",
                url: l.license?.url ?? "",
              },
            },
      ) ?? [],
    externalReferences:
      svc.externalReferences?.map((ref) => ({
        type: ref.type,
        url: ref.url,
        comment: ref.comment ?? "",
        hashes: [],
      })) ?? [],
    properties:
      svc.properties?.map((p) => ({
        name: p.name,
        value: p.value,
      })) ?? [],
    services: svc.services?.map((s) => convertCycloneDxService(s)) ?? [],
    data:
      svc.data?.map((d) => ({
        type: d.classification,
        value: d.content ?? "",
        content: d.content ?? "",
      })) ?? [],
  };
}

function mapCdxType(type?: string): ComponentIdentity["type"] {
  const map: Record<string, ComponentIdentity["type"]> = {
    application: "application",
    framework: "framework",
    library: "library",
    container: "container",
    "operating-system": "operating-system",
    device: "device",
    firmware: "firmware",
    file: "file",
  };
  return map[type ?? ""] ?? "library";
}

function mapCdxAlgorithm(alg: string): string {
  const map: Record<string, string> = {
    "SHA-1": "SHA-1",
    "SHA-256": "SHA-256",
    "SHA-384": "SHA-384",
    "SHA-512": "SHA-512",
    MD5: "MD5",
    SHA1: "SHA-1",
    SHA256: "SHA-256",
    SHA384: "SHA-384",
    SHA512: "SHA-512",
  };
  return map[alg] ?? alg;
}

export function generateCycloneDx(
  document: SbomDocument,
  options: SbomGenerationOptions = { format: "cyclonedx" },
): string {
  const now = new Date().toISOString();
  const components = document.components.map((comp) => convertToCdxComponent(comp));
  const services = document.services?.map((svc) => convertToCdxService(svc)) ?? [];
  const dependencies = document.components
    .filter((c) => c.components && c.components?.length > 0)
    .flatMap((c) =>
      c.components?.map((child) => ({
        ref: c.bomRef ?? `pkg:${c.name}@${c.version}`,
        dependsOn: [child.bomRef ?? `pkg:${child.name}@${child.version}`],
      })),
    );

  const doc: CycloneDxDocument = {
    bomFormat: "CycloneDX",
    specVersion: options.specVersion ?? "1.6",
    serialNumber: `urn:uuid:${crypto.randomUUID()}`,
    version: 1,
    metadata: {
      timestamp: now,
      tools: [{ vendor: "Qodex", name: "qodex-sbom", version: "0.1.0" }],
      authors: document.metadata.authors?.map((a) => ({ name: a })) ?? [],
      component: document.metadata.component
        ? convertToCdxComponent(document.metadata.component)
        : undefined,
    },
    components,
    services,
    dependencies,
  };

  return JSON.stringify(doc, null, 2);
}

function convertToCdxComponent(comp: ComponentIdentity): CycloneDxComponent {
  return {
    type: comp.type,
    bomRef: comp.bomRef ?? `pkg:${comp.name}@${comp.version}`,
    name: comp.name,
    version: comp.version,
    description: comp.description,
    group: comp.group,
    purl: comp.purl,
    cpe: comp.cpe,
    hashes: comp.hashes.map((h) => ({ alg: mapInternalAlgorithm(h.algorithm), content: h.value })),
    licenses: comp.licenses.map((l) =>
      l.expression
        ? { expression: l.expression }
        : { license: { id: l.license.id, name: l.license.name, url: l.license.url } },
    ),
    copyright: comp.copyright,
    externalReferences: comp.externalReferences.map((ref) => ({
      type: ref.type,
      url: ref.url,
      comment: ref.comment,
      hashes: ref.hashes.map((h) => ({ alg: mapInternalAlgorithm(h.algorithm), content: h.value })),
    })),
    properties: comp.properties.map((p) => ({ name: p.name, value: p.value })),
    supplier: comp.supplier ? { name: comp.supplier.name } : undefined,
    components: comp.components.map((c) => convertToCdxComponent(c)),
  };
}

function convertToCdxService(svc: Service): z.infer<typeof CycloneDxServiceSchema> {
  return {
    name: svc.name,
    version: svc.version,
    description: svc.description,
    bomRef: svc.bomRef,
    supplier: svc.supplier ? { name: svc.supplier.name } : undefined,
    licenses: svc.licenses.map((l) =>
      l.expression
        ? { expression: l.expression }
        : { license: { id: l.license.id, name: l.license.name, url: l.license.url } },
    ),
    externalReferences: svc.externalReferences.map((ref) => ({
      type: ref.type,
      url: ref.url,
      comment: ref.comment,
    })),
    properties: svc.properties.map((p) => ({ name: p.name, value: p.value })),
    services: svc.services.map((s) => convertToCdxService(s)),
    data: svc.data.map((d) => ({
      classification: d.type,
      content: d.content,
      encoding: d.content ? "base64" : undefined,
    })),
  };
}

function mapInternalAlgorithm(algo: string): string {
  const map: Record<string, string> = {
    "SHA-1": "SHA-1",
    "SHA-256": "SHA-256",
    "SHA-384": "SHA-384",
    "SHA-512": "SHA-512",
    MD5: "MD5",
  };
  return map[algo] ?? algo.toUpperCase();
}

export function validateCycloneDx(json: string): { valid: boolean; errors: string[] } {
  try {
    const parsed = JSON.parse(json);
    const result = CycloneDxDocumentSchema.safeParse(parsed);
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
