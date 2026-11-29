// JAVA Ecosystem Support (Maven/Gradle)
// Manifest parsing, lockfile parsing, registry client, and discovery

export {
  discoverJavaDependencies,
  type JavaDiscoveryOptions,
  type JavaDiscoveryResult,
} from "./discovery.js";

export {
  discoverJavaLockfile,
  type JavaLockfileParseError,
  javaLockfileToDependencyRecords,
  type ParsedJavaLockfile,
  parseGradleLockfile,
} from "./lockfile.js";
export {
  discoverJavaManifests,
  type JavaManifestParseError,
  javaManifestToDependencyRecords,
  type ParsedJavaManifest,
  parseBuildGradle,
  parseBuildGradleKts,
  parsePomXml,
} from "./manifest.js";
export { MavenRegistryClient } from "./registry.js";
