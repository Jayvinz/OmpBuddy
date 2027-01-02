const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const ts = require("typescript");

function loadTs(rel) {
  const full = path.join(__dirname, "..", rel);
  const source = fs.readFileSync(full, "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const module = { exports: {} };
  new Function("exports", "module", "require", outputText)(module.exports, module, (id) => {
    throw new Error(`${rel} should not require runtime module ${id}`);
  });
  return module.exports;
}

const shortcuts = loadTs("src/lib/shortcuts.ts");
const mainShortcuts = require("../out/debug/electron/shortcuts.js");
const i18n = require("../out/debug/electron/i18n.js");
const { SettingsStore, normalizeSettings, validateSettingsInputDetailed } = require("../out/debug/electron/store.js");

const PLATFORM = process.platform === "darwin" ? "darwin" : process.platform === "win32" ? "win32" : "linux";

test("SHORTCUT_ACTIONS exposes the seven R11 actions and defaults", () => {
  assert.equal(shortcuts.SHORTCUT_ACTIONS.length, 7);
  assert.deepEqual(
    shortcuts.SHORTCUT_ACTIONS.map((action) => [action.id, action.default, action.scope]),
    [
      ["globalSearch", "Mod+K", "app"],
      ["toggleSidebar", "Mod+B", "app"],
      ["toggleRightPanel", "Mod+Shift+B", "app"],
      ["openSettings", "Mod+,", "app"],
      ["newTask", "Mod+N", "app"],
      ["closeWindow", "Mod+W", "app"],
      ["toggleWindow", "Shift+Alt+W", "global"],
    ],
  );
  assert.equal(shortcuts.DEFAULT_SHORTCUTS.globalSearch, "Mod+K");
  assert.equal(shortcuts.DEFAULT_SHORTCUTS.toggleWindow, "Shift+Alt+W");
  assert.equal(mainShortcuts.SHORTCUT_ACTIONS.length, 7);
  assert.deepEqual(mainShortcuts.DEFAULT_SHORTCUTS, shortcuts.DEFAULT_SHORTCUTS);
});

test("parseBinding normalizes modifiers and keys", () => {
  assert.deepEqual(shortcuts.parseBinding("Mod+K"), { mod: true, ctrl: false, alt: false, shift: false, key: "K" });
  assert.deepEqual(shortcuts.parseBinding("Ctrl+Shift+F"), { mod: false, ctrl: true, alt: false, shift: true, key: "F" });
  assert.deepEqual(shortcuts.parseBinding("shift+alt+w"), { mod: false, ctrl: false, alt: true, shift: true, key: "W" });
  assert.deepEqual(shortcuts.parseBinding("Mod+,"), { mod: true, ctrl: false, alt: false, shift: false, key: "," });
  assert.deepEqual(shortcuts.parseBinding("F12"), { mod: false, ctrl: false, alt: false, shift: false, key: "F12" });
  assert.deepEqual(shortcuts.parseBinding("Ctrl+Plus"), { mod: false, ctrl: true, alt: false, shift: false, key: "+" });
  assert.deepEqual(shortcuts.parseBinding("Ctrl++"), { mod: false, ctrl: true, alt: false, shift: false, key: "+" });
  assert.deepEqual(shortcuts.parseBinding("Ctrl+Space"), { mod: false, ctrl: true, alt: false, shift: false, key: "Space" });
  assert.equal(shortcuts.parseBinding("Cmd+K").mod, true);
  for (const bad of ["", "Ctrl+", "Ctrl+Unknown", "Ctrl+A+B", "K+Ctrl", "Ctrl+Space+Tab"]) {
    assert.equal(shortcuts.parseBinding(bad), null, bad);
  }
  assert.equal(shortcuts.parseBinding("K").key, "K");
  assert.equal(shortcuts.validateBinding(shortcuts.parseBinding("K")), false);
});

test("validateBinding requires a non-shift modifier or an F-key", () => {
  assert.equal(shortcuts.validateBinding(shortcuts.parseBinding("Mod+K")), true);
  assert.equal(shortcuts.validateBinding(shortcuts.parseBinding("Ctrl+Shift+F")), true);
  assert.equal(shortcuts.validateBinding(shortcuts.parseBinding("F1")), true);
  assert.equal(shortcuts.validateBinding(shortcuts.parseBinding("Shift+F1")), true);
  assert.equal(shortcuts.validateBinding(shortcuts.parseBinding("Ctrl+Space")), true);
  for (const bad of ["K", "Escape", "Enter", "Tab", "Space", "Shift+K", "Shift+Space"]) {
    assert.equal(shortcuts.validateBinding(shortcuts.parseBinding(bad)), false, bad);
  }
  assert.equal(shortcuts.validateBinding(null), false);
});

test("formatBinding renders Windows and macOS styles", () => {
  const modK = shortcuts.parseBinding("Mod+K");
  assert.equal(shortcuts.formatBinding(modK, "win32"), "Ctrl+K");
  assert.equal(shortcuts.formatBinding(modK, "darwin"), "⌘K");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Mod+Shift+B"), "win32"), "Ctrl+Shift+B");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Mod+Shift+B"), "darwin"), "⌘⇧B");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Ctrl+Shift+F"), "win32"), "Ctrl+Shift+F");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Ctrl+Shift+F"), "darwin"), "⌃⇧F");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Shift+Alt+W"), "win32"), "Alt+Shift+W");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Shift+Alt+W"), "darwin"), "⌥⇧W");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Mod+,"), "win32"), "Ctrl+,");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("Mod+,"), "darwin"), "⌘,");
  assert.equal(shortcuts.formatBinding(shortcuts.parseBinding("F1"), "win32"), "F1");
});

test("formatElectronAccelerator maps modifiers and keys", () => {
  assert.equal(shortcuts.formatElectronAccelerator(shortcuts.parseBinding("Mod+K")), "CommandOrControl+K");
  assert.equal(shortcuts.formatElectronAccelerator(shortcuts.parseBinding("Ctrl+Shift+F")), "Control+Shift+F");
  assert.equal(shortcuts.formatElectronAccelerator(shortcuts.parseBinding("Shift+Alt+W")), "Alt+Shift+W");
  assert.equal(shortcuts.formatElectronAccelerator(shortcuts.parseBinding("Mod+,")), "CommandOrControl+,");
  assert.equal(shortcuts.formatElectronAccelerator(shortcuts.parseBinding("Ctrl++")), "Control+Plus");
  assert.equal(mainShortcuts.formatElectronAccelerator(mainShortcuts.parseBinding("Mod+K")), "CommandOrControl+K");
  assert.equal(mainShortcuts.formatElectronAccelerator(mainShortcuts.parseBinding("Shift+Alt+W")), "Alt+Shift+W");
});

test("bindingFromEvent maps platform meta/ctrl semantics", () => {
  const winEvent = { key: "F", code: "KeyF", ctrlKey: true, shiftKey: true, altKey: false, metaKey: false };
  assert.deepEqual(shortcuts.bindingFromEvent(winEvent, "win32"), { mod: false, ctrl: true, alt: false, shift: true, key: "F" });
  const macEvent = { key: "b", code: "KeyB", metaKey: true, shiftKey: true, ctrlKey: false, altKey: false };
  assert.deepEqual(shortcuts.bindingFromEvent(macEvent, "darwin"), { mod: true, ctrl: false, alt: false, shift: true, key: "B" });
  const macCtrl = { key: "k", code: "KeyK", metaKey: false, ctrlKey: true, altKey: false, shiftKey: false };
  assert.deepEqual(shortcuts.bindingFromEvent(macCtrl, "darwin"), { mod: false, ctrl: true, alt: false, shift: false, key: "K" });
  const macAlt = { key: "∑", code: "KeyW", metaKey: false, ctrlKey: false, altKey: true, shiftKey: true };
  assert.equal(shortcuts.bindingFromEvent(macAlt, "darwin").key, "W");
  assert.equal(shortcuts.bindingFromEvent({ key: " " }, "win32").key, "Space");
  assert.equal(shortcuts.bindingFromEvent({ key: "Escape" }, "win32").key, "Escape");
  assert.equal(shortcuts.bindingFromEvent({ key: "Dead" }, "win32"), null);
});

test("matchesShortcutEvent respects platform modifiers, shift and key case", () => {
  const modK = shortcuts.parseBinding("Mod+K");
  assert.equal(shortcuts.matchesShortcutEvent({ key: "k", ctrlKey: true }, modK, "win32"), true);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "K", ctrlKey: true, shiftKey: true }, modK, "win32"), false);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "k", ctrlKey: true, altKey: true }, modK, "win32"), false);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "k", metaKey: true }, modK, "win32"), false);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "k", metaKey: true }, modK, "darwin"), true);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "k", ctrlKey: true }, modK, "darwin"), false);

  const modShiftB = shortcuts.parseBinding("Mod+Shift+B");
  assert.equal(shortcuts.matchesShortcutEvent({ key: "B", ctrlKey: true, shiftKey: true }, modShiftB, "win32"), true);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "b", ctrlKey: true }, modShiftB, "win32"), false);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "B", metaKey: true, shiftKey: true }, modShiftB, "darwin"), true);

  const ctrlShiftF = shortcuts.parseBinding("Ctrl+Shift+F");
  assert.equal(shortcuts.matchesShortcutEvent({ key: "F", ctrlKey: true, shiftKey: true }, ctrlShiftF, "win32"), true);
  assert.equal(shortcuts.matchesShortcutEvent({ key: "F", metaKey: true, shiftKey: true }, ctrlShiftF, "darwin"), false);
});

test("findConflict detects same-scope conflicts with platform semantics", () => {
  const scopeOf = (id) => shortcuts.SHORTCUT_ACTIONS.find((action) => action.id === id).scope;
  const resolved = shortcuts.resolveShortcuts(undefined, "win32");
  assert.equal(
    shortcuts.findConflict(resolved, "globalSearch", shortcuts.parseBinding("Ctrl+B"), scopeOf, "win32"),
    "toggleSidebar",
  );
  assert.equal(
    shortcuts.findConflict(resolved, "globalSearch", shortcuts.parseBinding("Mod+Shift+B"), scopeOf, "win32"),
    "toggleRightPanel",
  );
  assert.equal(
    shortcuts.findConflict(resolved, "globalSearch", shortcuts.parseBinding("Ctrl+Shift+F"), scopeOf, "win32"),
    null,
  );
  assert.equal(
    shortcuts.findConflict(resolved, "toggleSidebar", shortcuts.parseBinding("Ctrl+K"), scopeOf, "win32"),
    "globalSearch",
  );
  // On macOS explicit Ctrl and Mod (Cmd) are distinct.
  assert.equal(
    shortcuts.findConflict(shortcuts.resolveShortcuts(undefined, "darwin"), "globalSearch", shortcuts.parseBinding("Ctrl+B"), scopeOf, "darwin"),
    null,
  );
  // Cmd+K parses as Mod and conflicts with Mod+K on macOS.
  assert.equal(
    shortcuts.findConflict(shortcuts.resolveShortcuts(undefined, "darwin"), "globalSearch", shortcuts.parseBinding("Cmd+B"), scopeOf, "darwin"),
    "toggleSidebar",
  );
  // Different scopes never conflict.
  assert.equal(
    shortcuts.findConflict(resolved, "toggleWindow", shortcuts.parseBinding("Ctrl+K"), scopeOf, "win32"),
    null,
  );
});

test("resolveShortcuts merges defaults and drops unknown, invalid and conflicting overrides", () => {
  assert.deepEqual(shortcuts.resolveShortcuts(undefined, "win32"), shortcuts.DEFAULT_SHORTCUTS);
  const resolved = shortcuts.resolveShortcuts(
    {
      unknownAction: "Ctrl+U",
      globalSearch: "Ctrl+Shift+F",
      toggleSidebar: "not-a-binding",
      toggleRightPanel: "Ctrl+B",
    },
    "win32",
  );
  assert.equal(resolved.globalSearch, "Ctrl+Shift+F");
  assert.equal(resolved.toggleSidebar, "Mod+B");
  // Ctrl+B conflicts with toggleSidebar's default Mod+B on Windows, so the override is dropped.
  assert.equal(resolved.toggleRightPanel, "Mod+Shift+B");
  assert.equal(resolved.toggleWindow, "Shift+Alt+W");

  const mac = shortcuts.resolveShortcuts({ globalSearch: "Ctrl+Shift+F", toggleSidebar: "Cmd+B" }, "darwin");
  assert.equal(mac.globalSearch, "Ctrl+Shift+F");
  assert.equal(mac.toggleSidebar, "Mod+B");

  // Two overrides colliding: the first action in registry order wins, the second falls back to its default.
  const collision = shortcuts.resolveShortcuts({ globalSearch: "Ctrl+Shift+F", toggleSidebar: "Ctrl+Shift+F" }, "win32");
  assert.equal(collision.globalSearch, "Ctrl+Shift+F");
  assert.equal(collision.toggleSidebar, "Mod+B");
});

test("resolveShortcuts lets overrides reclaim and swap keys freed by other overrides", () => {
  for (const [name, resolve] of [
    ["renderer", (overrides) => shortcuts.resolveShortcuts(overrides, "win32")],
    ["main", (overrides) => mainShortcuts.resolveShortcuts(overrides, "win32")],
  ]) {
    const reclaimed = resolve({
      globalSearch: "Ctrl+B",
      toggleSidebar: "Ctrl+J",
    });
    assert.equal(reclaimed.globalSearch, "Ctrl+B", `${name}: reclaimed globalSearch`);
    assert.equal(reclaimed.toggleSidebar, "Ctrl+J", `${name}: override toggleSidebar`);

    const swapped = resolve({
      globalSearch: "Ctrl+B",
      toggleSidebar: "Ctrl+K",
    });
    assert.equal(swapped.globalSearch, "Ctrl+B", `${name}: swapped globalSearch`);
    assert.equal(swapped.toggleSidebar, "Ctrl+K", `${name}: swapped toggleSidebar`);
  }
});

test("toStoredShortcuts keeps only non-default overrides", () => {
  assert.deepEqual(shortcuts.toStoredShortcuts(undefined, "win32"), {});
  assert.deepEqual(shortcuts.toStoredShortcuts({ globalSearch: "Ctrl+Shift+F" }, "win32"), {
    globalSearch: "Ctrl+Shift+F",
  });
  assert.deepEqual(shortcuts.toStoredShortcuts({ globalSearch: "Mod+K", toggleSidebar: "Ctrl+B" }, "win32"), {});
});

test("settings store normalizes and validates shortcuts", () => {
  const defaults = normalizeSettings({});
  assert.equal(defaults.shortcuts, undefined);

  const normalized = normalizeSettings({
    shortcuts: {
      globalSearch: "Ctrl+Shift+F",
      toggleWindow: "Ctrl+Alt+W",
      unknownAction: "Ctrl+U",
      toggleSidebar: "not-a-binding",
      openSettings: "Ctrl+Space",
    },
  });
  assert.deepEqual(normalized.shortcuts, {
    globalSearch: "Ctrl+Shift+F",
    toggleWindow: "Ctrl+Alt+W",
    openSettings: "Ctrl+Space",
  });

  // Entries equal to the platform default are dropped.
  assert.equal(normalizeSettings({ shortcuts: { globalSearch: PLATFORM === "darwin" ? "Cmd+K" : "Mod+K" } }).shortcuts, undefined);
  if (PLATFORM !== "darwin") {
    assert.equal(normalizeSettings({ shortcuts: { globalSearch: "Ctrl+K" } }).shortcuts, undefined);
  }
  assert.deepEqual(normalizeSettings({ shortcuts: "bad" }).shortcuts, undefined);
  assert.deepEqual(normalizeSettings({ shortcuts: { globalSearch: 42 } }).shortcuts, undefined);

  const ok = validateSettingsInputDetailed({ shortcuts: { globalSearch: "Ctrl+Shift+F", toggleWindow: "Shift+Alt+W" } });
  assert.deepEqual(ok.errors, []);
  assert.deepEqual(validateSettingsInputDetailed({ shortcuts: {} }).errors, []);

  const unknown = validateSettingsInputDetailed({ shortcuts: { nope: "Ctrl+K" } });
  assert.ok(unknown.errors.some((message) => message.includes("未知快捷键动作")));
  const invalid = validateSettingsInputDetailed({ shortcuts: { globalSearch: "K" } });
  assert.ok(invalid.errors.some((message) => message.includes("快捷键绑定无效")));
  const nonString = validateSettingsInputDetailed({ shortcuts: { globalSearch: 42 } });
  assert.ok(nonString.errors.some((message) => message.includes("快捷键绑定无效")));
  for (const bad of [null, [], "Ctrl+K", 1]) {
    const result = validateSettingsInputDetailed({ shortcuts: bad });
    assert.ok(result.errors.some((message) => message.includes("快捷键设置格式不正确")), String(bad));
  }
});

test("SettingsStore persists shortcuts and clears them when reset", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-shortcuts-"));
  try {
    const store = new SettingsStore(dir, path.join(dir, "workspace"));
    store.save({ shortcuts: { globalSearch: "Ctrl+Shift+F", toggleWindow: "Ctrl+Alt+W" } });
    assert.deepEqual(store.get().shortcuts, { globalSearch: "Ctrl+Shift+F", toggleWindow: "Ctrl+Alt+W" });
    const onDisk = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));
    assert.deepEqual(onDisk.shortcuts, { globalSearch: "Ctrl+Shift+F", toggleWindow: "Ctrl+Alt+W" });

    const reloaded = new SettingsStore(dir, path.join(dir, "workspace"));
    assert.deepEqual(reloaded.get().shortcuts, { globalSearch: "Ctrl+Shift+F", toggleWindow: "Ctrl+Alt+W" });

    reloaded.save({ shortcuts: {} });
    assert.equal(reloaded.get().shortcuts, undefined);
    const cleared = JSON.parse(fs.readFileSync(path.join(dir, "settings.json"), "utf8"));
    assert.equal(Object.prototype.hasOwnProperty.call(cleared, "shortcuts"), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("global shortcut controller registers, toggles the window, and reports failures", () => {
  i18n.setMainLanguage("zh-CN");
  const registered = new Map();
  const unregistered = [];
  let failAccelerator = "Control+Alt+Delete";
  let unregisterAllCalls = 0;
  const runtime = {
    globalShortcut: {
      register: (accelerator, callback) => {
        if (accelerator === failAccelerator) return false;
        registered.set(accelerator, callback);
        return true;
      },
      unregister: (accelerator) => {
        unregistered.push(accelerator);
        registered.delete(accelerator);
      },
      unregisterAll: () => {
        unregisterAllCalls += 1;
        registered.clear();
      },
    },
  };
  const winState = { visible: true, focused: true, minimized: false, shown: 0, hidden: 0, focusedCount: 0 };
  const win = {
    isDestroyed: () => false,
    isVisible: () => winState.visible,
    isFocused: () => winState.focused,
    isMinimized: () => winState.minimized,
    restore: () => {
      winState.minimized = false;
    },
    show: () => {
      winState.visible = true;
      winState.shown += 1;
    },
    hide: () => {
      winState.visible = false;
      winState.hidden += 1;
    },
    focus: () => {
      winState.focusedCount += 1;
    },
  };
  let windowRef = win;
  let created = 0;
  let toggled = 0;
  const logs = [];
  const originalLog = console.log;
  console.log = (...args) => {
    logs.push(args.join(" "));
  };
  try {
    const controller = mainShortcuts.createGlobalShortcutController(
      {
        getWindow: () => windowRef,
        createWindow: () => {
          created += 1;
          windowRef = win;
        },
        onWindowToggled: () => {
          toggled += 1;
        },
      },
      runtime,
    );
    assert.deepEqual(controller.status(), { toggleWindow: { registered: false } });

    const ok = controller.register({ toggleWindow: "Shift+Alt+W" });
    assert.equal(ok.registered, true);
    assert.equal(ok.accelerator, "Alt+Shift+W");
    assert.equal(registered.has("Alt+Shift+W"), true);
    assert.ok(logs.some((line) => line.includes("[ompbuddy] global-shortcut accelerator=Alt+Shift+W registered=true")));
    assert.deepEqual(controller.status(), { toggleWindow: { registered: true, accelerator: "Alt+Shift+W" } });

    registered.get("Alt+Shift+W")();
    assert.equal(winState.visible, false);
    assert.equal(toggled, 1);
    registered.get("Alt+Shift+W")();
    assert.equal(winState.visible, true);
    assert.equal(winState.focusedCount, 1);
    assert.equal(toggled, 2);

    // Failure keeps the saved binding out of the registered set and exposes a localized error.
    const failed = controller.register({ toggleWindow: "Ctrl+Alt+Del" });
    assert.equal(failed.registered, false);
    assert.equal(failed.accelerator, "Control+Alt+Delete");
    assert.equal(failed.error, "全局快捷键注册失败，可能被其他应用占用");
    assert.equal(registered.size, 0);
    assert.deepEqual(unregistered, ["Alt+Shift+W"]);
    assert.ok(logs.some((line) => line.includes("accelerator=Control+Alt+Delete registered=false")));
    assert.deepEqual(controller.status(), {
      toggleWindow: { registered: false, error: "全局快捷键注册失败，可能被其他应用占用", accelerator: "Control+Alt+Delete" },
    });

    // Invalid override falls back to the default accelerator.
    const fallback = controller.register({ toggleWindow: "not-a-binding" });
    assert.equal(fallback.registered, true);
    assert.equal(fallback.accelerator, "Alt+Shift+W");

    // Missing window creates one.
    windowRef = null;
    controller.toggleWindow();
    assert.equal(created, 1);
    assert.equal(toggled, 3);

    controller.dispose();
    assert.equal(registered.size, 0);
    assert.deepEqual(controller.status(), { toggleWindow: { registered: false } });
    assert.equal(unregisterAllCalls, 0);
  } finally {
    console.log = originalLog;
    i18n.setMainLanguage("zh-CN");
  }
});
