import type { CapabilityKind, CapabilityUsageMap, IdleCapability } from "../types";

export const IDLE_DAY_OPTIONS = [7, 30, 90] as const;

const DAY_MS = 86_400_000;

export interface IdleCapabilityItem {
  name: string;
  enabled?: boolean;
  installedAt?: number;
  updatedAt?: number;
}

export interface IdleCapabilitySource {
  skills?: readonly IdleCapabilityItem[];
  connectors?: readonly IdleCapabilityItem[];
  experts?: readonly IdleCapabilityItem[];
}

function lastUsedAtOf(key: string, item: IdleCapabilityItem, usage: CapabilityUsageMap): number {
  const used = usage[key];
  if (typeof used === "number" && Number.isFinite(used)) return used;
  if (typeof item.installedAt === "number" && Number.isFinite(item.installedAt)) return item.installedAt;
  if (typeof item.updatedAt === "number" && Number.isFinite(item.updatedAt)) return item.updatedAt;
  return 0;
}

export function classifyIdle(
  capabilities: IdleCapabilitySource,
  usage: CapabilityUsageMap,
  nowMs: number,
  idleDaysThreshold: number,
): IdleCapability[] {
  const thresholdMs = (Number.isFinite(idleDaysThreshold) ? Math.max(0, idleDaysThreshold) : 0) * DAY_MS;
  const usageMap = usage ?? {};
  const groups: [CapabilityKind, readonly IdleCapabilityItem[] | undefined][] = [
    ["skill", capabilities?.skills],
    ["connector", capabilities?.connectors],
    ["expert", capabilities?.experts],
  ];
  const out: IdleCapability[] = [];
  for (const [kind, items] of groups) {
    for (const item of items ?? []) {
      if (!item || item.enabled !== true || typeof item.name !== "string" || !item.name) continue;
      const key = `${kind}:${item.name}`;
      const neverUsed = !Object.prototype.hasOwnProperty.call(usageMap, key);
      const lastUsedAt = lastUsedAtOf(key, item, usageMap);
      const elapsed = nowMs - lastUsedAt;
      if (elapsed < thresholdMs) continue;
      out.push({
        kind,
        name: item.name,
        lastUsedAt,
        idleDays: Math.max(0, Math.floor(elapsed / DAY_MS)),
        neverUsed,
      });
    }
  }
  out.sort((a, b) => {
    if (b.idleDays !== a.idleDays) return b.idleDays - a.idleDays;
    if (a.neverUsed !== b.neverUsed) return a.neverUsed ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  return out;
}

export function formatIdleDays(lastUsedAt: number, nowMs: number): string {
  if (typeof lastUsedAt !== "number" || !Number.isFinite(lastUsedAt) || lastUsedAt <= 0) return "未知";
  return `${Math.max(0, Math.floor((nowMs - lastUsedAt) / DAY_MS))} 天`;
}
