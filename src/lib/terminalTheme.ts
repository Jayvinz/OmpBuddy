import type { ITheme } from "@xterm/xterm";

export function readTerminalTheme(): ITheme {
  const style = getComputedStyle(document.documentElement);
  const get = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    background: get("--wb-panel-bg", "#ffffff"),
    foreground: get("--wb-text-primary", "#1f1f1f"),
    cursor: get("--wb-text-primary", "#1f1f1f"),
    selectionBackground: get("--wb-brand-soft-strong", "#c9f2ea"),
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
  };
}

export function terminalFontFamily(): string {
  return (
    getComputedStyle(document.documentElement).getPropertyValue("--wb-font-code-family").trim() ||
    "Consolas, monospace"
  );
}
