import type { CustomProvider, EnvEntry } from "../types";

export function envRecordToEntries(env: Record<string, string>): EnvEntry[] {
  return Object.entries(env).map(([key, value]) => ({ key, value }));
}

export function envEntriesToRecord(entries: EnvEntry[]): Record<string, string> {
  const env: Record<string, string> = {};
  for (const entry of entries) {
    const key = entry.key.trim();
    const value = entry.value.trim();
    if (key && value) env[key] = value;
  }
  return env;
}

/** Clear a default model that belonged to a custom provider/model removed in the pending draft save. */
export function clearDanglingDefaultModel(
  previousDefault: string | null,
  previousProviders: CustomProvider[],
  nextProviders: CustomProvider[],
): { defaultModel: string | null; cleared: boolean } {
  if (!previousDefault) return { defaultModel: previousDefault, cleared: false };
  const slash = previousDefault.indexOf("/");
  if (slash <= 0) return { defaultModel: previousDefault, cleared: false };
  const providerId = previousDefault.slice(0, slash);
  const modelId = previousDefault.slice(slash + 1);
  const prevProvider = previousProviders.find((provider) => provider.id === providerId);
  if (!prevProvider) return { defaultModel: previousDefault, cleared: false };
  const nextProvider = nextProviders.find((provider) => provider.id === providerId);
  const wasDeclared = prevProvider.models.some((model) => model.id === modelId);
  const stillDeclared = nextProvider?.models.some((model) => model.id === modelId) ?? false;
  if (!nextProvider || (wasDeclared && !stillDeclared)) {
    return { defaultModel: null, cleared: true };
  }
  return { defaultModel: previousDefault, cleared: false };
}
