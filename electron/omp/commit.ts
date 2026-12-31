import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildKernelEnv } from "./kernel";
import type { PluginsOptions } from "./plugins";
import { t } from "../i18n";

const COMMIT_TIMEOUT_MS = 120_000;

export interface CommitSuggestionRunResult {
  raw: string;
  stderr: string;
  exitCode: number | null;
}

function killProcessTree(child: ChildProcess): void {
  if (child.pid && process.platform === "win32") {
    spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  } else {
    child.kill("SIGKILL");
  }
}

/**
 * Run `omp commit --dry-run --no-changelog` as a read-only suggestion.
 * shortcut: the native VCS stages unstaged changes into the real index when the index is empty,
 * so snapshot/restore the index around the run; concurrent staging while generating is not preserved.
 */
export function runCommitSuggestion(options: PluginsOptions): Promise<CommitSuggestionRunResult> {
  return new Promise((resolve, reject) => {
    const probe = spawnSync("git", ["rev-parse", "--git-path", "index"], {
      cwd: options.cwd,
      encoding: "utf8",
      windowsHide: true,
    });
    if (probe.status !== 0) {
      reject(new Error(probe.stderr.trim() || t("当前工作区不是 Git 仓库")));
      return;
    }
    const indexRel = probe.stdout.trim();
    const indexFile = path.isAbsolute(indexRel) ? indexRel : path.resolve(options.cwd, indexRel);
    const indexLock = `${indexFile}.lock`;
    const backupFile = path.join(
      os.tmpdir(),
      `pibuddy-commit-index-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    );
    const hadIndex = fs.existsSync(indexFile);
    try {
      if (hadIndex) fs.copyFileSync(indexFile, backupFile);
    } catch (err) {
      reject(new Error(t("无法备份暂存区：{value}", { value: err instanceof Error ? err.message : String(err) })));
      return;
    }
    const restore = () => {
      try {
        if (hadIndex) fs.copyFileSync(backupFile, indexFile);
        else fs.rmSync(indexFile, { force: true });
        fs.rmSync(backupFile, { force: true });
        if (fs.existsSync(indexLock) && !fs.existsSync(backupFile)) fs.rmSync(indexLock, { force: true });
      } catch {
        // best effort restore
      }
    };

    let child: ChildProcess;
    try {
      child = spawn(options.paths.bun, [options.paths.cli, "commit", "--dry-run", "--no-changelog"], {
        cwd: options.cwd,
        env: buildKernelEnv({ ompRoot: options.ompRoot, agentDir: options.agentDir, env: options.env }),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch (err) {
      restore();
      reject(new Error(t("无法启动 omp commit：{value}", { value: err instanceof Error ? err.message : String(err) })));
      return;
    }

    let raw = "";
    let stderr = "";
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      restore();
      fn();
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(() => reject(new Error(t("生成提交建议超时（120s）"))));
    }, COMMIT_TIMEOUT_MS);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (raw.length < 4 * 1024 * 1024) raw += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-64 * 1024);
    });
    child.on("error", (err) => finish(() => reject(new Error(t("无法启动 omp commit：{message}", { message: err.message })))));
    child.on("close", (code) => {
      finish(() => resolve({ raw, stderr, exitCode: code }));
    });
  });
}
