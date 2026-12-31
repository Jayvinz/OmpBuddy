import type { AdvisorStatusEntry, KernelModel, KernelState, PickerRow, RoleAssignment } from "../types";
import { t } from "./i18n";

export type RoleSection = "chat" | "kind";

export interface RoleDef {
  id: string;
  section: RoleSection;
  tag: string;
  label: string;
  description: string;
  accepts: (model: KernelModel) => boolean;
}

function modelKind(model: KernelModel): string {
  return model.kind ?? "chat";
}

function acceptsChat(model: KernelModel): boolean {
  return modelKind(model) === "chat";
}

function acceptsTinyOrChat(model: KernelModel): boolean {
  const kind = modelKind(model);
  return kind === "tiny" || kind === "chat";
}

function acceptsWeb(model: KernelModel): boolean {
  const kind = modelKind(model);
  return kind === "search" || (kind === "chat" && model.webSearch !== undefined);
}

function acceptsJudge(model: KernelModel): boolean {
  const kind = modelKind(model);
  return kind === "judge" || kind === "tiny" || kind === "chat";
}

function acceptsKind(target: string): (model: KernelModel) => boolean {
  return (model) => modelKind(model) === target;
}

/** Mirrors omp's MODEL_ROLES (`packages/coding-agent/src/config/model-roles.ts`). */
export const ROLE_DEFS: RoleDef[] = [
  {
    id: "default",
    section: "chat",
    tag: "DEFAULT",
    label: t("主对话"),
    description: t("主会话每一轮使用的模型；新任务生效，不会切换当前会话已选的模型。"),
    accepts: acceptsChat,
  },
  {
    id: "smol",
    section: "chat",
    tag: "SMOL",
    label: t("快速跑腿"),
    description: t("子代理批量任务、上下文压缩扫描、技能描述等轻量调用；未配置时继承 default。"),
    accepts: acceptsChat,
  },
  {
    id: "slow",
    section: "chat",
    tag: "SLOW",
    label: t("深度推理"),
    description: t("深度推理任务；未配置时继承 default。advisor 未配置时也会借用 slow 角色。"),
    accepts: acceptsChat,
  },
  {
    id: "vision",
    section: "chat",
    tag: "VISION",
    label: t("图片分析"),
    description: t("图片分析请求；需要选择支持图片输入的模型。"),
    accepts: acceptsChat,
  },
  {
    id: "plan",
    section: "chat",
    tag: "PLAN",
    label: t("规划模式"),
    description: t("规划模式（plan）使用的模型。"),
    accepts: acceptsChat,
  },
  {
    id: "commit",
    section: "chat",
    tag: "COMMIT",
    label: t("提交信息"),
    description: t("omp commit 生成提交信息；未配置时回退 smol 与默认链。"),
    accepts: acceptsChat,
  },
  {
    id: "tiny",
    section: "chat",
    tag: "TINY",
    label: t("轻量摘要"),
    description: t("会话标题、步骤摘要、judge / memory 回退；未配置时走 smol。"),
    accepts: acceptsTinyOrChat,
  },
  {
    id: "memory",
    section: "chat",
    tag: "MEMORY",
    label: t("记忆整理"),
    description: t("记忆整理调用；未配置时走 tiny。"),
    accepts: acceptsTinyOrChat,
  },
  {
    id: "task",
    section: "chat",
    tag: "TASK",
    label: t("子代理默认"),
    description: t("task 子代理默认模型；agent 定义与 task.agentModelOverrides 优先。"),
    accepts: acceptsChat,
  },
  {
    id: "advisor",
    section: "chat",
    tag: "ADVISOR",
    label: t("审稿监工"),
    description: t("Advisor 每轮审稿模型；未配置时按 slow 角色与内置优先级解析。"),
    accepts: acceptsChat,
  },
  {
    id: "widget",
    section: "chat",
    tag: "WIDGET",
    label: t("任务卡片"),
    description: t("后台任务实时 widget 规格生成；未配置时走 smol。"),
    accepts: acceptsChat,
  },
  {
    id: "image",
    section: "kind",
    tag: "IMAGE",
    label: t("生图"),
    description: t("generate_image 使用的图片生成模型。"),
    accepts: acceptsKind("image"),
  },
  {
    id: "web",
    section: "kind",
    tag: "WEB",
    label: t("联网搜索"),
    description: t("web_search 使用的搜索模型或带联网能力的 chat 模型。"),
    accepts: acceptsWeb,
  },
  {
    id: "speech",
    section: "kind",
    tag: "SPEECH",
    label: t("语音合成"),
    description: t("tts 文本转语音模型。"),
    accepts: acceptsKind("tts"),
  },
  {
    id: "dictation",
    section: "kind",
    tag: "DICTATION",
    label: t("语音转写"),
    description: t("STT 语音转文字模型。"),
    accepts: acceptsKind("stt"),
  },
  {
    id: "judge",
    section: "kind",
    tag: "JUDGE",
    label: t("打分判定"),
    description: t("judge 判定调用；接受 judge / tiny / chat 模型。"),
    accepts: acceptsJudge,
  },
];

export const ROLE_DEF_BY_ID: Record<string, RoleDef> = Object.fromEntries(ROLE_DEFS.map((role) => [role.id, role]));

export const CHAT_ROLE_IDS = ROLE_DEFS.filter((role) => role.section === "chat").map((role) => role.id);
export const KIND_ROLE_IDS = ROLE_DEFS.filter((role) => role.section === "kind").map((role) => role.id);

export function isKnownRole(id: string): boolean {
  return Object.hasOwn(ROLE_DEF_BY_ID, id);
}

const THINKING_SUFFIXES: Record<string, true> = {
  off: true,
  minimal: true,
  low: true,
  medium: true,
  high: true,
  xhigh: true,
  max: true,
  persistent: true,
  auto: true,
  inherit: true,
};

export interface ParsedRoleSelector {
  raw: string;
  provider?: string;
  id?: string;
  thinking?: string;
  /** Comma lists, `@role` aliases, wildcards, and non `provider/model` values are kept verbatim. */
  complex: boolean;
}

export function parseRoleSelector(rawValue: string): ParsedRoleSelector {
  const raw = rawValue.trim();
  if (!raw) return { raw: "", complex: false };
  if (raw.startsWith("@") || raw.includes(",") || raw.includes("*") || /\s/.test(raw)) {
    return { raw, complex: true };
  }
  const slash = raw.indexOf("/");
  if (slash <= 0 || slash === raw.length - 1) return { raw, complex: true };
  const provider = raw.slice(0, slash);
  let rest = raw.slice(slash + 1);
  let thinking: string | undefined;
  const colon = rest.lastIndexOf(":");
  if (colon > 0) {
    const suffix = rest.slice(colon + 1);
    if (Object.hasOwn(THINKING_SUFFIXES, suffix)) {
      thinking = suffix;
      rest = rest.slice(0, colon);
    }
  }
  if (!provider || !rest) return { raw, complex: true };
  return { raw, provider, id: rest, ...(thinking ? { thinking } : {}), complex: false };
}

/**
 * Apply role edits over a `modelRoles` record. `null` or empty deletes the key so omp falls back
 * to its built-in resolution; unknown/custom keys are preserved.
 */
export function applyRoleDraft(current: Record<string, string>, edits: Record<string, string | null>): Record<string, string> {
  const next: Record<string, string> = { ...current };
  for (const [role, value] of Object.entries(edits)) {
    if (!role) continue;
    if (value === null || value === undefined) {
      delete next[role];
      continue;
    }
    const trimmed = value.trim();
    if (!trimmed) delete next[role];
    else next[role] = trimmed;
  }
  return next;
}

export const PREWALK_AUTO_MODES = ["off", "suggest", "on", "escalate"] as const;
export const PREWALK_DEFAULTS = {
  enabled: false,
  from: "@default",
  into: "@smol",
  auto: "off",
} as const;

/** Parse `retry.fallbackChains` while keeping every valid key (including explicit empty chains and unknown keys). */
export function parseFallbackChains(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Record<string, string[]> = {};
  for (const [key, raw] of Object.entries(value)) {
    if (!key || !Array.isArray(raw)) continue;
    out[key] = raw.flatMap((item) => (typeof item === "string" && item.trim() ? [item.trim()] : []));
  }
  return out;
}

/** Set or clear one fallback chain; an empty chain deletes the key so omp falls back to its built-in chain. */
export function applyFallbackChain(
  current: Record<string, string[]>,
  key: string,
  chain: readonly string[],
): Record<string, string[]> {
  const next: Record<string, string[]> = { ...current };
  if (!key) return next;
  const clean = chain.flatMap((item) => (item.trim() ? [item.trim()] : []));
  if (clean.length === 0) delete next[key];
  else next[key] = clean;
  return next;
}

export function addFallbackItem(chain: readonly string[], selector: string): string[] {
  const trimmed = selector.trim();
  if (!trimmed || chain.includes(trimmed)) return [...chain];
  return [...chain, trimmed];
}

export function moveFallbackItem(chain: readonly string[], index: number, delta: -1 | 1): string[] {
  const target = index + delta;
  if (index < 0 || index >= chain.length || target < 0 || target >= chain.length) return [...chain];
  const next = [...chain];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function sameFallbackChains(a: Record<string, string[]>, b: Record<string, string[]>): boolean {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    const left = a[key];
    const right = b[key];
    if (!right || left.length !== right.length) return false;
    for (let i = 0; i < left.length; i++) {
      if (left[i] !== right[i]) return false;
    }
  }
  return true;
}

export function sameRoleRecord(a: Record<string, string>, b: Record<string, string>): boolean {
  const aKeys = Object.keys(a).filter((key) => a[key] !== "");
  const bKeys = Object.keys(b).filter((key) => b[key] !== "");
  if (aKeys.length !== bKeys.length) return false;
  for (const key of aKeys) {
    if (a[key] !== b[key]) return false;
  }
  return true;
}

/**
 * Map role → effective model from `get_model_picker` rows. Rows carry `roles[{role,label,auto}]`;
 * `auto` means the role has no configured model and omp resolved it automatically.
 */
export function resolveRoleAssignments(rows: PickerRow[]): Record<string, RoleAssignment> {
  const out: Record<string, RoleAssignment> = {};
  for (const row of rows) {
    if (!row.roles || row.roles.length === 0) continue;
    for (const chip of row.roles) {
      if (!chip || typeof chip.role !== "string" || !chip.role) continue;
      const candidate: RoleAssignment = {
        provider: row.provider,
        id: row.id,
        name: row.name || row.id,
        auto: chip.auto === true,
      };
      const existing = out[chip.role];
      if (!existing || (existing.auto && !candidate.auto)) out[chip.role] = candidate;
    }
  }
  return out;
}

/** Merge kernel chat models (with capability metadata) with catalog models of every other kind. */
export function mergeRoleModels(kernelModels: KernelModel[], catalogModels: KernelModel[]): KernelModel[] {
  const seen = new Set<string>();
  const out: KernelModel[] = [];
  const add = (model: KernelModel) => {
    if (!model || typeof model.provider !== "string" || typeof model.id !== "string") return;
    if (!model.provider || !model.id) return;
    const key = `${model.provider}/${model.id}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push(model);
  };
  for (const model of kernelModels) add(model);
  for (const model of catalogModels) {
    if (modelKind(model) !== "chat") add(model);
  }
  return out;
}

/**
 * Candidate models for a role, mirroring omp's `MODEL_ROLES[role].accepts`.
 * The CLI catalog omits web-search metadata, so `webSearchUnknown` also accepts chat models.
 */
export function modelsForRole(
  roleId: string,
  models: KernelModel[],
  options: { webSearchUnknown?: boolean } = {},
): KernelModel[] {
  const def = ROLE_DEF_BY_ID[roleId];
  if (!def) return [];
  const seen = new Set<string>();
  const out: KernelModel[] = [];
  for (const model of models) {
    if (!model || typeof model.provider !== "string" || typeof model.id !== "string") continue;
    if (!model.provider || !model.id) continue;
    const key = `${model.provider}/${model.id}`;
    if (seen.has(key)) continue;
    const accepts =
      roleId === "web" && options.webSearchUnknown
        ? modelKind(model) === "search" || modelKind(model) === "chat"
        : def.accepts(model);
    if (!accepts) continue;
    seen.add(key);
    out.push(model);
  }
  return out;
}

export type AdvisorSummaryKind =
  | "unknown"
  | "off"
  | "pending"
  | "running"
  | "paused"
  | "no_model"
  | "quota_exhausted"
  | "error";

export type AdvisorTone = "ok" | "warn" | "err" | "muted" | "unknown";

export interface AdvisorSummary {
  kind: AdvisorSummaryKind;
  label: string;
  tone: AdvisorTone;
  entries: AdvisorStatusEntry[];
}

interface AdvisorStatusMeta {
  kind: AdvisorSummaryKind;
  label: string;
  tone: AdvisorTone;
  rank: number;
}

const ADVISOR_STATUS_META: Record<string, AdvisorStatusMeta> = {
  paused: { kind: "paused", label: t("已暂停"), tone: "muted", rank: 0 },
  running: { kind: "running", label: t("运行中"), tone: "ok", rank: 1 },
  no_model: { kind: "no_model", label: t("无可用模型"), tone: "warn", rank: 3 },
  quota_exhausted: { kind: "quota_exhausted", label: t("配额耗尽"), tone: "err", rank: 4 },
  error: { kind: "error", label: t("运行错误"), tone: "err", rank: 5 },
};

export function advisorStatusMeta(status: string): { label: string; tone: AdvisorTone; kind: AdvisorSummaryKind } {
  const meta = ADVISOR_STATUS_META[status];
  if (meta) return { label: meta.label, tone: meta.tone, kind: meta.kind };
  return { label: status || t("未知状态"), tone: "unknown", kind: "unknown" };
}

export function advisorSummary(state: Pick<KernelState, "advisorEnabled" | "advisors"> | null | undefined): AdvisorSummary {
  if (!state || typeof state.advisorEnabled !== "boolean") {
    return { kind: "unknown", label: t("启动会话后显示状态"), tone: "unknown", entries: [] };
  }
  if (!state.advisorEnabled) {
    return { kind: "off", label: t("已关闭"), tone: "muted", entries: [] };
  }
  const entries = (Array.isArray(state.advisors) ? state.advisors : []).filter(
    (entry): entry is AdvisorStatusEntry => !!entry && typeof entry.name === "string" && typeof entry.status === "string",
  );
  if (entries.length === 0) {
    return { kind: "pending", label: t("已开启，未解析到可用模型"), tone: "warn", entries: [] };
  }
  let best = entries[0];
  let bestMeta: AdvisorStatusMeta = ADVISOR_STATUS_META[best.status] ?? { kind: "unknown", label: best.status || t("未知状态"), tone: "unknown", rank: 0 };
  for (const entry of entries) {
    const meta = ADVISOR_STATUS_META[entry.status] ?? { kind: "unknown", label: entry.status || t("未知状态"), tone: "unknown", rank: 0 };
    if (meta.rank > bestMeta.rank) {
      best = entry;
      bestMeta = meta;
    }
  }
  return { kind: bestMeta.kind, label: bestMeta.label, tone: bestMeta.tone, entries };
}
