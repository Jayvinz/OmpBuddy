import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeTheme, net, Notification, protocol, safeStorage, shell } from "electron";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import {
  attachBrowserGuest,
  captureBrowser,
  clearBrowserData,
  findInBrowser,
  hardenWebview,
  setBrowserZoom,
  setupBrowserSession,
  stopBrowserFind,
  type BrowserNotice,
} from "./browser";
import {
  checkoutGitBranch,
  cleanupWorktrees,
  cloneGitRepo,
  commitGitChanges,
  createGitBranch,
  createWorktree,
  discardGitFile,
  fetchGitInfo,
  getGitChanges,
  getGitDirtyInfo,
  getGitFileDiff,
  getGitInfo,
  previewWorktreeCleanup,
  pushGitChanges,
  removeCreatedWorktree,
  resolveUntrackedForTrash,
  restoreGitFile,
  stageGitFiles,
  unstageGitFiles,
  type GitDirtyAction,
  type WorktreeCleanupCriteria,
} from "./git";
import { cloneDestination, discardClonedWorkspace, parseCloneUrl, repoNameFromUrl } from "./git-clone";
import { PtyManager } from "./terminal";
import { revealWorkspaceItem, startWorkspaceWatch, stopAllWorkspaceWatches, stopWorkspaceWatch } from "./workspace-fs";
import { handleMediaRequest, registerMediaToken } from "./workspace-media";
import {
  backupPathsForSession,
  backupStats,
  clearSessionBackups,
  isValidBackupId,
  isValidSessionId,
  normalizeRelPath,
  readBackupConfig,
  readBackupContent,
  readSessionBackups,
  restoreBackup,
  writeBackupConfig,
} from "./backups";
import {
  clearStorageItem,
  collectStorageUsage,
  isStorageItemId,
  type StoragePaths,
} from "./storage";
import { ensureOmpBuddyExtensions } from "./omp/extensions";
import { t, resolveLanguage, setMainLanguage } from "./i18n";
import {
  readPersonalization,
  resetPersonalizationFile,
  validatePersonalizationText,
  writePersonalizationFile,
  type PersonalizationKind,
} from "./personalization";
import { checkForUpdates, downloadReleaseFile, parseReleaseDownload } from "./update";
import {
  listWorkspaceDir,
  MAX_TEXT_BYTES,
  readWorkspaceFile,
  renameWorkspacePath,
  writeWorkspaceFile,
  type FsMediaResult,
} from "./workspace-fs-core";
import { invalidateMentionSearchCache, searchMentionFiles } from "./mention-search";
import { OmpKernel, type KernelPaths } from "./omp/kernel";
import { ensureVendorWorkspaceLinks } from "./omp/vendorLinks";
import { AutomationService } from "./automations";
import { createDesktopController, resolveWindowCloseAction, type DesktopController, type DesktopStatus } from "./desktop";
import { createGlobalShortcutController, type GlobalShortcutController } from "./shortcuts";
import { OmpCli } from "./omp/cli";
import {
  applyOmpSettings,
  listOmpSettings,
  setOmpModelRole,
  validateOmpSettings,
  type OmpSettingChange,
  type OmpSettingsOptions,
} from "./omp/settings";
import { isRollbackableModelConfigFailure, probeChatModel, probeProviderEndpoint, runOmpModels, type ChatProbeResult, type EndpointProbeResult, type ModelDiagnostic, type OmpModelsRunRequest } from "./omp/models";
import { runProbeHelper } from "./omp/probe-via-helper";
import { clearProviderCatalogCache, getProviderCatalog, type ProviderCatalog } from "./omp/providers";
import { computeProviderFingerprint, ModelHealthStore, type ProviderHealthMap } from "./omp/model-health";
import { parseModelsYmlWithOmp } from "./omp/models-io";
import { startTerminalLogin, type TerminalLoginSession } from "./omp/terminal-login";
import { getPluginSnapshot, parsePluginAction, runPluginAction } from "./omp/plugins";
import { getAutoresearchSnapshot } from "./omp/autoresearch";
import { clearApprovalGrants, listApprovalGrants } from "./security";
import { runCommitSuggestion } from "./omp/commit";
import { SearchService } from "./search";
import {
  deleteSession,
  isSessionMode,
  isSessionStatus,
  listSessions,
  readSessionMeta,
  readSessionSubagentMessages,
  readSessionSubagents,
  renameSession,
  sessionFilePath,
  SessionStatusStore,
  setSessionArchived,
  setSessionGroup,
  setSessionMode,
  setSessionWorktree,
  updateSessionTitleSlot,
  type SessionWorktreeMeta,
} from "./sessions";
import { resolveAppPaths, resolveVariant } from "./paths";
import {
  isThemeId,
  normalizeTheme,
  resolveThemeMode,
  themeShell,
  themeSource,
  type ThemeId,
  type ThemeMode,
} from "./theme";
import { ScreenshotService } from "./screenshot/service";
import { createTaskDir, discardTaskDir } from "./task-workspace";
import {
  normalizeSettings,
  renderModelsYml,
  sameWorkspacePath,
  SettingsStore,
  validateSettingsInputDetailed,
  workspacePathKey,
  type ApprovalMode,
  type OmpBuddySettings,
} from "./store";
import { workspaceIdFor } from "./remote/protocol";
import { RemoteService } from "./remote/service";
import {
  ensureRestrictedOverlay,
  isRestricted,
  isWorkspaceTrust,
  setTrustMap,
} from "./workspace-trust";
import {
  CURRENT_SETUP_VERSION,
  closeSetupWizard,
  localDateKey,
  readSetupState,
  recordSetupAutoShow,
  writeSetupState,
} from "./setup-state";
import {
  cacheConnectorToolNames,
  createCapabilitiesDeps,
  getConnectorToolState,
  installCapability,
  invalidateCapabilitiesCache,
  listCapabilities,
  readCapabilityDetail,
  readConnectorTools,
  recoverCapabilityTransactions,
  removeCapability,
  saveCapability,
  startCapabilitiesWatcher,
  testConnector,
  toggleCapability,
  type CapabilityKind,
  type InstallCapabilityInput,
  type RemoveCapabilityInput,
  type SaveCapabilityInput,
  type ToggleCapabilityInput,
} from "./capabilities";
import { readPolicy, setConnectorDisabledTools } from "./mcp-tool-policy";
import {
  flushCapabilityUsage,
  getCapabilityUsageSnapshot,
  initCapabilityUsage,
  invalidateCapabilityUsageNames,
  recordFrameUsage,
  recordPromptUsage,
  setCapabilityUsageSource,
  warmCapabilityUsageNames,
} from "./capability-usage";

const APP_NAME = "OmpBuddy";
const APP_ID = "com.ompbuddy.app";

/** out/<variant> (unpackaged) or resources/app (packaged). */
const BUNDLE_ROOT = path.resolve(__dirname, "..");
/** Repo root for unpackaged builds (vendor/ lives there); unused when packaged. */
const SOURCE_ROOT = path.resolve(BUNDLE_ROOT, "..", "..");
const VARIANT = resolveVariant({ packaged: app.isPackaged, bundleDir: BUNDLE_ROOT });
const APP_PATHS = resolveAppPaths({
  variant: VARIANT,
  packaged: app.isPackaged,
  appData: app.getPath("appData"),
  localAppData: process.platform === "win32" ? process.env.LOCALAPPDATA : undefined,
  homeDir: os.homedir(),
  env: process.env,
});
for (const warning of APP_PATHS.warnings) console.warn(`[ompbuddy] ${warning}`);
app.setName(APP_NAME);
if (process.platform === "win32") app.setAppUserModelId(APP_ID);
// Must run before requestSingleInstanceLock() and any session/window creation.
app.setPath("userData", APP_PATHS.userDataDir);
app.setPath("sessionData", APP_PATHS.userDataDir);
initCapabilityUsage(APP_PATHS.userDataDir);

/** Dev-server URL is only honored when scripts/dev.mjs launched us and the host is local. */
function resolveDevUrl(): string | undefined {
  if (app.isPackaged || process.env.OB_DEV !== "1") return undefined;
  const raw = process.env.OB_DEV_URL?.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return raw;
  } catch {
    /* fall through */
  }
  console.warn("[ompbuddy] 忽略非本机的 OB_DEV_URL");
  return undefined;
}

// Native caption buttons paint above web content; transparent colors let modal backdrops cover them.
const TITLEBAR_OVERLAY_HIDDEN = { color: "#00000000", symbolColor: "#00000000", height: 30 };
let currentTheme: ThemeId = "light";
let currentMode: ThemeMode = "light";
let currentOverlay = { color: "#f4eee1", symbolColor: "#12211c", height: 30 };
let titlebarOverlayHidden = false;

function applyWindowAppearance(theme: ThemeId, options: { knownMode?: ThemeMode; fromRenderer?: boolean } = {}): void {
  currentTheme = theme;
  // Startup forces the saved mode so the first CSS paint matches; once the renderer applies data-mode,
  // keep nativeTheme on "system" so matchMedia continues to report the real OS preference.
  nativeTheme.themeSource = options.fromRenderer ? "system" : themeSource(theme);
  const mode = options.knownMode ?? resolveThemeMode(theme, nativeTheme.shouldUseDarkColors);
  currentMode = mode;
  const shell = themeShell(theme, mode);
  currentOverlay = { color: shell.sidebarBg, symbolColor: shell.symbolColor, height: 30 };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.setBackgroundColor(shell.mainBg);
    if (!titlebarOverlayHidden && process.platform !== "darwin") mainWindow.setTitleBarOverlay(currentOverlay);
  }
}

let store: SettingsStore;
let modelHealth: ModelHealthStore;
const terminalLogins = new Map<string, TerminalLoginSession>();
let statusStore: SessionStatusStore;
let searchService: SearchService | null = null;
let mainWindow: BrowserWindow | null = null;
const kernels = new Map<string, OmpKernel>();
const kernelStarts = new Map<string, Promise<void>>();
const kernelBusyKeys = new Set<string>();
const kernelPendingSyncKeys = new Set<string>();
let stopCapabilitiesWatcher: (() => void) | undefined;
let ptyManager: PtyManager | null = null;
let activeCli: OmpCli | null = null;
let rendererReloadEpoch = 0;
const updateDownloads = new Map<number, AbortController>();
let screenshotService: ScreenshotService | null = null;
let automationService: AutomationService | null = null;
let desktop: DesktopController | null = null;
let globalShortcuts: GlobalShortcutController | null = null;
let remoteService: RemoteService | null = null;
let isQuitting = false;
let promptingClose = false;
let shortcutCaptureActive = false;

function appBusy(): boolean {
  return kernelBusyKeys.size > 0 || automationService?.hasActiveRuns() === true;
}

function syncPowerSaveState(): void {
  desktop?.syncPowerSave();
}

function desktopStatusSnapshot(): DesktopStatus {
  if (desktop) return desktop.status();
  const s = store.get();
  return {
    trayAvailable: false,
    trayVisible: false,
    autoLaunch: s.autoLaunch === true,
    autoLaunchEffective: false,
    preventSleepActive: false,
    closeBehavior: s.closeBehavior === "tray" ? "tray" : "quit",
  };
}

function terminalManager(): PtyManager {
  if (!ptyManager) {
    ptyManager = new PtyManager(
      (id, data) => mainWindow?.webContents.send("ompbuddy:terminal:data", { id, data }),
      (payload) => mainWindow?.webContents.send("ompbuddy:terminal:exit", payload),
    );
  }
  return ptyManager;
}

function isMainSender(event: { sender: Electron.WebContents }): boolean {
  return !!mainWindow && !mainWindow.isDestroyed() && event.sender === mainWindow.webContents;
}

type IpcResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: string; code?: string; data?: Record<string, unknown> };

const SAFE_OPEN_EXTENSIONS: Record<string, true> = {
  ".html": true,
  ".htm": true,
  ".txt": true,
  ".md": true,
  ".json": true,
  ".log": true,
  ".png": true,
  ".jpg": true,
  ".jpeg": true,
  ".gif": true,
  ".webp": true,
  ".pdf": true,
  ".mp3": true,
  ".wav": true,
  ".ogg": true,
  ".m4a": true,
  ".flac": true,
  ".aac": true,
  ".opus": true,
  ".mp4": true,
  ".webm": true,
  ".mov": true,
  ".m4v": true,
};

const ok = <T>(data: T): IpcResult<T> => ({ ok: true, data });
const fail = (err: unknown): IpcResult<never> => {
  const error = err instanceof Error ? err.message : String(err);
  if (err && typeof err === "object" && "code" in err && typeof err.code === "string" && err.code) {
    const data = "data" in err && err.data && typeof err.data === "object" ? (err.data as Record<string, unknown>) : undefined;
    return { ok: false, error, code: err.code, ...(data ? { data } : {}) };
  }
  return { ok: false, error };
};

function worktreeRootDir(): string {
  return APP_PATHS.worktreesDir;
}

let storageClearQueue: Promise<unknown> = Promise.resolve();

function storageCleanupPaths(): StoragePaths {
  return {
    userDataDir: store.userDataDir,
    logsDir: APP_PATHS.logsDir,
    ompRoot: store.ompRoot,
    modelBackupsDir: store.modelBackupsDir,
  };
}

function activeKernelPaths(): string[] {
  return Array.from(kernels.entries())
    .filter(([, kernel]) => kernel.isAlive)
    .map(([key]) => key);
}

async function worktreeBaseRefs(): Promise<Map<string, string>> {
  const meta = await readSessionMeta(store.userDataDir);
  const map = new Map<string, string>();
  for (const entry of Object.values(meta)) {
    if (!entry.worktree) continue;
    map.set(workspacePathKey(entry.worktree.path), entry.worktree.baseRef || entry.worktree.baseBranch);
  }
  return map;
}

type EditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";
type DiagnosticStatus = "pass" | "warn" | "fail";
type ProcessCategory = "main" | "window" | "gpu" | "utility" | "other";

interface DiagnosticItem {
  id: string;
  category: string;
  label: string;
  status: DiagnosticStatus;
  summary: string;
  detail?: string;
}

interface DiagnosticsReport {
  generatedAt: number;
  durationMs: number;
  items: DiagnosticItem[];
}

interface ResourceProcess {
  pid: number;
  category: ProcessCategory;
  name: string;
  rssBytes: number;
  cpuPercent: number;
}

interface ResourceModule {
  category: ProcessCategory;
  processCount: number;
  rssBytes: number;
  cpuPercent: number;
}

interface ResourceSnapshot {
  sampledAt: number;
  uptimeSeconds: number;
  appVersion: string;
  packaged: boolean;
  platform: string;
  electronVersion: string;
  cpuCount: number;
  totalMemoryBytes: number;
  freeMemoryBytes: number;
  totalRssBytes: number;
  totalCpuPercent: number;
  processCount: number;
  processes: ResourceProcess[];
  modules: ResourceModule[];
}

function firstExisting(candidates: string[]): string {
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0];
}

function isRecordValue(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function capabilityKindOf(value: unknown): CapabilityKind | null {
  return value === "skill" || value === "expert" || value === "connector" ? value : null;
}

function capabilityDeps(workspace?: string) {
  const settings = store.get();
  const cwd = workspace?.trim() ? path.resolve(workspace) : settings.defaultWorkspace || store.userDataDir;
  return createCapabilitiesDeps({
    agentDir: store.agentDir,
    userDataDir: store.userDataDir,
    cwd,
    ompRoot: store.ompRoot,
    env: settings.env,
    paths: kernelPaths(),
    untrusted: isRestricted(settings, cwd),
  });
}

function getSearchService(): SearchService {
  if (!searchService) {
    searchService = new SearchService({
      userDataDir: store.userDataDir,
      getSettings: () => store.get(),
      listSessions: () => listSessions(store.agentDir, store.userDataDir, (sessionId) => statusStore.get(sessionId)),
      listCapabilities: (workspace) => listCapabilities(capabilityDeps(workspace)),
    });
  }
  return searchService;
}

function ompCliCandidates(): string[] {
  return [
    path.join(process.resourcesPath, "oh-my-pi", "packages", "coding-agent", "src", "cli.ts"),
    path.join(process.resourcesPath, "omp", "packages", "coding-agent", "src", "cli.ts"),
  ];
}

function kernelPaths(): KernelPaths {
  const bunName = process.platform === "win32" ? "bun.exe" : "bun";
  if (!app.isPackaged) {
    const primary = path.join(SOURCE_ROOT, "vendor", "runtime", "bun", bunName);
    const downloaded = path.join(
      SOURCE_ROOT,
      "vendor",
      "runtime",
      "bun",
      "downloads",
      `${process.platform}-${process.arch}`,
      bunName,
    );
    return {
      bun: process.env.OB_BUN || firstExisting([downloaded, primary]),
      cli: process.env.OB_OMP_CLI || path.join(SOURCE_ROOT, "vendor", "oh-my-pi", "packages", "coding-agent", "src", "cli.ts"),
    };
  }
  // Packaged builds ignore OB_BUN/OB_OMP_CLI so the kernel entry cannot be redirected by env.
  return {
    bun: firstExisting([
      path.join(process.resourcesPath, bunName),
      path.join(process.resourcesPath, "bun", bunName),
      path.join(process.resourcesPath, "runtime", bunName),
    ]),
    cli: firstExisting(ompCliCandidates()),
  };
}

function existingDirectory(candidates: Array<string | undefined>): string | undefined {
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      if (fs.statSync(candidate).isDirectory()) return candidate;
    } catch {
      /* try the next candidate */
    }
  }
  return undefined;
}

function pickRestrictedOverlay(): string {
  try {
    return ensureRestrictedOverlay(APP_PATHS.userDataDir);
  } catch (err) {
    throw new Error(
      t("无法写入受限模式覆盖层：{error}", { error: err instanceof Error ? err.message : String(err) }),
    );
  }
}

function ompSettingsOptions(workspace?: string, envOverride?: Record<string, string>): OmpSettingsOptions {
  store.ensureDirs();
  const settings = store.get();
  const candidate = workspace?.trim() ? path.resolve(workspace) : settings.defaultWorkspace;
  return {
    cwd: existingDirectory([candidate, settings.defaultWorkspace]) ?? store.userDataDir,
    ompRoot: store.ompRoot,
    agentDir: store.agentDir,
    env: envOverride ?? settings.env,
    paths: kernelPaths(),
    untrusted: isRestricted(settings, candidate),
  };
}

interface PendingModelRollback {
  settings: OmpBuddySettings;
}

let pendingModelRollback: PendingModelRollback | null = null;

async function readNativeModelRoles(workspace?: string): Promise<Record<string, string | null>> {
  const snapshot = await listOmpSettings(ompSettingsOptions(workspace));
  const entry = snapshot.entries.find((item) => item.id === "modelRoles");
  if (entry && isRecordValue(entry.value)) {
    const roles: Record<string, string | null> = {};
    for (const [role, value] of Object.entries(entry.value)) {
      if (typeof value === "string" || value === null) roles[role] = value;
    }
    return roles;
  }
  return {};
}

async function getNativeDefaultModel(workspace?: string): Promise<string | null> {
  const roles = await readNativeModelRoles(workspace);
  return typeof roles.default === "string" && roles.default.trim() ? roles.default.trim() : null;
}

 async function setNativeDefaultModel(workspace: string | undefined, selector: string | null): Promise<string | null> {
   const opts = ompSettingsOptions(workspace);
   const trimmed = selector?.trim() ?? "";
   await setOmpModelRole(opts, "default", trimmed || null);
   return trimmed || null;
 }

/** Keep config.yml tools.approvalMode aligned with OmpBuddy's authoritative setting after startup. */
async function syncNativeApprovalMode(): Promise<void> {
  try {
    const opts = ompSettingsOptions();
    const snapshot = await listOmpSettings(opts);
    const desired = store.get().approvalMode;
    const entry = snapshot.entries.find((item) => item.id === "tools.approvalMode");
    if (!entry) return;
    if (entry.hasGlobal && entry.globalValue === desired) return;
    await applyOmpSettings(opts, [{ key: "tools.approvalMode", value: desired }]);
  } catch (err) {
    console.warn(`[ompbuddy] 同步 omp 审批模式失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

 /** One-time migration: settings.json.defaultModel -> omp config.yml modelRoles.default. */
async function migrateLegacyDefaultModel(): Promise<void> {
  const legacy = store.get().defaultModel?.trim();
  if (!legacy) return;
  try {
    const roles = await readNativeModelRoles();
    if (typeof roles.default !== "string" || !roles.default.trim()) {
      await setNativeDefaultModel(undefined, legacy);
    }
    store.save({ defaultModel: undefined });
  } catch (err) {
    console.warn(`[ompbuddy] 迁移旧版默认模型失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

function kernelKey(workspace: string): string {
  const resolved = path.resolve(workspace);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(value >= 100 ? 0 : value >= 10 ? 1 : 2)} ${units[index]}`;
}

async function directorySize(dir: string, maxEntries = 20000): Promise<number> {
  let total = 0;
  let seen = 0;
  const stack = [dir];
  while (stack.length > 0 && seen < maxEntries) {
    const current = stack.pop()!;
    let entries: fs.Dirent[];
    try {
      entries = await fsp.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (++seen > maxEntries) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(full);
      } else if (entry.isFile()) {
        try {
          total += (await fsp.stat(full)).size;
        } catch {
          /* file vanished while scanning */
        }
      }
    }
  }
  return total;
}

function processCategory(type: string): ProcessCategory {
  const normalized = type.toLowerCase();
  if (normalized === "browser") return "main";
  if (normalized === "tab") return "window";
  if (normalized === "gpu") return "gpu";
  if (normalized === "utility") return "utility";
  return "other";
}

function collectResourceSnapshot(): ResourceSnapshot {
  const processes: ResourceProcess[] = app.getAppMetrics().map((metric) => ({
    pid: metric.pid,
    category: processCategory(String(metric.type ?? "")),
    name: metric.serviceName || metric.name || String(metric.type ?? "process"),
    rssBytes: Math.max(0, Math.round((metric.memory?.workingSetSize ?? 0) * 1024)),
    cpuPercent: typeof metric.cpu?.percentCPUUsage === "number" ? metric.cpu.percentCPUUsage : 0,
  }));
  const modules = new Map<ProcessCategory, ResourceModule>();
  for (const proc of processes) {
    const current = modules.get(proc.category) ?? {
      category: proc.category,
      processCount: 0,
      rssBytes: 0,
      cpuPercent: 0,
    };
    current.processCount += 1;
    current.rssBytes += proc.rssBytes;
    current.cpuPercent += proc.cpuPercent;
    modules.set(proc.category, current);
  }
  const order: ProcessCategory[] = ["main", "window", "gpu", "utility", "other"];
  return {
    sampledAt: Date.now(),
    uptimeSeconds: process.uptime(),
    appVersion: app.getVersion(),
    packaged: app.isPackaged,
    platform: process.platform,
    electronVersion: process.versions.electron,
    cpuCount: os.cpus().length,
    totalMemoryBytes: os.totalmem(),
    freeMemoryBytes: os.freemem(),
    totalRssBytes: processes.reduce((sum, proc) => sum + proc.rssBytes, 0),
    totalCpuPercent: processes.reduce((sum, proc) => sum + proc.cpuPercent, 0),
    processCount: processes.length,
    processes,
    modules: [...modules.values()].sort((a, b) => order.indexOf(a.category) - order.indexOf(b.category)),
  };
}

async function collectDiagnostics(): Promise<DiagnosticsReport> {
  const startedAt = Date.now();
  const items: DiagnosticItem[] = [];
  const add = (item: DiagnosticItem) => items.push(item);

  const totalMem = os.totalmem();
  const freeMem = os.freemem();
  const usedMem = Math.max(0, totalMem - freeMem);
  const memRatio = totalMem > 0 ? usedMem / totalMem : 0;
  add({
    id: "memory",
    category: t("系统资源"),
    label: t("内存使用"),
    status: memRatio >= 0.98 ? "fail" : memRatio >= 0.9 ? "warn" : "pass",
    summary: t("已用 {value} / {value2}（{value3}%）", { value: formatBytes(usedMem), value2: formatBytes(totalMem), value3: Math.round(memRatio * 100) }),
  });

  try {
    const stats = await fsp.statfs(store.userDataDir);
    const total = Number(stats.blocks) * Number(stats.bsize);
    const free = Number(stats.bavail) * Number(stats.bsize);
    add({
      id: "disk",
      category: t("系统资源"),
      label: t("磁盘剩余空间"),
      status: free < 1024 ** 3 ? "fail" : free < 5 * 1024 ** 3 ? "warn" : "pass",
      summary: t("可用 {value} / {value2}", { value: formatBytes(free), value2: formatBytes(total) }),
      detail: store.userDataDir,
    });
  } catch (err) {
    add({
      id: "disk",
      category: t("系统资源"),
      label: t("磁盘剩余空间"),
      status: "warn",
      summary: t("无法读取磁盘空间：{value}", { value: err instanceof Error ? err.message : String(err) }),
    });
  }

  try {
    const used = await directorySize(store.userDataDir);
    add({
      id: "data-dir",
      category: t("系统资源"),
      label: t("数据目录占用"),
      status: used > 5 * 1024 ** 3 ? "warn" : "pass",
      summary: formatBytes(used),
      detail: store.userDataDir,
    });
  } catch (err) {
    add({
      id: "data-dir",
      category: t("系统资源"),
      label: t("数据目录占用"),
      status: "warn",
      summary: t("无法统计：{value}", { value: err instanceof Error ? err.message : String(err) }),
    });
  }

  const paths = kernelPaths();
  const bunOk = fs.existsSync(paths.bun);
  const cliOk = fs.existsSync(paths.cli);
  add({
    id: "install",
    category: t("环境信息"),
    label: t("安装完整性"),
    status: bunOk && cliOk ? "pass" : "fail",
    summary: bunOk && cliOk ? t("内嵌运行时与 omp 内核文件完整") : t("缺少内核运行文件"),
    detail: `bun: ${paths.bun}\nomp: ${paths.cli}`,
  });

  add({
    id: "version",
    category: t("环境信息"),
    label: t("版本信息"),
    status: "pass",
    summary: `OmpBuddy ${app.getVersion()} (${APP_PATHS.variant}) · omp ${ompVersion()} · Electron ${process.versions.electron}`,
    detail: t("{platform} {arch}{value}\nprofile: {profileName}\n配置: {configFile}", { platform: process.platform, arch: process.arch, value: app.isPackaged ? "" : t(" · 未打包"), profileName: APP_PATHS.profileName, configFile: APP_PATHS.configFile }),
  });

  let writable = true;
  try {
    fs.mkdirSync(APP_PATHS.logsDir, { recursive: true });
    fs.accessSync(store.userDataDir, fs.constants.W_OK);
  } catch {
    writable = false;
  }
  add({
    id: "data-writable",
    category: t("环境信息"),
    label: t("数据目录读写"),
    status: writable ? "pass" : "fail",
    summary: writable ? t("数据目录可读写") : t("数据目录无法写入"),
    detail: store.userDataDir,
  });

  const aliveKernels = [...kernels.values()].filter((kernel) => kernel.isAlive).length;
  add({
    id: "kernel",
    category: t("环境信息"),
    label: t("执行内核"),
    status: aliveKernels > 0 ? "pass" : "warn",
    summary: aliveKernels > 0 ? t("{aliveKernels} 个内核运行中", { aliveKernels: aliveKernels }) : t("尚未启动执行内核"),
    detail: t("独立配置目录：{ompRoot}", { ompRoot: store.ompRoot }),
  });

  try {
    const worktreeBytes = await directorySize(APP_PATHS.worktreesDir);
    const legacyWorktrees = path.join(store.userDataDir, "worktrees");
    const hasLegacy = legacyWorktrees !== APP_PATHS.worktreesDir && fs.existsSync(legacyWorktrees);
    add({
      id: "worktrees",
      category: t("系统资源"),
      label: t("Worktree 目录"),
      status: hasLegacy ? "warn" : "pass",
      summary: `${formatBytes(worktreeBytes)} · ${APP_PATHS.worktreesDir}`,
      detail: hasLegacy
        ? t("检测到旧位置 {legacyWorktrees}；旧 Worktree 仍可通过会话打开，但不会出现在批量清理列表。", { legacyWorktrees: legacyWorktrees })
        : t("默认工作区：{defaultWorkspace}", { defaultWorkspace: APP_PATHS.defaultWorkspace }),
    });
  } catch (err) {
    add({
      id: "worktrees",
      category: t("系统资源"),
      label: t("Worktree 目录"),
      status: "warn",
      summary: t("无法统计：{value}", { value: err instanceof Error ? err.message : String(err) }),
      detail: APP_PATHS.worktreesDir,
    });
  }

  const settings = store.get();
  let nativeDefault: string | null = null;
  try {
    nativeDefault = await getNativeDefaultModel();
  } catch {
    /* config.yml unreadable; diagnostics still reports local counts */
  }
  add({
    id: "model",
    category: t("环境信息"),
    label: t("模型配置"),
    status: nativeDefault ? "pass" : "warn",
    summary: nativeDefault ? t("默认模型：{nativeDefault}", { nativeDefault: nativeDefault }) : t("尚未配置默认模型"),
    detail: t("自定义服务 {length} 个 · 环境变量 {value} 个 · 默认角色 modelRoles.default", { length: settings.providers.length, value: Object.keys(settings.env).length }),
  });

  const logsDir = APP_PATHS.logsDir;
  let logCount = 0;
  try {
    logCount = (await fsp.readdir(logsDir)).length;
  } catch {
    /* logs dir is created on demand */
  }
  add({
    id: "logs",
    category: t("日志"),
    label: t("日志目录"),
    status: "pass",
    summary: t("{logCount} 个日志文件", { logCount: logCount }),
    detail: logsDir,
  });

  return { generatedAt: Date.now(), durationMs: Date.now() - startedAt, items };
}

function ompVersion(): string {
  try {
    const pkgPath = !app.isPackaged
      ? path.join(SOURCE_ROOT, "vendor", "oh-my-pi", "packages", "coding-agent", "package.json")
      : firstExisting(ompCliCandidates().map((cli) => path.join(path.dirname(path.dirname(cli)), "package.json")));
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8")) as { version?: string };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

function buildKernel(workspace: string): OmpKernel {
  const resolved = path.resolve(workspace);
  store.ensureDirs();
  store.writeOmpConfig();
  try {
    ensureOmpBuddyExtensions(store.agentDir);
  } catch (err) {
    console.warn(`[ompbuddy] 安装 omp 扩展失败：${err instanceof Error ? err.message : String(err)}`);
  }
  const settings = store.get();
  const restricted = isRestricted(settings, resolved);
  const configOverlayPath = restricted ? pickRestrictedOverlay() : undefined;
  // The packaged vendor tree omits workspace links to stay small; rebuild them
  // before Bun resolves @oh-my-pi/* imports (no-op when links already exist).
  ensureVendorWorkspaceLinks(
    app.isPackaged ? path.join(process.resourcesPath, "oh-my-pi") : path.join(SOURCE_ROOT, "vendor", "oh-my-pi"),
  );
  return new OmpKernel({
    workspace: resolved,
    ompRoot: store.ompRoot,
    agentDir: store.agentDir,
    approvalMode: settings.approvalMode,
    env: settings.env,
    paths: kernelPaths(),
    logDir: APP_PATHS.logsDir,
    untrustedProject: restricted,
    ...(configOverlayPath ? { configOverlayPath } : {}),
  });
}

async function ensureKernel(workspace: string): Promise<OmpKernel> {
  const resolved = path.resolve(workspace);
  const key = kernelKey(resolved);
  if (activeCli && !activeCli.isExited && kernelKey(activeCli.workspace) === key) {
    await activeCli.stop();
  }
  const existing = kernels.get(key);
  if (existing?.isAlive) return existing;
  const starting = kernelStarts.get(key);
  if (starting) {
    await starting.catch(() => undefined);
    const ready = kernels.get(key);
    if (ready?.isAlive) return ready;
  }

  const kernel = buildKernel(resolved);
  kernel.on("frame", (frame: unknown) => {
    if (kernels.get(key) !== kernel) return;
    if (isRecordValue(frame)) {
      if (frame.type === "tool_execution_start") {
        try {
          recordFrameUsage(frame);
        } catch {
          /* usage recording must never break frame delivery */
        }
      }
      if (frame.type === "agent_start") {
        kernelBusyKeys.add(key);
        syncPowerSaveState();
      } else if (frame.type === "agent_end" || frame.type === "prompt_result" || frame.type === "session_settled") {
        kernelBusyKeys.delete(key);
        syncPowerSaveState();
        if (kernelPendingSyncKeys.has(key)) {
          kernelPendingSyncKeys.delete(key);
          kernel.kill();
          kernels.delete(key);
        }
      }
    }
    try {
      remoteService?.handleKernelFrame(resolved, isRecordValue(frame) ? frame : {});
    } catch (err) {
      console.warn(`[ompbuddy] remote frame hook failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    mainWindow?.webContents.send("ompbuddy:frame", { workspace: resolved, frame });
  });
  kernel.on("exit", (code: number | null, signal: string | null) => {
    if (kernels.get(key) === kernel) kernels.delete(key);
    kernelBusyKeys.delete(key);
    syncPowerSaveState();
    kernelPendingSyncKeys.delete(key);
    try {
      remoteService?.handleKernelExit(resolved, code, signal);
    } catch (err) {
      console.warn(`[ompbuddy] remote exit hook failed: ${err instanceof Error ? err.message : String(err)}`);
    }
    mainWindow?.webContents.send("ompbuddy:kernel-exit", { workspace: resolved, code, signal });
  });
  kernels.set(key, kernel);

  const startPromise = kernel.start().finally(() => {
    kernelStarts.delete(key);
  });
  kernelStarts.set(key, startPromise);
  try {
    await startPromise;
    // models.yml/config.yml are profile-global, so any ready kernel proves the saved config loads.
    pendingModelRollback = null;
    store.clearLastGoodSnapshot();
  } catch (err) {
    if (kernels.get(key) === kernel) kernels.delete(key);
    kernel.kill();
    const failure = err instanceof Error ? err.message : String(err);
    const pending = pendingModelRollback?.settings ?? null;
    pendingModelRollback = null;
    if (isRollbackableModelConfigFailure(failure)) {
      const candidate = pending ?? store.readLastGoodSnapshot();
      if (candidate && JSON.stringify(normalizeSettings(candidate)) !== JSON.stringify(store.get())) {
        let restored = false;
        try {
          store.restoreSnapshot(candidate);
          restored = true;
        } catch {
          /* if rollback write fails the original error still surfaces */
        }
        if (restored) {
          await disposeKernel();
          await ensureKernel(workspace).catch(() => undefined);
          throw new Error(t("模型配置无效，已回滚到上一个可用配置：{failure}", { failure: failure }));
        }
      }
    }
    throw err;
  }
  return kernel;
}

/** Stop one or all kernels gracefully and wait for them to exit (releasing session leases). */
function disposeKernel(workspace?: string): Promise<void> {
  if (workspace) {
    const key = kernelKey(workspace);
    const kernel = kernels.get(key);
    kernels.delete(key);
    return kernel ? kernel.dispose().catch(() => undefined) : Promise.resolve();
  }
  const all = [...kernels.values()];
  kernels.clear();
  return Promise.all(all.map((kernel) => kernel.dispose().catch(() => undefined))).then(() => undefined);
}

/**
 * OQ-03: after login/logout, release other workspace kernels so they reload fresh credentials on next use.
 * Busy kernels are marked for disposal once their active turn finishes (same pattern as active-workspace sync).
 */
function refreshOtherKernels(activeWorkspace: string): { refreshedKernels: number; deferredKernels: number } {
  const activeKey = kernelKey(activeWorkspace);
  let refreshedKernels = 0;
  let deferredKernels = 0;
  for (const [key, kernel] of [...kernels.entries()]) {
    if (key === activeKey) continue;
    if (kernelBusyKeys.has(key)) {
      kernelPendingSyncKeys.add(key);
      deferredKernels += 1;
      continue;
    }
    kernel.kill();
    kernels.delete(key);
    refreshedKernels += 1;
  }
  return { refreshedKernels, deferredKernels };
}

/** Synchronous force cleanup for app shutdown. */
function killAllKernelsSync(): void {
  for (const kernel of kernels.values()) kernel.kill();
  kernels.clear();
}

function currentKernel(workspace: string): OmpKernel {
  const key = kernelKey(workspace);
  const kernel = kernels.get(key);
  if (!kernel?.isAlive) throw new Error("omp kernel is not running for this workspace");
  return kernel;
}

let workspaceCloneQueue: Promise<unknown> = Promise.resolve();

function registerIpc(): void {
  ipcMain.handle("ompbuddy:app-info", () =>
    ok({
      name: APP_NAME,
      version: app.getVersion(),
      ompVersion: ompVersion(),
      variant: APP_PATHS.variant,
      profileName: APP_PATHS.profileName,
      configFile: APP_PATHS.configFile,
      ompRoot: store.ompRoot,
      agentDir: store.agentDir,
      backupDir: path.join(store.ompRoot, "backups"),
      userDataDir: store.userDataDir,
      worktreesDir: APP_PATHS.worktreesDir,
      workspaceRoot: APP_PATHS.workspaceRoot,
      packaged: app.isPackaged,
      platform: process.platform,
      username: os.userInfo().username,
      electronVersion: process.versions.electron,
      logsDir: APP_PATHS.logsDir,
      settingsRecoveryWarning: store.recoveryWarning,
    }),
  );

  ipcMain.on("ompbuddy:initial-theme", (event) => {
    event.returnValue = currentTheme;
  });

  ipcMain.handle("ompbuddy:settings:get", () => ok(store.get()));

  ipcMain.handle("ompbuddy:setup:get-state", () => ok(readSetupState(store.userDataDir)));
  ipcMain.handle("ompbuddy:setup:mark-complete", () => {
    try {
      return ok(writeSetupState(store.userDataDir, { completedVersion: CURRENT_SETUP_VERSION, forced: false, clearAutoShow: true }));
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:setup:mark-skipped", (_event, skipAll?: boolean) => {
    try {
      // Closing the wizard ("later") clears a manual forced flag but keeps the auto-show history.
      if (skipAll !== true) return ok(closeSetupWizard(store.userDataDir));
      return ok(writeSetupState(store.userDataDir, {
        skippedVersion: CURRENT_SETUP_VERSION,
        forced: false,
        clearAutoShow: true,
      }));
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:setup:record-auto-show", () => {
    try {
      return ok(recordSetupAutoShow(store.userDataDir));
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:setup:reset", () => {
    try {
      // Manual reopen: force-show once, but don't let the same-day auto-show pop again after closing.
      return ok(writeSetupState(store.userDataDir, {
        clearSkipped: true,
        forced: true,
        autoShowDate: localDateKey(),
        autoShowStreak: 0,
      }));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:settings:validate", (_event, patch?: Partial<OmpBuddySettings>) => {
    try {
      const rawPatch = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
      return ok(validateSettingsInputDetailed({ ...store.get(), ...rawPatch }));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:settings:save", async (_event, patch: Partial<OmpBuddySettings>) => {
    try {
      const before = store.get();
      const rawPatch = patch && typeof patch === "object" && !Array.isArray(patch) ? patch : {};
      // Remote settings are owned by the remote IPC handlers; a stale settings modal draft must not overwrite them.
      const storedPatch: Partial<OmpBuddySettings> = { ...rawPatch };
      delete storedPatch.remoteEnabled;
      delete storedPatch.remoteRelayUrl;
      const validationInput = validateSettingsInputDetailed({ ...before, ...storedPatch });
      if (validationInput.errors.length > 0) return fail(t("设置校验失败：\n{value}", { value: validationInput.errors.join("\n") }));
      const candidate = normalizeSettings({ ...before, ...storedPatch });
      const providersChanged = JSON.stringify(before.providers) !== JSON.stringify(candidate.providers);
      const envChanged = JSON.stringify(before.env) !== JSON.stringify(candidate.env);
      if (providersChanged) {
        const validation = await runOmpModels(ompSettingsOptions(candidate.defaultWorkspace, candidate.env), {
          mode: "validate",
          providers: candidate.providers,
        });
        const nativeErrors = validation.diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
        if (!validation.ok || nativeErrors.length > 0) {
          const detail = [...new Set([...nativeErrors, validation.message || "", validation.warnings.join("\n")].filter(Boolean))].join("\n");
          return fail(t("模型配置校验失败：{value}", { value: detail || t("无法运行 omp 校验") }));
        }
        if (validation.configInvalid) {
          return fail(t("模型配置无效：\n{value}", { value: validation.warnings.join("\n") }));
        }
      }
      if (providersChanged || envChanged) {
        try {
          store.writeLastGoodSnapshot(before);
        } catch (err) {
          console.warn(`[ompbuddy] 写入回滚快照失败：${err instanceof Error ? err.message : String(err)}`);
        }
        store.backupModelsConfig();
      }
      const next = store.save(storedPatch);
      try {
        writeBackupConfig(store.ompRoot, next.backup);
      } catch (err) {
        console.warn(`[ompbuddy] 写入文件备份配置失败：${err instanceof Error ? err.message : String(err)}`);
      }
      setMainLanguage(resolveLanguage(next.language, app.getLocale()));
      if (before.approvalMode !== next.approvalMode) {
        try {
          // Keep omp's own tools.approvalMode in sync; the --approval-mode flag still governs the kernel.
          await applyOmpSettings(ompSettingsOptions(next.defaultWorkspace), [
            { key: "tools.approvalMode", value: next.approvalMode },
          ]);
        } catch (err) {
          // Keep OmpBuddy usable; startup sync retries the config.yml update.
          console.warn(`[ompbuddy] 同步 omp 审批模式失败：${err instanceof Error ? err.message : String(err)}`);
        }
      }
      if (providersChanged || envChanged) {
        pendingModelRollback = { settings: JSON.parse(JSON.stringify(before)) as OmpBuddySettings };
      }
      if (before.approvalMode !== next.approvalMode || providersChanged || envChanged) await disposeKernel();
      if (desktop) {
        if (before.closeBehavior !== next.closeBehavior) desktop.syncTray();
        if (before.autoLaunch !== next.autoLaunch) desktop.syncAutoLaunch();
        if (before.preventSleepWhileRunning !== next.preventSleepWhileRunning) desktop.syncPowerSave();
      }
      if (JSON.stringify(before.shortcuts ?? {}) !== JSON.stringify(next.shortcuts ?? {})) {
        globalShortcuts?.register(next.shortcuts);
      }
      return ok(next);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:models:default:get", async (_event, workspace?: string) => {
    try {
      return ok({ defaultModel: await getNativeDefaultModel(workspace) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:models:default:set", async (_event, workspace: string | undefined, selector: string | null) => {
    try {
      const defaultModel = await setNativeDefaultModel(workspace, selector);
      return ok({ defaultModel });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-models:run", async (_event, raw: OmpModelsRunRequest) => {
    try {
      if (!raw || typeof raw !== "object" || !["list", "refresh", "validate", "test"].includes(String(raw.mode))) {
        return fail(t("无效的模型命令"));
      }
      if (raw.kind !== undefined && raw.kind !== "chat" && raw.kind !== "all") {
        return fail(t("无效的模型种类"));
      }
      const request: OmpModelsRunRequest = { ...raw };
      if ((request.mode === "validate" || request.mode === "test") && Array.isArray(request.providers)) {
        request.providers = normalizeSettings({ providers: request.providers }).providers;
      }
      const envOverride =
        raw.env && typeof raw.env === "object" && !Array.isArray(raw.env)
          ? normalizeSettings({ env: raw.env as Record<string, string> }).env
          : undefined;
      const workspace = typeof raw.workspace === "string" ? raw.workspace : undefined;
      const result = await runOmpModels(ompSettingsOptions(workspace, envOverride), request);
      if (request.mode === "test" && request.targetProvider) {
        const target = request.providers?.find((p) => p.id === request.targetProvider);
        const firstError = result.diagnostics.find((d) => d.severity === "error");
        modelHealth.set(request.targetProvider, {
          status: firstError ? "failed" : result.probe?.status === "skipped" ? "skipped" : "ok",
          ...(firstError ? { code: firstError.code, message: firstError.message } : {}),
          ...(result.probe?.message ? { message: result.probe.message } : {}),
          latencyMs: result.durationMs,
          configHash: target ? computeProviderFingerprint(target) : "",
        });
      }
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-providers:catalog", async (_event, refresh?: boolean) => {
    try {
      if (refresh) clearProviderCatalogCache();
      const catalog = await getProviderCatalog(ompSettingsOptions());
      const catalogEnvVars = new Set(catalog.providers.flatMap((provider) => provider.envVars));
      const systemEnvVars = [...catalogEnvVars].filter((key) => typeof process.env[key] === "string" && process.env[key]!.trim().length > 0);
      return ok({ catalog, systemEnvVars });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:model-health:get", () => ok(modelHealth.get()));
  ipcMain.handle("ompbuddy:model-health:clear", (_event, providerId: string) => {
    try {
      return ok(modelHealth.clear(String(providerId ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:models:render", (_event, raw: { providers?: unknown; providerIcons?: unknown; fallbackImageCountBudget?: unknown }) => {
    try {
      const normalized = normalizeSettings({
        providers: Array.isArray(raw?.providers) ? raw.providers : [],
        providerIcons: raw?.providerIcons as OmpBuddySettings["providerIcons"],
        fallbackImageCountBudget: raw?.fallbackImageCountBudget as OmpBuddySettings["fallbackImageCountBudget"],
      });
      return ok({ yaml: renderModelsYml(normalized) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-auth:terminal-login", async (event, workspace: string, providerId: string) => {
    try {
      const id = String(providerId ?? "").trim();
      if (!id) return fail(t("无效的登录服务商"));
      terminalLogins.get(id)?.stop();
      const paths = kernelPaths();
      const options = ompSettingsOptions(workspace);
      const session = startTerminalLogin({
        workspace: options.cwd,
        providerId: id,
        ompRoot: options.ompRoot,
        agentDir: options.agentDir,
        env: options.env,
        paths,
        onData: (chunk) => {
          if (!mainWindow || mainWindow.isDestroyed()) return;
          mainWindow.webContents.send("ompbuddy:omp-auth:terminal-data", { providerId: id, chunk });
        },
        onExit: (exitCode) => {
          terminalLogins.delete(id);
          if (!mainWindow || mainWindow.isDestroyed()) return;
          mainWindow.webContents.send("ompbuddy:omp-auth:terminal-exit", { providerId: id, exitCode });
        },
      });
      terminalLogins.set(id, session);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-auth:terminal-input", (_event, providerId: string, data: string) => {
    terminalLogins.get(String(providerId ?? ""))?.write(String(data ?? ""));
    return ok(null);
  });

  ipcMain.handle("ompbuddy:omp-auth:terminal-resize", (_event, providerId: string, cols: number, rows: number) => {
    terminalLogins.get(String(providerId ?? ""))?.resize(Number(cols) || 100, Number(rows) || 30);
    return ok(null);
  });

  ipcMain.handle("ompbuddy:omp-auth:terminal-close", (_event, providerId: string) => {
    const id = String(providerId ?? "");
    terminalLogins.get(id)?.stop();
    terminalLogins.delete(id);
    return ok(null);
  });

  ipcMain.handle("ompbuddy:models:security-info", () => ok({
    safeStorageAvailable: safeStorage.isEncryptionAvailable(),
    settingsFile: store.file,
    agentDir: store.agentDir,
  }));

  ipcMain.handle("ompbuddy:models:export-file", async (_event, raw: { filename?: string; content?: string }) => {
    try {
      const result = mainWindow
        ? await dialog.showSaveDialog(mainWindow, { defaultPath: String(raw?.filename ?? "ompbuddy-models.json") })
        : await dialog.showSaveDialog({ defaultPath: String(raw?.filename ?? "ompbuddy-models.json") });
      if (result.canceled || !result.filePath) return ok({ saved: false });
      await fsp.writeFile(result.filePath, String(raw?.content ?? ""), "utf8");
      return ok({ saved: true, filePath: result.filePath });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:models:probe-chat", async (_event, raw: {
    providers?: unknown;
    providerId?: string;
    modelId?: string;
    env?: Record<string, string>;
    billingConfirmed?: boolean;
    workspace?: string;
  }) => {
    try {
      if (raw?.billingConfirmed !== true) return fail(t("模型级测试可能计费，请先确认"));
      const providers = normalizeSettings({ providers: Array.isArray(raw?.providers) ? raw.providers : [] }).providers;
      const provider = providers.find((p) => p.id === raw.providerId);
      const model = provider?.models.find((m) => m.id === raw.modelId);
      if (!provider || !model) return fail(t("未找到指定的模型配置"));
      const env = raw.env && typeof raw.env === "object"
        ? normalizeSettings({ env: raw.env }).env
        : store.get().env;
      const options = ompSettingsOptions(raw.workspace, env);
      const probeEnv = (options.env ?? env) as Record<string, string | undefined>;
      const paths = kernelPaths();
      const result = await runProbeHelper<ChatProbeResult>(
        { kind: "chat", provider, model, modelId: model.id, env: probeEnv, timeoutMs: 15_000 },
        { bun: paths.bun, cli: paths.cli, env: probeEnv, timeoutMs: 15_000 },
      ) ?? await probeChatModel(provider, model, model.id, probeEnv, 15_000);
      if (result.status === "unsupported" && result.fallback) {
        const endpoint = await runProbeHelper<EndpointProbeResult>(
          { kind: "endpoint", provider, env: probeEnv, timeoutMs: 12_000 },
          { bun: paths.bun, cli: paths.cli, env: probeEnv, timeoutMs: 12_000 },
        ) ?? await probeProviderEndpoint(provider, probeEnv, 12_000, fetch);
        return ok({ ...result, message: `${result.message}；${endpoint.message}` });
      }
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:models:import-yml", async (_event, text: string) => {
    try {
      const paths = kernelPaths();
      return ok(await parseModelsYmlWithOmp(String(text ?? ""), paths.cli, paths.bun));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:models:backups:list", () => ok(store.listModelBackups()));

  ipcMain.handle("ompbuddy:models:backups:restore", async (_event, name: string) => {
    try {
      const candidate = store.readModelBackup(name);
      if (!candidate) return fail(t("备份文件不存在或无法解析"));
      const validation = await runOmpModels(ompSettingsOptions(candidate.defaultWorkspace, candidate.env), {
        mode: "validate",
        providers: candidate.providers,
      });
      const nativeErrors = validation.diagnostics.filter((d) => d.severity === "error").map((d) => d.message);
      if (!validation.ok || nativeErrors.length > 0 || validation.configInvalid) {
        return fail(t("备份预检失败，当前配置未更改：{detail}", {
          detail: [...nativeErrors, validation.message || "", validation.warnings.join("\n")].filter(Boolean).join("\n") || t("原生校验未通过"),
        }));
      }
      store.backupModelsConfig();
      const next = store.restoreSnapshot(candidate);
      setMainLanguage(resolveLanguage(next.language, app.getLocale()));
      await disposeKernel();
      return ok(next);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:runtime:busy", () => ok({ busy: kernelBusyKeys.size > 0, count: kernelBusyKeys.size }));

  ipcMain.handle("ompbuddy:desktop:status", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    return ok(desktopStatusSnapshot());
  });

  ipcMain.handle("ompbuddy:shortcuts:status", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    return ok(globalShortcuts ? globalShortcuts.status() : { toggleWindow: { registered: false } });
  });

  ipcMain.handle("ompbuddy:shortcuts:set-capturing", (event, active: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    shortcutCaptureActive = active === true;
    setupApplicationMenu();
    return ok(null);
  });

  ipcMain.handle("ompbuddy:omp-auth:login-providers", async (_event, workspace: string) => {
    try {
      const data = await currentKernel(workspace).send({ type: "get_login_providers" }, 60_000);
      return ok(data ?? { providers: [] });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-auth:login", async (_event, workspace: string, providerId: string) => {
    try {
      const id = String(providerId ?? "").trim();
      if (!id) return fail(t("无效的登录服务商"));
      const data = await currentKernel(workspace).send({ type: "login", providerId: id }, 600_000);
      return ok({ ...(isRecordValue(data) ? data : { providerId: id }), ...refreshOtherKernels(workspace) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-auth:logout-accounts", async (_event, workspace: string, providerId: string) => {
    try {
      const data = await currentKernel(workspace).send({ type: "get_logout_accounts", providerId: String(providerId ?? "") }, 60_000);
      return ok(data ?? { accounts: [] });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-auth:logout", async (_event, workspace: string, providerId: string, credentialId: number) => {
    try {
      const data = await currentKernel(workspace).send(
        { type: "logout", providerId: String(providerId ?? ""), credentialId: Number(credentialId) },
        60_000,
      );
      return ok({ ...(isRecordValue(data) ? data : {}), ...refreshOtherKernels(workspace) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-settings:list", async (_event, workspace?: string) => {
    try {
      return ok(await listOmpSettings(ompSettingsOptions(workspace)));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-settings:validate", async (_event, workspace: string, changes: OmpSettingChange[]) => {
    try {
      if (!Array.isArray(changes) || changes.length === 0) return fail(t("没有需要校验的 omp 设置"));
      await validateOmpSettings(ompSettingsOptions(workspace), changes);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:personalization:get", async (event, workspace?: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(readPersonalization(store.agentDir, String(workspace ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:personalization:write-file", async (event, kind: unknown, content: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (kind !== "personality" && kind !== "append") return fail(t("非法的个性化文件类型"));
      const validation = validatePersonalizationText(content);
      if (validation) return fail(validation);
      return ok(writePersonalizationFile(store.agentDir, kind as PersonalizationKind, content));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:personalization:reset-file", async (event, kind: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (kind !== "personality" && kind !== "append") return fail(t("非法的个性化文件类型"));
      return ok(resetPersonalizationFile(store.agentDir, kind as PersonalizationKind));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:omp-settings:apply", async (_event, workspace: string, changes: OmpSettingChange[]) => {
    try {
      if (!Array.isArray(changes) || changes.length === 0) return fail(t("没有需要保存的 omp 设置"));
      const opts = ompSettingsOptions(workspace);
      const before = store.get();
      const snapshot = await applyOmpSettings(opts, changes);
      let settings = before;
      if (changes.some((change) => change.key === "tools.approvalMode")) {
        const approval = snapshot.entries.find((entry) => entry.id === "tools.approvalMode");
        const modes: ApprovalMode[] = ["yolo", "write", "always-ask", "always-ask-cached"];
        const nextMode = modes.find((mode) => mode === approval?.value);
        if (nextMode && nextMode !== before.approvalMode) {
          settings = store.save({ approvalMode: nextMode });
          await disposeKernel();
        }
      }
      return ok({ snapshot, settings });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:search:query", async (_event, raw: unknown) => {
    try {
      return ok(await getSearchService().query(raw));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:search:recent", async () => {
    try {
      return ok(await getSearchService().recent());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:search:track-visit", async (_event, raw: unknown) => {
    try {
      await getSearchService().trackVisit(raw);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:search:clear-recent", async () => {
    try {
      await getSearchService().clearRecent();
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:list", async () => {
    try {
      const sessions = await listSessions(
        store.agentDir,
        store.userDataDir,
        (sessionId) => statusStore.get(sessionId),
      );
      return ok(sessions);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    "ompbuddy:session-status:set",
    (_event, sessionId: unknown, status: unknown, reason?: unknown) => {
      try {
        if (typeof sessionId !== "string" || !sessionId.trim()) return fail("invalid session id");
        if (!isSessionStatus(status)) return fail("invalid session status");
        statusStore.set(sessionId.trim(), status, typeof reason === "string" ? reason : undefined);
        searchService?.invalidate();
        return ok(null);
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("ompbuddy:sessions:rename", async (_event, file: string, title: string) => {
    try {
      const result = await renameSession(store.agentDir, file, title);
      searchService?.invalidate();
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:set-title-slot", async (_event, file: string, title: string) => {
    try {
      const result = await updateSessionTitleSlot(store.agentDir, file, title);
      searchService?.invalidate();
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:delete", async (_event, file: string) => {
    try {
      const result = await deleteSession(store.agentDir, file, store.userDataDir);
      searchService?.invalidate();
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:subagents", async (_event, file: string) => {
    try {
      return ok(await readSessionSubagents(store.agentDir, file));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:subagent-messages", async (_event, file: string) => {
    try {
      return ok(await readSessionSubagentMessages(store.agentDir, file));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:set-worktree", async (_event, raw: SessionWorktreeMeta) => {
    try {
      if (!raw || typeof raw !== "object") return fail(t("无效的 Worktree 会话信息"));
      const meta: SessionWorktreeMeta = {
        sessionId: String(raw.sessionId ?? "").trim(),
        groupCwd: path.resolve(String(raw.groupCwd ?? "")),
        path: path.resolve(String(raw.path ?? "")),
        branch: String(raw.branch ?? "").trim(),
        baseBranch: String(raw.baseBranch ?? "").trim(),
        repoCwd: path.resolve(String(raw.repoCwd ?? "")),
        ...(typeof raw.baseRef === "string" && raw.baseRef.trim() ? { baseRef: raw.baseRef.trim() } : {}),
        createdAt: Date.now(),
      };
      if (!meta.sessionId || !meta.branch || !raw.groupCwd || !raw.path || !raw.repoCwd) {
        return fail(t("无效的 Worktree 会话信息"));
      }
      await setSessionWorktree(store.userDataDir, meta);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:set-group", async (_event, sessionId: string, groupCwd: string | null) => {
    try {
      await setSessionGroup(store.userDataDir, String(sessionId ?? ""), groupCwd ? path.resolve(groupCwd) : null);
      searchService?.invalidate();
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:set-archived", async (event, sessionId: string, archived: boolean) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (typeof archived !== "boolean") return fail(t("无效的归档状态"));
      const id = String(sessionId ?? "").trim();
      if (!id) return fail(t("无效的会话 ID"));
      await setSessionArchived(store.userDataDir, id, archived);
      searchService?.invalidate();
      const meta = await readSessionMeta(store.userDataDir);
      const archivedAt = meta[id]?.archivedAt;
      return ok(archivedAt !== undefined ? { sessionId: id, archivedAt } : { sessionId: id });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:sessions:set-mode", async (_event, sessionId: string, mode: unknown) => {
    try {
      if (!isSessionMode(mode)) return fail(t("无效的会话模式"));
      await setSessionMode(store.userDataDir, String(sessionId ?? "").trim(), mode);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:info", async (_event, workspace: string) => {
    try {
      if (!workspace) return ok({ isGit: false, branches: [] });
      return ok(await getGitInfo(workspace, worktreeRootDir()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:fetch", async (_event, workspace: string) => {
    try {
      return ok(await fetchGitInfo(workspace, worktreeRootDir()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:dirty-info", async (_event, workspace: string) => {
    try {
      if (!workspace) return ok({ isGit: false, files: [] });
      return ok(await getGitDirtyInfo(workspace));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    "ompbuddy:git:checkout",
    async (
      _event,
      workspace: string,
      branchName: string,
      branchType: "local" | "remote",
      action?: GitDirtyAction,
    ) => {
      try {
        if (branchType !== "local" && branchType !== "remote") return fail(t("不支持的分支类型"));
        return ok(await checkoutGitBranch(workspace, branchName, branchType, action ?? { policy: "abort" }, worktreeRootDir()));
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle(
    "ompbuddy:git:create-branch",
    async (_event, workspace: string, branchName: string, baseRef?: string, checkout?: boolean) => {
      try {
        return ok(await createGitBranch(workspace, branchName, baseRef, checkout !== false, worktreeRootDir()));
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("ompbuddy:git:create-worktree", async (_event, workspace: string, baseRef: string) => {
    try {
      store.ensureDirs();
      return ok(await createWorktree(workspace, baseRef, worktreeRootDir()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:remove-worktree", async (_event, workspace: string, worktreePath: string, branch: string) => {
    try {
      const key = kernelKey(worktreePath);
      kernels.get(key)?.kill();
      kernels.delete(key);
      await removeCreatedWorktree(workspace, worktreePath, branch, worktreeRootDir());
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    "ompbuddy:git:preview-worktree-cleanup",
    async (_event, workspace: string, criteria: WorktreeCleanupCriteria) => {
      try {
        return ok(
          await previewWorktreeCleanup(
            workspace,
            criteria,
            worktreeRootDir(),
            activeKernelPaths(),
            await worktreeBaseRefs(),
          ),
        );
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle(
    "ompbuddy:git:cleanup-worktrees",
    async (_event, workspace: string, criteria: WorktreeCleanupCriteria, selectedPaths: string[]) => {
      try {
        const result = await cleanupWorktrees(
          workspace,
          criteria,
          Array.isArray(selectedPaths) ? selectedPaths.map(String) : [],
          worktreeRootDir(),
          activeKernelPaths(),
          await worktreeBaseRefs(),
        );
        const cleanedSet = new Set(result.cleanedPaths.map((item) => workspacePathKey(item)));
        const sessionList = await listSessions(store.agentDir, store.userDataDir);
        const deletedSessionIds: string[] = [];
        for (const session of sessionList) {
          if (!session.worktree) continue;
          if (!cleanedSet.has(workspacePathKey(session.worktree.path))) continue;
          await deleteSession(store.agentDir, session.file, store.userDataDir);
          deletedSessionIds.push(session.id);
        }
        return ok({ ...result, deletedSessionIds });
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("ompbuddy:workspaces:pick", async () => {
    try {
      const options: Electron.OpenDialogOptions = {
        title: t("选择默认工作区文件夹"),
        properties: ["openDirectory", "createDirectory"],
      };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return ok({ canceled: true });
      return ok({ canceled: false, folder: path.resolve(result.filePaths[0]) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:add", async () => {
    try {
      const options: Electron.OpenDialogOptions = {
        title: t("选择本地文件夹"),
        properties: ["openDirectory", "createDirectory"],
      };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return ok({ canceled: true, settings: store.get() });
      const folder = path.resolve(result.filePaths[0]);
      const settings = store.get();
      const existing = settings.workspaces.find((ws) => sameWorkspacePath(ws, folder));
      if (!existing) {
        const next = store.save({ workspaces: [...settings.workspaces, folder] });
        return ok({ canceled: false, settings: next, folder });
      }
      return ok({ canceled: false, settings, folder: existing });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:remove", (_event, folder: string) => {
    try {
      const settings = store.get();
      const next = store.save({ workspaces: settings.workspaces.filter((w) => !sameWorkspacePath(w, folder)) });
      return ok(next);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:create", (_event, rawName: string) => {
    try {
      const name = String(rawName ?? "").trim();
      if (!name) return fail(t("分组名称不能为空"));
      if (/[\\/:*?"<>|]/.test(name)) return fail(t("名称不能包含 \\ / : * ? \" < > |"));
      if ([...name].length > 255) return fail(t("名称不能超过 255 个字符"));
      if (name === "." || name === ".." || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) {
        return fail(t("该名称为系统保留名，请换一个"));
      }
      const base = path.resolve(APP_PATHS.workspaceRoot);
      const folder = path.resolve(base, name);
      if (folder !== base && !folder.startsWith(`${base}${path.sep}`)) return fail(t("无效的分组路径"));
      fs.mkdirSync(folder, { recursive: true });
      const settings = store.get();
      const existing = settings.workspaces.find((ws) => sameWorkspacePath(ws, folder));
      if (!existing) {
        const next = store.save({ workspaces: [...settings.workspaces, folder] });
        return ok({ settings: next, folder });
      }
      return ok({ settings, folder: existing });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:clone", async (event, rawUrl: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (typeof rawUrl !== "string") return fail(t("请输入 Git 仓库地址"));
      const parsed = parseCloneUrl(rawUrl);
      if (!parsed.ok) return fail(t(parsed.reason));
      const name = repoNameFromUrl(parsed.url);
      if (!name) return fail(t("无法从地址推断仓库名"));
      const base = path.resolve(APP_PATHS.workspaceRoot);
      try {
        cloneDestination(base, name);
      } catch {
        return fail(t("无效的目标目录"));
      }
      const task = workspaceCloneQueue.then(async () => {
        const { folder } = await cloneGitRepo(parsed.url, base, name);
        const settings = store.get();
        const existing = settings.workspaces.find((ws) => sameWorkspacePath(ws, folder));
        if (existing) return { settings, folder: existing };
        const next = store.save({ workspaces: [...settings.workspaces, folder] });
        return { settings: next, folder };
      });
      workspaceCloneQueue = task.catch(() => undefined);
      const result = await task;
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:discard-clone", (event, rawFolder: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (typeof rawFolder !== "string" || !path.isAbsolute(rawFolder)) return fail(t("无效的目标目录"));
      const folder = path.resolve(rawFolder);
      if (store.get().workspaces.some((ws) => sameWorkspacePath(ws, folder))) return fail(t("无效的目标目录"));
      const key = kernelKey(folder);
      if (kernels.get(key)?.isAlive || kernelStarts.has(key) || (activeCli && !activeCli.isExited && kernelKey(activeCli.workspace) === key)) {
        return fail(t("任务运行中，无法恢复文件"));
      }
      discardClonedWorkspace(APP_PATHS.workspaceRoot, folder);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:set-trust", async (event, rawWorkspace: unknown, rawTrust: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const workspaceInput = typeof rawWorkspace === "string" ? rawWorkspace.trim() : "";
      if (!workspaceInput || !path.isAbsolute(workspaceInput)) return fail(t("工作区必须是绝对路径"));
      if (!isWorkspaceTrust(rawTrust)) {
        return fail(t("无效的信任模式：{value}", { value: String(rawTrust) }));
      }
      const requested = path.resolve(workspaceInput);
      const before = store.get();
      const workspace =
        before.workspaces.find((ws) => sameWorkspacePath(ws, requested)) ??
        (sameWorkspacePath(before.defaultWorkspace, requested) ? before.defaultWorkspace : undefined);
      if (!workspace) return fail(t("工作区不存在：{workspace}", { workspace: requested }));
      const settings = store.save({
        workspaceTrust: setTrustMap(before.workspaceTrust, workspace, rawTrust),
      });
      const key = workspacePathKey(workspace);
      if (activeCli && !activeCli.isExited && workspacePathKey(activeCli.workspace) === key) {
        await activeCli.stop();
      }
      await disposeKernel(workspace);
      return ok({ settings });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:generate-task-dir", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const root = store.get().defaultWorkspace;
      if (!root || !path.isAbsolute(root)) return fail(t("默认工作区未配置"));
      return ok(await createTaskDir(root));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:workspaces:discard-task-dir", async (event, target: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const root = store.get().defaultWorkspace;
      if (!root || !path.isAbsolute(root)) return fail(t("默认工作区未配置"));
      if (typeof target !== "string" || !target.trim()) return fail(t("无效的任务文件夹路径"));
      await discardTaskDir(root, target);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:list", async (_event, workspace?: string) => {
    try {
      return ok(await listCapabilities(capabilityDeps(typeof workspace === "string" ? workspace : undefined)));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:usage", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok({ usage: getCapabilityUsageSnapshot() });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:detail", async (_event, workspace: string, kind: string, name: string) => {
    try {
      const parsedKind = capabilityKindOf(kind);
      if (!parsedKind || typeof name !== "string" || !name.trim()) return fail(t("无效的能力参数"));
      return ok(await readCapabilityDetail(capabilityDeps(workspace), parsedKind, name));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:pick-source", async (_event, mode: "folder" | "zip") => {
    try {
      const options: Electron.OpenDialogOptions =
        mode === "zip"
          ? {
              title: t("选择 ZIP 压缩包"),
              properties: ["openFile"],
              filters: [{ name: t("ZIP 压缩包"), extensions: ["zip"] }],
            }
          : { title: t("选择文件夹"), properties: ["openDirectory"] };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return ok({ canceled: true });
      return ok({ canceled: false, path: result.filePaths[0] });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:install", async (_event, raw: unknown) => {
    try {
      if (!isRecordValue(raw)) return fail(t("无效的安装参数"));
      const kind = capabilityKindOf(raw.kind);
      const sourcePath = typeof raw.sourcePath === "string" ? raw.sourcePath.trim() : "";
      if (!kind || !sourcePath) return fail(t("无效的安装参数"));
      const workspace = typeof raw.workspace === "string" ? raw.workspace : undefined;
      const input: InstallCapabilityInput = { kind, sourcePath, overwrite: raw.overwrite === true };
      return ok(await installCapability(capabilityDeps(workspace), input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:save", async (_event, raw: unknown) => {
    try {
      if (!isRecordValue(raw)) return fail(t("无效的保存参数"));
      const kind = capabilityKindOf(raw.kind);
      if (!kind) return fail(t("无效的能力类型"));
      const input: SaveCapabilityInput = {
        kind,
        ...(typeof raw.name === "string" ? { name: raw.name } : {}),
        ...(typeof raw.content === "string" ? { content: raw.content } : {}),
        ...(isRecordValue(raw.config) ? { config: raw.config } : {}),
        ...(typeof raw.description === "string" ? { description: raw.description } : {}),
        ...(typeof raw.enabled === "boolean" ? { enabled: raw.enabled } : {}),
      };
      const workspace = typeof raw.workspace === "string" ? raw.workspace : undefined;
      return ok(await saveCapability(capabilityDeps(workspace), input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:toggle", async (_event, raw: unknown) => {
    try {
      if (!isRecordValue(raw)) return fail(t("无效的切换参数"));
      const kind = capabilityKindOf(raw.kind);
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      if (!kind || !name) return fail(t("无效的切换参数"));
      const input: ToggleCapabilityInput = {
        kind,
        name,
        ...(typeof raw.enabled === "boolean" ? { enabled: raw.enabled } : {}),
        ...(typeof raw.manualOnly === "boolean" ? { manualOnly: raw.manualOnly } : {}),
      };
      const workspace = typeof raw.workspace === "string" ? raw.workspace : undefined;
      return ok(await toggleCapability(capabilityDeps(workspace), input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:remove", async (_event, raw: unknown) => {
    try {
      if (!isRecordValue(raw)) return fail(t("无效的删除参数"));
      const kind = capabilityKindOf(raw.kind);
      const name = typeof raw.name === "string" ? raw.name.trim() : "";
      if (!kind || !name) return fail(t("无效的删除参数"));
      const input: RemoveCapabilityInput = { kind, name };
      const workspace = typeof raw.workspace === "string" ? raw.workspace : undefined;
      return ok(await removeCapability(capabilityDeps(workspace), input));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:test", async (_event, workspace: string, name: string) => {
    try {
      if (typeof name !== "string" || !name.trim()) return fail(t("无效的连接器名称"));
      return ok(await testConnector(capabilityDeps(workspace), name.trim()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:tools", async (event, connector: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (typeof connector !== "string" || !connector.trim()) return fail(t("无效的连接器名称"));
      return ok(await getConnectorToolState(capabilityDeps(), connector.trim()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:tool-policy:get", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await readPolicy(store.ompRoot));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:tool-policy:set", async (event, connector: string, rawDisabled: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (typeof connector !== "string" || !connector.trim()) return fail(t("无效的连接器名称"));
      if (!Array.isArray(rawDisabled) || rawDisabled.some((item) => typeof item !== "string")) {
        return fail(t("无效的工具参数"));
      }
      const disabledRawTools = rawDisabled.map((item) => String(item).trim()).filter(Boolean);
      if (disabledRawTools.length > 500) return fail(t("工具策略条目不能超过 500 个"));
      const name = connector.trim();
      const deps = capabilityDeps();
      const cached = await readConnectorTools(deps, name);
      const result = await setConnectorDisabledTools(deps.ompRoot, deps.agentDir, deps.paths, name, disabledRawTools, {
        env: deps.env,
        allRawTools: cached.tools.map((tool) => tool.name),
        toolNames: cached.toolNames,
      });
      if (Object.keys(result.names).length > 0) {
        await cacheConnectorToolNames(deps, name, result.names).catch(() => undefined);
      }
      return ok({ version: 1, disabled: result.disabled });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:commit:suggestion", async (_event, workspace?: string) => {
    try {
      return ok(await runCommitSuggestion(ompSettingsOptions(typeof workspace === "string" ? workspace : undefined)));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:autoresearch:snapshot", async (_event, workspace?: string, sessionFile?: string) => {
    try {
      return ok(
        await getAutoresearchSnapshot(
          ompSettingsOptions(typeof workspace === "string" ? workspace : undefined),
          typeof sessionFile === "string" && sessionFile.trim() ? sessionFile : undefined,
        ),
      );
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:plugins:snapshot", async (_event, workspace?: string) => {
    try {
      return ok(await getPluginSnapshot(ompSettingsOptions(typeof workspace === "string" ? workspace : undefined)));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:plugins:action", async (_event, workspace: string | undefined, raw: unknown) => {
    try {
      const action = parsePluginAction(raw);
      return ok(await runPluginAction(ompSettingsOptions(typeof workspace === "string" ? workspace : undefined), action));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:capabilities:sync-kernels", async (_event, activeWorkspace: string, mode: "reload" | "restart") => {
    try {
      const activeKey = activeWorkspace ? kernelKey(activeWorkspace) : "";
      for (const [key, kernel] of [...kernels.entries()]) {
        if (key === activeKey) continue;
        if (kernelBusyKeys.has(key)) {
          kernelPendingSyncKeys.add(key);
          continue;
        }
        kernel.kill();
        kernels.delete(key);
      }
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:screenshot:capture", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!screenshotService) return fail(t("截图服务未初始化"));
      return ok(await screenshotService.capture());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:screenshot:overlay-ready", (event, displayId: unknown, protocolVersion: unknown) => {
    screenshotService?.handleOverlayReady(event.sender, event.senderFrame?.url ?? "", displayId, protocolVersion);
    return ok(null);
  });

  ipcMain.on("ompbuddy:screenshot:overlay-input", (event, payload: unknown) => {
    screenshotService?.handleOverlayInput(event.sender, event.senderFrame?.url ?? "", payload);
  });

  ipcMain.handle("ompbuddy:files:pick", async () => {
    try {
      const options: Electron.OpenDialogOptions = {
        title: t("添加文件"),
        properties: ["openFile", "multiSelections"],
      };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      if (result.canceled) return ok({ items: [] });
      const imageExts = new Set(["png", "jpg", "jpeg", "webp", "gif", "bmp"]);
      const items: Array<{ kind: "image" | "text"; name: string; mimeType?: string; data?: string; content?: string }> = [];
      for (const file of result.filePaths.slice(0, 8)) {
        const stat = await fsp.stat(file);
        if (stat.size > 20 * 1024 * 1024) continue;
        const ext = path.extname(file).slice(1).toLowerCase();
        const name = path.basename(file);
        if (imageExts.has(ext)) {
          const data = await fsp.readFile(file, { encoding: "base64" });
          items.push({ kind: "image", name, mimeType: ext === "jpg" || ext === "jpeg" ? "image/jpeg" : `image/${ext}`, data });
        } else if (stat.size <= 256 * 1024) {
          const buf = await fsp.readFile(file);
          if (buf.includes(0)) continue;
          items.push({ kind: "text", name, content: buf.toString("utf8") });
        }
      }
      return ok({ items });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:files:pick-directory", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const options: Electron.OpenDialogOptions = {
        title: t("选择受限文件夹"),
        properties: ["openDirectory"],
      };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return ok({ canceled: true });
      return ok({ canceled: false, folder: path.resolve(result.filePaths[0]) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:security:grants:list", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await listApprovalGrants(ompSettingsOptions()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:security:grants:clear", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await clearApprovalGrants(ompSettingsOptions()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:kernel:ensure", async (_event, workspace: string) => {
    try {
      await ensureKernel(workspace);
      return ok({ workspace: path.resolve(workspace) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:kernel:command", async (_event, workspace: string, command: Record<string, unknown>) => {
    try {
      const kernel = currentKernel(workspace);
      if (command && command.type === "prompt" && typeof command.message === "string") {
        void recordPromptUsage(command.message);
      }
      const timeoutMs = command.type === "get_available_models" ? 120_000 : 90_000;
      const data = await kernel.send(command, timeoutMs);
      void remoteService?.handleKernelCommand(workspace, command, data ?? null).catch((err) => {
        console.warn(`[ompbuddy] remote command hook failed: ${err instanceof Error ? err.message : String(err)}`);
      });
      return ok(data ?? null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:kernel:ui-response", (_event, workspace: string, response: Record<string, unknown>) => {
    try {
      currentKernel(workspace).respondUi(response);
      try {
        remoteService?.handleUiResponseFromDesktop(
          workspace,
          isRecordValue(response) && typeof response.id === "string" ? response.id : "",
        );
      } catch (err) {
        console.warn(`[ompbuddy] remote ui-response hook failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:kernel:dispose", async (_event, workspace?: string) => {
    try {
      await disposeKernel(workspace);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:remote:status", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!remoteService) throw new Error("remote service unavailable");
      return ok(remoteService.getStatus());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:remote:set-enabled", (event, enabled: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!remoteService) throw new Error("remote service unavailable");
      if (typeof enabled !== "boolean") throw new Error("enabled must be boolean");
      store.save({ remoteEnabled: enabled });
      remoteService.applySettings();
      return ok(remoteService.getStatus());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:remote:set-config", (event, payload: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!remoteService) throw new Error("remote service unavailable");
      if (payload !== undefined && !isRecordValue(payload)) throw new Error("invalid config payload");
      const patch = isRecordValue(payload) ? payload : {};
      if (patch.relayUrl !== undefined) {
        if (typeof patch.relayUrl !== "string") throw new Error("中继地址无效");
        const trimmed = patch.relayUrl.trim();
        if (!trimmed) {
          store.save({ remoteRelayUrl: "" });
        } else {
          let normalized: string;
          try {
            const url = new URL(trimmed);
            if (url.protocol === "http:") url.protocol = "ws:";
            else if (url.protocol === "https:") url.protocol = "wss:";
            if ((url.protocol !== "ws:" && url.protocol !== "wss:") || !url.hostname) throw new Error("bad protocol");
            normalized = `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
          } catch {
            throw new Error("中继地址无效");
          }
          store.save({ remoteRelayUrl: normalized });
        }
      }
      if (patch.registrationKey !== undefined) {
        if (typeof patch.registrationKey !== "string") throw new Error("invalid registration key");
        remoteService.setRegistrationKey(patch.registrationKey);
      }
      remoteService.applySettings();
      return ok(remoteService.getStatus());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:remote:pairing:create", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!remoteService) throw new Error("remote service unavailable");
      return ok(await remoteService.createPairing());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:remote:devices:revoke", (event, deviceId: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!remoteService) throw new Error("remote service unavailable");
      if (typeof deviceId !== "string" || !deviceId.trim()) throw new Error("invalid device id");
      remoteService.revokeDevice(deviceId.trim());
      return ok(remoteService.getStatus());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:remote:regenerate", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!remoteService) throw new Error("remote service unavailable");
      await remoteService.regenerate();
      return ok(remoteService.getStatus());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:fs:list", (event, workspace: string, relPath: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(listWorkspaceDir(String(workspace ?? ""), String(relPath ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    "ompbuddy:fs:search-mention",
    async (event, workspace: string, query: string, limit?: number) => {
      if (!isMainSender(event)) return fail("unauthorized");
      try {
        return ok(await searchMentionFiles(String(workspace ?? ""), String(query ?? ""), limit));
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("ompbuddy:fs:read", (event, workspace: string, relPath: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(readWorkspaceFile(String(workspace ?? ""), String(relPath ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:fs:media-url", (event, workspace: string, relPath: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const { token, media, mime } = registerMediaToken(String(workspace ?? ""), String(relPath ?? ""));
      return ok<FsMediaResult>({ url: `ompbuddy-file://media/${token}`, media, mime });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    "ompbuddy:fs:write",
    (event, workspace: string, relPath: string, content: unknown, expectedMtimeMs?: unknown) => {
      if (!isMainSender(event)) return fail("unauthorized");
      try {
        if (typeof content !== "string") return fail(t("文件内容格式不正确"));
        if (Buffer.byteLength(content, "utf8") > MAX_TEXT_BYTES) return fail(t("文件过大，无法保存"));
        const expected =
          typeof expectedMtimeMs === "number" && Number.isFinite(expectedMtimeMs) ? expectedMtimeMs : undefined;
        return ok(writeWorkspaceFile(String(workspace ?? ""), String(relPath ?? ""), content, expected));
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("ompbuddy:fs:rename", (event, workspace: string, fromRel: unknown, toRel: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (typeof fromRel !== "string" || typeof toRel !== "string") return fail(t("非法路径"));
      return ok(renameWorkspacePath(String(workspace ?? ""), fromRel, toRel));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:fs:reveal", async (event, workspace: string, relPath: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      await revealWorkspaceItem(String(workspace ?? ""), String(relPath ?? ""));
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:fs:watch-start", (event, workspace: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const started = startWorkspaceWatch(String(workspace ?? ""), (ws) => {
        invalidateMentionSearchCache(ws);
        mainWindow?.webContents.send("ompbuddy:fs:changed", { workspace: ws });
      });
      return ok(started);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:fs:watch-stop", (event, workspace: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      stopWorkspaceWatch(String(workspace ?? ""));
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:backups:list", (event, rawSessionId: unknown, rawPath?: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!isValidSessionId(rawSessionId)) return fail(t("无效的会话 ID"));
      let entries = readSessionBackups(store.ompRoot, rawSessionId);
      if (rawPath !== undefined && rawPath !== null && String(rawPath).trim() !== "") {
        const relPath = normalizeRelPath(rawPath);
        if (!relPath) return fail(t("非法路径"));
        entries = entries.filter((entry) => entry.relPath === relPath);
      }
      return ok({ entries });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:backups:read", (event, rawSessionId: unknown, rawId: unknown, rawWorkspace?: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!isValidSessionId(rawSessionId)) return fail(t("无效的会话 ID"));
      if (!isValidBackupId(rawId)) return fail(t("无效的备份 ID"));
      let workspace: string | undefined;
      if (rawWorkspace !== undefined && rawWorkspace !== null && String(rawWorkspace).trim() !== "") {
        if (typeof rawWorkspace !== "string" || !path.isAbsolute(rawWorkspace)) return fail(t("工作区必须是绝对路径"));
        workspace = path.resolve(rawWorkspace);
      }
      const limit = readBackupConfig(store.ompRoot).maxFileBytes;
      return ok(readBackupContent(store.ompRoot, rawSessionId, rawId, limit, workspace));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:backups:restore", (event, rawWorkspace: unknown, rawSessionId: unknown, rawId: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (typeof rawWorkspace !== "string" || !rawWorkspace.trim() || !path.isAbsolute(rawWorkspace)) {
        return fail(t("工作区必须是绝对路径"));
      }
      if (!isValidSessionId(rawSessionId)) return fail(t("无效的会话 ID"));
      if (!isValidBackupId(rawId)) return fail(t("无效的备份 ID"));
      const workspace = path.resolve(rawWorkspace);
      const key = kernelKey(workspace);
      if (kernelBusyKeys.has(key) || (activeCli && !activeCli.isExited && kernelKey(activeCli.workspace) === key)) {
        return fail(t("任务运行中，无法恢复文件"));
      }
      const result = restoreBackup(workspace, store.ompRoot, rawSessionId, rawId);
      mainWindow?.webContents.send("ompbuddy:fs:changed", { workspace });
      return ok(result);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:backups:clear", (event, rawSessionId?: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      let sessionId: string | undefined;
      if (rawSessionId !== undefined && rawSessionId !== null && rawSessionId !== "") {
        if (!isValidSessionId(rawSessionId)) return fail(t("无效的会话 ID"));
        sessionId = rawSessionId;
      }
      clearSessionBackups(store.ompRoot, sessionId);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:backups:stats", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(backupStats(store.ompRoot));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:backups:paths", (event, rawSessionId: unknown, rawScope: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    if (!isValidSessionId(rawSessionId)) return fail(t("无效的会话 ID"));
    if (rawScope !== "session" && rawScope !== "lastTurn") return fail(t("无效的变更范围"));
    try {
      return ok({ paths: backupPathsForSession(store.ompRoot, rawSessionId, rawScope) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:storage:usage", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(collectStorageUsage(storageCleanupPaths(), app.getPath("crashDumps")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:storage:clear", (event, rawId: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    if (!isStorageItemId(rawId)) return fail(t("无效的存储清理项"));
    const id = rawId;
    const run = storageClearQueue.then(() => {
      try {
        return ok(clearStorageItem(id, storageCleanupPaths(), app.getPath("crashDumps")));
      } catch (err) {
        return fail(err);
      }
    });
    storageClearQueue = run.catch(() => undefined);
    return run;
  });

  ipcMain.handle("ompbuddy:git:changes", async (event, workspace: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await getGitChanges(String(workspace ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:file-diff", async (event, workspace: string, filePath: string, staged?: boolean) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await getGitFileDiff(String(workspace ?? ""), String(filePath ?? ""), staged === true));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:stage", async (event, workspace: string, paths: string[]) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await stageGitFiles(String(workspace ?? ""), Array.isArray(paths) ? paths.map(String) : []));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:unstage", async (event, workspace: string, paths: string[]) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await unstageGitFiles(String(workspace ?? ""), Array.isArray(paths) ? paths.map(String) : []));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:discard", async (event, workspace: string, filePath: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await discardGitFile(String(workspace ?? ""), String(filePath ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:restore", async (event, workspace: string, filePath: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await restoreGitFile(String(workspace ?? ""), String(filePath ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:delete", async (event, workspace: string, filePath: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const absPath = await resolveUntrackedForTrash(String(workspace ?? ""), String(filePath ?? ""));
      await shell.trashItem(absPath);
      return ok(await getGitChanges(String(workspace ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:commit", async (event, workspace: string, paths: string[], message: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(
        await commitGitChanges(
          String(workspace ?? ""),
          Array.isArray(paths) ? paths.map(String) : [],
          String(message ?? ""),
        ),
      );
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:git:push", async (event, workspace: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(await pushGitChanges(String(workspace ?? "")));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:terminal:create", (event, workspace: string, cols: number, rows: number) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      return ok(terminalManager().create(String(workspace ?? ""), Number(cols) || 80, Number(rows) || 24));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:terminal:write", (event, id: string, data: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      terminalManager().write(String(id ?? ""), String(data ?? ""));
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:terminal:resize", (event, id: string, cols: number, rows: number) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      terminalManager().resize(String(id ?? ""), Number(cols) || 80, Number(rows) || 24);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:terminal:buffer", (event, id: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    return ok(terminalManager().getBuffer(String(id ?? "")));
  });

  ipcMain.handle("ompbuddy:terminal:kill", (event, id: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      terminalManager().kill(String(id ?? ""));
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:cli:start", async (event, raw: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      if (!isRecordValue(raw)) return fail(t("无效的 CLI 会话参数"));
      const workspace = path.resolve(String(raw.workspace ?? ""));
      const sessionId = String(raw.sessionId ?? "").trim();
      if (!sessionId) return fail(t("缺少会话 ID"));
      let stat: fs.Stats;
      try {
        stat = fs.statSync(workspace);
      } catch {
        return fail(t("工作区目录不存在"));
      }
      if (!stat.isDirectory()) return fail(t("工作区目录不存在"));
      const reloadEpoch = rendererReloadEpoch;
      if (activeCli && !activeCli.isExited) await activeCli.stop();
      if (rendererReloadEpoch !== reloadEpoch) return fail(t("页面已刷新，CLI 启动已取消"));
      const key = kernelKey(workspace);
      if (kernels.get(key)?.isAlive || kernelStarts.has(key)) {
        return fail(t("请先停止当前对话内核再启动 CLI 会话"));
      }
      let sessionFile: string | undefined;
      if (typeof raw.sessionFile === "string" && raw.sessionFile.trim()) {
        sessionFile = sessionFilePath(store.agentDir, raw.sessionFile);
        if (!fs.existsSync(sessionFile)) sessionFile = undefined;
      }
      if (!sessionFile && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(sessionId)) {
        return fail(t("无效的会话 ID"));
      }
      store.ensureDirs();
      store.writeOmpConfig();
      const settings = store.get();
      const theme = raw.theme === "dark" ? "dark" : raw.theme === "light" ? "light" : undefined;
      const cliEnv =
        theme && !settings.env.COLORFGBG
          ? { ...settings.env, COLORFGBG: theme === "dark" ? "15;0" : "0;15" }
          : settings.env;
      const restricted = isRestricted(settings, workspace);
      const configOverlayPath = restricted ? pickRestrictedOverlay() : undefined;
      const cli = new OmpCli({
        workspace,
        sessionId,
        ...(sessionFile ? { sessionFile } : {}),
        ...(typeof raw.prompt === "string" && raw.prompt.trim() ? { prompt: raw.prompt } : {}),
        ompRoot: store.ompRoot,
        agentDir: store.agentDir,
        env: cliEnv,
        paths: kernelPaths(),
        approvalMode: settings.approvalMode,
        thinkingLevel: settings.thinkingLevel,
        cols: Number(raw.cols) || 120,
        rows: Number(raw.rows) || 36,
        untrustedProject: restricted,
        ...(configOverlayPath ? { configOverlayPath } : {}),
      });
      const send = (channel: string, payload: unknown) => {
        mainWindow?.webContents.send(channel, payload);
      };
      cli.on("data", (chunk: { data: string; seq: number }) =>
        send("ompbuddy:cli:data", { id: cli.id, data: chunk.data, seq: chunk.seq }),
      );
      cli.on("session", (file: string) => send("ompbuddy:cli:session", { id: cli.id, workspace, sessionId, file }));
      cli.on("file", (file: string) => send("ompbuddy:cli:file", { id: cli.id, workspace, sessionId, file }));
      cli.on("exit", (payload: unknown) => send("ompbuddy:cli:exit", payload));
      activeCli = cli;
      try {
        cli.start();
      } catch (err) {
        activeCli = null;
        throw err;
      }
      try {
        statusStore.clear(sessionId);
      } catch {
        /* status cache is best-effort */
      }
      return ok({ id: cli.id, sessionId, ...(sessionFile ? { sessionFile } : {}) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:cli:write", (event, id: string, data: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    const cli = activeCli;
    if (cli && cli.id === String(id) && !cli.isExited) cli.write(String(data ?? ""));
    return ok(null);
  });

  ipcMain.handle("ompbuddy:cli:resize", (event, id: string, cols: number, rows: number) => {
    if (!isMainSender(event)) return fail("unauthorized");
    const cli = activeCli;
    if (cli && cli.id === String(id) && !cli.isExited) cli.resize(Number(cols) || 120, Number(rows) || 36);
    return ok(null);
  });

  ipcMain.handle("ompbuddy:cli:buffer", (event, id: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    const cli = activeCli;
    return ok(cli && cli.id === String(id) ? cli.getBuffer() : { data: "", seq: 0 });
  });

  ipcMain.handle("ompbuddy:cli:clear-buffer", (event, id: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    const cli = activeCli;
    if (cli && cli.id === String(id)) cli.clearBuffer();
    return ok(null);
  });

  ipcMain.handle("ompbuddy:cli:stop", async (event, id: string) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const cli = activeCli;
      if (!cli || cli.id !== String(id)) return ok({});
      await cli.stop();
      const sessionFile = cli.getSessionFile();
      return ok(sessionFile ? { sessionFile } : {});
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:browser:clear-data", async (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      await clearBrowserData();
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:browser:find", (event, webContentsId: number, text: string, options?: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      const opts = options && typeof options === "object" ? (options as Record<string, unknown>) : {};
      return ok(
        findInBrowser(Number(webContentsId), String(text ?? ""), {
          forward: opts.forward !== false,
          findNext: opts.findNext === true,
          matchCase: opts.matchCase === true,
        }),
      );
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:browser:stop-find", (event, webContentsId: number) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      stopBrowserFind(Number(webContentsId));
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:browser:zoom", (event, webContentsId: number, factor: number) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      setBrowserZoom(Number(webContentsId), Number(factor));
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:browser:capture", async (event, webContentsId: number) => {
    if (!isMainSender(event)) return fail("unauthorized");
    try {
      await captureBrowser(Number(webContentsId));
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:clipboard:read", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    return ok(clipboard.readText());
  });

  ipcMain.handle("ompbuddy:open-path", async (_event, target: string) => {
    try {
      const resolved = path.resolve(String(target ?? ""));
      let stat: fs.Stats;
      try {
        stat = fs.statSync(resolved);
      } catch {
        return fail(t("路径不存在"));
      }
      if (!stat.isDirectory()) {
        const ext = path.extname(resolved).toLowerCase();
        if (!SAFE_OPEN_EXTENSIONS[ext]) {
          return fail(t("出于安全考虑，只能打开目录或常见文档/图片文件"));
        }
      }
      const error = await shell.openPath(resolved);
      return error ? fail(error) : ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:window-control", (event, action: "minimize" | "toggle-maximize" | "close" | "quit") => {
    if (action === "quit") {
      isQuitting = true;
      app.quit();
      return ok(null);
    }
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return fail("window not found");
    if (action === "minimize") win.minimize();
    else if (action === "close") win.close();
    else if (action === "toggle-maximize") {
      if (win.isMaximized()) win.unmaximize();
      else win.maximize();
    } else {
      return fail("unsupported window action");
    }
    return ok(null);
  });

  ipcMain.handle("ompbuddy:modal-open", (event, open: boolean) => {
    const win = BrowserWindow.fromWebContents(event.sender);
    if (!win) return fail("window not found");
    titlebarOverlayHidden = !!open;
    if (process.platform !== "darwin") {
      win.setTitleBarOverlay(open ? TITLEBAR_OVERLAY_HIDDEN : currentOverlay);
    }
    return ok(null);
  });

  ipcMain.handle("ompbuddy:appearance:set", (_event, raw: { theme?: unknown }) => {
    const theme = raw && typeof raw === "object" ? raw.theme : undefined;
    if (!isThemeId(theme)) return fail("unsupported theme");
    applyWindowAppearance(theme, { fromRenderer: true });
    return ok({ theme });
  });

  ipcMain.handle("ompbuddy:edit-command", (event, action: EditCommand) => {
    const contents = event.sender;
    switch (action) {
      case "undo":
        contents.undo();
        break;
      case "redo":
        contents.redo();
        break;
      case "cut":
        contents.cut();
        break;
      case "copy":
        contents.copy();
        break;
      case "paste":
        contents.paste();
        break;
      case "selectAll":
        contents.selectAll();
        break;
      default:
        return fail("unsupported edit command");
    }
    return ok(null);
  });

  ipcMain.handle("ompbuddy:diagnostics", async () => {
    try {
      return ok(await collectDiagnostics());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:resource-monitor", () => ok(collectResourceSnapshot()));

  ipcMain.handle("ompbuddy:clipboard:write", (_event, text: string) => {
    clipboard.writeText(String(text ?? ""));
    return ok(null);
  });

  ipcMain.handle("ompbuddy:open-external", async (_event, url: string) => {
    try {
      if (!/^https?:\/\//.test(url)) return fail("only http(s) links are allowed");
      await shell.openExternal(url);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:update:check", async () => {
    try {
      return ok(await checkForUpdates(app.getVersion(), { platform: process.platform, arch: process.arch }));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:update:download", async (event, rawUrl: unknown, rawName: unknown) => {
    if (!isMainSender(event)) return fail("unauthorized");
    const controller = new AbortController();
    try {
      const { url, name } = parseReleaseDownload(rawUrl, rawName);
      const saveOptions = { defaultPath: path.join(app.getPath("downloads"), name) };
      const picked = mainWindow
        ? await dialog.showSaveDialog(mainWindow, saveOptions)
        : await dialog.showSaveDialog(saveOptions);
      if (picked.canceled || !picked.filePath) return ok({ canceled: true });
      updateDownloads.get(event.sender.id)?.abort();
      updateDownloads.set(event.sender.id, controller);
      try {
        await downloadReleaseFile(url, picked.filePath, {
          signal: controller.signal,
          fetchImpl: (input, init) => net.fetch(input, init),
          onProgress: (received, total) => {
            if (!event.sender.isDestroyed()) {
              event.sender.send("ompbuddy:update:download-progress", { received, total });
            }
          },
        });
      } finally {
        if (updateDownloads.get(event.sender.id) === controller) updateDownloads.delete(event.sender.id);
      }
      shell.showItemInFolder(picked.filePath);
      return ok({ canceled: false, path: picked.filePath, folder: path.dirname(picked.filePath) });
    } catch (err) {
      if (controller.signal.aborted) return ok({ canceled: true });
      return fail(err);
    }
  });

  ipcMain.handle("ompbuddy:update:cancel", (event) => {
    if (!isMainSender(event)) return fail("unauthorized");
    updateDownloads.get(event.sender.id)?.abort();
    return ok(null);
  });
}

function requireAutomationService(): AutomationService {
  if (!automationService) throw new Error(t("自动化服务尚未就绪"));
  return automationService;
}

function registerAutomationIpc(): void {
  const service = requireAutomationService;
  ipcMain.handle("ompbuddy:automations:list", () => {
    try {
      return ok(service().snapshot());
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:automations:save", (_event, draft: unknown) => {
    try {
      return ok({ automation: service().save(draft) });
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:automations:delete", async (_event, id: string) => {
    try {
      await service().delete(String(id ?? ""));
      return ok({ ok: true });
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:automations:set-status", (_event, id: string, status: unknown) => {
    try {
      return ok({ automation: service().setStatus(String(id ?? ""), status) });
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:automations:run-now", (_event, id: string) => {
    try {
      return ok({ run: service().runNow(String(id ?? "")) });
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:automations:cancel-run", async (_event, runId: string) => {
    try {
      return ok({ run: await service().cancelRun(String(runId ?? "")) });
    } catch (err) {
      return fail(err);
    }
  });
  ipcMain.handle("ompbuddy:automations:ui-response", (_event, runId: string, response: unknown) => {
    try {
      service().uiResponse(String(runId ?? ""), response);
      return ok({ ok: true });
    } catch (err) {
      return fail(err);
    }
  });
}

function setupApplicationMenu(): void {
  // While recording a shortcut, drop the native menu so Cmd+W/Cmd+Q reach the renderer keydown capture.
  if (process.platform !== "darwin" || shortcutCaptureActive) {
    Menu.setApplicationMenu(null);
    return;
  }
  // macOS needs role-backed menus for Cmd+C/V/X/A/Z and Cmd+Q/W; an empty menu disables them.
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([{ role: "appMenu" }, { role: "editMenu" }, { role: "windowMenu" }]),
  );
}

function appIconPath(): string | undefined {
  if (process.platform === "darwin") return undefined;
  const fileName = process.platform === "win32" ? "icon.ico" : "icon-512.png";
  if (app.isPackaged) {
    const packaged = path.join(process.resourcesPath, fileName);
    if (fs.existsSync(packaged)) return packaged;
  }
  const source = path.join(SOURCE_ROOT, "brand", process.platform === "win32" ? "icon.ico" : path.join("png", "icon-512.png"));
  return fs.existsSync(source) ? source : undefined;
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1445,
    height: 803,
    minWidth: 1024,
    minHeight: 660,
    show: false,
    backgroundColor: themeShell(currentTheme, currentMode).mainBg,
    title: APP_NAME,
    icon: appIconPath(),
    titleBarStyle: "hidden",
    trafficLightPosition: process.platform === "darwin" ? { x: 12, y: 8 } : undefined,
    titleBarOverlay: process.platform === "darwin" ? undefined : currentOverlay,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      // PDF viewer only; browser webviews stay plugin-free via hardenWebview.
      plugins: true,
    },
  });

  mainWindow.webContents.on("will-attach-webview", (event, webPreferences, params) => {
    if (!hardenWebview(webPreferences, params)) event.preventDefault();
  });
  mainWindow.webContents.on("did-attach-webview", (_event, guest) => {
    attachBrowserGuest(guest, (channel, payload) => {
      mainWindow?.webContents.send(channel, payload);
    });
  });

  const devUrl = resolveDevUrl();
  const devOrigin = devUrl ? new URL(devUrl).origin : "";
  const entryFile = path.join(BUNDLE_ROOT, "renderer", "index.html");
  const entryFileUrl = pathToFileURL(entryFile).toString();
  const isAllowedUrl = (target: string): boolean => {
    try {
      if (devUrl) return new URL(target).origin === devOrigin;
      const parsed = new URL(target);
      return (
        parsed.protocol === "file:" &&
        (target === entryFileUrl || target.startsWith(`${entryFileUrl}#`) || target.startsWith(`${entryFileUrl}?`))
      );
    } catch {
      return false;
    }
  };
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!isAllowedUrl(url)) event.preventDefault();
  });
  mainWindow.webContents.on("will-redirect", (event, url) => {
    if (!isAllowedUrl(url)) event.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: "deny" }));

  // A renderer reload (dev HMR or crash reload) loses the CLI terminal UI; stop the orphaned PTY.
  mainWindow.webContents.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
    if (!isMainFrame || isInPlace) return;
    rendererReloadEpoch += 1;
    if (activeCli && !activeCli.isExited) void activeCli.stop();
  });
  mainWindow.on("close", (event) => {
    const win = mainWindow;
    if (!win || win.isDestroyed()) return;
    const closeBehavior = store.get().closeBehavior === "tray" ? "tray" : "quit";
    const action = resolveWindowCloseAction({ quitting: isQuitting, busy: appBusy(), closeBehavior });
    if (action === "allow") return;
    event.preventDefault();
    if (action === "hide") {
      if (desktop?.ensureTray()) {
        win.hide();
        desktop.syncTray();
      } else {
        win.minimize();
      }
      return;
    }
    if (promptingClose) return;
    promptingClose = true;
    console.log("[ompbuddy] close-prompt busy=true");
    void dialog
      .showMessageBox(win, {
        type: "question",
        title: t("任务正在运行"),
        message: t("任务正在运行"),
        detail: t("有任务正在运行。最小化到后台运行可继续执行任务，退出应用将停止当前任务。"),
        buttons: [t("最小化到后台运行"), t("退出并停止任务"), t("取消")],
        defaultId: 0,
        cancelId: 2,
        noLink: true,
      })
      .then(({ response }) => {
        if (response === 0) {
          console.log("[ompbuddy] close-prompt choice=background");
          if (win.isDestroyed()) return;
          if (desktop?.ensureTray()) {
            win.hide();
            desktop.syncTray();
          } else {
            win.minimize();
          }
        } else if (response === 1) {
          console.log("[ompbuddy] close-prompt choice=quit");
          isQuitting = true;
          app.quit();
        } else {
          console.log("[ompbuddy] close-prompt choice=cancel");
        }
      })
      .catch((err) => {
        console.warn(`[ompbuddy] close-prompt failed: ${err instanceof Error ? err.message : String(err)}`);
      })
      .finally(() => {
        promptingClose = false;
      });
  });
  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("show", () => desktop?.syncTray());
  mainWindow.on("hide", () => desktop?.syncTray());
  mainWindow.on("closed", () => {
    mainWindow = null;
    screenshotService?.cancel();
    if (activeCli && !activeCli.isExited) void activeCli.stop();
    for (const controller of updateDownloads.values()) controller.abort();
    updateDownloads.clear();
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(entryFile);
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: "ompbuddy-file",
    privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true },
  },
]);

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    if (!mainWindow.isVisible()) mainWindow.show();
    mainWindow.focus();
    desktop?.syncTray();
  });

  app.whenReady().then(async () => {
    protocol.handle("ompbuddy-file", (request) => handleMediaRequest(request));
    setupApplicationMenu();
    if (process.platform === "darwin") {
      app.setAboutPanelOptions({
        applicationName: APP_NAME,
        applicationVersion: app.getVersion(),
        copyright: `© 2026 ${APP_NAME} contributors`,
      });
    }
    store = new SettingsStore(APP_PATHS.userDataDir, APP_PATHS.defaultWorkspace);
    // Rebuild packaged workspace links before the first Bun call (model validation,
    // approval-mode sync) so a fresh install can save a provider without a kernel spawn.
    ensureVendorWorkspaceLinks(
      app.isPackaged ? path.join(process.resourcesPath, "oh-my-pi") : path.join(SOURCE_ROOT, "vendor", "oh-my-pi"),
    );
    modelHealth = new ModelHealthStore(APP_PATHS.userDataDir);
    const startupLanguage = resolveLanguage(store.get().language, app.getLocale());
    setMainLanguage(startupLanguage);
    if (!store.get().language) store.save({ language: startupLanguage });
    desktop = createDesktopController({
      getWindow: () => mainWindow,
      isQuitting: () => isQuitting,
      isBusy: appBusy,
      getSettings: () => store.get(),
      setQuitting: () => {
        isQuitting = true;
      },
      onNewTask: (win) => win.webContents.send("ompbuddy:tray:new-task"),
      sourceRoot: SOURCE_ROOT,
      appIconPath,
    });
    globalShortcuts = createGlobalShortcutController({
      getWindow: () => mainWindow,
      createWindow: () => createWindow(),
      onWindowToggled: () => desktop?.syncTray(),
    });
    applyWindowAppearance(normalizeTheme(store.get().theme));
    nativeTheme.on("updated", () => {
      if (themeSource(currentTheme) !== "system") return;
      const mode: ThemeMode = nativeTheme.shouldUseDarkColors ? "dark" : "light";
      if (mode === currentMode) return;
      applyWindowAppearance(currentTheme, { knownMode: mode });
    });
    try {
      store.writeOmpConfig();
    } catch (err) {
      console.warn(`[ompbuddy] 写入 models.yml 失败：${err instanceof Error ? err.message : String(err)}`);
    }
    try {
      store.ensureDirs();
      ensureOmpBuddyExtensions(store.agentDir);
      writeBackupConfig(store.ompRoot, store.get().backup);
    } catch (err) {
      console.warn(`[ompbuddy] 初始化 omp 扩展/文件备份失败：${err instanceof Error ? err.message : String(err)}`);
    }
    await migrateLegacyDefaultModel();
    await syncNativeApprovalMode();
    try {
      ensureRestrictedOverlay(APP_PATHS.userDataDir);
    } catch (err) {
      console.warn(
        `[ompbuddy] ${t("无法写入受限模式覆盖层：{error}", { error: err instanceof Error ? err.message : String(err) })}`,
      );
    }
    fs.mkdirSync(APP_PATHS.logsDir, { recursive: true });
    fs.mkdirSync(APP_PATHS.worktreesDir, { recursive: true });
    fs.mkdirSync(APP_PATHS.workspaceRoot, { recursive: true });
    // Only the managed default workspace is auto-created; user-picked workspaces are assumed to exist.
    const defaultWorkspace = store.get().defaultWorkspace;
    if (defaultWorkspace && path.resolve(defaultWorkspace) === path.resolve(APP_PATHS.defaultWorkspace)) {
      fs.mkdirSync(APP_PATHS.defaultWorkspace, { recursive: true });
    }
    statusStore = new SessionStatusStore(store.userDataDir);
    const devPairFile =
      !app.isPackaged && process.env.OB_REMOTE_PAIR_FILE && path.isAbsolute(process.env.OB_REMOTE_PAIR_FILE)
        ? process.env.OB_REMOTE_PAIR_FILE
        : undefined;
    remoteService = new RemoteService(
      {
        userDataDir: store.userDataDir,
        agentDir: store.agentDir,
        appVersion: app.getVersion(),
        desktopName: (os.hostname() || "").trim().slice(0, 64) || "OmpBuddy Desktop",
        getSettings: () => store.get(),
        listWorkspaces: () => {
          const settings = store.get();
          return settings.workspaces.map((ws) => ({
            id: workspaceIdFor(ws),
            path: ws,
            name: settings.workspaceNames[ws] || path.basename(ws) || ws,
          }));
        },
        listSessions: () => listSessions(store.agentDir, store.userDataDir, (sessionId) => statusStore.get(sessionId)),
        ensureKernel: async (workspace) => {
          await ensureKernel(workspace);
        },
        currentKernel: (workspace) => {
          const kernel = kernels.get(kernelKey(workspace));
          return kernel?.isAlive ? kernel : null;
        },
        getKernelState: async (workspace) => {
          try {
            const kernel = kernels.get(kernelKey(workspace));
            if (!kernel?.isAlive) return null;
            const state = await kernel.send({ type: "get_state" }, 15_000);
            return isRecordValue(state) ? state : null;
          } catch {
            return null;
          }
        },
        sendKernelCommand: async (workspace, command, timeoutMs) => {
          const kernel = kernels.get(kernelKey(workspace));
          if (!kernel?.isAlive) throw new Error("omp kernel is not running for this workspace");
          const data = await kernel.send(
            command,
            timeoutMs ?? (command.type === "get_available_models" ? 120_000 : 90_000),
          );
          return data ?? null;
        },
        respondUi: (workspace, response) => {
          const kernel = kernels.get(kernelKey(workspace));
          if (!kernel?.isAlive) throw new Error("omp kernel is not running for this workspace");
          kernel.respondUi(response);
        },
        automations: {
          snapshot: () => requireAutomationService().snapshot(),
          setStatus: (id, status) => requireAutomationService().setStatus(id, status),
          runNow: (id) => requireAutomationService().runNow(id),
          cancelRun: (runId) => requireAutomationService().cancelRun(runId),
          uiResponse: (runId, response) => requireAutomationService().uiResponse(runId, response),
        },
        getSessionStatus: (sessionId) => statusStore.get(sessionId),
        setSessionStatus: (sessionId, status, reason) => statusStore.set(sessionId, status, reason),
        notifyRenderer: (channel, payload) => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, payload);
        },
        log: (message) => console.log(`[remote] ${message}`),
      },
      devPairFile ? { pairFile: devPairFile } : {},
    );
    remoteService.onChanged = (status) => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send("ompbuddy:remote:changed", status);
    };
    if (!app.isPackaged && (process.env.OB_REMOTE_ENABLED === "1" || process.env.OB_REMOTE_RELAY_URL)) {
      remoteService.setDevOverride({
        enabled: true,
        relayUrl: process.env.OB_REMOTE_RELAY_URL || store.get().remoteRelayUrl,
        registrationKey: process.env.OB_REMOTE_REGISTRATION_KEY,
      });
    }
    automationService = new AutomationService({
      userDataDir: store.userDataDir,
      kernelFactory: (workspace) => buildKernel(workspace),
      getDefaultModel: (workspace) => getNativeDefaultModel(workspace),
      statusStore: { set: (sessionId, status, reason) => statusStore.set(sessionId, status, reason) },
      onChange: () => {
        desktop?.syncPowerSave();
        mainWindow?.webContents.send("ompbuddy:automations:changed");
        remoteService?.handleAutomationsChanged("changed");
      },
      notify: (notification) => {
        desktop?.syncPowerSave();
        remoteService?.handleAutomationNotice(notification);
        if (store.get().notifications?.enabled === false) {
          console.log("[ompbuddy] notification suppressed disabled");
          return;
        }
        if (!Notification.isSupported()) {
          console.log("[ompbuddy] notification skipped unsupported");
          return;
        }
        if (mainWindow && mainWindow.isFocused()) {
          console.log("[ompbuddy] notification skipped focused");
          return;
        }
        console.log("[ompbuddy] notification shown");
        const popup = new Notification({ title: notification.title, body: notification.body });
        popup.on("click", () => {
          if (!mainWindow) return;
          if (mainWindow.isMinimized()) mainWindow.restore();
          mainWindow.show();
          mainWindow.focus();
        });
        popup.show();
      },
    });
    registerAutomationIpc();
    await recoverCapabilityTransactions(capabilityDeps());
    setCapabilityUsageSource(async () => {
      const snapshot = await listCapabilities(capabilityDeps());
      return {
        skills: snapshot.skills.map((item) => item.name),
        connectors: snapshot.connectors.map((item) => item.name),
      };
    });
    warmCapabilityUsageNames();
    setupBrowserSession((notice: BrowserNotice) => {
      mainWindow?.webContents.send("ompbuddy:browser:notice", notice);
    });
    screenshotService = new ScreenshotService({
      bundleRoot: BUNDLE_ROOT,
      preloadPath: path.join(__dirname, "screenshot-preload.js"),
      devUrl: resolveDevUrl(),
      getMainWindow: () => mainWindow,
    });
    registerIpc();
    createWindow();
    globalShortcuts?.register(store.get().shortcuts);
    remoteService?.start();
    automationService?.start();
    desktop?.syncPowerSave();
    if (store.get().closeBehavior === "tray") desktop?.syncTray();
    stopCapabilitiesWatcher = startCapabilitiesWatcher(capabilityDeps(), () => {
      invalidateCapabilitiesCache();
      invalidateCapabilityUsageNames();
      warmCapabilityUsageNames();
      mainWindow?.webContents.send("ompbuddy:capabilities:changed");
    });

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        createWindow();
        return;
      }
      if (!mainWindow || mainWindow.isDestroyed()) return;
      if (mainWindow.isMinimized()) mainWindow.restore();
      if (!mainWindow.isVisible()) mainWindow.show();
      mainWindow.focus();
      desktop?.syncTray();
    });
  });

  app.on("window-all-closed", () => {
    // macOS stays resident until Cmd+Q (before-quit performs cleanup); other platforms quit here.
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    isQuitting = true;
    flushCapabilityUsage();
    for (const session of terminalLogins.values()) session.stop();
    terminalLogins.clear();
    screenshotService?.dispose();
    screenshotService = null;
    stopCapabilitiesWatcher?.();
    remoteService?.stop();
    remoteService = null;
    automationService?.stop();
    activeCli?.kill();
    activeCli = null;
    ptyManager?.disposeAll();
    stopAllWorkspaceWatches();
    killAllKernelsSync();
  });

  app.on("will-quit", () => {
    globalShortcut.unregisterAll();
    globalShortcuts?.dispose();
    globalShortcuts = null;
    desktop?.dispose();
    desktop = null;
  });
}
