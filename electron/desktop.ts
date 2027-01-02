import * as fs from "node:fs";
import * as path from "node:path";
import type {
  BrowserWindow,
  LoginItemSettings,
  LoginItemSettingsOptions,
  Menu,
  MenuItemConstructorOptions,
  NativeImage,
  Settings as ElectronLoginSettings,
  Tray,
} from "electron";
import { t } from "./i18n";

export type CloseBehavior = "quit" | "tray";

export type WindowCloseAction = "allow" | "hide" | "prompt";

export interface DesktopStatus {
  trayAvailable: boolean;
  trayVisible: boolean;
  autoLaunch: boolean;
  autoLaunchEffective: boolean;
  preventSleepActive: boolean;
  closeBehavior: CloseBehavior;
}

export interface DesktopSettingsLike {
  closeBehavior?: CloseBehavior;
  autoLaunch?: boolean;
  preventSleepWhileRunning?: boolean;
}

export function resolveWindowCloseAction(input: {
  quitting: boolean;
  busy: boolean;
  closeBehavior: CloseBehavior;
}): WindowCloseAction {
  if (input.quitting) return "allow";
  if (input.busy) return "prompt";
  if (input.closeBehavior === "tray") return "hide";
  return "allow";
}

export function shouldPreventSleep(input: { enabled: boolean; busy: boolean }): boolean {
  return input.enabled && input.busy;
}

export function trayMenuLabels(): { show: string; hide: string; newTask: string; quit: string } {
  return {
    show: t("显示主窗口"),
    hide: t("隐藏主窗口"),
    newTask: t("新建任务"),
    quit: t("退出 OmpBuddy"),
  };
}

export interface DesktopControllerOptions {
  getWindow: () => BrowserWindow | null;
  isQuitting: () => boolean;
  isBusy: () => boolean;
  getSettings: () => DesktopSettingsLike;
  onNewTask?: (win: BrowserWindow) => void;
  setQuitting?: () => void;
  /** Repo root for unpackaged tray icons (brand/png). */
  sourceRoot: string;
  appIconPath?: () => string | undefined;
}

export interface DesktopController {
  /** Create the tray when needed (closeBehavior=tray or hidden window) and destroy it otherwise. */
  syncTray(): void;
  /** Try to create the tray without changing settings; returns whether a tray can be shown. */
  ensureTray(): boolean;
  syncAutoLaunch(): void;
  syncPowerSave(): void;
  status(): DesktopStatus;
  dispose(): void;
}

export interface ElectronRuntime {
  app: {
    isPackaged: boolean;
    getAppPath(): string;
    quit(): void;
    setLoginItemSettings(settings: ElectronLoginSettings): void;
    getLoginItemSettings(options?: LoginItemSettingsOptions): LoginItemSettings;
  };
  Tray: new (image: NativeImage) => Tray;
  Menu: { buildFromTemplate(template: MenuItemConstructorOptions[]): Menu };
  nativeImage: { createFromPath(path: string): NativeImage };
  powerSaveBlocker: { start(type: string): number; stop(id: number): void; isStarted(id: number): boolean };
}

export function createDesktopController(
  options: DesktopControllerOptions,
  runtimeOverride?: ElectronRuntime,
): DesktopController {
  let runtime = runtimeOverride ?? null;
  const electronRuntime = (): ElectronRuntime => {
    // Lazy require keeps the pure helpers importable in Node tests without the Electron runtime.
    if (!runtime) runtime = require("electron") as ElectronRuntime;
    return runtime;
  };
  let tray: Tray | null = null;
  let trayUnavailable = false;
  let powerBlockerId: number | null = null;

  const settings = (): DesktopSettingsLike => options.getSettings();
  const closeBehavior = (): CloseBehavior => (settings().closeBehavior === "tray" ? "tray" : "quit");
  const currentWindow = (): BrowserWindow | null => {
    const win = options.getWindow();
    return win && !win.isDestroyed() ? win : null;
  };
  const windowShown = (win: BrowserWindow | null): boolean => !!win && win.isVisible() && !win.isMinimized();

  function trayIconPath(): string | undefined {
    const fileName = process.platform === "darwin" ? "icon-16.png" : "icon-32.png";
    const { app } = electronRuntime();
    if (app.isPackaged) {
      const packaged = path.join(process.resourcesPath, fileName);
      if (fs.existsSync(packaged)) return packaged;
    }
    const source = path.join(options.sourceRoot, "brand", "png", fileName);
    if (fs.existsSync(source)) return source;
    return options.appIconPath?.();
  }

  function showWindow(): void {
    const win = currentWindow();
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    syncTray();
  }

  function hideWindow(): void {
    const win = currentWindow();
    if (!win) return;
    win.hide();
    syncTray();
  }

  function triggerNewTask(): void {
    const win = currentWindow();
    if (!win) return;
    console.log("[ompbuddy] tray new-task");
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
    syncTray();
    if (options.onNewTask) options.onNewTask(win);
    else win.webContents.send("ompbuddy:tray:new-task");
  }

  function toggleWindow(): void {
    const win = currentWindow();
    if (!win) return;
    if (windowShown(win)) hideWindow();
    else showWindow();
  }

  function updateTrayMenu(): void {
    if (!tray) return;
    const { Menu } = electronRuntime();
    const labels = trayMenuLabels();
    const visible = windowShown(currentWindow());
    const template: MenuItemConstructorOptions[] = [
      {
        label: visible ? labels.hide : labels.show,
        click: () => {
          const win = currentWindow();
          if (windowShown(win)) {
            win?.hide();
            syncTray();
          } else {
            showWindow();
          }
        },
      },
      { label: labels.newTask, click: () => triggerNewTask() },
      { type: "separator" },
      {
        label: labels.quit,
        click: () => {
          options.setQuitting?.();
          electronRuntime().app.quit();
        },
      },
    ];
    tray.setContextMenu(Menu.buildFromTemplate(template));
  }

  function ensureTray(): boolean {
    if (tray) return true;
    if (trayUnavailable) return false;
    const { Tray, nativeImage } = electronRuntime();
    try {
      const iconPath = trayIconPath();
      if (!iconPath) throw new Error("tray icon not found");
      const image = nativeImage.createFromPath(iconPath);
      if (image.isEmpty()) throw new Error(`invalid tray icon: ${iconPath}`);
      const created = new Tray(image);
      created.setToolTip("OmpBuddy");
      created.on("click", () => toggleWindow());
      created.on("double-click", () => toggleWindow());
      tray = created;
      updateTrayMenu();
      console.log(`[ompbuddy] tray created icon=${iconPath}`);
      return true;
    } catch (err) {
      trayUnavailable = true;
      tray = null;
      console.warn(`[ompbuddy] tray unavailable: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  function syncTray(): void {
    try {
      const win = currentWindow();
      const hidden = !!win && !win.isVisible();
      const wantsTray = !options.isQuitting() && (closeBehavior() === "tray" || hidden);
      if (!wantsTray) {
        if (tray) {
          const old = tray;
          tray = null;
          try {
            old.destroy();
          } catch {
            /* already destroyed */
          }
          console.log("[ompbuddy] tray destroyed");
        }
        return;
      }
      if (ensureTray()) updateTrayMenu();
    } catch (err) {
      console.warn(`[ompbuddy] tray sync failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function syncAutoLaunch(): void {
    const enabled = settings().autoLaunch === true;
    try {
      const { app } = electronRuntime();
      app.setLoginItemSettings({
        openAtLogin: enabled,
        path: process.execPath,
        args: app.isPackaged ? [] : [app.getAppPath()],
      });
      console.log(`[ompbuddy] auto-launch=${enabled}`);
    } catch (err) {
      console.warn(`[ompbuddy] setLoginItemSettings failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function syncPowerSave(): void {
    try {
      const enabled = settings().preventSleepWhileRunning === true;
      const active = shouldPreventSleep({ enabled, busy: options.isBusy() });
      const { powerSaveBlocker } = electronRuntime();
      if (active) {
        if (powerBlockerId === null || !powerSaveBlocker.isStarted(powerBlockerId)) {
          powerBlockerId = powerSaveBlocker.start("prevent-app-suspension");
          console.log("[ompbuddy] prevent-sleep active");
        }
      } else if (powerBlockerId !== null) {
        const id = powerBlockerId;
        powerBlockerId = null;
        if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
        console.log("[ompbuddy] prevent-sleep inactive");
      }
    } catch (err) {
      console.warn(`[ompbuddy] powerSaveBlocker sync failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  function status(): DesktopStatus {
    const s = settings();
    let autoLaunchEffective = false;
    try {
      const { app } = electronRuntime();
      const info = process.platform === "win32"
        ? app.getLoginItemSettings({
            path: process.execPath,
            args: app.isPackaged ? [] : [app.getAppPath()],
          })
        : app.getLoginItemSettings();
      autoLaunchEffective = info.openAtLogin === true && info.executableWillLaunchAtLogin !== false;
    } catch {
      /* login item settings unavailable on this platform */
    }
    let preventSleepActive = false;
    if (powerBlockerId !== null) {
      try {
        preventSleepActive = electronRuntime().powerSaveBlocker.isStarted(powerBlockerId);
      } catch {
        /* powerSaveBlocker unavailable during shutdown */
      }
    }
    return {
      trayAvailable: !trayUnavailable,
      trayVisible: !!tray,
      autoLaunch: s.autoLaunch === true,
      autoLaunchEffective,
      preventSleepActive,
      closeBehavior: closeBehavior(),
    };
  }

  function dispose(): void {
    if (tray) {
      const old = tray;
      tray = null;
      try {
        old.destroy();
      } catch {
        /* already destroyed */
      }
    }
    if (powerBlockerId !== null) {
      const id = powerBlockerId;
      powerBlockerId = null;
      try {
        const { powerSaveBlocker } = electronRuntime();
        if (powerSaveBlocker.isStarted(id)) powerSaveBlocker.stop(id);
      } catch {
        /* app is shutting down */
      }
    }
  }

  return { syncTray, ensureTray, syncAutoLaunch, syncPowerSave, status, dispose };
}
