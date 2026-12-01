import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createDiagnostics } from "@qodex/common/diagnostics";
import { afterEach, describe, expect, it } from "vitest";
import { cmdUpdate } from "./update.js";

const temporaryDirectories: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("cmdUpdate", () => {
  it("returns a successful empty plan when there are no resolved dependencies", async () => {
    const directory = await mkdtemp(join(process.cwd(), ".qodex-update-test-"));
    temporaryDirectories.push(directory);
    await writeFile(
      join(directory, "package.json"),
      JSON.stringify({ name: "empty-fixture", version: "1.0.0" }),
    );

    const result = await cmdUpdate(
      [directory],
      "json",
      true,
      {},
      false,
      createDiagnostics("cli:update-test", { enableConsole: false }),
    );

    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.output ?? "{}")).toMatchObject({
      summary: { totalUpdates: 0 },
      updates: [],
      errors: [],
    });
  });
});
