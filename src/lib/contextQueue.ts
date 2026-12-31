export type QueueKind = "steering" | "followUp";

export interface QueueSnapshot {
  steering: string[];
  followUp: string[];
}

export interface QueueItem {
  queue: QueueKind;
  label: string;
  text: string;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

/** Normalize `get_state.queuedMessages` / `queue_update` payloads without altering chip text. */
export function parseQueueSnapshot(value: unknown): QueueSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return { steering: [], followUp: [] };
  const record = value as Record<string, unknown>;
  return { steering: stringArray(record.steering), followUp: stringArray(record.followUp) };
}

export function queueItems(snapshot: QueueSnapshot | undefined): QueueItem[] {
  if (!snapshot) return [];
  return [
    ...snapshot.steering.map((text) => ({ queue: "steering" as const, label: "插话", text })),
    ...snapshot.followUp.map((text) => ({ queue: "followUp" as const, label: "排队", text })),
  ];
}

/** `remove_queued_message` matches the queue-chip text exactly. */
export function queueContains(snapshot: QueueSnapshot | undefined, queue: QueueKind, message: string): boolean {
  return snapshot ? snapshot[queue].includes(message) : false;
}

export function fastModeDisabledReason(supported: boolean | undefined, enabled: boolean | undefined): string {
  if (enabled) return "";
  if (supported === false) return "当前模型不支持 Fast 模式";
  return "";
}

export function slowModeDisabledReason(supported: boolean | undefined, enabled: boolean | undefined): string {
  if (enabled) return "";
  if (supported === false) return "当前模型不支持 Slow 模式";
  return "";
}

export interface CompactionEndInfo {
  kind: "success" | "info" | "error";
  message: string;
}

export function compactionEndMessage(frame: Record<string, unknown>): CompactionEndInfo {
  const error = typeof frame.errorMessage === "string" ? frame.errorMessage.trim() : "";
  if (frame.aborted === true) return { kind: "info", message: "上下文压缩已中止" };
  if (frame.skipped === true) return { kind: "info", message: error || "没有可压缩的内容" };
  if (error) return { kind: "error", message: error };
  return { kind: "success", message: "上下文已压缩" };
}
