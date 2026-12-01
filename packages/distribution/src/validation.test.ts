import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { validatePackageDirectory } from "./validation.js";

describe("validatePackageDirectory", () => {
  let packageDirectory: string | undefined;

  afterEach(async () => {
    if (packageDirectory) {
      await rm(packageDirectory, { recursive: true, force: true });
      packageDirectory = undefined;
    }
  });

  it("accepts a valid package manifest and reports missing recommended files as warnings", async () => {
    packageDirectory = await mkdtemp(join(tmpdir(), "qodex-package-validation-"));
    await writeFile(
      join(packageDirectory, "package.json"),
      JSON.stringify({ name: "@qodex/example", version: "1.2.3", license: "MIT" }),
    );

    const result = validatePackageDirectory(packageDirectory);

    expect(result.valid).toBe(true);
    expect(result.checks.find((check) => check.name === "package-json-valid")?.passed).toBe(true);
    expect(result.checks.find((check) => check.name === "file-README.md")?.severity).toBe(
      "warning",
    );
  });
});
