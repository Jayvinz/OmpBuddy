import { app, BrowserWindow, clipboard, desktopCapturer, dialog, ipcMain, Menu, net, shell } from "electron";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as os from "node:os";
import * as path from "node:path";
import { pathToFileURL } from "node:url";
import {
  checkoutGitBranch,
  cleanupWorktrees,
  createWorktree,
  fetchGitInfo,
  getGitDirtyInfo,
  getGitInfo,
  previewWorktreeCleanup,
  removeCreatedWorktree,
  type GitDirtyAction,
  type WorktreeCleanupCriteria,
} from "./git";
import { OmpKernel, type KernelPaths } from "./omp/kernel";
import { applyOmpSettings, listOmpSettings, type OmpSettingChange, type OmpSettingsOptions } from "./omp/settings";
import {
  deleteSession,
  isSessionStatus,
  listSessions,
  readSessionMeta,
  renameSession,
  SessionStatusStore,
  setSessionGroup,
  setSessionWorktree,
  type SessionWorktreeMeta,
} from "./sessions";
import { resolveAppPaths, resolveVariant } from "./paths";
import { SettingsStore, type ApprovalMode, type PiBuddySettings } from "./store";

/** out/<variant> (unpackaged) or resources/app (packaged). */
const BUNDLE_ROOT = path.resolve(__dirname, "..");
/** Repo root for unpackaged builds (vendor/ lives there); unused when packaged. */
const SOURCE_ROOT = path.resolve(BUNDLE_ROOT, "..", "..");
const VARIANT = resolveVariant({ packaged: app.isPackaged, bundleDir: BUNDLE_ROOT });
const APP_PATHS = resolveAppPaths({
  variant: VARIANT,
  packaged: app.isPackaged,
  appData: app.getPath("appData"),
  localAppData: process.env.LOCALAPPDATA,
  homeDir: os.homedir(),
  env: process.env,
});
for (const warning of APP_PATHS.warnings) console.warn(`[pibuddy] ${warning}`);
// Must run before requestSingleInstanceLock() and any session/window creation.
app.setPath("userData", APP_PATHS.userDataDir);
app.setPath("sessionData", APP_PATHS.userDataDir);

/** Dev-server URL is only honored when scripts/dev.mjs launched us and the host is local. */
function resolveDevUrl(): string | undefined {
  if (app.isPackaged || process.env.PB_DEV !== "1") return undefined;
  const raw = process.env.PB_DEV_URL?.trim();
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    if (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)) return raw;
  } catch {
    /* fall through */
  }
  console.warn("[pibuddy] 忽略非本机的 PB_DEV_URL");
  return undefined;
}

let store: SettingsStore;
let statusStore: SessionStatusStore;
let mainWindow: BrowserWindow | null = null;
const kernels = new Map<string, OmpKernel>();
const kernelStarts = new Map<string, Promise<void>>();

type IpcResult<T> = { ok: true; data: T } | { ok: false; error: string };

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
};

const ok = <T>(data: T): IpcResult<T> => ({ ok: true, data });
const fail = (err: unknown): IpcResult<never> => ({
  ok: false,
  error: err instanceof Error ? err.message : String(err),
});

function worktreeRootDir(): string {
  return APP_PATHS.worktreesDir;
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
    const key = path.resolve(entry.worktree.path).replace(/\\/g, "/").toLowerCase();
    map.set(key, entry.worktree.baseRef || entry.worktree.baseBranch);
  }
  return map;
}

type EditCommand = "undo" | "redo" | "cut" | "copy" | "paste" | "selectAll";
type DiagnosticStatus = "pass" | "warn" | "fail";
type ProcessCategory = "main" | "window" | "gpu" | "utility" | "other";

interface UpdateCheckResult {
  currentVersion: string;
  latestVersion?: string;
  updateAvailable: boolean;
  url?: string;
  checkedAt: number;
}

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

function ompCliCandidates(): string[] {
  return [
    path.join(process.resourcesPath, "oh-my-pi", "packages", "coding-agent", "src", "cli.ts"),
    path.join(process.resourcesPath, "omp", "packages", "coding-agent", "src", "cli.ts"),
  ];
}

function kernelPaths(): KernelPaths {
  const bunName = process.platform === "win32" ? "bun.exe" : "bun";
  if (!app.isPackaged) {
    return {
      bun: process.env.PB_BUN || path.join(SOURCE_ROOT, "vendor", "runtime", "bun", bunName),
      cli: process.env.PB_OMP_CLI || path.join(SOURCE_ROOT, "vendor", "oh-my-pi", "packages", "coding-agent", "src", "cli.ts"),
    };
  }
  // Packaged builds ignore PB_BUN/PB_OMP_CLI so the kernel entry cannot be redirected by env.
  return {
    bun: firstExisting([
      path.join(process.resourcesPath, "bun.exe"),
      path.join(process.resourcesPath, "bun", bunName),
      path.join(process.resourcesPath, "runtime", bunName),
    ]),
    cli: firstExisting(ompCliCandidates()),
  };
}

function ompSettingsOptions(workspace?: string): OmpSettingsOptions {
  store.ensureDirs();
  const settings = store.get();
  const candidate = workspace?.trim() ? path.resolve(workspace) : settings.defaultWorkspace;
  const existing = [candidate, settings.defaultWorkspace].find((dir) => !!dir && fs.existsSync(dir));
  return {
    cwd: existing ?? store.userDataDir,
    ompRoot: store.ompRoot,
    agentDir: store.agentDir,
    env: settings.env,
    paths: kernelPaths(),
  };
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

function compareVersions(a: string, b: string): number {
  const left = a.split(/[^0-9]+/).filter(Boolean).map(Number);
  const right = b.split(/[^0-9]+/).filter(Boolean).map(Number);
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) {
    const diff = (left[i] ?? 0) - (right[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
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
    category: "系统资源",
    label: "内存使用",
    status: memRatio >= 0.98 ? "fail" : memRatio >= 0.9 ? "warn" : "pass",
    summary: `已用 ${formatBytes(usedMem)} / ${formatBytes(totalMem)}（${Math.round(memRatio * 100)}%）`,
  });

  try {
    const stats = await fsp.statfs(store.userDataDir);
    const total = Number(stats.blocks) * Number(stats.bsize);
    const free = Number(stats.bavail) * Number(stats.bsize);
    add({
      id: "disk",
      category: "系统资源",
      label: "磁盘剩余空间",
      status: free < 1024 ** 3 ? "fail" : free < 5 * 1024 ** 3 ? "warn" : "pass",
      summary: `可用 ${formatBytes(free)} / ${formatBytes(total)}`,
      detail: store.userDataDir,
    });
  } catch (err) {
    add({
      id: "disk",
      category: "系统资源",
      label: "磁盘剩余空间",
      status: "warn",
      summary: `无法读取磁盘空间：${err instanceof Error ? err.message : String(err)}`,
    });
  }

  try {
    const used = await directorySize(store.userDataDir);
    add({
      id: "data-dir",
      category: "系统资源",
      label: "数据目录占用",
      status: used > 5 * 1024 ** 3 ? "warn" : "pass",
      summary: formatBytes(used),
      detail: store.userDataDir,
    });
  } catch (err) {
    add({
      id: "data-dir",
      category: "系统资源",
      label: "数据目录占用",
      status: "warn",
      summary: `无法统计：${err instanceof Error ? err.message : String(err)}`,
    });
  }

  const paths = kernelPaths();
  const bunOk = fs.existsSync(paths.bun);
  const cliOk = fs.existsSync(paths.cli);
  add({
    id: "install",
    category: "环境信息",
    label: "安装完整性",
    status: bunOk && cliOk ? "pass" : "fail",
    summary: bunOk && cliOk ? "内嵌运行时与 omp 内核文件完整" : "缺少内核运行文件",
    detail: `bun: ${paths.bun}\nomp: ${paths.cli}`,
  });

  add({
    id: "version",
    category: "环境信息",
    label: "版本信息",
    status: "pass",
    summary: `PiBuddy ${app.getVersion()} (${APP_PATHS.variant}) · omp ${ompVersion()} · Electron ${process.versions.electron}`,
    detail: `${process.platform} ${process.arch}${app.isPackaged ? "" : " · 未打包"}\nprofile: ${APP_PATHS.profileName}\n配置: ${APP_PATHS.configFile}`,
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
    category: "环境信息",
    label: "数据目录读写",
    status: writable ? "pass" : "fail",
    summary: writable ? "数据目录可读写" : "数据目录无法写入",
    detail: store.userDataDir,
  });

  const aliveKernels = [...kernels.values()].filter((kernel) => kernel.isAlive).length;
  add({
    id: "kernel",
    category: "环境信息",
    label: "执行内核",
    status: aliveKernels > 0 ? "pass" : "warn",
    summary: aliveKernels > 0 ? `${aliveKernels} 个内核运行中` : "尚未启动执行内核",
    detail: `独立配置目录：${store.ompRoot}`,
  });

  try {
    const worktreeBytes = await directorySize(APP_PATHS.worktreesDir);
    const legacyWorktrees = path.join(store.userDataDir, "worktrees");
    const hasLegacy = legacyWorktrees !== APP_PATHS.worktreesDir && fs.existsSync(legacyWorktrees);
    add({
      id: "worktrees",
      category: "系统资源",
      label: "Worktree 目录",
      status: hasLegacy ? "warn" : "pass",
      summary: `${formatBytes(worktreeBytes)} · ${APP_PATHS.worktreesDir}`,
      detail: hasLegacy
        ? `检测到旧位置 ${legacyWorktrees}；旧 Worktree 仍可通过会话打开，但不会出现在批量清理列表。`
        : `默认工作区：${APP_PATHS.defaultWorkspace}`,
    });
  } catch (err) {
    add({
      id: "worktrees",
      category: "系统资源",
      label: "Worktree 目录",
      status: "warn",
      summary: `无法统计：${err instanceof Error ? err.message : String(err)}`,
      detail: APP_PATHS.worktreesDir,
    });
  }

  const settings = store.get();
  add({
    id: "model",
    category: "环境信息",
    label: "模型配置",
    status: settings.defaultModel ? "pass" : "warn",
    summary: settings.defaultModel ? `默认模型：${settings.defaultModel}` : "尚未配置默认模型",
    detail: `自定义服务 ${settings.providers.length} 个 · 环境变量 ${Object.keys(settings.env).length} 个`,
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
    category: "日志",
    label: "日志目录",
    status: "pass",
    summary: `${logCount} 个日志文件`,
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

async function ensureKernel(workspace: string): Promise<OmpKernel> {
  const resolved = path.resolve(workspace);
  const key = kernelKey(resolved);
  const existing = kernels.get(key);
  if (existing?.isAlive) return existing;
  const starting = kernelStarts.get(key);
  if (starting) {
    await starting.catch(() => undefined);
    const ready = kernels.get(key);
    if (ready?.isAlive) return ready;
  }

  store.ensureDirs();
  store.writeOmpConfig();
  const settings = store.get();
  const kernel = new OmpKernel({
    workspace: resolved,
    ompRoot: store.ompRoot,
    agentDir: store.agentDir,
    model: settings.defaultModel,
    approvalMode: settings.approvalMode,
    env: settings.env,
    paths: kernelPaths(),
    logDir: APP_PATHS.logsDir,
  });
  kernel.on("frame", (frame: unknown) => {
    if (kernels.get(key) !== kernel) return;
    mainWindow?.webContents.send("pibuddy:frame", { workspace: resolved, frame });
  });
  kernel.on("exit", (code: number | null, signal: string | null) => {
    if (kernels.get(key) === kernel) kernels.delete(key);
    mainWindow?.webContents.send("pibuddy:kernel-exit", { workspace: resolved, code, signal });
  });
  kernels.set(key, kernel);

  const startPromise = kernel.start().finally(() => {
    kernelStarts.delete(key);
  });
  kernelStarts.set(key, startPromise);
  try {
    await startPromise;
  } catch (err) {
    if (kernels.get(key) === kernel) kernels.delete(key);
    kernel.kill();
    throw err;
  }
  return kernel;
}

function disposeKernel(workspace?: string): void {
  if (workspace) {
    const key = kernelKey(workspace);
    kernels.get(key)?.kill();
    kernels.delete(key);
    return;
  }
  for (const kernel of kernels.values()) kernel.kill();
  kernels.clear();
}

function currentKernel(workspace: string): OmpKernel {
  const key = kernelKey(workspace);
  const kernel = kernels.get(key);
  if (!kernel?.isAlive) throw new Error("omp kernel is not running for this workspace");
  return kernel;
}

function registerIpc(): void {
  ipcMain.handle("pibuddy:app-info", () =>
    ok({
      name: "PiBuddy",
      version: app.getVersion(),
      ompVersion: ompVersion(),
      variant: APP_PATHS.variant,
      profileName: APP_PATHS.profileName,
      configFile: APP_PATHS.configFile,
      ompRoot: store.ompRoot,
      agentDir: store.agentDir,
      userDataDir: store.userDataDir,
      worktreesDir: APP_PATHS.worktreesDir,
      workspaceRoot: APP_PATHS.workspaceRoot,
      packaged: app.isPackaged,
      platform: process.platform,
      username: os.userInfo().username,
      electronVersion: process.versions.electron,
      logsDir: APP_PATHS.logsDir,
    }),
  );

  ipcMain.handle("pibuddy:settings:get", () => ok(store.get()));

  ipcMain.handle("pibuddy:settings:save", async (_event, patch: Partial<PiBuddySettings>) => {
    try {
      const before = store.get();
      const next = store.save(patch);
      const kernelAffecting =
        before.defaultModel !== next.defaultModel ||
        before.approvalMode !== next.approvalMode ||
        JSON.stringify(before.providers) !== JSON.stringify(next.providers) ||
        JSON.stringify(before.env) !== JSON.stringify(next.env);
      if (before.approvalMode !== next.approvalMode) {
        try {
          // Keep omp's own tools.approvalMode in sync; the --approval-mode flag still governs the kernel.
          await applyOmpSettings(ompSettingsOptions(next.defaultWorkspace), [
            { key: "tools.approvalMode", value: next.approvalMode },
          ]);
        } catch {
          /* config.yml write failure must not block the PiBuddy permission setting */
        }
      }
      if (kernelAffecting) disposeKernel();
      return ok(next);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:omp-settings:list", async (_event, workspace?: string) => {
    try {
      const opts = ompSettingsOptions(workspace);
      let snapshot = await listOmpSettings(opts);
      const desired = store.get().approvalMode;
      const approval = snapshot.entries.find((entry) => entry.id === "tools.approvalMode");
      if (approval && approval.globalValue !== desired) {
        snapshot = await applyOmpSettings(opts, [{ key: "tools.approvalMode", value: desired }]);
      }
      return ok(snapshot);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:omp-settings:apply", async (_event, workspace: string, changes: OmpSettingChange[]) => {
    try {
      if (!Array.isArray(changes) || changes.length === 0) return fail("没有需要保存的 omp 设置");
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
          disposeKernel();
        }
      }
      return ok({ snapshot, settings });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:sessions:list", async () => {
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
    "pibuddy:session-status:set",
    (_event, sessionId: unknown, status: unknown, reason?: unknown) => {
      try {
        if (typeof sessionId !== "string" || !sessionId.trim()) return fail("invalid session id");
        if (!isSessionStatus(status)) return fail("invalid session status");
        statusStore.set(sessionId.trim(), status, typeof reason === "string" ? reason : undefined);
        return ok(null);
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("pibuddy:sessions:rename", async (_event, file: string, title: string) => {
    try {
      return ok(await renameSession(store.agentDir, file, title));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:sessions:delete", async (_event, file: string) => {
    try {
      await deleteSession(store.agentDir, file, store.userDataDir);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:sessions:set-worktree", async (_event, raw: SessionWorktreeMeta) => {
    try {
      if (!raw || typeof raw !== "object") return fail("无效的 Worktree 会话信息");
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
        return fail("无效的 Worktree 会话信息");
      }
      await setSessionWorktree(store.userDataDir, meta);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:sessions:set-group", async (_event, sessionId: string, groupCwd: string | null) => {
    try {
      await setSessionGroup(store.userDataDir, String(sessionId ?? ""), groupCwd ? path.resolve(groupCwd) : null);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:git:info", async (_event, workspace: string) => {
    try {
      if (!workspace) return ok({ isGit: false, branches: [] });
      return ok(await getGitInfo(workspace, worktreeRootDir()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:git:fetch", async (_event, workspace: string) => {
    try {
      return ok(await fetchGitInfo(workspace, worktreeRootDir()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:git:dirty-info", async (_event, workspace: string) => {
    try {
      if (!workspace) return ok({ isGit: false, files: [] });
      return ok(await getGitDirtyInfo(workspace));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle(
    "pibuddy:git:checkout",
    async (
      _event,
      workspace: string,
      branchName: string,
      branchType: "local" | "remote",
      action?: GitDirtyAction,
    ) => {
      try {
        if (branchType !== "local" && branchType !== "remote") return fail("不支持的分支类型");
        return ok(await checkoutGitBranch(workspace, branchName, branchType, action ?? { policy: "abort" }, worktreeRootDir()));
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("pibuddy:git:create-worktree", async (_event, workspace: string, baseRef: string) => {
    try {
      store.ensureDirs();
      return ok(await createWorktree(workspace, baseRef, worktreeRootDir()));
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:git:remove-worktree", async (_event, workspace: string, worktreePath: string, branch: string) => {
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
    "pibuddy:git:preview-worktree-cleanup",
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
    "pibuddy:git:cleanup-worktrees",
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
        const cleanedSet = new Set(result.cleanedPaths.map((item) => path.resolve(item).toLowerCase()));
        const sessionList = await listSessions(store.agentDir, store.userDataDir);
        const deletedSessionIds: string[] = [];
        for (const session of sessionList) {
          if (!session.worktree) continue;
          if (!cleanedSet.has(path.resolve(session.worktree.path).toLowerCase())) continue;
          await deleteSession(store.agentDir, session.file, store.userDataDir);
          deletedSessionIds.push(session.id);
        }
        return ok({ ...result, deletedSessionIds });
      } catch (err) {
        return fail(err);
      }
    },
  );

  ipcMain.handle("pibuddy:workspaces:add", async () => {
    try {
      const options: Electron.OpenDialogOptions = {
        title: "选择本地文件夹",
        properties: ["openDirectory", "createDirectory"],
      };
      const result = mainWindow ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options);
      if (result.canceled || result.filePaths.length === 0) return ok({ canceled: true, settings: store.get() });
      const folder = path.resolve(result.filePaths[0]);
      const settings = store.get();
      if (!settings.workspaces.includes(folder)) {
        const next = store.save({ workspaces: [...settings.workspaces, folder] });
        return ok({ canceled: false, settings: next, folder });
      }
      return ok({ canceled: false, settings, folder });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:workspaces:remove", (_event, folder: string) => {
    try {
      const settings = store.get();
      const next = store.save({ workspaces: settings.workspaces.filter((w) => w !== folder) });
      return ok(next);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:workspaces:create", (_event, rawName: string) => {
    try {
      const name = String(rawName ?? "").trim();
      if (!name) return fail("分组名称不能为空");
      if (/[\\/:*?"<>|]/.test(name)) return fail('名称不能包含 \\ / : * ? " < > |');
      if ([...name].length > 255) return fail("名称不能超过 255 个字符");
      if (name === "." || name === ".." || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])$/i.test(name)) {
        return fail("该名称为系统保留名，请换一个");
      }
      const base = APP_PATHS.workspaceRoot;
      const folder = path.resolve(base, name);
      if (!folder.startsWith(path.resolve(base))) return fail("无效的分组路径");
      fs.mkdirSync(folder, { recursive: true });
      const settings = store.get();
      if (!settings.workspaces.includes(folder)) {
        const next = store.save({ workspaces: [...settings.workspaces, folder] });
        return ok({ settings: next, folder });
      }
      return ok({ settings, folder });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:agent-assets", () => {
    try {
      store.ensureDirs();
      const agentDir = store.agentDir;
      const agents: Array<{ name: string; description?: string }> = [];
      try {
        for (const file of fs.readdirSync(path.join(agentDir, "agents"))) {
          if (!file.endsWith(".md")) continue;
          const text = fs.readFileSync(path.join(agentDir, "agents", file), "utf8").slice(0, 8192);
          let name = file.replace(/\.md$/i, "");
          let description = "";
          const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
          if (fm) {
            const nameMatch = fm[1].match(/^name:\s*(.+)$/m);
            const descMatch = fm[1].match(/^description:\s*(.+)$/m);
            if (nameMatch) name = nameMatch[1].trim().replace(/^["']|["']$/g, "");
            if (descMatch) description = descMatch[1].trim().replace(/^["']|["']$/g, "");
          }
          agents.push({ name, description });
        }
      } catch {
        /* agents directory missing */
      }
      const mcpServers: Array<{ name: string; detail?: string }> = [];
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(agentDir, "mcp.json"), "utf8")) as unknown;
        if (raw && typeof raw === "object" && !Array.isArray(raw)) {
          const servers = (raw as Record<string, unknown>).mcpServers;
          if (servers && typeof servers === "object" && !Array.isArray(servers)) {
            for (const [name, cfg] of Object.entries(servers as Record<string, unknown>)) {
              let detail = "";
              if (cfg && typeof cfg === "object" && !Array.isArray(cfg)) {
                const rec = cfg as Record<string, unknown>;
                if (typeof rec.url === "string") detail = rec.url;
                else if (typeof rec.command === "string") detail = rec.command;
              }
              mcpServers.push({ name, detail });
            }
          }
        }
      } catch {
        /* mcp.json missing or invalid */
      }
      return ok({ agents, mcpServers, skillsDir: path.join(agentDir, "skills"), agentsDir: path.join(agentDir, "agents") });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:agent-subdir:open", async (_event, kind: "skills" | "agents") => {
    try {
      if (kind !== "skills" && kind !== "agents") return fail("unsupported subdirectory");
      store.ensureDirs();
      const dir = path.join(store.agentDir, kind);
      fs.mkdirSync(dir, { recursive: true });
      const error = await shell.openPath(dir);
      return error ? fail(error) : ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:capture-screen", async () => {
    try {
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 1920, height: 1080 },
      });
      const primary = sources.find((s) => s.name.toLowerCase().includes("screen 1")) ?? sources[0];
      if (!primary) return fail("没有可用的屏幕");
      const png = primary.thumbnail.toPNG();
      return ok({ name: "屏幕截图.png", mimeType: "image/png", data: png.toString("base64") });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:files:pick", async () => {
    try {
      const options: Electron.OpenDialogOptions = {
        title: "添加文件",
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

  ipcMain.handle("pibuddy:kernel:ensure", async (_event, workspace: string) => {
    try {
      await ensureKernel(workspace);
      return ok({ workspace: path.resolve(workspace) });
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:kernel:command", async (_event, workspace: string, command: Record<string, unknown>) => {
    try {
      const kernel = currentKernel(workspace);
      const timeoutMs = command.type === "get_available_models" ? 120_000 : 90_000;
      const data = await kernel.send(command, timeoutMs);
      return ok(data ?? null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:kernel:ui-response", (_event, workspace: string, response: Record<string, unknown>) => {
    try {
      currentKernel(workspace).respondUi(response);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:kernel:dispose", (_event, workspace?: string) => {
    disposeKernel(workspace);
    return ok(null);
  });

  ipcMain.handle("pibuddy:open-path", async (_event, target: string) => {
    try {
      const resolved = path.resolve(String(target ?? ""));
      let stat: fs.Stats;
      try {
        stat = fs.statSync(resolved);
      } catch {
        return fail("路径不存在");
      }
      if (!stat.isDirectory()) {
        const ext = path.extname(resolved).toLowerCase();
        if (!SAFE_OPEN_EXTENSIONS[ext]) {
          return fail("出于安全考虑，只能打开目录或常见文档/图片文件");
        }
      }
      const error = await shell.openPath(resolved);
      return error ? fail(error) : ok(null);
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:window-control", (event, action: "minimize" | "toggle-maximize" | "close" | "quit") => {
    if (action === "quit") {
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

  ipcMain.handle("pibuddy:edit-command", (event, action: EditCommand) => {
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

  ipcMain.handle("pibuddy:updates:check", async () => {
    const currentVersion = app.getVersion();
    const url = "https://api.github.com/repos/Jayvinz/PiBuddy/releases/latest";
    const headers = { Accept: "application/vnd.github+json", "User-Agent": `PiBuddy/${currentVersion}` };
    const request = async (direct: boolean): Promise<UpdateCheckResult> => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      try {
        const response = direct
          ? await fetch(url, { headers, signal: controller.signal })
          : await net.fetch(url, { headers, signal: controller.signal });
        if (response.status === 404) {
          return { currentVersion, updateAvailable: false, checkedAt: Date.now() };
        }
        if (!response.ok) throw new Error(`更新服务返回 ${response.status}`);
        const data = (await response.json()) as { tag_name?: unknown; html_url?: unknown };
        const latestVersion = typeof data.tag_name === "string" ? data.tag_name.replace(/^v/i, "") : "";
        if (!latestVersion) {
          return { currentVersion, updateAvailable: false, checkedAt: Date.now() };
        }
        return {
          currentVersion,
          latestVersion,
          updateAvailable: compareVersions(latestVersion, currentVersion) > 0,
          url: typeof data.html_url === "string" ? data.html_url : undefined,
          checkedAt: Date.now(),
        };
      } catch (err) {
        if (err instanceof Error && err.name === "AbortError") throw new Error("检查更新超时");
        throw err;
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      return ok(await request(false));
    } catch (proxyError) {
      try {
        return ok(await request(true));
      } catch (directError) {
        return fail(
          directError instanceof Error
            ? directError.message
            : proxyError instanceof Error
              ? proxyError.message
              : String(directError),
        );
      }
    }
  });

  ipcMain.handle("pibuddy:diagnostics", async () => {
    try {
      return ok(await collectDiagnostics());
    } catch (err) {
      return fail(err);
    }
  });

  ipcMain.handle("pibuddy:resource-monitor", () => ok(collectResourceSnapshot()));

  ipcMain.handle("pibuddy:clipboard:write", (_event, text: string) => {
    clipboard.writeText(String(text ?? ""));
    return ok(null);
  });

  ipcMain.handle("pibuddy:open-external", async (_event, url: string) => {
    try {
      if (!/^https?:\/\//.test(url)) return fail("only http(s) links are allowed");
      await shell.openExternal(url);
      return ok(null);
    } catch (err) {
      return fail(err);
    }
  });
}

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1445,
    height: 803,
    minWidth: 1024,
    minHeight: 660,
    show: false,
    backgroundColor: "#ffffff",
    title: "PiBuddy",
    titleBarStyle: "hidden",
    titleBarOverlay: { color: "#f7f7f7", symbolColor: "#1f2a22", height: 30 },
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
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

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(entryFile);
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    store = new SettingsStore(APP_PATHS.userDataDir, APP_PATHS.defaultWorkspace);
    store.writeOmpConfig();
    fs.mkdirSync(APP_PATHS.logsDir, { recursive: true });
    fs.mkdirSync(APP_PATHS.worktreesDir, { recursive: true });
    fs.mkdirSync(APP_PATHS.workspaceRoot, { recursive: true });
    // Only the managed default workspace is auto-created; user-picked workspaces are assumed to exist.
    const defaultWorkspace = store.get().defaultWorkspace;
    if (defaultWorkspace && path.resolve(defaultWorkspace) === path.resolve(APP_PATHS.defaultWorkspace)) {
      fs.mkdirSync(APP_PATHS.defaultWorkspace, { recursive: true });
    }
    statusStore = new SessionStatusStore(store.userDataDir);
    registerIpc();
    createWindow();

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on("window-all-closed", () => {
    disposeKernel();
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => disposeKernel());
}
