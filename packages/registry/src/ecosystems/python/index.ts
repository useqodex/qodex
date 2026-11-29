// PYTHON Ecosystem Support (PyPI)
// Manifest parsing, lockfile parsing, registry client, and discovery

export {
  discoverPythonDependencies,
  type PythonDiscoveryOptions,
  type PythonDiscoveryResult,
} from "./discovery.js";

export {
  discoverPythonLockfile,
  type ParsedPythonLockfile,
  type PythonLockfileParseError,
  parsePdmLockfile,
  parsePoetryLockfile,
  parseRequirementsTxt,
  pythonLockfileToDependencyRecords,
} from "./lockfile.js";
export {
  discoverPythonManifests,
  type ParsedPythonManifest,
  type PythonManifestParseError,
  parsePyprojectToml,
  parseRequirementsTxtAsManifest,
  parseSetupCfg,
  parseSetupPy,
  pythonManifestToDependencyRecords,
} from "./manifest.js";
export { PyPiRegistryClient } from "./registry.js";
