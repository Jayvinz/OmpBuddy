import type { ContentBlock, ToolCallBlock, UiMessage } from "../types";
import { isRecord } from "./messages";

export type AstEditState = "pending" | "applied" | "discarded" | "noop" | "error";
export type EditResolution = "applied" | "discarded" | "error";

export interface AstEditSummary {
  state: AstEditState;
  totalReplacements: number;
  filesTouched: number;
  files: string[];
}

function isToolCallBlock(block: ContentBlock): block is ToolCallBlock {
  return block.type === "toolCall" && typeof block.id === "string" && typeof block.name === "string";
}

function textOfContent(content: unknown): string {
  if (!Array.isArray(content)) return typeof content === "string" ? content : "";
  return content
    .flatMap((block) => (isRecord(block) && block.type === "text" && typeof block.text === "string" ? [block.text] : []))
    .join("\n");
}

/** Summarize an ast_edit tool result (preview, no-op, or error). */
export function parseAstEditResult(text: string, details?: unknown, isError?: boolean): AstEditSummary | null {
  const record = isRecord(details) ? details : {};
  const trimmed = text.trim();
  const countMatch = trimmed.match(/\b(\d+)\s+replacements?\b/);
  const totalReplacements =
    typeof record.totalReplacements === "number"
      ? record.totalReplacements
      : countMatch
        ? Number(countMatch[1])
        : 0;
  const filesTouched = typeof record.filesTouched === "number" ? record.filesTouched : 0;
  const files = Array.isArray(record.files)
    ? record.files.filter((file): file is string => typeof file === "string")
    : [];
  const summary: AstEditSummary = { state: "noop", totalReplacements, filesTouched, files };
  if (isError) return { ...summary, state: "error" };
  if (trimmed.startsWith("Staged as a proposal")) return { ...summary, state: "pending" };
  if (trimmed.startsWith("Applied ")) return { ...summary, state: "applied" };
  if (trimmed.startsWith("Discarded:") || trimmed.startsWith("Nothing to reject")) {
    return { ...summary, state: "discarded" };
  }
  if (trimmed.startsWith("No replacements made")) return summary;
  if (record.applied === true) return { ...summary, state: "applied" };
  if (record.applied === false && totalReplacements > 0) return { ...summary, state: "pending" };
  if (record.applied === false) return summary;
  return null;
}

/** Map an ast_edit toolCallId to the later resolve/reject result that finalized it. */
export function collectEditResolutions(messages: UiMessage[]): Map<string, EditResolution> {
  const map = new Map<string, EditResolution>();
  const pending: string[] = [];
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const block of message.content) {
        if (isToolCallBlock(block) && block.name === "ast_edit") pending.push(block.id);
      }
      continue;
    }
    if (message.role !== "toolResult" || !isRecord(message.details)) continue;
    const candidates: Array<{ details: Record<string, unknown>; failed: boolean }> = [
      { details: message.details, failed: !!message.isError },
    ];
    if (Array.isArray(message.details.toolCommands)) {
      for (const dispatch of message.details.toolCommands) {
        if (!isRecord(dispatch) || !isRecord(dispatch.inner)) continue;
        candidates.push({
          details: dispatch.inner,
          failed: message.isError === true || (typeof dispatch.exitCode === "number" && dispatch.exitCode !== 0),
        });
      }
    }
    for (const { details, failed } of candidates) {
      const { sourceToolName, action } = details;
      if (sourceToolName !== "ast_edit" || (action !== "apply" && action !== "discard")) continue;
      const toolCallId = pending.pop();
      if (!toolCallId) continue;
      if (action === "discard") map.set(toolCallId, "discarded");
      else map.set(toolCallId, failed ? "error" : "applied");
    }
  }
  return map;
}

export interface ConflictBlock {
  id: number;
  range?: string;
  ours: string;
  base?: string;
  theirs: string;
}

function trimSection(lines: string[]): string {
  let end = lines.length;
  while (end > 0 && lines[end - 1].trim() === "") end -= 1;
  let start = 0;
  while (start < end && lines[start].trim() === "") start += 1;
  return lines.slice(start, end).join("\n");
}

/** Parse conflict blocks from read output (omp's `<path>:conflicts` preview or standard merge markers). */
export function parseConflictBlocks(text: string): ConflictBlock[] {
  const lines = text.split(/\r?\n/);
  const blocks: ConflictBlock[] = [];
  let i = 0;
  while (i < lines.length) {
    const header = lines[i].match(/^──── #(\d+)\s+(.+?)\s+────$/);
    if (!header) {
      i += 1;
      continue;
    }
    const id = Number(header[1]);
    const range = header[2].trim();
    let ours: string[] = [];
    let base: string[] | undefined;
    let theirs: string[] = [];
    let section: "ours" | "base" | "theirs" | null = null;
    i += 1;
    while (i < lines.length && !/^──── #\d+/.test(lines[i])) {
      const line = lines[i];
      if (line === "<<< ours") {
        section = "ours";
        i += 1;
        continue;
      }
      if (line === ">>> theirs") {
        section = "theirs";
        i += 1;
        continue;
      }
      if (line.startsWith("=== base")) {
        section = "base";
        base = [];
        i += 1;
        continue;
      }
      if (section === "ours") ours.push(line);
      else if (section === "base" && base) base.push(line);
      else if (section === "theirs") theirs.push(line);
      i += 1;
    }
    blocks.push({
      id,
      range,
      ours: trimSection(ours),
      ...(base !== undefined ? { base: trimSection(base) } : {}),
      theirs: trimSection(theirs),
    });
  }
  if (blocks.length > 0) return blocks;

  let id = 1;
  i = 0;
  while (i < lines.length) {
    if (!lines[i].startsWith("<<<<<<<")) {
      i += 1;
      continue;
    }
    const ours: string[] = [];
    const base: string[] = [];
    let theirs: string[] = [];
    let hasBase = false;
    i += 1;
    while (i < lines.length && !lines[i].startsWith("=======") && !lines[i].startsWith("|||||||")) {
      ours.push(lines[i]);
      i += 1;
    }
    if (lines[i]?.startsWith("|||||||")) {
      hasBase = true;
      i += 1;
      while (i < lines.length && !lines[i].startsWith("=======")) {
        base.push(lines[i]);
        i += 1;
      }
    }
    if (lines[i]?.startsWith("=======")) i += 1;
    while (i < lines.length && !lines[i].startsWith(">>>>>>>")) {
      theirs.push(lines[i]);
      i += 1;
    }
    if (lines[i]?.startsWith(">>>>>>>")) i += 1;
    blocks.push({
      id: id++,
      ours: trimSection(ours),
      ...(hasBase ? { base: trimSection(base) } : {}),
      theirs: trimSection(theirs),
    });
  }
  return blocks;
}

export interface ConflictSummaryEntry {
  id: number;
  range: string;
}

/** Parse the compact `<path>:conflicts` summary lines (`#1  L1-L5 (3-way)`). */
export function parseConflictSummary(text: string): ConflictSummaryEntry[] {
  if (!/unresolved conflicts?\b/i.test(text)) return [];
  const entries: ConflictSummaryEntry[] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = line.match(/^\s*#\s*(\d+)\s+(L\S+)(?:\s+\(3-way\))?\s*$/);
    if (match) entries.push({ id: Number(match[1]), range: match[2] });
  }
  return entries;
}

/** Conflict ids resolved by successful `write` calls to `conflict://N` / `conflict://*`. */
export function collectResolvedConflictIds(messages: UiMessage[]): Set<number> {
  const ids = new Set<number>();
  const callIds = new Map<string, number[]>();
  for (const message of messages) {
    if (message.role === "assistant") {
      for (const block of message.content) {
        if (!isToolCallBlock(block) || block.name !== "write" || !isRecord(block.arguments)) continue;
        const target = typeof block.arguments.path === "string" ? block.arguments.path : "";
        if (target === "conflict://*") {
          const content = typeof block.arguments.content === "string" ? block.arguments.content : "";
          const resolved = content
            .split(/\r?\n/)
            .map((line) => line.match(/^\s*(?:\d+:\s*)?(\d+):\s*@(?:ours|theirs|base|both)\s*$/))
            .flatMap((match) => (match ? [Number(match[1])] : []));
          callIds.set(block.id, resolved);
          continue;
        }
        const match = target.match(/^conflict:\/\/(\d+)$/);
        if (match) callIds.set(block.id, [Number(match[1])]);
      }
      continue;
    }
    if (message.role !== "toolResult" || message.isError || !message.toolCallId) continue;
    const text = textOfContent(message.content);
    if (text.startsWith("Resolved ")) {
      for (const id of callIds.get(message.toolCallId) ?? []) ids.add(id);
    }
    for (const match of text.matchAll(/Resolved conflict #(\d+)/g)) ids.add(Number(match[1]));
  }
  return ids;
}
