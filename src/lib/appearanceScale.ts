export type FontSizeLevel = 1 | 2 | 3 | 4 | 5 | 6;
export type FontSizeName = "小" | "标准（默认）" | "较大" | "大" | "特大" | "超大";

export interface FontSizeLevelDefinition {
  value: FontSizeLevel;
  /** Chinese source label; render with t() in UI. */
  name: FontSizeName;
  zoom: number;
  chatZoom: number;
}

export const FONT_SIZE_LEVELS: readonly FontSizeLevelDefinition[] = [
  { value: 1, name: "小", zoom: 0.9, chatZoom: 1 },
  { value: 2, name: "标准（默认）", zoom: 1, chatZoom: 1 },
  { value: 3, name: "较大", zoom: 1.08, chatZoom: 1 },
  { value: 4, name: "大", zoom: 1.16, chatZoom: 1 },
  { value: 5, name: "特大", zoom: 1.16, chatZoom: 1.1 },
  { value: 6, name: "超大", zoom: 1.16, chatZoom: 1.2 },
];

const LEVEL_BY_VALUE = new Map<number, FontSizeLevelDefinition>(
  FONT_SIZE_LEVELS.map((level) => [level.value, level]),
);

export function normalizeFontSize(value: unknown): FontSizeLevel {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 6
    ? (value as FontSizeLevel)
    : 2;
}

export function zoomForFontSize(level: unknown): number {
  return LEVEL_BY_VALUE.get(normalizeFontSize(level))!.zoom;
}

export function chatZoomForFontSize(level: unknown): number {
  return LEVEL_BY_VALUE.get(normalizeFontSize(level))!.chatZoom;
}

export interface AppearanceDatasetTarget {
  dataset: Record<string, string | undefined>;
}

export function applyAppearanceDataset(
  root: AppearanceDatasetTarget,
  fontSize: unknown,
  compact: unknown,
): void {
  root.dataset.fontSize = String(normalizeFontSize(fontSize));
  root.dataset.compact = compact === true ? "true" : "false";
}
