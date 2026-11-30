// Qodex Plugin & Adapter SDK - Adapter Contracts
// Adapter interfaces for extending Qodex functionality

import type {
  AnalysisResult,
  DependencyRecord,
  PackageIdentity,
  UpdatePlan,
  UpdateResult,
} from "@qodex/domain";
import type { ExtensionCapability, ExtensionCategory } from "./manifest";

// ============================================================================
// Adapter Context
// ============================================================================

import type { ResourceLimits, Semaphore } from "@qodex/common";
import type { PluginPermissions } from "./manifest";

export interface AdapterContext {
  workspaceRoot: string;
  config: Record<string, unknown>;
  logger: AdapterLogger;
  cache: AdapterCache;
  secrets: AdapterSecrets;
  diagnostics: AdapterDiagnostics;
  permissions: PluginPermissions;
  resourceLimits: ResourceLimits;
  semaphore: Semaphore;
}

export interface AdapterLogger {
  debug(message: string, meta?: Record<string, unknown>): void;
  info(message: string, meta?: Record<string, unknown>): void;
  warn(message: string, meta?: Record<string, unknown>): void;
  error(message: string, meta?: Record<string, unknown>): void;
}

export interface AdapterCache {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T, ttlMs?: number): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

export interface AdapterSecrets {
  get(key: string): Promise<string | undefined>;
  has(key: string): Promise<boolean>;
}

export interface AdapterDiagnostics {
  startOperation(name: string): AdapterOperationTracker;
  recordMetric(name: string, value: number, tags?: Record<string, string>): void;
  emitEvent(name: string, data: Record<string, unknown>): void;
}

export interface AdapterOperationTracker {
  end(success: boolean, error?: Error): void;
  addMetadata(key: string, value: unknown): void;
}

// ============================================================================
// Base Adapter Interface
// ============================================================================

export interface Adapter {
  readonly manifest: AdapterManifest;
  initialize(context: AdapterContext): Promise<void>;
  shutdown(): Promise<void>;
  healthCheck(): Promise<AdapterHealth>;
}

export interface AdapterManifest {
  name: string;
  version: string;
  category: ExtensionCategory;
  capabilities: ExtensionCapability[];
  configSchema?: Record<string, unknown>;
}

export interface AdapterHealth {
  healthy: boolean;
  message?: string;
  details?: Record<string, unknown>;
}

// ============================================================================
// Package Registry Adapter
// ============================================================================

export interface PackageRegistryAdapter extends Adapter {
  readonly manifest: AdapterManifest & { category: "package-registry" };

  discoverPackages(query: PackageDiscoveryQuery): Promise<PackageDiscoveryResult>;
  getPackageVersions(identity: PackageIdentity): Promise<string[]>;
  getPackageMetadata(identity: PackageIdentity, version: string): Promise<PackageMetadata | null>;
  getDependencyManifest(
    identity: PackageIdentity,
    version: string,
  ): Promise<DependencyManifest | null>;
  searchPackages(query: PackageSearchQuery): Promise<PackageSearchResult>;
}

export interface PackageDiscoveryQuery {
  ecosystems?: string[];
  registries?: string[];
  namespaces?: string[];
  names?: string[];
  limit?: number;
  cursor?: string;
}

export interface PackageDiscoveryResult {
  packages: PackageIdentity[];
  nextCursor?: string;
  totalCount?: number;
}

export interface PackageSearchQuery {
  text: string;
  ecosystems?: string[];
  limit?: number;
}

export interface PackageSearchResult {
  packages: Array<PackageIdentity & { score: number; description?: string }>;
}

export interface PackageMetadata {
  identity: PackageIdentity;
  version: string;
  description?: string;
  homepage?: string;
  repository?: string;
  license?: string;
  keywords?: string[];
  publishedAt?: string;
  deprecated?: boolean;
  dependencies?: PackageDependency[];
}

export interface PackageDependency {
  name: string;
  versionRange: string;
  type: "runtime" | "development" | "peer" | "optional";
}

export interface DependencyManifest {
  name: string;
  version: string;
  dependencies: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

// ============================================================================
// Package Manager Adapter
// ============================================================================

export interface PackageManagerAdapter extends Adapter {
  readonly manifest: AdapterManifest & { category: "package-manager" };

  detectLockfiles(rootPath: string): Promise<LockfileDetectionResult>;
  parseLockfile(path: string): Promise<ParsedLockfile>;
  generateLockfile(
    dependencies: DependencyRecord[],
    options: LockfileGenerationOptions,
  ): Promise<string>;
  install(dependencies: DependencyRecord[], options: InstallOptions): Promise<InstallResult>;
  update(plan: UpdatePlan): Promise<UpdateResult>;
  validateLockfile(path: string): Promise<LockfileValidationResult>;
}

export interface LockfileDetectionResult {
  lockfiles: Array<{
    path: string;
    type: string;
    packageManager: string;
  }>;
}

export interface ParsedLockfile {
  path: string;
  packageManager: string;
  dependencies: DependencyRecord[];
  metadata: Record<string, unknown>;
}

export interface LockfileGenerationOptions {
  format: "npm" | "pnpm" | "yarn" | "bun";
  includeDev: boolean;
  includeOptional: boolean;
  workspaceRoot: string;
}

export interface InstallOptions {
  workspaceRoot: string;
  dryRun?: boolean;
  production?: boolean;
  frozenLockfile?: boolean;
}

export interface InstallResult {
  success: boolean;
  installedPackages: string[];
  errors: string[];
  lockfileUpdated: boolean;
}

export interface LockfileValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// ============================================================================
// Programming Language Adapter
// ============================================================================

export interface LanguageAdapter extends Adapter {
  readonly manifest: AdapterManifest & { category: "programming-language" };

  detectProject(rootPath: string): Promise<LanguageDetectionResult>;
  parseManifest(path: string): Promise<LanguageManifest>;
  analyzeDependencies(manifest: LanguageManifest): Promise<DependencyRecord[]>;
  getSupportedVersionRanges(): string[];
  validateConfiguration(config: LanguageConfig): Promise<ConfigValidationResult>;
}

export interface LanguageDetectionResult {
  detected: boolean;
  language: string;
  version?: string;
  manifests: string[];
  confidence: number;
}

export interface LanguageManifest {
  path: string;
  name: string;
  version: string;
  dependencies: Record<string, string>;
  devDependencies?: Record<string, string>;
  metadata: Record<string, unknown>;
}

export interface LanguageConfig {
  version?: string;
  target?: string;
  features?: string[];
}

export interface ConfigValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

// ============================================================================
// Security Intelligence Adapter
// ============================================================================

export interface SecurityIntelligenceAdapter extends Adapter {
  readonly manifest: AdapterManifest & { category: "security-intelligence" };

  checkVulnerabilities(packages: PackageIdentity[]): Promise<VulnerabilityCheckResult>;
  getAdvisory(id: string): Promise<SecurityAdvisory | null>;
  getMaliciousPackages(ecosystem?: string): Promise<MaliciousPackage[]>;
  checkLicenseCompliance(packages: PackageIdentity[]): Promise<LicenseCheckResult>;
}

export interface VulnerabilityCheckResult {
  vulnerabilities: Vulnerability[];
  scannedAt: string;
  sources: string[];
}

export interface Vulnerability {
  id: string;
  summary: string;
  severity: "critical" | "high" | "medium" | "low";
  cvssScore?: number;
  affectedPackages: Array<{
    identity: PackageIdentity;
    versions: string[];
    fixedVersions?: string[];
  }>;
  references: string[];
  publishedAt: string;
  modifiedAt?: string;
}

export interface SecurityAdvisory {
  id: string;
  summary: string;
  details: string;
  severity: "critical" | "high" | "medium" | "low";
  affectedPackages: PackageIdentity[];
  fixedVersions: string[];
  references: string[];
}

export interface MaliciousPackage {
  identity: PackageIdentity;
  reason: string;
  detectedAt: string;
  source: string;
}

export interface LicenseCheckResult {
  compliant: boolean;
  packages: Array<{
    identity: PackageIdentity;
    license: string;
    compliant: boolean;
    issues: string[];
  }>;
}

// ============================================================================
// CI System Adapter
// ============================================================================

export interface CiSystemAdapter extends Adapter {
  readonly manifest: AdapterManifest & { category: "ci-system" };

  getBuildHistory(query: CiBuildQuery): Promise<CiBuildHistoryResult>;
  getBuildLogs(buildId: string): Promise<CiBuildLogsResult>;
  detectRegressions(query: CiRegressionQuery): Promise<CiRegressionResult>;
  triggerBuild(params: CiTriggerParams): Promise<CiTriggerResult>;
}

export interface CiBuildQuery {
  repository: string;
  branch?: string;
  since?: string;
  until?: string;
  limit?: number;
  status?: ("success" | "failure" | "running" | "cancelled")[];
}

export interface CiBuildHistoryResult {
  builds: CiBuild[];
  nextCursor?: string;
}

export interface CiBuild {
  id: string;
  number: number;
  status: "success" | "failure" | "running" | "cancelled";
  branch: string;
  commit: string;
  startedAt: string;
  finishedAt?: string;
  url: string;
  workflowName?: string;
  jobName?: string;
}

export interface CiBuildLogsResult {
  logs: string;
  truncated: boolean;
}

export interface CiRegressionQuery {
  baseBuildId: string;
  headBuildId: string;
  repository: string;
}

export interface CiRegressionResult {
  regressions: CiRegression[];
  flakyTests: CiFlakyTest[];
}

export interface CiRegression {
  testName: string;
  classification: "confirmed" | "likely" | "possible";
  baseDuration: number;
  headDuration: number;
  diff: number;
  evidence: string[];
}

export interface CiFlakyTest {
  testName: string;
  failureRate: number;
  recentFailures: number;
}

export interface CiTriggerParams {
  repository: string;
  branch: string;
  commit: string;
  workflow?: string;
  inputs?: Record<string, string>;
}

export interface CiTriggerResult {
  triggered: boolean;
  buildId?: string;
  url?: string;
  error?: string;
}

// ============================================================================
// Custom Policy Adapter
// ============================================================================

export interface PolicyAdapter extends Adapter {
  readonly manifest: AdapterManifest & { category: "custom-policy" };

  evaluate(input: PolicyEvaluationInput): Promise<PolicyEvaluationResult>;
  validatePolicy(policy: PolicyDefinition): Promise<PolicyValidationResult>;
  getPolicySchema(): PolicySchema;
}

export interface PolicyEvaluationInput {
  analysisResult: AnalysisResult;
  repositorySnapshot: {
    path: string;
    commit?: string;
    branch?: string;
  };
  configuration: Record<string, unknown>;
}

export interface PolicyEvaluationResult {
  decision: "PASS" | "WARN" | "REVIEW_REQUIRED" | "BLOCK" | "INSUFFICIENT_DATA";
  reasonCodes: string[];
  findingIds: string[];
  policyIds: string[];
  details: Record<string, unknown>;
}

export interface PolicyDefinition {
  id: string;
  name: string;
  version: string;
  description: string;
  rules: PolicyRule[];
  metadata: Record<string, unknown>;
}

export interface PolicyRule {
  id: string;
  name: string;
  condition: string;
  action: "PASS" | "WARN" | "REVIEW_REQUIRED" | "BLOCK";
  severity: "info" | "low" | "moderate" | "high" | "critical";
}

export interface PolicyValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
}

export interface PolicySchema {
  $schema: string;
  type: "object";
  properties: Record<string, unknown>;
  required: string[];
}

// ============================================================================
// Report Exporter Adapter
// ============================================================================

export interface ReportExporterAdapter extends Adapter {
  readonly manifest: AdapterManifest & { category: "report-exporter" };

  export(report: ExportableReport, options: ExportOptions): Promise<ExportResult>;
  getSupportedFormats(): ExportFormat[];
  validateOptions(options: ExportOptions): Promise<ConfigValidationResult>;
}

export interface ExportableReport {
  type: "analysis" | "security" | "dependency" | "ci" | "review" | "policy";
  data: AnalysisResult;
  generatedAt: string;
  format: "json" | "html" | "markdown" | "sarif" | "cyclonedx" | "spdx";
}

export interface ExportOptions {
  format: string;
  outputPath?: string;
  includeMetadata?: boolean;
  customTemplate?: string;
  filters?: Record<string, unknown>;
}

export interface ExportResult {
  success: boolean;
  outputPath?: string;
  content?: string;
  size?: number;
  error?: string;
}

export type ExportFormat = "json" | "html" | "markdown" | "sarif" | "cyclonedx" | "spdx" | "custom";

// ============================================================================
// Adapter Factory
// ============================================================================

export interface AdapterFactory<T extends Adapter = Adapter> {
  create(config: Record<string, unknown>, context: AdapterContext): Promise<T>;
  validateConfig(config: Record<string, unknown>): Promise<ConfigValidationResult>;
  getManifest(): AdapterManifest;
}

export type AdapterConstructor<T extends Adapter = Adapter> = new (
  config: Record<string, unknown>,
  context: AdapterContext,
) => Promise<T>;

// ============================================================================
// Type Guards
// ============================================================================

export function isPackageRegistryAdapter(adapter: Adapter): adapter is PackageRegistryAdapter {
  return adapter.manifest.category === "package-registry";
}

export function isPackageManagerAdapter(adapter: Adapter): adapter is PackageManagerAdapter {
  return adapter.manifest.category === "package-manager";
}

export function isLanguageAdapter(adapter: Adapter): adapter is LanguageAdapter {
  return adapter.manifest.category === "programming-language";
}

export function isSecurityIntelligenceAdapter(
  adapter: Adapter,
): adapter is SecurityIntelligenceAdapter {
  return adapter.manifest.category === "security-intelligence";
}

export function isCiSystemAdapter(adapter: Adapter): adapter is CiSystemAdapter {
  return adapter.manifest.category === "ci-system";
}

export function isPolicyAdapter(adapter: Adapter): adapter is PolicyAdapter {
  return adapter.manifest.category === "custom-policy";
}

export function isReportExporterAdapter(adapter: Adapter): adapter is ReportExporterAdapter {
  return adapter.manifest.category === "report-exporter";
}
