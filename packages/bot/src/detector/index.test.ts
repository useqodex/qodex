import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { NpmRegistryClient } from "@qodex/registry";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { BotConfig, DetectorUpdate } from "../shared/types";
import { Detector } from "./index";

const config: BotConfig = {
  githubApp: { appId: "", privateKey: "", installationId: "" },
  repositories: ["."],
  schedules: { detector: "0 */6 * * *", executor: "0 3 * * 0" },
  cooldownDays: 7,
  dryRunDefault: true,
  allowedEcosystems: ["npm"],
  registries: { npm: "https://registry.npmjs.org" },
};

async function createFixture(): Promise<string> {
  const directory = await mkdtemp(join(tmpdir(), "qodex-bot-detector-"));
  await writeFile(
    join(directory, "package.json"),
    JSON.stringify({ name: "fixture", version: "1.0.0" }),
  );
  await writeFile(
    join(directory, "package-lock.json"),
    JSON.stringify({
      name: "fixture",
      version: "1.0.0",
      lockfileVersion: 3,
      packages: {
        "": { name: "fixture", version: "1.0.0" },
        "node_modules/example-package": { version: "1.0.0" },
      },
    }),
  );
  return directory;
}

function mockRegistryVersions(): void {
  vi.spyOn(NpmRegistryClient.prototype, "getPackageMetadata").mockResolvedValue({
    name: "example-package",
    "dist-tags": { latest: "1.0.1" },
    versions: { "1.0.0": {}, "1.0.1": {} },
    time: {},
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Detector", () => {
  it("uses registry metadata and preserves the dependency ecosystem", async () => {
    const workingDirectory = await createFixture();
    mockRegistryVersions();

    try {
      const detector = new Detector({
        config,
        workingDirectory,
        githubToken: "",
        cooldownStorePath: join(workingDirectory, "cooldowns.json"),
      });

      const result = await detector.run();

      expect(result.updates).toHaveLength(1);
      expect(result.updates[0]).toMatchObject({
        packageIdentity: {
          name: "example-package",
          version: "1.0.1",
          ecosystem: "npm",
        },
        currentVersion: "1.0.0",
        latestVersion: "1.0.1",
        repository: ".",
        registrySource: "npmjs",
      });
    } finally {
      await rm(workingDirectory, { recursive: true, force: true });
    }
  });

  it("skips packages whose repository cooldown has not expired", async () => {
    const workingDirectory = await createFixture();
    const cooldownStorePath = join(workingDirectory, "cooldowns.json");
    const cooldown: DetectorUpdate = {
      packageIdentity: {
        name: "example-package",
        version: "1.0.1",
        ecosystem: "npm",
      },
      currentVersion: "1.0.0",
      latestVersion: "1.0.1",
      updateType: "patch",
      repository: ".",
      registrySource: "npmjs",
    };
    mockRegistryVersions();
    await writeFile(
      cooldownStorePath,
      JSON.stringify([
        {
          packageName: cooldown.packageIdentity.name,
          repository: ".",
          lastUpdate: new Date().toISOString(),
          version: cooldown.latestVersion,
          nextEligibleDate: new Date(Date.now() + 60_000).toISOString(),
        },
      ]),
    );

    try {
      const detector = new Detector({
        config,
        workingDirectory,
        githubToken: "",
        cooldownStorePath,
      });

      const result = await detector.run();

      expect(result.updates).toHaveLength(0);
    } finally {
      await rm(workingDirectory, { recursive: true, force: true });
    }
  });
});
