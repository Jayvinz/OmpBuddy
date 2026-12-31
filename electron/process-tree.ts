import { spawnSync, type ChildProcess } from "node:child_process";

type Killable = Pick<ChildProcess, "pid" | "kill">;

/** Spawn option that puts a POSIX child in its own process group so killProcessTree can target descendants. */
export const detachedProcessOption = process.platform === "win32" ? {} : { detached: true };

/**
 * Terminate a child process and its descendants.
 * POSIX children must be spawned with detachedProcessOption so their pid is also the process-group id.
 */
export function killProcessTree(child: Killable, signal: NodeJS.Signals = "SIGKILL"): void {
  const pid = child.pid;
  if (process.platform === "win32" && pid) {
    try {
      const result = spawnSync("taskkill", ["/pid", String(pid), "/T", "/F"], {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5000,
      });
      if (result.status === 0) return;
    } catch {
      /* fall through to child.kill */
    }
  } else if (pid) {
    try {
      process.kill(-pid, signal);
      return;
    } catch {
      /* not a group leader or already gone: fall through */
    }
  }
  try {
    child.kill(signal);
  } catch {
    /* already gone */
  }
}
