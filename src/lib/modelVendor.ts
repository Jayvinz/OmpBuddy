export type ModelVendorIcon =
  | "openai"
  | "anthropic"
  | "deepseek"
  | "gemini"
  | "kimi"
  | "hunyuan"
  | "glm"
  | "minimax"
  | "qwen"
  | "grok"
  | "mistral"
  | "groq"
  | "together"
  | "fireworks"
  | "perplexity"
  | "auto"
  | "fast"
  | "balanced"
  | "primary"
  | "deep"
  | "default"
  | "custom";

export interface ModelVendorInput {
  provider?: string;
  id?: string;
  name?: string;
  custom?: boolean;
}

const TIER_ICONS: Record<string, ModelVendorIcon> = {
  auto: "auto",
  "auto-chat": "auto",
  "default-model": "auto",
  fast: "fast",
  "fast-model": "fast",
  balanced: "balanced",
  "balanced-model": "balanced",
  primary: "primary",
  "primary-model": "primary",
  deep: "deep",
  "deep-model": "deep",
};

// Order matters: vendor keywords are checked before the generic "hy" token.
const KEYWORDS: ReadonlyArray<readonly [string, ModelVendorIcon]> = [
  ["deepseek", "deepseek"],
  ["hunyuan", "hunyuan"],
  ["kimi", "kimi"],
  ["moonshot", "kimi"],
  ["glm", "glm"],
  ["zhipu", "glm"],
  ["minimax", "minimax"],
  ["qwen", "qwen"],
  ["qwq", "qwen"],
  ["claude", "anthropic"],
  ["anthropic", "anthropic"],
  ["gemini", "gemini"],
  ["gpt", "openai"],
  ["openai", "openai"],
  ["grok", "grok"],
  ["xai", "grok"],
  ["mistral", "mistral"],
  ["groq", "groq"],
  ["together", "together"],
  ["fireworks", "fireworks"],
  ["perplexity", "perplexity"],
];

// WorkBuddy matches "hy" as a plain substring, which also catches words like "mythos".
// Keep the Hunyuan shorthand to a token: hy4, hy3, hy-..., or bare "hy".
const HY_PATTERN = /(?:^|[^a-z])hy(?:\d|$|[^a-z])/;

// Provider ids that do not contain a vendor keyword. The rest fall through to matchText(provider).
const PROVIDER_ICONS: Record<string, ModelVendorIcon> = {
  google: "gemini",
  "google-vertex": "gemini",
  "google-antigravity": "gemini",
  "google-ai-ultra": "gemini",
  zai: "glm",
  alibaba: "qwen",
  "alibaba-coding-plan": "qwen",
  "alibaba-token-plan": "qwen",
  tencent: "hunyuan",
};

function matchText(value: string | undefined): ModelVendorIcon | undefined {
  if (!value) return undefined;
  const text = value.trim().toLowerCase();
  if (!text) return undefined;
  const tier = Object.hasOwn(TIER_ICONS, text) ? TIER_ICONS[text] : undefined;
  if (tier) return tier;
  for (const [needle, icon] of KEYWORDS) {
    if (text.includes(needle)) return icon;
  }
  if (HY_PATTERN.test(text)) return "hunyuan";
  return undefined;
}

function matchProvider(provider: string | undefined): ModelVendorIcon | undefined {
  if (!provider) return undefined;
  const text = provider.trim().toLowerCase();
  if (!text) return undefined;
  return (Object.hasOwn(PROVIDER_ICONS, text) ? PROVIDER_ICONS[text] : undefined) ?? matchText(text);
}

export function resolveModelVendor({ provider, id, name, custom }: ModelVendorInput): ModelVendorIcon {
  return matchText(id) ?? matchText(name) ?? matchProvider(provider) ?? (custom ? "custom" : "default");
}
