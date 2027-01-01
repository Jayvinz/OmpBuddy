import * as fsp from "node:fs/promises";
import type { Dirent } from "node:fs";
import * as path from "node:path";
import { FILE_SEARCH_IGNORED_DIRS } from "./search";

export interface MentionSearchEntry {
  type: "file" | "folder";
  relativePath: string;
  fileName?: string;
  folderName?: string;
}

export interface MentionScanResult {
  entries: MentionSearchEntry[];
  truncated: boolean;
}

export interface MentionSearchResult {
  results: MentionSearchEntry[];
  truncated: boolean;
}

export interface MentionScanOptions {
  maxEntries?: number;
  maxDepth?: number;
}

const MENTION_SCAN_MAX_ENTRIES = 8000;
const MENTION_SCAN_MAX_DEPTH = 12;
const MENTION_SEARCH_DEFAULT_LIMIT = 100;
const MENTION_SEARCH_MAX_LIMIT = 200;
const MENTION_CACHE_TTL_MS = 10_000;
const MENTION_CACHE_MAX_KEYS = 8;

interface CacheEntry {
  at: number;
  scan: MentionScanResult;
}

const scanCache = new Map<string, CacheEntry>();

function cacheKey(workspace: string): string {
  const resolved = path.resolve(workspace);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function compareNames(left: string, right: string): number {
  return left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
}

function entryName(entry: MentionSearchEntry): string {
  return entry.fileName ?? entry.folderName ?? "";
}

function depthOf(relativePath: string): number {
  let depth = 0;
  for (const char of relativePath) {
    if (char === "/") depth += 1;
  }
  return depth;
}

function compareEmptyQueryEntries(left: MentionSearchEntry, right: MentionSearchEntry): number {
  const depth = depthOf(left.relativePath) - depthOf(right.relativePath);
  if (depth !== 0) return depth;
  if (left.type !== right.type) return left.type === "folder" ? -1 : 1;
  return compareNames(left.relativePath, right.relativePath);
}

function matchRank(entry: MentionSearchEntry, needle: string): number | null {
  const name = entryName(entry).toLowerCase();
  const relative = entry.relativePath.toLowerCase();
  if (name === needle) return 0;
  if (name.startsWith(needle)) return 1;
  if (name.includes(needle)) return 2;
  if (relative.startsWith(needle)) return 3;
  if (relative.includes(needle)) return 4;
  return null;
}

export async function collectMentionEntries(
  workspace: string,
  options: MentionScanOptions = {},
): Promise<MentionScanResult> {
  const raw = String(workspace ?? "").trim();
  if (!raw) return { entries: [], truncated: false };
  const root = path.resolve(raw);
  const maxEntries = options.maxEntries ?? MENTION_SCAN_MAX_ENTRIES;
  const maxDepth = options.maxDepth ?? MENTION_SCAN_MAX_DEPTH;
  const entries: MentionSearchEntry[] = [];
  let visited = 0;
  let truncated = false;

  const stat = await fsp.stat(root);
  if (!stat.isDirectory()) throw new Error("Workspace path is not a directory");

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (truncated) return;
    if (depth > maxDepth) {
      truncated = true;
      return;
    }
    let dirents: Dirent[];
    try {
      dirents = await fsp.readdir(dir, { withFileTypes: true });
    } catch (err) {
      if (depth === 0) throw err;
      truncated = true;
      return;
    }
    dirents.sort((left, right) => compareNames(left.name, right.name));
    for (const dirent of dirents) {
      if (truncated) return;
      if (dirent.isSymbolicLink()) continue;
      const name = dirent.name;
      const full = path.join(dir, name);
      const relativePath = path.relative(root, full).replace(/\\/g, "/");
      if (!relativePath) continue;
      if (dirent.isDirectory()) {
        if (FILE_SEARCH_IGNORED_DIRS.has(name.toLowerCase())) continue;
        if (visited >= maxEntries) {
          truncated = true;
          return;
        }
        visited += 1;
        entries.push({ type: "folder", relativePath, folderName: name });
        await walk(full, depth + 1);
        continue;
      }
      if (!dirent.isFile()) continue;
      if (visited >= maxEntries) {
        truncated = true;
        return;
      }
      visited += 1;
      entries.push({ type: "file", relativePath, fileName: name });
    }
  };

  await walk(root, 0);
  return { entries, truncated };
}

function normalizeMentionQuery(query: string): string {
  return String(query ?? "")
    .replace(/\\/g, "/")
    .trim()
    .replace(/^\.\/+/, "")
    .toLowerCase();
}

function filterMentionEntriesWithMeta(
  entries: MentionSearchEntry[],
  query: string,
  limit: number = MENTION_SEARCH_DEFAULT_LIMIT,
): MentionSearchResult {
  const needle = normalizeMentionQuery(query);
  const safeLimit = Number.isFinite(limit)
    ? Math.max(1, Math.min(Math.trunc(limit), MENTION_SEARCH_MAX_LIMIT))
    : MENTION_SEARCH_DEFAULT_LIMIT;
  if (!needle) {
    const sorted = [...entries].sort(compareEmptyQueryEntries);
    return { results: sorted.slice(0, safeLimit), truncated: sorted.length > safeLimit };
  }
  const ranked: Array<{ entry: MentionSearchEntry; rank: number; depth: number }> = [];
  for (const entry of entries) {
    const rank = matchRank(entry, needle);
    if (rank === null) continue;
    ranked.push({ entry, rank, depth: depthOf(entry.relativePath) });
  }
  ranked.sort((left, right) => {
    if (left.rank !== right.rank) return left.rank - right.rank;
    if (left.depth !== right.depth) return left.depth - right.depth;
    if (left.entry.type !== right.entry.type) return left.entry.type === "folder" ? -1 : 1;
    return compareNames(left.entry.relativePath, right.entry.relativePath);
  });
  return {
    results: ranked.slice(0, safeLimit).map((item) => item.entry),
    truncated: ranked.length > safeLimit,
  };
}

export function filterMentionEntries(
  entries: MentionSearchEntry[],
  query: string,
  limit: number = MENTION_SEARCH_DEFAULT_LIMIT,
): MentionSearchEntry[] {
  return filterMentionEntriesWithMeta(entries, query, limit).results;
}

export async function searchMentionFiles(
  workspace: string,
  query: string,
  limit?: number,
): Promise<MentionSearchResult> {
  const raw = String(workspace ?? "").trim();
  if (!raw) return { results: [], truncated: false };
  const needle = String(query ?? "");
  const key = cacheKey(raw);
  const now = Date.now();
  const cached = scanCache.get(key);
  const useCache = needle.trim() !== "";
  let scan: MentionScanResult;
  if (cached && useCache && now - cached.at < MENTION_CACHE_TTL_MS) {
    scan = cached.scan;
  } else {
    scan = await collectMentionEntries(raw);
    scanCache.delete(key);
    scanCache.set(key, { at: now, scan });
    while (scanCache.size > MENTION_CACHE_MAX_KEYS) {
      const oldest = scanCache.keys().next().value;
      if (oldest === undefined) break;
      scanCache.delete(oldest);
    }
  }
  const filtered = filterMentionEntriesWithMeta(scan.entries, needle, limit);
  return { results: filtered.results, truncated: scan.truncated || filtered.truncated };
}

export function invalidateMentionSearchCache(workspace?: string): void {
  if (!workspace) {
    scanCache.clear();
    return;
  }
  scanCache.delete(cacheKey(workspace));
}
