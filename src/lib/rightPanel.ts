import type { BtwRecord, BtwStatus, BtwTurn, ImagePreviewInput } from "../types";
import { isRecord } from "./messages";
import { t } from "./i18n";

export type RightTab =
  | { id: string; kind: "newTab" }
  | { id: string; kind: "files"; expanded: string[] }
  | { id: string; kind: "changes"; selectedPath?: string }
  | { id: string; kind: "file"; path: string }
  | { id: string; kind: "versions"; path: string }
  | ({ id: string; kind: "image" } & ImagePreviewInput)
  | { id: string; kind: "browser"; url: string; title?: string }
  | { id: string; kind: "terminal"; termId: string; title: string }
  | { id: string; kind: "tempChat"; recordId: string | null; sessionId: string; title: string };

export const RIGHT_PANEL_DEFAULT_WIDTH = 480;
export const RIGHT_PANEL_MIN_WIDTH = 340;
export const RIGHT_PANEL_MAX_WIDTH = 900;
const STORAGE_PREFIX = "ompbuddy:rightPanel:v1:";

export function clampPanelWidth(width: number): number {
  if (!Number.isFinite(width)) return RIGHT_PANEL_DEFAULT_WIDTH;
  const viewportMax = typeof window !== "undefined" ? Math.max(RIGHT_PANEL_MIN_WIDTH, window.innerWidth - 360) : RIGHT_PANEL_MAX_WIDTH;
  return Math.max(RIGHT_PANEL_MIN_WIDTH, Math.min(Math.min(RIGHT_PANEL_MAX_WIDTH, viewportMax), Math.round(width)));
}

export function createTabId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return `t-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export function panelStorageKey(workspace: string): string {
  return `${STORAGE_PREFIX}${workspace.replace(/\\/g, "/").toLowerCase()}`;
}

export const EDITOR_DRAFT_PREFIX = "ompbuddy:editorDraft:v1:";
export const MAX_EDITOR_DRAFT_BYTES = 2 * 1024 * 1024;

export function editorDraftKey(workspace: string, path: string): string {
  return `${EDITOR_DRAFT_PREFIX}${workspace.replace(/\\/g, "/").toLowerCase()}:${path.replace(/\\/g, "/")}`;
}

export function readEditorDraft(workspace: string, path: string): string | null {
  try {
    return window.localStorage.getItem(editorDraftKey(workspace, path));
  } catch {
    return null;
  }
}

export type EditorDraftWriteResult = "ok" | "too-large" | "failed";

export function writeEditorDraft(workspace: string, path: string, content: string): EditorDraftWriteResult {
  if (new TextEncoder().encode(content).length > MAX_EDITOR_DRAFT_BYTES) return "too-large";
  try {
    window.localStorage.setItem(editorDraftKey(workspace, path), content);
    return "ok";
  } catch {
    return "failed";
  }
}

export function clearEditorDraft(workspace: string, path: string): void {
  try {
    window.localStorage.removeItem(editorDraftKey(workspace, path));
  } catch {
    /* localStorage may be unavailable */
  }
}

const WINDOWS_RESERVED_NAME = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

/** Mirrors electron/workspace-fs-core.ts validateRenameName for inline client validation. */
export function validateRenameName(name: string): string | null {
  if (!name || !name.trim()) return t("名称不能为空");
  if (name.length > 255) return t("名称不能超过 255 个字符");
  if (/[\\/:*?"<>|]/.test(name)) return t("名称包含非法字符");
  if (name === "." || name === "..") return t("名称不能为 . 或 ..");
  if (WINDOWS_RESERVED_NAME.test(name.split(".")[0])) return t("名称是系统保留名，无法使用");
  return null;
}

function parseTab(raw: unknown): RightTab | null {
  if (!isRecord(raw) || typeof raw.id !== "string") return null;
  switch (raw.kind) {
    case "newTab":
      return { id: raw.id, kind: "newTab" };
    case "files":
      return {
        id: raw.id,
        kind: "files",
        expanded: Array.isArray(raw.expanded) ? raw.expanded.filter((item): item is string => typeof item === "string") : [],
      };
    case "changes":
      return {
        id: raw.id,
        kind: "changes",
        ...(typeof raw.selectedPath === "string" ? { selectedPath: raw.selectedPath } : {}),
      };
    case "file":
      return typeof raw.path === "string" ? { id: raw.id, kind: "file", path: raw.path } : null;
    case "versions":
      return { id: raw.id, kind: "versions", path: typeof raw.path === "string" ? raw.path : "" };
    case "browser":
      return {
        id: raw.id,
        kind: "browser",
        url: typeof raw.url === "string" ? raw.url : "about:blank",
        ...(typeof raw.title === "string" ? { title: raw.title } : {}),
      };
    case "tempChat":
      return {
        id: raw.id,
        kind: "tempChat",
        recordId: typeof raw.recordId === "string" ? raw.recordId : null,
        sessionId: typeof raw.sessionId === "string" ? raw.sessionId : "",
        title: typeof raw.title === "string" ? raw.title : t("临时对话"),
      };
    case "terminal":
      // Terminal processes are not restored across reloads.
      return null;
    default:
      return null;
  }
}

export function loadPanelState(workspace: string): { tabs: RightTab[]; activeTabId: string | null } {
  if (!workspace) return { tabs: [], activeTabId: null };
  try {
    const raw = window.localStorage.getItem(panelStorageKey(workspace));
    if (!raw) return { tabs: [], activeTabId: null };
    const parsed = JSON.parse(raw) as unknown;
    if (!isRecord(parsed)) return { tabs: [], activeTabId: null };
    const tabs = Array.isArray(parsed.tabs)
      ? parsed.tabs.map(parseTab).filter((tab): tab is RightTab => tab !== null)
      : [];
    const activeTabId =
      typeof parsed.activeTabId === "string" && tabs.some((tab) => tab.id === parsed.activeTabId)
        ? parsed.activeTabId
        : tabs[0]?.id ?? null;
    return { tabs, activeTabId };
  } catch {
    return { tabs: [], activeTabId: null };
  }
}

export function savePanelState(workspace: string, tabs: RightTab[], activeTabId: string | null): void {
  if (!workspace) return;
  try {
    // Image tabs hold base64 data URLs, which are too large for localStorage.
    const persisted = tabs.filter((tab) => tab.kind !== "terminal" && tab.kind !== "image");
    window.localStorage.setItem(panelStorageKey(workspace), JSON.stringify({ tabs: persisted, activeTabId }));
  } catch {
    /* localStorage may be unavailable or full */
  }
}

export function tabLabel(tab: RightTab): string {
  switch (tab.kind) {
    case "newTab":
      return t("新标签页");
    case "files":
      return t("工作空间");
    case "changes":
      return t("文件变更");
    case "file":
      return tab.path.split("/").pop() || tab.path;
    case "versions":
      return tab.path ? `${t("历史版本")} · ${tab.path.split("/").pop() || tab.path}` : t("历史版本");
    case "image":
      return tab.name || t("图片");
    case "browser":
      return tab.title || t("新标签页");
    case "terminal":
      return tab.title || t("终端");
    case "tempChat":
      return tab.title || t("临时对话");
  }
}

export function tabIconKind(tab: RightTab): string {
  switch (tab.kind) {
    case "newTab":
      return "newTab";
    case "files":
      return "files";
    case "changes":
      return "changes";
    case "file":
      return "file";
    case "versions":
      return "versions";
    case "image":
      return "image";
    case "browser":
      return "browser";
    case "terminal":
      return "terminal";
    case "tempChat":
      return "tempChat";
  }
}

function isBtwStatus(value: unknown): value is BtwStatus {
  return value === "running" || value === "complete" || value === "cancelled" || value === "error";
}

function parseBtwTurn(raw: unknown): BtwTurn | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.question !== "string" || typeof raw.answer !== "string" || !isBtwStatus(raw.status)) return null;
  return {
    question: raw.question,
    answer: raw.answer,
    status: raw.status,
    createdAt: typeof raw.createdAt === "number" ? raw.createdAt : 0,
    updatedAt: typeof raw.updatedAt === "number" ? raw.updatedAt : 0,
    ...(typeof raw.error === "string" ? { error: raw.error } : {}),
  };
}

export function parseBtwRecord(raw: unknown): BtwRecord | null {
  const base = parseBtwTurn(raw);
  if (!base || !isRecord(raw) || typeof raw.id !== "string") return null;
  const followUps = Array.isArray(raw.followUps)
    ? raw.followUps.map(parseBtwTurn).filter((turn): turn is BtwTurn => turn !== null)
    : undefined;
  return {
    ...base,
    id: raw.id,
    ...(typeof raw.leafId === "string" || raw.leafId === null ? { leafId: raw.leafId as string | null } : {}),
    ...(followUps && followUps.length > 0 ? { followUps } : {}),
  };
}

export function btwTurns(record: BtwRecord): BtwTurn[] {
  return [record, ...(record.followUps ?? [])];
}

function latestBtwTurn(record: BtwRecord): BtwTurn {
  const followUps = record.followUps;
  return followUps && followUps.length > 0 ? followUps[followUps.length - 1] : record;
}

export function applyBtwDelta(record: BtwRecord | null, recordId: string, delta: string): BtwRecord | null {
  if (!record || record.id !== recordId || !delta) return record;
  const followUps = record.followUps;
  if (followUps && followUps.length > 0) {
    const last = followUps[followUps.length - 1];
    return {
      ...record,
      status: last.status,
      updatedAt: Date.now(),
      followUps: [...followUps.slice(0, -1), { ...last, answer: last.answer + delta, status: "running", updatedAt: Date.now() }],
    };
  }
  return { ...record, answer: record.answer + delta, status: "running", updatedAt: Date.now() };
}

/** Keep the richer snapshot when a command response and a streaming frame race. */
export function mergeBtwRecord(current: BtwRecord | null, incoming: BtwRecord): BtwRecord {
  if (!current || current.id !== incoming.id) return incoming;
  const currentTurns = btwTurns(current);
  const incomingTurns = btwTurns(incoming);
  if (incomingTurns.length < currentTurns.length) return current;
  if (incomingTurns.length === currentTurns.length) {
    const currentLast = latestBtwTurn(current);
    const incomingLast = latestBtwTurn(incoming);
    if (incomingLast.answer.length < currentLast.answer.length && incomingLast.status === "running") {
      return { ...incoming, followUps: current.followUps ?? incoming.followUps };
    }
  }
  return incoming;
}

export function openBtwRecordFromHistory(records: unknown, recordId: string): BtwRecord | null {
  if (!Array.isArray(records)) return null;
  for (const raw of records) {
    const record = parseBtwRecord(raw);
    if (record && record.id === recordId) return record;
  }
  return null;
}
