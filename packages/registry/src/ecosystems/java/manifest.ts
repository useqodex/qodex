import * as fs from "node:fs";
import * as path from "node:path";
import type { DependencyRecord, DependencyType, PackageIdentity } from "@qodex/domain";

export interface JavaManifestParseError {
  file: string;
  message: string;
}

export interface ParsedJavaManifest {
  file: string;
  groupId: string | undefined;
  artifactId: string | undefined;
  version: string | undefined;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  optionalDependencies: Record<string, string>;
  errors: JavaManifestParseError[];
}

/**
 * Discovers Java manifest files (pom.xml, build.gradle, build.gradle.kts).
 */
export function discoverJavaManifests(rootPath: string): ParsedJavaManifest[] {
  const manifests: ParsedJavaManifest[] = [];

  // Parse root pom.xml
  const pomPath = path.join(rootPath, "pom.xml");
  if (fs.existsSync(pomPath)) {
    const parsed = parsePomXml(pomPath);
    if (parsed) manifests.push(parsed);
  }

  // Parse root build.gradle
  const gradlePath = path.join(rootPath, "build.gradle");
  if (fs.existsSync(gradlePath)) {
    const parsed = parseBuildGradle(gradlePath);
    if (parsed) manifests.push(parsed);
  }

  // Parse root build.gradle.kts
  const gradleKtsPath = path.join(rootPath, "build.gradle.kts");
  if (fs.existsSync(gradleKtsPath)) {
    const parsed = parseBuildGradleKts(gradleKtsPath);
    if (parsed) manifests.push(parsed);
  }

  // Look for sub-modules with their own build files
  try {
    const entries = fs.readdirSync(rootPath, { withFileTypes: true });
    for (const entry of entries) {
      if (
        entry.isDirectory() &&
        !entry.name.startsWith(".") &&
        entry.name !== "target" &&
        entry.name !== "build"
      ) {
        const subPath = path.join(rootPath, entry.name);

        // Check for pom.xml
        const subPom = path.join(subPath, "pom.xml");
        if (fs.existsSync(subPom)) {
          const parsed = parsePomXml(subPom);
          if (parsed) manifests.push(parsed);
        }

        // Check for build.gradle
        const subGradle = path.join(subPath, "build.gradle");
        if (fs.existsSync(subGradle)) {
          const parsed = parseBuildGradle(subGradle);
          if (parsed) manifests.push(parsed);
        }

        // Check for build.gradle.kts
        const subGradleKts = path.join(subPath, "build.gradle.kts");
        if (fs.existsSync(subGradleKts)) {
          const parsed = parseBuildGradleKts(subGradleKts);
          if (parsed) manifests.push(parsed);
        }
      }
    }
  } catch {
    // Ignore errors
  }

  return manifests;
}

/**
 * Parses Maven pom.xml (XML format).
 */
export function parsePomXml(filePath: string): ParsedJavaManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: JavaManifestParseError[] = [];
  const packages: Record<string, string> = {};
  let groupId: string | undefined;
  let artifactId: string | undefined;
  let version: string | undefined;

  try {
    // Simple XML parsing for dependencies
    // Extract project info
    const groupIdMatch = raw.match(/<groupId>([^<]+)<\/groupId>/);
    const artifactIdMatch = raw.match(/<artifactId>([^<]+)<\/artifactId>/);
    const versionMatch = raw.match(/<version>([^<]+)<\/version>/);

    groupId = groupIdMatch ? groupIdMatch[1] : undefined;
    artifactId = artifactIdMatch ? artifactIdMatch[1] : undefined;
    version = versionMatch ? versionMatch[1] : undefined;

    // Extract dependencies
    const depMatches = raw.matchAll(/<dependency>([\s\S]*?)<\/dependency>/g);
    for (const match of depMatches) {
      const depXml = match[1];
      if (!depXml) continue;

      const depGroupIdMatch = depXml.match(/<groupId>([^<]+)<\/groupId>/);
      const depArtifactIdMatch = depXml.match(/<artifactId>([^<]+)<\/artifactId>/);
      const depVersionMatch = depXml.match(/<version>([^<]+)<\/version>/);
      const scopeMatch = depXml.match(/<scope>([^<]+)<\/scope>/);

      if (depGroupIdMatch && depArtifactIdMatch && depVersionMatch) {
        const name = `${depGroupIdMatch[1]}:${depArtifactIdMatch[1]}`;
        const depVersion = depVersionMatch[1];
        const scope = scopeMatch ? scopeMatch[1] : "compile";

        // Treat test scope as dev dependency
        if (scope === "test") {
          // We'll handle dev dependencies separately if needed
        }
        if (depVersion) packages[name] = depVersion;
      }
    }
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid XML",
    });
  }

  return {
    file: filePath,
    groupId,
    artifactId,
    version,
    dependencies: packages,
    devDependencies: {},
    optionalDependencies: {},
    errors,
  };
}

/**
 * Parses Gradle build.gradle (Groovy DSL).
 */
export function parseBuildGradle(filePath: string): ParsedJavaManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: JavaManifestParseError[] = [];
  const packages: Record<string, string> = {};

  try {
    // Simple regex-based parsing for dependencies block
    // dependencies { implementation 'group:artifact:version' }
    const depMatches = raw.matchAll(/dependencies\s*\{([\s\S]*?)\}/g);
    for (const match of depMatches) {
      const depBlock = match[1];
      if (!depBlock) continue;

      // Match: configuration 'group:artifact:version'
      const depLineMatches = depBlock.matchAll(/(\w+)\s+['"]([^:'"]+):([^:'"]+):([^:'"]+)['"]/g);
      for (const lineMatch of depLineMatches) {
        const configuration = lineMatch[1]; // implementation, api, testImplementation, etc.
        const group = lineMatch[2];
        const artifact = lineMatch[3];
        const ver = lineMatch[4];
        if (!configuration || !group || !artifact || !ver) continue;

        const name = `${group}:${artifact}`;

        if (
          configuration.includes("test") ||
          configuration === "testCompile" ||
          configuration === "testImplementation"
        ) {
          // dev dependency
        }
        packages[name] = ver;
      }
    }
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid Gradle file",
    });
  }

  return {
    file: filePath,
    groupId: undefined,
    artifactId: undefined,
    version: undefined,
    dependencies: packages,
    devDependencies: {},
    optionalDependencies: {},
    errors,
  };
}

/**
 * Parses Gradle build.gradle.kts (Kotlin DSL).
 */
export function parseBuildGradleKts(filePath: string): ParsedJavaManifest | undefined {
  let raw: string;
  try {
    raw = fs.readFileSync(filePath, "utf8");
  } catch {
    return undefined;
  }

  const errors: JavaManifestParseError[] = [];
  const packages: Record<string, string> = {};

  try {
    // Similar to Groovy DSL but with Kotlin syntax
    // dependencies { implementation("group:artifact:version") }
    const depMatches = raw.matchAll(/dependencies\s*\{([\s\S]*?)\}/g);
    for (const match of depMatches) {
      const depBlock = match[1];
      if (!depBlock) continue;

      // Match: configuration("group:artifact:version")
      const depLineMatches = depBlock.matchAll(
        /(\w+)\s*\(\s*['"]([^:'"]+):([^:'"]+):([^:'"]+)['"]\s*\)/g,
      );
      for (const lineMatch of depLineMatches) {
        const configuration = lineMatch[1];
        const group = lineMatch[2];
        const artifact = lineMatch[3];
        const ver = lineMatch[4];
        if (!configuration || !group || !artifact || !ver) continue;

        const name = `${group}:${artifact}`;
        packages[name] = ver;
      }
    }
  } catch (error) {
    errors.push({
      file: filePath,
      message: error instanceof Error ? error.message : "Invalid Gradle Kotlin file",
    });
  }

  return {
    file: filePath,
    groupId: undefined,
    artifactId: undefined,
    version: undefined,
    dependencies: packages,
    devDependencies: {},
    optionalDependencies: {},
    errors,
  };
}

/**
 * Converts a parsed Java manifest into DependencyRecord entries.
 */
export function javaManifestToDependencyRecords(
  parsed: ParsedJavaManifest,
  sourceManifest: string,
): { records: DependencyRecord[]; errors: string[] } {
  const records: DependencyRecord[] = [];
  const errors: string[] = [];

  if (parsed.errors.length > 0) {
    errors.push(...parsed.errors.map((e) => `${parsed.file}: ${e.message}`));
  }

  const addRecords = (
    deps: Record<string, string>,
    dependencyType: DependencyType,
    direct: boolean,
  ): void => {
    for (const [name, requestedRange] of Object.entries(deps)) {
      const identity: PackageIdentity = {
        ecosystem: "maven",
        registry: "https://repo1.maven.org/maven2",
        namespace: undefined,
        name,
        source: "manifest",
        canonicalId: `maven:${name}`,
      };
      records.push({
        identity,
        currentVersion: undefined,
        requestedRange,
        resolvedVersion: undefined,
        dependencyType,
        direct,
        workspace: false,
        sourceManifest,
        sourceLockfile: undefined,
      });
    }
  };

  addRecords(parsed.dependencies, "direct", true);
  addRecords(parsed.devDependencies, "development", true);
  addRecords(parsed.optionalDependencies, "optional", true);

  return { records, errors };
}
