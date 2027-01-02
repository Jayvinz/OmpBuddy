import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { promisify } from "node:util";
import { t } from "./i18n";
import { cloneDestination, sanitizeCloneError } from "./git-clone";

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 20_000;
const GIT_FETCH_TIMEOUT_MS = 120_000;
const GIT_CLEANUP_TIMEOUT_MS = 60_000;
const GIT_MAX_BUFFER = 8 * 1024 * 1024;
const TASK_BRANCH_PREFIX = "workbuddy/";
const DAY_MS = 86_400_000;

export interface GitBranchInfo {
  name: string;
  ref: string;
  type: "local" | "remote";
  isCurrent?: boolean;
  inWorktree?: boolean;
}

export interface GitInfo {
  isGit: boolean;
  repoRoot?: string;
  currentBranch?: string;
  branches: GitBranchInfo[];
  worktreeCount?: number;
}

export interface GitDirtyFile {
  path: string;
  status: string;
  staged: boolean;
  untracked: boolean;
}

export interface GitDirtyInfo {
  isGit: boolean;
  currentBranch?: string;
  files: GitDirtyFile[];
}

export type GitDirtyAction =
  | { policy: "abort" }
  | { policy: "stash" }
  | { policy: "discard" }
  | { policy: "commit"; files: string[]; message: string };

export interface WorktreeCreateResult {
  repoCwd: string;
  worktreePath: string;
  taskBranch: string;
  baseBranch: string;
  baseRef: string;
}

export interface WorktreeCleanupCriteria {
  mode: "days" | "all";
  olderThanDays?: number;
}

export interface WorktreeCleanupEntry {
  path: string;
  branch?: string;
  modifiedAt?: number;
  exists: boolean;
  removable: boolean;
  skipReason?: "in-use" | "locked" | "missing" | "uncommitted" | "unpushed" | "unknown" | "recent";
}

export interface WorktreeCleanupPreview {
  repoCwd: string;
  entries: WorktreeCleanupEntry[];
  removableCount: number;
}

export interface WorktreeCleanupResultEntry {
  path: string;
  branch?: string;
  outcome: "success" | "failed" | "skipped";
  worktreeRemoved: boolean;
  branchRemoved: boolean;
  error?: string;
  skipReason?: WorktreeCleanupEntry["skipReason"];
}

export interface WorktreeCleanupResult {
  entries: WorktreeCleanupResultEntry[];
  cleanedPaths: string[];
}

interface LinkedWorktree {
  path: string;
  branchRef?: string;
  locked: boolean;
  prunable: boolean;
}

class GitNotFoundError extends Error {}

interface GitExecError extends Error {
  code?: number | string;
  stderr?: string;
  stdout?: string;
  killed?: boolean;
  signal?: string;
}

function normalizeFsPath(value: string): string {
  const normalized = path.resolve(value).replace(/\\/g, "/").replace(/\/+$/, "");
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
}

function isPathInside(root: string, target: string): boolean {
  const rel = path.relative(normalizeFsPath(root), normalizeFsPath(target));
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

async function runGit(cwd: string, args: string[], timeout = GIT_TIMEOUT_MS): Promise<string> {
  try {
    const { stdout } = await execFileAsync("git", args, {
      cwd,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0", LC_ALL: "C" },
      timeout,
      windowsHide: true,
      maxBuffer: GIT_MAX_BUFFER,
    });
    return String(stdout ?? "");
  } catch (err) {
    const e = err as GitExecError;
    if (e.code === "ENOENT") throw new GitNotFoundError(t("未检测到 Git，请先安装 Git 并加入 PATH"));
    if (e.killed || e.signal === "SIGTERM") throw new Error(t("Git 命令执行超时"));
    const stderr = String(e.stderr ?? "").trim();
    const stdout = String(e.stdout ?? "").trim();
    throw new Error(stderr || stdout || e.message || t("Git 命令执行失败"));
  }
}

export async function cloneGitRepo(
  url: string,
  baseDir: string,
  name: string,
  timeoutMs = 600_000,
): Promise<{ folder: string }> {
  const base = path.resolve(baseDir);
  try {
    fs.mkdirSync(base, { recursive: true });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new Error(t("无法创建工作区目录：{message}", { message }));
  }
  let target: string;
  try {
    target = cloneDestination(base, name);
  } catch {
    throw new Error(t("无效的目标目录"));
  }
  if (fs.existsSync(target)) throw new Error(t("目标目录已存在"));
  try {
    await runGit(base, ["clone", "--progress", "--", url, target], timeoutMs);
  } catch (err) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch {
      /* cleanup is best-effort; keep the original clone error */
    }
    if (err instanceof GitNotFoundError) throw err;
    const raw = err instanceof Error ? err.message : String(err);
    const summary = sanitizeCloneError(raw, url);
    throw new Error(summary || t("Git 克隆失败"));
  }
  return { folder: target };
}

async function repoRootOf(workspace: string): Promise<string | null> {
  if (!workspace || !fs.existsSync(workspace)) return null;
  try {
    const top = (await runGit(workspace, ["rev-parse", "--show-toplevel"])).trim();
    return top ? path.resolve(top) : null;
  } catch (err) {
    if (err instanceof GitNotFoundError) throw err;
    return null;
  }
}

async function currentBranchOf(repoRoot: string): Promise<string | undefined> {
  try {
    const name = (await runGit(repoRoot, ["symbolic-ref", "--quiet", "--short", "HEAD"])).trim();
    return name || undefined;
  } catch {
    return undefined;
  }
}

async function listLinkedWorktrees(repoRoot: string): Promise<LinkedWorktree[]> {
  let output = "";
  try {
    output = await runGit(repoRoot, ["worktree", "list", "--porcelain"]);
  } catch {
    return [];
  }
  const entries: LinkedWorktree[] = [];
  let current: LinkedWorktree | null = null;
  const flush = () => {
    if (current && normalizeFsPath(current.path) !== normalizeFsPath(repoRoot)) entries.push(current);
    current = null;
  };
  for (const line of output.split("\n")) {
    if (!line.trim()) {
      flush();
      continue;
    }
    if (line.startsWith("worktree ")) {
      flush();
      current = { path: path.resolve(line.slice("worktree ".length).trim()), locked: false, prunable: false };
    } else if (current && line.startsWith("branch ")) {
      current.branchRef = line.slice("branch ".length).trim();
    } else if (current && (line === "locked" || line.startsWith("locked "))) {
      current.locked = true;
    } else if (current && (line === "prunable" || line.startsWith("prunable "))) {
      current.prunable = true;
    }
  }
  flush();
  return entries;
}

function worktreeBranchName(ref: string | undefined): string | undefined {
  return ref?.startsWith("refs/heads/") ? ref.slice("refs/heads/".length) : undefined;
}

function isTaskWorktree(entry: LinkedWorktree, worktreeRoot?: string): boolean {
  if (!entry.branchRef?.startsWith(`refs/heads/${TASK_BRANCH_PREFIX}`)) return false;
  return !worktreeRoot || isPathInside(worktreeRoot, entry.path);
}

/** Read repository branch state for the branch selector and Worktree toggle. */
export async function getGitInfo(workspace: string, worktreeRoot?: string): Promise<GitInfo> {
  const cwd = path.resolve(workspace);
  const repoRoot = await repoRootOf(cwd);
  if (!repoRoot) return { isGit: false, branches: [] };

  const [currentBranch, linked, localOut, remoteOut] = await Promise.all([
    currentBranchOf(repoRoot),
    listLinkedWorktrees(repoRoot),
    runGit(repoRoot, ["for-each-ref", "--format=%(refname:short)%00%(refname)%00%(HEAD)", "refs/heads"]).catch(() => ""),
    runGit(repoRoot, [
      "for-each-ref",
      "--format=%(refname:short)%00%(refname)%00%(symref)",
      "refs/remotes",
    ]).catch(() => ""),
  ]);
  const linkedRefs = new Set(linked.map((entry) => entry.branchRef).filter((ref): ref is string => !!ref));
  const worktreeCount = linked.filter((entry) => isTaskWorktree(entry, worktreeRoot)).length;

  const branches: GitBranchInfo[] = [];
  for (const line of localOut.split("\n")) {
    if (!line.trim()) continue;
    const [name, ref, head] = line.trim().split("\0");
    if (!name || !ref) continue;
    branches.push({
      name,
      ref,
      type: "local",
      isCurrent: head === "*" || name === currentBranch,
      inWorktree: linkedRefs.has(ref),
    });
  }
  for (const line of remoteOut.split("\n")) {
    if (!line.trim()) continue;
    const [name, ref, symref] = line.trim().split("\0");
    if (!name || !ref || symref || ref.endsWith("/HEAD") || name.endsWith("/HEAD")) continue;
    branches.push({ name, ref, type: "remote" });
  }
  return { isGit: true, repoRoot, currentBranch, branches, worktreeCount };
}

/** Fetch remotes and return the refreshed branch list. */
export async function fetchGitInfo(workspace: string, worktreeRoot?: string): Promise<GitInfo> {
  const cwd = path.resolve(workspace);
  const repoRoot = await repoRootOf(cwd);
  if (!repoRoot) throw new Error(t("当前分组不是 Git 仓库"));
  await runGit(repoRoot, ["fetch", "--all", "--prune"], GIT_FETCH_TIMEOUT_MS);
  return getGitInfo(cwd, worktreeRoot);
}

export async function getGitDirtyInfo(workspace: string): Promise<GitDirtyInfo> {
  const cwd = path.resolve(workspace);
  const repoRoot = await repoRootOf(cwd);
  if (!repoRoot) return { isGit: false, files: [] };
  const [currentBranch, statusOut] = await Promise.all([
    currentBranchOf(repoRoot),
    runGit(repoRoot, ["status", "--porcelain=v1", "-z"]).catch(() => ""),
  ]);
  const files: GitDirtyFile[] = [];
  const parts = statusOut.split("\0");
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (!entry) continue;
    const xy = entry.slice(0, 2);
    const filePath = entry.slice(3);
    if (!filePath) continue;
    if (xy[0] === "R" || xy[0] === "C") i += 1;
    const untracked = xy === "??";
    files.push({
      path: filePath,
      status: xy.trim() || xy,
      staged: !untracked && xy[0] !== " ",
      untracked,
    });
  }
  return { isGit: true, currentBranch, files };
}

/** Switch branch, optionally resolving a dirty working tree via commit/stash/discard. */
export async function checkoutGitBranch(
  workspace: string,
  rawName: string,
  rawType: "local" | "remote",
  action: GitDirtyAction = { policy: "abort" },
  worktreeRoot?: string,
): Promise<GitInfo> {
  const cwd = path.resolve(workspace);
  const name = String(rawName ?? "").trim();
  if (!name || name.startsWith("-") || /\s/.test(name)) throw new Error(t("无效的分支名称"));
  const info = await getGitInfo(cwd, worktreeRoot);
  if (!info.isGit || !info.repoRoot) throw new Error(t("当前分组不是 Git 仓库"));
  const repoRoot = info.repoRoot;

  let localName = name;
  if (rawType === "remote") {
    const slash = name.indexOf("/");
    if (slash <= 0 || slash === name.length - 1) throw new Error(t("无效的远程分支"));
    localName = name.slice(slash + 1);
    if (!info.branches.some((b) => b.type === "remote" && b.name === name)) throw new Error(t("远程分支不存在"));
    if (info.branches.some((b) => b.type === "local" && b.name === localName)) {
      throw new Error(t("本地已存在同名分支 {localName}，请直接选择本地分支", { localName: localName }));
    }
  } else {
    if (!info.branches.some((b) => b.type === "local" && b.name === name)) throw new Error(t("分支不存在"));
    if (name === info.currentBranch) return info;
  }

  const dirty = await getGitDirtyInfo(cwd);
  if (dirty.files.length > 0) {
    if (action.policy === "abort") {
      throw new Error(t("当前工作区存在未提交改动，请先提交或暂存后再切换分支"));
    }
    if (action.policy === "commit") {
      const dirtyPaths = new Set(dirty.files.map((file) => file.path));
      const selected = Array.from(
        new Set(action.files.map((file) => String(file ?? "").trim())),
      ).filter((file) => file && dirtyPaths.has(file));
      if (selected.length === 0) throw new Error(t("请选择要提交的文件"));
      const message = String(action.message ?? "").trim();
      if (!message) throw new Error(t("请输入提交信息"));
      try {
        await runGit(repoRoot, ["add", "-A", "--", ...selected], GIT_CLEANUP_TIMEOUT_MS);
        await runGit(repoRoot, ["commit", "-m", message, "--", ...selected], GIT_CLEANUP_TIMEOUT_MS);
      } catch (err) {
        const messageText = err instanceof Error ? err.message : String(err);
        if (/Please tell me who you are|unable to auto-detect email|empty ident name/i.test(messageText)) {
          throw new Error(t("未配置 Git 提交身份，请先设置 user.name 和 user.email，或选择“暂存”后重试"));
        }
        throw err;
      }
      const remaining = await getGitDirtyInfo(cwd);
      if (remaining.files.length > 0) throw new Error(t("仍有未提交改动，请全部勾选提交后再切换分支"));
    } else if (action.policy === "stash") {
      await runGit(
        repoRoot,
        ["stash", "push", "--include-untracked", "-m", `OmpBuddy stash before switching to ${localName}`],
        GIT_CLEANUP_TIMEOUT_MS,
      );
    } else if (action.policy === "discard") {
      await runGit(repoRoot, ["reset", "--hard", "HEAD"], GIT_CLEANUP_TIMEOUT_MS);
      await runGit(repoRoot, ["clean", "-fd"], GIT_CLEANUP_TIMEOUT_MS);
    }
  }

  if (rawType === "remote") {
    await runGit(repoRoot, ["checkout", "-b", localName, "--track", name], GIT_CLEANUP_TIMEOUT_MS);
  } else {
    await runGit(repoRoot, ["checkout", name], GIT_CLEANUP_TIMEOUT_MS);
  }
  return getGitInfo(cwd, worktreeRoot);
}

/** Create a branch from `baseRef` (default: current HEAD); optionally check it out. */
export async function createGitBranch(
  workspace: string,
  rawName: string,
  baseRef?: string,
  checkout = true,
  worktreeRoot?: string,
): Promise<GitInfo> {
  const cwd = path.resolve(workspace);
  const name = String(rawName ?? "").trim();
  if (!name || name.startsWith("-") || /\s/.test(name)) throw new Error(t("无效的分支名称"));
  try {
    await runGit(cwd, ["check-ref-format", "--branch", name]);
  } catch {
    throw new Error(t("无效的分支名称"));
  }
  const info = await getGitInfo(cwd, worktreeRoot);
  if (!info.isGit || !info.repoRoot) throw new Error(t("当前分组不是 Git 仓库"));
  if (info.branches.some((b) => b.type === "local" && b.name === name)) {
    throw new Error(t("本地已存在同名分支 {localName}，请直接选择本地分支", { localName: name }));
  }
  const base = String(baseRef ?? "").trim();
  if (!checkout || base) {
    try {
      await runGit(info.repoRoot, ["rev-parse", "--verify", "--quiet", `${base || "HEAD"}^{commit}`]);
    } catch {
      throw new Error(t("无法创建分支：仓库还没有提交或基础分支不存在"));
    }
  }
  const args = checkout
    ? base
      ? ["checkout", "-b", name, base]
      : ["checkout", "-b", name]
    : base
      ? ["branch", name, base]
      : ["branch", name];
  await runGit(info.repoRoot, args, GIT_CLEANUP_TIMEOUT_MS);
  return getGitInfo(cwd, worktreeRoot);
}

function slugifyBranch(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "worktree"
  );
}

function workspaceFolderName(repoRoot: string): string {
  return (
    path
      .basename(repoRoot.replace(/[/\\]+$/, ""))
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "_")
      .trim() || "workspace"
  );
}

/** Create an isolated git worktree + task branch under worktreeRoot. */
export async function createWorktree(
  workspace: string,
  rawBaseRef: string,
  worktreeRoot: string,
): Promise<WorktreeCreateResult> {
  const cwd = path.resolve(workspace);
  const repoRoot = await repoRootOf(cwd);
  if (!repoRoot) throw new Error(t("当前分组不是 Git 仓库，无法创建 Worktree"));
  const baseRef = String(rawBaseRef ?? "").trim();
  if (!/^(?:HEAD|refs\/(?:heads|remotes)\/[^\s]+)$/.test(baseRef)) throw new Error(t("无效的基础分支"));
  const withoutRef = baseRef.replace(/^refs\/(?:heads|remotes)\//, "");
  const baseDisplay = baseRef.startsWith("refs/remotes/") ? withoutRef.slice(withoutRef.indexOf("/") + 1) : withoutRef;
  if (baseDisplay.startsWith(TASK_BRANCH_PREFIX)) throw new Error(t("不能使用 Worktree 任务分支作为基础分支"));
  try {
    await runGit(repoRoot, ["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`]);
  } catch {
    throw new Error(t("基础分支不存在或不可用"));
  }

  const uid = randomUUID().replace(/-/g, "").slice(0, 8);
  const slug = slugifyBranch(baseDisplay);
  const taskBranch = `${TASK_BRANCH_PREFIX}${slug}-${uid}`;
  const worktreePath = path.join(worktreeRoot, workspaceFolderName(repoRoot), `${slug}-${uid}`);
  await fsp.mkdir(path.dirname(worktreePath), { recursive: true });

  try {
    await runGit(
      repoRoot,
      ["worktree", "add", "--no-track", "-b", taskBranch, worktreePath, baseRef],
      GIT_CLEANUP_TIMEOUT_MS,
    );
  } catch (err) {
    await runGit(repoRoot, ["worktree", "remove", "--force", worktreePath]).catch(() => undefined);
    await fsp.rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
    await runGit(repoRoot, ["worktree", "prune"]).catch(() => undefined);
    const branchExists = await runGit(repoRoot, ["rev-parse", "--verify", "--quiet", `refs/heads/${taskBranch}`])
      .then(() => true)
      .catch(() => false);
    if (branchExists) await runGit(repoRoot, ["branch", "-D", taskBranch]).catch(() => undefined);
    throw err;
  }

  return { repoCwd: repoRoot, worktreePath, taskBranch, baseBranch: baseDisplay, baseRef };
}

/** Roll back a worktree created in this same new-task flow when later session setup fails. */
export async function removeCreatedWorktree(
  workspace: string,
  rawWorktreePath: string,
  rawBranch: string,
  worktreeRoot: string,
): Promise<void> {
  const repoRoot = await repoRootOf(path.resolve(workspace));
  if (!repoRoot) throw new Error(t("当前分组不是 Git 仓库"));
  const worktreePath = path.resolve(String(rawWorktreePath ?? ""));
  if (!isPathInside(worktreeRoot, worktreePath)) throw new Error(t("无效的 Worktree 路径"));
  const branch = String(rawBranch ?? "").trim();
  if (!branch.startsWith(TASK_BRANCH_PREFIX)) throw new Error(t("无效的 Worktree 分支"));
  await runGit(repoRoot, ["worktree", "remove", "--force", worktreePath], GIT_CLEANUP_TIMEOUT_MS).catch(() => undefined);
  await fsp.rm(worktreePath, { recursive: true, force: true }).catch(() => undefined);
  await runGit(repoRoot, ["worktree", "prune"]).catch(() => undefined);
  await runGit(repoRoot, ["branch", "-D", branch], GIT_CLEANUP_TIMEOUT_MS).catch(() => undefined);
}

function normalizeCleanupCriteria(raw: WorktreeCleanupCriteria): { mode: "days" | "all"; olderThanDays?: number } {
  if (raw?.mode === "all") return { mode: "all" };
  if (raw?.mode === "days") {
    const days = Number(raw.olderThanDays);
    if (!Number.isInteger(days) || days <= 0) throw new Error(t("请输入正整数天数"));
    return { mode: "days", olderThanDays: days };
  }
  throw new Error(t("无效的清理条件"));
}

async function assessWorktree(
  repoRoot: string,
  entry: LinkedWorktree,
  criteria: { mode: "days" | "all"; olderThanDays?: number },
  protectedPaths: Set<string>,
  baseRefByPath: Map<string, string>,
): Promise<WorktreeCleanupEntry> {
  const branch = worktreeBranchName(entry.branchRef);
  const base: WorktreeCleanupEntry = {
    path: path.resolve(entry.path),
    ...(branch ? { branch } : {}),
    exists: fs.existsSync(entry.path),
    removable: false,
  };
  if (!base.exists) return { ...base, skipReason: "missing" };
  let modifiedAt = 0;
  try {
    modifiedAt = (await fsp.stat(entry.path)).mtimeMs;
  } catch {
    return { ...base, skipReason: "unknown" };
  }
  const result = { ...base, modifiedAt };
  if (protectedPaths.has(normalizeFsPath(entry.path))) return { ...result, skipReason: "in-use" };
  if (entry.locked) return { ...result, skipReason: "locked" };
  if (entry.prunable) return { ...result, skipReason: "unknown" };
  if (criteria.mode === "days") {
    const cutoff = Date.now() - (criteria.olderThanDays ?? 0) * DAY_MS;
    if (modifiedAt > cutoff) return { ...result, skipReason: "recent" };
  }
  try {
    const status = await runGit(entry.path, ["status", "--porcelain"]);
    if (status.trim()) return { ...result, skipReason: "uncommitted" };
    const upstream = await runGit(entry.path, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"])
      .then((out) => out.trim())
      .catch(() => "");
    if (upstream) {
      const ahead = Number((await runGit(entry.path, ["rev-list", "--count", "@{u}..HEAD"])).trim() || "0");
      if (ahead > 0) return { ...result, skipReason: "unpushed" };
    } else {
      const remoteContaining = (await runGit(entry.path, ["branch", "-r", "--contains", "HEAD"])).trim();
      if (!remoteContaining) {
        const baseRef = baseRefByPath.get(normalizeFsPath(entry.path));
        let ahead = 0;
        let known = false;
        if (baseRef) {
          known = await runGit(repoRoot, ["rev-parse", "--verify", "--quiet", `${baseRef}^{commit}`])
            .then(() => true)
            .catch(() => false);
          if (known) {
            ahead = Number((await runGit(entry.path, ["rev-list", "--count", `${baseRef}..HEAD`])).trim() || "0");
          }
        }
        if (!known) {
          const notRemote = Number(
            (await runGit(entry.path, ["rev-list", "--count", "HEAD", "--not", "--remotes"]).catch(() => "1")).trim() || "1",
          );
          if (notRemote > 0) return { ...result, skipReason: "unpushed" };
        } else if (ahead > 0) {
          return { ...result, skipReason: "unpushed" };
        }
      }
    }
  } catch {
    return { ...result, skipReason: "unknown" };
  }
  return { ...result, removable: true };
}

export async function previewWorktreeCleanup(
  workspace: string,
  rawCriteria: WorktreeCleanupCriteria,
  worktreeRoot: string,
  protectedPaths: string[] = [],
  baseRefByPath: Map<string, string> = new Map(),
): Promise<WorktreeCleanupPreview> {
  const repoRoot = await repoRootOf(path.resolve(workspace));
  if (!repoRoot) throw new Error(t("当前分组不是 Git 仓库"));
  const criteria = normalizeCleanupCriteria(rawCriteria);
  const protectedSet = new Set(protectedPaths.map(normalizeFsPath));
  const linked = (await listLinkedWorktrees(repoRoot)).filter((entry) => isTaskWorktree(entry, worktreeRoot));
  const entries = await Promise.all(
    linked.map((entry) => assessWorktree(repoRoot, entry, criteria, protectedSet, baseRefByPath)),
  );
  entries.sort((a, b) => (a.modifiedAt ?? 0) - (b.modifiedAt ?? 0) || a.path.localeCompare(b.path));
  return { repoCwd: repoRoot, entries, removableCount: entries.filter((entry) => entry.removable).length };
}

export async function cleanupWorktrees(
  workspace: string,
  rawCriteria: WorktreeCleanupCriteria,
  selectedPaths: string[],
  worktreeRoot: string,
  protectedPaths: string[] = [],
  baseRefByPath: Map<string, string> = new Map(),
): Promise<WorktreeCleanupResult> {
  const preview = await previewWorktreeCleanup(workspace, rawCriteria, worktreeRoot, protectedPaths, baseRefByPath);
  const selected = new Set(selectedPaths.map((item) => normalizeFsPath(path.resolve(String(item ?? "")))));
  const results: WorktreeCleanupResultEntry[] = [];
  const cleanedPaths: string[] = [];
  for (const entry of preview.entries) {
    if (!selected.has(normalizeFsPath(entry.path))) continue;
    const base = {
      path: entry.path,
      ...(entry.branch ? { branch: entry.branch } : {}),
      worktreeRemoved: false,
      branchRemoved: false,
    };
    if (!entry.removable) {
      results.push({ ...base, outcome: "skipped", ...(entry.skipReason ? { skipReason: entry.skipReason } : {}) });
      continue;
    }
    try {
      await runGit(preview.repoCwd, ["worktree", "remove", entry.path], GIT_CLEANUP_TIMEOUT_MS);
    } catch (err) {
      results.push({
        ...base,
        outcome: "failed",
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }
    let branchRemoved = false;
    let branchError: string | undefined;
    if (entry.branch?.startsWith(TASK_BRANCH_PREFIX)) {
      try {
        await runGit(preview.repoCwd, ["branch", "-D", entry.branch], GIT_CLEANUP_TIMEOUT_MS);
        branchRemoved = true;
      } catch (err) {
        branchError = t("分支清理失败：{value}", { value: err instanceof Error ? err.message : String(err) });
      }
    }
    results.push({
      ...base,
      outcome: "success",
      worktreeRemoved: true,
      branchRemoved,
      ...(branchError ? { error: branchError } : {}),
    });
    cleanedPaths.push(entry.path);
  }
  if (cleanedPaths.length > 0) await runGit(preview.repoCwd, ["worktree", "prune"]).catch(() => undefined);
  return { entries: results, cleanedPaths };
}

// ---------------------------------------------------------------------------
// Right-panel file changes: status, numstat, diff and safe write actions.
// Pure Node (no Electron imports) so tests can require this compiled module.
// ---------------------------------------------------------------------------

export type GitChangeStatus =
  | "added"
  | "modified"
  | "deleted"
  | "renamed"
  | "copied"
  | "untracked"
  | "conflicted"
  | "other";

export interface GitChangeFile {
  path: string;
  origPath?: string;
  status: GitChangeStatus;
  statusText: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  additions: number;
  deletions: number;
  binary?: boolean;
}

export interface GitChangesInfo {
  isGit: boolean;
  branch?: string;
  files: GitChangeFile[];
}

export type GitFileDiff =
  | { kind: "diff"; unified: string }
  | { kind: "none" }
  | { kind: "binary" }
  | { kind: "too-large" };

const MAX_DIFF_BYTES = 1_500_000;
const MAX_UNTRACKED_LINES = 20_000;

function statusKind(xy: string): GitChangeStatus {
  if (xy === "??") return "untracked";
  if (xy.includes("U") || xy === "AA" || xy === "DD") return "conflicted";
  const code = xy[0] !== " " ? xy[0] : xy[1];
  switch (code) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
      return "renamed";
    case "C":
      return "copied";
    case "M":
    case "T":
      return "modified";
    default:
      return "other";
  }
}

/** Parse `git status --porcelain=v1 -z` (rename entries carry the original path in the next NUL field). */
export function parsePorcelainStatus(output: string): GitChangeFile[] {
  const parts = output.split("\0");
  const files: GitChangeFile[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const entry = parts[i];
    if (!entry || entry.length < 4) continue;
    const xy = entry.slice(0, 2);
    const filePath = entry.slice(3);
    if (!filePath) continue;
    let origPath: string | undefined;
    if (xy[0] === "R" || xy[0] === "C" || xy[1] === "R" || xy[1] === "C") {
      origPath = parts[i + 1] || undefined;
      i += 1;
    }
    const untracked = xy === "??";
    files.push({
      path: filePath,
      ...(origPath ? { origPath } : {}),
      status: statusKind(xy),
      statusText: xy.trim() || xy,
      staged: !untracked && xy[0] !== " ",
      unstaged: !untracked && xy[1] !== " ",
      untracked,
      additions: 0,
      deletions: 0,
    });
  }
  return files;
}

export interface NumstatEntry {
  path: string;
  additions: number;
  deletions: number;
  binary: boolean;
}

/** Parse `git diff --numstat -z`; rename entries are `add\tdel\t\0old\0new\0`. */
export function parseNumstat(output: string): NumstatEntry[] {
  const parts = output.split("\0");
  const entries: NumstatEntry[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const token = parts[i];
    if (!token) continue;
    const fields = token.split("\t");
    if (fields.length < 3) continue;
    const [rawAdd, rawDel, rawPath] = fields;
    let filePath = rawPath;
    if (!filePath) {
      const oldPath = parts[i + 1] ?? "";
      const newPath = parts[i + 2] ?? "";
      i += 2;
      filePath = newPath || oldPath;
    }
    if (!filePath) continue;
    const binary = rawAdd === "-" || rawDel === "-";
    entries.push({
      path: filePath,
      additions: binary ? 0 : Number.parseInt(rawAdd, 10) || 0,
      deletions: binary ? 0 : Number.parseInt(rawDel, 10) || 0,
      binary,
    });
  }
  return entries;
}

function countUntrackedFile(repoRoot: string, filePath: string): { additions: number; binary: boolean } {
  try {
    const full = path.join(repoRoot, filePath);
    const stat = fs.statSync(full);
    if (!stat.isFile() || stat.size > MAX_DIFF_BYTES) return { additions: 0, binary: stat.size > MAX_DIFF_BYTES };
    const buffer = fs.readFileSync(full);
    if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) return { additions: 0, binary: true };
    const text = buffer.toString("utf8");
    if (text.includes("\uFFFD")) return { additions: 0, binary: true };
    const lines = text.length === 0 ? 0 : text.split(/\r?\n/).length - (text.endsWith("\n") ? 1 : 0);
    return { additions: Math.min(lines, MAX_UNTRACKED_LINES), binary: false };
  } catch {
    return { additions: 0, binary: false };
  }
}

export async function getGitChanges(workspace: string): Promise<GitChangesInfo> {
  const cwd = path.resolve(workspace);
  const repoRoot = await repoRootOf(cwd);
  if (!repoRoot) return { isGit: false, files: [] };
  const [branch, statusOut, worktreeStats, stagedStats] = await Promise.all([
    currentBranchOf(repoRoot),
    runGit(repoRoot, ["status", "--porcelain=v1", "-z"]).catch(() => ""),
    runGit(repoRoot, ["diff", "--numstat", "-z"]).catch(() => ""),
    runGit(repoRoot, ["diff", "--cached", "--numstat", "-z"]).catch(() => ""),
  ]);
  const files = parsePorcelainStatus(statusOut);
  const byPath = new Map<string, NumstatEntry>();
  for (const entry of [...parseNumstat(worktreeStats), ...parseNumstat(stagedStats)]) {
    const existing = byPath.get(entry.path);
    if (existing) {
      existing.additions += entry.additions;
      existing.deletions += entry.deletions;
      existing.binary = existing.binary || entry.binary;
    } else {
      byPath.set(entry.path, { ...entry });
    }
  }
  for (const file of files) {
    const stats = byPath.get(file.path);
    if (stats) {
      file.additions = stats.additions;
      file.deletions = stats.deletions;
      if (stats.binary) file.binary = true;
    } else if (file.untracked) {
      const counted = countUntrackedFile(repoRoot, file.path);
      file.additions = counted.additions;
      if (counted.binary) file.binary = true;
    }
  }
  return { isGit: true, ...(branch ? { branch } : {}), files };
}

async function requireChange(workspace: string, filePath: string): Promise<{ repoRoot: string; file: GitChangeFile }> {
  const cwd = path.resolve(workspace);
  const repoRoot = await repoRootOf(cwd);
  if (!repoRoot) throw new Error(t("当前工作区不是 Git 仓库"));
  const info = await getGitChanges(cwd);
  const file = info.files.find((item) => item.path === filePath);
  if (!file) throw new Error(t("文件已不在变更列表中，请刷新后重试"));
  return { repoRoot, file };
}

function syntheticAddedDiff(filePath: string, content: string): string {
  const lines = content.length === 0 ? [] : content.replace(/\r\n/g, "\n").split("\n");
  if (content.endsWith("\n")) lines.pop();
  const body = lines.map((line) => `+${line}`).join("\n");
  const count = lines.length;
  return [
    `diff --git a/${filePath} b/${filePath}`,
    "new file mode 100644",
    "--- /dev/null",
    `+++ b/${filePath}`,
    `@@ -0,0 +1,${count || 1} @@`,
    ...(count ? [body] : ["+"]),
    "",
  ].join("\n");
}

export async function getGitFileDiff(workspace: string, filePath: string, staged: boolean): Promise<GitFileDiff> {
  const { repoRoot, file } = await requireChange(workspace, filePath);
  if (file.untracked) {
    if (file.binary) return { kind: "binary" };
    try {
      const stat = fs.statSync(path.join(repoRoot, file.path));
      if (stat.size > MAX_DIFF_BYTES) return { kind: "too-large" };
      const buffer = fs.readFileSync(path.join(repoRoot, file.path));
      if (buffer.subarray(0, Math.min(buffer.length, 8192)).includes(0)) return { kind: "binary" };
      const content = buffer.toString("utf8");
      if (content.includes("\uFFFD")) return { kind: "binary" };
      return { kind: "diff", unified: syntheticAddedDiff(file.path, content) };
    } catch {
      return { kind: "none" };
    }
  }
  const args = [
    "--literal-pathspecs",
    "diff",
    "--no-color",
    "--no-ext-diff",
    "--unified=3",
    ...(staged ? ["--cached"] : []),
    "--",
    file.path,
  ];
  let output = "";
  try {
    output = await runGit(repoRoot, args);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (/binary/i.test(message)) return { kind: "binary" };
    throw err;
  }
  if (!output.trim()) return { kind: "none" };
  if (Buffer.byteLength(output, "utf8") > MAX_DIFF_BYTES) return { kind: "too-large" };
  if (/^Binary files .* differ$/m.test(output) || output.includes("GIT binary patch")) return { kind: "binary" };
  return { kind: "diff", unified: output };
}

async function validatePaths(workspace: string, paths: string[]): Promise<string[]> {
  const unique = Array.from(new Set(paths.map((item) => String(item ?? "")).filter(Boolean)));
  if (unique.length === 0) throw new Error(t("未选择文件"));
  const info = await getGitChanges(workspace);
  const known = new Set(info.files.map((file) => file.path));
  const invalid = unique.find((file) => !known.has(file));
  if (invalid) throw new Error(t("文件已不在变更列表中：{invalid}", { invalid: invalid }));
  return unique;
}

export async function stageGitFiles(workspace: string, paths: string[]): Promise<GitChangesInfo> {
  const valid = await validatePaths(workspace, paths);
  const repoRoot = await repoRootOf(path.resolve(workspace));
  if (!repoRoot) throw new Error(t("当前工作区不是 Git 仓库"));
  await runGit(repoRoot, ["--literal-pathspecs", "add", "-A", "--", ...valid]);
  return getGitChanges(workspace);
}

export async function unstageGitFiles(workspace: string, paths: string[]): Promise<GitChangesInfo> {
  const valid = await validatePaths(workspace, paths);
  const repoRoot = await repoRootOf(path.resolve(workspace));
  if (!repoRoot) throw new Error(t("当前工作区不是 Git 仓库"));
  let hasHead = true;
  try {
    await runGit(repoRoot, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    hasHead = false;
  }
  if (hasHead) {
    await runGit(repoRoot, ["--literal-pathspecs", "restore", "--staged", "--", ...valid]);
  } else {
    await runGit(repoRoot, ["--literal-pathspecs", "rm", "--cached", "-r", "--ignore-unmatch", "--", ...valid]);
  }
  return getGitChanges(workspace);
}

export async function discardGitFile(workspace: string, filePath: string): Promise<GitChangesInfo> {
  const { repoRoot, file } = await requireChange(workspace, filePath);
  if (file.untracked) throw new Error(t("未跟踪文件请使用删除"));
  if (!file.unstaged) throw new Error(t("该文件没有未暂存的改动"));
  await runGit(repoRoot, ["--literal-pathspecs", "restore", "--worktree", "--", file.path]);
  return getGitChanges(workspace);
}

export async function restoreGitFile(workspace: string, filePath: string): Promise<GitChangesInfo> {
  const { repoRoot, file } = await requireChange(workspace, filePath);
  if (file.untracked) throw new Error(t("未跟踪文件无法恢复，请删除"));
  let hasHead = true;
  try {
    await runGit(repoRoot, ["rev-parse", "--verify", "HEAD"]);
  } catch {
    hasHead = false;
  }
  if (!hasHead) throw new Error(t("仓库尚无提交，无法恢复到 HEAD"));
  await runGit(repoRoot, ["--literal-pathspecs", "restore", "--source=HEAD", "--staged", "--worktree", "--", file.path]);
  return getGitChanges(workspace);
}

/** Validate an untracked file and return its absolute path for the main process to move to the trash. */
export async function resolveUntrackedForTrash(workspace: string, filePath: string): Promise<string> {
  const { repoRoot, file } = await requireChange(workspace, filePath);
  if (!file.untracked) throw new Error(t("只能删除未跟踪文件"));
  return path.join(repoRoot, file.path);
}

export async function commitGitChanges(workspace: string, paths: string[], message: string): Promise<GitChangesInfo> {
  const text = String(message ?? "").trim();
  if (!text) throw new Error(t("请输入提交信息"));
  const valid = await validatePaths(workspace, paths);
  const repoRoot = await repoRootOf(path.resolve(workspace));
  if (!repoRoot) throw new Error(t("当前工作区不是 Git 仓库"));
  await runGit(repoRoot, ["--literal-pathspecs", "add", "-A", "--", ...valid]);
  try {
    await runGit(repoRoot, ["--literal-pathspecs", "commit", "-m", text, "--", ...valid], GIT_CLEANUP_TIMEOUT_MS);
  } catch (err) {
    const messageText = err instanceof Error ? err.message : String(err);
    if (/Please tell me who you are|unable to auto-detect email|empty ident name/i.test(messageText)) {
      throw new Error(t("未配置 Git 提交身份，请先设置 user.name 和 user.email"));
    }
    throw err;
  }
  return getGitChanges(workspace);
}

export async function pushGitChanges(workspace: string): Promise<string> {
  const repoRoot = await repoRootOf(path.resolve(workspace));
  if (!repoRoot) throw new Error(t("当前工作区不是 Git 仓库"));
  return (await runGit(repoRoot, ["push"], GIT_FETCH_TIMEOUT_MS)).trim();
}
