import * as fsp from "node:fs/promises";
import * as path from "node:path";
import { t } from "./i18n";

const TASK_DIR_PATTERN = /^\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}$/;
const MAX_UNIQUE_ATTEMPTS = 100;

export interface GeneratedTaskDir {
  path: string;
}

/** WorkBuddy-compatible task folder name: YYYY-MM-DD-HH-mm-ss in local time. */
export function formatTaskDirTimestamp(date: Date): string {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  const day = date.getDate();
  const hours = date.getHours();
  const minutes = date.getMinutes();
  const seconds = date.getSeconds();
  return (
    `${year}-${month < 10 ? "0" : ""}${month}-${day < 10 ? "0" : ""}${day}-` +
    `${hours < 10 ? "0" : ""}${hours}-${minutes < 10 ? "0" : ""}${minutes}-${seconds < 10 ? "0" : ""}${seconds}`
  );
}

export function isTaskDirName(name: string): boolean {
  return TASK_DIR_PATTERN.test(name);
}

/** Create a fresh task folder under the default workspace root; collisions advance by one second. */
export async function createTaskDir(root: string, now = new Date()): Promise<GeneratedTaskDir> {
  if (!root.trim() || !path.isAbsolute(root)) throw new Error(t("默认工作区路径必须是绝对路径"));
  const resolvedRoot = path.resolve(root);
  await fsp.mkdir(resolvedRoot, { recursive: true });
  const stat = await fsp.stat(resolvedRoot);
  if (!stat.isDirectory()) throw new Error(t("默认工作区不是目录"));
  for (let attempt = 0; attempt < MAX_UNIQUE_ATTEMPTS; attempt += 1) {
    const candidate = path.join(
      resolvedRoot,
      formatTaskDirTimestamp(new Date(now.getTime() + attempt * 1000)),
    );
    try {
      await fsp.mkdir(candidate);
      return { path: candidate };
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "EEXIST") continue;
      throw err;
    }
  }
  throw new Error(t("无法在默认工作区创建唯一任务文件夹"));
}

/** Rollback helper: only removes an empty timestamp folder directly under the default root. */
export async function discardTaskDir(root: string, target: string): Promise<void> {
  if (!root.trim() || !path.isAbsolute(root)) throw new Error(t("默认工作区路径必须是绝对路径"));
  if (!target.trim() || !path.isAbsolute(target)) throw new Error(t("无效的任务文件夹路径"));
  const resolvedRoot = path.resolve(root);
  const resolvedTarget = path.resolve(target);
  const parent = path.dirname(resolvedTarget);
  const sameParent =
    process.platform === "win32"
      ? parent.toLowerCase() === resolvedRoot.toLowerCase()
      : parent === resolvedRoot;
  if (!sameParent) {
    throw new Error(t("无效的任务文件夹路径"));
  }
  if (!isTaskDirName(path.basename(resolvedTarget))) throw new Error(t("无效的任务文件夹路径"));
  try {
    await fsp.rmdir(resolvedTarget);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTEMPTY" || code === "EEXIST") return;
    throw err;
  }
}
