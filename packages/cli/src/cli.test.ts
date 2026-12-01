import { describe, expect, it } from "vitest";
import { parseArgs } from "./cli.js";

describe("parseArgs", () => {
  it("preserves command-specific options for subcommand parsers", () => {
    const parsed = parseArgs([
      "update",
      "--strategy",
      "patch",
      "--target-package",
      "example-package",
      "--dry-run",
    ]);

    expect(parsed.command).toBe("update");
    expect(parsed.args).toEqual(["--strategy", "patch", "--target-package", "example-package"]);
    expect(parsed.dryRun).toBe(true);
  });
});
