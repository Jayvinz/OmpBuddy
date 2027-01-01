import { spawn } from "node:child_process";
import * as path from "node:path";
import { buildKernelEnv, type KernelPaths } from "./kernel";
import { detachedProcessOption, killProcessTree } from "../process-tree";

export interface ProviderCatalogProvider {
  id: string;
  name: string;
  connectedName?: string;
  group: "recommended" | "api-key" | "oauth" | "local" | "gateway" | "cloud" | "other";
  envVars: string[];
  loginKinds: string[];
  apiKeyFormat?: string;
  available: boolean;
  showInLoginList: boolean;
  disabled?: string;
  allowsMissingApiKey?: boolean;
  allowUnauthenticated?: boolean;
  local: boolean;
  defaultModel?: string;
  baseUrl?: string;
  baseUrlEnv?: string;
  logo?: string;
  loginGroup?: { title: string; label: string; order: number };
  authUrl?: string;
  instructions?: string;
  validateUrl?: string;
}

export interface ProviderCatalog {
  generatedAt: string;
  providers: ProviderCatalogProvider[];
  endpointTypes: Array<{ id: string; kind: string; aliases: string[] }>;
  providerApis: string[];
  modelApis: string[];
  discoveryTypes: Array<{ type: string; options: string[] }>;
  modelKinds: string[];
  thinkingModes: string[];
  thinkingEfforts: string[];
  modelTokenizers: string[];
  compatKeys: string[];
  degraded?: boolean;
}

export interface ProviderCatalogOptions {
  cwd: string;
  ompRoot: string;
  agentDir: string;
  env?: Record<string, string>;
  paths: KernelPaths;
}

const HELPER = path.join(__dirname, "providers-helper.js");
let cached: ProviderCatalog | null = null;
let inflight: Promise<ProviderCatalog> | null = null;

function fallbackCatalog(): ProviderCatalog {
  const minimal: ProviderCatalogProvider[] = [
    { id: "deepseek", name: "DeepSeek", group: "recommended", envVars: ["DEEPSEEK_API_KEY"], loginKinds: ["api-key"], available: true, showInLoginList: true, local: false },
    { id: "anthropic", name: "Anthropic", group: "recommended", envVars: ["ANTHROPIC_API_KEY"], loginKinds: ["oauth-code"], available: true, showInLoginList: true, local: false },
    { id: "openai", name: "OpenAI", group: "recommended", envVars: ["OPENAI_API_KEY"], loginKinds: [], available: true, showInLoginList: true, local: false },
    { id: "openai-codex", name: "OpenAI Codex", group: "recommended", envVars: [], loginKinds: ["oauth-code"], available: true, showInLoginList: true, local: false },
    { id: "google", name: "Google Gemini", group: "recommended", envVars: ["GEMINI_API_KEY"], loginKinds: ["oauth-code"], available: true, showInLoginList: true, local: false },
    { id: "openrouter", name: "OpenRouter", group: "recommended", envVars: ["OPENROUTER_API_KEY"], loginKinds: ["api-key"], available: true, showInLoginList: true, local: false },
    { id: "ollama", name: "Ollama (local)", group: "local", envVars: [], loginKinds: ["api-key"], available: true, showInLoginList: true, local: true, allowUnauthenticated: true, baseUrl: "http://127.0.0.1:11434" },
    { id: "lm-studio", name: "LM Studio (local)", group: "local", envVars: [], loginKinds: [], available: true, showInLoginList: false, local: true, allowUnauthenticated: true, baseUrl: "http://127.0.0.1:1234/v1" },
    { id: "llama.cpp", name: "llama.cpp (local)", group: "local", envVars: [], loginKinds: [], available: true, showInLoginList: false, local: true, allowUnauthenticated: true, baseUrl: "http://127.0.0.1:8080" },
  ];
  return {
    generatedAt: new Date().toISOString(),
    providers: minimal,
    endpointTypes: [],
    providerApis: [
      "openai-completions", "openai-responses", "openai-codex-responses", "azure-openai-responses",
      "anthropic-messages", "bedrock-converse-stream", "google-generative-ai", "google-vertex",
    ],
    modelApis: [
      "openai-completions", "openai-responses", "openai-codex-responses", "azure-openai-responses",
      "anthropic-messages", "bedrock-converse-stream", "google-generative-ai", "google-vertex",
    ],
    discoveryTypes: [
      { type: "ollama", options: ["timeoutMs"] },
      { type: "llama.cpp", options: ["timeoutMs"] },
      { type: "lm-studio", options: ["timeoutMs", "advertisedReasoning"] },
      { type: "openai-models-list", options: ["timeoutMs", "injectV1", "advertisedReasoning"] },
      { type: "proxy", options: ["timeoutMs", "advertisedReasoning"] },
      { type: "litellm", options: ["timeoutMs"] },
      { type: "openrouter", options: ["timeoutMs"] },
      { type: "apple-foundation-models", options: [] },
    ],
    modelKinds: ["chat", "tiny", "image", "tts", "stt", "judge", "embedding", "rerank", "video"],
    thinkingModes: ["effort", "budget", "google-level", "anthropic-adaptive", "anthropic-budget-effort"],
    thinkingEfforts: ["minimal", "low", "medium", "high", "xhigh", "max", "persistent"],
    modelTokenizers: [],
    compatKeys: [],
    degraded: true,
  };
}

function runHelper(options: ProviderCatalogOptions): Promise<ProviderCatalog> {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(options.paths.bun, [HELPER, options.paths.cli], {
        cwd: options.cwd,
        env: buildKernelEnv(options),
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        ...detachedProcessOption,
      });
    } catch (err) {
      reject(err);
      return;
    }
    const finish = (value: { ok: true; catalog: ProviderCatalog } | { ok: false; error: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (value.ok) resolve(value.catalog);
      else reject(new Error(value.error));
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish({ ok: false, error: "providers helper timed out" });
    }, 20_000);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < 8 * 1024 * 1024) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-32 * 1024);
    });
    child.on("error", (err) => finish({ ok: false, error: err.message }));
    child.on("close", () => {
      try {
        const payload = JSON.parse(stdout.trim()) as { ok: boolean; catalog?: ProviderCatalog; error?: string };
        if (payload.ok && payload.catalog) finish({ ok: true, catalog: payload.catalog });
        else finish({ ok: false, error: payload.error || stderr.trim() || "providers helper failed" });
      } catch (err) {
        finish({ ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  });
}

export async function getProviderCatalog(options: ProviderCatalogOptions): Promise<ProviderCatalog> {
  if (cached) return cached;
  if (!inflight) {
    inflight = runHelper(options)
      .then((catalog) => {
        cached = catalog;
        return catalog;
      })
      .catch((err) => {
        const fallback = fallbackCatalog();
        console.warn(`[ompbuddy] 服务商目录 helper 失败，已降级静态目录：${err instanceof Error ? err.message : String(err)}`);
        return fallback;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return await inflight;
}

export function clearProviderCatalogCache(): void {
  cached = null;
}
