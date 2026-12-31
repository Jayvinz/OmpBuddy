import type { SearchCategory, SearchGroup, SearchResponse, SearchResult, SearchVisit } from "../types";
import { t } from "./i18n";

export type SearchTab = "all" | SearchCategory;

export interface SearchTabItem {
  id: SearchTab;
  label: string;
}

export const SEARCH_TABS: SearchTabItem[] = [
  { id: "all", label: t("全部") },
  { id: "task", label: t("会话") },
  { id: "group", label: t("分组") },
  { id: "file", label: t("文件") },
  { id: "capability", label: t("能力") },
];

const CATEGORY_ORDER: SearchCategory[] = ["task", "group", "file", "capability"];

export function searchCategoryLabel(category: SearchCategory): string {
  return SEARCH_TABS.find((tab) => tab.id === category)?.label ?? category;
}

export function normalizeSearchGroups(groups: SearchGroup[]): SearchGroup[] {
  const known = new Set<SearchCategory>(CATEGORY_ORDER);
  return groups
    .filter((group) => known.has(group.category) && group.items.length > 0)
    .sort((left, right) => CATEGORY_ORDER.indexOf(left.category) - CATEGORY_ORDER.indexOf(right.category));
}

export type FlatSearchItem =
  | { kind: "result"; result: SearchResult }
  | { kind: "recent"; visit: SearchVisit }
  | { kind: "viewAll"; category: SearchCategory; total: number };

export function flatSearchItemKey(item: FlatSearchItem): string {
  if (item.kind === "result") return `result:${item.result.category}:${item.result.id}`;
  if (item.kind === "recent") return `recent:${item.visit.category}:${item.visit.id}`;
  return `viewAll:${item.category}`;
}

export function recentVisitToResult(visit: SearchVisit): SearchResult {
  return {
    category: visit.category,
    id: visit.id,
    title: visit.title,
    ...(visit.summary !== undefined ? { summary: visit.summary } : {}),
    matchLevel: 6,
    score: 0,
    ...(visit.anchor ? { anchor: visit.anchor } : { anchor: {} }),
    ...(visit.meta ? { meta: visit.meta } : {}),
  };
}

export function buildFlatSearchItems(params: {
  showRecent: boolean;
  recentVisits: SearchVisit[];
  response: SearchResponse | undefined;
  activeTab: SearchTab;
  bestMatch: SearchResult | undefined;
}): FlatSearchItem[] {
  const { showRecent, recentVisits, response, activeTab, bestMatch } = params;
  if (showRecent) return recentVisits.map((visit) => ({ kind: "recent", visit }));
  const items: FlatSearchItem[] = [];
  if (bestMatch) items.push({ kind: "result", result: bestMatch });
  for (const group of response?.groups ?? []) {
    for (const result of group.items) {
      if (bestMatch && result.category === bestMatch.category && result.id === bestMatch.id) continue;
      items.push({ kind: "result", result });
    }
    if (activeTab === "all" && group.hasMore) {
      items.push({ kind: "viewAll", category: group.category, total: group.total });
    }
  }
  return items;
}

export function cycleSearchTab(activeTab: SearchTab, backwards: boolean): SearchTab {
  const index = SEARCH_TABS.findIndex((tab) => tab.id === activeTab);
  const from = index < 0 ? 0 : index;
  const delta = backwards ? -1 : 1;
  return SEARCH_TABS[(from + delta + SEARCH_TABS.length) % SEARCH_TABS.length].id;
}

export function formatSearchRelativeTime(timestamp: number | undefined, now = Date.now()): string {
  if (!timestamp || !Number.isFinite(timestamp) || timestamp <= 0) return "";
  const diff = now - timestamp;
  if (diff < 0) return "";
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) return t("刚刚");
  const hours = Math.floor(diff / 3_600_000);
  if (hours < 1) return t("{minutes}分钟前", { minutes: minutes });
  if (hours < 24) return t("{hours}小时前", { hours: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return t("{days}天前", { days: days });
  const date = new Date(timestamp);
  return `${date.getMonth() + 1}/${date.getDate()}`;
}
