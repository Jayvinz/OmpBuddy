import type { TtsrRule } from "../types";

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function ruleKey(rule: TtsrRule): string {
  return `${rule.name}\u0000${rule.path ?? ""}`;
}

function parseRule(raw: unknown): TtsrRule | null {
  if (!isObject(raw) || typeof raw.name !== "string") return null;
  const name = raw.name.trim();
  if (!name) return null;
  const rule: TtsrRule = { name };
  if (typeof raw.path === "string" && raw.path) rule.path = raw.path;
  if (typeof raw.description === "string" && raw.description) rule.description = raw.description;
  if (typeof raw.content === "string") rule.content = raw.content;
  return rule;
}

/** Read `ttsr_triggered.rules`, dropping malformed entries and duplicates. */
export function parseTtsrTriggeredFrame(frame: unknown): TtsrRule[] | null {
  if (!isObject(frame) || !Array.isArray(frame.rules)) return null;
  const seen = new Set<string>();
  const out: TtsrRule[] = [];
  for (const raw of frame.rules) {
    const rule = parseRule(raw);
    if (!rule) continue;
    const key = ruleKey(rule);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(rule);
  }
  return out.length > 0 ? out : null;
}

/** Merge consecutive trigger rules, keeping order and filling missing content. */
export function mergeTtsrRules(existing: TtsrRule[], incoming: TtsrRule[]): TtsrRule[] {
  const out = existing.map((rule) => ({ ...rule }));
  const index = new Map(out.map((rule, i) => [ruleKey(rule), i]));
  for (const rule of incoming) {
    const key = ruleKey(rule);
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, out.length);
      out.push({ ...rule });
      continue;
    }
    const current = out[at];
    if (current.content === undefined && rule.content !== undefined) current.content = rule.content;
    if (current.description === undefined && rule.description !== undefined) current.description = rule.description;
  }
  return out;
}
