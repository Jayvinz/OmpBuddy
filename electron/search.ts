import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import * as readline from "node:readline";
import type { CapabilitySnapshot } from "./capabilities";
import type { SessionInfo, SessionStatus } from "./sessions";
import { IGNORED_DIR_NAMES } from "./workspace-fs-core";
import { t } from "./i18n";

export type SearchCategory = "task" | "group" | "file" | "capability";

export const MATCH_LEVEL = {
  EXACT: 1,
  PREFIX: 2,
  PHRASE: 3,
  PARTIAL: 4,
  METADATA: 5,
  CONTENT: 6,
} as const;

export type SearchMatchLevel = (typeof MATCH_LEVEL)[keyof typeof MATCH_LEVEL];

export type HighlightRange = [number, number];

export interface SearchAnchor {
  sessionId?: string;
  sessionFile?: string;
  cwd?: string;
  groupCwd?: string;
  messageId?: string;
  matchKeyword?: string;
  workspace?: string;
  path?: string;
  capabilityKind?: "skill" | "expert" | "connector";
  name?: string;
}

export interface SearchMeta {
  updatedAt?: number;
  status?: string;
  workspace?: string;
  groupCwd?: string;
  taskCount?: number;
}

export interface SearchResult {
  category: SearchCategory;
  id: string;
  title: string;
  summary?: string;
  matchLevel: SearchMatchLevel;
  score: number;
  titleHighlights?: HighlightRange[];
  summaryHighlights?: HighlightRange[];
  anchor: SearchAnchor;
  meta?: SearchMeta;
}

export interface SearchGroup {
  category: SearchCategory;
  total: number;
  items: SearchResult[];
  hasMore: boolean;
  displayTotalFloor?: number;
}

export interface SearchResponse {
  groups: SearchGroup[];
  bestMatch?: SearchResult;
}

export interface SearchRequest {
  keyword: string;
  category?: SearchCategory;
  limit?: number;
  currentSessionId?: string;
  currentWorkspace?: string;
}

export interface SearchVisitInput {
  category: SearchCategory;
  id: string;
  title: string;
  summary?: string;
  anchor?: SearchAnchor;
  meta?: SearchMeta;
}

export interface SearchVisit extends SearchVisitInput {
  visitedAt: number;
  visitCount?: number;
}

export interface SearchSettings {
  workspaces: string[];
  workspaceNames?: Record<string, string>;
  pinnedItems?: Array<{ kind: "session" | "group"; id: string }>;
  defaultWorkspace?: string;
}

export interface SearchServiceDeps {
  userDataDir: string;
  getSettings: () => SearchSettings;
  listSessions: () => Promise<SessionInfo[]>;
  listCapabilities?: (workspace: string) => Promise<CapabilitySnapshot>;
  now?: () => number;
}

export const SEARCH_GROUP_PREVIEW_LIMIT = 3;
export const SEARCH_CATEGORY_PAGE_LIMIT = 50;
export const SEARCH_KEYWORD_MAX = 200;
export const RECENT_VISIT_MAX = 20;
export const RECENT_VISIT_DISPLAY_LIMIT = 10;

const SESSION_CACHE_TTL_MS = 2000;
const CONTENT_CACHE_TTL_MS = 5000;
const CONTENT_CACHE_MAX_KEYS = 8;
const CONTENT_SCAN_MAX_SESSIONS = 200;
const CONTENT_SCAN_BUDGET_MS = 3000;
const CONTENT_SCAN_CONCURRENCY = 4;
const CONTENT_MAX_LINE_BYTES = 512 * 1024;
const CONTENT_MAX_HITS_PER_SESSION = 3;
const FILE_CACHE_TTL_MS = 10000;
const FILE_SCAN_MAX_ENTRIES = 2000;
const FILE_SCAN_MAX_DEPTH = 8;
const FILE_SEARCH_MAX_RESULTS = 50;
const SUMMARY_BEFORE = 40;
const SUMMARY_AFTER = 160;

const CATEGORY_ORDER: SearchCategory[] = ["task", "group", "file", "capability"];
const SEARCH_CATEGORIES: ReadonlySet<string> = new Set(CATEGORY_ORDER);

const LEVEL_SCORE: Record<SearchMatchLevel, number> = {
  [MATCH_LEVEL.EXACT]: 1,
  [MATCH_LEVEL.PREFIX]: 0.85,
  [MATCH_LEVEL.PHRASE]: 0.7,
  [MATCH_LEVEL.PARTIAL]: 0.5,
  [MATCH_LEVEL.METADATA]: 0.4,
  [MATCH_LEVEL.CONTENT]: 0,
};

const SEGMENT_WEIGHT: Record<"user" | "assistant", number> = {
  user: 1,
  assistant: 0.6,
};

const STATUS_WEIGHT: Record<SessionStatus, number> = {
  working: 1,
  completed: 0.7,
  pending: 0.5,
  planning: 0.5,
  failed: 0.3,
};

export const FILE_SEARCH_IGNORED_DIRS: ReadonlySet<string> = new Set([
  ...Object.keys(IGNORED_DIR_NAMES).map((name) => name.toLowerCase()),
  "dist",
  "build",
  "out",
  "coverage",
  "target",
  "vendor",
  "venv",
  ".next",
  ".cache",
  "tmp",
  "temp",
  "logs",
  "__pycache__",
]);

const SYSTEM_REMINDER_RE = /<system-reminder[^>]*>[\s\S]*?<\/system-reminder>\s*/g;
const IMAGE_LOCAL_PATH_RE = /<image_local_path>[\s\S]*?<\/image_local_path>\s*/g;
const USER_QUERY_RE = /<user_query>([\s\S]*?)<\/user_query>/g;

const NORMALIZE_PAIRS: Array<[RegExp, string]> = [
  [/\uFF0C/g, ","],
  [/\u3002/g, "."],
  [/\uFF1B/g, ";"],
  [/\uFF1A/g, ":"],
  [/\u3010/g, "["],
  [/\u3011/g, "]"],
  [/\uFF08/g, "("],
  [/\uFF09/g, ")"],
  [/\uFF1F/g, "?"],
  [/\uFF01/g, "!"],
];

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function nonEmptyString(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

function normalizePathForCompare(value: string | undefined): string {
  const normalized = (value ?? "").replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function samePath(a: string | undefined, b: string | undefined): boolean {
  return !!a && !!b && normalizePathForCompare(a) === normalizePathForCompare(b);
}

function isCjkCodePoint(codePoint: number | undefined): boolean {
  if (codePoint === undefined) return false;
  return (
    (codePoint >= 0x4e00 && codePoint <= 0x9fff) ||
    (codePoint >= 0x3400 && codePoint <= 0x4dbf) ||
    (codePoint >= 0x20000 && codePoint <= 0x2a6df) ||
    (codePoint >= 0x2a700 && codePoint <= 0x2b73f) ||
    (codePoint >= 0x2b740 && codePoint <= 0x2b81f) ||
    (codePoint >= 0x2b820 && codePoint <= 0x2ceaf) ||
    (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
    (codePoint >= 0x3040 && codePoint <= 0x30ff) ||
    (codePoint >= 0xac00 && codePoint <= 0xd7af)
  );
}

export function isSingleCjkChar(value: string): boolean {
  const chars = Array.from(value.trim());
  return chars.length === 1 && isCjkCodePoint(chars[0].codePointAt(0));
}

export function normalizeSearchText(value: string): string {
  let out = value.toLowerCase();
  for (const [pattern, replacement] of NORMALIZE_PAIRS) out = out.replace(pattern, replacement);
  return out;
}

function tokenize(value: string): string[] {
  const normalized = normalizeSearchText(value);
  const tokens: string[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer) {
      tokens.push(buffer);
      buffer = "";
    }
  };
  for (const char of normalized) {
    if (isCjkCodePoint(char.codePointAt(0))) {
      flush();
      tokens.push(char);
    } else if (/[\p{L}\p{N}]/u.test(char)) {
      buffer += char;
    } else {
      flush();
    }
  }
  flush();
  return tokens;
}

export function classifyTitleLevel(text: string, keyword: string): SearchMatchLevel | undefined {
  const normalizedText = normalizeSearchText(text).trim();
  const normalizedKeyword = normalizeSearchText(keyword).trim();
  if (!normalizedText || !normalizedKeyword) return undefined;
  if (normalizedText === normalizedKeyword) return MATCH_LEVEL.EXACT;
  if (normalizedText.startsWith(normalizedKeyword)) return MATCH_LEVEL.PREFIX;
  if (normalizedText.includes(normalizedKeyword)) return MATCH_LEVEL.PHRASE;
  const textTokens = new Set(tokenize(text));
  const keywordTokens = tokenize(keyword);
  if (keywordTokens.length > 0 && keywordTokens.every((token) => textTokens.has(token))) {
    return MATCH_LEVEL.PARTIAL;
  }
  return undefined;
}

export function findHighlights(text: string, keyword: string): HighlightRange[] {
  const normalizedKeyword = normalizeSearchText(keyword).trim();
  if (!text || !normalizedKeyword) return [];
  const normalizedText = normalizeSearchText(text);
  const ranges: HighlightRange[] = [];
  let cursor = 0;
  while (true) {
    const index = normalizedText.indexOf(normalizedKeyword, cursor);
    if (index < 0) break;
    ranges.push([index, index + normalizedKeyword.length]);
    cursor = index + normalizedKeyword.length;
  }
  return ranges;
}

export function buildSummary(text: string, keyword: string): { summary: string; highlights: HighlightRange[] } {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return { summary: "", highlights: [] };
  const ranges = findHighlights(normalized, keyword);
  if (ranges.length === 0) return { summary: normalized.slice(0, 200), highlights: [] };
  const first = ranges[0];
  const last = ranges[ranges.length - 1];
  const start = Math.max(0, first[0] - SUMMARY_BEFORE);
  const end = Math.min(normalized.length, Math.max(last[1], first[0]) + SUMMARY_AFTER);
  const prefix = start > 0 ? "…" : "";
  const summary = `${prefix}${normalized.slice(start, end)}`;
  const offset = prefix.length - start;
  const highlights: HighlightRange[] = [];
  for (const [rangeStart, rangeEnd] of ranges) {
    if (rangeEnd <= start || rangeStart >= end) continue;
    const hitStart = Math.max(start, rangeStart) + offset;
    const hitEnd = Math.min(end, rangeEnd) + offset;
    if (hitEnd > hitStart) highlights.push([hitStart, hitEnd]);
  }
  return { summary, highlights };
}

export function sanitizeIndexableText(value: string): string {
  return value
    .replace(SYSTEM_REMINDER_RE, "")
    .replace(IMAGE_LOCAL_PATH_RE, "")
    .replace(USER_QUERY_RE, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export interface IndexedMessage {
  role: "user" | "assistant";
  text: string;
  messageId?: string;
}

export function extractMessageText(entry: unknown): IndexedMessage | null {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
  const record = entry as Record<string, unknown>;
  if (record.type !== "message") return null;
  const messageValue = record.message;
  if (typeof messageValue !== "object" || messageValue === null || Array.isArray(messageValue)) return null;
  const message = messageValue as Record<string, unknown>;
  const role = typeof message.role === "string" ? message.role.toLowerCase() : "";
  if (role !== "user" && role !== "assistant") return null;
  let raw = "";
  if (typeof message.content === "string") {
    raw = message.content;
  } else if (Array.isArray(message.content)) {
    for (const block of message.content) {
      if (typeof block !== "object" || block === null || Array.isArray(block)) continue;
      const blockRecord = block as Record<string, unknown>;
      if (blockRecord.type === "text" && typeof blockRecord.text === "string") {
        raw += raw ? ` ${blockRecord.text}` : blockRecord.text;
      }
    }
  }
  if (!raw) return null;
  const text = sanitizeIndexableText(raw);
  if (!text) return null;
  const messageId = nonEmptyString(record.id);
  return { role, text, ...(messageId ? { messageId } : {}) };
}

interface ContentHit {
  role: "user" | "assistant";
  text: string;
  messageId?: string;
  hitCount: number;
}

interface ContentCacheEntry {
  at: number;
  bySession: Map<string, ContentHit>;
}

interface ScanOutcome {
  hit: ContentHit | null;
  timedOut: boolean;
}

async function scanSessionFile(file: string, needle: string, deadline: number): Promise<ScanOutcome> {
  const stream = fs.createReadStream(file, { encoding: "utf8" });
  const reader = readline.createInterface({ input: stream, crlfDelay: Infinity });
  let hit: ContentHit | null = null;
  let hitCount = 0;
  let timedOut = false;
  try {
    for await (const line of reader) {
      if (Date.now() > deadline) {
        timedOut = true;
        break;
      }
      if (!line || line.length > CONTENT_MAX_LINE_BYTES || !line.includes('"message"')) continue;
      let parsed: unknown;
      try {
        parsed = JSON.parse(line);
      } catch {
        continue;
      }
      const message = extractMessageText(parsed);
      if (!message) continue;
      if (!normalizeSearchText(message.text).includes(needle)) continue;
      hitCount += 1;
      if (!hit || SEGMENT_WEIGHT[message.role] > SEGMENT_WEIGHT[hit.role]) {
        hit = { ...message, hitCount };
      }
      if (hitCount >= CONTENT_MAX_HITS_PER_SESSION) break;
    }
  } finally {
    reader.close();
    stream.destroy();
  }
  if (hit) hit.hitCount = hitCount;
  return { hit, timedOut };
}

function recencyScore(timestamp: number | undefined, now: number): number {
  if (!timestamp || timestamp <= 0) return 0;
  const days = Math.max(0, (now - timestamp) / 86_400_000);
  let score = Math.exp(-days / 30);
  if (days <= 7) score = Math.min(1, score + 0.2);
  return Math.min(1, score);
}

interface TaskScoreInput {
  titleLevel: SearchMatchLevel | undefined;
  contentHit: ContentHit | undefined;
  lastActivityAt: number | undefined;
  sameWorkspace: boolean;
  isCurrentSession: boolean;
  visitCount: number;
  status: SessionStatus | undefined;
  singleCjk: boolean;
  now: number;
}

function scoreTask(input: TaskScoreInput): number {
  const titleScore = input.titleLevel ? (LEVEL_SCORE[input.titleLevel] ?? 0) : 0;
  const contentScore = input.contentHit
    ? Math.min(1, input.contentHit.hitCount * 0.3) *
      SEGMENT_WEIGHT[input.contentHit.role] *
      (input.singleCjk ? 0.5 : 1)
    : 0;
  const recency = recencyScore(input.lastActivityAt, input.now);
  const ownership = Math.min(1, (input.sameWorkspace ? 1 : 0) + (input.isCurrentSession ? 0.3 : 0));
  const frequency = input.visitCount > 0 ? Math.min(1, input.visitCount / 10) : 0;
  const status = input.status ? (STATUS_WEIGHT[input.status] ?? 0.5) : 0.5;
  return clamp01(
    titleScore * 0.35 +
      contentScore * 0.25 +
      recency * 0.15 +
      ownership * 0.1 +
      frequency * 0.1 +
      status * 0.05,
  );
}

export function compareResults(left: SearchResult, right: SearchResult): number {
  if (left.matchLevel !== right.matchLevel) return left.matchLevel - right.matchLevel;
  return right.score - left.score;
}

function groupLabelFor(settings: SearchSettings, workspace: string): string {
  const names = settings.workspaceNames;
  if (names) {
    const direct = names[workspace]?.trim();
    if (direct) return direct;
    const key = normalizePathForCompare(workspace);
    for (const [candidate, value] of Object.entries(names)) {
      if (value.trim() && normalizePathForCompare(candidate) === key) return value.trim();
    }
  }
  return workspace.replace(/\\/g, "/").replace(/\/+$/, "").split("/").pop() || workspace;
}

function searchGroups(
  keyword: string,
  settings: SearchSettings,
  sessions: SessionInfo[],
  now: number,
): SearchResult[] {
  const workspaces = Array.isArray(settings.workspaces) ? settings.workspaces : [];
  const defaultKey = normalizePathForCompare(settings.defaultWorkspace);
  const pinnedGroupKeys = new Set(
    (settings.pinnedItems ?? [])
      .filter((item) => item.kind === "group")
      .map((item) => normalizePathForCompare(item.id)),
  );
  const normalizedKeyword = normalizeSearchText(keyword).trim();
  const results: SearchResult[] = [];
  for (const workspace of workspaces) {
    const workspaceKey = normalizePathForCompare(workspace);
    if (defaultKey && workspaceKey === defaultKey) continue;
    const label = groupLabelFor(settings, workspace);
    const titleLevel = classifyTitleLevel(label, keyword);
    const pathMatch = normalizePathForCompare(workspace).includes(normalizedKeyword);
    if (titleLevel === undefined && !pathMatch) continue;
    const matchLevel = titleLevel ?? MATCH_LEVEL.METADATA;
    const titleHighlights = titleLevel !== undefined ? findHighlights(label, keyword) : [];
    const groupSessions = sessions.filter((session) => samePath(session.groupCwd, workspace));
    const taskCount = groupSessions.length;
    const lastActivityAt = groupSessions.reduce((latest, session) => Math.max(latest, session.updatedAt), 0);
    const score = clamp01(
      (LEVEL_SCORE[matchLevel] ?? 0) * 0.6 +
        recencyScore(lastActivityAt, now) * 0.2 +
        (pinnedGroupKeys.has(workspaceKey) ? 0.1 : 0) +
        Math.min(1, taskCount / 20) * 0.1,
    );
    const result: SearchResult = {
      category: "group",
      id: workspace,
      title: label,
      summary: workspace,
      matchLevel,
      score,
      ...(titleHighlights.length > 0 ? { titleHighlights } : {}),
      anchor: { workspace, matchKeyword: keyword },
      meta: {
        workspace,
        taskCount,
        ...(lastActivityAt > 0 ? { updatedAt: lastActivityAt } : {}),
      },
    };
    results.push(result);
  }
  results.sort(compareResults);
  return results;
}

export interface FileSearchEntry {
  name: string;
  rel: string;
}

export async function collectWorkspaceFiles(workspace: string): Promise<FileSearchEntry[]> {
  const root = path.resolve(workspace);
  const entries: FileSearchEntry[] = [];
  let visited = 0;

  const walk = async (dir: string, depth: number): Promise<void> => {
    if (visited >= FILE_SCAN_MAX_ENTRIES || depth > FILE_SCAN_MAX_DEPTH) return;
    let dirents: fs.Dirent[];
    try {
      dirents = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    dirents.sort((left, right) => left.name.localeCompare(right.name));
    for (const dirent of dirents) {
      if (visited >= FILE_SCAN_MAX_ENTRIES) return;
      if (dirent.isSymbolicLink()) continue;
      visited += 1;
      const full = path.join(dir, dirent.name);
      if (dirent.isDirectory()) {
        if (FILE_SEARCH_IGNORED_DIRS.has(dirent.name.toLowerCase())) continue;
        await walk(full, depth + 1);
        continue;
      }
      if (!dirent.isFile()) continue;
      entries.push({ name: dirent.name, rel: path.relative(root, full).replace(/\\/g, "/") });
    }
  };

  try {
    const stat = await fsp.stat(root);
    if (!stat.isDirectory()) return [];
  } catch {
    return [];
  }
  await walk(root, 0);
  return entries;
}

export interface CapabilitySearchItem {
  kind: "skill" | "expert" | "connector";
  name: string;
  title: string;
  description: string;
}

export function flattenCapabilities(snapshot: CapabilitySnapshot): CapabilitySearchItem[] {
  const items: CapabilitySearchItem[] = [];
  for (const skill of snapshot.skills ?? []) {
    items.push({ kind: "skill", name: skill.name, title: skill.name, description: skill.description ?? "" });
  }
  for (const expert of snapshot.experts ?? []) {
    items.push({
      kind: "expert",
      name: expert.name,
      title: expert.displayName?.trim() || expert.name,
      description: expert.description ?? "",
    });
  }
  for (const connector of snapshot.connectors ?? []) {
    items.push({
      kind: "connector",
      name: connector.name,
      title: connector.name,
      description: connector.description ?? "",
    });
  }
  return items;
}

function assembleGroups(
  categoryFilter: SearchCategory | undefined,
  displayLimit: number,
  byCategory: Map<SearchCategory, SearchResult[]>,
  truncatedCategories: ReadonlySet<SearchCategory>,
): SearchGroup[] {
  const groups: SearchGroup[] = [];
  for (const category of CATEGORY_ORDER) {
    if (categoryFilter && categoryFilter !== category) continue;
    const results = byCategory.get(category) ?? [];
    if (results.length === 0) continue;
    const items = results.slice(0, displayLimit);
    const group: SearchGroup = {
      category,
      total: results.length,
      items,
      hasMore: results.length > items.length,
    };
    if (truncatedCategories.has(category)) group.displayTotalFloor = results.length;
    groups.push(group);
  }
  return groups;
}

function sanitizeAnchor(value: unknown): SearchAnchor | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const anchor: SearchAnchor = {};
  for (const key of [
    "sessionId",
    "sessionFile",
    "cwd",
    "groupCwd",
    "messageId",
    "matchKeyword",
    "workspace",
    "path",
    "name",
  ] as const) {
    const field = nonEmptyString(record[key]);
    if (field) anchor[key] = field;
  }
  const kind = record.capabilityKind;
  if (kind === "skill" || kind === "expert" || kind === "connector") anchor.capabilityKind = kind;
  return Object.keys(anchor).length > 0 ? anchor : undefined;
}

function sanitizeMeta(value: unknown): SearchMeta | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const meta: SearchMeta = {};
  if (typeof record.updatedAt === "number" && Number.isFinite(record.updatedAt) && record.updatedAt > 0) {
    meta.updatedAt = record.updatedAt;
  }
  if (typeof record.status === "string" && record.status.trim()) meta.status = record.status.trim();
  const workspace = nonEmptyString(record.workspace);
  if (workspace) meta.workspace = workspace;
  const groupCwd = nonEmptyString(record.groupCwd);
  if (groupCwd) meta.groupCwd = groupCwd;
  if (typeof record.taskCount === "number" && Number.isFinite(record.taskCount) && record.taskCount >= 0) {
    meta.taskCount = Math.floor(record.taskCount);
  }
  return Object.keys(meta).length > 0 ? meta : undefined;
}

export function parseSearchRequest(raw: unknown): SearchRequest {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error(t("无效的搜索请求"));
  const record = raw as Record<string, unknown>;
  const keywordRaw = typeof record.keyword === "string" ? record.keyword : "";
  const keyword = keywordRaw.trim();
  if (keyword.length > SEARCH_KEYWORD_MAX) throw new Error(t("搜索关键词过长"));
  let category: SearchCategory | undefined;
  if (record.category !== undefined && record.category !== null) {
    if (typeof record.category !== "string" || !SEARCH_CATEGORIES.has(record.category)) {
      throw new Error(t("无效的搜索分类"));
    }
    category = record.category as SearchCategory;
  }
  let limit: number | undefined;
  if (record.limit !== undefined && record.limit !== null) {
    const numeric = Number(record.limit);
    if (!Number.isFinite(numeric)) throw new Error(t("无效的结果数量"));
    limit = Math.max(1, Math.min(SEARCH_CATEGORY_PAGE_LIMIT, Math.floor(numeric)));
  }
  const currentSessionId = nonEmptyString(record.currentSessionId);
  const currentWorkspace = nonEmptyString(record.currentWorkspace);
  return {
    keyword,
    ...(category ? { category } : {}),
    ...(limit !== undefined ? { limit } : {}),
    ...(currentSessionId ? { currentSessionId } : {}),
    ...(currentWorkspace ? { currentWorkspace } : {}),
  };
}

export function parseSearchVisitInput(raw: unknown): SearchVisitInput {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) throw new Error(t("无效的搜索记录"));
  const record = raw as Record<string, unknown>;
  if (typeof record.category !== "string" || !SEARCH_CATEGORIES.has(record.category)) {
    throw new Error(t("无效的搜索记录分类"));
  }
  const id = nonEmptyString(record.id);
  const title = nonEmptyString(record.title);
  if (!id || !title) throw new Error(t("无效的搜索记录"));
  const summary = typeof record.summary === "string" ? record.summary : undefined;
  const anchor = sanitizeAnchor(record.anchor);
  const meta = sanitizeMeta(record.meta);
  return {
    category: record.category as SearchCategory,
    id,
    title,
    ...(summary !== undefined ? { summary } : {}),
    ...(anchor ? { anchor } : {}),
    ...(meta ? { meta } : {}),
  };
}

function parseStoredVisit(raw: unknown): SearchVisit | null {
  try {
    const input = parseSearchVisitInput(raw);
    const record = raw as Record<string, unknown>;
    if (typeof record.visitedAt !== "number" || !Number.isFinite(record.visitedAt)) return null;
    const visitCount =
      typeof record.visitCount === "number" && Number.isFinite(record.visitCount) && record.visitCount > 0
        ? Math.floor(record.visitCount)
        : undefined;
    return {
      ...input,
      visitedAt: record.visitedAt,
      ...(visitCount !== undefined ? { visitCount } : {}),
    };
  } catch {
    return null;
  }
}

export class RecentVisitsStore {
  readonly file: string;

  constructor(
    userDataDir: string,
    private readonly now: () => number = Date.now,
  ) {
    this.file = path.join(userDataDir, "search-recent.json");
  }

  async read(): Promise<SearchVisit[]> {
    try {
      const raw = await fsp.readFile(this.file, "utf8");
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return [];
      const items = (parsed as Record<string, unknown>).items;
      if (!Array.isArray(items)) return [];
      return items.map(parseStoredVisit).filter((visit): visit is SearchVisit => visit !== null);
    } catch {
      return [];
    }
  }

  async write(items: SearchVisit[]): Promise<void> {
    const dir = path.dirname(this.file);
    await fsp.mkdir(dir, { recursive: true });
    const payload = `${JSON.stringify({ items: items.slice(0, RECENT_VISIT_MAX) })}\n`;
    const temp = `${this.file}.${process.pid}.${this.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    try {
      await fsp.writeFile(temp, payload, { encoding: "utf8", flag: "wx" });
      await fsp.rename(temp, this.file);
    } catch (err) {
      await fsp.rm(temp, { force: true }).catch(() => undefined);
      try {
        await fsp.writeFile(this.file, payload, "utf8");
      } catch {
        throw err;
      }
    }
  }

  async upsert(input: SearchVisitInput): Promise<SearchVisit[]> {
    const existing = await this.read();
    const previous = existing.find((visit) => visit.category === input.category && visit.id === input.id);
    const next: SearchVisit = {
      ...input,
      visitedAt: this.now(),
      visitCount: (previous?.visitCount ?? 0) + 1,
    };
    const items = [
      next,
      ...existing.filter((visit) => visit.category !== input.category || visit.id !== input.id),
    ].slice(0, RECENT_VISIT_MAX);
    await this.write(items);
    return items;
  }

  async clear(): Promise<void> {
    await this.write([]);
  }
}

export class SearchService {
  private readonly recentStore: RecentVisitsStore;
  private readonly now: () => number;
  private sessionsCache: { at: number; list: SessionInfo[] } | null = null;
  private readonly contentCache = new Map<string, ContentCacheEntry>();
  private readonly fileCache = new Map<string, { at: number; entries: FileSearchEntry[] }>();

  constructor(private readonly deps: SearchServiceDeps) {
    this.now = deps.now ?? Date.now;
    this.recentStore = new RecentVisitsStore(deps.userDataDir, this.now);
  }

  invalidate(): void {
    this.sessionsCache = null;
    this.contentCache.clear();
    this.fileCache.clear();
  }

  private async getSessions(): Promise<SessionInfo[]> {
    const now = this.now();
    if (this.sessionsCache && now - this.sessionsCache.at < SESSION_CACHE_TTL_MS) {
      return this.sessionsCache.list;
    }
    const list = await this.deps.listSessions();
    this.sessionsCache = { at: now, list };
    return list;
  }

  private getCachedContent(keyword: string): Map<string, ContentHit> | undefined {
    const cached = this.contentCache.get(keyword);
    if (!cached) return undefined;
    if (this.now() - cached.at >= CONTENT_CACHE_TTL_MS) {
      this.contentCache.delete(keyword);
      return undefined;
    }
    return cached.bySession;
  }

  private setCachedContent(keyword: string, bySession: Map<string, ContentHit>): void {
    if (this.contentCache.size >= CONTENT_CACHE_MAX_KEYS) {
      const oldest = this.contentCache.keys().next().value;
      if (oldest !== undefined) this.contentCache.delete(oldest);
    }
    this.contentCache.set(keyword, { at: this.now(), bySession });
  }

  private async scanContent(targets: SessionInfo[], keyword: string): Promise<{ bySession: Map<string, ContentHit>; truncated: boolean }> {
    const needle = normalizeSearchText(keyword).trim();
    const bySession = new Map<string, ContentHit>();
    const deadline = Date.now() + CONTENT_SCAN_BUDGET_MS;
    let cursor = 0;
    let truncated = false;
    const worker = async (): Promise<void> => {
      while (true) {
        if (Date.now() > deadline) {
          truncated = true;
          return;
        }
        const index = cursor;
        cursor += 1;
        if (index >= targets.length) return;
        const session = targets[index];
        try {
          const outcome = await scanSessionFile(session.file, needle, deadline);
          if (outcome.timedOut) {
            truncated = true;
            return;
          }
          if (outcome.hit) bySession.set(session.id, outcome.hit);
        } catch {
          /* unreadable session file: skip */
        }
      }
    };
    const workers = Array.from(
      { length: Math.min(CONTENT_SCAN_CONCURRENCY, targets.length) },
      () => worker(),
    );
    await Promise.all(workers);
    return { bySession, truncated };
  }

  private async searchTasks(
    keyword: string,
    sessions: SessionInfo[],
    request: SearchRequest,
    now: number,
    visitCounts: Map<string, number>,
  ): Promise<{ results: SearchResult[]; truncated: boolean }> {
    const titleMatches = new Map<string, { level: SearchMatchLevel; highlights: HighlightRange[] }>();
    for (const session of sessions) {
      if (!session.title) continue;
      const level = classifyTitleLevel(session.title, keyword);
      if (level === undefined) continue;
      titleMatches.set(session.id, { level, highlights: findHighlights(session.title, keyword) });
    }

    const cacheKey = normalizeSearchText(keyword).trim();
    let contentHits = this.getCachedContent(cacheKey);
    let truncated = sessions.length > CONTENT_SCAN_MAX_SESSIONS;
    if (!contentHits) {
      const targets = [...sessions].sort((left, right) => right.updatedAt - left.updatedAt).slice(0, CONTENT_SCAN_MAX_SESSIONS);
      const scanned = await this.scanContent(targets, keyword);
      contentHits = scanned.bySession;
      truncated = truncated || scanned.truncated;
      if (!scanned.truncated) this.setCachedContent(cacheKey, contentHits);
    }

    const sessionById = new Map(sessions.map((session) => [session.id, session]));
    const ids = new Set<string>([...titleMatches.keys(), ...contentHits.keys()]);
    const singleCjk = isSingleCjkChar(keyword);
    const results: SearchResult[] = [];
    for (const id of ids) {
      const session = sessionById.get(id);
      if (!session) continue;
      const titleInfo = titleMatches.get(id);
      const contentHit = contentHits.get(id);
      if (!titleInfo && !contentHit) continue;
      const titleLevel = titleInfo?.level;
      const matchLevel: SearchMatchLevel = titleLevel ?? MATCH_LEVEL.CONTENT;
      const titleHighlights = titleInfo?.highlights ?? [];
      let summary = "";
      let summaryHighlights: HighlightRange[] = [];
      if (contentHit) {
        const built = buildSummary(contentHit.text, keyword);
        summary = built.summary;
        summaryHighlights = built.highlights;
      } else {
        summary = session.groupCwd || session.cwd;
      }
      const score = scoreTask({
        titleLevel,
        contentHit,
        lastActivityAt: session.updatedAt,
        sameWorkspace: samePath(session.groupCwd || session.cwd, request.currentWorkspace),
        isCurrentSession: session.id === request.currentSessionId,
        visitCount: visitCounts.get(session.id) ?? 0,
        status: session.status,
        singleCjk,
        now,
      });
      const anchor: SearchAnchor = {
        sessionId: session.id,
        sessionFile: session.file,
        cwd: session.cwd,
        groupCwd: session.groupCwd,
        ...(contentHit?.messageId ? { messageId: contentHit.messageId } : {}),
        ...(contentHit ? { matchKeyword: keyword } : {}),
      };
      const result: SearchResult = {
        category: "task",
        id: session.id,
        title: session.title,
        summary,
        matchLevel,
        score,
        ...(titleHighlights.length > 0 ? { titleHighlights } : {}),
        ...(summaryHighlights.length > 0 ? { summaryHighlights } : {}),
        anchor,
        meta: {
          updatedAt: session.updatedAt,
          status: session.status,
          groupCwd: session.groupCwd,
          workspace: session.groupCwd || session.cwd,
        },
      };
      results.push(result);
    }
    results.sort(compareResults);
    return { results, truncated };
  }

  private async getWorkspaceFiles(workspace: string): Promise<FileSearchEntry[]> {
    const key = normalizePathForCompare(workspace);
    const now = this.now();
    const cached = this.fileCache.get(key);
    if (cached && now - cached.at < FILE_CACHE_TTL_MS) return cached.entries;
    const entries = await collectWorkspaceFiles(workspace);
    this.fileCache.set(key, { at: now, entries });
    return entries;
  }

  private async searchFiles(keyword: string, workspace: string | undefined): Promise<SearchResult[]> {
    if (!workspace) return [];
    const entries = await this.getWorkspaceFiles(workspace);
    const needle = normalizeSearchText(keyword).trim();
    const workspaceName = path.basename(workspace) || workspace;
    const results: SearchResult[] = [];
    for (const entry of entries) {
      const nameLevel = classifyTitleLevel(entry.name, keyword);
      const relNormalized = normalizeSearchText(entry.rel);
      const pathMatch = relNormalized.includes(needle);
      if (nameLevel === undefined && !pathMatch) continue;
      const matchLevel = nameLevel ?? MATCH_LEVEL.METADATA;
      const titleHighlights = nameLevel !== undefined ? findHighlights(entry.name, keyword) : [];
      const score = clamp01((LEVEL_SCORE[matchLevel] ?? 0) * 0.85 + (relNormalized === needle ? 0.15 : 0));
      const result: SearchResult = {
        category: "file",
        id: `${normalizePathForCompare(workspace)}:${entry.rel}`,
        title: entry.name,
        summary: `${workspaceName}/${entry.rel}`,
        matchLevel,
        score,
        ...(titleHighlights.length > 0 ? { titleHighlights } : {}),
        anchor: { workspace, path: entry.rel, matchKeyword: keyword },
        meta: { workspace },
      };
      results.push(result);
    }
    results.sort(compareResults);
    return results.slice(0, FILE_SEARCH_MAX_RESULTS);
  }

  private async searchCapabilities(keyword: string, workspace: string | undefined): Promise<SearchResult[]> {
    if (!workspace || !this.deps.listCapabilities) return [];
    let snapshot: CapabilitySnapshot;
    try {
      snapshot = await this.deps.listCapabilities(workspace);
    } catch {
      return [];
    }
    const needle = normalizeSearchText(keyword).trim();
    const results: SearchResult[] = [];
    for (const item of flattenCapabilities(snapshot)) {
      const titleLevel =
        classifyTitleLevel(item.title, keyword) ??
        (item.name !== item.title ? classifyTitleLevel(item.name, keyword) : undefined);
      const descriptionHit = item.description ? normalizeSearchText(item.description).includes(needle) : false;
      if (titleLevel === undefined && !descriptionHit) continue;
      const matchLevel = titleLevel ?? MATCH_LEVEL.METADATA;
      const titleHighlights = titleLevel !== undefined ? findHighlights(item.title, keyword) : [];
      const built = descriptionHit ? buildSummary(item.description, keyword) : null;
      const score = clamp01((LEVEL_SCORE[matchLevel] ?? 0) * 0.7 + (descriptionHit ? 0.2 : 0) + 0.1);
      const result: SearchResult = {
        category: "capability",
        id: `${item.kind}:${item.name}`,
        title: item.title,
        summary: built?.summary || item.description || item.kind,
        matchLevel,
        score,
        ...(titleHighlights.length > 0 ? { titleHighlights } : {}),
        ...(built && built.highlights.length > 0 ? { summaryHighlights: built.highlights } : {}),
        anchor: { capabilityKind: item.kind, name: item.name, matchKeyword: keyword },
      };
      results.push(result);
    }
    results.sort(compareResults);
    return results.slice(0, SEARCH_CATEGORY_PAGE_LIMIT);
  }

  async query(rawRequest: SearchRequest | unknown): Promise<SearchResponse> {
    const request = parseSearchRequest(rawRequest);
    if (!request.keyword) return { groups: [] };
    const now = this.now();
    const settings = this.deps.getSettings();
    const sessions = await this.getSessions();
    const visits = await this.recentStore.read().catch(() => []);
    const visitCounts = new Map<string, number>();
    for (const visit of visits) {
      if (visit.category === "task") visitCounts.set(visit.id, visit.visitCount ?? 0);
    }
    const category = request.category;
    const currentWorkspace = request.currentWorkspace || settings.defaultWorkspace || settings.workspaces?.[0];
    const wantTask = category === undefined || category === "task";
    const wantGroup = category === undefined || category === "group";
    const wantFile = category === undefined || category === "file";
    const wantCapability = category === undefined || category === "capability";

    const [taskOutcome, groupResults, fileResults, capabilityResults] = await Promise.all([
      wantTask
        ? this.searchTasks(request.keyword, sessions, request, now, visitCounts)
        : Promise.resolve({ results: [] as SearchResult[], truncated: false }),
      wantGroup ? Promise.resolve(searchGroups(request.keyword, settings, sessions, now)) : Promise.resolve([] as SearchResult[]),
      wantFile ? this.searchFiles(request.keyword, currentWorkspace).catch(() => [] as SearchResult[]) : Promise.resolve([] as SearchResult[]),
      wantCapability
        ? this.searchCapabilities(request.keyword, currentWorkspace).catch(() => [] as SearchResult[])
        : Promise.resolve([] as SearchResult[]),
    ]);

    const byCategory = new Map<SearchCategory, SearchResult[]>();
    if (taskOutcome.results.length > 0) byCategory.set("task", taskOutcome.results);
    if (groupResults.length > 0) byCategory.set("group", groupResults);
    if (fileResults.length > 0) byCategory.set("file", fileResults);
    if (capabilityResults.length > 0) byCategory.set("capability", capabilityResults);
    const truncatedCategories = new Set<SearchCategory>();
    if (taskOutcome.truncated) truncatedCategories.add("task");
    const displayLimit = category ? (request.limit ?? SEARCH_CATEGORY_PAGE_LIMIT) : SEARCH_GROUP_PREVIEW_LIMIT;
    const groups = assembleGroups(category, displayLimit, byCategory, truncatedCategories);
    const allResults = [...byCategory.values()].flat();
    const exactMatches = allResults.filter((result) => result.matchLevel === MATCH_LEVEL.EXACT);
    const bestMatch = exactMatches.length === 1 ? exactMatches[0] : undefined;
    return { groups, ...(bestMatch ? { bestMatch } : {}) };
  }

  async recent(): Promise<SearchVisit[]> {
    const visits = await this.recentStore.read().catch(() => []);
    if (visits.length === 0) return [];
    try {
      const settings = this.deps.getSettings();
      const sessions = await this.getSessions();
      const sessionById = new Map(sessions.map((session) => [session.id, session]));
      const workspaceKeys = new Set((settings.workspaces ?? []).map((workspace) => normalizePathForCompare(workspace)));
      const out: SearchVisit[] = [];
      for (const visit of visits) {
        if (visit.category === "task") {
          const sessionId = visit.anchor?.sessionId ?? visit.id;
          const session = sessionById.get(sessionId);
          if (!session) continue;
          out.push({
            ...visit,
            id: session.id,
            title: session.title || visit.title,
            anchor: {
              ...visit.anchor,
              sessionId: session.id,
              sessionFile: session.file,
              cwd: session.cwd,
              groupCwd: session.groupCwd,
            },
            meta: {
              ...visit.meta,
              updatedAt: session.updatedAt,
              status: session.status,
              groupCwd: session.groupCwd,
              workspace: session.groupCwd || session.cwd,
            },
          });
          continue;
        }
        if (visit.category === "group") {
          const workspace = visit.anchor?.workspace ?? visit.id;
          if (!workspaceKeys.has(normalizePathForCompare(workspace))) continue;
          out.push(visit);
          continue;
        }
        if (visit.category === "file") {
          const workspace = visit.anchor?.workspace;
          if (!workspace || !workspaceKeys.has(normalizePathForCompare(workspace))) continue;
          out.push(visit);
          continue;
        }
        out.push(visit);
      }
      return out.slice(0, RECENT_VISIT_MAX);
    } catch {
      return [];
    }
  }

  async trackVisit(raw: unknown): Promise<void> {
    const input = parseSearchVisitInput(raw);
    await this.recentStore.upsert(input);
  }

  async clearRecent(): Promise<void> {
    await this.recentStore.clear();
  }
}
