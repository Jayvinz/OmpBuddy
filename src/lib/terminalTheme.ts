import type { ITheme } from "@xterm/xterm";

export interface TerminalThemeSnapshot {
  theme: ITheme;
  isDark: boolean;
}

const LIGHT_ANSI = {
  black: "#1f1f1f",
  red: "#b42c3f",
  green: "#00a884",
  yellow: "#b7791f",
  blue: "#1470b4",
  magenta: "#8b5cf6",
  cyan: "#0e7490",
  white: "#e6e6e6",
  brightBlack: "#6b6b6b",
  brightRed: "#d9534f",
  brightGreen: "#00c29a",
  brightYellow: "#e6a23c",
  brightBlue: "#3b82f6",
  brightMagenta: "#a78bfa",
  brightCyan: "#22d3ee",
  brightWhite: "#ffffff",
} as const;

// VS Code Dark+ terminal palette: readable ANSI colors on dark backgrounds.
const DARK_ANSI = {
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#e5e5e5",
} as const;

export function parseColor(value: string): [number, number, number] | null {
  const text = value.trim();
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
  if (hex) {
    let h = hex[1];
    if (h.length === 3) {
      h = h
        .split("")
        .map((char) => char + char)
        .join("");
    }
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  const rgb = /^rgba?\(\s*([^)]+)\)$/i.exec(text);
  if (rgb) {
    const parts = rgb[1]
      .split(/[,\s/]+/)
      .filter(Boolean)
      .slice(0, 3);
    if (parts.length !== 3) return null;
    const channels: number[] = [];
    for (const part of parts) {
      const percent = part.endsWith("%");
      const n = Number(percent ? part.slice(0, -1) : part);
      if (!Number.isFinite(n)) return null;
      channels.push(
        Math.round(percent ? (Math.max(0, Math.min(100, n)) * 255) / 100 : Math.max(0, Math.min(255, n))),
      );
    }
    return [channels[0], channels[1], channels[2]];
  }
  return null;
}

/** Rec.709 relative luminance below one half, matching omp's isDarkBackground. */
export function isDarkBackground(color: string): boolean {
  const rgb = parseColor(color);
  if (!rgb) return false;
  return (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255 < 0.5;
}

/** Orca terminal-contrast-correction: light backgrounds need a stronger floor than dark ones. */
export function minimumContrastRatioForTheme(isDark: boolean): number {
  return isDark ? 3 : 4.5;
}

/**
 * Build the xterm theme from CSS custom properties. The planned dark/light theme
 * system only has to override `--wb-terminal-*` (or the fallback tokens); the
 * terminal follows without any other coupling.
 */
export function buildTerminalThemeFromVars(
  getVar: (name: string) => string,
): TerminalThemeSnapshot {
  const read = (name: string) => (getVar(name) ?? "").trim();
  const background = read("--wb-terminal-bg") || read("--wb-panel-bg") || read("--wb-bg") || "#ffffff";
  const isDark = isDarkBackground(background);
  const foreground =
    read("--wb-terminal-fg") || read("--wb-text-primary") || (isDark ? "#e6e6e6" : "#1f1f1f");
  const cursor = read("--wb-terminal-cursor") || foreground;
  const selection =
    read("--wb-terminal-selection") || (isDark ? "#264f78" : read("--wb-brand-soft-strong") || "#c9f2ea");
  const ansi = isDark ? DARK_ANSI : LIGHT_ANSI;
  return {
    isDark,
    theme: {
      background,
      foreground,
      cursor,
      selectionBackground: selection,
      selectionInactiveBackground: selection,
      ...ansi,
    },
  };
}

export function terminalThemesEqual(a: ITheme | undefined | null, b: ITheme): boolean {
  if (!a) return false;
  if (a === b) return true;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof ITheme>;
  for (const key of keys) {
    if (key === "extendedAnsi") continue;
    if (a[key] !== b[key]) return false;
  }
  const extA = a.extendedAnsi;
  const extB = b.extendedAnsi;
  if (!extA || !extB) return extA === extB;
  return extA.length === extB.length && extA.every((value, index) => value === extB[index]);
}

export function readTerminalTheme(): TerminalThemeSnapshot {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return buildTerminalThemeFromVars(() => "");
  }
  // Body inherits :root tokens and also carries any theme overrides applied to <body>.
  const style = getComputedStyle(document.body ?? document.documentElement);
  return buildTerminalThemeFromVars((name) => style.getPropertyValue(name));
}

/**
 * Observe theme changes from any of the mechanisms a light/dark theme system may use:
 * attributes on <html>/<body> (data-theme/class/style) or prefers-color-scheme.
 * The callback fires immediately with the current snapshot and only on value changes.
 */
export function observeTerminalTheme(
  callback: (snapshot: TerminalThemeSnapshot) => void,
): () => void {
  let last = readTerminalTheme();
  callback(last);
  const notify = () => {
    const next = readTerminalTheme();
    if (next.isDark === last.isDark && terminalThemesEqual(last.theme, next.theme)) return;
    last = next;
    callback(next);
  };
  const observer =
    typeof MutationObserver === "undefined" ? null : new MutationObserver(notify);
  const attributeFilter = ["class", "style", "data-theme", "data-mode", "data-color-scheme"];
  if (observer) {
    if (document.documentElement) {
      observer.observe(document.documentElement, { attributes: true, attributeFilter });
    }
    if (document.body) {
      observer.observe(document.body, { attributes: true, attributeFilter });
    }
  }
  const media =
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-color-scheme: dark)")
      : null;
  const onMediaChange = () => notify();
  media?.addEventListener?.("change", onMediaChange);
  return () => {
    observer?.disconnect();
    media?.removeEventListener?.("change", onMediaChange);
  };
}

const TERMINAL_FONT_FALLBACK =
  'Consolas, "Cascadia Mono", "Segoe UI Symbol", "Segoe UI Emoji", "DejaVu Sans Mono", "Powerline Symbols", "Symbols Nerd Font", monospace';

export function terminalFontFamily(): string {
  if (typeof document === "undefined" || typeof getComputedStyle !== "function") {
    return TERMINAL_FONT_FALLBACK;
  }
  return (
    getComputedStyle(document.documentElement).getPropertyValue("--wb-font-code-family").trim() ||
    TERMINAL_FONT_FALLBACK
  );
}
