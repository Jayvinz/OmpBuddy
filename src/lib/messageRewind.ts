import type { BranchMessage, ContentBlock, NavigateTreeResult, UiMessage } from "../types";
import { t } from "./i18n";

const MAX_MAPPED_USER_MESSAGES = 500;

function blockText(block: ContentBlock): string | null {
  if (block.type !== "text") return null;
  if (!("text" in block) || typeof block.text !== "string") return null;
  return block.text;
}

function userText(message: UiMessage): string {
  let text = "";
  for (const block of message.content) {
    const part = blockText(block);
    if (part !== null) text += part;
  }
  return text;
}

export function assignBranchEntryIds(
  uiMessages: readonly UiMessage[],
  branchMessages: readonly BranchMessage[],
): Record<string, string> {
  const queues = new Map<string, string[]>();
  for (const item of branchMessages) {
    if (!item || typeof item.entryId !== "string" || !item.entryId || typeof item.text !== "string") continue;
    const queue = queues.get(item.text);
    if (queue) queue.push(item.entryId);
    else queues.set(item.text, [item.entryId]);
  }
  const ids: Record<string, string> = {};
  let mapped = 0;
  for (const message of uiMessages) {
    if (message.role !== "user") continue;
    const text = userText(message);
    if (!text) continue;
    if (mapped >= MAX_MAPPED_USER_MESSAGES) break;
    mapped += 1;
    const queue = queues.get(text);
    if (!queue || queue.length === 0) continue;
    ids[message.key] = queue.shift() as string;
  }
  return ids;
}

/**
 * `get_branch_messages` lists user messages across the whole session tree, including abandoned
 * branches. Restrict it to the current leaf's parent chain before text-based mapping so repeated
 * text after a rewind cannot bind to an old entry on a hidden branch.
 */
export function filterBranchMessages(
  branchMessages: readonly BranchMessage[],
  entries: readonly unknown[],
  leafId: unknown,
): BranchMessage[] {
  if (typeof leafId !== "string" || !leafId) return [];
  const records = new Map<string, Record<string, unknown>>();
  for (const raw of entries) {
    if (typeof raw !== "object" || raw === null) continue;
    const record = raw as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id) continue;
    records.set(record.id, record);
  }
  if (!records.has(leafId)) return [...branchMessages];
  const chain: Array<Record<string, unknown>> = [];
  const seen = new Set<string>();
  let cursor: string | null = leafId;
  while (cursor && !seen.has(cursor)) {
    seen.add(cursor);
    const record = records.get(cursor);
    if (!record) break;
    chain.push(record);
    cursor = typeof record.parentId === "string" ? record.parentId : null;
  }
  chain.reverse();
  let start = 0;
  for (let index = chain.length - 1; index >= 0; index -= 1) {
    const entry = chain[index];
    if (entry.type === "reset_boundary") {
      start = index + 1;
      break;
    }
    if (entry.type === "compaction") {
      const firstKept = typeof entry.firstKeptEntryId === "string" ? entry.firstKeptEntryId : "";
      const keptIndex = firstKept
        ? chain.findIndex((candidate, candidateIndex) => candidateIndex < index && candidate.id === firstKept)
        : -1;
      start = keptIndex >= 0 ? keptIndex : index + 1;
      break;
    }
  }
  const branch = new Set<string>();
  for (const entry of chain.slice(start)) {
    if (typeof entry.id === "string") branch.add(entry.id);
  }
  return branchMessages.filter((item) => branch.has(item.entryId));
}

export function parseNavigateTreeResult(raw: unknown): NavigateTreeResult | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  if (typeof record.cancelled !== "boolean") return null;
  const result: NavigateTreeResult = {
    cancelled: record.cancelled,
    aborted: record.aborted === true,
  };
  if (typeof record.editorText === "string" && record.editorText.length > 0) {
    result.editorText = record.editorText;
  }
  return result;
}

function errorCode(err: unknown): unknown {
  if (typeof err !== "object" || err === null || !("code" in err)) return undefined;
  return err.code;
}

export function rewindErrorText(err: unknown): string {
  const code = errorCode(err);
  if (code === "session_busy") return t("会话正忙，请等待当前回合结束");
  if (code === "entry_not_found") return t("消息节点不存在，请刷新会话后重试");
  return err instanceof Error ? err.message : String(err);
}
