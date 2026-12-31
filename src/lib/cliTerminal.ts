import type { ITerminalOptions, ITheme } from "@xterm/xterm";

/** Pure helpers for the embedded omp CLI terminal (no runtime imports so tests can transpile directly). */

export const CLI_TERMINAL_FONT_SIZE = 13;
export const CLI_TERMINAL_FONT_SIZE_MIN = 8;
export const CLI_TERMINAL_FONT_SIZE_MAX = 32;
export const CLI_TERMINAL_LINE_HEIGHT = 1.25;
export const CLI_TERMINAL_SCROLLBACK = 5000;
export const CLI_TERMINAL_SCROLL_SENSITIVITY = 1.15;
export const CLI_TERMINAL_FAST_SCROLL_SENSITIVITY = 5;

/** Kitty CSI-u Enter encodings accepted by omp's key decoder (Pi/OMP embed the CSI-u reader). */
export const CLI_TERMINAL_SHIFT_ENTER = "\x1b[13;2u";
/**
 * omp binds newline to shift+enter/ctrl+j only; CSI-u ctrl+enter (`\x1b[13;5u`) submits.
 * PiBuddy maps Ctrl+Enter to the shift+enter sequence so it inserts a newline instead of submitting.
 */
export const CLI_TERMINAL_CTRL_ENTER = CLI_TERMINAL_SHIFT_ENTER;

export const CLI_TERMINAL_OUTPUT_CHUNK_CHARS = 64 * 1024;

export const CLI_TERMINAL_PASTE_DIRECT_MAX_BYTES = 64 * 1024;
export const CLI_TERMINAL_PASTE_CHUNK_MAX_BYTES = 16 * 1024;
export const CLI_TERMINAL_PASTE_MAX_BYTES = 16 * 1024 * 1024;
export const CLI_TERMINAL_PASTE_TIMEOUT_MS = 30_000;

export const CLI_TERMINAL_IME_DEFER_MS = 200;

export const CLI_TERMINAL_MODE2031_SUBSCRIBED_REPLY = "\x1b[?2031;1$y";
export const CLI_TERMINAL_MODE2031_UNSUBSCRIBED_REPLY = "\x1b[?2031;2$y";
export const CLI_TERMINAL_MODE2031_DARK = "\x1b[?997;1n";
export const CLI_TERMINAL_MODE2031_LIGHT = "\x1b[?997;2n";

/** Input-mode reset subset from Orca's process-boundary ground (no process restart, no clear). */
export const CLI_TERMINAL_RESET_INPUT_MODES =
  "\x1b[<99u\x1b[=0u" +
  "\x1b[>4m" +
  "\x1b[?9l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1016l" +
  "\x1b[?1004l" +
  "\x1b[?2004l" +
  "\x1b[0 q" +
  "\x1b[0m" +
  "\x1b[?25h" +
  "\x1b[?7h";

export const CLI_TERMINAL_SEARCH_DECORATIONS = {
  matchBackground: "#5c4a00",
  matchBorder: "#5c4a00",
  matchOverviewRuler: "#ffcc00",
  activeMatchBackground: "#c4580e",
  activeMatchBorder: "#ffcf6b",
  activeMatchColorOverviewRuler: "#ff9900",
} as const;

export interface CliTerminalOptionsInput {
  theme: ITheme;
  fontFamily: string;
  fontSize?: number;
  minimumContrastRatio?: number;
}

export function buildCliTerminalOptions({
  theme,
  fontFamily,
  fontSize = CLI_TERMINAL_FONT_SIZE,
  minimumContrastRatio = 4.5,
}: CliTerminalOptionsInput): ITerminalOptions {
  return {
    allowProposedApi: true,
    logLevel: "error",
    cursorBlink: true,
    cursorStyle: "block",
    cursorInactiveStyle: "outline",
    fontSize,
    lineHeight: CLI_TERMINAL_LINE_HEIGHT,
    fontFamily,
    fontWeight: 400,
    fontWeightBold: 700,
    scrollback: CLI_TERMINAL_SCROLLBACK,
    scrollSensitivity: CLI_TERMINAL_SCROLL_SENSITIVITY,
    fastScrollSensitivity: CLI_TERMINAL_FAST_SCROLL_SENSITIVITY,
    scrollOnUserInput: true,
    allowTransparency: false,
    minimumContrastRatio,
    drawBoldTextInBrightColors: true,
    macOptionIsMeta: false,
    macOptionClickForcesSelection: true,
    windowOptions: { getWinSizePixels: true, getCellSizePixels: true },
    convertEol: false,
    theme,
  };
}

export function isImeComposing(event: { isComposing?: boolean; keyCode?: number }): boolean {
  return event.isComposing === true || event.keyCode === 229;
}

export interface CliKeyEvent {
  key: string;
  code?: string;
  ctrlKey: boolean;
  metaKey?: boolean;
  altKey: boolean;
  shiftKey: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
}

export type CliKeyAction =
  | { type: "copy" }
  | { type: "paste" }
  | { type: "selectAll" }
  | { type: "search" }
  | { type: "zoom"; zoom: "in" | "out" | "reset" }
  | { type: "send"; data: string };

/** Resolve PiBuddy-owned terminal shortcuts before xterm sees the key. Returns null to pass through. */
export function resolveCliKeyAction(
  event: CliKeyEvent,
  state: { hasSelection: boolean },
): CliKeyAction | null {
  if (isImeComposing(event)) return null;
  const ctrl = event.ctrlKey;
  const alt = event.altKey;
  const shift = event.shiftKey;
  const key = event.key.toLowerCase();
  const code = event.code ?? "";
  const isEnter = event.key === "Enter" || code === "Enter" || code === "NumpadEnter";

  const resolve = (): CliKeyAction | null => {
    if (isEnter) {
      if (shift && !ctrl && !alt) return { type: "send", data: CLI_TERMINAL_SHIFT_ENTER };
      if (ctrl && !shift && !alt) return { type: "send", data: CLI_TERMINAL_CTRL_ENTER };
      return null;
    }

    if (shift && !ctrl && !alt && (code === "Insert" || event.key === "Insert")) return { type: "paste" };

    if (!ctrl || alt) return null;

    // omp's legacy key decoder treats 0x17 as backward-kill-word; xterm would send 0x7f.
    if (code === "Backspace" || event.key === "Backspace") return { type: "send", data: "\x17" };

    if (code === "Equal" || code === "NumpadAdd" || (code === "" && (event.key === "=" || event.key === "+"))) {
      return { type: "zoom", zoom: "in" };
    }
    if (code === "Minus" || code === "NumpadSubtract" || (code === "" && event.key === "-")) {
      return { type: "zoom", zoom: "out" };
    }
    if (code === "Digit0" || code === "Numpad0" || (code === "" && event.key === "0")) {
      return { type: "zoom", zoom: "reset" };
    }
    // Ctrl+C without a selection stays with xterm so the TUI receives SIGINT (\x03).
    if (code === "KeyC" || key === "c") return state.hasSelection ? { type: "copy" } : null;
    if (code === "KeyV" || key === "v") return { type: "paste" };
    if (code === "KeyF" || key === "f") return shift ? null : { type: "search" };
    if ((code === "KeyA" || key === "a") && shift) return { type: "selectAll" };
    return null;
  };

  const action = resolve();
  if (!action) return null;
  if (event.repeat && action.type !== "zoom" && action.type !== "send") return null;
  return action;
}

export function isValidRegex(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

export function formatSearchStatus(resultIndex: number, resultCount: number): string {
  if (resultCount <= 0) return "无结果";
  if (resultIndex < 0) return `${resultCount}+`;
  return `${resultIndex + 1}/${resultCount}`;
}

export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const cp = char.codePointAt(0) ?? 0;
    bytes += cp <= 0x7f ? 1 : cp <= 0x7ff ? 2 : cp <= 0xffff ? 3 : 4;
  }
  return bytes;
}

/** Split text into chunks no larger than maxBytes of UTF-8 without splitting surrogate pairs. */
export function chunkPasteText(
  text: string,
  maxBytes: number = CLI_TERMINAL_PASTE_CHUNK_MAX_BYTES,
): string[] {
  if (!text) return [];
  const limit = Math.max(1, Math.floor(maxBytes));
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  for (const char of text) {
    const bytes = utf8ByteLength(char);
    if (current && currentBytes + bytes > limit) {
      chunks.push(current);
      current = "";
      currentBytes = 0;
    }
    current += char;
    currentBytes += bytes;
  }
  if (current) chunks.push(current);
  return chunks;
}

function parseColorToRgb(value: string): [number, number, number] | null {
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

/** Convert a CSS color to the 16-bit-per-channel OSC rgb spec (Orca terminal-osc-color-reply.ts). */
export function cssColorToOscRgb(color: string): string | null {
  const rgb = parseColorToRgb(color);
  if (!rgb) return null;
  const word = (byte: number) => byte.toString(16).padStart(2, "0").repeat(2);
  return `rgb:${word(rgb[0])}/${word(rgb[1])}/${word(rgb[2])}`;
}

export type TerminalOscColorSlot = 10 | 11 | 12;

/** OSC 10/11/12 query bodies: "?" (single slot) or "?;?" on OSC 10 (fg + bg). */
export function parseOscColorQuerySlots(
  slot: TerminalOscColorSlot,
  body: string,
): TerminalOscColorSlot[] | null {
  const trimmed = body.trim();
  if (trimmed === "?") return [slot];
  if (slot === 10 && trimmed === "?;?") return [10, 11];
  return null;
}

export interface OscColorSources {
  foreground?: string;
  background?: string;
  cursor?: string;
}

export function buildOscColorReplies(
  slots: readonly TerminalOscColorSlot[],
  colors: OscColorSources,
): string[] {
  const replies: string[] = [];
  for (const slot of slots) {
    const color =
      slot === 10
        ? colors.foreground
        : slot === 11
          ? colors.background
          : colors.cursor ?? colors.foreground;
    if (!color) continue;
    const rgb = cssColorToOscRgb(color);
    if (rgb) replies.push(`\x1b]${slot};${rgb}\x07`);
  }
  return replies;
}

export function mode2031Reply(subscribed: boolean): string {
  return subscribed ? CLI_TERMINAL_MODE2031_SUBSCRIBED_REPLY : CLI_TERMINAL_MODE2031_UNSUBSCRIBED_REPLY;
}

export function mode2031SequenceFor(isDark: boolean): string {
  return isDark ? CLI_TERMINAL_MODE2031_DARK : CLI_TERMINAL_MODE2031_LIGHT;
}

export function isDecrqm2031(params: readonly (number | number[])[]): boolean {
  return params.length === 1 && params[0] === 2031;
}

export function isMode2031Param(params: readonly (number | number[])[]): boolean {
  for (const param of params) {
    if (Array.isArray(param)) {
      if (param.includes(2031)) return true;
    } else if (param === 2031) {
      return true;
    }
  }
  return false;
}
