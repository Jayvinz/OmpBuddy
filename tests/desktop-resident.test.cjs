const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { EventEmitter } = require("node:events");

const desktop = require("../out/debug/electron/desktop.js");
const i18n = require("../out/debug/electron/i18n.js");
const { normalizeSettings, validateSettingsInputDetailed } = require("../out/debug/electron/store.js");

test("resolveWindowCloseAction covers quitting, busy and closeBehavior combinations", () => {
  const cases = [
    // quitting always allows close
    [true, false, "quit", "allow"],
    [true, false, "tray", "allow"],
    [true, true, "quit", "allow"],
    [true, true, "tray", "allow"],
    // busy prompts before anything else
    [false, true, "quit", "prompt"],
    [false, true, "tray", "prompt"],
    // idle: tray hides, quit allows
    [false, false, "quit", "allow"],
    [false, false, "tray", "hide"],
  ];
  for (const [quitting, busy, closeBehavior, expected] of cases) {
    assert.equal(
      desktop.resolveWindowCloseAction({ quitting, busy, closeBehavior }),
      expected,
      `quitting=${quitting} busy=${busy} closeBehavior=${closeBehavior}`,
    );
  }
});

test("shouldPreventSleep only returns true when enabled and busy", () => {
  assert.equal(desktop.shouldPreventSleep({ enabled: true, busy: true }), true);
  assert.equal(desktop.shouldPreventSleep({ enabled: true, busy: false }), false);
  assert.equal(desktop.shouldPreventSleep({ enabled: false, busy: true }), false);
  assert.equal(desktop.shouldPreventSleep({ enabled: false, busy: false }), false);
});

test("trayMenuLabels returns localized labels and restores language", () => {
  i18n.setMainLanguage("zh-CN");
  assert.deepEqual(desktop.trayMenuLabels(), {
    show: "显示主窗口",
    hide: "隐藏主窗口",
    newTask: "新建任务",
    quit: "退出 OmpBuddy",
  });
  i18n.setMainLanguage("en");
  assert.equal(desktop.trayMenuLabels().show, "Show main window");
  assert.equal(desktop.trayMenuLabels().hide, "Hide main window");
  assert.equal(desktop.trayMenuLabels().newTask, "New task");
  assert.equal(desktop.trayMenuLabels().quit, "Quit OmpBuddy");
  i18n.setMainLanguage("zh-CN");
});

test("normalizeSettings defaults desktop fields", () => {
  const settings = normalizeSettings({});
  assert.equal(settings.closeBehavior, "quit");
  assert.equal(settings.autoLaunch, false);
  assert.equal(settings.preventSleepWhileRunning, false);
  assert.deepEqual(settings.notifications, { enabled: true });
});

test("normalizeSettings keeps valid desktop fields and normalizes invalid values", () => {
  const valid = normalizeSettings({
    closeBehavior: "tray",
    autoLaunch: true,
    preventSleepWhileRunning: true,
    notifications: { enabled: false },
  });
  assert.equal(valid.closeBehavior, "tray");
  assert.equal(valid.autoLaunch, true);
  assert.equal(valid.preventSleepWhileRunning, true);
  assert.deepEqual(valid.notifications, { enabled: false });

  const invalid = normalizeSettings({
    closeBehavior: "minimize",
    autoLaunch: "yes",
    preventSleepWhileRunning: 1,
    notifications: { enabled: "no" },
  });
  assert.equal(invalid.closeBehavior, "quit");
  assert.equal(invalid.autoLaunch, false);
  assert.equal(invalid.preventSleepWhileRunning, false);
  assert.deepEqual(invalid.notifications, { enabled: true });

  assert.deepEqual(normalizeSettings({ notifications: "bad" }).notifications, { enabled: true });
});

test("desktop controller drives tray menu, new-task event, clicks and quit", () => {
  i18n.setMainLanguage("zh-CN");
  const state = {
    tray: null,
    trayDestroyed: 0,
    menu: null,
    quit: 0,
    blockers: new Map(),
    nextBlocker: 1,
    login: null,
  };
  const runtime = {
    app: {
      isPackaged: false,
      getAppPath: () => "G:/fake/out/debug",
      quit: () => {
        state.quit += 1;
      },
      setLoginItemSettings: (value) => {
        state.login = value;
      },
      getLoginItemSettings: () => ({ openAtLogin: state.login?.openAtLogin === true, executableWillLaunchAtLogin: true }),
    },
    Tray: class FakeTray extends EventEmitter {
      constructor() {
        super();
        state.tray = this;
      }
      setToolTip() {}
      setContextMenu(menu) {
        state.menu = menu;
      }
      destroy() {
        state.trayDestroyed += 1;
      }
    },
    Menu: {
      buildFromTemplate: (template) => ({ template }),
    },
    nativeImage: {
      createFromPath: (file) => ({ isEmpty: () => false, file }),
    },
    powerSaveBlocker: {
      start: (type) => {
        const id = state.nextBlocker++;
        state.blockers.set(id, type);
        return id;
      },
      stop: (id) => {
        state.blockers.delete(id);
      },
      isStarted: (id) => state.blockers.has(id),
    },
  };
  const winState = { visible: true, minimized: false, focused: 0, sent: [] };
  const win = {
    isDestroyed: () => false,
    isVisible: () => winState.visible,
    isMinimized: () => winState.minimized,
    restore: () => {
      winState.minimized = false;
    },
    show: () => {
      winState.visible = true;
    },
    hide: () => {
      winState.visible = false;
    },
    focus: () => {
      winState.focused += 1;
    },
    webContents: {
      send: (channel, ...args) => {
        winState.sent.push({ channel, args });
      },
    },
  };
  const settings = { closeBehavior: "tray", autoLaunch: false, preventSleepWhileRunning: false };
  let quitting = false;
  let newTaskCalls = 0;
  const controller = desktop.createDesktopController(
    {
      getWindow: () => win,
      isQuitting: () => quitting,
      isBusy: () => false,
      getSettings: () => settings,
      onNewTask: (target) => {
        newTaskCalls += 1;
        assert.equal(target, win);
      },
      setQuitting: () => {
        quitting = true;
      },
      sourceRoot: path.resolve(__dirname, ".."),
    },
    runtime,
  );

  controller.syncTray();
  assert.ok(state.tray, "tray created for closeBehavior=tray");
  const labels = () => state.menu.template.map((item) => item.label || item.type);
  assert.deepEqual(labels(), ["隐藏主窗口", "新建任务", "separator", "退出 OmpBuddy"]);
  assert.equal(controller.status().trayVisible, true);

  // Tray click toggles window visibility.
  state.tray.emit("click");
  assert.equal(winState.visible, false);
  assert.deepEqual(labels(), ["显示主窗口", "新建任务", "separator", "退出 OmpBuddy"]);
  state.tray.emit("click");
  assert.equal(winState.visible, true);

  // Hide via menu item.
  state.menu.template[0].click();
  assert.equal(winState.visible, false);
  assert.deepEqual(labels(), ["显示主窗口", "新建任务", "separator", "退出 OmpBuddy"]);

  // New task menu item shows/focuses window and notifies renderer.
  state.menu.template[1].click();
  assert.equal(newTaskCalls, 1);
  assert.equal(winState.visible, true);
  assert.ok(winState.focused >= 1);
  assert.deepEqual(labels(), ["隐藏主窗口", "新建任务", "separator", "退出 OmpBuddy"]);

  // Quit menu item marks quitting and quits the app.
  state.menu.template[3].click();
  assert.equal(quitting, true);
  assert.equal(state.quit, 1);

  controller.dispose();
  assert.ok(state.trayDestroyed >= 1);
  assert.equal(controller.status().trayVisible, false);

  // No onNewTask callback falls back to the renderer event channel.
  const settingsNoCallback = { closeBehavior: "tray" };
  const fallback = desktop.createDesktopController(
    {
      getWindow: () => win,
      isQuitting: () => false,
      isBusy: () => false,
      getSettings: () => settingsNoCallback,
      sourceRoot: path.resolve(__dirname, ".."),
    },
    runtime,
  );
  fallback.syncTray();
  state.menu.template[1].click();
  assert.deepEqual(winState.sent.at(-1), { channel: "ompbuddy:tray:new-task", args: [] });
  fallback.dispose();

  // closeBehavior=quit with visible window does not create a tray.
  const freshRuntime = { ...runtime, Tray: class extends EventEmitter { constructor() { super(); throw new Error("should not create tray"); } } };
  state.tray = null;
  const idle = desktop.createDesktopController(
    {
      getWindow: () => win,
      isQuitting: () => false,
      isBusy: () => false,
      getSettings: () => ({ closeBehavior: "quit" }),
      sourceRoot: path.resolve(__dirname, ".."),
    },
    freshRuntime,
  );
  idle.syncTray();
  assert.equal(state.tray, null);
  i18n.setMainLanguage("zh-CN");
});

test("desktop controller auto-launch uses app path and power save tracks busy", () => {
  const state = { blockers: new Map(), nextBlocker: 1, login: null, trayDestroyed: 0 };
  const runtime = {
    app: {
      isPackaged: false,
      getAppPath: () => "G:/fake/out/debug",
      quit: () => {},
      setLoginItemSettings: (value) => {
        state.login = value;
      },
      getLoginItemSettings: (options) => {
        state.loginQuery = options;
        return { openAtLogin: state.login?.openAtLogin === true, executableWillLaunchAtLogin: true };
      },
    },
    Tray: class extends EventEmitter {
      setToolTip() {}
      setContextMenu() {}
      destroy() {
        state.trayDestroyed += 1;
      }
    },
    Menu: { buildFromTemplate: (template) => ({ template }) },
    nativeImage: { createFromPath: (file) => ({ isEmpty: () => false, file }) },
    powerSaveBlocker: {
      start: (type) => {
        const id = state.nextBlocker++;
        state.blockers.set(id, type);
        return id;
      },
      stop: (id) => {
        state.blockers.delete(id);
      },
      isStarted: (id) => state.blockers.has(id),
    },
  };
  const settings = { closeBehavior: "quit", autoLaunch: true, preventSleepWhileRunning: true };
  let busy = true;
  const controller = desktop.createDesktopController(
    {
      getWindow: () => null,
      isQuitting: () => false,
      isBusy: () => busy,
      getSettings: () => settings,
      sourceRoot: path.resolve(__dirname, ".."),
    },
    runtime,
  );
  controller.syncAutoLaunch();
  assert.equal(state.login.openAtLogin, true);
  assert.equal(state.login.path, process.execPath);
  assert.deepEqual(state.login.args, ["G:/fake/out/debug"]);
  assert.equal(controller.status().autoLaunch, true);
  assert.equal(controller.status().autoLaunchEffective, true);
  if (process.platform === "win32") {
    assert.deepEqual(state.loginQuery.args, ["G:/fake/out/debug"]);
  } else {
    assert.equal(state.loginQuery, undefined);
  }
  settings.autoLaunch = false;
  controller.syncAutoLaunch();
  assert.equal(state.login.openAtLogin, false);
  assert.equal(controller.status().autoLaunch, false);
  assert.equal(controller.status().autoLaunchEffective, false);

  controller.syncPowerSave();
  assert.equal(state.blockers.size, 1);
  assert.equal([...state.blockers.values()][0], "prevent-app-suspension");
  assert.equal(controller.status().preventSleepActive, true);
  controller.syncPowerSave();
  assert.equal(state.blockers.size, 1, "blocker is not duplicated while still busy");
  busy = false;
  controller.syncPowerSave();
  assert.equal(state.blockers.size, 0);
  assert.equal(controller.status().preventSleepActive, false);
  controller.dispose();
});

test("validateSettingsInputDetailed accepts valid desktop settings and rejects invalid ones", () => {
  const ok = validateSettingsInputDetailed({
    closeBehavior: "tray",
    autoLaunch: true,
    preventSleepWhileRunning: true,
    notifications: { enabled: false },
  });
  assert.deepEqual(ok.errors, []);

  const invalid = validateSettingsInputDetailed({
    closeBehavior: "minimize",
    autoLaunch: "true",
    preventSleepWhileRunning: 1,
    notifications: { enabled: "yes" },
  });
  assert.equal(invalid.errors.length, 4);
  assert.ok(invalid.errors.includes("关闭窗口行为无效"));
  assert.ok(invalid.errors.includes("开机自启设置无效"));
  assert.ok(invalid.errors.includes("运行任务时防止休眠设置无效"));
  assert.ok(invalid.errors.includes("桌面通知设置无效"));

  assert.ok(validateSettingsInputDetailed({ notifications: null }).errors.includes("桌面通知设置无效"));
  assert.ok(validateSettingsInputDetailed({ notifications: [] }).errors.includes("桌面通知设置无效"));
});
