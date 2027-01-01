import { spawn } from "node:child_process";
import * as path from "node:path";
import { buildKernelEnv, type KernelPaths } from "./kernel";
import { t } from "../i18n";
import { detachedProcessOption, killProcessTree } from "../process-tree";

export interface ImportedModelsYml {
  ok: boolean;
  error?: string;
  providers?: Array<Record<string, unknown>>;
  providerIcons?: Record<string, string>;
  fallbackImageCountBudget?: number | "off";
  unknownKeys: string[];
}

const HELPER = path.join(__dirname, "models-io-helper.js");

export function parseModelsYmlWithOmp(text: string, cli: string, bun: string, env?: Record<string, string>): Promise<ImportedModelsYml> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(bun, [HELPER, cli], {
        cwd: path.dirname(path.dirname(path.dirname(cli))),
        env: buildKernelEnv({ ompRoot: path.dirname(cli), agentDir: path.dirname(cli), env }),
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true,
        ...detachedProcessOption,
      });
    } catch (err) {
      reject(err);
      return;
    }
    const finish = (value: ImportedModelsYml | Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (value instanceof Error) reject(value);
      else resolve(value);
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish(new Error("models.yml helper timed out"));
    }, 20_000);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < 8 * 1024 * 1024) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-32 * 1024);
    });
    child.on("error", (err) => finish(err));
    child.on("close", () => {
      try {
        const payload = JSON.parse(stdout.trim()) as ImportedModelsYml;
        if (payload.error === "__MODELS_YML_NOT_MAPPING__") payload.error = t("models.yml 顶层必须是映射对象");
        finish(payload);
      } catch (err) {
        finish(new Error(stderr.trim() || (err instanceof Error ? err.message : String(err))));
      }
    });
    child.stdin?.on("error", () => {
      /* Helper exited early; the close handler reports the failure. */
    });
    child.stdin?.end(text, "utf8");
  });
}

export type ModelsIoOptions = { paths: KernelPaths; env?: Record<string, string> };
