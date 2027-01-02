import * as fs from "node:fs";
import * as path from "node:path";
import { writeFileAtomicSync } from "./store";

export type CapabilityUsageMap = Record<string, number>;

export interface CapabilityUsageSource {
  skills: readonly string[];
  connectors: readonly string[];
}

const USAGE_FILE = "capability-usage.json";
const SAVE_DEBOUNCE_MS = 1000;
const NAMES_CACHE_MS = 5000;

let filePath = "";
let usage: CapabilityUsageMap = {};
let dirty = false;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let source: (() => Promise<CapabilityUsageSource>) | null = null;
let namesCache: { at: number; value: CapabilityUsageSource } | null = null;
let namesPromise: Promise<CapabilityUsageSource | null> | null = null;
let namesGeneration = 0;

function readUsageFile(file: string): CapabilityUsageMap {
  if (!file) return {};
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    return {};
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const record = raw as Record<string, unknown>;
  if (record.version !== 1 || !record.usage || typeof record.usage !== "object" || Array.isArray(record.usage)) {
    return {};
  }
  const out: CapabilityUsageMap = {};
  for (const [key, value] of Object.entries(record.usage as Record<string, unknown>)) {
    if (key && typeof value === "number" && Number.isFinite(value)) out[key] = value;
  }
  return out;
}

export function initCapabilityUsage(userDataDir: string): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  filePath = userDataDir ? path.join(userDataDir, USAGE_FILE) : "";
  usage = readUsageFile(filePath);
  dirty = false;
}

export function getCapabilityUsage(): CapabilityUsageMap {
  return { ...usage };
}

export function getCapabilityUsageSnapshot(): CapabilityUsageMap {
  return { ...usage };
}

function scheduleSave(): void {
  if (!filePath) return;
  dirty = true;
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    flushCapabilityUsage();
  }, SAVE_DEBOUNCE_MS);
  saveTimer.unref?.();
}

export function flushCapabilityUsage(): void {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (!filePath || !dirty) return;
  try {
    writeFileAtomicSync(filePath, `${JSON.stringify({ version: 1, usage }, null, 2)}\n`);
    dirty = false;
  } catch (err) {
    console.warn(`[ompbuddy] failed to write capability usage: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export function sanitizeMcpServerName(server: string): string {
  const sanitized = String(server ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "");
  return sanitized.length > 0 ? sanitized : "server";
}

/** Mutates `target` in place; exported for pure tests and callers that own their usage map. */
export function applyUsageFromFrame(
  target: CapabilityUsageMap,
  frame: unknown,
  connectors: readonly string[],
  now: number,
): boolean {
  if (!frame || typeof frame !== "object" || Array.isArray(frame)) return false;
  const record = frame as Record<string, unknown>;
  if (record.type !== "tool_execution_start" || typeof record.toolName !== "string") return false;
  const toolName = record.toolName;
  if (!toolName.startsWith("mcp__")) return false;
  let matched: { name: string; length: number } | null = null;
  for (const connector of connectors ?? []) {
    if (typeof connector !== "string" || !connector) continue;
    const prefix = `mcp__${sanitizeMcpServerName(connector)}_`;
    if (!toolName.startsWith(prefix)) continue;
    // Longest prefix wins; equal prefixes keep the first connector for deterministic ties.
    if (!matched || prefix.length > matched.length) matched = { name: connector, length: prefix.length };
  }
  if (!matched) return false;
  target[`connector:${matched.name}`] = now;
  return true;
}

export function recordUsageFromFrame(
  frame: unknown,
  connectors: readonly string[],
  now: number = Date.now(),
  target: CapabilityUsageMap = usage,
): boolean {
  const matched = applyUsageFromFrame(target, frame, connectors, now);
  if (matched && target === usage) scheduleSave();
  return matched;
}

const SKILL_MENTION_PATTERN = /\/skill:([A-Za-z0-9_./-]+)|skill:\/\/([^/\s]+)/g;

export function extractSkillMentions(text: string): string[] {
  if (typeof text !== "string" || !text) return [];
  const mentions: string[] = [];
  for (const match of text.matchAll(SKILL_MENTION_PATTERN)) {
    const name = match[1] ?? match[2];
    if (name) mentions.push(name);
  }
  return mentions;
}

export function recordUsageFromPrompt(
  text: string,
  skills: readonly (string | { name?: string })[],
  now: number = Date.now(),
  target: CapabilityUsageMap = usage,
): boolean {
  if (typeof text !== "string" || !text) return false;
  const mentions = extractSkillMentions(text);
  if (mentions.length === 0) return false;
  const known = new Set<string>();
  for (const skill of skills ?? []) {
    if (typeof skill === "string") {
      if (skill) known.add(skill);
    } else if (skill && typeof skill === "object" && typeof skill.name === "string" && skill.name) {
      known.add(skill.name);
    }
  }
  if (known.size === 0) return false;
  let updated = false;
  for (const mention of mentions) {
    if (!known.has(mention)) continue;
    target[`skill:${mention}`] = now;
    updated = true;
  }
  if (updated && target === usage) scheduleSave();
  return updated;
}

function resetNames(): void {
  namesGeneration += 1;
  namesCache = null;
  namesPromise = null;
}

export function setCapabilityUsageSource(provider: (() => Promise<CapabilityUsageSource>) | null): void {
  source = provider;
  resetNames();
}

export function invalidateCapabilityUsageNames(): void {
  resetNames();
}

async function loadNames(): Promise<CapabilityUsageSource | null> {
  if (!source) return null;
  if (namesCache && Date.now() - namesCache.at < NAMES_CACHE_MS) return namesCache.value;
  if (namesPromise) return namesPromise;
  const generation = namesGeneration;
  const provider = source;
  const pending = provider()
    .then((value) => {
      if (generation === namesGeneration) namesCache = { at: Date.now(), value };
      return value;
    })
    .catch(() => namesCache?.value ?? null)
    .finally(() => {
      if (generation === namesGeneration) namesPromise = null;
    });
  namesPromise = pending;
  return pending;
}

export function warmCapabilityUsageNames(): void {
  void loadNames();
}

export function recordFrameUsage(frame: unknown): boolean {
  if (!frame || typeof frame !== "object" || Array.isArray(frame)) return false;
  const record = frame as Record<string, unknown>;
  if (record.type !== "tool_execution_start" || typeof record.toolName !== "string" || !record.toolName.startsWith("mcp__")) {
    return false;
  }
  if (!namesCache) {
    void loadNames();
    return false;
  }
  if (Date.now() - namesCache.at >= NAMES_CACHE_MS) void loadNames();
  return recordUsageFromFrame(frame, namesCache.value.connectors, Date.now());
}

export async function recordPromptUsage(message: string): Promise<boolean> {
  try {
    if (typeof message !== "string" || extractSkillMentions(message).length === 0) return false;
    const names = await loadNames();
    if (!names) return false;
    return recordUsageFromPrompt(message, names.skills, Date.now());
  } catch {
    return false;
  }
}
