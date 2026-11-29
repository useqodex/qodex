// GO Ecosystem Support (Go Modules)
// Manifest parsing, lockfile parsing, registry client, and discovery

export {
  discoverGoDependencies,
  type GoDiscoveryOptions,
  type GoDiscoveryResult,
} from "./discovery.js";

export {
  discoverGoLockfile,
  type GoLockfileParseError,
  goLockfileToDependencyRecords,
  type ParsedGoLockfile,
  parseGoSum,
} from "./lockfile.js";
export {
  discoverGoManifests,
  type GoManifestParseError,
  goManifestToDependencyRecords,
  type ParsedGoManifest,
  parseGoMod,
} from "./manifest.js";
export { GoRegistryClient } from "./registry.js";
