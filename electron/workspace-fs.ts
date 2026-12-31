import { shell } from "electron";
import * as fs from "node:fs";
import * as path from "node:path";
import { assertRealPathInside, IGNORED_DIR_NAMES, resolveWorkspacePath } from "./workspace-fs-core";
import { t } from "./i18n";

interface WatchEntry {
  watcher: fs.FSWatcher;
  timer?: NodeJS.Timeout;
}

const watchers = new Map<string, WatchEntry>();

function watcherKey(workspace: string): string {
  const resolved = path.resolve(workspace);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export function startWorkspaceWatch(workspace: string, onChange: (workspace: string) => void): boolean {
  const resolved = path.resolve(workspace);
  const key = watcherKey(resolved);
  if (watchers.has(key)) return true;
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) return false;
  try {
    const entry: WatchEntry = {
      watcher: fs.watch(resolved, { recursive: true }, (_event, filename) => {
        if (filename && String(filename).split(/[\\/]/).some((part) => IGNORED_DIR_NAMES[part])) return;
        clearTimeout(entry.timer);
        entry.timer = setTimeout(() => {
          entry.timer = undefined;
          onChange(resolved);
        }, 250);
      }),
    };
    entry.watcher.on("error", () => {
      stopWorkspaceWatch(resolved);
    });
    watchers.set(key, entry);
    return true;
  } catch {
    return false;
  }
}

export function stopWorkspaceWatch(workspace: string): void {
  const key = watcherKey(workspace);
  const entry = watchers.get(key);
  if (!entry) return;
  clearTimeout(entry.timer);
  entry.watcher.close();
  watchers.delete(key);
}

export function stopAllWorkspaceWatches(): void {
  for (const entry of watchers.values()) {
    clearTimeout(entry.timer);
    entry.watcher.close();
  }
  watchers.clear();
}

export async function revealWorkspaceItem(workspace: string, rel: string): Promise<void> {
  const root = path.resolve(workspace);
  const target = resolveWorkspacePath(root, rel);
  assertRealPathInside(root, target);
  if (!fs.existsSync(target)) throw new Error(t("文件不存在"));
  shell.showItemInFolder(target);
}
