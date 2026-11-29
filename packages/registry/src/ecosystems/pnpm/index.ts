// PNPM Ecosystem Support
// Manifest parsing, lockfile parsing, registry client, and discovery

export {
  discoverPnpmDependencies,
  type PnpmDiscoveryOptions,
  type PnpmDiscoveryResult,
} from "./discovery.js";

export {
  discoverPnpmLockfile,
  type ParsedPnpmLockfile,
  type PnpmLockfileParseError,
  parsePnpmLockfile,
  pnpmLockfileToDependencyRecords,
} from "./lockfile.js";
export {
  discoverPnpmManifests,
  type ParsedPnpmManifest,
  type PnpmManifestParseError,
  parsePnpmManifest,
  pnpmManifestToDependencyRecords,
} from "./manifest.js";
export { PnpmRegistryClient } from "./registry.js";
