import type { BrowserWindow } from "electron";
import { t } from "./i18n";

export type ShortcutActionId =
  | "globalSearch"
  | "toggleSidebar"
  | "toggleRightPanel"
  | "openSettings"
  | "newTask"
  | "closeWindow"
  | "toggleWindow";

export type ShortcutScope = "app" | "global";

export interface ShortcutBinding {
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export interface ShortcutActionDefinition {
  id: ShortcutActionId;
  default: string;
  scope: ShortcutScope;
}

export interface GlobalShortcutRegistrationStatus {
  registered: boolean;
  error?: string;
  accelerator?: string;
}

export interface GlobalShortcutStatus {
  toggleWindow: GlobalShortcutRegistrationStatus;
}

export const SHORTCUT_ACTIONS: readonly ShortcutActionDefinition[] = [
  { id: "globalSearch", default: "Mod+K", scope: "app" },
  { id: "toggleSidebar", default: "Mod+B", scope: "app" },
  { id: "toggleRightPanel", default: "Mod+Shift+B", scope: "app" },
  { id: "openSettings", default: "Mod+,", scope: "app" },
  { id: "newTask", default: "Mod+N", scope: "app" },
  { id: "closeWindow", default: "Mod+W", scope: "app" },
  { id: "toggleWindow", default: "Shift+Alt+W", scope: "global" },
];

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = Object.fromEntries(
  SHORTCUT_ACTIONS.map((action) => [action.id, action.default]),
) as Record<ShortcutActionId, string>;

const ACTION_IDS: Record<string, true> = Object.fromEntries(
  SHORTCUT_ACTIONS.map((action) => [action.id, true]),
) as Record<string, true>;

const NAMED_KEYS: Record<string, string> = {
  space: "Space",
  spacebar: "Space",
  enter: "Enter",
  return: "Enter",
  tab: "Tab",
  esc: "Escape",
  escape: "Escape",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  insert: "Insert",
  ins: "Insert",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
  up: "Up",
  arrowup: "Up",
  down: "Down",
  arrowdown: "Down",
  left: "Left",
  arrowleft: "Left",
  right: "Right",
  arrowright: "Right",
  plus: "+",
  minus: "-",
  comma: ",",
  period: ".",
  slash: "/",
  semicolon: ";",
  quote: "'",
  backquote: "`",
  leftbracket: "[",
  rightbracket: "]",
  backslash: "\\",
  equal: "=",
};

const ELECTRON_KEYS: Record<string, string> = {
  "+": "Plus",
};

export function isShortcutActionId(value: string): value is ShortcutActionId {
  return ACTION_IDS[value] === true;
}

export function normalizeShortcutKey(raw: string): string | null {
  const value = String(raw ?? "").trim();
  if (!value) return null;
  if (/^f([1-9]|1[0-2])$/i.test(value)) return `F${Number.parseInt(value.slice(1), 10)}`;
  if (/^[a-z]$/i.test(value)) return value.toUpperCase();
  if (/^[0-9]$/.test(value)) return value;
  const named = NAMED_KEYS[value.toLowerCase()];
  if (named) return named;
  if (value.length === 1 && /^[!-~]$/.test(value) && !/[A-Za-z0-9]/.test(value)) return value;
  return null;
}

function tokenizeBinding(text: string): string[] | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const parts = trimmed.endsWith("++")
    ? [...trimmed.slice(0, -2).split("+"), "+"]
    : trimmed.split("+");
  if (parts.some((part) => !part.trim())) return null;
  return parts.map((part) => part.trim());
}

export function parseBinding(text: string): ShortcutBinding | null {
  if (typeof text !== "string") return null;
  const tokens = tokenizeBinding(text);
  if (!tokens || tokens.length === 0) return null;
  const binding: ShortcutBinding = { mod: false, ctrl: false, alt: false, shift: false, key: "" };
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    const lower = token.toLowerCase();
    const isLast = index === tokens.length - 1;
    if (!isLast) {
      if (!["mod", "ctrl", "control", "cmd", "command", "meta", "super", "win", "alt", "option", "opt", "shift"].includes(lower)) {
        return null;
      }
      if (lower === "mod" || lower === "cmd" || lower === "command" || lower === "meta" || lower === "super" || lower === "win") {
        binding.mod = true;
      } else if (lower === "ctrl" || lower === "control") {
        binding.ctrl = true;
      } else if (lower === "alt" || lower === "option" || lower === "opt") {
        binding.alt = true;
      } else if (lower === "shift") {
        binding.shift = true;
      }
      continue;
    }
    const key = normalizeShortcutKey(token);
    if (!key) return null;
    binding.key = key;
  }
  return binding.key ? binding : null;
}

export function validateBinding(binding: ShortcutBinding | null | undefined): boolean {
  if (!binding || typeof binding !== "object") return false;
  const key = normalizeShortcutKey(binding.key);
  if (!key) return false;
  if (binding.mod || binding.ctrl || binding.alt) return true;
  return /^F([1-9]|1[0-2])$/.test(key);
}

export function formatBindingText(binding: ShortcutBinding): string {
  const parts: string[] = [];
  if (binding.mod) parts.push("Mod");
  if (binding.ctrl) parts.push("Ctrl");
  if (binding.alt) parts.push("Alt");
  if (binding.shift) parts.push("Shift");
  parts.push(normalizeShortcutKey(binding.key) ?? binding.key);
  return parts.join("+");
}

export function formatElectronAccelerator(binding: ShortcutBinding): string {
  const parts: string[] = [];
  if (binding.mod) parts.push("CommandOrControl");
  if (binding.ctrl) parts.push("Control");
  if (binding.alt) parts.push("Alt");
  if (binding.shift) parts.push("Shift");
  const key = normalizeShortcutKey(binding.key) ?? binding.key;
  parts.push(ELECTRON_KEYS[key] ?? key);
  return parts.join("+");
}

function canonicalSignature(binding: ShortcutBinding, platform: string): string {
  const mac = platform === "darwin";
  const meta = mac ? !!binding.mod : false;
  const ctrl = mac ? !!binding.ctrl : !!(binding.mod || binding.ctrl);
  const key = normalizeShortcutKey(binding.key) ?? binding.key;
  return `${meta ? "M" : ""}${ctrl ? "C" : ""}${binding.alt ? "A" : ""}${binding.shift ? "S" : ""}:${key}`;
}

export function resolveShortcuts(
  shortcuts: Record<string, string> | undefined | null,
  platform: string = process.platform,
): Record<ShortcutActionId, string> {
  const defaults: Partial<Record<ShortcutActionId, ShortcutBinding>> = {};
  const effective: Partial<Record<ShortcutActionId, ShortcutBinding>> = {};
  const resolved = {} as Record<ShortcutActionId, string>;
  for (const action of SHORTCUT_ACTIONS) {
    const binding = parseBinding(action.default);
    if (binding) {
      defaults[action.id] = binding;
      effective[action.id] = binding;
    }
    resolved[action.id] = action.default;
  }
  if (!shortcuts || typeof shortcuts !== "object" || Array.isArray(shortcuts)) return resolved;
  const accepted = new Set<ShortcutActionId>();
  for (const action of SHORTCUT_ACTIONS) {
    const raw = shortcuts[action.id];
    if (typeof raw !== "string") continue;
    const binding = parseBinding(raw);
    if (!binding || !validateBinding(binding)) continue;
    effective[action.id] = binding;
    accepted.add(action.id);
    resolved[action.id] = formatBindingText(binding);
  }
  // Resolve collisions against effective bindings so a key freed by another override can be reclaimed;
  // later registry actions yield first, then repeat because yielding restores a default that may collide.
  let changed = true;
  while (changed) {
    changed = false;
    for (let index = SHORTCUT_ACTIONS.length - 1; index >= 0; index -= 1) {
      const action = SHORTCUT_ACTIONS[index];
      if (!accepted.has(action.id)) continue;
      const binding = effective[action.id];
      if (!binding) continue;
      let conflict = false;
      for (const other of SHORTCUT_ACTIONS) {
        if (other.id === action.id || other.scope !== action.scope) continue;
        const otherBinding = effective[other.id];
        if (
          otherBinding &&
          canonicalSignature(binding, platform) === canonicalSignature(otherBinding, platform)
        ) {
          conflict = true;
          break;
        }
      }
      if (!conflict) continue;
      accepted.delete(action.id);
      effective[action.id] = defaults[action.id];
      resolved[action.id] = action.default;
      changed = true;
    }
  }
  return resolved;
}

export function normalizeShortcuts(
  shortcuts: unknown,
  platform: string = process.platform,
): Record<string, string> {
  if (!shortcuts || typeof shortcuts !== "object" || Array.isArray(shortcuts)) return {};
  const out: Record<string, string> = {};
  for (const [actionId, raw] of Object.entries(shortcuts as Record<string, unknown>)) {
    if (!isShortcutActionId(actionId) || typeof raw !== "string") continue;
    const binding = parseBinding(raw);
    if (!binding || !validateBinding(binding)) continue;
    const action = SHORTCUT_ACTIONS.find((item) => item.id === actionId);
    const defaultBinding = action ? parseBinding(action.default) : null;
    if (!action || (defaultBinding && canonicalSignature(defaultBinding, platform) === canonicalSignature(binding, platform))) continue;
    out[actionId] = formatBindingText(binding);
  }
  return out;
}

export interface GlobalShortcutRuntime {
  globalShortcut: {
    register(accelerator: string, callback: () => void): boolean;
    unregister(accelerator: string): void;
    unregisterAll(): void;
  };
}

export interface GlobalShortcutControllerOptions {
  getWindow: () => BrowserWindow | null;
  createWindow: () => void;
  onWindowToggled?: () => void;
}

export interface GlobalShortcutController {
  register(shortcuts?: Record<string, string> | null): GlobalShortcutRegistrationStatus;
  status(): GlobalShortcutStatus;
  toggleWindow(): void;
  dispose(): void;
}

export function createGlobalShortcutController(
  options: GlobalShortcutControllerOptions,
  runtimeOverride?: GlobalShortcutRuntime,
): GlobalShortcutController {
  let runtime = runtimeOverride ?? null;
  const electronRuntime = (): GlobalShortcutRuntime => {
    // Lazy require keeps the pure helpers importable in Node tests without the Electron runtime.
    if (!runtime) runtime = require("electron") as GlobalShortcutRuntime;
    return runtime;
  };
  let currentAccelerator: string | null = null;
  let state: GlobalShortcutRegistrationStatus = { registered: false };

  function toggleWindow(): void {
    const win = options.getWindow();
    if (!win || win.isDestroyed()) {
      options.createWindow();
      options.onWindowToggled?.();
      return;
    }
    if (win.isVisible() && win.isFocused()) {
      win.hide();
    } else {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    options.onWindowToggled?.();
  }

  function register(shortcuts?: Record<string, string> | null): GlobalShortcutRegistrationStatus {
    const rt = electronRuntime();
    if (currentAccelerator) {
      try {
        rt.globalShortcut.unregister(currentAccelerator);
      } catch {
        /* stale accelerator cleanup is best-effort */
      }
      currentAccelerator = null;
    }
    const resolved = resolveShortcuts(shortcuts);
    const binding = parseBinding(resolved.toggleWindow) ?? parseBinding(DEFAULT_SHORTCUTS.toggleWindow);
    const accelerator = formatElectronAccelerator(binding as ShortcutBinding);
    let registered = false;
    let error: string | undefined;
    try {
      registered = rt.globalShortcut.register(accelerator, () => toggleWindow());
      if (!registered) error = t("全局快捷键注册失败，可能被其他应用占用");
    } catch {
      registered = false;
      error = t("全局快捷键注册失败，可能被其他应用占用");
    }
    if (registered) currentAccelerator = accelerator;
    state = { registered, ...(error ? { error } : {}), accelerator };
    console.log(
      `[ompbuddy] global-shortcut accelerator=${accelerator} registered=${registered}${error ? ` error=${error}` : ""}`,
    );
    return state;
  }

  function status(): GlobalShortcutStatus {
    return { toggleWindow: { ...state } };
  }

  function dispose(): void {
    if (currentAccelerator) {
      try {
        electronRuntime().globalShortcut.unregister(currentAccelerator);
      } catch {
        /* best-effort cleanup */
      }
      currentAccelerator = null;
    }
    state = { registered: false };
  }

  return { register, status, toggleWindow, dispose };
}
