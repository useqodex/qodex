import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { DependencyRecord } from "@qodex/domain";
import { describe, expect, it } from "vitest";
import {
  detectWorkspaces,
  discoverDependencies,
  findRepositoryRoot,
  parseLockfile,
  parseManifest,
} from "./src/index";

function createFixtureTree(root: string, files: Record<string, string>): void {
  for (const [rel, content] of Object.entries(files)) {
    const fullPath = path.join(root, rel);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, "utf8");
  }
}

describe("repository detection", () => {
  it("finds repository root from a nested directory", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-repo-"));
    fs.writeFileSync(path.join(root, "package.json"), "{}", "utf8");
    fs.mkdirSync(path.join(root, "packages", "a"), { recursive: true });

    const found = findRepositoryRoot(path.join(root, "packages", "a"));
    expect(found).toBeDefined();
    expect(found?.path).toBe(root);
    expect(found?.hasLockfile).toBe(false);

    fs.rmSync(root, { recursive: true, force: true });
  });

  it("returns undefined when no package.json exists", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-none-"));
    const found = findRepositoryRoot(root);
    expect(found).toBeUndefined();
    fs.rmSync(root, { recursive: true, force: true });
  });

  it("detects lockfile presence", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-lock-"));
    fs.writeFileSync(path.join(root, "package.json"), "{}", "utf8");
    fs.writeFileSync(
      path.join(root, "package-lock.json"),
      JSON.stringify({ lockfileVersion: 2, packages: {} }),
      "utf8",
    );

    const found = findRepositoryRoot(root);
    expect(found?.hasLockfile).toBe(true);
    expect(found?.packageLockPath).toContain("package-lock.json");

    fs.rmSync(root, { recursive: true, force: true });
  });

  it("detects workspaces", () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-ws-"));
    fs.writeFileSync(
      path.join(root, "package.json"),
      JSON.stringify({ name: "root", workspaces: ["packages/*"] }),
      "utf8",
    );

    const ws = detectWorkspaces(root);
    expect(ws.enabled).toBe(true);
    expect(ws.patterns).toContain("packages/*");

    fs.rmSync(root, { recursive: true, force: true });
  });
});

describe("manifest parsing", () => {
  it("parses a valid package.json", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-man-"));
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        name: "test-pkg",
        version: "1.0.0",
        dependencies: { lodash: "^4.17.21" },
        devDependencies: { typescript: "^5.0.0" },
        optionalDependencies: { chalk: "^4.0.0" },
        peerDependencies: { react: "^18.0.0" },
      }),
      "utf8",
    );
    const reparsed = parseManifest(path.join(dir, "package.json"));
    expect(reparsed?.name).toBe("test-pkg");
    expect(reparsed?.version).toBe("1.0.0");
    expect(reparsed?.dependencies["lodash"]).toBe("^4.17.21");
    expect(reparsed?.devDependencies["typescript"]).toBe("^5.0.0");
    expect(reparsed?.optionalDependencies["chalk"]).toBe("^4.0.0");
    expect(reparsed?.peerDependencies["react"]).toBe("^18.0.0");
    expect(reparsed?.errors).toEqual([]);
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("handles malformed JSON gracefully", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-bad-"));
    fs.writeFileSync(path.join(dir, "package.json"), "{ not valid json", "utf8");
    const result = parseManifest(path.join(dir, "package.json"));
    expect(result).toBeDefined();
    expect(result!.errors.length).toBeGreaterThan(0);
    expect(result!.dependencies).toEqual({});
    fs.rmSync(dir, { recursive: true, force: true });
  });

  describe("lockfile parsing", () => {
    it("parses lockfileVersion 2 with nested packages", () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-lock2-"));
      const lockfile = {
        lockfileVersion: 2,
        requires: true,
        packages: {
          "": {
            name: "root",
            version: "1.0.0",
            dependencies: { lodash: "^4.17.21", inherits: "^2.0.0" },
          },
          "node_modules/lodash": {
            version: "4.17.21",
            dependencies: { inherits: "^2.0.0" },
          },
          "node_modules/inherits": {
            version: "2.0.4",
          },
        },
      };
      fs.writeFileSync(path.join(dir, "package-lock.json"), JSON.stringify(lockfile), "utf8");

      const result = parseLockfile(path.join(dir, "package-lock.json"));
      expect(result?.lockfileVersion).toBe(2);
      expect(result?.packages["lodash"]?.version).toBe("4.17.21");
      expect(result?.packages["inherits"]?.version).toBe("2.0.4");
      expect(result?.rootDependencies["lodash"]).toBe("^4.17.21");
      expect(result?.errors).toEqual([]);
      fs.rmSync(dir, { recursive: true, force: true });
    });

    it("handles malformed lockfile gracefully", () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-badlock-"));
      fs.writeFileSync(path.join(dir, "package-lock.json"), "{ not valid", "utf8");
      const result = parseLockfile(path.join(dir, "package-lock.json"));
      expect(result?.errors.length).toBeGreaterThan(0);
      fs.rmSync(dir, { recursive: true, force: true });
    });
  });

  describe("end-to-end discovery", () => {
    it("discovers direct and transitive dependencies", () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-e2e-"));
      createFixtureTree(root, {
        "package.json": JSON.stringify({
          name: "my-app",
          version: "1.0.0",
          workspaces: ["packages/*"],
          dependencies: { lodash: "^4.17.21" },
          devDependencies: { typescript: "^5.0.0" },
        }),
        "package-lock.json": JSON.stringify({
          lockfileVersion: 2,
          packages: {
            "": {
              name: "my-app",
              version: "1.0.0",
              dependencies: { lodash: "^4.17.21", typescript: "^5.0.0" },
            },
            "node_modules/lodash": {
              version: "4.17.21",
              dependencies: { inherits: "^2.0.0" },
            },
            "node_modules/inherits": {
              version: "2.0.4",
            },
            "node_modules/typescript": {
              version: "5.0.0",
            },
          },
        }),
        "packages/a/package.json": JSON.stringify({
          name: "pkg-a",
          version: "0.1.0",
          dependencies: { "left-pad": "^1.0.0" },
        }),
      });

      const result = discoverDependencies({ startPath: root });

      expect(result.errors).toEqual([]);
      expect(result.repository.hasLockfile).toBe(true);

      const names = result.records.map((r) => r.identity.name).sort();
      expect(names).toContain("lodash");
      expect(names).toContain("typescript");
      expect(names).toContain("inherits");
      expect(names).toContain("left-pad");

      const lodash = result.records.find((r) => r.identity.name === "lodash");
      expect(lodash?.direct).toBe(true);
      expect(lodash?.dependencyType).toBe("direct");

      const inherits = result.records.find((r) => r.identity.name === "inherits");
      expect(inherits?.direct).toBe(false);
      expect(inherits?.dependencyType).toBe("transitive");

      const identityNames = result.identities.map((i) => i.name).sort();
      expect(identityNames).toContain("lodash");
      expect(identityNames).toContain("inherits");

      fs.rmSync(root, { recursive: true, force: true });
    });

    it("produces correct canonicalIds", () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-canon-"));
      createFixtureTree(root, {
        "package.json": JSON.stringify({
          name: "canon-app",
          dependencies: { lodash: "^4.0.0" },
        }),
        "package-lock.json": JSON.stringify({
          lockfileVersion: 2,
          packages: {
            "": { name: "canon-app" },
            "node_modules/lodash": { version: "4.17.21" },
          },
        }),
      });

      const result = discoverDependencies({ startPath: root });
      const lodash = result.records.find((r) => r.identity.name === "lodash");
      expect(lodash?.identity.canonicalId).toBe("npm:lodash");
      expect(lodash?.identity.ecosystem).toBe("npm");
      expect(lodash?.identity.registry).toBe("https://registry.npmjs.org");

      fs.rmSync(root, { recursive: true, force: true });
    });

    it("reports an error when no package.json exists", () => {
      const root = fs.mkdtempSync(path.join(os.tmpdir(), "qodex-nomanifest-"));
      const result = discoverDependencies({ startPath: root });
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.records).toEqual([]);
      fs.rmSync(root, { recursive: true, force: true });
    });
  });
});
