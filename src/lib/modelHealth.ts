import type { ProviderHealthMap, ProviderHealthRecord } from "../types";

export function computeProviderFingerprint(value: unknown): string {
  const text = JSON.stringify(value ?? null);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function effectiveHealth(
  health: ProviderHealthMap | null,
  provider: unknown,
): { record?: ProviderHealthRecord; stale: boolean } {
  const hash = computeProviderFingerprint(provider);
  const record = provider ? health?.[(provider as { id?: string }).id ?? ""] : undefined;
  return { record, stale: !!record && record.configHash !== hash };
}

export function formatTestTime(iso?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString();
}
