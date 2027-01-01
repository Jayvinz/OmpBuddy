/// <reference lib="es2024.promise" />
import type { FsMentionEntry, FsMentionSearchResult } from "../types";

export interface MentionTrigger {
  start: number;
  query: string;
}

export type MentionEntryType = "file" | "folder";

export interface MentionGroupInfo {
  id: string;
  label: string;
}

export interface MentionSuggestion {
  id: string;
  type: MentionEntryType;
  label: string;
  relativePath: string;
  description?: string;
  group?: MentionGroupInfo;
}

export interface MentionSourceResult {
  suggestions: MentionSuggestion[];
  incomplete: boolean;
  failed: boolean;
  complete: boolean;
}

export interface MentionGroupView {
  groupId: string;
  groupLabel: string;
  items: MentionSuggestion[];
}

export interface MentionView {
  items: MentionSuggestion[];
  failed: boolean;
  incomplete: boolean;
}

export interface MentionInsertion {
  value: string;
  caret: number;
}

export type MentionSearch = (query: string, limit: number) => Promise<FsMentionSearchResult>;

export interface FileMentionSourceOptions {
  search: MentionSearch;
  groupTitle: () => string;
  timeoutMs?: number;
}

export interface FileMentionSource {
  beginTrigger(): void;
  fetchSuggestions(input: { text: string }): Promise<MentionSourceResult>;
}

const FILE_MENTION_SOURCE_ID = "file";
const FILE_MENTION_SEARCH_LIMIT = 100;
const FILE_MENTION_IN_FLIGHT_TIMEOUT_MS = 8000;
const MENTION_TRIGGER_SCAN_LIMIT = 512;

const CARET_BOUNDARY = /[\s\u200B]/;
const MENTION_BOUNDARY_BEFORE = /[\s([{<"'`]/;
const LEADING_PUNCTUATION = /^[`"'([{<]/;
const TRAILING_PUNCTUATION = /[)\]}>.,;:!?"'`]$/;

/** Detect an `@` token ending at the caret; a token stops at whitespace and needs a boundary after the caret. */
export function getMentionTrigger(value: string, caret: number): MentionTrigger | null {
  const point = Math.max(0, Math.min(caret, value.length));
  if (point < value.length && !CARET_BOUNDARY.test(value[point])) return null;
  const min = Math.max(0, point - MENTION_TRIGGER_SCAN_LIMIT);
  let start = point;
  while (start > min && !/\s/.test(value[start - 1])) start -= 1;
  const at = value.lastIndexOf("@", point - 1);
  if (at < start) return null;
  return { start: at, query: value.slice(at + 1, point) };
}

function basenameOf(value: string): string {
  const normalized = value.replace(/\\/g, "/").replace(/\/+$/, "");
  const slash = normalized.lastIndexOf("/");
  return slash >= 0 ? normalized.slice(slash + 1) : normalized;
}

function describeParent(pathValue: string, label: string): string | undefined {
  const normalized = pathValue.replace(/\\/g, "/");
  const slash = normalized.lastIndexOf("/");
  if (slash < 0 || normalized === label) return undefined;
  return normalized.slice(0, slash + 1);
}

/** Mirror WorkBuddy's mapFileMentionSuggestion for file and folder search entries. */
export function mapFileMentionEntry(entry: FsMentionEntry): MentionSuggestion | null {
  const type: MentionEntryType = entry.type === "folder" ? "folder" : "file";
  const rawLabel = type === "folder" ? entry.folderName ?? entry.fileName : entry.fileName ?? entry.folderName;
  const label = rawLabel?.trim();
  if (!label) return null;
  const relativePath = (entry.relativePath || basenameOf(label)).replace(/\\/g, "/").replace(/^\/+/, "");
  if (!relativePath) return null;
  const description = describeParent(relativePath, label);
  return {
    id: relativePath,
    type,
    label,
    relativePath,
    ...(description ? { description } : {}),
  };
}

/** Deduplicate mapped entries by relative path and type, as WorkBuddy's searchFiles does. */
export function mapFileMentionEntries(entries: FsMentionEntry[]): MentionSuggestion[] {
  const seen = new Set<string>();
  const suggestions: MentionSuggestion[] = [];
  for (const entry of entries) {
    const suggestion = mapFileMentionEntry(entry);
    if (!suggestion) continue;
    const key = `${suggestion.id}|${suggestion.type}`;
    if (seen.has(key)) continue;
    seen.add(key);
    suggestions.push(suggestion);
  }
  return suggestions;
}

export function withFileGroup(suggestions: MentionSuggestion[], groupTitle: string): MentionSuggestion[] {
  if (suggestions.length === 0) return suggestions;
  const group: MentionGroupInfo = {
    id: FILE_MENTION_SOURCE_ID,
    label: `${groupTitle} (${suggestions.length})`,
  };
  return suggestions.map((suggestion) => ({ ...suggestion, group }));
}

export function groupMentionItems(items: MentionSuggestion[]): MentionGroupView[] {
  const group = items[0]?.group;
  if (!group) return [];
  return [{ groupId: group.id, groupLabel: group.label, items }];
}

interface MentionSearchOutcome {
  suggestions: MentionSuggestion[];
  incomplete: boolean;
  failed: boolean;
  complete: boolean;
}

/** File mention source mirroring WorkBuddy's createFileMentionSource cache and in-flight behavior. */
export function createFileMentionSource(options: FileMentionSourceOptions): FileMentionSource {
  const limit = FILE_MENTION_SEARCH_LIMIT;
  const timeoutMs = options.timeoutMs ?? FILE_MENTION_IN_FLIGHT_TIMEOUT_MS;
  let triggerGeneration = 0;
  let requestSeq = 0;
  let cache: { query: string; suggestions: MentionSuggestion[] } | null = null;
  let inFlight: Promise<MentionSearchOutcome> | null = null;

  const grouped = (suggestions: MentionSuggestion[]): MentionSuggestion[] =>
    withFileGroup(suggestions, options.groupTitle());

  const narrow = (query: string): MentionSuggestion[] | undefined => {
    if (!cache) return undefined;
    const lower = query.toLowerCase();
    if (!lower.includes(cache.query)) return undefined;
    if (lower === cache.query) return cache.suggestions;
    const narrowed = cache.suggestions.filter((suggestion) => suggestion.label.toLowerCase().includes(lower));
    return narrowed.length > 0 ? narrowed : undefined;
  };

  const waitFor = (promise: Promise<MentionSearchOutcome>): Promise<void> => {
    const { promise: wait, resolve } = Promise.withResolvers<void>();
    const timer = setTimeout(resolve, timeoutMs);
    promise.then(() => resolve(), () => resolve());
    return wait.finally(() => {
      clearTimeout(timer);
      if (inFlight === promise) inFlight = null;
    });
  };

  const runSearch = async (query: string): Promise<MentionSearchOutcome> => {
    try {
      const raw = await options.search(query, limit);
      const results = Array.isArray(raw.results) ? raw.results : [];
      const suggestions = mapFileMentionEntries(results);
      const truncated = raw.truncated === true;
      return {
        suggestions,
        incomplete: truncated,
        failed: false,
        complete: !truncated && results.length < limit,
      };
    } catch {
      return { suggestions: [], incomplete: false, failed: true, complete: false };
    }
  };

  return {
    beginTrigger() {
      cache = null;
      triggerGeneration += 1;
      inFlight = null;
    },
    async fetchSuggestions(input) {
      const query = input.text.startsWith("@") ? input.text.slice(1) : input.text;
      const requestId = ++requestSeq;
      const generation = triggerGeneration;
      const cached = narrow(query);
      if (cached) {
        return { suggestions: grouped(cached), incomplete: false, failed: false, complete: true };
      }
      while (query && inFlight) {
        await waitFor(inFlight);
        if (requestId !== requestSeq) {
          return { suggestions: [], incomplete: false, failed: false, complete: false };
        }
        const retry = narrow(query);
        if (retry) {
          return { suggestions: grouped(retry), incomplete: false, failed: false, complete: true };
        }
      }
      const promise = runSearch(query);
      if (query) {
        inFlight = promise;
        void promise.then(() => {
          if (inFlight === promise) inFlight = null;
        });
      }
      const outcome = await promise;
      if (outcome.complete && query && generation === triggerGeneration) {
        cache = { query: query.toLowerCase(), suggestions: outcome.suggestions };
      }
      if (outcome.failed) {
        return { suggestions: outcome.suggestions, incomplete: false, failed: true, complete: false };
      }
      if (outcome.incomplete) {
        return {
          suggestions: grouped(outcome.suggestions),
          incomplete: true,
          failed: false,
          complete: false,
        };
      }
      return {
        suggestions: grouped(outcome.suggestions),
        incomplete: false,
        failed: false,
        complete: outcome.complete,
      };
    },
  };
}

function formatMentionPath(pathValue: string): string {
  const normalized = pathValue.replace(/\\/g, "/");
  const needsQuote =
    /[\s@]/.test(normalized) ||
    LEADING_PUNCTUATION.test(normalized) ||
    TRAILING_PUNCTUATION.test(normalized);
  if (!needsQuote) return normalized;
  const quote = !normalized.includes('"') ? '"' : !normalized.includes("'") ? "'" : '"';
  return `${quote}${normalized}${quote}`;
}

/** Replace the active `@` token with an `@path` mention understood by omp's auto-read. */
export function applyMention(value: string, triggerStart: number, caret: number, path: string): MentionInsertion {
  const from = Math.max(0, Math.min(triggerStart, value.length));
  const to = Math.max(from, Math.min(caret, value.length));
  const pathToken = formatMentionPath(path);
  const token = `@${pathToken}`;
  const before = value.slice(0, from);
  const after = value.slice(to);
  const lead = before.length > 0 && !MENTION_BOUNDARY_BEFORE.test(before[before.length - 1]) ? " " : "";
  const hasLeadingSpace = /^\s/.test(after);
  const trail = after.length === 0 || !hasLeadingSpace ? " " : "";
  const caretOffset = hasLeadingSpace ? 1 : 0;
  return {
    value: `${before}${lead}${token}${trail}${after}`,
    caret: before.length + lead.length + token.length + trail.length + caretOffset,
  };
}

export function highlightMentionRanges(text: string, query: string): Array<[number, number]> {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const haystack = text.toLowerCase();
  const ranges: Array<[number, number]> = [];
  let cursor = 0;
  while (cursor <= haystack.length - needle.length) {
    const index = haystack.indexOf(needle, cursor);
    if (index < 0) break;
    ranges.push([index, index + needle.length]);
    cursor = index + Math.max(1, needle.length);
  }
  return ranges;
}
