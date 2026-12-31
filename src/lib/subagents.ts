import type {
  RawMessage,
  SessionSubagentTranscript,
  SubagentInfo,
  SubagentStatus,
  ToolRunState,
  UiMessage,
} from "../types";
import { isRecord, normalizeRawMessage, toUiMessage } from "./messages";
import { t } from "./i18n";

const ASSIGNMENT_PREFIX = /^\s*Complete assignment thoroughly:\s*/i;

export type VibeTier = "fast" | "good";
export type VibeWorkerState = "running" | "idle" | "stopped";

export function vibeTierOf(info: Pick<SubagentInfo, "description" | "vibeTier">): VibeTier | null {
  if (info.vibeTier === "fast" || info.vibeTier === "good") return info.vibeTier;
  const match = /^vibe\s+(fast|good)\s+session\b/i.exec((info.description ?? "").trim());
  return match ? (match[1]!.toLowerCase() as VibeTier) : null;
}

export function vibeStateText(state: VibeWorkerState | undefined): string {
  if (state === "running") return t("运行中");
  if (state === "idle") return t("待命");
  if (state === "stopped") return t("已停止");
  return "";
}

function vibeStateFromStatus(status: SubagentStatus): VibeWorkerState {
  if (status === "running" || status === "pending") return "running";
  if (status === "aborted" || status === "failed") return "stopped";
  return "idle";
}

function withVibeFields(info: SubagentInfo): SubagentInfo {
  const tier = vibeTierOf(info);
  if (!tier) return info;
  info.vibeTier = tier;
  if (!info.vibeState) info.vibeState = vibeStateFromStatus(info.status);
  return info;
}

export function normalizeSubagentStatus(value: unknown): SubagentStatus | null {
  if (value === "started" || value === "running") return "running";
  if (value === "pending" || value === "completed" || value === "failed" || value === "aborted") return value;
  return null;
}

function stringField(value: Record<string, unknown> | null, key: string): string | undefined {
  const raw = value?.[key];
  return typeof raw === "string" && raw.trim() ? raw.trim() : undefined;
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function copyStrings(
  target: SubagentInfo,
  source: Record<string, unknown> | null,
  keys: Array<
    | "agent"
    | "agentSource"
    | "description"
    | "task"
    | "assignment"
    | "sessionFile"
    | "parentToolCallId"
    | "currentTool"
    | "lastIntent"
  >,
): void {
  if (!source) return;
  for (const key of keys) {
    const value = stringField(source, key);
    if (value !== undefined) target[key] = value;
  }
}

function applyProgress(info: SubagentInfo, progress: Record<string, unknown> | null): void {
  if (!progress) return;
  const status = normalizeSubagentStatus(progress.status);
  if (status) info.status = status;
  copyStrings(info, progress, ["agent", "description", "task", "assignment", "currentTool", "lastIntent"]);
  const durationMs = finiteNumber(progress.durationMs);
  if (durationMs !== undefined) info.durationMs = durationMs;
  const toolCount = finiteNumber(progress.toolCount);
  if (toolCount !== undefined) info.toolCount = toolCount;
}

export function parseSubagentSnapshot(value: unknown): SubagentInfo | null {
  if (!isRecord(value)) return null;
  const id = stringField(value, "id");
  const status = normalizeSubagentStatus(value.status);
  if (!id || !status) return null;
  const info: SubagentInfo = {
    id,
    index: finiteNumber(value.index) ?? 0,
    agent: stringField(value, "agent") ?? "task",
    status,
    lastUpdate: finiteNumber(value.lastUpdate) ?? Date.now(),
  };
  copyStrings(info, value, ["agentSource", "description", "task", "assignment", "sessionFile", "parentToolCallId"]);
  if (typeof value.detached === "boolean") info.detached = value.detached;
  if (isRecord(value.progress)) applyProgress(info, value.progress);
  return withVibeFields(info);
}

export function parseSubagentLifecycle(payload: unknown): SubagentInfo | null {
  if (!isRecord(payload)) return null;
  const id = stringField(payload, "id");
  const status = normalizeSubagentStatus(payload.status);
  if (!id || !status) return null;
  const info: SubagentInfo = {
    id,
    index: finiteNumber(payload.index) ?? 0,
    agent: stringField(payload, "agent") ?? "task",
    status,
    lastUpdate: Date.now(),
  };
  copyStrings(info, payload, ["agentSource", "description", "sessionFile", "parentToolCallId"]);
  if (typeof payload.detached === "boolean") info.detached = payload.detached;
  return withVibeFields(info);
}

export function parseSubagentProgress(payload: unknown): SubagentInfo | null {
  if (!isRecord(payload)) return null;
  const progress = isRecord(payload.progress) ? payload.progress : null;
  const id = stringField(progress, "id");
  const status = normalizeSubagentStatus(progress?.status) ?? normalizeSubagentStatus(payload.status);
  if (!id || !status) return null;
  const info: SubagentInfo = {
    id,
    index: finiteNumber(payload.index) ?? finiteNumber(progress?.index) ?? 0,
    agent: stringField(payload, "agent") ?? stringField(progress, "agent") ?? "task",
    status,
    lastUpdate: Date.now(),
  };
  copyStrings(info, payload, ["agentSource", "task", "assignment", "sessionFile", "parentToolCallId"]);
  if (typeof payload.detached === "boolean") info.detached = payload.detached;
  applyProgress(info, progress);
  return withVibeFields(info);
}

export function parseSubagentEventPayload(value: unknown): { id: string; event: Record<string, unknown> } | null {
  if (!isRecord(value)) return null;
  const id = stringField(value, "id");
  const event = isRecord(value.event) ? value.event : null;
  if (!id || !event || typeof event.type !== "string") return null;
  return { id, event };
}

export interface SubagentLiveState {
  messages: UiMessage[];
  toolStates: Record<string, ToolRunState>;
  openKey: string | null;
}

export function reduceSubagentEvent(
  state: SubagentLiveState,
  event: Record<string, unknown>,
  nextKey: () => string,
): SubagentLiveState {
  const type = typeof event.type === "string" ? event.type : "";
  if (type === "message_start" || type === "message_update" || type === "message_end") {
    const raw = normalizeRawMessage(event.message);
    if (!raw) return state;
    const streaming = type !== "message_end";
    let messages = state.messages;
    let key = state.openKey;
    if (type === "message_start" || !key) {
      if (type !== "message_start") {
        const lastIndex = messages.length - 1;
        const last = lastIndex >= 0 ? messages[lastIndex] : undefined;
        if (last?.streaming) {
          const updated = [...messages];
          updated[lastIndex] = toUiMessage(raw, last.key, streaming);
          return { ...state, messages: updated, openKey: type === "message_end" ? null : last.key };
        }
      } else if (key) {
        const prevIndex = messages.findIndex((msg) => msg.key === key);
        if (prevIndex >= 0 && messages[prevIndex].streaming) {
          messages = [...messages];
          messages[prevIndex] = { ...messages[prevIndex], streaming: false };
        }
      }
      key = nextKey();
      return {
        ...state,
        messages: [...messages, toUiMessage(raw, key, streaming)],
        openKey: type === "message_end" ? null : key,
      };
    }
    const index = messages.findIndex((msg) => msg.key === key);
    messages = [...messages];
    if (index >= 0) messages[index] = toUiMessage(raw, key, streaming);
    else messages.push(toUiMessage(raw, key, streaming));
    return { ...state, messages, openKey: type === "message_end" ? null : key };
  }
  if (type === "tool_execution_start" || type === "tool_execution_update" || type === "tool_execution_end") {
    const toolCallId = typeof event.toolCallId === "string" ? event.toolCallId : "";
    if (!toolCallId) return state;
    const existing = state.toolStates[toolCallId];
    let nextState: ToolRunState;
    if (type === "tool_execution_start") {
      nextState = {
        toolCallId,
        toolName: typeof event.toolName === "string" ? event.toolName : "tool",
        args: event.args,
        status: "running",
        intent: typeof event.intent === "string" ? event.intent : undefined,
      };
    } else if (type === "tool_execution_update") {
      if (!existing) return state;
      nextState = { ...existing, partialResult: event.partialResult };
    } else {
      const isError = event.isError === true;
      nextState = {
        toolCallId,
        toolName: existing?.toolName ?? (typeof event.toolName === "string" ? event.toolName : "tool"),
        args: existing?.args,
        status: isError ? "error" : "done",
        result: event.result,
        isError,
      };
    }
    return { ...state, toolStates: { ...state.toolStates, [toolCallId]: nextState } };
  }
  return state;
}

export function mergeSubagentInfo(prev: SubagentInfo | undefined, next: SubagentInfo): SubagentInfo {
  if (!prev) return { ...next };
  return {
    ...prev,
    ...next,
    agent: next.agent || prev.agent,
    agentSource: next.agentSource ?? prev.agentSource,
    description: next.description ?? prev.description,
    task: next.task ?? prev.task,
    assignment: next.assignment ?? prev.assignment,
    sessionFile: next.sessionFile ?? prev.sessionFile,
    parentToolCallId: next.parentToolCallId ?? prev.parentToolCallId,
    durationMs: next.durationMs ?? prev.durationMs,
    toolCount: next.toolCount ?? prev.toolCount,
    currentTool: next.currentTool ?? prev.currentTool,
    lastIntent: next.lastIntent ?? prev.lastIntent,
    detached: next.detached ?? prev.detached,
    vibeTier: next.vibeTier ?? prev.vibeTier,
    vibeState: next.vibeState ?? prev.vibeState,
  };
}

export function subagentInfoFromTranscript(
  transcript: SessionSubagentTranscript,
  index: number,
): SubagentInfo {
  return {
    id: transcript.id,
    index,
    agent: transcript.agent,
    status: transcript.status,
    task: transcript.task,
    sessionFile: transcript.sessionFile,
    parentToolCallId: transcript.parentToolCallId,
    lastUpdate: transcript.updatedAt,
    durationMs: transcript.durationMs,
    ...(transcript.vibeTier
      ? { vibeTier: transcript.vibeTier, description: `vibe ${transcript.vibeTier} session` }
      : {}),
    ...(transcript.vibeState ? { vibeState: transcript.vibeState } : {}),
  };
}

export function cleanSubagentTaskText(text: string | undefined): string {
  return (text ?? "").replace(ASSIGNMENT_PREFIX, "").trim();
}

export function subagentTaskText(info: Pick<SubagentInfo, "assignment" | "task" | "description">): string {
  return cleanSubagentTaskText(info.assignment || info.task || info.description || "");
}

export function subagentRole(info: Pick<SubagentInfo, "agent" | "description">): string {
  const agent = info.agent?.trim() || t("子代理");
  if (agent === "task" && info.description?.trim()) return info.description.trim();
  return agent;
}

export function subagentName(info: Pick<SubagentInfo, "id" | "agent" | "description">): string {
  const role = subagentRole(info);
  return info.id && info.id !== role ? info.id : "";
}

export function isSubagentActive(status: SubagentStatus): boolean {
  return status === "pending" || status === "running";
}

export function subagentStatusText(status: SubagentStatus): string {
  switch (status) {
    case "pending":
      return t("等待中");
    case "running":
      return t("执行中");
    case "completed":
      return t("已完成");
    case "failed":
      return t("失败");
    case "aborted":
      return t("已取消");
  }
}

function messageSignature(msg: UiMessage | RawMessage): string {
  return JSON.stringify([
    msg.role,
    msg.content,
    msg.timestamp ?? null,
    msg.toolCallId ?? null,
    msg.toolName ?? null,
    msg.isError ?? false,
    msg.errorMessage ?? null,
  ]);
}

/** Combine a fetched transcript with the live event tail without duplicating persisted messages. */
export function mergeSubagentMessages(
  history: RawMessage[],
  live: UiMessage[],
  subagentId: string,
): UiMessage[] {
  const persisted = history.map((msg, index) => toUiMessage(msg, `sub:${subagentId}:hist:${index}`));
  if (persisted.length === 0) return live;
  if (live.length === 0) return persisted;
  const lastSignature = messageSignature(persisted[persisted.length - 1]);
  let match = -1;
  for (let i = live.length - 1; i >= 0; i--) {
    if (messageSignature(live[i]) === lastSignature) {
      match = i;
      break;
    }
  }
  return match >= 0 ? [...persisted, ...live.slice(match + 1)] : [...persisted, ...live];
}
