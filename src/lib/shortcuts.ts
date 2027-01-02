import type { MessageKey } from "../locales/zh-CN";

export type ShortcutActionId =
  | "globalSearch"
  | "toggleSidebar"
  | "toggleRightPanel"
  | "openSettings"
  | "newTask"
  | "closeWindow"
  | "toggleWindow";

export type ShortcutScope = "app" | "global";

export type ShortcutPlatform = string;

export interface ShortcutBinding {
  mod: boolean;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}

export interface ShortcutActionDefinition {
  id: ShortcutActionId;
  nameKey: MessageKey;
  descriptionKey: MessageKey;
  default: string;
  scope: ShortcutScope;
}

export interface ShortcutRegistrationStatus {
  registered: boolean;
  error?: string;
  accelerator?: string;
}

export interface ShortcutStatus {
  toggleWindow: ShortcutRegistrationStatus;
}

export interface ShortcutEventLike {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export const SHORTCUT_ACTIONS: readonly ShortcutActionDefinition[] = [
  {
    id: "globalSearch",
    nameKey: "全局搜索",
    descriptionKey: "打开全局搜索",
    default: "Mod+K",
    scope: "app",
  },
  {
    id: "toggleSidebar",
    nameKey: "显示/隐藏侧栏",
    descriptionKey: "显示或隐藏左侧任务栏",
    default: "Mod+B",
    scope: "app",
  },
  {
    id: "toggleRightPanel",
    nameKey: "显示/隐藏右侧面板",
    descriptionKey: "显示或隐藏右侧面板",
    default: "Mod+Shift+B",
    scope: "app",
  },
  {
    id: "openSettings",
    nameKey: "打开设置",
    descriptionKey: "打开设置",
    default: "Mod+,",
    scope: "app",
  },
  {
    id: "newTask",
    nameKey: "新建任务",
    descriptionKey: "开始新建任务",
    default: "Mod+N",
    scope: "app",
  },
  {
    id: "closeWindow",
    nameKey: "关闭窗口",
    descriptionKey: "关闭主窗口（仍受关闭行为设置约束）",
    default: "Mod+W",
    scope: "app",
  },
  {
    id: "toggleWindow",
    nameKey: "全局唤起/隐藏主窗口",
    descriptionKey: "系统级热键：在任意应用中唤起/隐藏主窗口；需要 R10 托盘/后台常驻能力",
    default: "Shift+Alt+W",
    scope: "global",
  },
];

export const DEFAULT_SHORTCUTS: Record<ShortcutActionId, string> = Object.fromEntries(
  SHORTCUT_ACTIONS.map((action) => [action.id, action.default]),
) as Record<ShortcutActionId, string>;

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

const CODE_KEYS: Record<string, string> = {
  Space: "Space",
  Enter: "Enter",
  NumpadEnter: "Enter",
  Tab: "Tab",
  Escape: "Escape",
  Backspace: "Backspace",
  Delete: "Delete",
  Insert: "Insert",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Comma: ",",
  Period: ".",
  Slash: "/",
  Semicolon: ";",
  Quote: "'",
  BracketLeft: "[",
  BracketRight: "]",
  Backslash: "\\",
  Minus: "-",
  Equal: "=",
  Backquote: "`",
};

for (let index = 0; index < 26; index += 1) {
  const letter = String.fromCharCode(65 + index);
  CODE_KEYS[`Key${letter}`] = letter;
}
for (let index = 0; index <= 9; index += 1) {
  CODE_KEYS[`Digit${index}`] = String(index);
}
for (let index = 1; index <= 12; index += 1) {
  CODE_KEYS[`F${index}`] = `F${index}`;
}

const DISPLAY_KEYS: Record<string, string> = {
  Escape: "Esc",
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
};

const ELECTRON_KEYS: Record<string, string> = {
  "+": "Plus",
};

export function runtimePlatform(): ShortcutPlatform {
  if (typeof navigator !== "undefined" && navigator.platform) {
    if (/mac/i.test(navigator.platform)) return "darwin";
    if (/win/i.test(navigator.platform)) return "win32";
    return "linux";
  }
  if (typeof process !== "undefined" && process.platform) return process.platform;
  return "linux";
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

export function normalizeEventKey(raw: string): string | null {
  if (raw === " ") return "Space";
  if (raw === "Esc") return "Escape";
  if (raw === "Del") return "Delete";
  if (raw.startsWith("Arrow")) {
    const direction = raw.slice(5);
    if (["Up", "Down", "Left", "Right"].includes(direction)) return direction;
  }
  return normalizeShortcutKey(raw);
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

export function formatBinding(binding: ShortcutBinding, platform: ShortcutPlatform = runtimePlatform()): string {
  const key = normalizeShortcutKey(binding.key) ?? binding.key;
  const displayKey = DISPLAY_KEYS[key] ?? key;
  if (platform === "darwin") {
    return `${binding.mod ? "⌘" : ""}${binding.ctrl ? "⌃" : ""}${binding.alt ? "⌥" : ""}${binding.shift ? "⇧" : ""}${displayKey}`;
  }
  const parts: string[] = [];
  if (binding.mod || binding.ctrl) parts.push("Ctrl");
  if (binding.alt) parts.push("Alt");
  if (binding.shift) parts.push("Shift");
  parts.push(displayKey);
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

function keyFromEvent(event: ShortcutEventLike, platform: ShortcutPlatform): string | null {
  if (platform === "darwin" && event.altKey && event.code) {
    const mapped = CODE_KEYS[event.code];
    if (mapped) return mapped;
  }
  return normalizeEventKey(String(event.key ?? ""));
}

export function bindingFromEvent(
  event: ShortcutEventLike,
  platform: ShortcutPlatform = runtimePlatform(),
): ShortcutBinding | null {
  const key = keyFromEvent(event, platform);
  if (!key) return null;
  const mac = platform === "darwin";
  return {
    mod: mac ? !!event.metaKey : false,
    ctrl: !!event.ctrlKey,
    alt: !!event.altKey,
    shift: !!event.shiftKey,
    key,
  };
}

function bindingSignature(binding: ShortcutBinding, platform: ShortcutPlatform): string {
  const mac = platform === "darwin";
  const meta = mac ? !!binding.mod : false;
  const ctrl = mac ? !!binding.ctrl : !!(binding.mod || binding.ctrl);
  const key = normalizeShortcutKey(binding.key) ?? binding.key;
  return `${meta ? "M" : ""}${ctrl ? "C" : ""}${binding.alt ? "A" : ""}${binding.shift ? "S" : ""}:${key}`;
}

export function bindingEquals(
  a: ShortcutBinding | null | undefined,
  b: ShortcutBinding | null | undefined,
  platform: ShortcutPlatform = runtimePlatform(),
): boolean {
  if (!a || !b) return false;
  return bindingSignature(a, platform) === bindingSignature(b, platform);
}

export function matchesShortcutEvent(
  event: ShortcutEventLike,
  binding: ShortcutBinding | null | undefined,
  platform: ShortcutPlatform = runtimePlatform(),
): boolean {
  if (!binding) return false;
  if (platform !== "darwin" && event.metaKey) return false;
  const fromEvent = bindingFromEvent(event, platform);
  if (!fromEvent) return false;
  return bindingEquals(fromEvent, binding, platform);
}

export function actionScope(actionId: ShortcutActionId): ShortcutScope {
  return SHORTCUT_ACTIONS.find((action) => action.id === actionId)?.scope ?? "app";
}

export function findConflict(
  bindings: Record<string, string | undefined>,
  actionId: ShortcutActionId,
  binding: ShortcutBinding,
  scopeOf: (id: ShortcutActionId) => ShortcutScope = actionScope,
  platform: ShortcutPlatform = runtimePlatform(),
): ShortcutActionId | null {
  const scope = scopeOf(actionId);
  for (const action of SHORTCUT_ACTIONS) {
    if (action.id === actionId) continue;
    if (scopeOf(action.id) !== scope) continue;
    const text = bindings[action.id] ?? action.default;
    const other = parseBinding(text) ?? parseBinding(action.default);
    if (!other) continue;
    if (bindingEquals(binding, other, platform)) return action.id;
  }
  return null;
}

export function resolveShortcuts(
  shortcuts: Record<string, string> | undefined | null,
  platform: ShortcutPlatform = runtimePlatform(),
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
        if (otherBinding && bindingEquals(binding, otherBinding, platform)) {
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

export function isDefaultShortcut(
  actionId: ShortcutActionId,
  binding: ShortcutBinding | string | null | undefined,
  platform: ShortcutPlatform = runtimePlatform(),
): boolean {
  const action = SHORTCUT_ACTIONS.find((item) => item.id === actionId);
  const def = action ? parseBinding(action.default) : null;
  const parsed = typeof binding === "string" ? parseBinding(binding) : binding;
  if (!def || !parsed) return true;
  return bindingEquals(parsed, def, platform);
}

export function toStoredShortcuts(
  shortcuts: Record<string, string> | undefined | null,
  platform: ShortcutPlatform = runtimePlatform(),
): Record<string, string> {
  const resolved = resolveShortcuts(shortcuts, platform);
  const stored: Record<string, string> = {};
  for (const action of SHORTCUT_ACTIONS) {
    const text = resolved[action.id];
    const binding = parseBinding(text);
    if (!binding || !validateBinding(binding)) continue;
    if (isDefaultShortcut(action.id, binding, platform)) continue;
    stored[action.id] = text;
  }
  return stored;
}
