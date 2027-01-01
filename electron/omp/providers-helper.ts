/**
 * Runs under Bun next to the embedded omp sources (compiled to out/<variant>/electron/omp/providers-helper.js).
 * Exposes the vendored catalog's provider/auth metadata to OmpBuddy's renderer without hardcoding provider rosters.
 */
import * as path from "node:path";
import { pathToFileURL } from "node:url";

interface CompiledLoginLike {
  kind: string;
  authUrl?: string;
  instructions?: string;
  validate?: { url?: string };
}

interface CompiledAuthProviderLike {
  id: string;
  name: string;
  connectedName?: string;
  logo?: string;
  env?: { vars: string[] } | { hook: string };
  allowsMissingApiKey?: boolean;
  apiKeyFormat?: string;
  available?: boolean;
  showInLoginList?: boolean;
  disabled?: string;
  loginGroup?: { title: string; label: string; order: number };
  login?: CompiledLoginLike;
}

interface CompiledProviderLike {
  id: string;
  defaultModel?: string;
  envVars?: string[];
  baseUrl?: string;
  baseUrlEnv?: string;
  allowUnauthenticated?: boolean;
}

interface EndpointTypeLike {
  id: string;
  kind: string;
  aliases?: string[];
}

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
}

const LOCAL_PROVIDERS = new Set(["ollama", "llama.cpp", "lm-studio", "apple", "vllm"]);
const GATEWAY_PROVIDERS = new Set([
  "bifrost", "cloudflare-ai-gateway", "kilo", "litellm", "opencode-go", "opencode-zen", "vercel-ai-gateway", "zenmux",
]);
const CLOUD_PROVIDERS = new Set(["amazon-bedrock", "bedrock-mantle", "azure", "google-vertex", "anthropic-foundry"]);
const RECOMMENDED = new Set([
  "deepseek", "anthropic", "openai", "openai-codex", "google", "openrouter", "groq", "mistral", "xai", "kimi-code", "zai", "ollama",
]);
const PROVIDER_APIS = [
  "openai-completions", "openai-responses", "openai-codex-responses", "azure-openai-responses",
  "anthropic-messages", "bedrock-converse-stream", "google-generative-ai", "google-vertex",
  "typesafe", "openrouter-decisions", "openai-decisions", "google-decisions",
  "workers-ai-systemone", "liquid-systemone", "nace-systemone", "ollama-systemone", "subq-systemone", "stencil-systemone",
];
const RUNNER_APIS = [
  "openai-images", "openai-embeddings", "openai-speech", "xai-tts", "xiaomi-tts", "openai-rerank", "voyage-rerank",
];
const MODEL_KINDS = ["chat", "tiny", "image", "tts", "stt", "judge", "embedding", "rerank", "video"];
const THINKING_MODES = ["effort", "budget", "google-level", "anthropic-adaptive", "anthropic-budget-effort"];
const THINKING_EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max", "persistent"];
const MODEL_TOKENIZERS = [
  "claude-v3", "claude-v47", "claude-v5", "claude-v5-sonnet", "qwen3", "deepseek-v3", "kimi-k2", "glm5",
  "qwen2", "minimax", "llama4", "cl100k", "o200k",
];
const DISCOVERY_TYPES: Array<{ type: string; options: string[] }> = [
  { type: "ollama", options: ["timeoutMs"] },
  { type: "llama.cpp", options: ["timeoutMs"] },
  { type: "lm-studio", options: ["timeoutMs", "advertisedReasoning"] },
  { type: "openai-models-list", options: ["timeoutMs", "injectV1", "advertisedReasoning"] },
  { type: "proxy", options: ["timeoutMs", "advertisedReasoning"] },
  { type: "litellm", options: ["timeoutMs"] },
  { type: "openrouter", options: ["timeoutMs"] },
  { type: "apple-foundation-models", options: [] },
];
const COMPAT_KEYS = [
  "maxTokensField", "supportsDeveloperRole", "supportsMultipleSystemMessages", "supportsReasoningEffort",
  "reasoningEffortMap", "supportsUsageInStreaming", "requiresToolResultName", "requiresMistralToolIds",
  "requiresAssistantAfterToolResult", "requiresThinkingAsText", "reasoningContentField",
  "requiresReasoningContentForToolCalls", "allowsSyntheticReasoningContentForToolCalls",
  "requiresAssistantContentForToolCalls", "supportsToolChoice", "supportsForcedToolChoice",
  "disableReasoningOnForcedToolChoice", "disableReasoningOnToolChoice", "disableReasoningWithTools",
  "thinkingFormat", "reasoningDisableMode", "qwenTemplateReasoningEffort", "openRouterRouting",
  "vercelGatewayRouting", "extraBody", "cacheControlFormat", "promptCacheSessionHeader", "sessionHeader",
  "supportsStrictMode", "toolStrictMode", "streamIdleTimeoutMs", "streamMarkupHealingPattern",
  "supportsPromptCacheBreakpoints", "supportsLongPromptCacheRetention", "supportsReasoningParams",
  "supportsReasoningSummary", "encryptedReasoningTrace", "statefulResponses", "alwaysSendMaxTokens",
  "strictResponsesPairing", "supportsImageDetailOriginal", "supportsConfigurationUpdate",
  "supportsSteering", "uncachedInstructions", "stripImageInput", "neutralizeDeepseekSpecialTokens",
  "supportsContextManagement", "supportsNoneToolChoice", "supportsEagerToolInputStreaming",
  "allowAnthropicHeaderOverrides", "requiresToolResultId", "replayUnsignedThinking",
  "bedrockMessagesApi", "requiresThinkingPresence", "promptCacheMode", "promptCacheMinimumTokens",
  "promptCacheMaximumCheckpoints", "supportsThinkingBindingControls", "whenThinking",
];

function groupFor(provider: CompiledAuthProviderLike): ProviderCatalogProvider["group"] {
  if (LOCAL_PROVIDERS.has(provider.id)) return "local";
  if (CLOUD_PROVIDERS.has(provider.id)) return "cloud";
  if (GATEWAY_PROVIDERS.has(provider.id)) return "gateway";
  if (RECOMMENDED.has(provider.id)) return "recommended";
  if (provider.login?.kind === "oauth-code" || provider.login?.kind === "device-code") return "oauth";
  return "api-key";
}

function unique(values: Array<string | undefined> | undefined): string[] {
  return [...new Set((values ?? []).filter((value): value is string => !!value && value.trim().length > 0))];
}

async function main(): Promise<void> {
  const cliPath = process.argv[2];
  if (!cliPath) throw new Error("missing omp cli path");
  const srcDir = path.dirname(path.resolve(cliPath));
  const vendorRoot = path.resolve(srcDir, "../../..");
  const load = async (relative: string): Promise<unknown> =>
    import(pathToFileURL(path.join(vendorRoot, relative)).href);

  const auth = (await load("packages/catalog/src/compat/auth.ts")) as {
    authProviders(): readonly CompiledAuthProviderLike[];
  };
  const catalog = (await load("packages/catalog/src/compat/providers.ts")) as {
    providerEntries(): Readonly<Record<string, CompiledProviderLike>>;
    endpointTypes(): Readonly<Record<string, EndpointTypeLike>>;
    endpointTypeAliases(): Readonly<Record<string, string>>;
  };
  const entries = catalog.providerEntries();
  const byId = new Map<string, ProviderCatalogProvider>();
  for (const raw of auth.authProviders()) {
    const entry = entries[raw.id];
    const authEnv = raw.env && "vars" in raw.env ? raw.env.vars : [];
    const envVars = unique([...authEnv, ...(entry?.envVars ?? [])]);
    const loginKinds = raw.login ? [raw.login.kind] : [];
    const authUrl = raw.login?.authUrl ?? undefined;
    byId.set(raw.id, {
      id: raw.id,
      name: raw.connectedName ?? raw.name,
      ...(raw.connectedName && raw.connectedName !== raw.name ? { connectedName: raw.connectedName } : {}),
      group: groupFor(raw),
      envVars,
      loginKinds,
      ...(raw.apiKeyFormat ? { apiKeyFormat: raw.apiKeyFormat } : {}),
      available: raw.available !== false,
      showInLoginList: raw.showInLoginList !== false,
      ...(raw.disabled ? { disabled: raw.disabled } : {}),
      allowsMissingApiKey: raw.allowsMissingApiKey === true,
      allowUnauthenticated: entry?.allowUnauthenticated === true,
      local: LOCAL_PROVIDERS.has(raw.id),
      ...(entry?.defaultModel ? { defaultModel: entry.defaultModel } : {}),
      ...(entry?.baseUrl ? { baseUrl: entry.baseUrl } : {}),
      ...(entry?.baseUrlEnv ? { baseUrlEnv: entry.baseUrlEnv } : {}),
      ...(raw.logo ? { logo: raw.logo } : {}),
      ...(raw.loginGroup ? { loginGroup: raw.loginGroup } : {}),
      ...(authUrl ? { authUrl } : {}),
      ...(raw.login?.instructions ? { instructions: raw.login.instructions } : {}),
      ...(raw.login?.validate?.url ? { validateUrl: raw.login.validate.url } : {}),
    });
  }
  for (const [id, entry] of Object.entries(entries)) {
    if (byId.has(id)) continue;
    byId.set(id, {
      id,
      name: id,
      group: groupFor({ id, name: id }),
      envVars: unique(entry.envVars),
      loginKinds: [],
      available: true,
      showInLoginList: false,
      allowsMissingApiKey: false,
      allowUnauthenticated: entry.allowUnauthenticated === true,
      local: LOCAL_PROVIDERS.has(id),
      ...(entry.defaultModel ? { defaultModel: entry.defaultModel } : {}),
      ...(entry.baseUrl ? { baseUrl: entry.baseUrl } : {}),
      ...(entry.baseUrlEnv ? { baseUrlEnv: entry.baseUrlEnv } : {}),
    });
  }
  const endpointTypes = Object.entries(catalog.endpointTypes()).map(([id, value]) => ({
    id,
    kind: value.kind,
    aliases: Object.entries(catalog.endpointTypeAliases())
      .filter(([, target]) => target === id)
      .map(([alias]) => alias),
  }));
  const catalogOutput: ProviderCatalog = {
    generatedAt: new Date().toISOString(),
    providers: [...byId.values()].sort((a, b) => a.name.localeCompare(b.name)),
    endpointTypes,
    providerApis: PROVIDER_APIS,
    modelApis: [...PROVIDER_APIS, ...RUNNER_APIS],
    discoveryTypes: DISCOVERY_TYPES,
    modelKinds: MODEL_KINDS,
    thinkingModes: THINKING_MODES,
    thinkingEfforts: THINKING_EFFORTS,
    modelTokenizers: MODEL_TOKENIZERS,
    compatKeys: COMPAT_KEYS,
  };
  process.stdout.write(`${JSON.stringify({ ok: true, catalog: catalogOutput })}\n`);
}

main().catch((err) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stdout.write(`${JSON.stringify({ ok: false, error: message })}\n`);
  process.exitCode = 1;
});
