import { readFile } from "node:fs/promises";
import path from "node:path";
import type { Diagnostics } from "@qodex/common/diagnostics";
import {
  analyzeDependencyReachability,
  type DependencyReachabilityFinding,
} from "@qodex/intelligence";
import { ExitCode } from "../exit-codes.js";
import type { OutputFormat } from "../output.js";
import { formatJson } from "../output.js";

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringProperty(record: Record<string, unknown>, key: string): string | undefined {
  const value = record[key];
  return typeof value === "string" ? value : undefined;
}

function parseFindings(value: unknown): DependencyReachabilityFinding[] {
  const report = asRecord(value);
  const rawFindings = Array.isArray(value) ? value : report?.findings;
  if (!Array.isArray(rawFindings)) {
    throw new Error("Findings file must contain an array or an object with a findings array.");
  }

  return rawFindings.map((value, index) => {
    const finding = asRecord(value);
    if (!finding) {
      throw new Error(`Finding ${index + 1} must be an object.`);
    }

    const packageIdentity = asRecord(finding.packageIdentity);
    const packageName =
      stringProperty(finding, "packageName") ??
      stringProperty(packageIdentity ?? {}, "name") ??
      stringProperty(finding, "name");
    if (!packageName?.trim()) {
      throw new Error(`Finding ${index + 1} does not include a package name.`);
    }

    const target: DependencyReachabilityFinding = {
      packageName,
      packageIdentity: { name: packageName },
    };
    const version = stringProperty(finding, "version");
    const advisory = stringProperty(finding, "advisory");
    const cve = stringProperty(finding, "cve") ?? stringProperty(finding, "CVE");
    if (version !== undefined) target.version = version;
    if (advisory !== undefined) target.advisory = advisory;
    if (cve !== undefined) target.cve = cve;

    if (finding.evidence !== undefined) {
      if (!Array.isArray(finding.evidence)) {
        throw new Error(`Finding ${index + 1} evidence must be an array.`);
      }
      target.evidence = finding.evidence.map((entry, evidenceIndex) => {
        const evidence = asRecord(entry);
        if (!evidence) {
          throw new Error(`Finding ${index + 1} evidence ${evidenceIndex + 1} must be an object.`);
        }
        const parsedEvidence: NonNullable<DependencyReachabilityFinding["evidence"]>[number] = {};
        const source = stringProperty(evidence, "source");
        const sourceReference = stringProperty(evidence, "sourceReference");
        const metadata = asRecord(evidence.metadata);
        if (source !== undefined) parsedEvidence.source = source;
        if (sourceReference !== undefined) parsedEvidence.sourceReference = sourceReference;
        if (metadata !== undefined) parsedEvidence.metadata = metadata;
        return parsedEvidence;
      });
    }
    return target;
  });
}

export async function cmdReachability(
  args: string[],
  format: OutputFormat | undefined,
  diagnostics: Diagnostics,
): Promise<{ exitCode: ExitCode; output?: string }> {
  let findingsPath: string | undefined;
  let workspaceRoot = process.cwd();
  const entrypoints: string[] = [];

  for (let index = 0; index < args.length; index++) {
    const argument = args[index];
    if (argument === "--findings" || argument === "--workspace" || argument === "--entrypoint") {
      const value = args[index + 1];
      if (!value || value.startsWith("--")) {
        return {
          exitCode: ExitCode.Misuse,
          output: `Missing value for ${argument}.`,
        };
      }
      if (argument === "--findings") {
        if (findingsPath) {
          return { exitCode: ExitCode.Misuse, output: "Specify --findings only once." };
        }
        findingsPath = value;
      } else if (argument === "--workspace") {
        workspaceRoot = path.resolve(value);
      } else {
        entrypoints.push(value);
      }
      index++;
      continue;
    }
    return {
      exitCode: ExitCode.Misuse,
      output: `Unknown reachability option: ${argument}`,
    };
  }

  if (!findingsPath) {
    return {
      exitCode: ExitCode.Misuse,
      output:
        "Usage: qodex reachability --findings <file> [--workspace <path>] [--entrypoint <path>]",
    };
  }

  try {
    const findingsContent = await readFile(path.resolve(findingsPath), "utf8");
    const findings = parseFindings(JSON.parse(findingsContent));
    if (findings.length === 0) {
      return { exitCode: ExitCode.Success, output: formatJson([]) };
    }

    const results = await analyzeDependencyReachability({
      workspaceRoot,
      findings,
      ...(entrypoints.length > 0 ? { entrypoints } : {}),
    });
    const output =
      format === "markdown"
        ? results
            .map(
              (result) =>
                `## ${result.packageName}\n\nReachable: ${result.reachable ? "yes" : "no"}\n\n${
                  result.callSites
                    .map((site) => `- ${site.location} imports \`${site.importPath}\``)
                    .join("\n") || "No reachable call sites found."
                }`,
            )
            .join("\n\n")
        : formatJson(results);
    return { exitCode: ExitCode.Success, output };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    diagnostics.error("dependency reachability analysis failed", {
      operation: "reachability",
      cause: error instanceof Error ? error : new Error(message),
    });
    return { exitCode: ExitCode.ValidationError, output: `reachability failed: ${message}` };
  }
}
