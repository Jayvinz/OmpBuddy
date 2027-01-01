import type { OmpSettingChange, OmpSettingsSnapshot } from "../types";
import { t } from "./i18n";
import { parseFallbackChains } from "./modelRoles";

export interface ReferenceTarget {
  provider: string;
  model?: string;
}

export interface ReferenceHit {
  location: string;
  selector: string;
  kind: "default" | "role" | "fallback-chain" | "fallback-key";
}

function stringRecord(value: unknown): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (typeof raw === "string" && raw.trim()) out[key] = raw.trim();
  }
  return out;
}

function selectorMatches(target: ReferenceTarget, selector: string): boolean {
  const value = selector.trim();
  if (!value) return false;
  const prefix = target.model ? `${target.provider}/${target.model}` : target.provider;
  return value === prefix || value.startsWith(`${prefix}/`) || value.startsWith(`${prefix}:`);
}

/** Collect modelRoles + retry.fallbackChains references to a provider or provider/model. */
export function collectModelReferences(
  target: ReferenceTarget,
  modelRoles: Record<string, string>,
  fallbackChains: Record<string, string[]>,
): ReferenceHit[] {
  const hits: ReferenceHit[] = [];
  for (const [role, selector] of Object.entries(modelRoles)) {
    if (!selectorMatches(target, selector)) continue;
    hits.push({
      location: role === "default" ? t("默认模型") : t("角色 {role}", { role }),
      selector,
      kind: role === "default" ? "default" : "role",
    });
  }
  for (const [role, chain] of Object.entries(fallbackChains)) {
    if (selectorMatches(target, role)) {
      hits.push({ location: t("备用链 {role}", { role }), selector: role, kind: "fallback-key" });
    }
    for (const item of chain) {
      if (selectorMatches(target, item)) {
        hits.push({ location: t("备用链 {role}", { role }), selector: item, kind: "fallback-chain" });
      }
    }
  }
  return hits;
}

export function clearModelReferences(
  target: ReferenceTarget,
  modelRoles: Record<string, string>,
  fallbackChains: Record<string, string[]>,
): { modelRoles: Record<string, string>; fallbackChains: Record<string, string[]> } {
  const nextRoles: Record<string, string> = {};
  for (const [role, selector] of Object.entries(modelRoles)) {
    if (!selectorMatches(target, selector)) nextRoles[role] = selector;
  }
  const nextChains: Record<string, string[]> = {};
  for (const [role, chain] of Object.entries(fallbackChains)) {
    if (selectorMatches(target, role)) continue;
    const kept = chain.filter((item) => !selectorMatches(target, item));
    if (kept.length > 0) nextChains[role] = kept;
  }
  return { modelRoles: nextRoles, fallbackChains: nextChains };
}

/** Effective (draft-aware) modelRoles and retry.fallbackChains from the omp settings snapshot. */
export function effectiveReferences(
  snapshot: OmpSettingsSnapshot | null,
  changes: Record<string, OmpSettingChange>,
): { modelRoles: Record<string, string>; fallbackChains: Record<string, string[]> } {
  const rolesEntry = snapshot?.entries.find((e) => e.id === "modelRoles");
  const fallbackEntry = snapshot?.entries.find((e) => e.id === "retry.fallbackChains");
  const rolesPending = changes.modelRoles;
  const fallbackPending = changes["retry.fallbackChains"];
  return {
    modelRoles: rolesPending ? stringRecord(rolesPending.value) : stringRecord(rolesEntry?.value ?? rolesEntry?.globalValue),
    fallbackChains: fallbackPending
      ? parseFallbackChains(fallbackPending.value)
      : parseFallbackChains(fallbackEntry?.value ?? fallbackEntry?.globalValue),
  };
}
