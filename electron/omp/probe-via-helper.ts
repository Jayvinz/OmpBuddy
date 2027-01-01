/**
 * Runs the short-lived Bun probe helper so endpoint/model probes inherit omp's proxy configuration.
 * Returns null when the helper is unavailable so callers can fall back to the main-process fetch.
 */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import type { CustomModelConfig, CustomProvider } from "../store";

export interface ProbeHelperRequest {
  kind: "endpoint" | "chat";
  provider: CustomProvider;
  model?: CustomModelConfig;
  modelId?: string;
  env: Record<string, string | undefined>;
  timeoutMs: number;
  credentialMode?: string;
  probeUrl?: string;
}

export interface ProbeHelperOptions {
  bun: string;
  cli: string;
  env: Record<string, string | undefined>;
  timeoutMs?: number;
}

function helperPath(): string | null {
  const candidate = path.join(__dirname, "probe-helper.js");
  return fs.existsSync(candidate) ? candidate : null;
}

export async function runProbeHelper<T>(payload: ProbeHelperRequest, options: ProbeHelperOptions): Promise<T | null> {
  const helper = helperPath();
  if (!helper || !options.bun || !options.cli) return null;
  return await new Promise<T | null>((resolve) => {
    let child;
    try {
      child = spawn(options.bun, [helper, options.cli], {
        env: { ...process.env, ...options.env } as NodeJS.ProcessEnv,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
      });
    } catch {
      resolve(null);
      return;
    }
    let stdout = "";
    let stderr = "";
    let done = false;
    const finish = (value: T | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const timer = setTimeout(() => {
      child.kill();
      finish(null);
    }, Math.max(5000, (options.timeoutMs ?? payload.timeoutMs ?? 15_000) + 5000));
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < 64 * 1024) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-2000);
    });
    child.on("error", () => finish(null));
    child.on("close", () => {
      if (done) return;
      const line = stdout.trim().split(/\r?\n/).pop() ?? "";
      try {
        const parsed = JSON.parse(line) as T;
        if (parsed && typeof parsed === "object" && "status" in parsed) {
          finish(parsed);
          return;
        }
      } catch {
        /* fall back to main-process fetch */
      }
      if (stderr.trim()) console.warn(`[ompbuddy] probe helper failed: ${stderr.trim().slice(0, 300)}`);
      finish(null);
    });
    child.stdin?.on("error", () => {
      /* Helper exited early; the close handler decides whether to fall back. */
    });
    child.stdin.end(JSON.stringify(payload));
  });
}
