import type { Settings, ThemeId } from "../types";
import { t } from "./i18n";

export type ThemeMode = "light" | "dark";
export type ThemeSource = ThemeMode | "system";

export interface ThemeShell {
  sidebarBg: string;
  mainBg: string;
  symbolColor: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  label: string;
  kind: "base" | "skin";
  /** Fixed mode, or "system" for the follow-OS base option. */
  mode: ThemeSource;
  shell: Record<ThemeMode, ThemeShell>;
  swatches: {
    main: string;
    sidebar: string;
    bubble: string;
    text: string;
    accent: string;
    border: string;
  };
  description: string;
}

const LIGHT_SHELL: ThemeShell = { sidebarBg: "#f7f7f7", mainBg: "#ffffff", symbolColor: "#1f2a22" };
const DARK_SHELL: ThemeShell = { sidebarBg: "#121512", mainBg: "#181c19", symbolColor: "#e7ece8" };

export const THEMES: readonly ThemeDefinition[] = [
  {
    id: "light",
    label: t("浅色"),
    kind: "base",
    mode: "light",
    shell: { light: LIGHT_SHELL, dark: LIGHT_SHELL },
    swatches: {
      main: "#ffffff",
      sidebar: "#f7f7f7",
      bubble: "#f2f2f2",
      text: "#1f1f1f",
      accent: "#00c29a",
      border: "#e6e6e6",
    },
    description: t("默认浅色界面"),
  },
  {
    id: "dark",
    label: t("深色"),
    kind: "base",
    mode: "dark",
    shell: { light: DARK_SHELL, dark: DARK_SHELL },
    swatches: {
      main: "#181c19",
      sidebar: "#121512",
      bubble: "#242a25",
      text: "#dde4de",
      accent: "#2fd3ae",
      border: "#303831",
    },
    description: t("默认深色界面"),
  },
  {
    id: "system",
    label: t("跟随系统"),
    kind: "base",
    mode: "system",
    shell: { light: LIGHT_SHELL, dark: DARK_SHELL },
    swatches: {
      main: "#ffffff",
      sidebar: "#f7f7f7",
      bubble: "#242a25",
      text: "#1f1f1f",
      accent: "#00c29a",
      border: "#e6e6e6",
    },
    description: t("随系统明暗自动切换"),
  },
  {
    id: "bamboo-mist",
    label: t("竹青晨雾"),
    kind: "skin",
    mode: "light",
    shell: {
      light: { sidebarBg: "#e8f1ea", mainBg: "#fbfdfb", symbolColor: "#15251b" },
      dark: { sidebarBg: "#e8f1ea", mainBg: "#fbfdfb", symbolColor: "#15251b" },
    },
    swatches: {
      main: "#fbfdfb",
      sidebar: "#e8f1ea",
      bubble: "#e1f3ea",
      text: "#1b2e21",
      accent: "#1e8f68",
      border: "#d3e2d7",
    },
    description: t("竹青与雾白，深玉绿点睛"),
  },
  {
    id: "warm-paper",
    label: t("暖纸书桌"),
    kind: "skin",
    mode: "light",
    shell: {
      light: { sidebarBg: "#f1e9db", mainBg: "#fffdf8", symbolColor: "#2c241a" },
      dark: { sidebarBg: "#f1e9db", mainBg: "#fffdf8", symbolColor: "#2c241a" },
    },
    swatches: {
      main: "#fffdf8",
      sidebar: "#f1e9db",
      bubble: "#f8e9dd",
      text: "#33281d",
      accent: "#b45a32",
      border: "#e3d5c0",
    },
    description: t("米纸底色，陶土橙强调"),
  },
  {
    id: "sea-salt",
    label: t("海盐晴空"),
    kind: "skin",
    mode: "light",
    shell: {
      light: { sidebarBg: "#e5f1f7", mainBg: "#fbfdff", symbolColor: "#13242f" },
      dark: { sidebarBg: "#e5f1f7", mainBg: "#fbfdff", symbolColor: "#13242f" },
    },
    swatches: {
      main: "#fbfdff",
      sidebar: "#e5f1f7",
      bubble: "#e1f1fa",
      text: "#192c39",
      accent: "#1f78ad",
      border: "#d1e4ef",
    },
    description: t("淡海蓝底，钴蓝强调"),
  },
  {
    id: "deep-sea",
    label: t("深海夜航"),
    kind: "skin",
    mode: "dark",
    shell: {
      light: { sidebarBg: "#0b1320", mainBg: "#101a2a", symbolColor: "#e8f1fa" },
      dark: { sidebarBg: "#0b1320", mainBg: "#101a2a", symbolColor: "#e8f1fa" },
    },
    swatches: {
      main: "#101a2a",
      sidebar: "#0b1320",
      bubble: "#1d2f47",
      text: "#dce8f4",
      accent: "#3dc4e6",
      border: "#263b55",
    },
    description: t("深海军蓝，青蓝与暖金点缀"),
  },
];

export const THEME_IDS: readonly ThemeId[] = THEMES.map((theme) => theme.id);

const THEME_BY_ID = new Map<string, ThemeDefinition>(THEMES.map((theme) => [theme.id, theme]));

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && THEME_BY_ID.has(value);
}

export function normalizeTheme(value: unknown): ThemeId {
  return isThemeId(value) ? value : "light";
}

export function getThemeDefinition(theme: ThemeId): ThemeDefinition {
  return THEME_BY_ID.get(theme) ?? THEMES[0];
}

export function resolveTheme(theme: ThemeId, prefersDark: boolean): { mode: ThemeMode; skin: string | null; definition: ThemeDefinition } {
  const definition = getThemeDefinition(theme);
  if (definition.mode === "system") return { mode: prefersDark ? "dark" : "light", skin: null, definition };
  return { mode: definition.mode, skin: definition.kind === "skin" ? definition.id : null, definition };
}

export function themeShell(theme: ThemeId, mode: ThemeMode): ThemeShell {
  return getThemeDefinition(theme).shell[mode];
}

export function settingsDifferOutsideTheme(previous: Settings, next: Settings): boolean {
  const { theme: _prevTheme, ...prevRest } = previous;
  const { theme: _nextTheme, ...nextRest } = next;
  return JSON.stringify(prevRest) !== JSON.stringify(nextRest);
}

export function rollbackTheme(current: Settings, persistedTheme: ThemeId): Settings {
  return { ...current, theme: persistedTheme };
}
