import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { DependencyReachabilityError } from "./dependency-reachability";
import { analyzeDependencyReachability } from "./dependency-reachability";

const fixtureRoot = fileURLToPath(
  new URL("../test-fixtures/dependency-reachability", import.meta.url),
);

describe("analyzeDependencyReachability", () => {
  it("traces transitive app modules and reports the exact package import location", async () => {
    const [result] = await analyzeDependencyReachability({
      workspaceRoot: path.join(fixtureRoot, "reachable"),
      findings: [
        {
          package: "@vulnerable/kit",
          version: "2.4.0",
          advisory: "GHSA-example",
          cve: "CVE-2026-1234",
        },
      ],
    });

    expect(result).toMatchObject({
      packageName: "@vulnerable/kit",
      version: "2.4.0",
      advisory: "GHSA-example",
      cve: "CVE-2026-1234",
      reachable: true,
      entrypoints: ["src/main.ts"],
      callSites: [
        {
          file: "src/services/load.ts",
          line: 1,
          location: "src/services/load.ts:1",
          importPath: "@vulnerable/kit/runtime",
          entrypoint: "src/main.ts",
        },
      ],
    });
  });

  it("does not mark an unreferenced package import as reachable", async () => {
    const [result] = await analyzeDependencyReachability({
      workspaceRoot: path.join(fixtureRoot, "unreachable"),
      targets: [{ packageIdentity: { name: "unused-package" } }],
    });

    expect(result).toMatchObject({
      packageName: "unused-package",
      reachable: false,
      callSites: [],
    });
  });

  it("accepts risk findings and preserves advisory metadata", async () => {
    const [result] = await analyzeDependencyReachability({
      workspaceRoot: path.join(fixtureRoot, "reachable"),
      findings: [
        {
          packageIdentity: { name: "@vulnerable/kit" },
          evidence: [
            {
              source: "GHSA-example",
              sourceReference: "GHSA-example",
              metadata: { advisoryId: "GHSA-example", currentVersion: "2.4.0" },
            },
          ],
        },
      ],
    });

    expect(result).toMatchObject({
      packageName: "@vulnerable/kit",
      version: "2.4.0",
      advisory: "GHSA-example",
      reachable: true,
    });
  });

  it("accepts package.json entrypoints and follows CommonJS, re-export, and dynamic imports", async () => {
    const [result] = await analyzeDependencyReachability({
      workspaceRoot: path.join(fixtureRoot, "syntax"),
      targets: ["@vulnerable/kit"],
    });

    expect(result).toMatchObject({
      reachable: true,
      entrypoints: ["src/entry.ts"],
      callSites: [
        {
          file: "src/entry.ts",
          line: 2,
          location: "src/entry.ts:2",
          importPath: "@vulnerable/kit",
        },
        {
          file: "src/lazy.ts",
          line: 2,
          location: "src/lazy.ts:2",
          importPath: "@vulnerable/kit/dynamic",
        },
        {
          file: "src/re-export.ts",
          line: 1,
          location: "src/re-export.ts:1",
          importPath: "@vulnerable/kit/side-effect",
        },
        {
          file: "src/re-export.ts",
          line: 3,
          location: "src/re-export.ts:3",
          importPath: "@vulnerable/kit/feature",
        },
      ],
    });
  });

  it("throws a typed error when no application entrypoint can be found", async () => {
    await expect(
      analyzeDependencyReachability({
        workspaceRoot: path.join(fixtureRoot, "empty"),
        targets: ["unused-package"],
      }),
    ).rejects.toMatchObject<Partial<DependencyReachabilityError>>({
      name: "DependencyReachabilityError",
      code: "ENTRYPOINTS_NOT_FOUND",
    });
  });
});
