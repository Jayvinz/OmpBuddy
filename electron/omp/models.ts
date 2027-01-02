import { spawn, type ChildProcess } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { buildKernelEnv, type KernelPaths } from "./kernel";
import { runProbeHelper } from "./probe-via-helper";
import { renderModelsYml, type CustomModelConfig, type CustomProvider } from "../store";
import { t } from "../i18n";
import { detachedProcessOption, killProcessTree } from "../process-tree";

export type OmpModelsMode = "list" | "refresh" | "validate" | "test";

export interface OmpModelsRunRequest {
  mode: OmpModelsMode;
  kind?: "chat" | "all";
  providers?: CustomProvider[];
  targetProvider?: string;
  targetModel?: string;
  targetCredentialMode?: "key" | "env" | "command" | "none" | "oauth";
  probeMode?: "auto" | "config" | "endpoint" | "chat";
  /** Explicit validation URL for built-in providers that declare one in the omp auth catalog. */
  probeUrl?: string;
  timeoutMs?: number;
  workspace?: string;
  env?: Record<string, string>;
}

export interface OmpModelRow {
  provider: string;
  id: string;
  selector?: string;
  name?: string;
  contextWindow?: number;
  maxTokens?: number;
  reasoning?: boolean;
  thinking?: string[];
  pricingStatus?: string;
  compat?: Record<string, unknown>;
  input?: string[];
  cost?: Record<string, number>;
  kind?: string;
}

export interface OmpDiscoveryFailure {
  provider: string;
  status: string;
  error: string;
}

export interface ModelDiagnostic {
  severity: "error" | "warning" | "info";
  provider?: string;
  model?: string;
  field?: string;
  entryType?: "provider" | "model" | "modelOverride" | "discovery" | "config";
  code: string;
  message: string;
  raw?: string;
  suggestion?: string;
}

export type OmpModelsErrorKind =
  | "config"
  | "timeout"
  | "spawn"
  | "unknown"
  | "auth"
  | "network"
  | "dns"
  | "tls"
  | "bad-url"
  | "rate-limit"
  | "server"
  | "not-found";

export interface EndpointProbeResult {
  status: "ok" | "unsupported" | "failed" | "skipped";
  latencyMs: number;
  httpStatus?: number;
  errorKind?: OmpModelsErrorKind;
  message?: string;
}

export interface OmpModelsRunResult {
  ok: boolean;
  durationMs: number;
  models: OmpModelRow[];
  warnings: string[];
  discoveryFailures: OmpDiscoveryFailure[];
  diagnostics: ModelDiagnostic[];
  configInvalid: boolean;
  stderr: string;
  probe?: EndpointProbeResult;
  errorKind?: OmpModelsErrorKind;
  message?: string;
}

function baseResult(overrides: Partial<OmpModelsRunResult> & Pick<OmpModelsRunResult, "ok" | "durationMs">): OmpModelsRunResult {
  return {
    models: [],
    warnings: [],
    discoveryFailures: [],
    diagnostics: [],
    configInvalid: false,
    stderr: "",
    ...overrides,
  };
}

export interface OmpModelsOptions {
  cwd: string;
  ompRoot: string;
  agentDir: string;
  env?: Record<string, string>;
  paths: KernelPaths;
  untrusted?: boolean;
}

const ANSI_PATTERN = /\u001b\[[0-9;]*m/g;
const DEFAULT_TIMEOUTS: Record<OmpModelsMode, number> = {
  validate: 20_000,
  test: 30_000,
  list: 30_000,
  refresh: 120_000,
};

function collectSecrets(env: Record<string, string> | undefined, providers: CustomProvider[] | undefined): string[] {
  const secrets = new Set<string>();
  for (const value of Object.values(env ?? {})) {
    if (typeof value === "string" && value.trim().length >= 6) secrets.add(value.trim());
  }
  for (const provider of providers ?? []) {
    const key = provider.apiKey?.trim();
    if (key && key.length >= 6 && !/^!/.test(key) && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) secrets.add(key);
  }
  return [...secrets].sort((a, b) => b.length - a.length);
}

/** Redact configured secrets and common credential shapes from CLI output before it reaches the renderer. */
export function sanitizeModelText(text: string, secrets: string[] = []): string {
  let out = text.replace(ANSI_PATTERN, "");
  for (const secret of secrets) {
    if (secret) out = out.split(secret).join("[REDACTED]");
  }
  return out
    .replace(/(Bearer\s+)[^\s"'<>]+/gi, "$1[REDACTED]")
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "[REDACTED]")
    .replace(/((?:api[_-]?key|token|secret|password)\s*[=:]\s*)[^\s"',;]+/gi, "$1[REDACTED]");
}

function toModelRow(raw: unknown): OmpModelRow | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  if (typeof row.provider !== "string" || typeof row.id !== "string") return null;
  return {
    provider: row.provider,
    id: row.id,
    ...(typeof row.selector === "string" ? { selector: row.selector } : {}),
    ...(typeof row.name === "string" ? { name: row.name } : {}),
    ...(typeof row.contextWindow === "number" ? { contextWindow: row.contextWindow } : {}),
    ...(typeof row.maxTokens === "number" ? { maxTokens: row.maxTokens } : {}),
    ...(typeof row.reasoning === "boolean" ? { reasoning: row.reasoning } : {}),
    ...(Array.isArray(row.thinking) ? { thinking: row.thinking.filter((item): item is string => typeof item === "string") } : {}),
    ...(typeof row.pricingStatus === "string" ? { pricingStatus: row.pricingStatus } : {}),
    ...(row.compat && typeof row.compat === "object" && !Array.isArray(row.compat)
      ? { compat: row.compat as Record<string, unknown> }
      : {}),
    ...(Array.isArray(row.input) ? { input: row.input.filter((item): item is string => typeof item === "string") } : {}),
    ...(row.cost && typeof row.cost === "object" && !Array.isArray(row.cost)
      ? { cost: row.cost as Record<string, number> }
      : {}),
    ...(typeof row.kind === "string" ? { kind: row.kind } : {}),
  };
}

function inferDiagnosticField(message: string): { field?: string; suggestion?: string } {
  const match = /"(baseUrl|apiKey|api|type|discovery|contextWindow|maxContextWindow|maxTokens|cost|thinking|models|modelOverrides|headers|compat|auth|input)"/i.exec(message);
  const field = match?.[1];
  const suggestion = field === "baseUrl"
    ? t("检查服务地址是否正确，OpenAI 兼容接口一般需要以 /v1 结尾")
    : field === "apiKey"
      ? t("填写 API Key，或设置 auth: none / oauth；若引用环境变量请确认变量已定义")
      : field === "api"
        ? t("在服务商或模型级指定受支持的 api 协议")
        : field === "discovery"
          ? t("检查 discovery.type 是否与 provider.type 冲突，并提供 api 或 type")
          : undefined;
  return { field, suggestion };
}

function parseDiagnostics(stderrLines: string[], discoveryFailures: OmpDiscoveryFailure[], configInvalid: boolean): ModelDiagnostic[] {
  const diagnostics: ModelDiagnostic[] = [];
  for (const failure of discoveryFailures) {
    diagnostics.push({
      severity: "warning",
      provider: failure.provider,
      entryType: "discovery",
      code: "DISCOVERY_FAILED",
      message: t("{provider} 模型发现失败（{status}）：{error}", { provider: failure.provider, status: failure.status, error: failure.error }),
      raw: failure.error,
      suggestion: t("检查服务是否运行、Base URL、认证凭据与发现类型是否匹配"),
    });
  }
  for (const rawLine of stderrLines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("Warning:") || /^Warning:\s+/.test(line)) continue;
    if (/model discovery failed/i.test(line)) continue;
    const entry = /^Provider\s+"?([^":,\s]+)"?(?:,\s*model\s+"([^"]+)")?(?:,\s*model override\s+"([^"]+)")?:\s*(.*)$/.exec(line);
    if (entry) {
      const [, provider, model, override, detail] = entry;
      const { field, suggestion } = inferDiagnosticField(detail ?? "");
      diagnostics.push({
        severity: "error",
        provider,
        model: model ?? override,
        field,
        entryType: override ? "modelOverride" : model ? "model" : "provider",
        code: "CONFIG_INVALID",
        message: `${provider ?? ""}${model ? ` / ${model}` : override ? ` / ${override}` : ""}：${detail ?? ""}`,
        raw: line,
        suggestion,
      });
      continue;
    }
    if (configInvalid && /models\.yml|custom providers disabled/i.test(line)) {
      diagnostics.push({
        severity: "error",
        entryType: "config",
        code: "CONFIG_INVALID",
        message: line,
        raw: line,
      });
    }
  }
  return diagnostics;
}

/** Parse `omp models --json` stdout + stderr into structured rows, warnings, discovery failures, and diagnostics. */
export function parseOmpModelsOutput(
  stdout: string,
  stderr: string,
  secrets: string[] = [],
): Pick<OmpModelsRunResult, "models" | "warnings" | "discoveryFailures" | "diagnostics" | "configInvalid" | "stderr"> {
  let models: OmpModelRow[] = [];
  const lines = stdout
    .replace(ANSI_PATTERN, "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index]!;
    if (!line.startsWith("{")) continue;
    try {
      const parsed = JSON.parse(line) as { models?: unknown };
      if (Array.isArray(parsed.models)) {
        models = parsed.models.map(toModelRow).filter((row): row is OmpModelRow => !!row);
        break;
      }
    } catch {
      /* try the previous JSON-looking line */
    }
  }

  const warnings: string[] = [];
  const discoveryFailures: OmpDiscoveryFailure[] = [];
  const stderrLines = sanitizeModelText(stderr, secrets)
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ""));
  let lastWarningIndex = -1;
  for (const rawLine of stderrLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const discovery = /^Warning:\s+(.+?)\s+model discovery failed\s+\(([^)]+)\):\s*(.*)$/.exec(trimmed);
    if (discovery) {
      discoveryFailures.push({ provider: discovery[1], status: discovery[2], error: discovery[3] });
      lastWarningIndex = -1;
      continue;
    }
    if (trimmed.startsWith("Warning:")) {
      warnings.push(trimmed.replace(/^Warning:\s*/, ""));
      lastWarningIndex = warnings.length - 1;
      continue;
    }
    if (lastWarningIndex >= 0) {
      warnings[lastWarningIndex] = `${warnings[lastWarningIndex]}\n${trimmed}`;
    }
  }
  const configInvalid = warnings.some((warning) => /models\.yml validation failed|custom providers disabled/i.test(warning));
  const safeStderr = sanitizeModelText(stderr, secrets).trim().slice(-4000);
  const diagnostics = parseDiagnostics(stderrLines, discoveryFailures, configInvalid);
  return { models, warnings, discoveryFailures, diagnostics, configInvalid, stderr: safeStderr };
}

/** Startup errors that mean the freshly written models.yml/config.yml was rejected. */
export function isModelConfigStartupFailure(message: string): boolean {
  return /models\.yml|config\.ya?ml|ConfigError|models-config|validateDeclaredModelsRoute|validateProviderFields|validateEndpointType/i.test(
    message,
  );
}

/** Settings/models rollback restores settings.json + models.yml; config.yml failures are not fixed by it. */
export function isRollbackableModelConfigFailure(message: string): boolean {
  return /models\.yml|models-config|validateDeclaredModelsRoute|validateProviderFields|validateEndpointType/i.test(message);
}

/** Resolve a provider apiKey the same way omp's resolveConfigValue does for env-name values. */
export function resolveProbeApiKey(
  apiKey: string | undefined,
  auth: string | undefined,
  env: Record<string, string | undefined>,
  credentialMode?: string,
): { key?: string; skipped?: boolean; missingEnv?: string } {
  if (auth === "none") return {};
  const value = apiKey?.trim();
  if (!value) return {};
  if (value.startsWith("!")) return { skipped: true };
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(value)) {
    if (credentialMode === "env") {
      const fromEnv = env[value];
      if (fromEnv && fromEnv.trim()) return { key: fromEnv.trim() };
      return { missingEnv: value };
    }
    if (credentialMode === "key") return { key: value };
    const fromEnv = env[value];
    if (fromEnv && fromEnv.trim()) return { key: fromEnv.trim() };
    return { key: value };
  }
  return { key: value };
}

function probeUrlFor(baseUrl: string, api: string): URL {
  const trimmed = baseUrl.replace(/\/+$/, "");
  let url: string;
  if (api === "anthropic-messages") url = /\/v1$/.test(trimmed) ? `${trimmed}/models` : `${trimmed}/v1/models`;
  else if (api === "google-generative-ai") url = /\/v1beta$/.test(trimmed) ? `${trimmed}/models` : `${trimmed}/v1beta/models`;
  else url = `${trimmed}/models`;
  return new URL(url);
}

function networkErrorCode(err: unknown): string {
  const cause = err instanceof Error && "cause" in err ? err.cause : undefined;
  if (cause instanceof Error && "cause" in cause) {
    const inner = cause.cause;
    if (inner && typeof inner === "object" && "code" in inner && typeof inner.code === "string") return inner.code;
  }
  if (cause instanceof AggregateError && cause.errors.length > 0) {
    const first: unknown = cause.errors[0];
    if (first && typeof first === "object" && "code" in first && typeof first.code === "string") return first.code;
  }
  if (cause && typeof cause === "object" && "code" in cause && typeof cause.code === "string") return cause.code;
  return "";
}

function probeErrorDetail(err: unknown): string {
  const base = err instanceof Error ? err.message : String(err);
  const code = networkErrorCode(err);
  if (code && !base.includes(code)) return t("{base}（{code}）", { base: base, code: code });
  const cause = err instanceof Error && "cause" in err ? err.cause : undefined;
  if (cause instanceof Error && cause.message && !base.includes(cause.message)) return t("{base}：{message}", { base: base, message: cause.message });
  return base;
}

function probeErrorKind(err: unknown): OmpModelsErrorKind {
  if (err instanceof Error && err.name === "AbortError") return "timeout";
  const text = `${networkErrorCode(err)} ${err instanceof Error ? err.message : String(err)}`;
  if (/abort|timeout|ETIMEDOUT/i.test(text)) return "timeout";
  if (/ENOTFOUND|EAI_AGAIN/i.test(text)) return "dns";
  if (/CERT|ERR_TLS|self.signed/i.test(text)) return "tls";
  if (/ECONNREFUSED|ECONNRESET|EHOSTUNREACH|ENETUNREACH/i.test(text)) return "network";
  return "unknown";
}

/** Lightweight GET /models check used only for providers without native discovery. */
export async function probeProviderEndpoint(
  provider: CustomProvider,
  env: Record<string, string | undefined>,
  timeoutMs = 12_000,
  fetchImpl: typeof fetch = fetch,
  credentialMode?: string,
  probeUrl?: string,
): Promise<EndpointProbeResult> {
  const startedAt = Date.now();
  const baseUrl = provider.baseUrl?.trim() ?? "";
  if (!probeUrl && !baseUrl) {
    return { status: "failed", latencyMs: 0, errorKind: "bad-url", message: t("连接测试需要 Base URL") };
  }
  const api = provider.api || "openai-completions";
  let url: URL;
  try {
    url = probeUrl ? new URL(probeUrl) : probeUrlFor(baseUrl, api);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("unsupported protocol");
  } catch {
    return { status: "failed", latencyMs: 0, errorKind: "bad-url", message: t("Base URL 格式不正确：{baseUrl}", { baseUrl: probeUrl || baseUrl }) };
  }
  const resolved = resolveProbeApiKey(provider.apiKey, provider.auth, env, credentialMode);
  if (resolved.skipped) {
    return {
      status: "skipped",
      latencyMs: 0,
      message: t("命令型凭据（!command）不会在测试连接中执行，仅完成了配置校验"),
    };
  }
  if (resolved.missingEnv) {
    return {
      status: "failed",
      latencyMs: 0,
      errorKind: "auth",
      message: t("环境变量 {missingEnv} 未设置或为空", { missingEnv: resolved.missingEnv }),
    };
  }
  const headers: Record<string, string> = { ...(provider.headers ?? {}) };
  if (resolved.key) {
    if (api === "anthropic-messages") {
      headers["x-api-key"] = resolved.key;
      headers["anthropic-version"] ??= "2023-06-01";
    } else if (api === "google-generative-ai") {
      headers["x-goog-api-key"] = resolved.key;
    } else {
      headers.Authorization = `Bearer ${resolved.key}`;
    }
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  try {
    const response = await fetchImpl(url.toString(), { method: "GET", headers, signal: controller.signal });
    const latencyMs = Date.now() - startedAt;
    if (response.status === 404 || response.status === 405) {
      return {
        status: "unsupported",
        latencyMs,
        httpStatus: response.status,
        message: t("接口可达，但未提供 /models（HTTP {status}），无法验证 Key", { status: response.status }),
      };
    }
    if (response.ok) return { status: "ok", latencyMs, httpStatus: response.status };
    const errorKind: OmpModelsErrorKind =
      response.status === 401 || response.status === 403
        ? "auth"
        : response.status === 429
          ? "rate-limit"
          : response.status >= 500
            ? "server"
            : "unknown";
    const message =
      errorKind === "auth"
        ? t("API Key 无效或无权限（HTTP {status}）", { status: response.status })
        : errorKind === "rate-limit"
          ? t("请求过于频繁（HTTP {status}）", { status: response.status })
          : errorKind === "server"
            ? t("模型服务异常（HTTP {status}）", { status: response.status })
            : t("接口返回 HTTP {status}", { status: response.status });
    return { status: "failed", latencyMs, httpStatus: response.status, errorKind, message };
  } catch (err) {
    const errorKind = probeErrorKind(err);
    const detail = probeErrorDetail(err);
    return {
      status: "failed",
      latencyMs: Date.now() - startedAt,
      errorKind,
      message:
        errorKind === "timeout"
          ? t("连接超时（{value}s）", { value: Math.round(Math.max(1000, timeoutMs) / 1000) })
          : errorKind === "network"
            ? t("无法连接到服务（{detail}）", { detail: detail })
            : t("连接失败：{detail}", { detail: detail }),
    };
  } finally {
    clearTimeout(timer);
  }
}

function capValidateDiscoveryTimeout(providers: CustomProvider[]): CustomProvider[] {
  return providers.map((provider) =>
    provider.discovery
      ? { ...provider, discovery: { ...provider.discovery, timeoutMs: Math.min(provider.discovery.timeoutMs ?? 1500, 1500) } }
      : provider,
  );
}

interface CliRunResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  spawnError?: string;
}

async function runCli(
  args: string[],
  options: { cwd: string; env: NodeJS.ProcessEnv; bun: string; timeoutMs: number },
): Promise<CliRunResult> {
  return await new Promise<CliRunResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let child: ChildProcess;
    try {
      child = spawn(options.bun, args, {
        cwd: options.cwd,
        env: options.env,
        stdio: ["ignore", "pipe", "pipe"],
        windowsHide: true,
        ...detachedProcessOption,
      });
    } catch (err) {
      resolve({
        code: null,
        stdout: "",
        stderr: "",
        timedOut: false,
        spawnError: err instanceof Error ? err.message : String(err),
      });
      return;
    }
    const finish = (value: { code: number | null; timedOut: boolean; spawnError?: string }) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ ...value, stdout, stderr });
    };
    const timer = setTimeout(() => {
      killProcessTree(child);
      finish({ code: null, timedOut: true });
    }, options.timeoutMs);
    child.stdout?.setEncoding("utf8");
    child.stdout?.on("data", (chunk: string) => {
      if (stdout.length < 16 * 1024 * 1024) stdout += chunk;
    });
    child.stderr?.setEncoding("utf8");
    child.stderr?.on("data", (chunk: string) => {
      stderr = (stderr + chunk).slice(-256 * 1024);
    });
    child.on("error", (err) => finish({ code: null, timedOut: false, spawnError: err.message }));
    child.on("close", (code) => finish({ code, timedOut: false }));
  });
}

/**
 * Run the native `omp models` CLI in OmpBuddy's isolated omp environment. `validate`/`test` write the
 * candidate models.yml into a throwaway agent dir so the real profile is untouched; `list`/`refresh`
 * use the live profile and its models.db cache.
 */
export async function runOmpModels(options: OmpModelsOptions, request: OmpModelsRunRequest): Promise<OmpModelsRunResult> {
  const startedAt = Date.now();
  const mode = request.mode;
  if ((mode === "validate" || mode === "test") && request.providers && request.providers.length === 0) {
    return baseResult({ ok: true, durationMs: 0 });
  }
  const timeoutMs = request.timeoutMs && request.timeoutMs > 0 ? request.timeoutMs : DEFAULT_TIMEOUTS[mode];
  const secrets = collectSecrets(options.env, request.providers);
  let tempRoot: string | undefined;
  let ompRoot = options.ompRoot;
  let agentDir = options.agentDir;

  if ((mode === "validate" || mode === "test") && request.providers) {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ompbuddy-models-"));
    ompRoot = path.join(tempRoot, "omp");
    agentDir = path.join(ompRoot, "agent");
    fs.mkdirSync(agentDir, { recursive: true });
    const providers =
      mode === "validate" ? capValidateDiscoveryTimeout(request.providers) : request.providers;
    fs.writeFileSync(path.join(agentDir, "models.yml"), renderModelsYml({ providers }), "utf8");
  }

  const env = buildKernelEnv({ ompRoot, agentDir, env: options.env });
  if (options.untrusted) env.OMP_UNTRUSTED_PROJECT = "1";
  const args = [options.paths.cli, "models"];
  if (mode === "refresh") args.push("refresh");
  args.push("--json");
  if (request.kind === "all") args.push("--kind", "all");

  try {
    const run = await runCli(args, {
      cwd: options.untrusted ? agentDir : options.cwd,
      env,
      bun: options.paths.bun,
      timeoutMs,
    });
    const durationMs = Date.now() - startedAt;
    if (run.timedOut) {
      return baseResult({
        ok: false,
        durationMs,
        errorKind: "timeout",
        diagnostics: [{ severity: "error", code: "TIMEOUT", message: t("omp models {mode} 超时（{value}s）", { mode: mode, value: Math.round(timeoutMs / 1000) }) }],
        message: t("omp models {mode} 超时（{value}s）", { mode: mode, value: Math.round(timeoutMs / 1000) }),
      });
    }
    if (run.spawnError) {
      return baseResult({
        ok: false,
        durationMs,
        errorKind: "spawn",
        diagnostics: [{ severity: "error", code: "UNREACHABLE", message: t("无法启动 omp models：{spawnError}", { spawnError: run.spawnError }) }],
        message: t("无法启动 omp models：{spawnError}", { spawnError: run.spawnError }),
      });
    }
    const parsed = parseOmpModelsOutput(run.stdout, run.stderr, secrets);
    if (run.code !== 0 && parsed.models.length === 0) {
      return {
        ok: false,
        durationMs,
        ...parsed,
        errorKind: parsed.configInvalid ? "config" : "unknown",
        message: parsed.stderr || parsed.warnings.join("\n") || t("omp models 退出码 {value}", { value: run.code ?? "null" }),
      };
    }
    let models = parsed.models;
    if (mode === "validate" || mode === "test") {
      if (request.targetProvider) models = models.filter((model) => model.provider === request.targetProvider);
      else if (request.providers) {
        const ids = new Set(request.providers.map((provider) => provider.id));
        models = models.filter((model) => ids.has(model.provider));
      }
    }
    if (mode === "test" && request.targetProvider && request.providers) {
      const target = request.providers.find((provider) => provider.id === request.targetProvider);
      if (target && !target.discovery) {
        const probeTimeout = Math.min(timeoutMs, 12_000);
        const probeEnv = env as Record<string, string | undefined>;
        const probe = await runProbeHelper<EndpointProbeResult>(
          {
            kind: "endpoint",
            provider: target,
            env: probeEnv,
            timeoutMs: probeTimeout,
            credentialMode: request.targetCredentialMode,
            probeUrl: request.probeUrl,
          },
          { bun: options.paths.bun, cli: options.paths.cli, env: probeEnv, timeoutMs: probeTimeout },
        ) ?? await probeProviderEndpoint(
          target,
          probeEnv,
          probeTimeout,
          fetch,
          request.targetCredentialMode,
          request.probeUrl,
        );
        const warningText = probe.message ? sanitizeModelText(probe.message, secrets) : undefined;
        if (probe.status === "failed" || probe.status === "unsupported") {
          const code = probe.status === "unsupported" ? "UNSUPPORTED_PROBE"
            : probe.errorKind === "auth" ? "UNAUTHORIZED"
            : probe.errorKind === "bad-url" ? "INVALID_CONFIG"
              : probe.errorKind === "rate-limit" ? "RATE_LIMITED"
                : probe.errorKind === "timeout" ? "TIMEOUT"
                  : probe.errorKind === "network" || probe.errorKind === "dns" || probe.errorKind === "tls" ? "UNREACHABLE"
                    : "REQUEST_REJECTED";
          return {
            ok: false,
            durationMs: Date.now() - startedAt,
            ...parsed,
            models,
            diagnostics: [
              ...parsed.diagnostics,
              { severity: "error", provider: target.id, entryType: "provider", code, message: warningText || t("连接测试失败"), raw: warningText },
            ],
            probe: { ...probe, message: warningText },
            errorKind: probe.errorKind ?? "unknown",
            message: warningText,
          };
        }
        return {
          ok: true,
          durationMs: Date.now() - startedAt,
          ...parsed,
          models,
          probe: { ...probe, message: warningText },
        };
      }
    }
    return { ok: true, durationMs, ...parsed, models };
  } finally {
    if (tempRoot) {
      try {
        fs.rmSync(tempRoot, { recursive: true, force: true });
      } catch {
        /* best-effort temp cleanup */
      }
    }
  }
}

export interface ChatProbeResult {
  ok: boolean;
  status: "ok" | "failed" | "skipped" | "unsupported";
  httpStatus?: number;
  latencyMs: number;
  errorKind?: OmpModelsErrorKind;
  code?: string;
  message: string;
  fallback?: boolean;
}

const CHAT_PROBE_APIS = new Set([
  "openai-completions",
  "openai-responses",
  "anthropic-messages",
  "google-generative-ai",
]);

/**
 * One minimal, possibly billable chat request. Only HTTP status and JSON response shape are
 * inspected; the response body is never returned or stored.
 */
export async function probeChatModel(
  provider: CustomProvider,
  model: CustomModelConfig,
  modelId: string,
  env: Record<string, string | undefined>,
  timeoutMs = 15_000,
  fetchImpl: typeof fetch = fetch,
): Promise<ChatProbeResult> {
  const api = model.api || provider.api || "openai-completions";
  if (!CHAT_PROBE_APIS.has(api)) {
    return {
      ok: false,
      status: "unsupported",
      latencyMs: 0,
      code: "UNSUPPORTED_PROBE",
      message: t("协议 {api} 不支持模型级请求，已回退端点探测", { api: api }),
      fallback: true,
    };
  }
  const baseUrl = (model.baseUrl || provider.baseUrl || "").trim().replace(/\/+$/, "");
  if (!baseUrl) {
    return { ok: false, status: "failed", latencyMs: 0, code: "INVALID_CONFIG", message: t("连接测试需要 Base URL") };
  }
  const resolved = resolveProbeApiKey(provider.apiKey, provider.auth, env, provider.credentialMode);
  if (resolved.skipped) {
    return { ok: false, status: "skipped", latencyMs: 0, code: "SKIPPED", message: t("命令型凭据不会在测试连接中执行") };
  }
  if (resolved.missingEnv) {
    return { ok: false, status: "failed", latencyMs: 0, errorKind: "auth", code: "ENV_MISSING", message: t("环境变量 {missingEnv} 未设置或为空", { missingEnv: resolved.missingEnv }) };
  }
  let url: string;
  let body: Record<string, unknown>;
  const headers: Record<string, string> = { "Content-Type": "application/json", ...(provider.headers ?? {}) };
  if (api === "openai-completions") {
    url = `${baseUrl}/chat/completions`;
    body = { model: modelId, messages: [{ role: "user", content: "hi" }], max_tokens: 1, stream: false };
    if (resolved.key) headers.Authorization = `Bearer ${resolved.key}`;
  } else if (api === "openai-responses") {
    url = `${baseUrl}/responses`;
    body = { model: modelId, input: "hi", max_output_tokens: 1, stream: false };
    if (resolved.key) headers.Authorization = `Bearer ${resolved.key}`;
  } else if (api === "anthropic-messages") {
    url = /\/v1$/.test(baseUrl) ? `${baseUrl}/messages` : `${baseUrl}/v1/messages`;
    body = { model: modelId, max_tokens: 1, messages: [{ role: "user", content: "hi" }] };
    if (resolved.key) headers["x-api-key"] = resolved.key;
    headers["anthropic-version"] ??= "2023-06-01";
  } else {
    url = `${baseUrl}/v1beta/models/${encodeURIComponent(modelId)}:generateContent`;
    body = { contents: [{ parts: [{ text: "hi" }] }], generationConfig: { maxOutputTokens: 1 } };
    if (resolved.key) headers["x-goog-api-key"] = resolved.key;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Math.max(1000, timeoutMs));
  const startedAt = Date.now();
  try {
    const response = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(body), signal: controller.signal });
    const latencyMs = Date.now() - startedAt;
    if (response.ok) {
      const contentType = response.headers.get("content-type") ?? "";
      const looksJson = contentType.includes("json") || typeof response.json === "function";
      if (!looksJson) {
        return { ok: false, status: "failed", httpStatus: response.status, latencyMs, code: "INVALID_RESPONSE", message: t("响应不是 JSON，可能不是聊天补全接口") };
      }
      return { ok: true, status: "ok", httpStatus: response.status, latencyMs, message: t("模型请求成功（HTTP {status}）", { status: response.status }) };
    }
    const errorKind: OmpModelsErrorKind =
      response.status === 401 || response.status === 403 ? "auth"
        : response.status === 429 ? "rate-limit"
          : response.status >= 500 ? "server" : "unknown";
    const code = errorKind === "auth" ? "UNAUTHORIZED" : errorKind === "rate-limit" ? "RATE_LIMITED" : errorKind === "server" ? "SERVER_ERROR" : "REQUEST_REJECTED";
    return {
      ok: false,
      status: "failed",
      httpStatus: response.status,
      latencyMs,
      errorKind,
      code,
      message: t("模型请求失败（HTTP {status}）", { status: response.status }),
    };
  } catch (err) {
    const latencyMs = Date.now() - startedAt;
    const networkError = err instanceof Error ? err.message : String(err);
    const aborted = /abort|timeout/i.test(networkError);
    return {
      ok: false,
      status: "failed",
      latencyMs,
      errorKind: aborted ? "timeout" : "network",
      code: aborted ? "TIMEOUT" : "UNREACHABLE",
      message: aborted ? t("模型请求超时") : t("无法连接模型服务：{error}", { error: sanitizeModelText(networkError, resolved.key ? [resolved.key] : []) }),
    };
  } finally {
    clearTimeout(timer);
  }
}
