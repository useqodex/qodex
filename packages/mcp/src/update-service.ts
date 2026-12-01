import { computeObjectHash } from "@qodex/common/hash";
import type { DependencyRecord, RepositorySnapshot, UpdatePlan, UpdateResult } from "@qodex/domain";
import { discoverDependencies, NpmRegistryClient } from "@qodex/registry";
import {
  defaultStrategyConfig,
  executeUpdatePlan,
  filterCandidates,
  generateUpdatePlan,
  resolveTargetVersion,
} from "@qodex/updates";

export interface PlanUpdateOptions {
  rootPath: string;
  strategy?: "patch" | "minor" | "major" | "latest" | undefined;
  exclude?: string[] | undefined;
  includeDev?: boolean | undefined;
}

function getVersion(record: DependencyRecord): string | undefined {
  return record.resolvedVersion ?? record.currentVersion ?? record.requestedRange;
}

export async function createUpdatePlan(options: PlanUpdateOptions): Promise<UpdatePlan> {
  const discovery = discoverDependencies({ startPath: options.rootPath });
  const client = new NpmRegistryClient();
  const candidates = await Promise.all(
    discovery.records
      .filter((record) => record.dependencyType === "direct")
      .filter((record) => !options.exclude?.includes(record.identity.name))
      .filter((record) => options.includeDev !== false || record.dependencyType !== "development")
      .map(async (record) => {
        const metadata = await client.getPackageMetadata(record.identity.name);
        if (!metadata) return null;
        const versions = Object.keys(metadata.versions).sort();
        const currentVersion = getVersion(record);
        const targetVersion = resolveTargetVersion(
          currentVersion || "",
          versions,
          options.strategy || "latest",
        );
        if (!targetVersion || targetVersion === currentVersion) return null;
        return {
          packageIdentity: record.identity,
          currentVersion: currentVersion || "",
          targetVersion,
          updateType: "patch" as const,
          releaseChannel: "stable" as const,
          registrySource: "npm",
          releaseMetadata: {
            version: targetVersion,
            deprecated: false,
            deprecationDate: undefined,
          },
          eligibility: "eligible" as const,
          exclusionReasons: [],
        };
      }),
  );

  const validCandidates = candidates.filter(
    (candidate): candidate is NonNullable<typeof candidate> => candidate !== null,
  );
  const config = defaultStrategyConfig();
  config.strategy = options.strategy || "latest";
  config.excludePackages = options.exclude || [];
  const filtered = filterCandidates(validCandidates, config);
  const snapshot: RepositorySnapshot = {
    path: options.rootPath,
    digest: computeObjectHash({ path: options.rootPath }),
    capturedAt: new Date().toISOString(),
  };

  return generateUpdatePlan(filtered, snapshot, "0.1.0", undefined);
}

export async function executeApprovedUpdatePlan(
  rootPath: string,
  plan: UpdatePlan,
): Promise<UpdateResult> {
  return executeUpdatePlan(plan, {
    workingDirectory: rootPath,
    dryRun: false,
  });
}
