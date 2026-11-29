// RUST Ecosystem Support (Cargo/crates.io)
// Manifest parsing, lockfile parsing, registry client, and discovery

export {
  discoverRustDependencies,
  type RustDiscoveryOptions,
  type RustDiscoveryResult,
} from "./discovery.js";

export {
  discoverRustLockfile,
  type ParsedRustLockfile,
  parseCargoLockfile,
  type RustLockfileParseError,
  rustLockfileToDependencyRecords,
} from "./lockfile.js";
export {
  discoverRustManifests,
  type ParsedRustManifest,
  parseCargoToml,
  type RustManifestParseError,
  rustManifestToDependencyRecords,
} from "./manifest.js";
export { CargoRegistryClient } from "./registry.js";
