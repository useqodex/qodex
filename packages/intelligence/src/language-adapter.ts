import type { Language, LanguageAdapter } from "./contracts";

export function createLanguageAdapterRegistry(): Map<Language, LanguageAdapter> {
  return new Map();
}

export function registerLanguageAdapter(
  registry: Map<Language, LanguageAdapter>,
  adapter: LanguageAdapter,
): void {
  registry.set(adapter.language, adapter);
}

export function getLanguageAdapter(
  registry: Map<Language, LanguageAdapter>,
  language: Language,
): LanguageAdapter | undefined {
  return registry.get(language);
}

export function detectLanguageFromPath(
  filePath: string,
  registry: Map<Language, LanguageAdapter>,
): Language {
  const _ext = filePath.split(".").pop()?.toLowerCase() || "";
  for (const [, adapter] of registry) {
    if (adapter.classifyFile(filePath) !== "unknown") return adapter.language;
  }
  return "unknown";
}

export function getSupportedLanguages(registry: Map<Language, LanguageAdapter>): Language[] {
  return Array.from(registry.keys());
}

export { defaultCodeIntelligenceConfig } from "./contracts";
