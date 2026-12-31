export type ThemeId = "light" | "dark" | "system" | "bamboo-mist" | "warm-paper" | "sea-salt" | "deep-sea";
export type ThemeMode = "light" | "dark";
export type ThemeSource = ThemeMode | "system";

export interface ThemeShell {
  sidebarBg: string;
  mainBg: string;
  symbolColor: string;
}

const LIGHT_SHELL: ThemeShell = { sidebarBg: "#f7f7f7", mainBg: "#ffffff", symbolColor: "#1f2a22" };
const DARK_SHELL: ThemeShell = { sidebarBg: "#121512", mainBg: "#181c19", symbolColor: "#e7ece8" };

interface MainThemeEntry {
  mode: ThemeSource;
  light: ThemeShell;
  dark: ThemeShell;
}

export const MAIN_THEMES: Record<ThemeId, MainThemeEntry> = {
  light: { mode: "light", light: LIGHT_SHELL, dark: LIGHT_SHELL },
  dark: { mode: "dark", light: DARK_SHELL, dark: DARK_SHELL },
  system: { mode: "system", light: LIGHT_SHELL, dark: DARK_SHELL },
  "bamboo-mist": {
    mode: "light",
    light: { sidebarBg: "#e8f1ea", mainBg: "#fbfdfb", symbolColor: "#15251b" },
    dark: { sidebarBg: "#e8f1ea", mainBg: "#fbfdfb", symbolColor: "#15251b" },
  },
  "warm-paper": {
    mode: "light",
    light: { sidebarBg: "#f1e9db", mainBg: "#fffdf8", symbolColor: "#2c241a" },
    dark: { sidebarBg: "#f1e9db", mainBg: "#fffdf8", symbolColor: "#2c241a" },
  },
  "sea-salt": {
    mode: "light",
    light: { sidebarBg: "#e5f1f7", mainBg: "#fbfdff", symbolColor: "#13242f" },
    dark: { sidebarBg: "#e5f1f7", mainBg: "#fbfdff", symbolColor: "#13242f" },
  },
  "deep-sea": {
    mode: "dark",
    light: { sidebarBg: "#0b1320", mainBg: "#101a2a", symbolColor: "#e8f1fa" },
    dark: { sidebarBg: "#0b1320", mainBg: "#101a2a", symbolColor: "#e8f1fa" },
  },
};

export const THEME_IDS = Object.keys(MAIN_THEMES) as ThemeId[];

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(MAIN_THEMES, value);
}

export function normalizeTheme(value: unknown): ThemeId {
  return isThemeId(value) ? value : "light";
}

export function resolveThemeMode(theme: ThemeId, systemPrefersDark: boolean): ThemeMode {
  const entry = MAIN_THEMES[theme];
  if (entry.mode === "system") return systemPrefersDark ? "dark" : "light";
  return entry.mode;
}

export function themeShell(theme: ThemeId, mode: ThemeMode): ThemeShell {
  return MAIN_THEMES[theme][mode];
}

export function themeSource(theme: ThemeId): ThemeSource {
  return MAIN_THEMES[theme].mode;
}
