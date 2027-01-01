/* ==========================================================================
   OmpBuddy · 模型与服务商 v2 · 高保真交互原型（设计稿）
   --------------------------------------------------------------------------
   仅服务 docs/assets/uiux-v2/index.html：不依赖任何外部资源、框架或图标库。
   结构：
     0. 工具函数            1. 内联图标            2. 目录与示例数据
     3. 世界状态 baseWorld  4. 原型状态 S          5. 屏幕 / 状态预设 PRESETS
     6. 渲染（工具栏 → 模拟窗口 → 设置壳 → 各标签页 → 浮层）
     7. 交互（事件委托、流程状态机、保存 / 测试 / 导入 / 登录 / 抽屉 / 确认）
   ========================================================================== */
(function () {
"use strict";

/* ============ 0. helpers ============ */
const $ = (sel, root) => (root || document).querySelector(sel);
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const cx = (...a) => a.filter(Boolean).join(" ");

function fmtK(n) {
  if (n == null || n === "") return "—";
  const v = Number(n);
  if (!isFinite(v)) return "—";
  if (v >= 1000000) {
    const m = v / 1048576;
    return (Math.abs(m - Math.round(m)) < 0.06 ? Math.round(m) : m.toFixed(1)) + "M";
  }
  if (v >= 1000) return Math.round(v / 1000) + "K";
  return String(v);
}
function fmtNum(n) {
  if (n == null || n === "") return "—";
  const v = Number(n);
  return isFinite(v) ? v.toLocaleString("en-US") : "—";
}
function maskValue(v) {
  if (!v) return "已隐藏";
  if (v.length < 8) return "已隐藏";
  const head = v.slice(0, 3);
  const tail = v.slice(-4);
  return head + "••••••••" + tail;
}
/* password input visual masking helper: shows bullet count + tail */
function maskKey(v) {
  if (!v) return "";
  if (v.length <= 4) return "••••";
  return v.slice(0, 3) + "•".repeat(Math.min(14, v.length - 6)) + v.slice(-3);
}

/* ============ 1. inline icons (stroke, 16 grid, lucide-like) ============ */
const IC = {
  search: '<circle cx="7" cy="7" r="4.3"/><path d="m10.2 10.2 3.4 3.4"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  minus: '<path d="M3.2 8h9.6"/>',
  x: '<path d="m4 4 8 8M12 4l-8 8"/>',
  check: '<path d="m3.2 8.6 3 3L12.8 4.6"/>',
  "check-circle": '<circle cx="8" cy="8" r="6.2"/><path d="m5.2 8.2 1.9 1.9 3.7-4"/>',
  "x-circle": '<circle cx="8" cy="8" r="6.2"/><path d="m5.7 5.7 4.6 4.6M10.3 5.7l-4.6 4.6"/>',
  "alert-triangle": '<path d="M8 2.3 14.3 13H1.7z" stroke-linejoin="round"/><path d="M8 6.3v3.2"/><path d="M8 11.5h.01" stroke-width="2"/>',
  "alert-circle": '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.7v3.8"/><path d="M8 11h.01" stroke-width="2"/>',
  info: '<circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4"/><path d="M8 4.8h.01" stroke-width="2"/>',
  loader: '<path d="M8 1.8a6.2 6.2 0 1 0 6.2 6.2"/>',
  eye: '<path d="M1.6 8S4 3.8 8 3.8 14.4 8 14.4 8 12 12.2 8 12.2 1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.9"/>',
  "eye-off": '<path d="M2.2 2.2l11.6 11.6"/><path d="M6.4 4.1A6.2 6.2 0 0 1 8 3.8c4 0 6.4 4.2 6.4 4.2a11.4 11.4 0 0 1-2 2.5M9.9 9.9A2 2 0 0 1 6.1 6.1M4.2 5.2C2.6 6.3 1.6 8 1.6 8s2.4 4.2 6.4 4.2c.8 0 1.6-.2 2.3-.4"/>',
  copy: '<rect x="5.4" y="5.4" width="8.2" height="8.2" rx="1.6"/><path d="M3.4 10.4V3.9c0-.8.6-1.5 1.5-1.5h6.2"/>',
  trash: '<path d="M2.8 4.4h10.4M6.2 4.4V3.1h3.6v1.3M4.2 4.4l.6 8.3c.05.7.6 1.2 1.3 1.2h3.8c.7 0 1.25-.5 1.3-1.2l.6-8.3"/>',
  refresh: '<path d="M13.2 3.4v3.4H9.8"/><path d="M12.9 6.6A5.3 5.3 0 1 0 13.3 8.6"/>',
  more: '<circle cx="3.4" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="8" cy="8" r="1.1" fill="currentColor" stroke="none"/><circle cx="12.6" cy="8" r="1.1" fill="currentColor" stroke="none"/>',
  external: '<path d="M9.2 2.6h4.2v4.2M13.4 2.6 7.6 8.4M11.8 9.4v2.8c0 .6-.5 1.2-1.2 1.2H3.8c-.7 0-1.2-.6-1.2-1.2V5.4c0-.6.5-1.2 1.2-1.2h2.8"/>',
  layers: '<path d="m8 2 6 3.1-6 3.1-6-3.1z" stroke-linejoin="round"/><path d="m2.3 8.2 5.7 2.9 5.7-2.9M2.3 10.8l5.7 2.9 5.7-2.9"/>',
  cube: '<path d="M8 1.9 13.4 5v6L8 14.1 2.6 11V5z" stroke-linejoin="round"/><path d="M2.6 5 8 8.1 13.4 5M8 8.1v6"/>',
  sliders: '<path d="M2.2 5h6M11 5h2.8M2.2 11h2.8M7.8 11h6"/><circle cx="9.6" cy="5" r="1.6"/><circle cx="6.4" cy="11" r="1.6"/>',
  server: '<rect x="2.4" y="2.6" width="11.2" height="4.6" rx="1.3"/><rect x="2.4" y="8.8" width="11.2" height="4.6" rx="1.3"/><path d="M5 4.9h.01M5 11.1h.01" stroke-width="2"/>',
  key: '<circle cx="5.4" cy="10.2" r="2.6"/><path d="m7.3 8.3 5.9-5.9M10.6 5l1.7 1.7M12.3 3.3l1.5 1.5"/>',
  globe: '<circle cx="8" cy="8" r="6.2"/><path d="M1.8 8h12.4M8 1.8c1.7 1.8 2.6 3.9 2.6 6.2s-.9 4.4-2.6 6.2C6.3 12.4 5.4 10.3 5.4 8S6.3 3.6 8 1.8z"/>',
  clock: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.4V8l2.4 1.5"/>',
  folder: '<path d="M2 4.4c0-.7.5-1.2 1.2-1.2h2.9l1.3 1.5h5.4c.7 0 1.2.5 1.2 1.2v6c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2z"/>',
  file: '<path d="M4 1.9h5.1l3.4 3.4v8.8H4z" stroke-linejoin="round"/><path d="M9 1.9v3.5h3.5"/>',
  "file-text": '<path d="M4 1.9h5.1l3.4 3.4v8.8H4z" stroke-linejoin="round"/><path d="M6.2 8h4M6.2 10.4h4"/>',
  terminal: '<path d="m3.2 5.2 2.8 2.8-2.8 2.8M8 10.8h4.8"/>',
  sparkle: '<path d="M8 2.2 9.2 6.4l4.2 1.2-4.2 1.2L8 12.8 6.8 8.8 2.6 7.6l4.2-1.2z" stroke-linejoin="round"/>',
  shield: '<path d="M8 1.9 13 3.6v3.9c0 3-2 5.2-5 6.6-3-1.4-5-3.6-5-6.6V3.6z" stroke-linejoin="round"/>',
  "arrow-left": '<path d="M7 3.4 2.4 8 7 12.6M2.6 8h11"/>',
  "arrow-right": '<path d="M9 3.4 13.6 8 9 12.6M13.4 8h-11"/>',
  "arrow-up": '<path d="M8 12.6V2.8M4.4 6.4 8 2.8l3.6 3.6"/>',
  "chevron-right": '<path d="m6 3.8 4.2 4.2L6 12.2"/>',
  "chevron-down": '<path d="m3.8 6 4.2 4.2L12.2 6"/>',
  "chevron-left": '<path d="M10 3.8 5.8 8l4.2 4.2"/>',
  play: '<path d="M5.2 3.2v9.6L12.6 8z" stroke-linejoin="round"/>',
  message: '<path d="M2.4 3.4h11.2v7.2H8l-3 2.4v-2.4H2.4z" stroke-linejoin="round"/>',
  list: '<path d="M5.6 4.4h8M5.6 8h8M5.6 11.6h8M2.6 4.4h.01M2.6 8h.01M2.6 11.6h.01" stroke-width="1.7"/>',
  "list-checks": '<path d="M2.6 4.6 3.8 5.8 6 3.4M2.6 10l1.2 1.2L6 8.8M8.4 4.8h5M8.4 10.2h5"/>',
  braces: '<path d="M5.6 2.4c-1.4 0-1.8.8-1.8 1.9v1.2c0 .9-.5 1.4-1.3 1.6.8.2 1.3.7 1.3 1.6v1.2c0 1.1.4 1.9 1.8 1.9M10.4 2.4c1.4 0 1.8.8 1.8 1.9v1.2c0 .9.5 1.4 1.3 1.6-.8.2-1.3.7-1.3 1.6v1.2c0 1.1-.4 1.9-1.8 1.9"/>',
  brain: '<path d="M8 3.4c-.5-.9-1.4-1.3-2.4-1.1-1 .2-1.8 1-1.8 2.1-1 .4-1.6 1.3-1.6 2.3 0 .8.4 1.5 1 1.9-.1 1 .5 1.9 1.4 2.3.7.3 1.5.2 2.1-.2.5.5 1 .8 1.3 1M8 3.4c.5-.9 1.4-1.3 2.4-1.1 1 .2 1.8 1 1.8 2.1 1 .4 1.6 1.3 1.6 2.3 0 .8-.4 1.5-1 1.9.1 1-.5 1.9-1.4 2.3-.7.3-1.5.2-2.1-.2-.5.5-1 .8-1.3 1M8 3.4v8.7"/>',
  image: '<rect x="2.2" y="3" width="11.6" height="10" rx="1.8"/><circle cx="5.8" cy="6.4" r="1.1"/><path d="m2.6 11.4 3.3-3 2.6 2.4 1.8-1.6 3.1 2.8"/>',
  wrench: '<path d="M10.4 2.2a3 3 0 0 0-3.6 3.9L2.6 10.3a1.4 1.4 0 0 0 2 2l4.2-4.2a3 3 0 0 0 3.9-3.6l-1.8 1.8-1.9-.4-.4-1.9z" stroke-linejoin="round"/>',
  zap: '<path d="M8.8 1.8 3.4 9h4l-.8 5.2L12.6 7h-4z" stroke-linejoin="round"/>',
  upload: '<path d="M8 10.6V2.6M4.8 5.6 8 2.4l3.2 3.2M2.6 13.2h10.8"/>',
  download: '<path d="M8 2.4v8M4.8 7.4 8 10.6l3.2-3.2M2.6 13.2h10.8"/>',
  archive: '<rect x="2" y="3" width="12" height="3" rx="1"/><path d="M3.2 6v6.2c0 .6.5 1 1 1h7.6c.5 0 1-.4 1-1V6M6.4 8.6h3.2"/>',
  link: '<path d="M6.6 9.4a2.8 2.8 0 0 1 0-4l1.6-1.6a2.8 2.8 0 0 1 4 4l-.8.8M9.4 6.6a2.8 2.8 0 0 1 0 4l-1.6 1.6a2.8 2.8 0 0 1-4-4l.8-.8"/>',
  pause: '<path d="M5.4 3.4v9.2M10.6 3.4v9.2"/>',
  edit: '<path d="M9.6 3.2 12.8 6.4 5.6 13.6H2.4v-3.2z" stroke-linejoin="round"/><path d="m8.4 4.4 3.2 3.2"/>',
  spark: '<path d="M3 13c1.4-3.4 3.4-5.4 6.8-6.8M9 2.4l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" stroke-linejoin="round"/>',
  gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/>',
  command: '<path d="M6 3.4a1.6 1.6 0 1 0-1.6 1.6H11.6A1.6 1.6 0 1 0 10 3.4v9.2a1.6 1.6 0 1 0 1.6-1.6H4.4A1.6 1.6 0 1 0 6 12.6z" stroke-linejoin="round"/>',
  "panel-left": '<rect x="2" y="2.6" width="12" height="10.8" rx="1.8"/><path d="M6.2 2.6v10.8"/>',
  inbox: '<path d="M2.2 8.6 4 3.8h8l1.8 4.8v3.8H2.2z" stroke-linejoin="round"/><path d="M2.4 8.6h3.2l.8 1.6h3.2l.8-1.6h3.2"/>',
  "circle-dot": '<circle cx="8" cy="8" r="6.2"/><circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none"/>'
};
function ic(name, size, extra) {
  const s = size || 14;
  return '<svg class="ic ' + (extra || "") + '" width="' + s + '" height="' + s + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (IC[name] || IC.circle) + "</svg>";
}
IC.circle = '<circle cx="8" cy="8" r="6.2"/>';
IC["chevron-up"] = '<path d="m3.8 10 4.2-4.2L12.2 10"/>';
IC.cpu = '<rect x="4.2" y="4.2" width="7.6" height="7.6" rx="1.6"/><path d="M6.4 1.8v2.4M9.6 1.8v2.4M6.4 11.8v2.4M9.6 11.8v2.4M1.8 6.4h2.4M1.8 9.6h2.4M11.8 6.4h2.4M11.8 9.6h2.4"/>';
IC.restore = '<path d="M3.2 8a4.8 4.8 0 1 1 1.4 3.4M3 11.4V8.2h3.2"/>';

const LOGO_SVG =
  '<svg viewBox="0 0 1024 1024" role="img" aria-label="OmpBuddy">' +
  '<defs><linearGradient id="ob-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B7F68"/><stop offset="1" stop-color="#129A62"/></linearGradient></defs>' +
  '<rect x="64" y="64" width="896" height="896" rx="224" fill="url(#ob-g)"/>' +
  '<path d="M280 360 H744" stroke="#F7F2E7" stroke-width="112" stroke-linecap="round"/>' +
  '<path d="M362 360 V720" stroke="#F7F2E7" stroke-width="112" stroke-linecap="round"/>' +
  '<path d="M662 360 V720" stroke="#F7F2E7" stroke-width="112" stroke-linecap="round"/>' +
  '<rect x="430" y="454" width="76" height="120" rx="38" fill="#F7F2E7"/><rect x="518" y="454" width="76" height="120" rx="38" fill="#F7F2E7"/></svg>';

/* ============ 2. catalog & sample data ============ */
const CAT_META = {
  common: "常用",
  login: "订阅与登录",
  apikey: "其他 API Key",
  gateway: "网关与云平台",
  other: "其他"
};
const CAT_ORDER = ["common", "login", "apikey", "gateway", "other"];

const P = (id, name, cat, extra) => Object.assign({ id: id, name: name, cat: cat, env: [], color: "#5f6f66", letter: name.slice(0, 1).toUpperCase(), login: false, loginOnly: false, local: false }, extra || {});

const CATALOG = [
  P("deepseek", "DeepSeek", "common", { env: ["DEEPSEEK_API_KEY"], color: "#4d6bfe", letter: "D", kw: "深度求索 深度", desc: "DeepSeek 开放平台的对话与推理模型，兼容 OpenAI 协议。", authUrl: "https://platform.deepseek.com/api_keys" }),
  P("openai", "OpenAI", "common", { env: ["OPENAI_API_KEY"], color: "#10a37f", letter: "O", kw: "gpt chatgpt", desc: "OpenAI 官方 API：GPT 系列与推理模型。", authUrl: "https://platform.openai.com/api-keys" }),
  P("anthropic", "Anthropic", "common", { env: ["ANTHROPIC_API_KEY"], color: "#d97757", letter: "A", login: true, kw: "claude 克劳德", desc: "Claude 系列模型；支持 API Key 或浏览器账号登录。", authUrl: "https://console.anthropic.com/settings/keys" }),
  P("google", "Google Gemini", "common", { env: ["GEMINI_API_KEY", "GOOGLE_API_KEY"], color: "#4285f4", letter: "G", kw: "gemini 谷歌", desc: "Google Gemini API；两个环境变量任填其一即可。", authUrl: "https://aistudio.google.com/apikey" }),
  P("openrouter", "OpenRouter", "common", { env: ["OPENROUTER_API_KEY"], color: "#7c5cff", letter: "R", kw: "聚合", desc: "一个 Key 访问多家模型的聚合网关。" }),
  P("groq", "Groq", "common", { env: ["GROQ_API_KEY"], color: "#f55036", letter: "G", kw: "低延迟", desc: "Groq Cloud 的低延迟推理服务。" }),
  P("mistral", "Mistral", "common", { env: ["MISTRAL_API_KEY"], color: "#f2a73b", letter: "M", kw: "米斯特拉尔", desc: "Mistral AI 官方 API。" }),
  P("xai", "xAI", "common", { env: ["XAI_API_KEY"], color: "#64748b", letter: "x", kw: "grok", desc: "xAI 的 Grok 系列模型。" }),

  P("openai-codex", "OpenAI Codex", "login", { color: "#10a37f", letter: "O", login: true, loginOnly: true, kw: "chatgpt 订阅 codex", desc: "使用 ChatGPT 订阅账号登录，不需要 API Key。" }),
  P("github-copilot", "GitHub Copilot", "login", { color: "#6e40c9", letter: "C", login: true, loginOnly: true, kw: "github 订阅", desc: "使用 GitHub Copilot 订阅账号登录。" }),
  P("google-gemini-cli", "Google Gemini CLI", "login", { color: "#4285f4", letter: "G", login: true, loginOnly: true, kw: "code assist 谷歌", desc: "通过 Google 账号登录 Gemini Code Assist。" }),

  P("kimi", "Kimi", "apikey", { env: ["MOONSHOT_API_KEY"], color: "#5b5bd6", letter: "K", kw: "moonshot 月之暗面", desc: "月之暗面 Kimi 开放平台。" }),
  P("glm", "智谱 GLM", "apikey", { env: ["ZHIPU_API_KEY"], color: "#2563eb", letter: "Z", kw: "zhipu 智谱清言", desc: "智谱开放平台 GLM 系列模型。" }),
  P("minimax", "MiniMax", "apikey", { env: ["MINIMAX_API_KEY"], color: "#e2557b", letter: "M", desc: "MiniMax 开放平台。" }),
  P("hunyuan", "腾讯混元", "apikey", { env: ["HUNYUAN_API_KEY"], color: "#0ea5e9", letter: "H", desc: "腾讯云混元大模型。" }),
  P("qwen", "通义千问", "apikey", { env: ["DASHSCOPE_API_KEY"], color: "#7c3aed", letter: "Q", kw: "dashscope 阿里", desc: "阿里云百炼 DashScope 兼容接口。" }),
  P("together", "Together AI", "apikey", { env: ["TOGETHER_API_KEY"], color: "#0f6fff", letter: "T", desc: "开源模型托管推理。" }),
  P("fireworks", "Fireworks AI", "apikey", { env: ["FIREWORKS_API_KEY"], color: "#8b5cf6", letter: "F", desc: "Fireworks 推理云。" }),
  P("perplexity", "Perplexity", "apikey", { env: ["PERPLEXITY_API_KEY"], color: "#20808d", letter: "P", desc: "Perplexity Sonar 模型。" }),
  P("cerebras", "Cerebras", "apikey", { env: ["CEREBRAS_API_KEY"], color: "#f97316", letter: "C", desc: "Cerebras 高速推理。" }),
  P("deepinfra", "DeepInfra", "apikey", { env: ["DEEPINFRA_API_KEY"], color: "#0ea5e9", letter: "D", desc: "DeepInfra 模型托管。" }),
  P("nvidia", "NVIDIA NIM", "apikey", { env: ["NVIDIA_API_KEY"], color: "#76b900", letter: "N", desc: "NVIDIA NIM 推理微服务。" }),
  P("huggingface", "Hugging Face", "apikey", { env: ["HF_TOKEN"], color: "#e09a18", letter: "HF", desc: "Hugging Face Inference Providers。" }),

  P("azure", "Azure OpenAI", "gateway", { env: ["AZURE_OPENAI_API_KEY"], color: "#0078d4", letter: "Az", kw: "microsoft 微软", desc: "Azure 部署的 OpenAI 模型。" }),
  P("amazon-bedrock", "Amazon Bedrock", "gateway", { env: ["AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_REGION"], color: "#d97706", letter: "B", kw: "aws 亚马逊", desc: "AWS Bedrock 上的多家模型。" }),
  P("google-vertex", "Google Vertex AI", "gateway", { env: ["GOOGLE_CLOUD_PROJECT", "GOOGLE_APPLICATION_CREDENTIALS"], color: "#1a73e8", letter: "V", kw: "gcp 谷歌云", desc: "Google Cloud Vertex AI。" }),
  P("cloudflare-ai-gateway", "Cloudflare AI Gateway", "gateway", { env: ["CLOUDFLARE_API_TOKEN", "CLOUDFLARE_ACCOUNT_ID"], color: "#f38020", letter: "CF", desc: "Cloudflare AI Gateway 代理。" }),
  P("vercel-ai-gateway", "Vercel AI Gateway", "gateway", { env: ["AI_GATEWAY_API_KEY"], color: "#111827", letter: "V", desc: "Vercel AI Gateway。" }),

  P("cohere", "Cohere", "other", { env: ["COHERE_API_KEY"], color: "#39594d", letter: "Co", desc: "Cohere Command 系列模型。" }),
  P("sambanova", "SambaNova", "other", { env: ["SAMBANOVA_API_KEY"], color: "#e11d48", letter: "S", desc: "SambaNova Cloud。" }),
  P("nebius", "Nebius", "other", { env: ["NEBIUS_API_KEY"], color: "#2563eb", letter: "N", desc: "Nebius AI Studio。" }),
  P("siliconflow", "硅基流动", "other", { env: ["SILICONFLOW_API_KEY"], color: "#7c3aed", letter: "硅", desc: "SiliconFlow 模型云。" }),
  P("moonshot", "Moonshot", "other", { env: ["MOONSHOT_API_KEY"], color: "#5b5bd6", letter: "M", desc: "Moonshot 开放平台。" })
];

const LOCAL_ENGINES = [
  { id: "ollama", name: "Ollama", color: "#3b4a44", letter: "O", desc: "omp 会自动发现本机运行的 Ollama，无需填写 Key 或手动配置。默认地址 http://127.0.0.1:11434。", doc: "查看 Ollama 文档" },
  { id: "lm-studio", name: "LM Studio", color: "#2563eb", letter: "L", desc: "omp 会自动发现本机运行的 LM Studio 服务，无需填写 Key。默认地址 http://127.0.0.1:1234/v1。", doc: "查看 LM Studio 文档" },
  { id: "llama-cpp", name: "llama.cpp", color: "#b45309", letter: "ll", desc: "omp 会自动发现本机运行的 llama.cpp server，无需填写 Key。默认地址 http://127.0.0.1:8080/v1。", doc: "查看 llama.cpp 文档" }
];

const BY_ID = {};
CATALOG.forEach((p) => { BY_ID[p.id] = p; });
LOCAL_ENGINES.forEach((p) => { p.local = true; p.cat = "local"; p.env = []; BY_ID[p.id] = p; });

function prov(id) {
  if (BY_ID[id]) return BY_ID[id];
  const cfg = S.w && S.w.configured ? S.w.configured[id] : null;
  if (cfg && cfg.prov) return cfg.prov;
  return { id: id, name: id, cat: "other", env: [], color: "#0b7f68", letter: id.slice(0, 1).toUpperCase(), custom: true, desc: "" };
}
function provAvatar(p, cls) {
  if (!p) return "";
  const isCustom = p.custom || !BY_ID[p.id];
  if (isCustom) {
    return '<span class="v-avatar is-custom ' + (cls || "") + '" aria-hidden="true">' + ic("cube", cls === "is-xl" || cls === "is-lg" ? 17 : 13) + "</span>";
  }
  const wide = (p.letter || "").length > 1 ? " is-wide" : "";
  return '<span class="v-avatar ' + (cls || "") + wide + '" style="--vc:' + p.color + '" aria-hidden="true">' + esc(p.letter) + "</span>";
}
function hexColor(seed) {
  const palette = ["#0b7f68", "#2563eb", "#7c3aed", "#b45309", "#0e7490", "#be185d", "#4d6bfe", "#15803d"];
  let h = 0;
  for (let i = 0; i < String(seed).length; i++) h = (h * 31 + String(seed).charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

/* catalog table rows (models known by omp right now) */
const CAT_MODELS = [
  { p: "deepseek", id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", kind: "chat", caps: ["reasoning", "image", "think:high"], ctx: 128000, max: 8192, price: "按量", sel: true },
  { p: "deepseek", id: "deepseek-reasoner", name: "DeepSeek Reasoner", kind: "chat", caps: ["reasoning", "think:xhigh"], ctx: 128000, max: 65536, price: "按量" },
  { p: "deepseek", id: "deepseek-v4.1", name: "DeepSeek V4.1", kind: "chat", caps: ["reasoning", "image", "tools"], ctx: 256000, max: 16384, price: "按量" },
  { p: "anthropic", id: "claude-opus-4-5", name: "Claude Opus 4.5", kind: "chat", caps: ["reasoning", "image", "tools", "think:max"], ctx: 200000, max: 32000, price: "订阅" },
  { p: "anthropic", id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", kind: "chat", caps: ["reasoning", "image", "tools", "think:high"], ctx: 200000, max: 16000, price: "订阅" },
  { p: "anthropic", id: "claude-haiku-4-5", name: "Claude Haiku 4.5", kind: "chat", caps: ["image", "tools"], ctx: 200000, max: 8192, price: "订阅" },
  { p: "openai", id: "gpt-5", name: "GPT-5", kind: "chat", caps: ["reasoning", "image", "tools", "think:high"], ctx: 400000, max: 128000, price: "按量" },
  { p: "openai", id: "gpt-5-mini", name: "GPT-5 mini", kind: "chat", caps: ["reasoning", "image", "tools"], ctx: 400000, max: 128000, price: "按量" },
  { p: "openai", id: "text-embedding-3-large", name: "text-embedding-3-large", kind: "embedding", caps: [], ctx: 8191, max: 8191, price: "按量" },
  { p: "corp-gw", id: "gpt-5", name: "GPT-5", kind: "chat", caps: ["reasoning", "image", "tools", "think:high"], ctx: 400000, max: 128000, price: "按量" },
  { p: "corp-gw", id: "claude-opus-4-5", name: "Claude Opus 4.5", kind: "chat", caps: ["reasoning", "image", "tools", "think:max"], ctx: 200000, max: 32000, price: "未标注" },
  { p: "corp-gw", id: "qwen3-coder", name: "Qwen3 Coder", kind: "chat", caps: ["reasoning", "tools", "think:high"], ctx: 256000, max: 32000, price: "未标注" },
  { p: "ollama", id: "qwen3-coder:30b", name: "Qwen3 Coder 30B", kind: "chat", caps: ["reasoning", "think:high"], ctx: 256000, max: 32768, price: "免费" },
  { p: "ollama", id: "llama3.2:latest", name: "Llama 3.2", kind: "chat", caps: ["tools"], ctx: 131072, max: 8192, price: "免费" }
];

const BUILTIN_MODELS = {
  anthropic: [
    { id: "claude-opus-4-5", name: "Claude Opus 4.5", caps: ["reasoning", "image", "tools", "think:max"], ctx: 200000, max: 32000, src: "目录" },
    { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", caps: ["reasoning", "image", "tools", "think:high"], ctx: 200000, max: 16000, src: "目录" },
    { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", caps: ["image", "tools"], ctx: 200000, max: 8192, src: "目录" },
    { id: "claude-sonnet-4-5", name: "Claude Sonnet 4.5", caps: ["reasoning", "image", "tools"], ctx: 200000, max: 16000, src: "目录" }
  ],
  deepseek: [
    { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", caps: ["reasoning", "image", "think:high"], ctx: 128000, max: 8192, src: "目录" },
    { id: "deepseek-reasoner", name: "DeepSeek Reasoner", caps: ["reasoning", "think:xhigh"], ctx: 128000, max: 65536, src: "目录" },
    { id: "deepseek-v4.1", name: "DeepSeek V4.1", caps: ["reasoning", "image", "tools"], ctx: 256000, max: 16384, src: "目录" }
  ],
  openai: [
    { id: "gpt-5", name: "GPT-5", caps: ["reasoning", "image", "tools", "think:high"], ctx: 400000, max: 128000, src: "目录" },
    { id: "gpt-5-mini", name: "GPT-5 mini", caps: ["reasoning", "image", "tools"], ctx: 400000, max: 128000, src: "目录" }
  ],
  google: [
    { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", caps: ["reasoning", "image", "tools", "think:high"], ctx: 1048576, max: 65536, src: "目录" },
    { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", caps: ["reasoning", "image", "tools"], ctx: 1048576, max: 65536, src: "目录" }
  ],
  "openai-codex": [
    { id: "gpt-5-codex", name: "GPT-5 Codex", caps: ["reasoning", "image", "tools", "think:high"], ctx: 400000, max: 128000, src: "目录" },
    { id: "gpt-5-codex-mini", name: "GPT-5 Codex mini", caps: ["reasoning", "tools"], ctx: 400000, max: 128000, src: "目录" }
  ],
  "github-copilot": [
    { id: "gpt-5", name: "GPT-5", caps: ["reasoning", "image", "tools", "think:high"], ctx: 400000, max: 128000, src: "目录" },
    { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", caps: ["reasoning", "image", "tools", "think:high"], ctx: 200000, max: 16000, src: "目录" }
  ]
};

const OLLAMA_MODELS = [
  { id: "qwen3-coder:30b", name: "Qwen3 Coder 30B", caps: ["reasoning", "tools", "think:high"], ctx: 256000, max: 32768, src: "自动发现" },
  { id: "llama3.2:latest", name: "Llama 3.2", caps: ["tools"], ctx: 131072, max: 8192, src: "自动发现" },
  { id: "deepseek-r1:14b", name: "DeepSeek R1 14B", caps: ["reasoning", "think:high"], ctx: 131072, max: 16384, src: "自动发现" }
];

/* 18 discovered models returned by the gateway (5 already imported → 已存在) */
const DISCOVERED = [
  { id: "gpt-5", name: "GPT-5", reasoning: true, input: ["text", "image"], thinking: ["low", "medium", "high"], ctx: 400000, max: 128000, cost: { input: 1.25, output: 10, cacheRead: 0.125, cacheWrite: 0 }, pricing: "按量", kind: "chat" },
  { id: "gpt-5-mini", name: "GPT-5 mini", reasoning: true, input: ["text", "image"], thinking: ["low", "medium", "high"], ctx: 400000, max: 128000, cost: { input: 0.25, output: 2, cacheRead: 0.025, cacheWrite: 0 }, pricing: "按量", kind: "chat" },
  { id: "gpt-5-nano", name: "GPT-5 nano", reasoning: true, input: ["text"], thinking: ["low", "medium"], ctx: 400000, max: 128000, cost: { input: 0.05, output: 0.4, cacheRead: 0.005, cacheWrite: 0 }, pricing: "按量", kind: "chat" },
  { id: "claude-opus-4-5", name: "Claude Opus 4.5", reasoning: true, input: ["text", "image"], thinking: ["low", "medium", "high", "max"], ctx: 200000, max: 32000, cost: null, pricing: "未标注", kind: "chat" },
  { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", reasoning: true, input: ["text", "image"], thinking: ["low", "medium", "high", "max"], ctx: 200000, max: 16000, cost: null, pricing: "未标注", kind: "chat" },
  { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", reasoning: false, input: ["text", "image"], thinking: [], ctx: 200000, max: 8192, cost: null, pricing: "未标注", kind: "chat" },
  { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", reasoning: true, input: ["text", "image"], thinking: ["low", "medium", "high"], ctx: 128000, max: 8192, cost: { input: 0.28, output: 0.42, cacheRead: 0.028, cacheWrite: 0 }, pricing: "按量", kind: "chat" },
  { id: "deepseek-reasoner", name: "DeepSeek Reasoner", reasoning: true, input: ["text"], thinking: ["low", "high", "xhigh"], ctx: 128000, max: 65536, cost: { input: 0.55, output: 2.19, cacheRead: 0.14, cacheWrite: 0 }, pricing: "按量", kind: "chat" },
  { id: "qwen3-coder", name: "Qwen3 Coder", reasoning: true, input: ["text"], thinking: ["low", "medium", "high"], ctx: 256000, max: 32000, cost: null, pricing: "未标注", kind: "chat" },
  { id: "qwen3-max", name: "Qwen3 Max", reasoning: true, input: ["text"], thinking: ["low", "medium", "high"], ctx: 256000, max: 32768, cost: null, pricing: "未标注", kind: "chat" },
  { id: "kimi-k2", name: "Kimi K2", reasoning: false, input: ["text"], thinking: [], ctx: 128000, max: 16384, cost: null, pricing: "未标注", kind: "chat" },
  { id: "glm-4.7", name: "GLM-4.7", reasoning: true, input: ["text"], thinking: ["low", "medium", "high"], ctx: 200000, max: 16384, cost: null, pricing: "未标注", kind: "chat" },
  { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", reasoning: true, input: ["text", "image", "audio", "video"], thinking: ["low", "medium", "high"], ctx: 1048576, max: 65536, cost: { input: 1.25, output: 10, cacheRead: 0.31, cacheWrite: 0 }, pricing: "按量", kind: "chat" },
  { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", reasoning: true, input: ["text", "image", "audio", "video"], thinking: ["low", "medium", "high"], ctx: 1048576, max: 65536, cost: { input: 0.3, output: 2.5, cacheRead: 0.075, cacheWrite: 0 }, pricing: "按量", kind: "chat" },
  { id: "llama-3.3-70b", name: "Llama 3.3 70B", reasoning: false, input: ["text"], thinking: [], ctx: 131072, max: 8192, cost: null, pricing: "未标注", kind: "chat" },
  { id: "mistral-large-3", name: "Mistral Large 3", reasoning: false, input: ["text"], thinking: [], ctx: 256000, max: 16384, cost: null, pricing: "未标注", kind: "chat" },
  { id: "grok-4", name: "Grok 4", reasoning: true, input: ["text", "image"], thinking: ["low", "high"], ctx: 256000, max: 16384, cost: null, pricing: "未标注", kind: "chat" },
  { id: "o3", name: "o3", reasoning: true, input: ["text", "image"], thinking: ["low", "medium", "high"], ctx: 200000, max: 100000, cost: { input: 2, output: 8, cacheRead: 0.5, cacheWrite: 0 }, pricing: "按量", kind: "chat" }
];

/* picker rows (P1 target preview) */
const PICKER_ROWS = [
  { p: "deepseek", id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", role: "default", think: "high", recent: true, current: true },
  { p: "anthropic", id: "claude-opus-4-5", name: "Claude Opus 4.5", role: "slow", think: "max", recent: true },
  { p: "openai", id: "gpt-5", name: "GPT-5", think: "high", recent: true },
  { p: "deepseek", id: "deepseek-reasoner", name: "DeepSeek Reasoner", think: "xhigh", over: false },
  { p: "anthropic", id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", think: "high" },
  { p: "openai", id: "gpt-5-mini", name: "GPT-5 mini", think: "medium", warn: "超上下文" },
  { p: "corp-gw", id: "qwen3-coder", name: "Qwen3 Coder", role: "vision", think: "high" }
];
const PICKER_TOTAL = 175;

/* env name candidates (catalog env vars) */
const ENV_CANDIDATES = [];
CATALOG.forEach((p) => p.env.forEach((e) => { if (!ENV_CANDIDATES.some((c) => c.name === e)) ENV_CANDIDATES.push({ name: e, provider: p.name }); }));
ENV_CANDIDATES.push({ name: "CORP_GW_KEY", provider: "自定义 · corp-gw" });
const RESERVED_ENV = ["PI_CONFIG_ROOT", "PI_CODING_AGENT_DIR", "PI_CONFIG_DIR", "PI_PROFILE", "OMP_PROFILE", "PI_NO_PTY", "NODE_OPTIONS", "ELECTRON_RUN_AS_NODE"];

/* ============ 3. world state ============ */
function baseWorld() {
  return {
    env: [
      { name: "DEEPSEEK_API_KEY", value: "sk-9c1d4e7f2a8b6c3d5e0f1a2b3c4d5e6f" },
      { name: "CORP_GW_KEY", value: "cgw_7Hq2Lm9Xr4Tz8Kp" },
      { name: "HTTP_PROXY", value: "http://10.8.0.12:7890" }
    ],
    sysEnv: ["OPENAI_API_KEY", "DEEPSEEK_API_KEY"],
    configured: {
      deepseek: { kind: "builtin", main: "可用", tone: "ok", icon: "check-circle", badge: "应用内环境变量", models: 12 },
      openai: { kind: "builtin", main: "可用", tone: "ok", icon: "check-circle", badge: "系统环境变量", models: 9 },
      anthropic: {
        kind: "builtin", main: "可用", tone: "ok", icon: "check-circle", badge: "已登录", models: 6,
        accounts: [
          { label: "阿哲的 Claude Pro", detail: "zhe@example.com · Pro 订阅", active: true },
          { label: "团队工作区", detail: "team@studio.dev · Team 订阅", active: false }
        ]
      },
      "corp-gw": { kind: "custom", main: "自定义", tone: "accent", icon: "cube", badge: "可用", models: 3, prov: customProv("corp-gw", "公司网关", "#0b7f68"), apiKeyEnv: "CORP_GW_KEY", c: corpCfg({ draft: false }) }
    },
    order: ["deepseek", "openai", "anthropic", "corp-gw"],
    local: { ollama: { state: "ok", count: 3 }, "lm-studio": { state: "off" }, "llama-cpp": { state: "off" } },
    cat: { status: "ok", models: 42, warns: 0, refresh: "2 分钟前" },
    defaultModel: "deepseek/deepseek-v4.1-flash",
    health: {
      "corp-gw": { status: "ok", title: "连接正常", body: "端点可达 · HTTP 200 · 发现 12 个模型", latency: "0.4s", time: "2 分钟前", stale: false, foot: true }
    },
    manual: {
      "corp-gw": [
        { id: "gpt-5", name: "GPT-5", ctx: 400000, max: 128000, caps: ["tools", "image", "reasoning", "think:high"], explicit: { contextWindow: 400000, maxTokens: 128000, input: ["text", "image"] } },
        { id: "claude-opus-4-5", name: "Claude Opus 4.5", ctx: 200000, max: 32000, caps: ["tools", "reasoning", "think:high"], explicit: {} },
        { id: "qwen3-coder", name: "Qwen3 Coder", ctx: 256000, max: 32000, caps: ["tools", "think:high"], explicit: {} }
      ]
    },
    discovered: 12,
    projectDisabled: ["mistral"],
    roles: {
      default: "deepseek/deepseek-v4.1-flash",
      smol: "deepseek/deepseek-v4.1-flash",
      slow: "anthropic/claude-opus-4-5",
      advisor: "",
      vision: "openai/gpt-5"
    },
    drafts: null
  };
}

/* ============ 4. prototype state ============ */
const S = {
  screen: "H-01",
  variant: "empty",
  mode: "light",
  width: 1040,
  notes: false,
  scene: "settings", // settings | gallery | picker
  w: null,
  /* transient UI */
  toasts: [],
  focusKey: "",
  flash: {},
  saving: false,
  errorBar: null
};

function resetTransient() {
  S.tab = "providers";
  S.providerId = "deepseek";
  S.providerSearch = "";
  S.collapsed = { configured: false, local: false, common: false, login: true, apikey: true, gateway: true, other: true };
  S.mobileDetail = false;
  S.quick = { key: "", key2: "", show: false, test: "idle", outcome: "ok", saved: false };
  S.c = null;
  S.drawer = null;
  S.imp = null;
  S.confirm = null;
  S.yaml = null;
  S.login = null;
  S.envUI = { adding: false, name: "", value: "", candOpen: false, revealed: {}, error: null, edit: null };
  S.catUI = { query: "", provider: "all", kind: "chat", expanded: [], alertsOpen: true, loading: false, refreshing: false };
  S.diagUI = { validating: false, result: null, plain: false, preview: "saved", empty: false };
  S.tplMenu = false;
  S.tplOverride = false;
  S.picker = null;
  S.gal = { errOpenA: false, errOpenB: false, focus: "", flash: "" };
  S.toasts = [];
  S.errorBar = null;
  S.saving = false;
  S.probing = false;
  S.probe = null;
  S.router = { addMenu: false };
  S.flash = {};
  S.focusKey = "";
  S.dirty = false;
  S.modelQuery = "";
  S.testingId = null;
  S.localChecking = false;
  S.rolesAdv = true;
  S.refreshing = false;
  S.probe = null;
  S.kernelReady = true;
}

/* ============ 5. screens, presets & world helpers ============ */
const V = (id, label) => ({ id: id, label: label });

function customProv(id, name, color) {
  return { id: id, name: name || id, cat: "other", env: [], color: color || hexColor(id), letter: (name || id).slice(0, 1).toUpperCase(), custom: true, desc: "", authUrl: "" };
}
function ensureCustom(w, id, name, cfg, color) {
  const p = customProv(id, name, color);
  w.configured[id] = Object.assign({ kind: "custom", main: "自定义", tone: "accent", icon: "cube", badge: "可用", models: 0, prov: p }, cfg || {});
  if (w.order.indexOf(id) < 0) w.order.push(id);
  if (!w.manual[id]) w.manual[id] = [];
  return w.configured[id];
}
function delEnv(w, name) { w.env = w.env.filter((e) => e.name !== name); }
function addEnv(w, name, value) { if (!w.env.some((e) => e.name === name)) w.env.push({ name: name, value: value || "" }); }
function envHas(w, name) { return w.env.some((e) => e.name === name); }
function unconfigure(w, id) { delete w.configured[id]; w.order = w.order.filter((x) => x !== id); }

function emptyModelF() {
  return {
    id: "", name: "", kind: "chat", api: "", contextWindow: "", maxContextWindow: "", maxTokens: "", input: [],
    supportsTools: "inherit", reasoning: "inherit",
    thinking: { on: false, mode: "effort", efforts: [], defaultLevel: "", supportsDisplay: false, requiresEffort: false },
    imageCountBudget: "", cost: { input: "", output: "", cacheRead: "", cacheWrite: "" }, baseUrl: ""
  };
}
function modelToF(m) {
  const f = emptyModelF();
  if (!m) return f;
  const ex = m.explicit || {};
  f.id = m.id; f.name = m.name && m.name !== m.id ? m.name : ""; f.kind = m.kind || "chat";
  f.contextWindow = ex.contextWindow ? String(ex.contextWindow) : "";
  f.maxTokens = ex.maxTokens ? String(ex.maxTokens) : "";
  f.input = (ex.input || []).slice();
  return f;
}
function mkDrawer(over) {
  return Object.assign({ mode: "edit", providerId: "corp-gw", modelId: "gpt-5", tab: "common", f: emptyModelF(), kindOpen: false, error: null }, over || {});
}
function emptyC(mode) {
  return {
    mode: mode || "custom", draft: true, id: "", name: "", api: "", type: "", baseUrl: "",
    cred: "key", key: "", envName: "", cmd: "", envCreated: false, creating: false, createVal: "",
    discOn: false, discType: "openai-models-list", discTimeout: "", injectV1: false, advertisedReasoning: false,
    advOpen: false, yamlOpen: false, overrides: "", showKey: false, probe: null,
    headers: [], compat: "", native: ""
  };
}
function corpCfg(over) {
  return Object.assign(emptyC("custom"), {
    draft: false, id: "corp-gw", name: "公司网关", api: "openai-completions", type: "",
    baseUrl: "https://gw.corp.local/v1", cred: "env", envName: "CORP_GW_KEY", discOn: true, discType: "openai-models-list", discTimeout: "3000"
  }, over || {});
}
function overrideCfg(over) {
  return Object.assign(emptyC("override"), { id: "anthropic", name: "", baseUrl: "", cred: "env", envName: "", overrides: "", discOn: false, discType: "" }, over || {});
}
function useOverride(s, over) {
  s.w.configured.anthropic = { kind: "override", main: "覆盖中", tone: "warn", icon: "layers", badge: over && over.badge ? over.badge : "已保存", models: 6, prov: BY_ID.anthropic };
  s.providerId = "anthropic";
  s.c = overrideCfg(over);
  return s.w.configured.anthropic;
}

function freshUnconfigured(s, id) {
  const w = baseWorld();
  const p = BY_ID[id];
  unconfigure(w, id);
  if (p) p.env.forEach((e) => delEnv(w, e));
  w.sysEnv = ["OPENAI_API_KEY"];
  w.health = {};
  s.w = w;
  s.providerId = id;
}
function freshDeepseek(s) {
  freshUnconfigured(s, "deepseek");
  s.w.cat = { status: "ok", models: 30, warns: 0, refresh: "2 分钟前" };
  s.w.local["lm-studio"] = { state: "off" };
}
function freshAnthropic(s) {
  freshUnconfigured(s, "anthropic");
}
function prepImport(s, over) {
  s.w = baseWorld();
  s.providerId = "corp-gw";
  const o = Object.assign({ open: true, providerId: "corp-gw", builtin: false, query: "", sel: [], expanded: null, filter: "all" }, over || {});
  if (o.builtin) s.providerId = "anthropic";
  s.imp = o;
}
function allImportable(providerId) {
  const existing = existingIds(providerId);
  return DISCOVERED.filter((d) => existing.indexOf(d.id) < 0).map((d) => d.id);
}
function existingIds(providerId) {
  if (providerId === "anthropic") return ["claude-opus-4-5", "claude-sonnet-4-6", "claude-haiku-4-5"];
  return ["gpt-5", "claude-opus-4-5", "qwen3-coder"];
}

const SCREENS = [
  {
    id: "H-01", title: "服务商 · 主从骨架与空配置（S-01 + S-02）", variants: [
      V("empty", "空配置（已配置为空 · 引导）"),
      V("normal", "正常（已配置多家 · 选中 Anthropic）"),
      V("search", "搜索有结果：deepseek"),
      V("search-empty", "搜索无结果：xyz"),
      V("catalog-warn", "目录状态：2 条告警"),
      V("catalog-error", "目录状态：不可用 + 降级横幅"),
      V("loading", "加载中（左列骨架）"),
      V("expanded", "全部服务商 · 各组展开")
    ]
  },
  {
    id: "H-02", title: "内置服务商 · 快捷接入（S-03）", variants: [
      V("empty", "空输入（保存禁用）"),
      V("valid", "输入合法（可测试 / 可保存）"),
      V("invalid", "格式错误（红边 + 错误）"),
      V("testing", "测试中（按钮 spinner）"),
      V("test-ok", "测试成功行"),
      V("test-fail", "测试失败卡 + 列表失败徽标"),
      V("env-override", "同名系统环境变量 · 覆盖提示"),
      V("multi-env", "多个环境变量：Google Gemini"),
      V("login-only", "仅支持登录：OpenAI Codex")
    ]
  },
  {
    id: "H-03", title: "内置服务商 · 详情（S-04）", variants: [
      V("logged-in", "已登录 · 有模型（2 个账号）"),
      V("no-models", "已登录 · 未发现模型"),
      V("env", "未登录 · 有环境变量"),
      V("disabled", "已停用"),
      V("test-fail", "测试失败徽标 + 结果卡"),
      V("kernel-off", "内核未就绪（账号区降级）")
    ]
  },
  {
    id: "H-04", title: "OAuth 登录（S-05）· 全流程不含终端登录引导", variants: [
      V("waiting", "等待浏览器授权（链接 + 复制）"),
      V("risk", "风险确认弹窗（输入 yes）"),
      V("input", "粘贴授权码弹窗"),
      V("restricted", "受限说明（黄条）"),
      V("timeout", "登录超时 / 失败"),
      V("kernel", "内核不可用")
    ]
  },
  {
    id: "H-05", title: "退出账号确认（S-06）", variants: [
      V("plain", "无引用"),
      V("referenced", "有引用（默认模型 + 角色）")
    ]
  },
  {
    id: "H-06", title: "自定义服务商详情（S-07）", variants: [
      V("new", "新建草稿（聚焦 ID）"),
      V("saved", "已保存 · 可用（含结果卡）"),
      V("api-missing", "缺 api 规则黄条（有手动模型）"),
      V("env-missing", "引用环境变量未定义 + 立即创建"),
      V("command", "命令型凭据（!command）"),
      V("none", "无需认证（auth: none）"),
      V("advanced", "高级区展开（headers KV + JSON）"),
      V("delete", "删除确认（含引用）")
    ]
  },
  {
    id: "H-07", title: "覆盖内置服务商（S-08）· 无 api/type 控件、无「添加模型」", variants: [
      V("blank", "空白覆盖（保存提示条）"),
      V("filled", "已填 baseUrl + modelOverrides"),
      V("remove", "移除覆盖确认"),
      V("tag", "覆盖后 S-04 的「覆盖自」标签")
    ]
  },
  {
    id: "H-08", title: "本地引擎（S-09）", variants: [
      V("available", "可用（Ollama · 3 个模型）"),
      V("stopped", "未运行（三步引导 + 重试检测）"),
      V("undetectable", "无法检测")
    ]
  },
  {
    id: "H-09", title: "模型编辑抽屉（S-10）", variants: [
      V("new", "新建（ID 为空 · 应用禁用）"),
      V("edit", "编辑 · 常用（继承占位 + 已设置标记）"),
      V("cost", "能力 · cost 四字段（未填按 0 写入）"),
      V("thinking-error", "能力 · thinking 未选 efforts 报错"),
      V("kind", "常用 · kind 下拉（不含 search）"),
      V("advanced", "高级（P1 占位）"),
      V("narrow", "编辑（窄屏全屏 → 请切 760）")
    ]
  },
  {
    id: "H-10", title: "发现结果导入弹窗（S-11）", variants: [
      V("default", "默认（已选 3 个 · 部分全选）"),
      V("search", "搜索：qwen"),
      V("expanded", "展开某行（将写入 / 不写入）"),
      V("existing", "已存在禁用（展开查看）"),
      V("all", "全选全部可导入"),
      V("builtin", "内置 provider 提示条")
    ]
  },
  {
    id: "H-11", title: "模型目录标签页（S-12）", variants: [
      V("loading", "加载中（骨架）"),
      V("warn", "有告警（展开原文）"),
      V("ok", "正常 · 无告警"),
      V("empty", "无模型空态"),
      V("no-results", "筛选无结果"),
      V("refreshing", "刷新中")
    ]
  },
  {
    id: "H-12", title: "环境变量标签页（S-14）", variants: [
      V("default", "默认掩码"),
      V("revealed", "显示明文（10s 自动隐藏）"),
      V("adding", "新增行 + 候选下拉"),
      V("invalid", "非法变量名"),
      V("reserved", "保留键"),
      V("delete-ref", "删除被引用变量确认"),
      V("system", "系统只读行（含同名提示）")
    ]
  },
  {
    id: "H-13", title: "诊断与备份标签页（S-15）", variants: [
      V("normal", "正常（已保存版本 · 遮罩）"),
      V("pass", "校验通过"),
      V("fail", "校验失败（诊断列表）"),
      V("draft", "草稿预览 · 尚未保存"),
      V("plain", "显示明文"),
      V("empty", "空文件提示"),
      V("validating", "校验中")
    ]
  },
  {
    id: "H-14", title: "全局组件：错误条 / 结果卡 / 确认 / Toast / YAML 浮层（S-17）", variants: [
      V("overview", "总览（全部组件）"),
      V("errors", "顶部错误条（可定位 / 不可定位 / 展开）"),
      V("results", "测试结果卡（成功 / 失败 / 过期 / 跳过 / 未测）"),
      V("confirm-danger", "确认弹窗 · 危险（删除服务商）"),
      V("confirm-normal", "确认弹窗 · 普通（测试未通过仍要保存）"),
      V("toasts", "Toast 四级别"),
      V("yaml", "YAML 预览浮层")
    ]
  },
  {
    id: "H-15", title: "新建服务商模板菜单（S-18）", variants: [
      V("menu", "菜单展开"),
      V("override", "覆盖内置入口（二级列表）")
    ]
  },
  {
    id: "H-16", title: "模型选择器（S-16）", variants: [
      V("p0-empty", "P0 空态（还没有可用模型）"),
      V("p0-error", "P0 错误态（+ 重试）"),
      V("p1", "P1 目标态（搜索 / 分组 / 最近 / 徽标）"),
      V("p1-search", "P1 搜索：claude"),
      V("closed", "P1 收起态（输入框模型按钮）")
    ]
  }
];

const PRESETS = {
  "H-01": {
    empty(s) { const w = baseWorld(); w.configured = {}; w.order = []; w.env = []; w.sysEnv = []; w.cat = { status: "ok", models: 0, warns: 0, refresh: "刚刚" }; w.defaultModel = ""; w.roles = { default: "", smol: "", slow: "", advisor: "", vision: "" }; w.health = {}; s.w = w; s.providerId = "deepseek"; },
    normal(s) { s.w = baseWorld(); s.providerId = "anthropic"; },
    search(s) { s.w = baseWorld(); s.providerId = "deepseek"; s.providerSearch = "deepseek"; },
    "search-empty"(s) { s.w = baseWorld(); s.providerSearch = "xyz"; },
    "catalog-warn"(s) { s.w = baseWorld(); s.w.cat = { status: "warn", models: 41, warns: 2, refresh: "12 分钟前" }; s.providerId = "deepseek"; },
    "catalog-error"(s) { s.w = baseWorld(); s.w.cat = { status: "error", models: 0, warns: 0, refresh: "12 分钟前" }; s.providerId = "corp-gw"; },
    loading(s) { s.w = baseWorld(); s.w.cat = { status: "loading", models: 0, warns: 0, refresh: "—" }; s.catUI.loading = true; },
    expanded(s) { s.w = baseWorld(); s.collapsed = { configured: false, local: false, common: false, login: false, apikey: false, gateway: false, other: false }; s.providerId = "openai"; }
  },
  "H-02": {
    empty(s) { freshDeepseek(s); },
    valid(s) { freshDeepseek(s); s.quick.key = "sk-9c1d4e7f2a8b6c3d5e0f1a2b3c4d5e6f"; },
    invalid(s) { freshDeepseek(s); s.quick.key = "sk-abc def 中文"; },
    testing(s) { freshDeepseek(s); s.quick.key = "sk-9c1d4e7f2a8b6c3d5e0f1a2b3c4d5e6f"; s.quick.test = "testing"; },
    "test-ok"(s) { freshDeepseek(s); s.quick.key = "sk-9c1d4e7f2a8b6c3d5e0f1a2b3c4d5e6f"; s.quick.test = "ok"; s.quick.outcome = "ok"; },
    "test-fail"(s) {
      freshDeepseek(s);
      s.quick.key = "sk-bad-0f9e8d7c6b5a4321"; s.quick.test = "fail"; s.quick.outcome = "fail";
      s.w.health.deepseek = { status: "fail", code: "AUTH_FAILED", title: "API Key 无效或无权限（HTTP 401）", body: "请检查 Key 是否复制完整，或是否选错了服务商。", latency: "0.3s", time: "刚刚", stale: false };
      s.w.configured.deepseek = { kind: "builtin", quick: true, main: "未配置", tone: "muted", icon: "clock", badge: "", models: 0 };
      s.w.order = ["deepseek"].concat(s.w.order);
    },
    "env-override"(s) { freshDeepseek(s); s.quick.key = "sk-9c1d4e7f2a8b6c3d5e0f1a2b3c4d5e6f"; s.quick.test = "ok"; s.w.sysEnv = ["OPENAI_API_KEY", "DEEPSEEK_API_KEY"]; },
    "multi-env"(s) { s.w = baseWorld(); s.providerId = "google"; },
    "login-only"(s) { s.w = baseWorld(); s.providerId = "openai-codex"; }
  },
  "H-03": {
    "logged-in"(s) { s.w = baseWorld(); s.providerId = "anthropic"; },
    "no-models"(s) { s.w = baseWorld(); Object.assign(s.w.configured.anthropic, { main: "已登录 · 未发现模型", tone: "warn", icon: "alert-triangle", badge: "2 个账号", models: 0 }); s.providerId = "anthropic"; },
    env(s) { s.w = baseWorld(); s.w.configured.anthropic = { kind: "builtin", main: "可用", tone: "ok", icon: "check-circle", badge: "应用内环境变量", models: 6, accounts: [] }; addEnv(s.w, "ANTHROPIC_API_KEY", "sk-ant-4f2c9a7e1d3b5f6a8c0e2d4b"); s.providerId = "anthropic"; },
    disabled(s) { s.w = baseWorld(); Object.assign(s.w.configured.anthropic, { main: "已停用", tone: "muted", icon: "pause", disabled: true }); s.providerId = "anthropic"; },
    "test-fail"(s) { s.w = baseWorld(); s.w.health.anthropic = { status: "fail", code: "AUTH_FAILED", title: "API Key 无效或无权限（HTTP 401）", body: "请检查 Key 是否复制完整，或是否选错了服务商。", latency: "0.3s", time: "1 小时前", stale: false }; s.providerId = "anthropic"; },
    "kernel-off"(s) { s.w = baseWorld(); s.kernelReady = false; s.providerId = "anthropic"; }
  },
  "H-04": {
    waiting(s) { freshAnthropic(s); s.login = { phase: "waiting", dialog: false, input: "", risk: "" }; },
    risk(s) { freshAnthropic(s); s.login = { phase: "risk", dialog: true, input: "", risk: "" }; s.focusKey = "login.input"; },
    input(s) { freshAnthropic(s); s.login = { phase: "input", dialog: true, input: "", risk: "" }; s.focusKey = "login.input"; },
    restricted(s) { freshAnthropic(s); s.login = { phase: "restricted", dialog: false, input: "", risk: "" }; },
    timeout(s) { freshAnthropic(s); s.login = { phase: "timeout", dialog: false, input: "", risk: "" }; },
    kernel(s) { freshAnthropic(s); s.kernelReady = false; s.login = { phase: "kernel", dialog: false, input: "", risk: "" }; }
  },
  "H-05": {
    plain(s) { s.w = baseWorld(); s.providerId = "anthropic"; s.w.configured.anthropic.accounts = [{ label: "阿哲的 Claude Pro", detail: "zhe@example.com · Pro 订阅", active: true }]; s.confirm = { kind: "logout", idx: 0, referenced: false }; },
    referenced(s) { s.w = baseWorld(); s.providerId = "anthropic"; s.confirm = { kind: "logout", idx: 0, referenced: true }; }
  },
  "H-06": {
    new(s) { s.w = baseWorld(); s.w.drafts = [{ id: "__draft__", name: "新服务商（草稿）" }]; s.providerId = "__draft__"; s.c = Object.assign(emptyC("custom"), { api: "openai-completions" }); s.dirty = true; s.focusKey = "c.id"; },
    saved(s) {
      s.w = baseWorld(); s.providerId = "corp-gw"; s.c = corpCfg();
      s.w.configured["corp-gw"].prov = customProv("corp-gw", "公司网关");
      s.w.configured["corp-gw"].models = 3;
    },
    "api-missing"(s) {
      s.w = baseWorld();
      ensureCustom(s.w, "gw-local", "本地网关", { baseUrl: "http://127.0.0.1:8080/v1" });
      s.w.manual["gw-local"] = [
        { id: "deepseek-v4.1-flash", name: "DeepSeek V4.1 Flash", ctx: 128000, max: 8192, caps: ["reasoning", "think:high"], explicit: {} },
        { id: "qwen3-coder", name: "Qwen3 Coder", ctx: 256000, max: 32000, caps: ["tools", "reasoning"], explicit: {} }
      ];
      s.w.configured["gw-local"].models = 2;
      s.providerId = "gw-local";
      s.c = Object.assign(emptyC("custom"), { draft: false, id: "gw-local", name: "本地网关", api: "", baseUrl: "http://127.0.0.1:8080/v1", cred: "key", key: "local-dev-key-7f3a9c" });
    },
    "env-missing"(s) {
      s.w = baseWorld();
      ensureCustom(s.w, "gw-partner", "合作方网关", { baseUrl: "https://api.partner.dev/v1", badge: "环境变量未设置", main: "环境变量未设置", tone: "err", icon: "alert-circle" });
      s.providerId = "gw-partner";
      s.c = Object.assign(emptyC("custom"), { draft: false, id: "gw-partner", name: "合作方网关", api: "openai-completions", baseUrl: "https://api.partner.dev/v1", cred: "env", envName: "PARTNER_API_KEY", discOn: true, discType: "openai-models-list" });
    },
    command(s) {
      s.w = baseWorld(); s.providerId = "corp-gw";
      s.w.configured["corp-gw"].prov = customProv("corp-gw", "公司网关");
      s.c = corpCfg({ cred: "command", cmd: "!security find-generic-password -s corp-gw -w" });
    },
    none(s) {
      s.w = baseWorld();
      ensureCustom(s.w, "local-vllm", "内网 vLLM", { baseUrl: "http://192.168.1.20:8000/v1", badge: "无需认证" });
      s.providerId = "local-vllm";
      s.c = Object.assign(emptyC("custom"), { draft: false, id: "local-vllm", name: "内网 vLLM", api: "openai-completions", baseUrl: "http://192.168.1.20:8000/v1", cred: "none", discOn: true, discType: "openai-models-list" });
    },
    advanced(s) {
      s.w = baseWorld(); s.providerId = "corp-gw";
      s.w.configured["corp-gw"].prov = customProv("corp-gw", "公司网关");
      s.c = corpCfg({ advOpen: true, compat: '{\n  "supportsDeveloperRole": false,\n  "supportsStore": false\n}', native: '{\n  "authHeader": true,\n  "disableStrictTools": false\n}', headers: [{ k: "X-Corp-Tenant", v: "platform", secret: false }, { k: "X-Api-Token", v: "tok_5f3a9c7d51e8b4a1", secret: true }] });
    },
    delete(s) {
      s.w = baseWorld(); s.providerId = "corp-gw";
      s.w.configured["corp-gw"].prov = customProv("corp-gw", "公司网关");
      s.w.roles.smol = "corp-gw/gpt-5";
      s.c = corpCfg({ draft: false });
      s.confirm = { kind: "delete-provider", id: "corp-gw", clearRefs: false };
    }
  },
  "H-07": {
    blank(s) {
      s.w = baseWorld();
      useOverride(s, { draft: true, badge: "未保存", cred: "key", envName: "" });
      s.dirty = true;
    },
    filled(s) {
      s.w = baseWorld(); addEnv(s.w, "ANTHROPIC_API_KEY", "sk-ant-4f2c9a7e1d3b5f6a8c0e2d4b");
      useOverride(s, { draft: false, baseUrl: "https://proxy.corp.local/anthropic", cred: "env", envName: "ANTHROPIC_API_KEY", overrides: '{\n  "claude-*": { "reasoning": false }\n}', discOn: false });
      s.w.health.anthropic = { status: "ok", title: "连接正常", body: "端点可达 · HTTP 200 · 发现 6 个模型", latency: "0.3s", time: "2 分钟前", stale: false, foot: true };
    },
    remove(s) {
      s.w = baseWorld(); addEnv(s.w, "ANTHROPIC_API_KEY", "sk-ant-4f2c9a7e1d3b5f6a8c0e2d4b");
      useOverride(s, { draft: false, baseUrl: "https://proxy.corp.local/anthropic", cred: "env", envName: "ANTHROPIC_API_KEY", overrides: '{\n  "claude-*": { "reasoning": false }\n}' });
      s.confirm = { kind: "remove-override", id: "anthropic" };
    },
    tag(s) {
      s.w = baseWorld();
      Object.assign(s.w.configured.anthropic, { overridden: true });
      s.providerId = "anthropic";
    }
  },
  "H-08": {
    available(s) { s.w = baseWorld(); s.providerId = "ollama"; },
    stopped(s) { s.w = baseWorld(); s.w.local.ollama = { state: "off" }; s.providerId = "ollama"; },
    undetectable(s) { s.w = baseWorld(); s.w.local.ollama = { state: "err" }; s.providerId = "ollama"; }
  },
  "H-09": {
    new(s) { s.w = baseWorld(); s.c = corpCfg({ draft: false }); s.providerId = "corp-gw"; s.drawer = mkDrawer({ mode: "new", modelId: null, f: emptyModelF() }); s.focusKey = "drawer.f.id"; },
    edit(s) { s.w = baseWorld(); s.c = corpCfg({ draft: false }); s.providerId = "corp-gw"; const f = modelToF(s.w.manual["corp-gw"][0]); s.drawer = mkDrawer({ f: f, orig: clone(f) }); },
    cost(s) { s.w = baseWorld(); s.c = corpCfg({ draft: false }); s.providerId = "corp-gw"; const f = modelToF(s.w.manual["corp-gw"][0]); f.cost = { input: "1.25", output: "10", cacheRead: "", cacheWrite: "" }; s.drawer = mkDrawer({ tab: "ability", f: f, orig: clone(f) }); },
    "thinking-error"(s) { s.w = baseWorld(); s.c = corpCfg({ draft: false }); s.providerId = "corp-gw"; const f = modelToF(s.w.manual["corp-gw"][0]); f.thinking = { on: true, mode: "effort", efforts: [], defaultLevel: "", supportsDisplay: false, requiresEffort: false }; s.drawer = mkDrawer({ tab: "ability", f: f, orig: clone(f) }); },
    kind(s) { s.w = baseWorld(); s.c = corpCfg({ draft: false }); s.providerId = "corp-gw"; const f = modelToF(s.w.manual["corp-gw"][0]); s.drawer = mkDrawer({ f: f, orig: clone(f), kindOpen: true }); },
    advanced(s) { s.w = baseWorld(); s.c = corpCfg({ draft: false }); s.providerId = "corp-gw"; const f = modelToF(s.w.manual["corp-gw"][0]); s.drawer = mkDrawer({ tab: "advanced", f: f, orig: clone(f) }); },
    narrow(s) { s.w = baseWorld(); s.c = corpCfg({ draft: false }); s.providerId = "corp-gw"; const f = modelToF(s.w.manual["corp-gw"][0]); s.drawer = mkDrawer({ f: f, orig: clone(f) }); }
  },
  "H-10": {
    default(s) { prepImport(s, { sel: ["gpt-5-mini", "claude-sonnet-4-6", "gemini-2.5-pro"] }); },
    search(s) { prepImport(s, { sel: ["gpt-5-mini", "claude-sonnet-4-6", "gemini-2.5-pro"], query: "qwen" }); },
    expanded(s) { prepImport(s, { sel: ["gpt-5-mini", "claude-sonnet-4-6", "gemini-2.5-pro"], expanded: "gpt-5-mini" }); },
    existing(s) { prepImport(s, { sel: ["gpt-5-mini"], expanded: "claude-opus-4-5" }); },
    all(s) { prepImport(s, { sel: allImportable("corp-gw") }); S.imp.sel = allImportable("corp-gw"); },
    builtin(s) { prepImport(s, { builtin: true, sel: [], expanded: null }); }
  },
  "H-11": {
    loading(s) { s.w = baseWorld(); s.tab = "catalog"; s.catUI.loading = true; s.w.cat = { status: "loading", models: 0, warns: 0, refresh: "—" }; },
    warn(s) { s.w = baseWorld(); s.tab = "catalog"; s.w.cat = { status: "warn", models: 42, warns: 2, refresh: "12 分钟前" }; s.catUI.expanded = ["a1"]; },
    ok(s) { s.w = baseWorld(); s.tab = "catalog"; },
    empty(s) { s.w = baseWorld(); s.tab = "catalog"; s.w.cat = { status: "ok", models: 0, warns: 0, refresh: "2 分钟前" }; s.catUI.empty = true; },
    "no-results"(s) { s.w = baseWorld(); s.tab = "catalog"; s.catUI.query = "claude"; s.catUI.provider = "deepseek"; },
    refreshing(s) { s.w = baseWorld(); s.tab = "catalog"; s.w.cat = { status: "warn", models: 42, warns: 2, refresh: "12 分钟前" }; s.catUI.refreshing = true; }
  },
  "H-12": {
    default(s) { s.w = baseWorld(); s.tab = "env"; },
    revealed(s) { s.w = baseWorld(); s.tab = "env"; s.envUI.revealed = { DEEPSEEK_API_KEY: true }; },
    adding(s) { s.w = baseWorld(); delEnv(s.w, "DEEPSEEK_API_KEY"); s.tab = "env"; s.envUI = { adding: true, name: "deep", value: "", candOpen: true, revealed: {}, edit: null }; },
    invalid(s) { s.w = baseWorld(); s.tab = "env"; s.envUI = { adding: true, name: "1BAD-NAME", value: "abc", candOpen: false, revealed: {}, edit: null }; },
    reserved(s) { s.w = baseWorld(); s.tab = "env"; s.envUI = { adding: true, name: "PI_CONFIG_ROOT", value: "abc", candOpen: false, revealed: {}, edit: null }; },
    "delete-ref"(s) { s.w = baseWorld(); s.tab = "env"; s.confirm = { kind: "delete-env", name: "DEEPSEEK_API_KEY" }; },
    system(s) { s.w = baseWorld(); s.tab = "env"; s.w.sysEnv = ["OPENAI_API_KEY", "DEEPSEEK_API_KEY", "GEMINI_API_KEY"]; }
  },
  "H-13": {
    normal(s) { s.w = baseWorld(); s.tab = "diag"; },
    pass(s) { s.w = baseWorld(); s.tab = "diag"; s.diagUI.result = "pass"; },
    fail(s) { s.w = baseWorld(); s.tab = "diag"; s.diagUI.result = "fail"; },
    draft(s) { s.w = baseWorld(); s.tab = "diag"; s.diagUI.preview = "draft"; s.dirty = true; },
    plain(s) { s.w = baseWorld(); s.tab = "diag"; s.diagUI.plain = true; },
    empty(s) { s.w = baseWorld(); s.tab = "diag"; s.diagUI.empty = true; },
    validating(s) { s.w = baseWorld(); s.tab = "diag"; s.diagUI.validating = true; }
  },
  "H-14": {
    overview(s) { s.w = baseWorld(); s.gal.focus = ""; },
    errors(s) { s.w = baseWorld(); s.gal.focus = "gal-errors"; },
    results(s) { s.w = baseWorld(); s.gal.focus = "gal-results"; },
    "confirm-danger"(s) { s.w = baseWorld(); s.gal.focus = "gal-confirm"; s.confirm = { kind: "danger-demo" }; },
    "confirm-normal"(s) { s.w = baseWorld(); s.gal.focus = "gal-confirm"; s.confirm = { kind: "normal-demo" }; },
    toasts(s) { s.w = baseWorld(); s.gal.focus = "gal-toasts"; },
    yaml(s) { s.w = baseWorld(); s.gal.focus = "gal-yaml"; s.yaml = { plain: false, scope: "diag" }; }
  },
  "H-15": {
    menu(s) { s.w = baseWorld(); s.providerId = "anthropic"; s.tplMenu = true; },
    override(s) { s.w = baseWorld(); s.providerId = "anthropic"; s.tplMenu = true; s.tplOverride = true; }
  },
  "H-16": {
    "p0-empty"(s) { s.w = baseWorld(); s.picker = { open: true, mode: "empty", query: "", selected: "", current: "" }; },
    "p0-error"(s) { s.w = baseWorld(); s.picker = { open: true, mode: "error", query: "", selected: "deepseek/deepseek-v4.1-flash", current: "deepseek-v4.1-flash" }; },
    p1(s) { s.w = baseWorld(); s.picker = { open: true, mode: "p1", query: "", selected: "deepseek/deepseek-v4.1-flash", current: "deepseek-v4.1-flash" }; },
    "p1-search"(s) { s.w = baseWorld(); s.picker = { open: true, mode: "p1", query: "claude", selected: "deepseek/deepseek-v4.1-flash", current: "deepseek-v4.1-flash" }; },
    closed(s) { s.w = baseWorld(); s.picker = { open: false, mode: "p1", query: "", selected: "deepseek/deepseek-v4.1-flash", current: "deepseek-v4.1-flash" }; }
  }
};

function applyPreset(screenId, variantId) {
  const scr = SCREENS.find((x) => x.id === screenId) || SCREENS[0];
  const v = scr.variants.find((x) => x.id === variantId) || scr.variants[0];
  S.screen = scr.id;
  S.variant = v.id;
  S.scene = scr.id === "H-14" ? "gallery" : scr.id === "H-16" ? "picker" : "settings";
  resetTransient();
  S.w = baseWorld();
  S.kernelReady = true;
  const fn = PRESETS[scr.id] && PRESETS[scr.id][v.id];
  if (fn) fn(S);
  if (S.scene === "picker" && !S.picker) S.picker = { open: true, mode: "p1", query: "", selected: "deepseek/deepseek-v4.1-flash", current: "deepseek-v4.1-flash" };
  if (S.width === 760 && ["H-02", "H-03", "H-04", "H-05", "H-06", "H-07", "H-08"].indexOf(scr.id) >= 0) S.mobileDetail = true;
}

/* ============ 6. rendering · shared components ============ */
function provOf(id) {
  if (BY_ID[id]) return BY_ID[id];
  const cfg = S.w && S.w.configured ? S.w.configured[id] : null;
  if (cfg && cfg.prov) return cfg.prov;
  if (S.w && S.w.drafts) { const d = S.w.drafts.find((x) => x.id === id); if (d) return customProv(id, d.name); }
  return customProv(id, id);
}
function tag(text, tone, iconName, extra) {
  return '<span class="tag is-' + (tone || "muted") + (extra ? " " + extra : "") + '">' + (iconName ? ic(iconName, 11) : "") + text + "</span>";
}
function pdot(tone) { return '<span class="pdot ' + (tone || "muted") + '" aria-hidden="true"></span>'; }
function mainTag(cfg) {
  return '<span class="tag is-' + cfg.tone + '">' + ic(cfg.icon || "circle-dot", 11) + esc(cfg.main) + "</span>";
}
function btn(label, opts) {
  opts = opts || {};
  const a = [];
  if (opts.action) a.push('data-action="' + opts.action + '"');
  if (opts.disabled) a.push("disabled");
  if (opts.title) a.push('title="' + esc(opts.title) + '"');
  if (opts.focus) a.push('data-focus="' + opts.focus + '"');
  if (opts.id) a.push('id="' + opts.id + '"');
  if (opts.aria) a.push(opts.aria);
  Object.keys(opts.data || {}).forEach((k) => a.push('data-' + k + '="' + esc(opts.data[k]) + '"'));
  return '<button type="button" class="btn btn-' + (opts.kind || "outline") + (opts.size ? " btn-" + opts.size : "") + (opts.cls ? " " + opts.cls : "") + '" ' + a.join(" ") + ">" +
    (opts.icon ? ic(opts.icon, opts.size === "sm" ? 12 : 13, opts.spin ? "spin" : "") : "") + (label != null ? "<span>" + label + "</span>" : "") + "</button>";
}
function iconBtn(iconName, label, action, opts) {
  opts = opts || {};
  const a = [];
  if (action) a.push('data-action="' + action + '"');
  if (opts.disabled) a.push("disabled");
  Object.keys(opts.data || {}).forEach((k) => a.push('data-' + k + '="' + esc(opts.data[k]) + '"'));
  if (opts.attrs) a.push(opts.attrs);
  return '<button type="button" class="icon-btn' + (opts.cls ? " " + opts.cls : "") + '" aria-label="' + esc(label) + '" title="' + esc(label) + '" ' + a.join(" ") + ">" + ic(iconName, opts.size || 15, opts.spin ? "spin" : "") + "</button>";
}
function sel(bind, value, items, opts) {
  opts = opts || {};
  let inner = "";
  if (opts.placeholder != null) inner += '<option value="">' + esc(opts.placeholder) + "</option>";
  (items || []).forEach((it) => {
    if (it.group) {
      inner += '<optgroup label="' + esc(it.group) + '">' + it.options.map((o) => '<option value="' + esc(o.value) + '"' + (String(o.value) === String(value) ? " selected" : "") + ">" + esc(o.label) + "</option>").join("") + "</optgroup>";
    } else {
      inner += '<option value="' + esc(it.value) + '"' + (String(it.value) === String(value) ? " selected" : "") + ">" + esc(it.label) + "</option>";
    }
  });
  return '<span class="sel-wrap ' + (opts.cls || "") + '"><select class="select ' + (opts.cls || "") + '" ' + (bind ? 'data-change="' + bind + '"' : "") + " " + (opts.focus ? 'data-focus="' + opts.focus + '"' : "") + " " + (opts.ariaLabel ? 'aria-label="' + esc(opts.ariaLabel) + '"' : "") + " " + (opts.attrs || "") + ">" + inner + "</select>" + ic("chevron-down", 12, "sel-ic") + "</span>";
}
function emptyState(iconName, title, desc, actions, cls) {
  return '<div class="empty-state ' + (cls || "") + '"><span class="es-ic">' + ic(iconName, 18) + "</span><strong>" + title + "</strong>" + (desc ? "<p>" + desc + "</p>" : "") + (actions ? '<div class="es-actions">' + actions + "</div>" : "") + "</div>";
}
function fieldWrap(label, control, hint, cls) {
  return '<div class="field ' + (cls || "") + '"><div class="flabel">' + label + "</div>" + control + (hint ? '<div class="fhint">' + hint + "</div>" : "") + "</div>";
}
function capsHtml(caps, max) {
  const list = (caps || []).slice(0, max || 6);
  return list.map((c) => {
    if (c === "reasoning") return '<span class="mcap">推理</span>';
    if (c === "image") return '<span class="mcap">图片</span>';
    if (c === "tools") return '<span class="mcap">工具</span>';
    if (c.indexOf("think:") === 0) return '<span class="mcap is-accent">思考 ' + esc(c.slice(6)) + "</span>";
    return '<span class="mcap">' + esc(c) + "</span>";
  }).join("");
}
function priceTag(price) {
  const map = { "按量": "is-info", "订阅": "is-accent", "免费": "is-ok", "未标注": "is-plain" };
  return '<span class="tag ' + (map[price] || "is-plain") + ' is-sm">' + esc(price || "未标注") + "</span>";
}
function copyIdBtn(id) {
  return '<button type="button" class="icon-btn is-sm" data-action="copy" data-text="' + esc(id) + '" aria-label="复制 ID" title="复制 ID">' + ic("copy", 12) + "</button>";
}
function switchHtml(bind, checked, label, attrs) {
  return '<label class="switch"><input type="checkbox" ' + (bind ? 'data-change="' + bind + '"' : "") + " " + (attrs || "") + (checked ? " checked" : "") + ' aria-label="' + esc(label) + '"><span class="sw-track"></span></label>';
}

/* ---------- YAML rendering ---------- */
function hlYaml(line) {
  if (/^\s*#/.test(line)) return '<span class="c-comment">' + esc(line) + "</span>";
  const m = line.match(/^(\s*(?:- )?)([^:#]+?)(:)(\s?)(.*)$/);
  if (!m) return esc(line);
  const val = m[5];
  let vh = esc(val);
  if (val.indexOf("••••") >= 0) vh = '<span class="c-mask">' + esc(val) + "</span>";
  else if (/^".*"$/.test(val) || /^\[.*\]$/.test(val) || /^\{.*\}$/.test(val)) vh = '<span class="c-str">' + esc(val) + "</span>";
  else if (/^-?\d+(\.\d+)?$/.test(val)) vh = '<span class="c-num">' + esc(val) + "</span>";
  return esc(m[1]) + '<span class="c-key">' + esc(m[2]) + "</span>" + esc(m[3]) + esc(m[4]) + vh;
}
function codeBlock(lines, opts) {
  opts = opts || {};
  const arr = Array.isArray(lines) ? lines : String(lines).split("\n");
  return '<div class="code" role="region" ' + (opts.label ? 'aria-label="' + esc(opts.label) + '"' : "") + ">" + arr.map((l, i) =>
    '<div class="code-line' + (opts.addLines && opts.addLines.indexOf(i) >= 0 ? " is-add" : "") + '"><span class="code-ln" aria-hidden="true">' + (i + 1) + '</span><span class="code-tx">' + hlYaml(l) + "</span></div>"
  ).join("") + "</div>";
}

const YAML_BASE = [
  "# Generated by OmpBuddy from settings.json. Manual edits will be overwritten.",
  "providers:",
  '  "anthropic":',
  '    baseUrl: "https://proxy.corp.local/anthropic"',
  '    modelOverrides: {"claude-*":{"reasoning":false}}',
  '  "corp-gw":',
  '    baseUrl: "https://gw.corp.local/v1"',
  '    api: "openai-completions"',
  '    apiKey: "CORP_GW_KEY"',
  '    headers: {"X-Corp-Tenant":"platform"}',
  '    discovery: {"type":"openai-models-list","timeoutMs":3000}',
  "    models:",
  '      - id: "gpt-5"',
  "        contextWindow: 400000",
  "        maxTokens: 128000",
  '        input: ["text","image"]',
  '      - id: "claude-opus-4-5"',
  '      - id: "qwen3-coder"'
];
const YAML_SECRETS = [
  '  "my-gateway":',
  '    baseUrl: "https://gw.corp.local/v1"',
  '    api: "openai-completions"',
  '    apiKey: "sk-••••••••••••"',
  '    headers: {"X-Api-Token":"••••••","X-Corp-Tenant":"platform"}'
];
const YAML_SECRETS_PLAIN = [
  '  "my-gateway":',
  '    baseUrl: "https://gw.corp.local/v1"',
  '    api: "openai-completions"',
  '    apiKey: "sk-live-7Hq2Lm9Xr4Tz8Kp1"',
  '    headers: {"X-Api-Token":"tok_5f3a9c7d51e8b4a1","X-Corp-Tenant":"platform"}'
];
function yamlLines(plain, draft) {
  let lines = YAML_BASE.slice();
  if (draft) {
    lines.splice(14, 0, "        maxContextWindow: 400000");
  }
  return lines.concat(plain ? YAML_SECRETS_PLAIN : YAML_SECRETS);
}
function yamlSnippet(c) {
  const id = (c && c.id) || "my-gateway";
  const base = (c && c.baseUrl) || "https://api.example.com/v1";
  const lines = ['  "' + id + '":', '    baseUrl: "' + base + '"'];
  if (c && c.mode === "override") {
    if (c.overrides && c.overrides.trim()) lines.push('    modelOverrides: ' + c.overrides.replace(/\s+/g, " ").trim());
    else lines.push('    # 仅输出你填写的覆盖字段');
    if (c.envName) lines.push('    apiKey: "' + c.envName + '"');
    return lines;
  }
  if (c && c.api) lines.push('    api: "' + c.api + '"');
  if (c && c.cred === "env" && c.envName) lines.push('    apiKey: "' + c.envName + '"');
  else if (c && c.cred === "key" && c.key) lines.push('    apiKey: "sk-••••••••••••"');
  else if (c && c.cred === "command" && c.cmd) lines.push('    apiKey: "' + c.cmd + '"');
  else if (c && c.cred === "none") lines.push("    auth: none");
  if (c && c.discOn && c.discType) lines.push('    discovery: {"type":"' + c.discType + '"}');
  const models = (S.w.manual && S.w.manual[(c && c.id) || "corp-gw"]) || [];
  if (models.length && c && !c.draft) {
    lines.push("    models:");
    models.slice(0, 3).forEach((m) => {
      lines.push('      - id: "' + m.id + '"');
      if (m.explicit && m.explicit.contextWindow) lines.push("        contextWindow: " + m.explicit.contextWindow);
      if (m.explicit && m.explicit.maxTokens) lines.push("        maxTokens: " + m.explicit.maxTokens);
    });
  }
  return lines;
}

/* ---------- result card (S-17 C) ---------- */
function resultCard(h, opts) {
  opts = opts || {};
  if (!h) return "";
  if (h.status === "none") {
    return '<div class="rescard is-muted"><div class="rescard-head"><span class="rescard-ic">' + ic("clock", 14) + '</span><span class="rescard-title">尚未测试</span><span class="rescard-meta">' + esc(h.time || "") + "</span></div>" +
      '<div class="rescard-body">还没有运行过连接测试。测试只验证端点与凭据，不会改动配置。</div>' +
      '<div class="rescard-actions">' + btn("测试连接", { action: "test-conn", kind: "outline", size: "sm", icon: "play", data: { id: opts.id || "" } }) + "</div></div>";
  }
  const skip = h.status === "skipped";
  const ok = h.status === "ok";
  const tone = ok ? "is-ok" : skip ? "is-warn" : "is-err";
  const iconName = ok ? "check-circle" : skip ? "alert-triangle" : "x-circle";
  const meta = [h.latency, h.time].filter(Boolean).join(" · ");
  let html = '<div class="rescard ' + tone + '" role="status" aria-live="polite">';
  html += '<div class="rescard-head"><span class="rescard-ic">' + ic(iconName, 14) + '</span><span class="rescard-title">' + esc(h.title || "") + "</span>" + (meta ? '<span class="rescard-meta">· ' + esc(meta) + "</span>" : "") + (h.code ? tag(h.code, "outline is-mono is-sm", null, "") : "") + "</div>";
  if (h.body) html += '<div class="rescard-body">' + (h.status === "fail" ? '<b>建议：</b>' : "") + h.body + "</div>";
  if (h.stale) html += '<div class="rescard-stale">' + ic("clock", 12) + "结果已过期（配置已更改）</div>";
  if (!opts.static) {
    html += '<div class="rescard-actions">' + btn("重新测试", { action: "test-conn", kind: "outline", size: "sm", icon: "refresh", data: { id: opts.id || "" } }) + (h.status === "fail" ? btn("复制错误", { action: "copy", kind: "ghost", size: "sm", icon: "copy", data: { text: (h.code ? h.code + " · " : "") + (h.title || "") + " " + (h.body || "") } }) : "") + "</div>";
  }
  if (h.foot) html += '<div class="rescard-foot">连接测试由 OmpBuddy 发起，网络环境可能与对话内核不同。</div>';
  html += "</div>";
  return html;
}

/* ============ 6.1 toolbar / stage / spec panel ============ */
function renderToolbar() {
  const scr = SCREENS.find((x) => x.id === S.screen);
  const opts = SCREENS.map((sc) => '<option value="' + sc.id + '"' + (sc.id === S.screen ? " selected" : "") + ">" + sc.id + " · " + esc(sc.title) + "</option>").join("");
  const vopts = scr.variants.map((v) => '<option value="' + v.id + '"' + (v.id === S.variant ? " selected" : "") + ">" + esc(v.label) + "</option>").join("");
  return '<header class="proto-bar">' +
    '<div class="pb-brand"><span class="pb-logo">' + LOGO_SVG + '</span><div><strong>OmpBuddy · 模型与服务商 v2</strong><small>高保真交互原型 · 设计稿外壳（非产品 UI）</small></div></div>' +
    '<div class="pb-ctl">' +
    '<label class="pb-field">屏幕<select class="pb-select" data-change="tb-screen" data-focus="tb.screen" aria-label="选择屏幕">' + opts + "</select></label>" +
    '<label class="pb-field">状态<select class="pb-select" data-change="tb-variant" data-focus="tb.variant" aria-label="选择状态变体">' + vopts + "</select></label>" +
    '<div class="pb-field">主题<div class="pb-seg" role="group" aria-label="主题">' +
    '<button type="button" class="' + (S.mode === "light" ? "is-on" : "") + '" data-action="set-mode" data-mode="light">浅色</button>' +
    '<button type="button" class="' + (S.mode === "dark" ? "is-on" : "") + '" data-action="set-mode" data-mode="dark">深色</button></div></div>' +
    '<div class="pb-field">窗口<div class="pb-seg" role="group" aria-label="窗口尺寸">' +
    [[1040, "1040×700"], [920, "920×640"], [760, "760 窄屏"]].map(([w, l]) => '<button type="button" class="' + (S.width === w ? "is-on" : "") + '" data-action="set-width" data-w="' + w + '">' + l + "</button>").join("") +
    "</div></div>" +
    '<label class="pb-check"><input type="checkbox" data-change="tb-notes" data-focus="tb.notes"' + (S.notes ? " checked" : "") + "> 显示设计标注</label>" +
    "</div></header>";
}

function renderStage() {
  const w = S.width, h = w === 1040 ? 700 : 640;
  let content = "", doc = "设置";
  if (S.scene === "gallery") { content = renderGallery(); doc = "全局组件 · 设计标注"; }
  else if (S.scene === "picker") { content = renderPickerScene(); doc = "工作区 · 模型选择器"; }
  else content = renderSettings();
  return '<div class="stage">' +
    '<div class="sim-window" data-win="' + w + '" style="--win-w:' + w + "px;--win-h:" + h + 'px">' +
    '<div class="sim-titlebar"><span class="stb-logo">' + LOGO_SVG + '</span><span class="stb-title">OmpBuddy</span><span class="stb-sep"></span><span class="stb-doc">' + esc(doc) + '</span><span class="stb-spacer"></span><span class="stb-win" aria-hidden="true"><span>—</span><span>▢</span><span>✕</span></span></div>' +
    '<div class="sim-content">' + content + renderOverlays() + renderToasts() + "</div>" +
    "</div>" +
    (S.notes ? specPanelHtml() : "") +
    "</div>";
}

/* ============ 6.2 settings shell ============ */
const NAV_MAIN = [["palette", "外观"], ["sliders", "通用"], ["cpu", "模型与密钥"], ["shield", "工具与权限"], ["folder", "数据与目录"], ["info", "关于"]];
const NAV_OMP = [["palette", "omp 外观"], ["cpu", "模型"], ["message", "交互"], ["layers", "上下文"], ["brain", "记忆"], ["file-text", "文件"], ["terminal", "终端"], ["wrench", "工具"], ["list-checks", "任务"], ["server", "服务商"], ["braces", "高级键"]];
const MODEL_GROUPS = [
  { group: "DeepSeek", options: [["deepseek/deepseek-v4.1-flash", "Flash"], ["deepseek/deepseek-reasoner", "Reasoner"]] },
  { group: "Anthropic", options: [["anthropic/claude-opus-4-5", "Opus 4.5"], ["anthropic/claude-sonnet-4-6", "Sonnet 4.6"]] },
  { group: "OpenAI", options: [["openai/gpt-5", "GPT-5"], ["openai/gpt-5-mini", "GPT-5 mini"]] },
  { group: "公司网关", options: [["corp-gw/gpt-5", "GPT-5"], ["corp-gw/claude-opus-4-5", "Opus 4.5"], ["corp-gw/qwen3-coder", "Qwen3 Coder"]] },
  { group: "Ollama", options: [["ollama/qwen3-coder:30b", "Qwen3 30B"], ["ollama/llama3.2:latest", "Llama 3.2"]] }
];

function renderNav() {
  const item = (iconName, label, active, extra) =>
    '<button type="button" class="settings-nav-item' + (active ? " is-active" : "") + '" ' + (active ? 'aria-current="page"' : 'data-action="nav-stub"') + ">" + ic(iconName, 15) + "<span>" + esc(label) + "</span>" + (extra || "") + "</button>";
  return '<aside class="settings-nav" aria-label="设置导航">' +
    '<div class="settings-nav-title"><span class="sn-logo">' + LOGO_SVG + "</span>设置</div>" +
    NAV_MAIN.map(([i, l]) => item(i, l, l === "模型与密钥")).join("") +
    '<div class="settings-nav-divider">omp 设置</div>' +
    NAV_OMP.map(([i, l]) => item(i, l, false)).join("") +
    "</aside>";
}

function renderTopbar() {
  const w = S.w, c = w.cat;
  const cur = w.defaultModel || "";
  let opts = '<option value=""' + (cur ? "" : " selected") + ">未设置默认模型（继承 omp 自动选择）</option>";
  MODEL_GROUPS.forEach((g) => {
    opts += '<optgroup label="' + esc(g.group) + '">' + g.options.map(([v, n]) => '<option value="' + esc(v) + '"' + (v === cur ? " selected" : "") + ">" + esc(v + " · " + n) + "</option>").join("") + "</optgroup>";
  });
  let st;
  if (c.status === "ok") st = '<span class="mdl-dot is-ok"></span><span><b>正常</b> · ' + c.models + " 个对话模型 · 0 条告警</span>";
  else if (c.status === "warn") st = '<span class="mdl-dot is-warn"></span><span><b>' + c.warns + " 条告警</b> · " + c.models + " 个对话模型</span>";
  else if (c.status === "error") st = '<span class="mdl-dot is-err"></span><span><b>目录不可用</b> · 重试</span>';
  else st = '<span class="mdl-dot is-muted"></span><span>正在读取模型目录…</span>';
  const busy = c.status === "loading" || S.catUI.refreshing || S.refreshing;
  return '<div class="mdl-topbar">' +
    '<div class="tb-left"><label class="tb-label" for="tb-default-model">默认模型</label>' +
    '<span class="tb-select-wrap"><select id="tb-default-model" class="tb-select' + (cur ? "" : " is-empty") + '" data-change="default-model" data-focus="tb.default">' + opts + "</select>" + ic("chevron-down", 14, "tb-sel-ic") + "</span></div>" +
    '<div class="tb-right">' +
    '<button type="button" class="tb-status is-' + c.status + '" data-action="tb-status" title="' + (c.status === "error" ? "重试读取模型目录" : "查看模型目录") + '">' + st + "</button>" +
    '<span class="tb-refresh-at">上次刷新 ' + esc(c.refresh || "—") + "</span>" +
    btn(busy ? "刷新中…" : "刷新模型目录", { action: "refresh-catalog", kind: "ghost", size: "sm", icon: "refresh", spin: busy, disabled: busy }) +
    "</div>" +
    '<div class="tb-hint">来自 omp 设置 <code>modelRoles.default</code>；其它角色在「角色与预设」中配置。</div></div>';
}

function renderErrorBar() {
  const e = S.errorBar;
  if (!e) return "";
  const items = (e.items || []).map((it) => '<div class="errbar-item"><span class="eb-bullet"></span><span class="eb-text">' + it + "</span>" + (e.locate ? '<button type="button" class="eb-locate" data-action="errbar-locate">定位 ' + ic("arrow-right", 11) + "</button>" : "") + "</div>").join("");
  return '<div class="errbar" role="alert" aria-live="assertive">' +
    '<div class="errbar-head"><span class="eb-ic">' + ic("alert-circle", 15) + '</span><span class="errbar-title">' + esc(e.title || "模型配置校验失败") + "</span>" +
    '<button type="button" class="errbar-toggle" data-action="errbar-toggle" aria-expanded="' + (e.open ? "true" : "false") + '">' + (e.open ? "收起详情" : "展开详情") + ic(e.open ? "chevron-up" : "chevron-down", 12) + "</button></div>" +
    (items ? '<div class="errbar-items">' + items + "</div>" : "") +
    (e.open ? '<div class="errbar-rawbar"><span>omp 原文（已脱敏）</span><button type="button" class="lnk-btn" data-action="copy" data-copy="errbar">复制原文</button></div><pre class="errbar-raw">' + esc(e.raw || "") + "</pre>" : "") +
    "</div>";
}

function renderTabbar() {
  const w = S.w;
  const tabs = [
    { id: "providers", label: "服务商" },
    { id: "catalog", label: "模型目录", count: w.cat.models || null, warn: w.cat.warns || 0 },
    { id: "roles", label: "角色与预设" },
    { id: "env", label: "环境变量", count: w.env.length || 0 },
    { id: "diag", label: "诊断与备份" }
  ];
  let html = '<div class="mdl-tabbar"><div class="mdl-tabs" role="tablist" aria-label="模型设置">' + tabs.map((t) =>
    '<button type="button" role="tab" aria-selected="' + (S.tab === t.id) + '" class="mdl-tab' + (S.tab === t.id ? " is-active" : "") + '" data-action="tab" data-tab="' + t.id + '">' + esc(t.label) +
    (t.count != null ? '<span class="tab-count' + (t.warn ? " is-warn" : "") + '">' + t.count + "</span>" : "") + "</button>").join("") + "</div>";
  html += '<div class="mdl-tabbar-actions">';
  if (S.tab === "providers") {
    html += '<button type="button" class="btn btn-primary" data-action="toggle-tpl" aria-haspopup="menu" aria-expanded="' + (S.tplMenu ? "true" : "false") + '" data-focus="tb.add">' + ic("plus", 14) + "添加服务商" + ic("chevron-down", 12) + "</button>";
    if (S.tplMenu) html += renderTemplateMenu();
  } else if (S.tab === "catalog") {
    html += btn("刷新模型目录", { action: "refresh-catalog", kind: "ghost", icon: "refresh", spin: S.catUI.refreshing || w.cat.status === "loading", disabled: S.catUI.refreshing || w.cat.status === "loading" });
  } else if (S.tab === "env") {
    html += btn("添加变量", { action: "env-add", kind: "soft", icon: "plus" });
  }
  html += "</div></div>";
  return html;
}

function renderFooter() {
  const dirty = S.dirty || S.w.dirty;
  return '<footer class="settings-foot">' +
    (dirty ? '<span class="foot-dirty"><span class="fd-dot"></span>有未保存的更改</span>' : "") +
    '<span class="foot-note">修改服务商或环境变量后保存将重启模型内核，进行中的生成会中断。</span>' +
    btn("取消", { action: "cancel-save", kind: "ghost", disabled: S.saving }) +
    btn(S.saving ? "保存中…" : "保存", { action: "save", kind: "primary", icon: S.saving ? "loader" : null, spin: S.saving, disabled: S.saving }) +
    "</footer>";
}

function renderSettings() {
  return '<div class="settings-modal" role="dialog" aria-modal="true" aria-label="设置">' +
    renderNav() +
    '<section class="settings-content">' +
    '<div class="settings-head"><div class="settings-title">模型与密钥</div>' + iconBtn("x", "关闭设置", "close-settings", { size: 16 }) + "</div>" +
    '<div class="settings-body" id="settings-body">' + renderTopbar() + renderErrorBar() + renderTabbar() + '<div class="tab-panel" role="tabpanel" id="tab-panel">' + renderTabBody() + "</div></div>" +
    renderFooter() +
    "</section></div>";
}
function renderTabBody() {
  switch (S.tab) {
    case "providers": return renderProviders();
    case "catalog": return renderCatalogTab();
    case "roles": return renderRolesTab();
    case "env": return renderEnvTab();
    case "diag": return renderDiagTab();
    default: return "";
  }
}

/* ============ 6.3 providers: master list ============ */
function provSearchText(p) {
  const cfg = S.w.configured[p.id];
  const name = cfg && cfg.prov ? cfg.prov.name : p.name;
  return [p.id, p.name || "", name || "", (p.env || []).join(" "), p.kw || "", p.desc || ""].join(" ").toLowerCase();
}
function allEntries() {
  const list = CATALOG.concat(LOCAL_ENGINES);
  Object.keys(S.w.configured).forEach((id) => {
    const cfg = S.w.configured[id];
    if (cfg.prov && !BY_ID[id] && !list.some((x) => x.id === id)) list.push(cfg.prov);
  });
  return list;
}
function localStateText(id) {
  const st = S.w.local[id] || { state: "off" };
  if (st.state === "ok") return "可用 · " + (st.count || 0) + " 个模型";
  if (st.state === "err") return "无法检测";
  return "未检测到（未运行）";
}
function pitemHtml(p) {
  const w = S.w, id = p.id, cfg = w.configured[id], local = w.local[id];
  const active = S.providerId === id;
  let sub = "", side = "";
  if (cfg) {
    const h = w.health[id];
    if (cfg.kind === "override") {
      sub = "覆盖中 · " + (cfg.badge || "已保存") + (h && h.status === "fail" ? " · 测试失败" : "");
      side = h && h.status === "fail" ? pdot("err") : pdot(cfg.tone);
    } else if (cfg.kind === "custom") {
      sub = "自定义 · " + (cfg.badge || "可用") + (h && h.status === "fail" ? " · 测试失败" : "");
      side = h && h.status === "fail" ? pdot("err") : pdot(cfg.tone);
    } else if (cfg.quick) {
      sub = h ? (h.status === "fail" ? "未配置 · 测试失败" : "未配置 · 上次测试通过") : "未配置";
      side = pdot(h ? (h.status === "fail" ? "err" : "ok") : "muted");
    } else {
      sub = (cfg.badge || cfg.main) + (h && h.status === "fail" ? " · 测试失败" : "");
      side = h && h.status === "fail" ? pdot("err") : pdot(cfg.tone);
    }
  } else if (local) {
    sub = localStateText(id);
    side = pdot(local.state === "ok" ? "ok" : local.state === "err" ? "warn" : "muted");
  } else {
    sub = (p.env && p.env.length) ? p.env[0] : (p.login ? "账号登录" : "—");
    side = (p.login ? '<span class="mini">可登录</span>' : "");
  }
  return '<button type="button" class="pitem' + (active ? " is-active" : "") + '" data-action="select-provider" data-id="' + esc(id) + '" role="option" aria-selected="' + active + '">' +
    provAvatar(p) + '<span class="pitem-text"><strong>' + esc(p.name || id) + "</strong><small>" + esc(sub) + '</small></span><span class="pitem-side">' + side + "</span></button>";
}
function groupHead(key, label, count) {
  const collapsed = !!S.collapsed[key];
  return '<button type="button" class="pgroup-head" data-action="toggle-group" data-group="' + key + '" aria-expanded="' + (!collapsed) + '">' + ic("chevron-down", 12) + "<span>" + esc(label) + '</span><span class="pgroup-count">' + count + "</span></button>";
}
function renderProviderList() {
  const w = S.w, q = S.providerSearch.trim().toLowerCase();
  let html = '<div class="plist-search"><div class="input-wrap has-clear">' + ic("search", 14, "iw-ic") +
    '<input class="input" type="text" data-input="providerSearch" data-focus="providerSearch" placeholder="搜索服务商、ID 或环境变量" value="' + esc(S.providerSearch) + '" aria-label="搜索服务商" autocomplete="off" spellcheck="false">' +
    (S.providerSearch ? '<button type="button" class="icon-btn is-sm iw-clear" data-action="clear-provider-search" aria-label="清除搜索">' + ic("x", 12) + "</button>" : "") + "</div></div>";
  if (w.cat.status === "error") html += '<div class="plist-banner"><div class="alert is-warn">' + ic("alert-triangle", 13, "alert-ic") + '<div class="alert-body">服务商目录读取失败，部分条目可能缺失 · <button type="button" class="lnk-btn" data-action="retry-catalog">重试</button></div></div></div>';
  if (S.dirty) html += '<div class="plist-dirty"><i></i>有未保存的更改</div>';
  if (S.catUI.loading) {
    for (let i = 0; i < 8; i++) html += '<div class="plist-skel"><span class="skeleton"></span><span class="skeleton"></span></div>';
    html += '<div class="plist-foot">正在读取服务商目录…</div>';
    return html;
  }
  if (q) {
    const seen = {}, hits = [];
    allEntries().forEach((p) => { if (!seen[p.id] && provSearchText(p).indexOf(q) >= 0) { seen[p.id] = 1; hits.push(p); } });
    html += '<div class="pgroup"><div class="pgroup-head"><span>搜索结果</span><span class="pgroup-count">' + hits.length + '</span></div><div class="pgroup-body">';
    if (!hits.length) html += '<div class="plist-empty"><strong>没有匹配「' + esc(S.providerSearch.trim()) + '」的服务商</strong><span>试试服务商 ID 或环境变量名，例如 deepseek、DEEPSEEK_API_KEY。</span><button type="button" class="lnk-btn" data-action="clear-provider-search">清除搜索</button></div>';
    else html += hits.map(pitemHtml).join("");
    html += "</div></div>";
    return html;
  }
  /* 已配置 */
  const cfgs = w.order.filter((id) => w.configured[id]);
  let cbody = "";
  if (w.drafts) cbody += w.drafts.map((d) =>
    '<button type="button" class="pitem' + (S.providerId === d.id ? " is-active" : "") + '" data-action="select-provider" data-id="' + d.id + '"><span class="v-avatar is-custom">' + ic("cube", 13) + '</span><span class="pitem-text"><strong>' + esc(d.name) + "</strong><small>尚未保存</small></span><span class=\"pitem-side\"><span class=\"pdot warn\"></span></span></button>").join("");
  cfgs.forEach((id) => { const p = provOf(id); cbody += pitemHtml(p); });
  if (!cfgs.length && !w.drafts) cbody += '<div class="plist-empty"><strong>还没有接入服务商</strong><span>从下方「全部服务商」里选一个常用服务商，或添加自定义网关。</span><button type="button" class="lnk-btn" data-action="quick-pick" data-id="deepseek">选择 DeepSeek</button></div>';
  html += '<div class="pgroup' + (S.collapsed.configured ? " is-collapsed" : "") + '">' + groupHead("configured", "已配置", cfgs.length + (w.drafts ? w.drafts.length : 0)) + '<div class="pgroup-body">' + cbody + "</div></div>";
  /* 本地引擎 */
  let lbody = LOCAL_ENGINES.map(pitemHtml).join("");
  html += '<div class="pgroup' + (S.collapsed.local ? " is-collapsed" : "") + '">' + groupHead("local", "本地引擎", LOCAL_ENGINES.length) + '<div class="pgroup-body">' + lbody + "</div></div>";
  /* 全部服务商 */
  html += '<div class="pgroup"><div class="pgroup-head" style="pointer-events:none"><span>全部服务商</span><span class="pgroup-count">' + CATALOG.length + '</span></div><div class="pgroup-body">';
  CAT_ORDER.forEach((cat) => {
    const items = CATALOG.filter((p) => p.cat === cat);
    const collapsed = !!S.collapsed[cat];
    html += '<div class="pgroup' + (collapsed ? " is-collapsed" : "") + '">' + groupHead(cat, CAT_META[cat], items.length) + '<div class="pgroup-body">' + items.map(pitemHtml).join("") + "</div></div>";
  });
  html += "</div></div>";
  if (w.cat.status === "error") html += '<div class="plist-foot">当前显示内置最小静态目录（常用服务商与环境变量名）。</div>';
  return html;
}

/* ============ 6.4 providers: detail ============ */
const LOGIN_URL = "https://console.anthropic.com/oauth/authorize?client_id=omp-desktop&code_challenge=Xk2f9cR1v7Qp&redirect_uri=http%3A%2F%2Flocalhost%3A54545%2Fcallback";
const LOCAL_INFO = {
  ollama: { url: "http://127.0.0.1:11434", pull: "ollama pull llama3.2", doc: "查看 Ollama 文档" },
  "lm-studio": { url: "http://127.0.0.1:1234/v1", pull: "", doc: "查看 LM Studio 文档" },
  "llama-cpp": { url: "http://127.0.0.1:8080/v1", pull: "", doc: "查看 llama.cpp 文档" }
};
function stripSug(s) { return String(s || "").replace(/^建议：/, ""); }

function renderProviders() {
  return '<div class="mdl-provider-layout' + (S.mobileDetail ? " show-detail" : "") + '">' +
    '<aside class="plist" aria-label="服务商列表" role="listbox">' + renderProviderList() + "</aside>" +
    '<section class="pdetail-wrap">' + renderProviderDetail() + "</section></div>";
}
function renderProviderDetail() {
  const w = S.w, id = S.providerId;
  const back = '<button type="button" class="back-btn only-narrow" data-action="mobile-back">' + ic("chevron-left", 14) + "<span>服务商</span></button>";
  let inner;
  if (id === "__draft__") inner = renderCustomDetail();
  else if (w.local[id]) inner = renderLocalEngine(id);
  else if (w.configured[id]) {
    const cfg = w.configured[id];
    if (cfg.quick) inner = renderQuickSetup(BY_ID[id]);
    else if (cfg.kind === "custom") inner = renderCustomDetail();
    else if (cfg.kind === "override") inner = renderOverrideDetail();
    else inner = renderBuiltinDetail(id);
  } else if (BY_ID[id]) inner = renderQuickSetup(BY_ID[id]);
  else inner = '<div class="detail">' + emptyState("server", "选择一个服务商", "从左侧选择服务商查看详情，或点击右上角「添加服务商」创建自定义网关。") + "</div>";
  return '<div class="pdetail">' + back + inner + "</div>";
}

/* ---------- OAuth login status bar (S-05) ---------- */
function loginBar() {
  const l = S.login;
  if (!l) return "";
  const p = provOf(S.providerId);
  const name = esc(p.name || p.id);
  if (l.phase === "waiting") {
    return '<div class="login-bar" role="status" aria-live="polite"><span class="lb-ic">' + ic("loader", 15, "spin") + '</span><div class="lb-body"><div class="lb-title">正在等待浏览器授权…</div><div class="lb-text">已在浏览器打开授权页面，请完成登录。若没有自动打开，请复制以下链接：<br><code>' + LOGIN_URL + '</code></div></div><div class="lb-actions">' + btn("复制链接", { action: "login-copy", kind: "ghost", size: "sm", icon: "copy" }) + btn("取消", { action: "login-cancel", kind: "ghost", size: "sm" }) + "</div></div>";
  }
  if (l.phase === "risk" || l.phase === "input") {
    return '<div class="login-bar" role="status"><span class="lb-ic">' + ic("key", 15) + '</span><div class="lb-body"><div class="lb-title">正在登录 ' + name + '…</div><div class="lb-text">' + (l.phase === "risk" ? "请先在弹窗中阅读说明并输入 yes 确认。" : "请在弹窗中粘贴浏览器返回的授权码或完整回调地址。") + '</div></div><div class="lb-actions">' + btn("取消", { action: "login-cancel", kind: "ghost", size: "sm" }) + "</div></div>";
  }
  if (l.phase === "restricted") {
    return '<div class="login-bar is-warn" role="status"><span class="lb-ic">' + ic("alert-triangle", 15) + '</span><div class="lb-body"><div class="lb-title">该服务商需要终端交互才能登录，当前版本暂不支持在应用内完成。</div><div class="lb-alt">替代方案：使用该服务商的 API Key 接入（如果支持），或先在 omp 支持的终端环境完成登录后再回来刷新。</div></div></div>';
  }
  if (l.phase === "timeout") {
    return '<div class="login-bar is-err" role="alert"><span class="lb-ic">' + ic("x-circle", 15) + '</span><div class="lb-body"><div class="lb-title">登录超时（11 分钟），请重试</div><div class="lb-text">没有在等待时间内完成授权；可以重新发起登录，配置不会受影响。</div></div><div class="lb-actions">' + btn("重新登录", { action: "login", kind: "ghost", size: "sm", icon: "refresh" }) + btn("复制错误", { action: "copy", kind: "ghost", size: "sm", icon: "copy", data: { text: "登录超时（11 分钟），请重试" } }) + "</div></div>";
  }
  if (l.phase === "kernel") {
    return '<div class="login-bar is-warn" role="status"><span class="lb-ic">' + ic("alert-triangle", 15) + '</span><div class="lb-body"><div class="lb-title">无法启动对话内核</div><div class="lb-text">无法启动对话内核，请先打开一个工作区会话后重试。</div></div><div class="lb-actions">' + btn("重试", { action: "login", kind: "ghost", size: "sm", icon: "refresh" }) + "</div></div>";
  }
  if (l.phase === "success") {
    return '<div class="login-bar is-ok" role="status"><span class="lb-ic">' + ic("check-circle", 15) + '</span><div class="lb-body"><div class="lb-title">已登录 · ' + name + '</div><div class="lb-text">账号与模型目录已刷新，凭据已保存到本机凭据库。</div></div></div>';
  }
  return "";
}

/* ---------- quick setup (S-03) ---------- */
function renderQuickSetup(p) {
  const w = S.w, q = S.quick, id = p.id;
  const loginOnly = !!p.loginOnly;
  const multi = p.env.length > 1;
  const envName = p.env[0] || "";
  const raw = q.key, raw2 = q.key2 || "";
  const trimmed = raw.trim();
  const good = !loginOnly && trimmed.length > 0 && /^[\x21-\x7E]+$/.test(trimmed);
  const bad = !loginOnly && raw.length > 0 && !good;
  const good2 = !raw2 || /^[\x21-\x7E]+$/.test(raw2.trim());
  const testing = q.test === "testing", testOk = q.test === "ok", testFail = q.test === "fail";
  const appHas = envName && envHas(w, envName);
  const sysHas = envName && w.sysEnv.indexOf(envName) >= 0 && !appHas;
  const health = w.health[id];

  let html = '<div class="detail" data-detail="quick" data-id="' + esc(id) + '">';
  html += '<div class="dhead"><div class="dhead-main">' + provAvatar(p, "is-xl") + '<div class="dhead-title"><div class="dhead-name-row"><span class="dhead-name">' + esc(p.name) + "</span>" + tag("未配置", "muted", loginOnly ? "key" : "clock") + (p.login ? tag("可登录", "info", "key") : "") +
    '</div><div class="dhead-sub"><code>' + esc(id) + "</code><span>·</span><span>内置服务商 · omp 目录</span>" + copyIdBtn(id) + "</div></div></div></div>";
  html += loginBar();

  if (loginOnly) {
    html += '<div class="qcard"><div class="qcard-head"><div><div class="qcard-title">使用账号登录</div><p class="qcard-desc">' + esc(p.desc || "") + '</p></div></div>' +
      '<div class="rulebar is-subtle">' + ic("info", 13) + '<div>该服务商在 omp 中只支持账号登录，不通过 API Key 接入。登录凭据保存在本机 OmpBuddy 的凭据库中，不写入 <code>models.yml</code>。</div></div>' +
      '<div class="qactions"><div class="qa-hint">登录成功后会自动刷新账号与模型目录，状态变为「可用」。</div><div class="qa-btns">' + btn("登录", { action: "login", kind: "primary", icon: "key" }) + "</div></div></div>";
    return html + "</div>";
  }

  html += '<div class="qcard"><div class="qcard-head"><div><div class="qcard-title">接入 ' + esc(p.name) + '</div><p class="qcard-desc">' + esc(p.desc || "") + '</p></div></div>' +
    '<div class="qenv"><span class="qenv-label">环境变量</span>' + p.env.map((e) => "<code>" + esc(e) + "</code>").join("") +
    (p.authUrl ? '<a class="lnk" href="#" data-action="ext-link" data-url="' + esc(p.authUrl) + '" title="' + esc(p.authUrl) + '">获取 API Key ' + ic("external", 12) + "</a>" : "") + "</div>";

  if (!multi) {
    html += '<div class="keyrow"><div class="input-wrap"><input class="input mono' + (bad ? " is-invalid" : "") + '" type="' + (q.show ? "text" : "password") + '" data-input="quick.key" data-focus="quick.key" placeholder="粘贴 ' + esc(envName) + '，例如 sk-…" value="' + esc(raw) + '" autocomplete="off" spellcheck="false" aria-label="' + esc(envName) + '" aria-invalid="' + (bad ? "true" : "false") + '">' +
      '<button type="button" class="icon-btn iw-eye" data-action="quick-eye" aria-label="' + (q.show ? "隐藏 Key" : "显示 Key") + '" title="' + (q.show ? "隐藏 Key（显示 10 秒后自动隐藏）" : "显示 Key（显示 10 秒后自动隐藏）") + '">' + ic(q.show ? "eye-off" : "eye", 15) + "</button></div>" +
      btn(testing ? "测试中…" : "测试", { action: "quick-test", kind: "outline", icon: testing ? "loader" : "play", spin: testing, disabled: !good || testing, title: !good ? (raw ? "请先修正 API Key" : "先输入 API Key") : "用当前草稿测试连接，不写入磁盘" }) + "</div>";
    html += '<div class="qkey-meta">' + (bad ? '<span class="bad">' + ic("alert-circle", 12) + "API Key 只能包含可见 ASCII 字符（不含空格）</span>" : (good && !testOk && !testFail ? '<span class="ok">' + ic("check", 12) + '格式正确</span><span class="dot-sep">·</span>' : "")) + (testOk ? "" : "保存后写入应用内环境变量 <code>" + esc(envName) + "</code>，不会写入 <code>models.yml</code>。") + "</div>";
  } else {
    html += '<div class="field"><div class="flabel"><code>' + esc(p.env[0]) + "</code><em>*</em><small>必填</small></div>" +
      '<div class="keyrow"><div class="input-wrap"><input class="input mono' + (bad ? " is-invalid" : "") + '" type="' + (q.show ? "text" : "password") + '" data-input="quick.key" data-focus="quick.key" placeholder="粘贴 ' + esc(p.env[0]) + '" value="' + esc(raw) + '" autocomplete="off" spellcheck="false" aria-label="' + esc(p.env[0]) + '">' +
      '<button type="button" class="icon-btn iw-eye" data-action="quick-eye" aria-label="' + (q.show ? "隐藏 Key" : "显示 Key") + '">' + ic(q.show ? "eye-off" : "eye", 15) + "</button></div>" +
      btn(testing ? "测试中…" : "测试", { action: "quick-test", kind: "outline", icon: testing ? "loader" : "play", spin: testing, disabled: !good || testing, title: !good ? "先输入合法的 API Key" : "用当前草稿测试连接" }) + "</div></div>" +
      '<div class="field"><div class="flabel"><code>' + esc(p.env[1]) + "</code><small>可选 · 留空不写入</small></div>" +
      '<div class="input-wrap"><input class="input mono' + (good2 ? "" : " is-invalid") + '" type="' + (q.show ? "text" : "password") + '" data-input="quick.key2" data-focus="quick.key2" placeholder="可选：' + esc(p.env[1]) + '" value="' + esc(raw2) + '" autocomplete="off" spellcheck="false" aria-label="' + esc(p.env[1]) + '"></div></div>';
    html += '<div class="qkey-meta">' + (bad ? '<span class="bad">' + ic("alert-circle", 12) + "API Key 只能包含可见 ASCII 字符（不含空格）</span>" : (!good2 ? '<span class="bad">' + ic("alert-circle", 12) + esc(p.env[1]) + " 只能包含可见 ASCII 字符（不含空格）</span>" : "两个变量任填其一即可；保存后写入应用内环境变量，不会写入 <code>models.yml</code>。")) + "</div>";
  }

  if (testing) html += '<div class="fhint">正在通过 OmpBuddy 发起连接测试（不写入磁盘，不修改配置）…</div>';
  else if (testFail) {
    const h = health || { title: "API Key 无效或无权限（HTTP 401）", body: "请检查 Key 是否复制完整，或是否选错了服务商。", latency: "0.3s" };
    html += '<div class="qtest-err" role="alert"><strong>' + ic("x-circle", 13) + " " + esc(h.title) + (h.latency ? ' <span class="qte-sug" style="font-weight:400">· ' + esc(h.latency) + "</span>" : "") + '</strong><span class="qte-sug">建议：' + esc(stripSug(h.body)) + '</span><span class="qte-meta">保存不会被阻止；但测试未通过时保存后会显示「已配置 · 未发现模型」，直到 Key 生效。</span></div>';
  } else if (testOk) {
    html += '<div class="qtest-ok" role="status">' + ic("check-circle", 14) + "连接正常 · 发现 12 个模型 · 0.4s</div>";
  }
  if (appHas) html += '<div class="rulebar">' + ic("alert-triangle", 13) + "<div>应用内变量 <code>" + esc(envName) + "</code> 已存在，保存将替换其值。</div></div>";
  else if (sysHas) html += '<div class="rulebar">' + ic("alert-triangle", 13) + "<div>检测到系统环境变量 <code>" + esc(envName) + "</code> 已存在，保存后将覆盖（仅对 OmpBuddy 内核生效）。</div></div>";

  html += '<div class="qactions"><div class="qa-hint">' + (testFail ? "连接测试未通过，仍要保存吗？保存后可继续修正 Key 并重新测试。" : "连接测试由 OmpBuddy 发起，网络环境可能与对话内核不同。") + '</div><div class="qa-btns">' +
    btn(S.saving ? "保存中…" : (testFail ? "仍然保存" : "保存并启用"), { action: "quick-save", kind: testFail ? "outline" : "primary", icon: S.saving ? "loader" : null, spin: S.saving, disabled: !good || S.saving || testing, title: !good ? "先输入合法的 API Key" : (testing ? "测试进行中，请稍候" : "") }) + "</div></div></div>";

  if (p.login) {
    html += '<div class="qdivider">或使用账号登录</div><div class="qlogin"><div class="ql-text"><strong>使用 ' + esc(p.name) + " 账号登录</strong><small>在浏览器完成授权，凭据保存在本机凭据库，不写入 models.yml；适合订阅账号。</small></div>" + btn("登录", { action: "login", kind: "outline", icon: "key" }) + "</div>";
  }
  return html + "</div>";
}

/* ---------- model tables ---------- */
function modelTableBuiltin(models, pid) {
  const cur = S.w.defaultModel;
  return '<div class="mtbl"><div class="mhead"><span>模型</span><span>能力</span><span>上下文</span><span style="text-align:right">操作</span></div>' +
    models.map((m) => {
      const selector = pid + "/" + m.id, isDef = cur === selector;
      return '<div class="mrow is-builtin"><div class="mname"><div class="mname-row"><strong>' + esc(m.name) + "</strong></div><small>" + esc(selector) + '</small></div><div class="mcaps">' + capsHtml(m.caps, 4) + '</div><div class="mctx">' + fmtK(m.ctx) + " <small>/ " + fmtK(m.max) + '</small></div><div class="mact">' + (isDef ? tag("默认", "ok is-sm", "check") : '<button type="button" class="lnk-btn" data-action="set-default" data-model="' + esc(selector) + '">设为默认</button>') + iconBtn("copy", "复制 selector", "copy-selector", { cls: "is-sm", data: { model: selector }, size: 12 }) + "</div></div>";
    }).join("") + "</div>";
}
function modelTableCustom(list, pid) {
  const cur = S.w.defaultModel;
  return '<div class="mtbl"><div class="mhead"><span>模型</span><span>能力</span><span>上下文</span><span style="text-align:right">操作</span></div>' +
    list.map((m) => {
      const selector = pid + "/" + m.id, isDef = cur === selector;
      return '<div class="mrow' + (S.flash && S.flash.model === m.id ? " is-flash" : "") + '"><div class="mname"><div class="mname-row"><strong>' + esc(m.name || m.id) + "</strong>" + (m.explicit && Object.keys(m.explicit).length ? tag("已设置", "outline is-sm") : "") + '</div><small>' + esc(selector) + '</small></div><div class="mcaps">' + capsHtml(m.caps, 3) + '</div><div class="mctx">' + fmtK(m.ctx) + " <small>/ " + fmtK(m.max) + '</small></div><div class="mact">' + (isDef ? tag("默认", "ok is-sm", "check") : '<button type="button" class="lnk-btn" data-action="set-default" data-model="' + esc(selector) + '">默认</button>') + iconBtn("edit", "编辑模型", "open-drawer", { cls: "is-sm", data: { id: m.id }, size: 12 }) + iconBtn("trash", "删除模型", "delete-model-ask", { cls: "is-sm is-danger", data: { id: m.id }, size: 12 }) + "</div></div>";
    }).join("") + "</div>";
}

/* ---------- built-in detail (S-04) ---------- */
function renderBuiltinDetail(id) {
  const w = S.w, cfg = w.configured[id], p = provOf(id), health = w.health[id];
  const accounts = cfg.accounts || [];
  const models = (BUILTIN_MODELS[id] || []).slice();
  const disabled = !!cfg.disabled;
  const envName = (p.env || [])[0] || "";
  const envSet = envName && envHas(w, envName), sysSet = envName && w.sysEnv.indexOf(envName) >= 0;
  const testing = S.testingId === id;

  let html = '<div class="detail" data-detail="builtin" data-id="' + esc(id) + '">';
  html += '<div class="dhead"><div class="dhead-main">' + provAvatar(p, "is-xl") + '<div class="dhead-title"><div class="dhead-name-row"><span class="dhead-name">' + esc(p.name) + "</span>" + mainTag(cfg) +
    (cfg.badge && cfg.kind !== "override" ? tag(esc(cfg.badge), "muted") : "") + (health && health.status === "fail" && !disabled ? tag("测试失败", "err", "x-circle") : "") + (cfg.overridden ? tag("覆盖自 " + esc(id), "warn", "layers") : "") +
    '</div><div class="dhead-sub"><code>' + esc(id) + "</code><span>·</span><span>内置服务商 · omp 目录</span>" + copyIdBtn(id) + "</div></div></div>" +
    '<div class="dhead-actions">' +
    btn(testing ? "测试中…" : "测试连接", { action: "test-conn", kind: "outline", icon: testing ? "loader" : "play", spin: testing, disabled: disabled || testing, title: disabled ? "先重新启用该服务商" : "用当前配置测试端点与凭据，不修改配置", data: { id: id } }) +
    btn("覆盖默认配置…", { action: "override-start", kind: "ghost", icon: "layers", disabled: disabled, title: "只覆盖你填写的字段（如 Base URL、请求头、模型元数据），其余沿用内置默认。", data: { id: id } }) +
    iconBtn(disabled ? "play" : "pause", disabled ? "重新启用服务商" : "停用服务商", "toggle-disabled", { data: { id: id }, cls: disabled ? "" : "is-danger" }) +
    "</div></div>";
  html += loginBar();
  if (disabled) html += '<div class="alert is-quiet">' + ic("pause", 14, "alert-ic") + '<div class="alert-body"><b>该服务商已停用</b>，不会出现在模型选择器与内核可用模型中。</div><div class="alert-actions">' + btn("重新启用", { action: "toggle-disabled", kind: "outline", size: "sm", data: { id: id } }) + "</div></div>";
  if (cfg.overridden) html += '<div class="rulebar is-info">' + ic("layers", 13) + '<div style="flex:1">该服务商存在覆盖项：未填写的字段继续沿用内置默认。</div><button type="button" class="lnk-btn" data-action="view-override" data-id="' + esc(id) + '">查看覆盖</button><button type="button" class="lnk-btn is-danger" data-action="remove-override" data-id="' + esc(id) + '">移除覆盖</button></div>';
  if (health) html += resultCard(health, { id: id });

  /* 账号 */
  if (p.login) {
    html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">账号 <span class="dsec-count">' + accounts.length + '</span></div><div class="dsec-actions">' + (S.kernelReady !== false ? btn("登录", { action: "login", kind: "outline", size: "sm", icon: "key" }) : "") + "</div></div>";
    if (S.kernelReady === false) {
      html += '<div class="alert is-quiet">' + ic("info", 14, "alert-ic") + '<div class="alert-body">启动会话内核后可查看账号与登录状态。</div><div class="alert-actions">' + btn("重试", { action: "retry-kernel", kind: "outline", size: "sm" }) + "</div></div>";
    } else if (accounts.length) {
      html += '<div class="acct-list">' + accounts.map((a, i) =>
        '<div class="acct-row"><span class="acct-avatar">' + esc((a.label || "A").slice(0, 1)) + '</span><div class="acct-main"><span class="acct-label">' + esc(a.label) + '</span><span class="acct-detail">' + esc(a.detail) + '</span></div><div class="acct-side">' + (a.active ? tag("使用中", "ok is-sm", "check") : "") + '<button type="button" class="lnk-btn is-danger" data-action="logout-ask" data-idx="' + i + '">退出登录</button></div></div>'
      ).join("") + "</div>";
    } else {
      html += '<div class="empty-state is-sm is-dashed"><strong>还没有登录账号</strong><p>登录后 omp 会把凭据保存到 OmpBuddy 自己的凭据库（不写入 models.yml）。</p><div class="es-actions">' + btn("登录", { action: "login", kind: "primary", size: "sm", icon: "key" }) + "</div></div>";
    }
    html += "</div>";
  }

  /* 接入方式 */
  const envTag = envSet ? tag("应用内设置", "accent is-sm") : (sysSet ? tag("系统环境变量", "info is-sm") : tag("未设置", "muted is-sm"));
  html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">接入方式</div><span class="dsec-hint">凭据由 omp 解析，OmpBuddy 只负责注入环境变量</span></div><div class="access-grid">' +
    '<div class="access-tile"><span class="at-label">环境变量</span><div class="at-line"><code>' + esc(envName || "—") + "</code>" + envTag + '</div><div class="at-line"><button type="button" class="lnk-btn" data-action="goto-env">管理环境变量 →</button></div></div>' +
    '<div class="access-tile"><span class="at-label">登录</span><div class="at-line">' + (p.login ? (accounts.length ? tag("已登录", "ok is-sm", "check-circle") + "<span>" + accounts.length + " 个账号</span>" : tag("未登录", "muted is-sm")) : '<span class="muted">该服务商仅支持 API Key</span>') + '</div><div class="at-line"><span class="muted" style="font-size:11px">' + (p.login ? "凭据保存在本机凭据库，不在 models.yml" : "—") + "</span></div></div></div></div>";

  /* 模型 */
  const count = cfg.models != null ? cfg.models : (models.length || 0);
  html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">模型 <span class="dsec-count">' + count + '</span></div><div class="dsec-actions"><span class="dsec-hint">来自 omp 目录 · 只读</span></div></div>';
  if (!count || !models.length) {
    html += '<div class="empty-state is-sm is-dashed"><strong>还没有发现模型</strong><p>凭据已配置，但目录里还没有该服务商的模型。可以重新测试连接，或到「模型目录」查看全部。</p><div class="es-actions">' + btn("重新测试", { action: "test-conn", kind: "outline", size: "sm", icon: "refresh", data: { id: id } }) + btn("打开模型目录", { action: "goto-catalog", kind: "ghost", size: "sm" }) + "</div></div>";
  } else {
    html += modelTableBuiltin(models, id);
    if (count > models.length) html += '<div class="detail-note">' + ic("info", 12) + "<span>另有 " + (count - models.length) + " 个模型，可在「模型目录」中查看全部。</span></div>";
    html += '<div class="detail-note">' + ic("info", 12) + "<span>内置模型由 omp 目录提供，不能在这里直接编辑；需要改字段请用「覆盖默认配置…」里的 <code>modelOverrides</code>。</span></div>";
  }
  html += "</div>";

  html += '<div class="detail-note">' + ic("info", 12) + '<span>测试结果会持久保存；修改该服务商配置并保存后会标记「结果已过期」。</span><button type="button" class="lnk-btn" data-action="open-yaml" data-scope="snippet">YAML 片段预览</button></div>';
  return html + "</div>";
}

/* ---------- local engine (S-09) ---------- */
function renderLocalEngine(id) {
  const p = BY_ID[id], st = S.w.local[id] || { state: "off" }, info = LOCAL_INFO[id] || {};
  const checking = !!S.localChecking;
  const state = checking ? "checking" : st.state;
  const tagHtml = state === "ok" ? tag("可用 · " + (st.count || 0) + " 个模型", "ok", "check-circle")
    : state === "err" ? tag("无法检测", "warn", "alert-triangle")
      : state === "checking" ? tag("正在检测…", "info", "loader")
        : tag("未检测到（未运行）", "muted", "clock");

  let html = '<div class="detail" data-detail="local" data-id="' + esc(id) + '">';
  html += '<div class="dhead"><div class="dhead-main">' + provAvatar(p, "is-xl") + '<div class="dhead-title"><div class="dhead-name-row"><span class="dhead-name">' + esc(p.name) + "</span>" + tagHtml +
    '</div><div class="dhead-sub"><code>' + esc(id) + "</code><span>·</span><span>本地引擎 · 隐式服务商</span></div></div></div>" +
    '<div class="dhead-actions">' + btn(checking ? "检测中…" : "重试检测", { action: "local-retry", kind: "outline", icon: "refresh", spin: checking, disabled: checking, data: { id: id } }) + "</div></div>";
  html += loginBar();
  html += '<div class="rulebar is-info">' + ic("info", 13) + "<div>" + esc(p.desc) + ' <span style="opacity:.8">启动后 OmpBuddy 会自动发现，无需重启应用。</span></div></div>';

  if (state === "ok") {
    const models = id === "ollama" ? OLLAMA_MODELS : [];
    html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">模型 <span class="dsec-count">' + (st.count || models.length) + '</span></div><div class="dsec-actions"><span class="dsec-hint">来源：自动发现</span></div></div>' +
      (models.length ? modelTableBuiltin(models, id) : "") +
      '<div class="detail-note">' + ic("info", 12) + "<span>省略不填 Key：omp 直接访问本机服务；模型随服务状态更新，不需要手动添加。</span></div></div>";
    html += '<div class="dsec"><div class="qlogin"><div class="ql-text"><strong>使用远程或自定义地址</strong><small>把 ' + esc(p.name) + " 跑在另一台机器或非默认端口？用「本地引擎（自定义地址）」模板创建自定义服务商，预填 <code>auth: none</code> 与 <code>discovery.type</code>。</small></div>" + btn("自定义地址", { action: "custom-from-local", kind: "outline", icon: "arrow-right", data: { id: id } }) + "</div></div>";
  } else if (state === "err" || state === "checking") {
    html += '<div class="alert is-warn">' + ic("alert-triangle", 15, "alert-ic") + '<div class="alert-body"><b>' + (state === "checking" ? "正在检测本地引擎…" : "暂时无法读取本地引擎状态") + "</b><br>" + (state === "checking" ? "正在执行 omp 模型目录读取。" : "omp models 执行失败，无法检测本地引擎。请确认程序可正常运行后重试。") + '</div><div class="alert-actions">' + btn("重试检测", { action: "local-retry", kind: "outline", size: "sm", icon: "refresh", disabled: checking, data: { id: id } }) + "</div></div>";
    if (state === "err") html += '<div class="qlogin"><div class="ql-text"><strong>使用远程或自定义地址</strong><small>也可以跳过本机检测，直接填写远程地址。</small></div>' + btn("自定义地址", { action: "custom-from-local", kind: "outline", icon: "arrow-right", data: { id: id } }) + "</div>";
  } else {
    html += '<div class="ldle"><div class="ldle-ic">' + ic("terminal", 22) + "</div><strong>没有检测到 " + esc(p.name) + " 在运行</strong><p>启动后 OmpBuddy 会自动发现，无需填写 Key，也不需要重启应用。</p>" +
      '<ol class="ldle-steps">' +
      '<li><span class="stp">1</span><div><b>安装并启动 ' + esc(p.name) + "</b><small>保持默认端口，或记下自定义地址（默认 " + esc(info.url || "") + "）。</small></div></li>" +
      '<li><span class="stp">2</span><div><b>拉取一个模型</b><div class="cmdline"><code>' + esc(info.pull || "在应用内下载一个模型") + "</code>" + (info.pull ? '<button type="button" class="icon-btn is-sm" data-action="copy" data-text="' + esc(info.pull) + '" aria-label="复制命令" title="复制命令">' + ic("copy", 12) + "</button>" : "") + "</div></div></li>" +
      '<li><span class="stp">3</span><div><b>点「重试检测」</b><small>检测由 omp 模型目录完成，不需要重开应用。</small></div></li></ol>' +
      '<div class="es-actions">' + btn("重试检测", { action: "local-retry", kind: "primary", icon: "refresh", data: { id: id } }) + btn(info.doc || "查看文档", { action: "ext-link", kind: "ghost", icon: "external", data: { url: "https://docs.ollama.com" } }) + "</div></div>";
    html += '<div class="qlogin"><div class="ql-text"><strong>使用远程或自定义地址</strong><small>远程 Ollama / LM Studio / llama.cpp 可以用自定义服务商接入，预填 <code>auth: none</code> 与 <code>discovery.type</code>。</small></div>' + btn("自定义地址", { action: "custom-from-local", kind: "outline", icon: "arrow-right", data: { id: id } }) + "</div>";
  }
  return html + "</div>";
}

/* ============ 6.5 custom provider detail (S-07) & override (S-08) ============ */
const API_OPTS = [
  { group: "常用协议", options: [
    { value: "openai-completions", label: "openai-completions · OpenAI 兼容" },
    { value: "openai-responses", label: "openai-responses · Responses" },
    { value: "anthropic-messages", label: "anthropic-messages · Anthropic" },
    { value: "google-generative-ai", label: "google-generative-ai · Gemini" },
    { value: "azure-openai-responses", label: "azure-openai-responses · Azure" }
  ] },
  { group: "更多协议", options: [
    { value: "bedrock-converse-stream", label: "bedrock-converse-stream" },
    { value: "google-vertex", label: "google-vertex" },
    { value: "google-gemini-cli", label: "google-gemini-cli" },
    { value: "mistral-conversations", label: "mistral-conversations" },
    { value: "openai-codex-responses", label: "openai-codex-responses" }
  ] }
];
const API_DESC = {
  "openai-completions": "OpenAI 兼容 Chat Completions API，大多数网关、自建服务与 vLLM 使用它。",
  "openai-responses": "OpenAI Responses API（/responses）。",
  "anthropic-messages": "Anthropic Messages API（/v1/messages）。",
  "google-generative-ai": "Google Gemini generateContent API。",
  "azure-openai-responses": "Azure OpenAI 的 Responses API 部署。",
  "bedrock-converse-stream": "Amazon Bedrock Converse Stream API。",
  "google-vertex": "Google Vertex AI 端点。",
  "google-gemini-cli": "Gemini Code Assist（CLI 登录态）。",
  "mistral-conversations": "Mistral Conversations API。",
  "openai-codex-responses": "OpenAI Codex Responses（订阅登录态）。"
};
const TYPE_OPTS = [
  { group: "引擎", options: [{ value: "ollama", label: "ollama" }, { value: "llama-cpp", label: "llama-cpp（llama.cpp）" }, { value: "lm-studio", label: "lm-studio" }, { value: "vllm", label: "vllm" }] },
  { group: "网关", options: [{ value: "openai", label: "openai" }, { value: "anthropic", label: "anthropic" }, { value: "google", label: "google" }, { value: "azure-openai", label: "azure-openai" }, { value: "openrouter", label: "openrouter" }, { value: "litellm", label: "litellm" }] }
];
const DISC_TYPES = [
  { id: "ollama", label: "ollama · /api/tags", implied: "ollama", desc: "本机或远程 Ollama：读取 {baseUrl}/api/tags；选择后隐含 type: ollama。" },
  { id: "lm-studio", label: "lm-studio · /v1/models", implied: "lm-studio", desc: "本机 LM Studio：GET {baseUrl}/v1/models。" },
  { id: "llama.cpp", label: "llama.cpp · /v1/models", implied: "llama-cpp", desc: "llama.cpp server：GET {baseUrl}/v1/models。" },
  { id: "openai-models-list", label: "openai-models-list · GET /models", desc: "OpenAI 兼容的 GET /models（vLLM、LiteLLM、自建网关等）。默认在 Base URL 后补 /v1 再请求 /models，可用 injectV1 关闭。" },
  { id: "litellm", label: "litellm · /models", implied: "litellm", desc: "LiteLLM 代理：GET {baseUrl}/models。" },
  { id: "openrouter", label: "openrouter · /models", implied: "openrouter", desc: "OpenRouter：GET {baseUrl}/models。" },
  { id: "proxy", label: "proxy · 跟随网关", desc: "由代理 / 网关自行发现，不要求 api 或 type。" },
  { id: "apple-foundation-models", label: "apple-foundation-models（macOS）", implied: "apple-foundation-models", desc: "仅 macOS（Apple 芯片）可用。" }
];
const DISC_MAP = {};
DISC_TYPES.forEach((d) => { DISC_MAP[d.id] = d; });
function discImplied(t) { const d = DISC_MAP[t]; return d && d.implied ? d.implied : null; }

function customIdCheck(val, origId) {
  const v = (val || "").trim();
  if (!v) return { type: "empty" };
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(v)) return { type: "format", msg: "只能包含字母、数字、点、下划线和连字符，且以字母或数字开头（最长 64 个字符）" };
  const lower = v.toLowerCase();
  const dup = Object.keys(S.w.configured).some((id) => id !== origId && S.w.configured[id].kind !== "override" && id.toLowerCase() === lower);
  if (dup) return { type: "dup", msg: "已存在同名的自定义服务商「" + v + "」，请换一个 ID。" };
  const builtin = Object.keys(BY_ID).find((k) => k.toLowerCase() === lower);
  if (builtin && builtin !== origId) return { type: "builtin", id: BY_ID[builtin].id };
  return null;
}
function baseUrlCheck(v) {
  const t = (v || "").trim();
  if (!t) return null;
  let u;
  try { u = new URL(t); } catch (e) { return { level: "err", msg: "请输入以 http:// 或 https:// 开头的完整地址" }; }
  if (u.protocol !== "http:" && u.protocol !== "https:") return { level: "err", msg: "只支持 http:// 或 https:// 地址" };
  const host = u.hostname;
  const loop = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
  if (u.protocol === "http:" && !loop) return { level: "warn", msg: "非本机地址使用了 http://，Key 与请求内容会以明文传输；如服务支持，请改用 https://。" };
  return null;
}
function endpointPreview(api, baseUrl) {
  if (!baseUrl || !api) return "";
  const map = {
    "openai-completions": "OpenAI 兼容 → 将请求 {baseUrl}/chat/completions",
    "openai-responses": "OpenAI Responses → 将请求 {baseUrl}/responses",
    "anthropic-messages": "Anthropic Messages → 将请求 {baseUrl}/v1/messages",
    "google-generative-ai": "Google Gemini → 将请求 {baseUrl}/v1beta/models/{model}:generateContent",
    "azure-openai-responses": "Azure OpenAI → 将请求 {baseUrl}/openai/responses"
  };
  return map[api] || "";
}
function jsonErr(s) {
  const t = String(s == null ? "" : s).trim();
  if (!t) return null;
  try { const v = JSON.parse(t); if (!v || typeof v !== "object" || Array.isArray(v)) return "需要一个 JSON 对象（{ … }）"; return null; }
  catch (e) { return "JSON 语法错误：" + String(e.message || e).replace(/^JSON\.parse: /, ""); }
}
function envNameFormatError(name) {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return "变量名只能包含字母、数字与下划线，且不能以数字开头";
  if (RESERVED_ENV.indexOf(name) >= 0) return "「" + esc(name) + "」是保留变量，不能用作自定义环境变量";
  if (/^PB_/i.test(name)) return "以「PB_」开头的变量名保留给 OmpBuddy 内部使用";
  return null;
}
function envNameError(name) {
  if (!name) return null;
  const f = envNameFormatError(name);
  if (f) return f;
  if (S.w.env.some((e) => e.name === name) && !(S.envUI && S.envUI.edit === name)) return "应用内已存在同名变量「" + esc(name) + "」，可直接编辑它的值";
  return null;
}
function isOverrideBlank(c) {
  return !(c.baseUrl || "").trim() && !(c.name || "").trim() && !(c.envName || "").trim() && !(c.key || "").trim() && !(c.cmd || "").trim() && !(c.overrides || "").trim() && c.cred !== "none";
}

function renderCredBlock(c) {
  const w = S.w;
  const creds = [["key", "填写 Key"], ["env", "引用环境变量"], ["command", "命令"], ["none", "无需认证"]];
  const filled = { key: !!(c.key || "").trim(), env: !!(c.envName || "").trim(), command: !!(c.cmd || "").trim(), none: c.cred === "none" };
  let html = '<div class="seg is-block" role="radiogroup" aria-label="凭据方式">' + creds.map(([m, l]) =>
    '<button type="button" role="radio" aria-checked="' + (c.cred === m) + '" class="' + (c.cred === m ? "is-on" : "") + '" data-action="set-cred" data-mode="' + m + '">' + (filled[m] && c.cred !== m ? '<span class="seg-dot"></span>' : "") + l + "</button>").join("") + "</div>";

  if (c.cred === "key") {
    html += '<div class="keyrow"><div class="input-wrap"><input class="input mono" type="' + (c.showKey ? "text" : "password") + '" data-input="c.key" data-focus="c.key" placeholder="粘贴 API Key，例如 sk-…" value="' + esc(c.key) + '" autocomplete="off" spellcheck="false" aria-label="API Key">' +
      '<button type="button" class="icon-btn iw-eye" data-action="c-key-eye" aria-label="' + (c.showKey ? "隐藏 Key" : "显示 Key") + '" title="' + (c.showKey ? "隐藏 Key（显示 10 秒后自动隐藏）" : "显示 Key（显示 10 秒后自动隐藏）") + '">' + ic(c.showKey ? "eye-off" : "eye", 15) + "</button></div></div>" +
      '<div class="fhint is-warn">' + ic("alert-triangle", 11) + " Key 会以明文写入 <code>models.yml</code>（仅本机 OmpBuddy 内核可读）；更推荐改用环境变量。</div>";
  } else if (c.cred === "env") {
    const name = (c.envName || "").trim();
    const nameErr = name ? envNameFormatError(name) : null;
    html += '<input class="input mono' + (nameErr ? " is-invalid" : "") + '" data-input="c.envName" data-focus="c.envName" placeholder="环境变量名，例如 CORP_GW_KEY" value="' + esc(c.envName) + '" autocomplete="off" spellcheck="false" aria-label="环境变量名">';
    if (nameErr) html += '<div class="ferr">' + ic("alert-circle", 12) + "<span>" + nameErr + "</span></div>";
    else if (name) {
      const definedApp = envHas(w, name) || c.envCreated;
      const definedSys = w.sysEnv.indexOf(name) >= 0;
      if (definedApp) html += '<div class="fhint is-ok">' + ic("check-circle", 12) + ' 已在应用环境变量中定义 · <code>models.yml</code> 将写入 <code>apiKey: "' + esc(name) + '"</code></div>';
      else if (definedSys) html += '<div class="fhint">' + ic("info", 12) + ' 已在系统环境中定义（只读）· <code>models.yml</code> 将写入 <code>apiKey: "' + esc(name) + '"</code></div>';
      else {
        html += '<div class="rulebar">' + ic("alert-triangle", 13) + '<div style="flex:1">变量未定义时 omp 会把变量名当作 Key 发送，导致 401。<code>models.yml</code> 将写入 <code>apiKey: "' + esc(name) + '"</code>。</div>' + (c.creating ? "" : '<button type="button" class="lnk-btn" data-action="env-create-toggle">立即创建变量</button>') + "</div>";
        if (c.creating) html += '<div class="inline-create"><input class="input mono" type="password" data-input="c.createVal" data-focus="c.createVal" placeholder="输入 ' + esc(name) + ' 的值" value="' + esc(c.createVal || "") + '" autocomplete="off" aria-label="' + esc(name) + ' 的值">' + btn("保存变量", { action: "env-create-save", kind: "primary", size: "sm", disabled: !String(c.createVal || "").trim(), data: { name: name } }) + btn("取消", { action: "env-create-cancel", kind: "ghost", size: "sm" }) + "</div>";
      }
    } else {
      html += '<div class="fhint">变量名会原样写入 <code>models.yml</code> 的 <code>apiKey</code>；运行时由 omp 从进程环境读取。</div>';
    }
    if (!nameErr) html += '<div class="fhint"><button type="button" class="lnk-btn" data-action="goto-env">管理环境变量 →</button></div>';
  } else if (c.cred === "command") {
    const cmdBad = !!(c.cmd || "").trim() && !(c.cmd || "").trim().startsWith("!");
    html += '<input class="input mono' + (cmdBad ? " is-invalid" : "") + '" data-input="c.cmd" data-focus="c.cmd" placeholder="!security find-generic-password -s my-gateway -w" value="' + esc(c.cmd) + '" autocomplete="off" spellcheck="false" aria-label="命令型凭据">';
    if (cmdBad) html += '<div class="ferr">' + ic("alert-circle", 12) + "<span>命令型凭据必须以 <code>!</code> 开头。</span></div>";
    html += '<div class="fhint">以 <code>!</code> 开头表示保存后由 omp 在真实请求时执行命令取密钥；元数据校验与连接测试不会执行它，仅校验语法。</div>';
  } else {
    html += '<div class="rulebar is-info">' + ic("info", 13) + "<div>将写入 <code>auth: none</code>，不会发送 Authorization 头。适合本地引擎或内网服务。</div></div>";
  }
  return html;
}

function renderHeaders(c) {
  const rows = c.headers || [];
  return '<div class="adv-block"><div class="adv-block-head"><span class="adv-label">请求头 <code>headers</code></span><button type="button" class="lnk-btn" data-action="hdr-json">查看 JSON</button></div>' +
    '<div class="hdr-list">' + rows.map((h, i) =>
      '<div class="hdr-row"><input class="input mono is-sm' + (h.k ? "" : " is-invalid") + '" data-input="c.headers.' + i + '.k" placeholder="Header 名称" value="' + esc(h.k) + '" aria-label="Header 名称" spellcheck="false">' +
      '<input class="input mono is-sm" type="' + (h.secret ? "password" : "text") + '" data-input="c.headers.' + i + '.v" placeholder="值（支持 !command）" value="' + esc(h.v) + '" aria-label="Header 值" spellcheck="false">' +
      iconBtn("trash", "删除请求头", "hdr-del", { cls: "is-sm is-danger", data: { i: i }, size: 12 }) + "</div>").join("") +
    (rows.length ? "" : '<div class="fhint">还没有请求头。添加后会写入 <code>headers</code>；敏感值在预览与复制时默认掩码。</div>') + "</div>" +
    '<button type="button" class="lnk-btn" data-action="hdr-add">＋ 添加请求头</button>' +
    '<div class="fhint">键与值都必须非空；值以 <code>!</code> 开头时由 omp 在请求时执行命令取值。</div></div>';
}
function renderAdvanced(c, isOverride) {
  const toggle = '<button type="button" class="adv-toggle" data-action="c-adv-toggle" aria-expanded="' + (c.advOpen ? "true" : "false") + '">' + ic(c.advOpen ? "chevron-down" : "chevron-right", 13) +
    '<span class="adv-toggle-title">高级设置</span><small>请求头 <code>headers</code> · <code>compat</code> · 其它原生字段' + (isOverride ? " · authHeader / disableStrictTools" : "") + "</small></button>";
  if (!c.advOpen) return toggle;
  const compatErr = jsonErr(c.compat), nativeErr = jsonErr(c.native);
  return toggle + '<div class="adv-body">' + renderHeaders(c) +
    '<div class="adv-block"><div class="adv-block-head"><span class="adv-label">兼容开关 <code>compat</code></span><span class="fhint">JSON 对象</span></div>' +
    '<textarea class="textarea mono' + (compatErr ? " is-invalid" : "") + '" rows="4" data-input="c.compat" data-focus="c.compat" spellcheck="false" placeholder=\'{ "supportsDeveloperRole": false }\' aria-label="compat JSON">' + esc(c.compat || "") + "</textarea>" +
    (compatErr ? '<div class="ferr">' + ic("alert-circle", 12) + "<span>" + esc(compatErr) + "</span></div>" : '<div class="fhint">常用：<code>supportsDeveloperRole</code>、<code>supportsStore</code>、<code>supportsReasoningEffort</code>、<code>thinkingFormat</code>、<code>extraBody</code> 等；未知键会告警但保留。</div>') + "</div>" +
    '<div class="adv-block"><div class="adv-block-head"><span class="adv-label">其它原生字段（JSON）</span><span class="fhint">仅填需要的字段</span></div>' +
    '<textarea class="textarea mono' + (nativeErr ? " is-invalid" : "") + '" rows="4" data-input="c.native" data-focus="c.native" spellcheck="false" placeholder=\'{ "authHeader": true }\' aria-label="其它原生字段 JSON">' + esc(c.native || "") + "</textarea>" +
    (nativeErr ? '<div class="ferr">' + ic("alert-circle", 12) + "<span>" + esc(nativeErr) + "</span></div>" : '<div class="fhint">合并编辑：<code>remoteCompaction</code> / <code>guardrail*</code> / <code>requestMetadata</code> / <code>transport</code> / <code>disableStrictTools</code> / <code>authHeader</code> / <code>extra</code>。未知键会在保存前被 omp 校验拦截并定位。</div>') + "</div></div>";
}

function renderAddMenu() {
  const w = S.w;
  return '<div class="menu" style="width:238px" role="menu">' +
    '<button type="button" class="menu-item" role="menuitem" data-action="open-drawer-new"><span class="mi-ic">' + ic("edit", 14) + '</span><span class="mi-text"><strong>手动添加</strong><small>逐个填写模型字段</small></span></button>' +
    '<button type="button" class="menu-item" role="menuitem" data-action="open-import"><span class="mi-ic">' + ic("download", 14) + '</span><span class="mi-text"><strong>从发现结果选择</strong><small>' + (w.discovered ? "已发现 " + w.discovered + " 个模型" : "先运行一次测试连接或开启自动发现") + '</small></span></button>' +
    '<button type="button" class="menu-item" role="menuitem" data-action="paste-model"><span class="mi-ic">' + ic("braces", 14) + '</span><span class="mi-text"><strong>粘贴 YAML/JSON 单条</strong><small>解析后走同样的字段校验</small></span></button></div>';
}
function yamlInlineCard(c) {
  return '<div class="yaml-inline"><div class="yaml-inline-bar"><span class="tag is-warn is-sm">' + ic("edit", 10) + '草稿预览 · 尚未保存</span><span style="flex:1"></span>' +
    btn("复制", { action: "copy-yaml-snippet", kind: "ghost", size: "sm", icon: "copy" }) + btn("全屏查看", { action: "open-yaml", kind: "ghost", size: "sm", icon: "external", data: { scope: "snippet" } }) + "</div>" +
    codeBlock(yamlSnippet(c), { label: "YAML 片段预览" }) + "</div>";
}

function renderCustomDetail() {
  const c = S.c || emptyC("custom"), w = S.w;
  const isDraft = S.providerId === "__draft__";
  const origId = isDraft ? null : S.providerId;
  const cfg = isDraft ? null : w.configured[S.providerId];
  const idCheck = customIdCheck(c.id, origId);
  const urlCheck = baseUrlCheck(c.baseUrl);
  const allModels = isDraft ? [] : (w.manual[S.providerId] || []);
  const mq = (S.modelQuery || "").trim().toLowerCase();
  const models = mq ? allModels.filter((m) => (m.id + " " + (m.name || "")).toLowerCase().indexOf(mq) >= 0) : allModels;
  const totalModels = allModels.length;
  const preview = endpointPreview(c.api, c.baseUrl);
  const implied = discImplied(c.discType);
  const typeConflict = !!(c.type && implied && c.type !== implied);
  const p = isDraft ? customProv(c.id || "new", c.name || "新服务商") : (cfg.prov || customProv(S.providerId, c.name || S.providerId));
  const displayName = (c.name || "").trim() || c.id || "新服务商";
  const health = isDraft ? null : w.health[S.providerId];
  const testing = S.testingId === S.providerId && !!S.providerId;

  let html = '<div class="detail" data-detail="custom">';
  html += '<div class="dhead"><div class="dhead-main">' + provAvatar(p, "is-xl") + '<div class="dhead-title"><div class="dhead-name-row"><span class="dhead-name">' + esc(displayName) + "</span>" +
    (isDraft ? tag("未保存", "warn", "clock") : ((cfg ? mainTag(cfg) : "") + (cfg && cfg.badge ? tag(esc(cfg.badge), cfg.badge === "可用" ? "ok" : "muted") : ""))) +
    (health && health.status === "fail" ? tag("测试失败", "err", "x-circle") : "") +
    '</div><div class="dhead-sub"><code>' + esc(c.id || "my-gateway") + "</code><span>·</span><span>自定义服务商</span>" + (c.id ? copyIdBtn(c.id) : "") + "</div></div></div>" +
    '<div class="dhead-actions">' +
    btn(testing ? "测试中…" : "测试连接", { action: "test-conn", kind: "outline", icon: testing ? "loader" : "play", spin: testing, disabled: !c.baseUrl.trim() || testing, title: !c.baseUrl.trim() ? "先填写 Base URL" : "用当前草稿测试端点与凭据，不写入磁盘", data: { id: S.providerId } }) +
    (isDraft ? btn("放弃草稿", { action: "discard-draft", kind: "ghost", icon: "trash" }) : btn("删除", { action: "delete-provider-ask", kind: "danger-soft", icon: "trash", data: { id: S.providerId } })) +
    "</div></div>";
  if (health && !isDraft) html += resultCard(health, { id: S.providerId });

  /* 连接 */
  let idBlock;
  if (!idCheck) idBlock = '<div class="fhint">ID 可用。</div>';
  else if (idCheck.type === "empty") idBlock = '<div class="fhint">必填：小写字母、数字与 - . _，例如 my-gateway。</div>';
  else if (idCheck.type === "format" || idCheck.type === "dup") idBlock = '<div class="ferr">' + ic("alert-circle", 12) + "<span>" + esc(idCheck.msg) + "</span></div>";
  else idBlock = '<div class="rulebar">' + ic("layers", 13) + '<div style="flex:1">与内置服务商 <code>' + esc(idCheck.id) + "</code> 同名：保存后将作为<b>覆盖项</b>创建，不会新增服务商。</div><button type=\"button\" class=\"lnk-btn\" data-action=\"use-as-override\" data-id=\"" + esc(idCheck.id) + '">作为覆盖项继续</button><button type="button" class="lnk-btn" data-action="c-rename">改名</button></div>';

  let rule = "";
  if (!c.api && !c.type && totalModels > 0) rule += '<div class="rulebar">' + ic("alert-triangle", 13) + "<div>需选择 <code>api</code>（或在每个模型里单独指定、或填写端点类型 <code>type</code>），否则 omp 会跳过这些模型。</div></div>";
  else if (!c.api && !c.type && c.discOn && c.discType && c.discType !== "proxy") rule += '<div class="rulebar">' + ic("alert-triangle", 13) + "<div>自动发现需要 <code>api</code> 或 <code>type</code>（<code>proxy</code> 除外）。</div></div>";
  if (typeConflict) rule += '<div class="rulebar is-errbar">' + ic("alert-circle", 13) + "<div><code>type: " + esc(c.type) + "</code> 与 <code>discovery.type: " + esc(c.discType) + "</code> 冲突（后者隐含 <code>" + esc(implied) + "</code>）。建议：移除 <code>type</code> 或改为 <code>" + esc(implied) + "</code>。</div></div>";

  html += '<div class="dsec is-first"><div class="dsec-head"><div class="dsec-title">连接</div><span class="dsec-hint">未填写的字段不会写入 <code>models.yml</code>，继续沿用 omp 默认值。</span></div>' +
    '<div class="fgrid">' +
    '<div class="field"><div class="flabel">服务商 ID <code>id</code><em>*</em></div><input class="input mono' + (idCheck && (idCheck.type === "format" || idCheck.type === "dup") ? " is-invalid" : "") + '" data-input="c.id" data-focus="c.id" placeholder="my-gateway" value="' + esc(c.id) + '" autocomplete="off" spellcheck="false" aria-label="服务商 ID">' + idBlock + "</div>" +
    '<div class="field"><div class="flabel">名称 <small>仅展示，不写入 models.yml</small></div><input class="input" data-input="c.name" data-focus="c.name" placeholder="留空显示 ID" value="' + esc(c.name) + '" autocomplete="off" aria-label="名称"></div>' +
    '<div class="field"><div class="flabel">API 协议 <code>api</code></div>' + sel("c.api", c.api, API_OPTS, { placeholder: "留空（由 omp 按 type 推断）", ariaLabel: "API 协议" }) + (c.api && API_DESC[c.api] ? '<div class="fhint">' + esc(API_DESC[c.api]) + "</div>" : '<div class="fhint">常用 5 个协议置顶，其余折叠在「更多协议」；留空则由 omp 按 <code>type</code> 推断。</div>') + "</div>" +
    '<div class="field"><div class="flabel">端点类型 <code>type</code></div>' + sel("c.type", c.type, TYPE_OPTS, { placeholder: "不指定", ariaLabel: "端点类型" }) + "</div>" +
    '<div class="field span2"><div class="flabel">Base URL <code>baseUrl</code></div><div class="input-row"><input class="input mono' + (urlCheck && urlCheck.level === "err" ? " is-invalid" : "") + '" data-input="c.baseUrl" data-focus="c.baseUrl" placeholder="https://api.example.com/v1" value="' + esc(c.baseUrl) + '" autocomplete="off" spellcheck="false" aria-label="Base URL">' +
    btn(S.probing ? "探测中…" : "探测端点", { action: "probe", kind: "ghost", icon: S.probing ? "loader" : "zap", spin: S.probing, disabled: !c.baseUrl.trim() || S.probing, title: !c.baseUrl.trim() ? "先填写 Base URL" : "只探测端点是否可达，不发送模型请求" }) + "</div>" +
    (urlCheck ? '<div class="fhint ' + (urlCheck.level === "err" ? "is-err" : "is-warn") + '">' + ic(urlCheck.level === "err" ? "alert-circle" : "alert-triangle", 12) + " " + esc(urlCheck.msg) + "</div>" : "") +
    (S.probe && S.probe.for === c.baseUrl ? '<div class="fhint ' + (S.probe.ok ? "is-ok" : "is-err") + '">' + ic(S.probe.ok ? "check-circle" : "alert-circle", 12) + " " + (S.probe.ok ? "端点可达 · HTTP 200 · 0.3s" : "无法连接：" + esc(S.probe.msg || "域名无法解析")) + "</div>" : "") +
    (preview ? '<div class="fhint">接口路径预览：' + esc(preview) + "</div>" : "") + "</div></div>" + rule + "</div>";

  /* 凭据 */
  html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">凭据</div><span class="dsec-hint">映射到 <code>apiKey</code> / <code>auth</code>，不新增字段</span></div>' + renderCredBlock(c) + "</div>";

  /* 模型 */
  const discMeta = c.discOn ? (isDraft ? "保存后可运行" : (w.discovered ? "发现 " + w.discovered + " 个模型 · 2 分钟前" : "尚未运行发现")) : "未开启 · 只使用目录 / 手动模型";
  html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">模型</div><span class="dsec-hint">手写字段越少，越能跟随目录更新</span></div>' +
    '<div class="disc-panel"><div class="disc-line">' +
    '<label class="switch" title="开启后 omp 会从端点自动发现模型"><input type="checkbox" data-change="c.disc-toggle"' + (c.discOn ? " checked" : "") + ' aria-label="自动发现"><span class="sw-track"></span></label>' +
    '<span class="disc-title">自动发现</span>' +
    (c.discOn ? sel("c.discType", c.discType, DISC_TYPES.map((d) => ({ value: d.id, label: d.label })), { cls: "is-sm", ariaLabel: "自动发现类型", attrs: 'style="flex:1;min-width:160px"' }) : '<span class="fhint">开启后可用 omp 的 discovery 从端点读取模型列表</span>') +
    '<span class="disc-meta">' + esc(discMeta) + "</span></div>" +
    (c.discOn && DISC_MAP[c.discType] && DISC_MAP[c.discType].desc ? '<div class="fhint" style="margin:0">' + esc(DISC_MAP[c.discType].desc) + "</div>" : "") +
    (c.discOn ? '<div class="disc-opts">' +
      '<div class="field"><div class="flabel">超时 <code>timeoutMs</code></div><input class="input mono" data-input="c.discTimeout" placeholder="留空（默认 10000）" value="' + esc(c.discTimeout || "") + '" inputmode="numeric" aria-label="发现超时毫秒"></div>' +
      (c.discType === "openai-models-list" ? '<span class="switch-row" title="默认在 Base URL 后补 /v1 再请求 /models；网关的 OpenAI 兼容面挂在版本化路径时关闭"><label class="switch"><input type="checkbox" data-change="c.injectV1"' + (c.injectV1 ? " checked" : "") + ' aria-label="injectV1：补 /v1 再请求 /models"><span class="sw-track"></span></label><span>补 <code>/v1</code> 再请求 <code>/models</code></span></span>' : "") +
      (c.discType === "openai-models-list" || c.discType === "lm-studio" || c.discType === "proxy" ? '<span class="switch-row" title="默认相信端点自己在 /models 里声明的思考档位；端点声明的档位不可用时关闭"><label class="switch"><input type="checkbox" data-change="c.advertisedReasoning"' + (c.advertisedReasoning ? " checked" : "") + ' aria-label="advertisedReasoning：相信端点声明的思考档位"><span class="sw-track"></span></label><span>相信端点声明的思考档位</span></span>' : "") +
      "</div>" : "") + "</div>" +
    '<div class="dsec-head"><div class="dsec-title">手动模型 <span class="dsec-count">' + totalModels + '</span></div><div class="dsec-actions">' +
    '<div class="input-wrap has-clear" style="width:128px">' + ic("search", 12, "iw-ic") + '<input class="input is-sm" data-input="modelQuery" data-focus="modelQuery" placeholder="搜索模型" value="' + esc(S.modelQuery || "") + '" aria-label="搜索手动模型" style="padding-left:26px;padding-right:8px"></div>' +
    '<div class="add-wrap"><button type="button" class="btn btn-outline btn-sm" data-action="toggle-add-menu" aria-haspopup="menu" aria-expanded="' + (S.router.addMenu ? "true" : "false") + '">' + ic("plus", 12) + "<span>添加模型</span>" + ic("chevron-down", 11) + "</button>" + (S.router.addMenu ? renderAddMenu() : "") + "</div>" +
    "</div></div>";
  if (!totalModels) {
    html += '<div class="empty-state is-sm is-dashed"><strong>还没有模型</strong><p>手动添加，或开启自动发现后从发现结果导入；未导入的模型仍会由自动发现提供。</p><div class="es-actions">' + btn("手动添加", { action: "open-drawer-new", kind: "outline", size: "sm", icon: "plus" }) + btn("从发现结果选择", { action: "open-import", kind: "ghost", size: "sm", icon: "download" }) + "</div></div>";
  } else if (!models.length) {
    html += '<div class="empty-state is-sm"><strong>没有匹配「' + esc(S.modelQuery) + '」的模型</strong><p>换个关键词，或清除搜索。</p><div class="es-actions"><button type="button" class="lnk-btn" data-action="clear-model-query">清除搜索</button></div></div>';
  } else {
    html += modelTableCustom(models, isDraft ? (c.id || "__draft__") : S.providerId);
  }
  if (!isDraft && w.discovered) {
    const extra = ["gpt-5-mini", "deepseek-v4.1-flash", "gemini-2.5-pro"].filter((x) => !allModels.some((m) => m.id === x));
    html += '<div class="discovered-strip"><strong>自动发现（未固化）</strong>' + extra.map((x) => '<span class="chip mono" title="由自动发现提供，未写入 models.yml">' + esc(x) + '</span>').join("") + "<span>未导入的模型继续由自动发现提供</span></div>";
  }
  html += "</div>";

  /* 高级 + YAML */
  html += '<div class="dsec">' + renderAdvanced(c, false) + "</div>";
  html += '<div class="dsec"><button type="button" class="adv-toggle" data-action="c-yaml-toggle" aria-expanded="' + (c.yamlOpen ? "true" : "false") + '">' + ic(c.yamlOpen ? "chevron-down" : "chevron-right", 13) + '<span class="adv-toggle-title">YAML 片段预览</span><small>只读 · Key 已遮罩 · 与保存后生成的 models.yml 一致</small></button>' + (c.yamlOpen ? yamlInlineCard(c) : "") + "</div>";
  return html + "</div>";
}

function renderOverrideDetail() {
  const c = S.c || overrideCfg(), w = S.w, id = S.providerId || "anthropic";
  const p = BY_ID[id] || provOf(id);
  const cfg = w.configured[id] || { kind: "override", main: "覆盖中", tone: "warn", icon: "layers", badge: "未保存" };
  const urlCheck = baseUrlCheck(c.baseUrl);
  const blank = isOverrideBlank(c);
  const ovErr = jsonErr(c.overrides);
  const health = w.health[id];
  const testing = S.testingId === id;
  const name = (c.name || "").trim() || p.name || id;

  let html = '<div class="detail" data-detail="override">';
  html += '<div class="dhead"><div class="dhead-main">' + provAvatar(p, "is-xl") + '<div class="dhead-title"><div class="dhead-name-row"><span class="dhead-name">' + esc(name) + "</span>" + mainTag(cfg) + (cfg.badge ? tag(esc(cfg.badge), "muted") : "") + (health && health.status === "fail" ? tag("测试失败", "err", "x-circle") : "") +
    '</div><div class="dhead-sub"><code>' + esc(id) + "</code><span>·</span><span>覆盖内置服务商</span>" + copyIdBtn(id) + "</div></div></div>" +
    '<div class="dhead-actions">' +
    btn(testing ? "测试中…" : "测试连接", { action: "test-conn", kind: "outline", icon: testing ? "loader" : "play", spin: testing, disabled: testing || (!c.baseUrl.trim() && !c.envName.trim()), title: (!c.baseUrl.trim() && !c.envName.trim()) ? "先填写 Base URL 或凭据" : "测试会用你覆盖后的地址与 Key 探测端点", data: { id: id } }) +
    btn("移除覆盖", { action: "remove-override-ask", kind: "danger-soft", icon: "trash", data: { id: id } }) +
    "</div></div>";
  html += '<div class="alert is-warn">' + ic("layers", 14, "alert-ic") + '<div class="alert-body">正在覆盖内置服务商 <code>' + esc(id) + "</code> 的默认行为。<b>只填写要改的字段</b>，其余继续沿用内置默认。</div></div>";
  if (blank) html += '<div class="rulebar">' + ic("alert-triangle", 13) + "<div>还没有填写任何覆盖项；覆盖项至少要填写一项（Base URL、请求头、Key、模型覆盖等）。</div></div>";
  if (health) html += resultCard(health, { id: id });

  /* 连接（无 api / type） */
  html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">连接</div><span class="dsec-hint">协议与端点类型沿用内置默认，不在此处修改</span></div>' +
    '<div class="fgrid">' +
    '<div class="field span2"><div class="flabel">Base URL <code>baseUrl</code><small>可选 · 只覆盖地址</small></div><div class="input-row"><input class="input mono' + (urlCheck && urlCheck.level === "err" ? " is-invalid" : "") + '" data-input="c.baseUrl" data-focus="c.baseUrl" placeholder="https://proxy.corp.local/anthropic" value="' + esc(c.baseUrl) + '" autocomplete="off" spellcheck="false" aria-label="Base URL">' +
    btn(S.probing ? "探测中…" : "探测端点", { action: "probe", kind: "ghost", icon: S.probing ? "loader" : "zap", spin: S.probing, disabled: !c.baseUrl.trim() || S.probing, title: !c.baseUrl.trim() ? "先填写 Base URL" : "只探测端点是否可达" }) + "</div>" +
    (urlCheck ? '<div class="fhint ' + (urlCheck.level === "err" ? "is-err" : "is-warn") + '">' + ic(urlCheck.level === "err" ? "alert-circle" : "alert-triangle", 12) + " " + esc(urlCheck.msg) + "</div>" : "") +
    (S.probe && S.probe.for === c.baseUrl ? '<div class="fhint ' + (S.probe.ok ? "is-ok" : "is-err") + '">' + ic(S.probe.ok ? "check-circle" : "alert-circle", 12) + " " + (S.probe.ok ? "端点可达 · HTTP 200 · 0.3s" : "无法连接：" + esc(S.probe.msg || "域名无法解析")) + "</div>" : "") + "</div>" +
    '<div class="field"><div class="flabel">名称 <small>仅展示，不写入 models.yml</small></div><input class="input" data-input="c.name" data-focus="c.name" placeholder="留空沿用内置名称" value="' + esc(c.name) + '" autocomplete="off" aria-label="名称"></div>' +
    "</div></div>";

  /* 凭据 */
  html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">凭据</div><span class="dsec-hint">留空则沿用内置的凭据解析</span></div>' + renderCredBlock(c) + "</div>";

  /* 模型覆盖（无添加模型） */
  html += '<div class="dsec"><div class="dsec-head"><div class="dsec-title">模型覆盖 <code>modelOverrides</code></div><div class="dsec-actions"><span class="dsec-hint">JSON · key 支持通配符 <code>*</code></span></div></div>' +
    '<div class="rulebar is-subtle">' + ic("info", 13) + "<div>内置模型由 omp 目录提供，这里不新增模型。需要改某个模型的字段？用 <code>modelOverrides</code>，只写要改的字段。</div></div>" +
    '<textarea class="textarea mono' + (ovErr ? " is-invalid" : "") + '" rows="4" data-input="c.overrides" data-focus="c.overrides" spellcheck="false" placeholder=\'{ "claude-*": { "reasoning": false } }\' aria-label="modelOverrides JSON">' + esc(c.overrides || "") + "</textarea>" +
    (ovErr ? '<div class="ferr">' + ic("alert-circle", 12) + "<span>" + esc(ovErr) + "</span></div>" : '<div class="fhint">key 支持通配符，例如 <code>claude-*</code>、<code>*/claude-*</code>；条目字段为模型覆盖子集，<code>cost</code> 可只写部分字段。</div>') +
    "</div>";

  /* 高级 + YAML */
  html += '<div class="dsec">' + renderAdvanced(c, true) + "</div>";
  html += '<div class="dsec"><button type="button" class="adv-toggle" data-action="c-yaml-toggle" aria-expanded="' + (c.yamlOpen ? "true" : "false") + '">' + ic(c.yamlOpen ? "chevron-down" : "chevron-right", 13) + '<span class="adv-toggle-title">YAML 片段预览</span><small>只读 · 只包含 <code>baseUrl</code> / <code>modelOverrides</code> 等你填写的字段</small></button>' + (c.yamlOpen ? yamlInlineCard(c) : "") + "</div>";
  return html + "</div>";
}

/* ============ 6.6 template menu (S-18) ============ */
function renderTemplateMenu() {
  const item = (tpl, iconName, name, desc, code, extra, dataId) =>
    '<button type="button" class="menu-item ' + (extra || "") + '" role="menuitem" data-action="template" data-tpl="' + tpl + '"' + (dataId ? ' data-id="' + dataId + '"' : "") + '><span class="mi-ic">' + ic(iconName, 14) + '</span><span class="mi-text"><strong>' + esc(name) + "</strong><small>" + esc(desc) + "</small></span>" + (code ? '<code class="mi-code">' + esc(code) + "</code>" : "") + "</button>";
  let html = '<div class="menu" role="menu" aria-label="新建服务商模板">' +
    '<div class="menu-label">新建自定义服务商</div>' +
    item("openai", "zap", "OpenAI 兼容网关", "大多数网关、自建服务、vLLM 等", "api: openai-completions") +
    item("anthropic", "sparkle", "Anthropic 兼容", "Claude 兼容代理", "api: anthropic-messages") +
    item("google", "globe", "Google Gemini 兼容", "Gemini 兼容端点", "api: google-generative-ai") +
    item("azure", "server", "Azure OpenAI", "Azure 部署", "api: azure-openai-responses") +
    item("local", "terminal", "本地引擎（自定义地址）", "远程 Ollama / LM Studio / llama.cpp", "auth: none + discovery") +
    item("blank", "file", "空白服务商", "从零开始，不预置任何字段", "不写 api") +
    '<div class="menu-sep"></div>' +
    item("override", "layers", "覆盖内置服务商…", "选择内置服务商后创建同 id 覆盖项", "不改协议", "is-override") +
    '<div class="menu-foot">模板只预填它明确需要的字段；其余留空即继承默认。</div></div>';
  if (S.tplOverride) {
    html += '<div class="menu-sub" role="menu" aria-label="选择要覆盖的内置服务商"><div class="menu-label">选择要覆盖的内置服务商</div>' +
      ["anthropic", "openai", "google", "deepseek", "openrouter", "groq"].map((id) => {
        const p = BY_ID[id];
        return '<button type="button" class="menu-item" role="menuitem" data-action="template" data-tpl="override" data-id="' + id + '"><span class="mi-ic" style="background:transparent">' + provAvatar(p, "is-sm") + '</span><span class="mi-text"><strong>' + esc(p.name) + "</strong><small>" + esc((p.env || [])[0] || "账号登录") + "</small></span></button>";
      }).join("") +
      '<div class="menu-foot">覆盖只写要改的字段，不出现 api / type 与手动模型。</div></div>';
  }
  return html;
}

/* ============ 6.7 catalog tab (S-12) ============ */
function catAlerts() {
  const w = S.w;
  if (w.cat.status === "ok" || !w.cat.warns) return [];
  const all = [
    { id: "a1", provider: "anthropic", msg: "<code>anthropic</code> model discovery failed (unauthenticated): 401 Unauthorized", raw: "Warning: anthropic model discovery failed (unauthenticated): 401 Unauthorized\n  url: https://api.anthropic.com/v1/models" },
    { id: "a2", provider: "corp-gw", msg: "<code>corp-gw</code> model discovery failed (timeout): request timed out after 3000ms", raw: "Warning: corp-gw model discovery failed (timeout): request timed out after 3000ms\n  url: https://gw.corp.local/v1/models" }
  ];
  return all.slice(0, Math.min(w.cat.warns, all.length));
}
function renderCatalogTab() {
  const w = S.w, ui = S.catUI;
  const loading = ui.loading || w.cat.status === "loading";
  const alerts = loading ? [] : catAlerts();
  const isEmpty = !loading && (ui.empty || (w.cat.models === 0 && w.cat.status === "ok"));
  let html = "";
  if (alerts.length) {
    html += '<div class="cat-alerts">' + alerts.map((a) => {
      const open = ui.expanded.indexOf(a.id) >= 0;
      return '<div class="calert"><div class="calert-head">' + ic("alert-triangle", 14, "calert-ic") + '<span class="calert-msg" title="' + esc(a.raw) + '">' + a.msg + "</span>" + tag(esc(a.provider), "muted is-mono is-sm", "server") +
        '<div class="calert-tools"><button type="button" class="lnk-btn" data-action="calert-toggle" data-id="' + a.id + '" aria-expanded="' + open + '">' + (open ? "收起原文" : "查看原文") + ic(open ? "chevron-up" : "chevron-down", 12) + "</button>" +
        '<button type="button" class="lnk-btn" data-action="copy" data-text="' + esc(a.raw) + '">复制</button>' +
        '<button type="button" class="lnk-btn" data-action="cat-goto-provider" data-id="' + a.provider + '">转到服务商</button></div></div>' +
        (open ? '<div class="calert-raw"><div class="cr-lab">omp 原文（已脱敏 · 最多 4KB）</div><pre>' + esc(a.raw) + "</pre></div>" : "") + "</div>";
    }).join("") + "</div>";
  }
  const provOpts = [{ value: "all", label: "全部服务商" }].concat(CAT_MODELS.map((m) => m.p).filter((v, i, a) => a.indexOf(v) === i).map((p) => ({ value: p, label: provOf(p).name || p })));
  html += '<div class="cat-tools">' +
    '<div class="input-wrap has-clear">' + ic("search", 14, "iw-ic") + '<input class="input is-sm" data-input="catUI.query" data-focus="catUI.query" placeholder="搜索模型、ID、服务商" value="' + esc(ui.query) + '" aria-label="搜索模型" autocomplete="off">' + (ui.query ? '<button type="button" class="icon-btn is-sm iw-clear" data-action="cat-clear-query" aria-label="清除搜索">' + ic("x", 12) + "</button>" : "") + "</div>" +
    sel("catUI.provider", ui.provider, provOpts, { cls: "is-sm", ariaLabel: "按服务商筛选" }) +
    sel("catUI.kind", ui.kind, [{ value: "chat", label: "对话模型" }, { value: "all", label: "全部类型" }], { cls: "is-sm is-kind", ariaLabel: "按类型筛选" }) +
    '<span class="cat-count" id="cat-count">' + (loading ? "—" : "") + "</span>" +
    btn(ui.refreshing || loading ? "刷新中…" : "刷新模型目录", { action: "refresh-catalog", kind: "ghost", size: "sm", icon: "refresh", spin: ui.refreshing || loading, disabled: ui.refreshing || loading }) + "</div>";

  if (loading) {
    html += '<div class="cat-tbl">' + Array.from({ length: 8 }).map(() => '<div class="cat-skel-row"><span class="skeleton" style="height:11px;width:62%"></span><span class="skeleton" style="height:11px;width:70%"></span><span class="skeleton" style="height:11px;width:80%"></span><span class="skeleton" style="height:11px;width:70%"></span><span class="skeleton" style="height:11px;width:60%"></span><span class="skeleton" style="height:11px;width:70%"></span></div>').join("") + "</div>" + '<div class="cat-loading-note">' + ic("loader", 14, "spin") + " 正在读取模型目录（omp models --json --kind all）…</div>";
    return html;
  }
  if (isEmpty) {
    html += '<div class="cat-empty">' + emptyState("server", "还没有可用模型", "接入一个服务商后，模型会出现在这里。内置服务商通过环境变量或登录接入；自定义服务商可以通过自动发现读取模型。", btn("去服务商页", { action: "tab", kind: "primary", size: "sm", icon: "arrow-left", data: { tab: "providers" } })) + "</div>";
    return html;
  }
  const q = ui.query.trim().toLowerCase();
  const rows = CAT_MODELS.filter((m) => {
    if (ui.provider !== "all" && m.p !== ui.provider) return false;
    if (ui.kind === "chat" && m.kind !== "chat") return false;
    if (q && (m.name + " " + m.id + " " + m.p + "/" + m.id + " " + (provOf(m.p).name || "")).toLowerCase().indexOf(q) < 0) return false;
    return true;
  });
  if (!rows.length) {
    html += '<div class="cat-empty">' + emptyState("search", "没有匹配的模型", "试试其他关键词，或清除服务商 / 类型筛选条件。", btn("清除筛选", { action: "cat-clear-filters", kind: "outline", size: "sm", icon: "x" })) + "</div>";
    return html;
  }
  html += '<div class="cat-tbl' + (ui.refreshing ? " cat-refreshing" : "") + '"><div class="cat-head"><span>模型</span><span>类型</span><span>能力</span><span>上下文 / 最大输出</span><span>定价</span><span style="text-align:right">操作</span></div>' +
    rows.map((m) => {
      const p = provOf(m.p), selector = m.p + "/" + m.id, isDef = w.defaultModel === selector;
      return '<div class="cat-row' + (S.flash && S.flash.cat === selector ? " is-flash" : "") + '">' +
        '<div class="cat-model">' + provAvatar(p, "is-sm") + '<div class="cm-text"><strong>' + esc(m.name) + "</strong><small>" + esc(selector) + "</small></div></div>" +
        '<span class="cat-kind">' + esc(m.kind) + "</span>" +
        '<span class="cat-caps mcaps">' + capsHtml(m.caps, 3) + (m.caps.length > 3 ? '<span class="mcap">+' + (m.caps.length - 3) + "</span>" : "") + "</span>" +
        '<span class="cat-ctx">' + fmtK(m.ctx) + " <small>/ " + fmtK(m.max) + "</small></span>" +
        '<span class="cat-price">' + priceTag(m.price) + "</span>" +
        '<span class="cat-actions">' + (isDef ? tag("默认", "ok is-sm", "check") : '<button type="button" class="lnk-btn" data-action="set-default" data-model="' + esc(selector) + '">设为默认</button>') + iconBtn("copy", "复制 selector", "copy-selector", { cls: "is-sm", data: { model: selector }, size: 12 }) + "</span></div>";
    }).join("") +
    '<div class="cat-more">显示 ' + rows.length + " 个 · 目录共 " + w.cat.models + " 个模型" + (rows.length < w.cat.models ? "（使用搜索或筛选缩小范围，长列表使用虚拟滚动）" : "") + "</div></div>";
  return html;
}

/* ============ 6.8 roles tab (S-13) ============ */
function renderRolesTab() {
  const w = S.w, r = w.roles;
  const ROLE_SELECTS = ["", "deepseek/deepseek-v4.1-flash", "deepseek/deepseek-reasoner", "anthropic/claude-opus-4-5", "anthropic/claude-sonnet-4-6", "openai/gpt-5", "openai/gpt-5-mini", "corp-gw/gpt-5", "corp-gw/claude-opus-4-5"];
  const roleSel = (role, val) => sel("role", val, ROLE_SELECTS.map((v) => ({ value: v, label: v || "留空（由 omp 自动选择）" })), { cls: "is-sm", ariaLabel: role + " 角色模型", attrs: 'data-role="' + role + '"' });
  const rows = [
    { k: "default", name: "默认模型", code: "default", desc: "未在其它角色中指定的任务都使用它；与顶部栏共用同一个值，只在这里或顶部修改一次。", shared: true },
    { k: "smol", name: "轻量任务", code: "smol", desc: "标题生成、摘要、提交信息等短任务。" },
    { k: "slow", name: "深度推理", code: "slow", desc: "复杂规划、代码审查与长链路推理。" },
    { k: "advisor", name: "顾问", code: "advisor", desc: "主模型卡住时给出建议；留空则由 omp 自动选择。" },
    { k: "vision", name: "图片理解", code: "vision", desc: "需要读取截图或图片时使用。" }
  ];
  let html = '<div class="alert is-quiet roles-note">' + ic("info", 14, "alert-ic") + '<div class="alert-body">角色决定每项功能用哪个模型；值格式 <code>provider/model</code>，留空由 omp 自动选择。<b>默认模型在顶部栏修改</b>，这里与顶部共用同一个值。</div></div>';
  html += '<div class="role-card"><div class="role-card-head"><div><div class="role-card-title">' + ic("sliders", 14) + '角色矩阵 <span class="tag is-muted is-sm">沿用现有行为</span></div><div class="role-card-desc">来自 omp 配置 <code>modelRoles</code>；修改后保存走原有路径，不改变角色 / 备用链 / Advisor 的读写逻辑。</div></div></div>' +
    rows.map((x) => '<div class="role-row"><div class="role-name">' + esc(x.name) + "<code>" + x.code + '</code>' + (x.shared ? tag("与顶部栏共用", "accent is-sm") : "") + '</div><div class="role-desc">' + esc(x.desc) + '</div><div class="role-val">' + roleSel(x.k, r[x.k] || "") + "</div></div>").join("") + "</div>";
  html += '<div class="role-card"><div class="role-card-head"><div><div class="role-card-title">' + ic("shield", 14) + 'Advisor 与备用链</div><div class="role-card-desc">顾问模型与主模型失败时的回退顺序；保存后由 omp 写入 <code>config.yml</code>，不重启模型内核。</div></div>' + tag("沿用现有行为", "muted is-sm") + "</div>" +
    '<div class="adv-switch-line"><div><strong>启用 Advisor</strong><small>主模型多次失败或卡住时调用顾问模型给出建议；模型由上方「顾问」角色决定。</small></div><label class="switch"><input type="checkbox" data-change="roles-adv"' + (S.rolesAdv !== false ? " checked" : "") + ' aria-label="启用 Advisor"><span class="sw-track"></span></label></div>' +
    '<div class="adv-switch-line" style="display:block"><strong style="margin-bottom:5px">备用链 <code>fallbackChains.default</code></strong><div class="chain-list"><div class="chain-row"><span class="chain-step">corp-gw/gpt-5</span><span class="chain-arrow">→</span><span class="chain-step">openai/gpt-5</span><span class="chain-arrow">→</span><span class="chain-step">anthropic/claude-opus-4-5</span><span class="muted" style="margin-left:auto;font-size:11px">按顺序回退</span></div></div><div class="fhint" style="margin-top:6px">备用链只影响主模型不可用时的回退顺序；不修改 <code>modelRoles.default</code>。</div></div></div>';
  return html;
}

/* ============ 6.9 env tab (S-14) ============ */
function envRefs(name) {
  const out = [], seen = {};
  const push = (t) => { if (!seen[t]) { seen[t] = 1; out.push(t); } };
  Object.keys(S.w.configured).forEach((id) => {
    const cfg = S.w.configured[id], p = BY_ID[id];
    if (p && cfg.kind === "builtin" && (p.env || []).indexOf(name) >= 0) push(p.name);
    if (cfg.apiKeyEnv === name) push((cfg.kind === "override" ? (p ? p.name : id) + "（覆盖）" : (cfg.prov && cfg.prov.name) || id));
  });
  if (S.c && S.c.cred === "env" && (S.c.envName || "").trim() === name) {
    if (S.c.mode === "override") push((BY_ID[S.c.id] ? BY_ID[S.c.id].name : S.c.id) + "（覆盖）");
    else push("自定义 · " + (S.c.id || "未命名"));
  }
  return out;
}
function renderEnvTab() {
  const w = S.w, ui = S.envUI;
  let html = '<div class="env-intro">' + ic("info", 14) + '<div>这些变量会注入内嵌内核与 omp CLI 子进程；<code>models.yml</code> 里 <code>apiKey</code> 写变量名时会读取它。系统环境变量中的同名值会被这里的值覆盖（仅对 OmpBuddy 生效）；宿主环境的值 OmpBuddy 不读取也不同步。</div></div>';
  html += '<div class="env-toolbar">' + btn("添加变量", { action: "env-add", kind: "primary", icon: "plus" }) + '<span class="env-count">应用内 ' + w.env.length + " 个变量 · 系统环境 " + w.sysEnv.length + " 个（只读）</span></div>";

  /* app env card */
  html += '<div class="env-card"><div class="env-card-head"><strong>应用内设置</strong><span class="ec-count">' + w.env.length + '</span><span class="ec-note">值默认掩码；显示后 10 秒自动隐藏</span></div>';
  if (ui.adding) html += envAddRow();
  if (w.env.length) {
    html += '<div class="env-tbl"><div class="env-head"><span>变量名</span><span>值</span><span>被引用</span><span>来源</span><span style="text-align:right">操作</span></div>' +
      w.env.map((e) => {
        const rev = !!ui.revealed[e.name];
        const refs = envRefs(e.name);
        const sysSame = w.sysEnv.indexOf(e.name) >= 0;
        return '<div class="env-rowwrap"><div class="env-row">' +
          '<div class="env-name"><code title="' + esc(e.name) + '">' + esc(e.name) + "</code>" + iconBtn("copy", "复制变量名", "copy", { cls: "is-sm", data: { text: e.name }, size: 12 }) + "</div>" +
          '<div class="env-val' + (rev ? " is-revealed" : "") + '"><code>' + (rev ? esc(e.value) : maskValue(e.value)) + "</code>" + (rev ? '<span class="env-auto">' + ic("clock", 10) + "10 秒后自动隐藏</span>" : "") + "</div>" +
          '<div class="env-refs">' + (refs.length ? refs.map((r) => tag(esc(r), "muted is-sm")).join("") : '<span class="dim">—</span>') + "</div>" +
          '<div class="env-src">' + tag("应用内设置", "accent is-sm") + "</div>" +
          '<div class="env-ops">' + iconBtn(rev ? "eye-off" : "eye", rev ? "隐藏值" : "显示值", "env-eye", { cls: "is-sm", data: { name: e.name }, size: 14 }) +
          iconBtn("copy", "复制值", "env-copy", { cls: "is-sm", data: { name: e.name }, size: 14 }) +
          iconBtn("edit", "编辑变量", "env-edit", { cls: "is-sm", data: { name: e.name }, size: 14 }) +
          iconBtn("trash", "删除变量", "env-delete", { cls: "is-sm is-danger", data: { name: e.name }, size: 14 }) + "</div></div>" +
          (sysSame ? '<div class="env-hintline">' + ic("alert-triangle", 11) + "系统环境中已存在同名变量，保存后将覆盖（仅对 OmpBuddy 内核生效）。</div>" : "") + "</div>";
      }).join("") + "</div>";
  } else if (!ui.adding) {
    html += '<div class="env-empty">' + emptyState("key", "还没有应用内环境变量", "接入内置服务商时会自动写入；也可以手动添加，变量名与 catalog 中的环境变量一致时会被自动关联。", btn("添加变量", { action: "env-add", kind: "outline", size: "sm", icon: "plus" }), "is-sm") + "</div>";
  }
  html += '<div class="env-card-foot">' + ic("info", 12) + "<span>变量名只接受字母、数字与下划线，且不能以数字开头；<code>PI_*</code>、<code>OMP_PROFILE</code>、<code>NODE_OPTIONS</code> 等保留键与 <code>PB_</code> 前缀会被拒绝。</span></div></div>";

  /* system env card */
  const sysOnly = w.sysEnv.filter((n) => !envHas(w, n));
  html += '<div class="env-card"><div class="env-card-head"><strong>来自系统环境（只读）</strong><span class="ec-count">' + sysOnly.length + '</span><span class="ec-note">OmpBuddy 不读取、不保存它的值</span></div>';
  if (sysOnly.length) {
    html += '<div class="env-tbl"><div class="env-head"><span>变量名</span><span>值</span><span>被引用</span><span>来源</span><span style="text-align:right">操作</span></div>' +
      sysOnly.map((n) => {
        const refs = envRefs(n);
        return '<div class="env-row is-sys"><div class="env-name"><code>' + esc(n) + "</code>" + iconBtn("copy", "复制变量名", "copy", { cls: "is-sm", data: { text: n }, size: 12 }) + "</div>" +
          '<div class="env-val"><code>••••••（已隐藏）</code></div>' +
          '<div class="env-refs">' + (refs.length ? refs.map((r) => tag(esc(r), "muted is-sm")).join("") : '<span class="dim">—</span>') + "</div>" +
          '<div class="env-src">' + tag("系统环境变量（只读）", "outline is-sm") + "</div>" +
          '<div class="env-ops">' + iconBtn("copy", "复制变量名", "copy", { cls: "is-sm", data: { text: n }, size: 14 }) + "</div></div>";
      }).join("") + "</div>";
  } else {
    html += '<div class="env-empty">' + emptyState("info", "没有来自系统环境的同名变量", "如果系统中设置了服务商需要的环境变量，而应用内没有同名变量，会在这里只读出现。", "", "is-sm") + "</div>";
  }
  html += '<div class="env-card-foot">' + ic("info", 12) + "<span>由操作系统环境提供，OmpBuddy 不读取也不保存它的值；如需在应用内覆盖，请点击「添加变量」使用同名变量，保存后仅对 OmpBuddy 内核生效。</span></div></div>";
  return html;
}
function renderCandidates(name) {
  const q = (name || "").toLowerCase();
  const list = ENV_CANDIDATES.filter((c) => !S.w.env.some((e) => e.name === c.name) && (!q || c.name.toLowerCase().indexOf(q) >= 0 || c.provider.toLowerCase().indexOf(q) >= 0)).slice(0, 8);
  if (!list.length) return "";
  return '<div class="cand" role="listbox" aria-label="环境变量候选">' + list.map((c) => '<button type="button" class="cand-item" role="option" data-action="env-cand" data-name="' + esc(c.name) + '"><code>' + esc(c.name) + "</code><small>" + esc(c.provider) + "</small></button>").join("") + "</div>";
}
function envAddRow() {
  const ui = S.envUI;
  const name = ui.name || "";
  const err = ui.edit ? null : envNameError(name.trim());
  const cands = (!ui.edit && ui.candOpen) ? renderCandidates(name) : "";
  return '<div class="env-addrow"><div class="ear-grid">' +
    '<div class="ear-name">' + ic("key", 13, "") + '<input class="input mono' + (err ? " is-invalid" : "") + '" data-input="envUI.name" data-focus="envUI.name" placeholder="变量名，如 DEEPSEEK_API_KEY" value="' + esc(name) + '" autocomplete="off" spellcheck="false" aria-label="变量名" aria-invalid="' + (err ? "true" : "false") + '"' + (ui.edit ? " disabled" : "") + ">" + cands + "</div>" +
    '<input class="input mono" type="password" data-input="envUI.value" data-focus="envUI.value" placeholder="变量值" value="' + esc(ui.value) + '" autocomplete="off" spellcheck="false" aria-label="变量值">' +
    '<div class="ear-actions">' + btn(ui.edit ? "保存" : "添加", { action: "env-add-save", kind: "primary", size: "sm", disabled: !!err || !name.trim() || !(ui.value || "").trim() }) + btn("取消", { action: "env-add-cancel", kind: "ghost", size: "sm" }) + "</div></div>" +
    (err ? '<div class="ferr" role="alert">' + ic("alert-circle", 12) + "<span>" + err + "</span></div>" : (ui.edit ? '<div class="fhint">只修改变量值；变量名不可修改，需要改名请删除后重新添加。</div>' : '<div class="fhint">输入时会显示 catalog 中的环境变量候选（名称 · 对应服务商）；保存后立即进入草稿，底部「保存」后生效。</div>')) + "</div>";
}

/* ============ 6.10 diagnostics tab (S-15) ============ */
const PATHS = {
  modelsYml: "C:\\Users\\Garen\\AppData\\Roaming\\OmpBuddy\\omp\\agent\\models.yml",
  settings: "C:\\Users\\Garen\\AppData\\Roaming\\OmpBuddy\\settings.json",
  backups: "C:\\Users\\Garen\\AppData\\Roaming\\OmpBuddy\\backups\\models"
};
function pathRow(label, path, actions) {
  return '<div class="path-row"><span class="path-label">' + esc(label) + '</span><span class="path-val" title="' + esc(path) + '"><bdi>' + esc(path) + "</bdi></span><span class=\"path-actions\">" + actions + "</span></div>";
}
function renderDiagTab() {
  const ui = S.diagUI, w = S.w;
  const preview = ui.preview === "draft";
  const empty = !!ui.empty;
  const lines = empty ? [] : yamlLines(ui.plain, preview);
  let html = "";

  /* 文件与路径 */
  html += '<div class="diag-card"><div class="diag-head"><div class="diag-title">' + ic("folder", 14) + '文件与路径</div><span class="diag-sub">只作用于 OmpBuddy 的隔离 profile，不影响系统里的其它 omp 配置</span></div>' +
    pathRow("models.yml", PATHS.modelsYml, btn("打开文件", { action: "open-path", kind: "outline", size: "sm", icon: "file", data: { path: "models.yml" } }) + btn("显示所在文件夹", { action: "open-path", kind: "ghost", size: "sm", icon: "folder", data: { path: "models.yml" } })) +
    pathRow("settings.json", PATHS.settings, btn("显示所在文件夹", { action: "open-path", kind: "ghost", size: "sm", icon: "folder", data: { path: "settings.json" } })) +
    pathRow("备份目录", PATHS.backups, btn("显示所在文件夹", { action: "open-path", kind: "ghost", size: "sm", icon: "folder", data: { path: "backups" } })) +
    '<div class="diag-card-foot">' + ic("info", 12) + "<span><code>models.yml</code> 由 OmpBuddy 生成，手改会被下次保存覆盖；每次保存模型配置前会先备份到备份目录（保留最近 10 份）。</span></div></div>";

  /* 校验 */
  html += '<div class="diag-card"><div class="diag-head"><div class="diag-title">' + ic("shield", 14) + '配置校验</div><span class="diag-sub">不保存，仅对当前草稿运行 omp 原生校验（临时目录，不触网）</span></div>' +
    '<div class="validate-row">' + btn(ui.validating ? "校验中…" : "重新校验当前配置", { action: "diag-validate", kind: "outline", icon: ui.validating ? "loader" : "refresh", spin: ui.validating, disabled: ui.validating }) +
    (ui.validating ? '<span class="validate-result is-busy">' + ic("loader", 13, "spin") + " 校验中…</span>"
      : ui.result === "pass" ? '<span class="validate-result is-ok">' + ic("check-circle", 14) + '校验通过，无告警 <span class="muted" style="font-weight:400">· 刚刚</span></span>'
        : ui.result === "fail" ? '<span class="validate-result is-err">' + ic("x-circle", 14) + '2 项需要修正 <span class="muted" style="font-weight:400">· 刚刚</span></span>'
          : '<span class="muted" style="font-size:12px">尚未运行校验</span>') + "</div>" +
    (ui.result === "fail" && !ui.validating ? '<div class="diag-list">' +
      '<div class="diag-item"><div class="di-top">' + ic("x-circle", 13) + '<span class="di-title">corp-gw：type 与 discovery.type 冲突</span>' + tag("CONFIG_INVALID", "err is-mono is-sm") + tag("type", "outline is-mono is-sm") + '</div><div class="di-msg">type: openai 与 discovery.type: ollama 冲突（后者隐含 ollama）。</div><div class="di-sug"><b>建议：</b>移除 type，或把 type 改为 ollama。</div></div>' +
      '<div class="diag-item"><div class="di-top">' + ic("x-circle", 13) + '<span class="di-title">gw-partner：环境变量 CORP_PARTNER_KEY 未设置</span>' + tag("ENV_MISSING", "err is-mono is-sm") + tag("apiKey", "outline is-mono is-sm") + '</div><div class="di-msg">apiKey 引用了未定义的环境变量，omp 会把变量名当作 Key 发送并导致 401。</div><div class="di-sug"><b>建议：</b>立即创建该变量，或改为直接填写 Key。</div></div>' +
      '</div>' : "") + "</div>";

  /* YAML 预览 */
  const tagPreview = preview ? tag("草稿预览 · 尚未保存", "warn", "edit") : tag("已保存版本", "ok", "check-circle");
  html += '<div class="diag-card"><div class="diag-head"><div class="diag-title">' + ic("file-text", 14) + "models.yml 预览 " + tagPreview + '</div><div class="dsec-actions">' +
    btn("复制", { action: "copy-yaml", kind: "ghost", size: "sm", icon: "copy", disabled: empty }) +
    btn("全屏查看", { action: "open-yaml", kind: "ghost", size: "sm", icon: "external", data: { scope: "diag" }, disabled: empty }) +
    btn(ui.plain ? "隐藏明文" : "显示明文", { action: "diag-plain", kind: ui.plain ? "soft" : "ghost", size: "sm", icon: ui.plain ? "eye-off" : "eye", disabled: empty, title: "显示明文 10 秒后自动恢复遮罩" }) + "</div></div>";
  if (empty) {
    html += '<div class="yaml-empty">' + ic("file-text", 20) + "<strong>当前没有需要写入的 models.yml</strong><span>未配置自定义或覆盖；内置服务商通过环境变量或登录接入，不会写入 models.yml。</span></div>";
  } else {
    if (ui.plain) html += '<div class="rulebar">' + ic("eye", 13) + "<div>正在显示明文：Key、敏感请求头与 extraBody 会以原样显示，<b>10 秒后自动恢复遮罩</b>。复制时同样会复制明文。</div></div>";
    html += codeBlock(lines, { label: "models.yml 预览", addLines: preview ? [14] : [] });
    html += '<div class="diag-card-foot">' + ic("info", 12) + "<span>配置与最近一次保存后的磁盘内容一致，生成规则来自草稿时会标注「草稿预览」；Key、请求头敏感值与 <code>extraBody</code> 默认遮罩，显示明文 10 秒后自动恢复。</span></div>";
  }
  html += "</div>";

  /* P1 占位：备份 + 导入导出 */
  html += '<div class="diag-card p1-card"><div class="diag-head"><div class="diag-title">' + ic("archive", 14) + '备份 <span class="p1-badge">P1</span></div><span class="diag-sub">本迭代只显示路径，不列出 / 不恢复</span></div>' +
    '<div class="p1-row"><span class="p1-name">备份列表（时间 · 服务商数 · 默认模型）</span><span class="btn btn-outline btn-sm">查看列表</span><span class="btn btn-outline btn-sm">恢复</span></div>' +
    '<div class="p1-row"><span class="p1-name">last-good.json 状态</span><span class="tag is-muted is-sm">—</span></div>' +
    '<div class="diag-card-foot">' + ic("info", 12) + "<span>P1：列出 <code>backups/models/*.json</code> 与 <code>last-good.json</code>，恢复前先备份当前配置，再走预检。</span></div></div>";
  html += '<div class="diag-card p1-card"><div class="diag-head"><div class="diag-title">' + ic("download", 14) + '导入与导出 <span class="p1-badge">P1</span></div><span class="diag-sub">脱敏导出 · 合并预览 · models.yml 导入导出</span></div>' +
    '<div class="p1-row"><span class="p1-name">导出 JSON（默认脱敏） / 导入 JSON / 导出 models.yml / 导入 models.yml</span><span class="btn btn-outline btn-sm">导出 JSON…</span><span class="btn btn-outline btn-sm">导入…</span></div>' +
    '<div class="diag-card-foot">' + ic("info", 12) + "<span>P1：导出默认脱敏（<code>apiKey</code> → <code>[REDACTED]</code>）；勾选「包含密钥」需二次确认；导入先展示 diff 预览。</span></div></div>";

  /* 只读项目配置 */
  html += '<div class="diag-card"><div class="diag-head"><div class="diag-title">' + ic("shield", 14) + '来自项目配置的停用项 <span class="tag is-muted is-sm">只读</span></div></div><div class="ro-list">' +
    (w.projectDisabled.length ? w.projectDisabled.map((id) => '<div class="ro-row">' + ic("pause", 13) + "<code>" + esc(id) + "</code><span>来自项目 <code>.omp/config.yml</code>，此处只读；含路径或其它语法的条目原样列出，不参与 OmpBuddy 的停用判定（仅精确匹配裸 id）。</span></div>").join("") : '<div class="ro-row">' + ic("check-circle", 13) + "<span>没有来自项目配置的停用项。</span></div>") +
    '</div><div class="diag-card-foot">' + ic("info", 12) + "<span>本机 <code>.env</code> 文件不是 OmpBuddy 的管理对象（omp 可能从工作区或 agentDir 的 <code>.env</code> 读取）；此处不读取也不展示其内容。</span></div></div>";
  return html;
}

/* ============ 6.11 overlays: drawer (S-10) ============ */
const EFFORTS = ["minimal", "low", "medium", "high", "xhigh", "max"];
const KIND_LIST = [["chat", "chat（默认）", "对话模型"], ["tiny", "tiny", "标题 / 摘要等小任务"], ["image", "image", "图片生成"], ["tts", "tts", "语音合成"], ["stt", "stt", "语音识别"], ["judge", "judge", "评审 / 打分"], ["embedding", "embedding", "向量嵌入"], ["rerank", "rerank", "重排"], ["video", "video", "视频生成"]];
function drawerState() {
  const d = S.drawer;
  if (!d) return { errs: {}, blocked: true, costAny: false };
  const f = d.f, errs = {};
  const idv = (f.id || "").trim();
  if (!idv) errs.id = "模型 ID 为必填";
  else if (/\s/.test(idv)) errs.id = "模型 ID 不能包含空白字符";
  else {
    const list = S.w.manual[d.providerId] || [];
    if (list.some((m) => m.id.toLowerCase() === idv.toLowerCase() && !(d.mode === "edit" && m.id === d.modelId))) errs.id = "模型 ID 「" + idv + "」已存在";
  }
  if (f.thinking && f.thinking.on && (!f.thinking.efforts || !f.thinking.efforts.length)) errs.thinking = "思考模式至少选择一个强度档位（efforts）";
  if (f.contextWindow && f.maxContextWindow && Number(f.maxContextWindow) < Number(f.contextWindow)) errs.maxContextWindow = "最大上下文窗口不能小于上下文窗口（" + fmtK(f.contextWindow) + "）";
  ["contextWindow", "maxContextWindow", "maxTokens", "imageCountBudget"].forEach((k) => {
    if (f[k] !== "" && f[k] != null && !(Number(f[k]) > 0 && isFinite(Number(f[k])))) errs[k] = "请输入大于 0 的数字";
  });
  const keys = ["input", "output", "cacheRead", "cacheWrite"];
  const costAny = !!(f.cost && keys.some((k) => String(f.cost[k] || "").trim() !== ""));
  const costBad = !!(f.cost && keys.some((k) => String(f.cost[k] || "").trim() !== "" && !(Number(f.cost[k]) >= 0 && isFinite(Number(f.cost[k])))));
  if (costBad) errs.cost = "成本必须是大于等于 0 的数字";
  return { errs: errs, blocked: Object.keys(errs).length > 0, costAny: costAny };
}
function dNum(d, st, key, label, placeholder, tokens) {
  const f = d.f, v = f[key] == null ? "" : String(f[key]), set = v !== "";
  const err = st.errs[key] && (v !== "" || d.tried);
  let s = '<div class="ifield' + (set ? " is-set" : "") + '"><div class="flabel-row"><div class="flabel">' + label + " <code>" + key + "</code>" + (set ? '<span class="set-dot"></span><span class="set-txt">已设置</span>' : "") + "</div>" +
    (set ? '<button type="button" class="restore-btn" data-action="drawer-inherit" data-field="' + key + '">恢复继承</button>' : "") + "</div>" +
    '<input class="input mono' + (err ? " is-invalid" : "") + '" inputmode="numeric" data-input="drawer.f.' + key + '" data-focus="drawer.f.' + key + '" placeholder="' + esc(placeholder) + '" value="' + esc(v) + '" aria-label="' + key + '">';
  if (tokens && tokens.length) s += '<div class="tok-row">' + tokens.map(([t, val]) => '<button type="button" class="tok' + (String(v) === String(val) ? " is-on" : "") + '" data-action="drawer-tok" data-field="' + key + '" data-val="' + val + '">' + t + "</button>").join("") + "</div>";
  if (err) s += '<div class="ferr" role="alert">' + ic("alert-circle", 12) + "<span>" + esc(st.errs[key]) + "</span></div>";
  return s + "</div>";
}
function drawerCommon(d, st, modelName) {
  const f = d.f;
  const showIdErr = st.errs.id && (d.mode === "edit" || (f.id || "").trim() !== "" || d.tried);
  const labelBase = modelName || "目录中的名称";
  let html = "";
  html += '<div class="ifield' + ((f.id || "").trim() ? " is-set" : "") + '"><div class="flabel-row"><div class="flabel">模型 ID <code>id</code><em>*</em></div></div>' +
    '<input class="input mono' + (showIdErr ? " is-invalid" : "") + '" data-input="drawer.f.id" data-focus="drawer.f.id" placeholder="例如 gpt-6-mini" value="' + esc(f.id) + '" autocomplete="off" spellcheck="false" aria-label="模型 ID" aria-invalid="' + (showIdErr ? "true" : "false") + '" aria-describedby="dr-id-hint">' +
    (showIdErr ? '<div class="ferr" id="dr-id-hint" role="alert">' + ic("alert-circle", 12) + "<span>" + esc(st.errs.id) + "</span></div>" : '<div class="fhint" id="dr-id-hint">同服务商内唯一；不允许空格。留空字段不会写入 models.yml。</div>') + "</div>";
  html += '<div class="ifield' + (f.name ? " is-set" : "") + '"><div class="flabel-row"><div class="flabel">名称 <code>name</code>' + (f.name ? '<span class="set-dot"></span><span class="set-txt">已设置</span>' : "") + "</div>" + (f.name ? '<button type="button" class="restore-btn" data-action="drawer-inherit" data-field="name">恢复继承</button>' : "") + "</div>" +
    '<input class="input" data-input="drawer.f.name" data-focus="drawer.f.name" placeholder="留空沿用目录中的名称（' + esc(labelBase) + '）" value="' + esc(f.name) + '" aria-label="名称" autocomplete="off"></div>';
  const kindLabel = (KIND_LIST.find((k) => k[0] === (f.kind || "chat")) || KIND_LIST[0])[1];
  html += '<div class="fgrid"><div class="field"><div class="flabel">类型 <code>kind</code></div><div class="dd"><button type="button" class="dd-btn" data-action="drawer-kind-toggle" aria-haspopup="listbox" aria-expanded="' + (!!d.kindOpen) + '"><span>' + esc(kindLabel) + "</span>" + ic(d.kindOpen ? "chevron-up" : "chevron-down", 13, "dd-ic") + "</button>" + (d.kindOpen ? renderKindMenu(f.kind || "chat") : "") + '</div><div class="fhint">chat 不写入 YAML；枚举不含 <code>search</code>。</div></div>' +
    '<div class="field"><div class="flabel">API 协议 <code>api</code></div>' + sel("drawer.f.api", f.api || "", API_OPTS, { placeholder: "继承服务商（默认）", ariaLabel: "API 协议" }) + '<div class="fhint">仅当该模型协议与服务商不同才需要覆盖。</div></div></div>';
  html += dNum(d, st, "contextWindow", "上下文窗口", "继承默认（建议 128K）", [["32K", 32000], ["64K", 64000], ["128K", 128000], ["200K", 200000], ["256K", 256000], ["1M", 1000000]]);
  html += dNum(d, st, "maxContextWindow", "最大上下文窗口", "继承默认（须 ≥ 上下文窗口）", [["200K", 200000], ["256K", 256000], ["1M", 1000000]]);
  html += dNum(d, st, "maxTokens", "最大输出", "继承默认（建议 16K）", [["4K", 4096], ["8K", 8192], ["16K", 16384], ["32K", 32768], ["64K", 65536]]);
  const inputs = [["text", "text"], ["image", "image"], ["audio", "audio"], ["video", "video"]];
  const inSet = !!(f.input && f.input.length);
  html += '<div class="ifield' + (inSet ? " is-set" : "") + '"><div class="flabel-row"><div class="flabel">输入模态 <code>input</code>' + (inSet ? '<span class="set-dot"></span><span class="set-txt">已设置</span>' : "") + "</div>" + (inSet ? '<button type="button" class="restore-btn" data-action="drawer-inherit" data-field="input">恢复继承</button>' : "") + "</div>" +
    '<div class="chip-row">' + inputs.map(([v, l]) => '<button type="button" class="chip' + (f.input.indexOf(v) >= 0 ? " is-on" : "") + '" data-action="drawer-input" data-val="' + v + '" aria-pressed="' + (f.input.indexOf(v) >= 0) + '">' + l + "</button>").join("") + "</div>" +
    '<div class="fhint">留空继承目录默认；显式设置时至少保留 <code>text</code>。</div></div>';
  const tri = (key, label, hint) => {
    const v = f[key] || "inherit";
    return '<div class="ifield' + (v !== "inherit" ? " is-set" : "") + '"><div class="flabel-row"><div class="flabel">' + label + " <code>" + key + "</code>" + (v !== "inherit" ? '<span class="set-txt">' + (v === "true" ? "已设为开" : "已设为关") + "</span>" : "") + "</div>" + (v !== "inherit" ? '<button type="button" class="restore-btn" data-action="drawer-inherit" data-field="' + key + '">恢复继承</button>' : "") + "</div>" +
      '<div class="seg is-block is-sm" role="radiogroup" aria-label="' + label + '">' + [["inherit", "继承"], ["true", "开"], ["false", "关"]].map(([val, l]) => '<button type="button" role="radio" aria-checked="' + (v === val) + '" class="' + (v === val ? "is-on" : "") + '" data-action="drawer-tri" data-field="' + key + '" data-val="' + val + '">' + l + "</button>").join("") + "</div>" +
      '<div class="fhint">' + hint + "</div></div>";
  };
  html += '<div class="fgrid">' + tri("supportsTools", "工具调用", "是否会发起工具调用。") + tri("reasoning", "推理模型", "是否为推理模型。") + "</div>";
  return html;
}
function renderKindMenu(kind) {
  return '<div class="dd-menu" role="listbox" aria-label="模型类型">' + KIND_LIST.map(([v, l, desc]) =>
    '<button type="button" role="option" aria-selected="' + (kind === v) + '" class="dd-opt' + (kind === v ? " is-on" : "") + '" data-action="drawer-kind-pick" data-val="' + v + '"><span>' + esc(l) + "</span><small>" + esc(desc) + "</small>" + (kind === v ? ic("check", 12) : "") + "</button>").join("") +
    '<div class="dd-note">' + ic("info", 11) + " 不含 <code>search</code>：omp 的模型 kind 枚举已移除它。</div></div>";
}
function drawerAbility(d, st) {
  const f = d.f, t = f.thinking || { on: false, efforts: [] };
  let html = "";
  html += '<div class="ifield' + (t.on ? " is-set" : "") + '"><div class="flabel-row"><div class="flabel">思考模式 <code>thinking</code>' + (t.on ? '<span class="set-dot"></span><span class="set-txt">已设置</span>' : "") + "</div>" + (t.on ? '<button type="button" class="restore-btn" data-action="drawer-inherit" data-field="thinking">恢复继承（关闭）</button>' : "") + "</div>" +
    '<div class="think-line"><label class="switch"><input type="checkbox" data-change="drawer.thinking.on"' + (t.on ? " checked" : "") + ' aria-label="启用思考模式"><span class="sw-track"></span></label><span class="fhint">' + (t.on ? "开启后自动带 <code>mode: effort</code> 与空的 <code>efforts</code>，至少选择一个档位。" : "未声明时沿用目录默认（继承，不写入 models.yml）。") + "</span></div>";
  if (t.on) {
    html += '<div class="thinking-box"><div class="fgrid">' +
      '<div class="field"><div class="flabel">模式 <code>mode</code></div>' + sel("drawer.f.thinking.mode", t.mode || "effort", [["effort", "effort · 按档位"], ["budget", "budget · 按 token 预算"], ["google-level", "google-level"], ["anthropic-adaptive", "anthropic-adaptive"], ["anthropic-budget-effort", "anthropic-budget-effort"]].map(([v, l]) => ({ value: v, label: l })), { ariaLabel: "思考模式 mode" }) + "</div>" +
      '<div class="field"><div class="flabel">默认档位 <code>defaultLevel</code></div>' + sel("drawer.f.thinking.defaultLevel", t.defaultLevel || "", EFFORTS.map((v) => ({ value: v, label: v })), { placeholder: "不设置", ariaLabel: "默认思考档位" }) + "</div></div>" +
      '<div class="field"><div class="flabel">档位 <code>efforts</code><em>*</em>' + (t.efforts.length ? '<span class="set-txt">已选 ' + t.efforts.length + " 个</span>" : "") + '</div><div class="chip-row">' + EFFORTS.map((e) => '<button type="button" class="chip' + (t.efforts.indexOf(e) >= 0 ? " is-on" : "") + '" data-action="drawer-effort" data-val="' + e + '" aria-pressed="' + (t.efforts.indexOf(e) >= 0) + '">' + e + "</button>").join("") + "</div>" +
      (st.errs.thinking ? '<div class="ferr" role="alert">' + ic("alert-circle", 12) + "<span>" + esc(st.errs.thinking) + "</span></div>" : '<div class="fhint">至少选择一个；未选 efforts 时无法应用，保存也会被 omp 拒绝。</div>') + "</div>" +
      '<div class="fgrid"><span class="switch-row"><label class="switch"><input type="checkbox" data-change="drawer.f.thinking.supportsDisplay"' + (t.supportsDisplay ? " checked" : "") + ' aria-label="supportsDisplay"><span class="sw-track"></span></label><span>在界面显示思考过程 <code>supportsDisplay</code></span></span>' +
      '<span class="switch-row"><label class="switch"><input type="checkbox" data-change="drawer.f.thinking.requiresEffort"' + (t.requiresEffort ? " checked" : "") + ' aria-label="requiresEffort"><span class="sw-track"></span></label><span>必须指定档位 <code>requiresEffort</code></span></span></div></div>';
  }
  html += "</div>";
  html += dNum(d, st, "imageCountBudget", "图片数量预算", "继承默认", null);
  const keys = [["input", "输入"], ["output", "输出"], ["cacheRead", "缓存读"], ["cacheWrite", "缓存写"]];
  const cost = f.cost || {};
  const any = keys.some(([k]) => String(cost[k] || "").trim() !== "");
  const emptyKeys = keys.filter(([k]) => String(cost[k] || "").trim() === "").map(([k]) => k);
  html += '<div class="ifield' + (any ? " is-set" : "") + '"><div class="flabel-row"><div class="flabel">成本 <code>cost</code><small>$/1M tokens</small>' + (any ? '<span class="set-dot"></span><span class="set-txt">已设置</span>' : "") + "</div>" + (any ? '<button type="button" class="restore-btn" data-action="drawer-cost-clear">留空（不写入）</button>' : "") + "</div>" +
    '<div class="fgrid-4">' + keys.map(([k, l]) => '<div class="field"><div class="flabel"><code>' + k + "</code></div><input class=\"input mono is-sm\" inputmode=\"decimal\" data-input=\"drawer.f.cost." + k + '" data-focus="drawer.f.cost.' + k + '" placeholder="0" value="' + esc(cost[k] || "") + '" aria-label="cost.' + k + '"></div>').join("") + "</div>" +
    '<div class="fhint">单位：美元 / 每百万 tokens；写入后只影响 OmpBuddy 内外显示的估算，不改变计费。留空 = 不写入 cost；一旦填写任意一项，四项都会写入（未填按 0）。</div>' +
    (any && emptyKeys.length ? '<div class="rulebar is-info">' + ic("info", 13) + "<div>未填字段将按 0 写入：<code>" + emptyKeys.map((k) => k + ": 0").join("</code>、<code>") + "</code>。</div></div>" : "") +
    (st.errs.cost ? '<div class="ferr" role="alert">' + ic("alert-circle", 12) + "<span>" + esc(st.errs.cost) + "</span></div>" : "") + "</div>";
  html += '<div class="field"><div class="flabel">兼容覆盖 <code>compat</code><small>JSON · 大多数模型不需要</small></div><textarea class="textarea mono" rows="2" data-input="drawer.f.compatText" data-focus="drawer.f.compatText" spellcheck="false" placeholder=\'{ "supportsDeveloperRole": false }\' aria-label="compat JSON">' + esc(f.compatText || "") + '</textarea><div class="fhint">常用：<code>supportsDeveloperRole</code>、<code>supportsStore</code>、<code>reasoningContentField</code>；未知键会告警但保留。</div></div>';
  return html;
}
function drawerAdvanced() {
  const fields = ["baseUrl 覆盖", "headers", "compat", "tokenizer", "snapcompactShape", "promptCache", "premiumMultiplier", "omitMaxOutputTokens", "sideTurnCache", "preferWebsockets", "contextPromotionTarget", "compactionModel", "remoteCompaction", "imageInputDecoder", "voice / speechFormats", "extra"];
  return '<div class="p1-panel"><div class="dsec-title">高级字段 <span class="p1-badge">P1</span></div>' +
    '<div class="fhint" style="margin:0">以下字段在 P1 提供结构化编辑；P0 可在服务商的「高级设置」中以 JSON 方式编辑 <code>compat</code> 与 <code>extra</code>。</div>' +
    '<div class="chip-row">' + fields.map((x) => '<span class="chip is-static" style="opacity:.55;cursor:not-allowed">' + esc(x) + "</span>").join("") + "</div>" +
    '<div class="rulebar is-subtle">' + ic("info", 13) + "<div>P1 还会提供「复制模型」：生成唯一 ID 并保留显式字段。</div></div></div>";
}
function renderDrawer() {
  const d = S.drawer, st = drawerState(), pid = d.providerId;
  const cur = d.mode === "edit" ? ((S.w.manual[pid] || []).find((m) => m.id === d.modelId) || {}) : null;
  const title = d.mode === "edit" ? "编辑模型" : "添加模型";
  let html = '<div class="sim-overlay is-drawer" data-overlay="drawer"><aside class="drawer" role="dialog" aria-modal="true" aria-label="' + title + '">';
  html += '<div class="drawer-head"><div><div class="drawer-title">' + esc(title) + '<span class="tag is-muted is-mono is-sm">' + esc(pid) + "</span>" + (d.mode === "edit" ? "<code>" + esc(d.modelId) + "</code>" : "") + '</div><div class="drawer-sub">' + ic("info", 12) + "这里只修改草稿；点击设置弹窗底部的「保存」后生效。</div></div>" + iconBtn("x", "关闭抽屉", "drawer-close", { size: 16 }) + "</div>";
  html += '<div class="drawer-tabs" role="tablist" aria-label="模型字段分组">' + [["common", "常用"], ["ability", "能力"], ["advanced", "高级"]].map(([t, l]) =>
    '<button type="button" role="tab" aria-selected="' + (d.tab === t) + '" class="drawer-tab' + (d.tab === t ? " is-active" : "") + '" data-action="drawer-tab" data-tab="' + t + '">' + l + (t === "advanced" ? '<span class="tab-p1">P1</span>' : "") + "</button>").join("") + "</div>";
  html += '<div class="drawer-body">' + (d.tab === "common" ? drawerCommon(d, st, cur ? cur.name || cur.id : "") : d.tab === "ability" ? drawerAbility(d, st) : drawerAdvanced(d)) + "</div>";
  html += '<div class="drawer-foot"><div class="df-note">' + (st.blocked ? "请先修正标红的字段。" : "落盘遵循「留空即继承」：未填写的字段不会写入 <code>models.yml</code>。") + "</div>" + btn("取消", { action: "drawer-close", kind: "ghost" }) + btn("应用", { action: "drawer-apply", kind: "primary", disabled: st.blocked, title: st.blocked ? "先修正标红的字段" : "只更新草稿，不写入磁盘" }) + "</div>";
  return html + "</aside></div>";
}

/* ============ 6.12 import dialog (S-11) ============ */
function writeFields(d) {
  const f = ["id"];
  if (d.name && d.name !== d.id) f.push("name");
  if (d.reasoning === false) f.push("reasoning");
  if (d.kind && d.kind !== "chat") f.push("kind");
  const isDefaultInput = d.input && d.input.length === 2 && d.input.indexOf("text") >= 0 && d.input.indexOf("image") >= 0;
  if (d.input && d.input.length && !isDefaultInput) f.push("input");
  if (d.ctx) f.push("contextWindow");
  if (d.max) f.push("maxTokens");
  if (d.cost && ["input", "output", "cacheRead", "cacheWrite"].every((k) => typeof d.cost[k] === "number" && d.cost[k] >= 0)) f.push("cost");
  return f;
}
function renderImport() {
  const imp = S.imp, pid = imp.providerId, p = provOf(pid);
  const existing = existingIds(pid);
  const importable = DISCOVERED.filter((d) => existing.indexOf(d.id) < 0);
  const selValid = imp.sel.filter((id) => existing.indexOf(id) < 0 && DISCOVERED.some((d) => d.id === id));
  const q = imp.query.trim().toLowerCase();
  let list = DISCOVERED.slice();
  if (imp.filter === "importable") list = list.filter((d) => existing.indexOf(d.id) < 0);
  if (q) list = list.filter((d) => (d.id + " " + d.name).toLowerCase().indexOf(q) >= 0);
  const visibleImportable = list.filter((d) => existing.indexOf(d.id) < 0);
  const allOn = visibleImportable.length > 0 && visibleImportable.every((d) => selValid.indexOf(d.id) >= 0);
  const someOn = visibleImportable.some((d) => selValid.indexOf(d.id) >= 0) && !allOn;
  const n = selValid.length;

  let html = '<div class="sim-overlay is-center" data-overlay="import"><div class="dlg is-import" role="dialog" aria-modal="true" aria-labelledby="imp-title">';
  html += '<div class="dlg-head"><div><div class="dlg-title" id="imp-title">' + ic("download", 16) + '<span>从发现结果导入</span></div><div class="dlg-sub">' + esc(pid) + " · 共 " + DISCOVERED.length + " 个模型 · 已选 <b>" + n + "</b> 个</div></div>" + iconBtn("x", "关闭导入弹窗", "imp-close", { size: 16 }) + "</div>";
  html += '<div class="dlg-body">';
  if (imp.builtin) html += '<div class="alert is-info imp-tip">' + ic("info", 14, "alert-ic") + '<div class="alert-body">提示：内置服务商的模型通常不需要手动导入；如需改字段，请用「覆盖默认配置」里的 <code>modelOverrides</code>。</div></div>';
  html += '<div class="imp-tools"><div class="input-wrap has-clear">' + ic("search", 14, "iw-ic") + '<input class="input is-sm" data-input="imp.query" data-focus="imp.query" placeholder="搜索模型 ID 或名称" value="' + esc(imp.query) + '" aria-label="搜索发现结果" autocomplete="off">' + (imp.query ? '<button type="button" class="icon-btn is-sm iw-clear" data-action="imp-clear-query" aria-label="清除搜索">' + ic("x", 12) + "</button>" : "") + "</div>" +
    '<div class="seg is-sm" role="group" aria-label="筛选"><button type="button" class="' + (imp.filter === "all" ? "is-on" : "") + '" data-action="imp-filter" data-filter="all">全部 ' + DISCOVERED.length + '</button><button type="button" class="' + (imp.filter === "importable" ? "is-on" : "") + '" data-action="imp-filter" data-filter="importable">可导入 ' + DISCOVERED.filter((d) => existing.indexOf(d.id) < 0).length + "</button></div>" +
    '<button type="button" class="ck-btn" data-action="imp-all" style="margin-left:auto" title="只作用于当前筛选结果"><span class="ck ' + (allOn ? "is-on" : someOn ? "is-mixed" : "") + '">' + (allOn ? ic("check", 11) : someOn ? ic("minus", 11) : "") + "</span><span>" + (allOn ? "取消全选" : "全选可导入（" + visibleImportable.length + "）") + "</span></button></div>";

  html += '<div class="imp-list" id="imp-list">';
  if (!list.length) html += '<div class="imp-empty">' + (q ? "没有匹配「" + esc(imp.query) + "」的模型" : "这些模型都已手动添加过") + "</div>";
  list.forEach((d) => {
    const ex = existing.indexOf(d.id) >= 0;
    const on = !ex && selValid.indexOf(d.id) >= 0;
    const open = imp.expanded === d.id;
    html += '<div class="imp-row' + (ex ? " is-existing" : "") + (open ? " is-expanded" : "") + '">' +
      '<div class="imp-main"><button type="button" class="ck-btn" data-action="imp-toggle" data-id="' + esc(d.id) + '"' + (ex ? " disabled" : "") + ' aria-label="' + (ex ? "已存在，不可导入" : "选择 " + esc(d.name)) + '" aria-pressed="' + on + '"><span class="ck ' + (ex ? "is-disabled" : on ? "is-on" : "") + '">' + (on ? ic("check", 11) : "") + "</span></button>" +
      provAvatar(p, "is-sm") +
      '<div class="imp-name"><strong>' + esc(d.name) + "</strong><small>" + esc(d.id) + "</small></div>" +
      '<div class="imp-meta"><span class="mcaps">' + capsHtml(slimCaps(d), 3) + '</span><span class="imp-ctx">' + fmtK(d.ctx) + " / " + fmtK(d.max) + "</span>" + (ex ? tag("已存在", "muted is-sm") : priceTag(d.pricing)) + "</div>" +
      '<button type="button" class="imp-expand" data-action="imp-expand" data-id="' + esc(d.id) + '" aria-label="' + (open ? "收起详情" : "展开详情") + '" aria-expanded="' + open + '">' + ic(open ? "chevron-down" : "chevron-right", 14) + "</button></div>" +
      (open ? importDetail(d, ex) : "") + "</div>";
  });
  html += "</div></div>";
  html += '<div class="dlg-foot"><div class="df-note">导入会把所选模型固化为手动模型，之后目录更新不再自动生效；未导入的仍由自动发现提供。</div><div class="df-actions">' + btn("取消", { action: "imp-close", kind: "ghost" }) + btn("导入所选（" + n + "）", { action: "imp-import", kind: "primary", disabled: n === 0 }) + "</div></div>";
  return html + "</div></div>";
}
function slimCaps(d) {
  const c = [];
  if (d.reasoning) c.push("reasoning");
  if (d.input && d.input.indexOf("image") >= 0) c.push("image");
  if (d.thinking && d.thinking.length) c.push("think:" + d.thinking[d.thinking.length - 1]);
  return c;
}
function importDetail(d, ex) {
  const cell = (lab, val) => '<div class="imp-cell"><div class="ic-lab">' + esc(lab) + '</div><div class="ic-val">' + val + "</div></div>";
  const cost = d.cost ? "$" + d.cost.input + " / $" + d.cost.output + " / $" + d.cost.cacheRead + " / $" + d.cost.cacheWrite : "未提供（不写入 cost）";
  const wf = writeFields(d);
  return '<div class="imp-detail"><div class="imp-grid">' +
    cell("上下文窗口", fmtNum(d.ctx)) + cell("最大输出", fmtNum(d.max)) + cell("输入模态", esc(d.input.join("、") || "—")) + cell("思考档位", d.thinking.length ? esc(d.thinking.join(" · ")) : "—（继承目录）") +
    cell("推理模型", d.reasoning ? "是" : "否") + cell("类型 kind", esc(d.kind)) + cell("成本（input / output / cacheRead / cacheWrite）", cost) + cell("定价状态", esc(d.pricing)) +
    '</div><div class="imp-write"><div class="iw-line is-yes"><span class="iw-tag">将写入</span><span>' + wf.map((x) => "<code>" + esc(x) + "</code>").join(" ") + '</span></div><div class="iw-line is-no"><span class="iw-tag">不写入</span><span><code>thinking</code> <code>compat</code>（继续沿用目录默认）' + (wf.indexOf("reasoning") < 0 && d.reasoning ? " · <code>reasoning</code>（true 可继承）" : "") + (wf.indexOf("input") < 0 && d.input.length ? " · <code>input</code>（默认组合 text+image 可继承）" : "") + '</span></div></div>' +
    (ex ? '<div class="fhint">该模型 ID 已存在于手动模型列表，不可重复导入。</div>' : '<div class="fhint">未勾选时该模型不会被固化，仍由自动发现 / 目录提供。</div>') + "</div>";
}

/* ============ 6.13 confirm & login dialogs, YAML overlay, toasts ============ */
function refsFor(pid, mid) {
  const out = [], r = S.w.roles || {};
  Object.keys(r).forEach((k) => {
    const v = r[k] || "";
    if (!v) return;
    if (mid) { if (v === pid + "/" + mid) out.push((k === "default" ? "默认模型" : "角色 <code>" + k + "</code>") + " → <code>" + esc(v) + "</code>"); }
    else if (v.indexOf(pid + "/") === 0) out.push((k === "default" ? "默认模型" : "角色 <code>" + k + "</code>") + " → <code>" + esc(v) + "</code>");
  });
  return out;
}
function renderConfirm() {
  const c = S.confirm;
  if (!c) return "";
  let title = "", icon = "alert-triangle", danger = true, okLabel = "确认", body = "";
  if (c.kind === "logout") {
    const cfg = S.w.configured[S.providerId] || {};
    const acc = (cfg.accounts || [])[c.idx || 0] || { label: "账号", detail: "" };
    title = "退出登录"; okLabel = "退出登录";
    body = '<div class="confirm-obj"><span class="acct-avatar">' + esc((acc.label || "A").slice(0, 1)) + "</span><div><strong>" + esc(acc.label) + "</strong><small>" + esc(acc.detail) + "</small></div></div>";
    if (c.referenced) {
      body += '<div class="impact-box"><div class="ib-title">' + ic("alert-triangle", 12) + "该服务商当前被 2 处引用</div><ul>" +
        "<li>" + ic("circle-dot", 11) + "<span>默认模型 <code>" + esc(S.w.roles.default || "anthropic/claude-opus-4-5") + "</code></span></li>" +
        "<li>" + ic("circle-dot", 11) + "<span>角色 <code>slow</code> → <code>" + esc(S.w.roles.slow || "anthropic/claude-opus-4-5") + "</code></span></li></ul>" +
        '<div class="ib-note">退出后以下配置将失去可用模型，请先调整；也可以保留凭据、改为在「环境变量」中使用 API Key。</div></div>';
      body += "<div>退出后，OmpBuddy 将删除该账号保存在本机的凭据；再次使用需要重新登录。</div>";
    } else {
      body += "<div>退出后，OmpBuddy 将删除该账号保存在本机的凭据；再次使用需要重新登录。模型配置中其它字段不受影响。</div>";
    }
  } else if (c.kind === "delete-provider" || c.kind === "danger-demo") {
    const id = c.id || "corp-gw", p = provOf(id), refs = refsFor(id);
    title = "删除服务商 <code>" + esc(id) + "</code>？"; okLabel = "删除";
    body = '<div class="confirm-obj">' + provAvatar(p) + "<div><strong>" + esc(p.name || id) + "</strong><small><code>" + esc(id) + "</code> · 手动模型 " + ((S.w.manual[id] || []).length) + " 个</small></div></div>";
    if (refs.length) {
      body += '<div class="impact-box"><div class="ib-title">' + ic("alert-triangle", 12) + "该服务商当前被 " + refs.length + " 处引用</div><ul>" + refs.map((r) => "<li>" + ic("circle-dot", 11) + "<span>" + r + "</span></li>").join("") + '</ul><div class="ib-note">删除后这些位置的模型值会失效。请先更改引用，或选择同时清空引用。</div></div>' +
        '<label class="confirm-check"><input type="checkbox" data-change="confirm-clear-refs"' + (c.clearRefs ? " checked" : "") + '> <span>同时清空这些引用（默认模型将被清空，需要重新选择；角色值改为留空）</span></label>';
    } else {
      body += '<div class="confirm-result">没有角色、默认模型或备用链引用该服务商。</div>';
    }
    body += "<div>删除后需重新填写该服务商的全部配置；保存前会自动备份当前模型配置（保留最近 10 份）。</div>";
  } else if (c.kind === "remove-override") {
    const id = c.id || "anthropic", refs = refsFor(id);
    const list = refs.length ? refs : ["角色 <code>slow</code> → <code>anthropic/claude-opus-4-5</code>"];
    title = "移除对 <code>" + esc(id) + "</code> 的覆盖？"; okLabel = "移除覆盖";
    body = "<div>将恢复内置默认配置。当前有 " + list.length + " 个角色引用该服务商（<code>slow</code>）。移除后模型选择器中的模型元数据会回到内置目录的版本。</div>" +
      '<div class="impact-box"><div class="ib-title">' + ic("alert-triangle", 12) + "将影响</div><ul>" + list.map((r) => "<li>" + ic("circle-dot", 11) + "<span>" + r + "</span></li>").join("") + "<li>" + ic("circle-dot", 11) + "<span>覆盖的 Base URL 与 <code>modelOverrides</code> 会一并删除</span></li></ul></div>";
  } else if (c.kind === "delete-env") {
    const name = c.name, refs = envRefs(name);
    title = "删除环境变量 <code>" + esc(name) + "</code>？"; okLabel = "删除变量";
    body = '<div class="impact-box"><div class="ib-title">' + ic("alert-triangle", 12) + "以下服务商正在引用它</div><ul>" + (refs.length ? refs : ["没有服务商引用它"]).map((r) => "<li>" + ic("circle-dot", 11) + "<span>" + esc(r) + "</span></li>").join("") + '</ul><div class="ib-note">删除后该服务商将无法解析 Key；omp 会把变量名当作 Key 发送并导致 401。</div></div>' +
      "<div>删除只影响 OmpBuddy 的应用内环境变量，不会修改操作系统环境变量。</div>";
  } else if (c.kind === "delete-model") {
    const id = c.id, pid = c.pid || S.providerId, sel = pid + "/" + id, refs = refsFor(pid, id);
    title = "删除模型 <code>" + esc(id) + "</code>？"; okLabel = "删除";
    body = refs.length ? '<div class="impact-box"><div class="ib-title">' + ic("alert-triangle", 12) + "该模型当前被 " + refs.length + " 处引用</div><ul>" + refs.map((r) => "<li>" + ic("circle-dot", 11) + "<span>" + r + "</span></li>").join("") + '</ul><div class="ib-note">删除后这些位置将失去可用模型，请先调整引用。</div></div>' : '<div class="confirm-result">没有角色引用 <code>' + esc(sel) + "</code>。</div>";
    body += "<div>删除只移除手动模型；如果该模型仍能被自动发现，它会重新以「自动发现」出现。</div>";
  } else if (c.kind === "save-untested" || c.kind === "normal-demo") {
    danger = false; icon = "info"; title = "测试未通过，仍要保存？"; okLabel = "仍然保存";
    body = "<div>连接测试未通过：<b>API Key 无效或无权限（HTTP 401）</b>。仍要保存，之后可以再修正 Key 并重新测试。</div><div class=\"confirm-result\">" + ic("info", 12) + " 保存不会修改 Key；保存后服务商可能显示「已配置 · 未发现模型」。</div>";
  }
  const iconColor = danger ? "var(--wb-text-danger)" : "var(--wb-text-info)";
  return '<div class="sim-overlay is-center" data-overlay="confirm"><div class="dlg is-confirm" role="alertdialog" aria-modal="true" aria-labelledby="cf-title">' +
    '<div class="dlg-head"><div class="dlg-title" id="cf-title"><span style="display:inline-flex;color:' + iconColor + '">' + ic(icon, 16) + "</span><span>" + title + "</span></div>" + iconBtn("x", "关闭", "confirm-cancel", { size: 15 }) + "</div>" +
    '<div class="dlg-body"><div class="confirm-body">' + body + "</div></div>" +
    '<div class="dlg-foot"><div class="df-actions">' + btn("取消", { action: "confirm-cancel", kind: "ghost" }) + btn(okLabel, { action: "confirm-ok", kind: danger ? "danger" : "primary" }) + "</div></div></div></div>";
}

function renderLoginDialog() {
  const l = S.login;
  if (!l || !l.dialog) return "";
  const p = provOf(S.providerId);
  if (l.phase === "risk") {
    const ok = (l.input || "").trim().toLowerCase() === "yes";
    const text = "Anthropic 的 Claude 订阅（Pro / Max）仅限个人在官方客户端中使用。\n\n通过第三方客户端登录并使用订阅账号，可能违反服务条款，账号存在被限制或封禁的风险。\n\n登录凭据只保存在本机的 OmpBuddy 凭据库中，不会写入 models.yml，也不会随设置导出。\n\n如果你不确定，可以改为在「凭据」中填写 API Key，同样可以使用该服务商。\n\n如继续，请输入 yes 确认。";
    return '<div class="sim-overlay is-center" data-overlay="login"><div class="dlg is-login" role="dialog" aria-modal="true" aria-labelledby="lg-title">' +
      '<div class="dlg-head"><div><div class="dlg-title" id="lg-title">' + ic("shield", 16) + '<span>使用前请确认</span></div><div class="dlg-sub">来自 Anthropic 登录请求 · 请阅读以下说明</div></div>' + iconBtn("x", "取消登录", "login-cancel", { size: 15 }) + "</div>" +
      '<div class="dlg-body"><div class="risk-text">' + esc(text) + '</div><div class="risk-label"><label class="flabel" for="lg-yes">请输入 <code>yes</code> 确认已阅读并同意上述说明</label><input id="lg-yes" class="input mono" data-input="login.input" data-focus="login.input" placeholder="yes" value="' + esc(l.input) + '" autocomplete="off" spellcheck="false" aria-label="输入 yes 确认"></div></div>' +
      '<div class="dlg-foot"><div class="df-note">输入不区分大小写；取消将放弃本次登录，不保存任何凭据。</div><div class="df-actions">' + btn("取消", { action: "login-cancel", kind: "ghost" }) + btn("同意并继续", { action: "login-submit", kind: "primary", disabled: !ok }) + "</div></div></div></div>";
  }
  const ok = !!(l.input || "").trim();
  return '<div class="sim-overlay is-center" data-overlay="login"><div class="dlg is-login" role="dialog" aria-modal="true" aria-labelledby="lg-title">' +
    '<div class="dlg-head"><div><div class="dlg-title" id="lg-title">' + ic("key", 16) + '<span>粘贴授权码</span></div><div class="dlg-sub">来自 ' + esc(p.name || p.id) + " · 在浏览器完成授权后回到这里</div></div>" + iconBtn("x", "取消登录", "login-cancel", { size: 15 }) + "</div>" +
    '<div class="dlg-body"><div class="confirm-body"><div>把浏览器页面显示的<b>授权码</b>，或完整的回调地址（<code>http://localhost:54545/callback?code=…</code>）粘贴到这里。</div>' +
    '<input class="input mono" data-input="login.input" data-focus="login.input" placeholder="粘贴授权码或完整回调地址" value="' + esc(l.input) + '" autocomplete="off" spellcheck="false" aria-label="授权码"></div></div>' +
    '<div class="dlg-foot"><div class="df-note">' + ic("info", 12) + " 授权码只回传给 omp，不会写入日志或 models.yml。</div><div class=\"df-actions\">" + btn("取消", { action: "login-cancel", kind: "ghost" }) + btn("继续", { action: "login-submit", kind: "primary", disabled: !ok }) + "</div></div></div></div>";
}

function renderYamlOverlay() {
  const y = S.yaml;
  if (!y) return "";
  const snippet = y.scope === "snippet";
  const draftTag = S.diagUI.preview === "draft";
  const lines = snippet ? (y.lines || []) : yamlLines(y.plain, draftTag);
  const tagHtml = snippet || draftTag ? '<span class="tag is-warn is-sm">' + ic("edit", 10) + "草稿预览 · 尚未保存</span>" : '<span class="tag is-ok is-sm">' + ic("check-circle", 10) + "已保存版本</span>";
  return '<div class="sim-overlay is-center" data-overlay="yaml"><div class="dlg is-yaml" role="dialog" aria-modal="true" aria-label="models.yml 预览">' +
    '<div class="dlg-head"><div><div class="dlg-title">' + ic("file-text", 16) + "<span>" + (snippet ? "YAML 片段预览" : "models.yml 预览") + "</span>" + tagHtml + '</div><div class="dlg-sub">' + (y.plain ? "正在显示明文 · 10 秒后自动恢复遮罩" : "只读 · Key、敏感请求头与 extraBody 默认遮罩") + "</div></div>" +
    '<div style="display:flex;align-items:center;gap:4px">' + btn("复制", { action: "yaml-copy", kind: "ghost", size: "sm", icon: "copy" }) + btn(y.plain ? "隐藏明文" : "显示明文", { action: "yaml-plain", kind: y.plain ? "soft" : "ghost", size: "sm", icon: y.plain ? "eye-off" : "eye" }) + iconBtn("x", "关闭预览", "yaml-close", { size: 15 }) + "</div></div>" +
    '<div class="dlg-body">' + codeBlock(lines, { label: "models.yml 预览内容" }) + "</div></div></div>";
}

function renderOverlays() {
  let out = "";
  if (S.drawer) out += renderDrawer();
  if (S.imp && S.imp.open) out += renderImport();
  if (S.confirm) out += renderConfirm();
  if (S.yaml) out += renderYamlOverlay();
  if (S.login && S.login.dialog) out += renderLoginDialog();
  return out;
}
function renderToasts() {
  if (!S.toasts.length) return "";
  return '<div class="sim-toasts" role="status" aria-live="polite">' + S.toasts.map((t) => {
    const iconName = t.kind === "success" ? "check-circle" : t.kind === "error" ? "alert-circle" : t.kind === "warning" ? "alert-triangle" : "info";
    return '<div class="toast is-' + t.kind + '" data-toast="' + t.id + '"><span class="toast-ic">' + ic(iconName, 15) + '</span><div class="toast-body"><div class="toast-title">' + esc(t.title) + "</div>" + (t.msg ? '<div class="toast-msg">' + esc(t.msg) + "</div>" : "") + "</div>" +
      (t.actionLabel ? '<button type="button" class="toast-action" data-action="toast-action" data-toast="' + t.id + '">' + esc(t.actionLabel) + "</button>" : "") +
      '<button type="button" class="toast-close" data-action="toast-close" data-toast="' + t.id + '" aria-label="关闭通知">' + ic("x", 12) + "</button></div>";
  }).join("") + "</div>";
}

/* ============ 6.14 global component gallery (H-14) ============ */
function renderGallery() {
  const g = S.gal;
  const rawA = 'Warning: models.yml validation failed — the entries named below were skipped\nProvider "gw": "type: openai" conflicts with "discovery.type: ollama", which implies type "ollama"';
  const rawB = 'Warning: custom providers disabled (models.yml could not be loaded)\nWarning: models.yml validation failed — the entries named below were skipped';
  const barA = '<div class="errbar" role="alert" aria-live="assertive"><div class="errbar-head"><span class="eb-ic">' + ic("alert-circle", 15) + '</span><span class="errbar-title">模型配置校验失败：2 项需要修正</span><button type="button" class="errbar-toggle" data-action="gal-err-a" aria-expanded="' + g.errOpenA + '">' + (g.errOpenA ? "收起详情" : "展开详情") + ic(g.errOpenA ? "chevron-up" : "chevron-down", 12) + "</button></div>" +
    '<div class="errbar-items"><div class="errbar-item"><span class="eb-bullet"></span><span class="eb-text"><code>gw</code>：<code>type: openai</code> 与 <code>discovery.type: ollama</code> 冲突（后者隐含 <code>ollama</code>）。</span><button type="button" class="eb-locate" data-action="gal-locate">定位 ' + ic("arrow-right", 11) + "</button></div>" +
    '<div class="errbar-item"><span class="eb-bullet"></span><span class="eb-text"><code>anthropic</code>：<code>modelOverrides.claude-*</code> 含未知字段 <code>reasoningn</code>。</span><button type="button" class="eb-locate" data-action="gal-locate">定位 ' + ic("arrow-right", 11) + "</button></div></div>" +
    (g.errOpenA ? '<div class="errbar-rawbar"><span>omp 原文（已脱敏 · 最多 4KB）</span><button type="button" class="lnk-btn" data-action="copy" data-text="' + esc(rawA) + '">复制原文</button></div><pre class="errbar-raw">' + esc(rawA) + '</pre><div class="fhint">定位：自动选中并展开问题 provider，滚动到 <code>type</code> / <code>discovery.type</code> 字段并高亮 1.5s。</div>' : '<div class="fhint">错误可归属到 provider / 字段时：每条带「定位」，点击后自动选中并展开对应服务商。</div>') + "</div>";
  const barB = '<div class="errbar" role="alert"><div class="errbar-head"><span class="eb-ic">' + ic("alert-circle", 15) + '</span><span class="errbar-title">模型配置校验失败：无法定位到具体服务商</span><button type="button" class="errbar-toggle" data-action="gal-err-b" aria-expanded="' + g.errOpenB + '">' + (g.errOpenB ? "收起详情" : "展开详情") + ic(g.errOpenB ? "chevron-up" : "chevron-down", 12) + "</button></div>" +
    (g.errOpenB ? '<div class="errbar-rawbar"><span>omp 原文（已脱敏）</span><button type="button" class="lnk-btn" data-action="copy" data-text="' + esc(rawB) + '">复制原文</button></div><pre class="errbar-raw">' + esc(rawB) + '</pre><div class="fhint">无法归属的诊断不猜测位置，只列在错误条里并保留脱敏原文，可复制。</div>' : '<div class="fhint">解析是尽力而为：无法归属的条目保留原文，不吞掉。</div>') + "</div>";

  const rc = [
    { status: "ok", title: "连接正常", body: "发现 12 个模型", latency: "0.4s", time: "2 分钟前", foot: true },
    { status: "fail", code: "AUTH_FAILED", title: "API Key 无效或无权限（HTTP 401）", body: "检查 Key 是否复制完整，或是否选错了服务商。", latency: "0.3s", time: "1 小时前", foot: true },
    { status: "fail", code: "NOT_FOUND", title: "接口地址或模型 ID 不正确（HTTP 404）", body: "核对 Base URL 路径（是否缺 /v1）与模型 ID。", latency: "0.5s", time: "昨天 16:20", stale: true, foot: true },
    { status: "skipped", code: "COMMAND_SKIPPED", title: "命令型凭据未执行", body: "元数据校验与连接测试不会执行 ! 命令，仅校验语法；保存后由内核在真实请求时验证。", latency: "0.1s", time: "3 分钟前", foot: true },
    { status: "none", time: "" }
  ].map((h) => resultCard(h, { static: true })).join("");

  const stToast = (kind, title, msg, action) => {
    const iconName = kind === "success" ? "check-circle" : kind === "error" ? "alert-circle" : kind === "warning" ? "alert-triangle" : "info";
    return '<div class="toast is-' + kind + '"><span class="toast-ic">' + ic(iconName, 15) + '</span><div class="toast-body"><div class="toast-title">' + title + "</div>" + (msg ? '<div class="toast-msg">' + msg + "</div>" : "") + "</div>" + (action ? '<button type="button" class="toast-action" data-action="gal-toast" data-kind="success" data-msg="已把 deepseek/deepseek-v4.1-flash 设为默认模型（原型示意）">' + action + "</button>" : "") + '<span class="toast-close" aria-hidden="true">' + ic("x", 12) + "</span></div>";
  };
  const toastDemos = stToast("success", "设置已保存", "", "设为默认") + stToast("info", "已复制到剪贴板", "值不会回显到界面或通知中。") + stToast("warning", "默认模型随服务商调整失效，已自动清空", "请在顶部栏重新选择默认模型。") + stToast("error", "保存失败：gw 的 api 与 type 冲突", "查看详情后定位到对应字段。");
  const yamlDemo = yamlLines(false, false).slice(0, 9);

  let html = '<div class="gallery"><div class="gal-head"><div><h3>全局组件 · 错误条 / 测试结果卡 / 确认弹窗 / Toast / YAML 预览</h3><p>对应 S-17、FR-40 / FR-41 / FR-49 / FR-43。状态色只出现在图标、徽标、描边与结果卡的左侧色条，其余保持暖纸底。</p></div><div class="gal-hint">可交互：展开详情、定位、打开确认弹窗、触发 Toast、打开 YAML 浮层</div></div><div class="gal-grid">';

  html += '<div class="gal-card span2" id="gal-errors"><div class="gal-card-head"><div class="gal-card-title">' + ic("alert-circle", 14) + 'A · 顶部错误条（保存失败）</div><span class="gal-card-ref">S-17 C · FR-40</span></div>' +
    '<div class="gal-stack"><div class="gal-sub">可定位（2 项，已展开原文）</div>' + barA + '<div class="gal-sub">不可定位（仅原文）</div>' + barB + "</div></div>";

  html += '<div class="gal-card span2" id="gal-results"><div class="gal-card-head"><div class="gal-card-title">' + ic("shield", 14) + 'B · 测试结果卡（详情头部下，持久保存于 model-health.json）</div><span class="gal-card-ref">S-17 C · FR-39</span></div><div class="gal-res-grid">' + rc + "</div>" +
    '<div class="gal-hint">修改服务商配置并保存后，旧结果仍保留错误码，并追加「结果已过期（配置已更改）」；重新测试成功后清除失败徽标。结果卡底部注明「连接测试由 OmpBuddy 发起，网络环境可能与对话内核不同。」</div></div>';

  html += '<div class="gal-card" id="gal-confirm"><div class="gal-card-head"><div class="gal-card-title">' + ic("alert-triangle", 14) + 'C · 确认弹窗（危险 / 普通）</div><span class="gal-card-ref">S-17 A</span></div>' +
    '<div class="gal-hint">标题 = 动词短语 + 对象名；正文先说后果、再说能否恢复；危险动词只用「删除 / 移除覆盖 / 退出登录 / 删除变量」。不使用「确定吗？」。</div>' +
    '<div class="chip-row">' + btn("打开：删除服务商（危险）", { action: "open-confirm", kind: "danger-outline", size: "sm", icon: "trash", data: { kind: "danger" } }) + btn("打开：测试未通过仍要保存（普通）", { action: "open-confirm", kind: "outline", size: "sm", icon: "info", data: { kind: "normal" } }) + "</div></div>";

  html += '<div class="gal-card" id="gal-toasts"><div class="gal-card-head"><div class="gal-card-title">' + ic("message", 14) + 'D · Toast 四级别（success / info / warning / error）</div><span class="gal-card-ref">S-17 B · FR-49</span></div>' +
    '<div class="gal-toasts">' + toastDemos + '</div><div class="chip-row">' + btn("触发成功 Toast", { action: "gal-toast", kind: "outline", size: "sm", icon: "check-circle", data: { kind: "success", msg: "模型目录已刷新 · 42 个模型 · 3.2s" } }) + btn("触发错误 Toast", { action: "gal-toast", kind: "outline", size: "sm", icon: "alert-circle", data: { kind: "error", msg: "保存失败：gw 的 api 与 type 冲突" } }) + btn("触发信息 Toast", { action: "gal-toast", kind: "outline", size: "sm", icon: "info", data: { kind: "info", msg: "已复制到剪贴板" } }) + "</div>" +
    '<div class="gal-hint">Toast 文案不含 Key；错误 Toast 带「查看详情」动作指向顶部错误条；实时 Toast 出现在模拟窗口右上角并自动消失。</div></div>';

  html += '<div class="gal-card span2" id="gal-yaml"><div class="gal-card-head"><div class="gal-card-title">' + ic("file-text", 14) + 'E · YAML 预览浮层（720×600）</div><span class="gal-card-ref">S-17 D · FR-43</span></div>' +
    '<div class="gal-yaml"><div class="gal-yaml-bar">' + ic("file-text", 13) + '<span>models.yml 预览</span>' + tag("已保存版本", "ok is-sm", "check-circle") + '<span style="flex:1"></span>' + btn("复制", { action: "copy-yaml", kind: "ghost", size: "sm", icon: "copy" }) + btn("显示明文", { action: "open-yaml-plain", kind: "ghost", size: "sm", icon: "eye" }) + btn("打开浮层", { action: "open-yaml", kind: "outline", size: "sm", icon: "external", data: { scope: "diag" } }) + "</div>" +
    codeBlock(yamlDemo, { label: "YAML 预览示意" }) + "</div>" +
    '<div class="gal-hint">浮层结构：标题 + 版本标签 + 复制 / 显示明文 / 关闭；默认遮罩 <code>apiKey</code>、请求头敏感值与 <code>extraBody</code>；显示明文 10 秒后自动恢复遮罩；窄屏（760）全屏显示。</div></div>';

  html += "</div></div>";
  return html;
}

/* ============ 6.15 model picker scene (H-16) ============ */
function renderPickerScene() {
  const pk = S.picker || { open: true, mode: "p1", query: "", selected: "deepseek/deepseek-v4.1-flash", current: "deepseek-v4.1-flash" };
  const cur = pk.current || "选择模型";
  return '<div class="scene-chat">' +
    '<aside class="sc-side"><div class="sc-brand"><span class="sc-logo">' + LOGO_SVG + '</span>OmpBuddy</div>' +
    '<div class="sc-newtask">' + ic("edit", 14) + "新任务</div>" +
    '<div class="sc-navitem">' + ic("sparkle", 14) + "能力中心</div>" +
    '<div class="sc-navitem">' + ic("clock", 14) + "自动化</div>" +
    '<div class="sc-side-sep">最近</div>' +
    '<div class="sc-recent"><span>帮我梳理一下项目结构</span><small>53 分钟前</small></div>' +
    '<div class="sc-recent"><span>修复 CI 上的类型错误</span><small>2 小时前</small></div>' +
    '<div class="sc-recent"><span>整理这份需求文档</span><small>昨天</small></div></aside>' +
    '<main class="sc-main"><div class="sc-hero"><h2>今天想一起做点什么？</h2><p>写代码、读文档、整理文件——交给 OmpBuddy。</p></div>' +
    '<div class="sc-chips"><span class="sc-chip">' + ic("file-text", 13) + '总结这份文档</span><span class="sc-chip">' + ic("terminal", 13) + '检查项目依赖</span><span class="sc-chip">' + ic("sparkle", 13) + "写一个单元测试</span></div>" +
    '<div class="sc-composer-wrap"><div class="sc-composer"><div class="sc-input">帮我看一下这个项目的模型配置，还有哪些可以优化<span class="sc-caret"></span></div>' +
    '<div class="sc-tools"><span class="sc-mode">' + ic("shield", 12) + '默认权限</span><span style="flex:1"></span><button type="button" class="sc-modelbtn" data-action="toggle-picker" aria-haspopup="listbox" aria-expanded="' + (!!pk.open) + '" aria-label="选择模型">' + ic("sparkle", 14) + '<span class="mono">' + esc(cur) + "</span>" + ic("chevron-down", 12) + '</button><span class="sc-send">' + ic("arrow-up", 15) + "</span></div></div>" +
    (pk.open ? renderPicker(pk) : "") + "</div></main></div>";
}
function renderPicker(pk) {
  let html = '<div class="mp" role="dialog" aria-label="模型选择器">';
  if (pk.mode !== "empty" && pk.mode !== "error") {
    html += '<div class="mp-search">' + ic("search", 14) + '<input type="text" data-input="picker.query" data-focus="picker.query" placeholder="搜索模型或服务商（输入 @ 切角色）" value="' + esc(pk.query || "") + '" aria-label="搜索模型或服务商" autocomplete="off"><kbd>Esc</kbd></div>';
  }
  if (pk.mode === "empty") {
    html += '<div class="mp-empty"><span class="me-ic">' + ic("server", 20) + "</span><strong>还没有可用模型</strong><p>接入一个服务商后，就可以在这里切换模型。可以先从内置服务商粘贴一个 API Key，或登录订阅账号。</p>" + btn("配置模型服务", { action: "pick-config", kind: "primary", icon: "sliders" }) + "</div>";
  } else if (pk.mode === "error") {
    html += '<div class="mp-error"><span class="me-ic">' + ic("alert-circle", 20) + "</span><strong>读取模型列表失败</strong><p>无法连接对话内核：<code>ECONNREFUSED 127.0.0.1:7463</code>。内核可能尚未启动，或刚刚被重启。</p>" + btn("重试", { action: "pick-retry", kind: "outline", icon: "refresh", spin: !!S.pickRetrying, disabled: !!S.pickRetrying }) + "</div>";
  } else {
    html += renderPickerList(pk);
  }
  html += '<div class="mp-foot"><button type="button" class="mp-config" data-action="pick-manage">' + ic("wrench", 14) + "<span>管理模型…</span></button>" + (pk.mode !== "empty" && pk.mode !== "error" ? '<button type="button" class="mp-refresh" data-action="pick-refresh">' + ic("refresh", 12) + "刷新目录</button>" : "") + "</div>";
  return html + "</div>";
}
function renderPickerList(pk) {
  const q = (pk.query || "").trim().toLowerCase();
  const rows = PICKER_ROWS.filter((r) => !q || (r.name + " " + r.p + "/" + r.id + " " + (r.role || "")).toLowerCase().indexOf(q) >= 0);
  const rowHtml = (r) => {
    const sel = r.p + "/" + r.id, cur = pk.selected === sel;
    return '<button type="button" class="mp-row' + (cur ? " is-current" : "") + '" role="option" aria-selected="' + cur + '" data-action="pick-row" data-model="' + esc(sel) + '">' +
      '<span class="mp-row-main"><span class="mp-row-name">' + esc(r.name) + '</span><span class="mp-row-sub">' + esc(r.p + "/" + r.id) + "</span></span>" +
      '<span class="mp-row-badges">' + (r.role ? '<span class="mp-badge is-role">@' + esc(r.role) + "</span>" : "") + (r.think ? '<span class="mp-badge">' + esc(r.think) + "</span>" : "") + (r.warn ? '<span class="mp-badge is-warn">' + esc(r.warn) + "</span>" : "") + "</span>" +
      (cur ? '<span class="mp-check">' + ic("check", 15) + "</span>" : "") + "</button>";
  };
  let html = '<div class="mp-list" role="listbox" aria-label="模型列表">';
  if (!rows.length) {
    html += '<div class="mp-empty" style="padding:20px 16px 16px"><span class="me-ic">' + ic("search", 20) + "</span><strong>没有匹配的模型</strong><p>没有找到「" + esc(pk.query) + "」。换个关键词，或输入 <b>@</b> 切换到角色预设（如 @slow）。</p></div>";
  } else if (!q) {
    const rec = rows.filter((r) => r.recent);
    html += '<div class="mp-sec">最近<span class="mp-sec-count">' + rec.length + '</span></div>' + rec.map(rowHtml).join("");
    const order = ["deepseek", "anthropic", "openai", "corp-gw"];
    order.forEach((pid) => {
      const list = rows.filter((r) => !r.recent && r.p === pid);
      if (!list.length) return;
      const p = provOf(pid);
      html += '<div class="mp-sec">' + provAvatar(p, "is-sm") + "<span>" + esc(p.name || pid) + '</span><span class="mp-sec-count">' + list.length + "</span></div>" + list.map(rowHtml).join("");
    });
    html += '<div class="mp-more">还有 ' + (PICKER_TOTAL - rows.length) + " 个结果，继续输入以缩小范围</div>";
  } else {
    html += rows.map(rowHtml).join("") + '<div class="mp-more">按相关性排序 · 还有 ' + (PICKER_TOTAL - rows.length) + " 个结果，继续输入以缩小范围</div>";
  }
  return html + "</div>";
}

/* ============ 6.16 design annotation panel ============ */
const SPECS = {
  "H-01": { title: "服务商主从骨架", desc: "S-01 顶部栏 + S-02 左列表 / 右详情", rows: [["模拟弹窗", "1040×700 / 920×640"], ["设置导航", "196px · 激活 --wb-bg-active-accent"], ["左列", "204px · 行高 38px"], ["选中行", "1px 边 + 2px 品牌竖条"], ["顶部栏", "圆角 12px · 渐变 hover-accent→main"], ["分组标题", "11px / 600 / placeholder"]], list: ["状态点 7px：ok / warn / err / accent / muted", "「未配置」为 muted 胶囊；不伪造「已配置」", "搜索匹配名称、ID、环境变量名（不区分大小写）", "内容区滚动，左列 sticky；760 折叠为 列表→详情"] },
  "H-02": { title: "内置服务商 · 快捷接入", desc: "S-03：一个输入框 + 一个按钮完成接入", rows: [["面板", "qcard 圆角 12px · 内边距 13/14px"], ["Key 输入", "高 36px · 等宽 12.5px"], ["按钮", "高 32px / 圆角 8px / 12.5px·500"], ["成功行", "--wb-text-success"], ["错误卡", "--wb-danger-soft + --wb-border-danger"], ["覆盖提示", "--wb-warning-soft 底 + --wb-text-warning"]], list: ["Key 规则：去首尾空白 + ^[\\x21-\\x7E]+$（不含空格）", "眼睛：显示 10s 后自动隐藏（原型不自动收起，仅标注）", "禁用态：opacity .48 + title 说明原因", "测试失败不阻止保存，保存前弹确认"] },
  "H-03": { title: "内置服务商详情（已接入）", desc: "S-04：账号 / 接入方式 / 模型 / 覆盖入口", rows: [["详情卡", "圆角 14px · 内边距 13/15px"], ["主状态胶囊", "20px 高 · 11px/600 · 图标+文字"], ["账号行", "圆角 10px · 头像 26px"], ["模型表", "行高 42px · 11px 表头"], ["结果卡", "左侧 3px 色条 + 圆角 11px"]], list: ["「可用」ok 绿 · 「已登录·未发现」warn · 「已停用」muted", "测试失败徽标仅在健康记录为 fail 时出现", "内核未就绪：账号区只说明，不显示「未登录」", "覆盖入口：ghost 按钮 + tooltip 说明只覆盖填写字段"] },
  "H-04": { title: "OAuth 登录（不含终端登录引导）", desc: "S-05：页内状态条 + 输入弹窗", rows: [["状态条", "圆角 10px · 12px 正文 / 11.5px 说明"], ["info", "--wb-info-soft / --wb-text-info"], ["warn", "--wb-warning-soft / --wb-text-warning"], ["err", "--wb-danger-soft / --wb-text-danger"], ["弹窗", "460px · 圆角 16px · 风险全文 12.5px"]], list: ["风险确认：多行全文 + 输入 yes 才启用主按钮", "受限说明只给两条替代方案，全文不出现任何终端登录命令", "等待授权：链接用等宽字体可复制", "成功：状态条变绿后收起为账号区更新"] },
  "H-05": { title: "退出账号确认", desc: "S-06：先列引用，再确认", rows: [["确认弹窗", "448px · 圆角 16px"], ["标题", "16px / 600 + 危险图标"], ["影响列表", "impact-box：warning-soft 底 + 圆角 10px"], ["危险按钮", "--wb-danger-solid 白字 圆角 8px"]], list: ["无引用：只说后果（删除本机凭据、需重新登录）", "有引用：列出默认模型 + 角色（code 等宽）", "危险动词：退出登录（不用「确定」）"] },
  "H-06": { title: "自定义服务商详情", desc: "S-07：连接 / 凭据 / 模型 / 高级 / YAML", rows: [["栅格", "2 列 · 行 10px 列 12px"], ["输入 / 下拉", "高 34px · 圆角 8px · 13px"], ["等宽", "12.5px · --wb-font-code-family"], ["分段控件", "高 26px · 圆角 7px / 容器 9px"], ["规则黄条", "warning-soft + 左侧图标 13px"], ["高级区", "默认折叠 · details 风格"]], list: ["ID 实时校验：格式 / 重复 / 与内置同名→覆盖选择", "凭据四模式共享草稿：切回不丢输入（分段按钮带小圆点）", "引用环境变量未定义→黄条 + 立即创建变量（内联）", "无 api/type 且有手动模型→规则黄条；保存失败定位"] },
  "H-07": { title: "覆盖内置服务商", desc: "S-08：只开放 provider 级字段", rows: [["信息条", "alert is-warn + layers 图标"], ["连接区", "仅 Base URL + 名称"], ["模型区", "无「添加模型」· 仅 modelOverrides JSON"], ["头部主操作", "测试连接 / 移除覆盖（危险文字）"], ["覆盖标签", "tag is-warn + layers 图标"]], list: ["覆盖型绝不出现 api / type 下拉与「添加模型」按钮", "空白覆盖：顶部黄条提示至少填写一项", "移除覆盖：确认弹窗列出引用（角色 / 默认模型）", "覆盖后 S-04 顶部出现「覆盖自 <id>」+ 查看 / 移除"] },
  "H-08": { title: "本地引擎", desc: "S-09：Ollama / LM Studio / llama.cpp 自动发现", rows: [["状态胶囊", "可用 · N 个模型（ok）/ 未检测到（muted）/ 无法检测（warn）"], ["模型表", "来源：自动发现 · 只读"], ["引导卡", "三步步骤 · 序号圆 20px"], ["命令", "等宽 code + 复制按钮"]], list: ["零配置：不需要填写 Key", "未运行：启动后自动发现，无需重启应用", "重试检测有 spinner；成功后状态原地更新", "「自定义地址」→ 预填 auth: none + discovery.type"] },
  "H-09": { title: "模型编辑抽屉", desc: "S-10：常用 / 能力 / 高级（P1）", rows: [["抽屉", "宽 440px · 圆角 16 · 18ms 滑入"], ["继承字段", "留空 = 继承；显式字段左侧 2px 品牌竖线"], ["「已设置」", "10.5px/600 · --wb-text-accent"], ["令牌 chips", "高 20px · 圆角 5px"], ["抽屉底部", "高 48px · 取消 / 应用"]], list: ["新建：ID 为空时「应用」禁用（不显示红色错误）", "cost：任一填写→四项写入，未填按 0 并即时提示", "thinking：开启后必须选择 efforts，否则报错并禁用应用", "kind 下拉不含 search；窄屏（760）抽屉全屏"] },
  "H-10": { title: "发现结果导入弹窗", desc: "S-11：只导入勾选项，未导入继续自动发现", rows: [["弹窗", "640×560 · 圆角 16px"], ["行高", "40px · 勾选 15px"], ["展开详情", "4 列只读格 + 将写入 / 不写入"], ["已存在行", "透明度 .62 + 勾选禁用 + 标签"], ["底部", "固定说明 + 计数按钮"]], list: ["副标题与底部按钮随勾选联动「已选 N 个」", "全选只作用于当前筛选结果（部分选中为 mixed）", "不复制 thinking / compat / pricingStatus / selector", "内置 provider 顶部提示优先用 modelOverrides"] },
  "H-11": { title: "模型目录标签页", desc: "S-12：只读目录 + 告警", rows: [["告警卡", "warning-soft + 圆角 10px；原文 pre 11px"], ["工具栏", "搜索 + 服务商 / 类型筛选 + 刷新"], ["表格", "行高 42px · 6 列"], ["定价标签", "按量 info / 订阅 accent / 免费 ok / 未标注 plain"], ["空态", "虚线框 + 圆角 12px"]], list: ["告警可展开脱敏原文、复制、转到服务商", "加载用骨架；刷新中表格降低透明度", "筛选无结果与空目录使用不同文案与操作", "760：表格改卡片行（模型+上下文 / 能力+操作）"] },
  "H-12": { title: "环境变量标签页", desc: "S-14：掩码 / 引用 / 候选 / 只读", rows: [["表格", "行高 42px · 变量名等宽 12px/600"], ["掩码", "首 3 位 + •••••••• + 末 4 位；<8 位显示「已隐藏」"], ["明文", "10s 自动隐藏 + 行内倒计时标注"], ["候选下拉", "宽 264px · 最多 8 条"], ["非法 / 保留键", "红边 + 行下错误文案"]], list: ["变量名：^[A-Za-z_][A-Za-z0-9_]*$；拒绝保留键与 PB_ 前缀", "被引用列显示 catalog 映射与自定义 apiKey 引用", "删除被引用变量 → 确认弹窗列出引用方与 401 后果", "系统行只读：无显示 / 编辑 / 删除，仅可复制变量名"] },
  "H-13": { title: "诊断与备份标签页", desc: "S-15：路径 / 校验 / YAML 预览 / P1 占位", rows: [["卡片", "圆角 14px · 内边距 11/13px"], ["路径", "等宽 11px · 省略中间"], ["版本标签", "已保存 ok / 草稿预览 warn"], ["代码块", "12px / 行高 1.68 / 行号 11px"], ["P1 占位", "虚线边框 + 透明度 .62 + pointer-events none"]], list: ["校验三态：未运行 / 校验中 / 通过 / 失败（诊断列表）", "草稿预览：由草稿生成时标注「草稿预览 · 尚未保存」", "显示明文：warning 提示 + 10s 后自动恢复遮罩", "空文件：说明不会写入 models.yml 的原因"] },
  "H-14": { title: "全局组件", desc: "S-17：错误条 / 结果卡 / 确认 / Toast / YAML", rows: [["错误条", "danger-soft + 圆角 11px；可定位条目带「定位 →」"], ["结果卡", "圆角 11px · 左 3px 色条 · ok/err/warn/muted"], ["Toast", "宽 322px · 圆角 12px · 图标语义色"], ["YAML 浮层", "720×600 · 圆角 16px"], ["确认", "448px · 危险按钮 --wb-danger-solid"]], list: ["错误条 role=alert aria-live=assertive", "结果卡 role=status aria-live=polite，过期只加胶囊不替换错误码", "Toast 四级别：success / info / warning / error", "YAML 默认遮罩，显示明文 10s 自动恢复"] },
  "H-15": { title: "新建服务商模板菜单", desc: "S-18：图标 + 名称 + 一句说明 + 预填芯片", rows: [["菜单", "宽 356px · 圆角 12px · 阴影 lg"], ["菜单项", "高约 44px · 图标底 28px 圆角 8px"], ["预填芯片", "等宽 10px · --wb-bg-subtle"], ["覆盖入口", "黄色系图标 + 二级列表"], ["底部说明", "11px · placeholder"]], list: ["模板只预填明确需要的字段；空白不写 api", "主点击打开菜单并高亮第一项（OpenAI 兼容网关）", "覆盖内置 → 二级列表选择内置服务商 → 进入覆盖模式", "菜单内「覆盖内置服务商…」使用 warning 色区分危险/特殊入口"] },
  "H-16": { title: "模型选择器", desc: "S-16：P0 空态 / 错误态 + P1 目标态", rows: [["浮层", "宽 352px · 圆角 12px · 最大高 448px"], ["行高", "38px · 名称 13px / 次级等宽 10.5px"], ["徽标", "18px 高 · 5px 圆角：角色 / 思考档位 / 超上下文"], ["空态", "图标 40px + 标题 13.5px + 主按钮"], ["底栏", "管理模型… + 刷新目录"]], list: ["P0：空态文案「还没有可用模型」+「配置模型服务」", "P0：错误态给可读原因 + 重试", "P1：搜索自动聚焦、最近置顶、按服务商分组、当前项对勾", "选中后写回 composer 的模型按钮并关闭浮层（Esc 关闭）"] }
};
function specPanelHtml() {
  const sp = SPECS[S.screen] || { title: "", desc: "", rows: [], list: [] };
  return '<aside class="spec-panel" aria-label="设计标注"><div class="sp-kicker">Design notes</div><h4>' + esc(S.screen) + " · " + esc(sp.title) + '</h4><div class="sp-desc">' + esc(sp.desc) + "</div>" +
    '<div class="sp-sec"><b>尺寸 / 间距</b>' + sp.rows.map(([k, v]) => '<div class="sp-row"><span>' + esc(k) + "</span><span>" + esc(v) + "</span></div>").join("") + "</div>" +
    '<div class="sp-sec"><b>状态 / 交互</b><ul class="sp-list">' + sp.list.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul></div>" +
    '<div class="sp-sec"><b>状态色</b><div class="sp-swatch"><i style="background:var(--wb-success)"></i>成功 --wb-success</div><div class="sp-swatch"><i style="background:var(--wb-warning)"></i>警告 --wb-warning</div><div class="sp-swatch"><i style="background:var(--wb-danger)"></i>危险 --wb-danger</div><div class="sp-swatch"><i style="background:var(--wb-brand-strong)"></i>强调 --wb-brand-strong</div></div>' +
    '<div class="sp-sec"><b>键盘 / 焦点</b>Tab 循环、Esc 关闭浮层、Enter 选中；:focus-visible 2px --wb-focus-ring。</div>' +
    '<div class="sp-link">完整标注与 AC 对照见 README.md</div></aside>';
}

/* ============ 7. runtime: focus, toast, flows, events ============ */
let uid = 0;
function pushToast(kind, title, msg, opts) {
  opts = opts || {};
  const id = ++uid;
  S.toasts.push({ id: id, kind: kind, title: title, msg: msg || "", actionLabel: opts.actionLabel || "", action: opts.action || "", payload: opts.payload || "" });
  if (S.toasts.length > 4) S.toasts.shift();
  setTimeout(function () { S.toasts = S.toasts.filter(function (t) { return t.id !== id; }); render(false); }, opts.duration || 4800);
  return id;
}
function copyText(text) {
  try { if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).catch(function () {}); return true; } } catch (e) {}
  try {
    const ta = document.createElement("textarea");
    ta.value = text; ta.style.position = "fixed"; ta.style.left = "-9999px"; ta.style.opacity = "0";
    document.body.appendChild(ta); ta.select(); document.execCommand("copy"); document.body.removeChild(ta);
    return true;
  } catch (e) { return false; }
}
function setByPath(path, value) {
  const parts = String(path).split(".");
  let obj = S;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (obj[k] == null) obj[k] = {};
    obj = obj[k];
  }
  obj[parts[parts.length - 1]] = value;
}
function captureFocus() {
  const el = document.activeElement;
  if (el && el.dataset && el.dataset.focus) {
    let start = null, end = null;
    try { start = el.selectionStart; end = el.selectionEnd; } catch (e) {}
    return { key: el.dataset.focus, start: start, end: end };
  }
  return null;
}
function render(keepFocus) {
  const f = keepFocus === false ? null : captureFocus();
  document.documentElement.dataset.mode = S.mode;
  const app = document.getElementById("app");
  if (!app) return;
  app.innerHTML = renderToolbar() + renderStage();
  if (S.autoScroll) {
    const sb = app.querySelector("#settings-body");
    if (sb) sb.scrollTop = S.autoScroll === "bottom" ? sb.scrollHeight : (Number(S.autoScroll) || 0);
  }
  if (S.scene === "gallery" && S.gal && S.gal.focus) {
    const host = app.querySelector(".gallery"), target = document.getElementById(S.gal.focus);
    if (host && target) host.scrollTop = Math.max(0, target.offsetTop - 8);
    S.gal.focus = "";
  }
  const key = S.focusKey || (f && f.key);
  S.focusKey = "";
  if (key) {
    const target = app.querySelector('[data-focus="' + key + '"]');
    if (target && typeof target.focus === "function") {
      try { target.focus({ preventScroll: false }); } catch (e) { try { target.focus(); } catch (e2) {} }
      if (f && f.key === key && f.start != null && target.setSelectionRange) { try { target.setSelectionRange(f.start, f.end); } catch (e) {} }
    }
  }
}

/* ---------- form helpers ---------- */
function formForProvider(id) {
  const cfg = S.w.configured[id];
  if (!cfg) return null;
  if (cfg.c) return clone(cfg.c);
  if (cfg.kind === "override") return overrideCfg({ draft: false, id: id, baseUrl: cfg.baseUrl || "", cred: "env", envName: cfg.envName || "", overrides: cfg.overrides || "" });
  const p = cfg.prov || customProv(id, id);
  return corpCfg({ draft: false, id: id, name: p.name || "", baseUrl: cfg.baseUrl || "", api: cfg.api || "openai-completions", envName: cfg.envName || "", cred: cfg.envName ? "env" : "key" });
}
function draftProviderId() { return S.providerId === "__draft__" ? ((S.c && S.c.id) || "my-gateway") : S.providerId; }

function startCustomDraft(c) {
  applyPreset("H-06", "new");
  S.c = c;
  S.providerId = "__draft__";
  S.w.drafts = [{ id: "__draft__", name: "新服务商（草稿）" }];
  S.dirty = true;
  S.focusKey = "c.id";
  render();
}
function startOverride(id) {
  const w = S.w, prev = w.configured[id];
  const c = overrideCfg({ draft: true, id: id, name: "", baseUrl: "", cred: "key" });
  const cfg = { kind: "override", main: "覆盖中", tone: "warn", icon: "layers", badge: "未保存", models: prev ? prev.models || 0 : 0, prov: BY_ID[id] || prev && prev.prov, c: c };
  w.configured[id] = cfg;
  if (w.order.indexOf(id) < 0) w.order.push(id);
  if (w.drafts) w.drafts = null;
  S.providerId = id; S.c = c; S.dirty = true; S.errorBar = null; S.tab = "providers"; S.mobileDetail = true;
  S.focusKey = "c.baseUrl";
  pushToast("info", "正在覆盖内置服务商 " + id, "只填写要改的字段；不会出现 api / type 与「添加模型」。");
  render();
}

/* ---------- quick setup flows ---------- */
function quickValid() {
  const p = BY_ID[S.providerId];
  if (!p || p.loginOnly) return false;
  const raw = S.quick.key, t = raw.trim();
  if (!(t.length > 0 && /^[\x21-\x7E]+$/.test(t))) return false;
  const raw2 = S.quick.key2 || "";
  return !raw2 || /^[\x21-\x7E]+$/.test(raw2.trim());
}
function runQuickTest() {
  const p = BY_ID[S.providerId];
  if (!p || !quickValid() || S.quick.test === "testing") return;
  S.quick.test = "testing"; S.probe = null;
  render(false);
  const id = S.providerId;
  setTimeout(function () {
    if (S.providerId !== id || !BY_ID[id] || (S.w.configured[id] && !S.w.configured[id].quick)) return;
    const t = S.quick.key.trim();
    const ok = t.length >= 16 && !/bad/i.test(t);
    S.quick.test = ok ? "ok" : "fail";
    if (ok) S.w.health[id] = { status: "ok", title: "连接正常", body: "发现 12 个模型", latency: "0.4s", time: "刚刚", stale: false };
    else S.w.health[id] = { status: "fail", code: "AUTH_FAILED", title: "API Key 无效或无权限（HTTP 401）", body: "请检查 Key 是否复制完整，或是否选错了服务商。", latency: "0.3s", time: "刚刚", stale: false };
    render(false);
  }, 1300);
}
function doQuickSave() {
  const p = BY_ID[S.providerId];
  if (!p || !quickValid() || S.saving) return;
  const id = S.providerId, q = S.quick, envName = p.env[0];
  S.saving = true; render(false);
  setTimeout(function () {
    S.saving = false;
    if (!BY_ID[id]) return;
    const val = q.key.trim();
    if (envHas(S.w, envName)) { const e = S.w.env.find(function (x) { return x.name === envName; }); e.value = val; }
    else S.w.env.push({ name: envName, value: val });
    if (q.key2 && p.env[1]) { const v2 = q.key2.trim(); if (v2) { if (envHas(S.w, p.env[1])) { S.w.env.find(function (x) { return x.name === p.env[1]; }).value = v2; } else S.w.env.push({ name: p.env[1], value: v2 }); } }
    const ok = q.test !== "fail";
    const firstModel = id === "deepseek" ? "deepseek-v4.1-flash" : id === "anthropic" ? "claude-opus-4-5" : id === "openai" ? "gpt-5" : id === "google" ? "gemini-2.5-pro" : id + "/default";
    const selector = id + "/" + firstModel;
    if (ok) S.w.configured[id] = { kind: "builtin", main: "可用", tone: "ok", icon: "check-circle", badge: "应用内环境变量", models: 12 };
    else S.w.configured[id] = { kind: "builtin", main: "已配置 · 未发现模型", tone: "warn", icon: "alert-triangle", badge: "应用内环境变量", models: 0 };
    if (S.w.order.indexOf(id) < 0) S.w.order.push(id);
    delete S.w.health[id];
    S.w.cat = { status: "ok", models: (S.w.cat.models || 0) + 12, warns: S.w.cat.warns || 0, refresh: "刚刚" };
    if (!S.w.defaultModel && ok) { S.w.defaultModel = selector; S.w.roles.default = selector; }
    S.dirty = false; S.errorBar = null;
    S.quick = { key: "", key2: "", show: false, test: "idle", outcome: "ok", saved: true };
    pushToast("success", ok ? "已保存，" + p.name + " 已可用" : "已保存（测试未通过）", ok ? "已写入应用内环境变量 " + envName + "，模型目录已刷新。" : "已保存为「已配置 · 未发现模型」；修正 Key 后再测试。", { actionLabel: ok ? "设为默认" : "", action: ok ? "set-default" : "", payload: selector });
    render();
  }, 750);
}

/* ---------- OAuth flows ---------- */
function startLogin() {
  if (S.kernelReady === false) { S.login = { phase: "kernel", dialog: false, input: "" }; render(); return; }
  S.login = { phase: "risk", dialog: true, input: "" };
  S.focusKey = "login.input";
  render();
}
function loginCancel() {
  if (!S.login) return;
  const wasDialog = S.login.dialog;
  S.login = null;
  if (wasDialog) pushToast("info", "已取消登录");
  render();
}
function completeLogin() {
  const id = S.providerId, p = provOf(id), w = S.w;
  const cfg = w.configured[id];
  const account = { label: "阿哲的 Claude Pro", detail: "zhe@example.com · Pro 订阅", active: true };
  if (cfg && cfg.kind === "builtin") {
    cfg.accounts = cfg.accounts || []; cfg.accounts.push(account);
    Object.assign(cfg, { main: "可用", tone: "ok", icon: "check-circle", badge: "已登录", models: Math.max(cfg.models || 0, (BUILTIN_MODELS[id] || []).length || 1) });
  } else {
    w.configured[id] = { kind: "builtin", main: "可用", tone: "ok", icon: "check-circle", badge: "已登录", models: (BUILTIN_MODELS[id] || []).length || 2, accounts: [account] };
    if (w.order.indexOf(id) < 0) w.order.push(id);
  }
  if (id === "anthropic" && !(BUILTIN_MODELS[id] || []).length) { /* keep */ }
  delete w.health[id];
  S.login = { phase: "success", dialog: false, input: "" };
  S.quick.test = "idle";
  S.dirty = false;
  pushToast("success", "已登录 " + (p.name || id), "账号已添加，模型目录已刷新；凭据保存在本机凭据库。");
  render();
}

/* ---------- test connection ---------- */
function runTestConn(id) {
  if (!id || S.testingId) return;
  const w = S.w, cfg = w.configured[id];
  if (id !== "__draft__" && cfg && cfg.disabled) return;
  S.testingId = id; render(false);
  setTimeout(function () {
    S.testingId = null;
    if (id === "__draft__") {
      const c = S.c || {};
      const bad = /bad|invalid|unreachable/i.test(c.baseUrl || "");
      S.probe = null;
      if (bad) S.w.health["__draft__"] = { status: "fail", code: "DNS_FAILED", title: "域名无法解析", body: "检查域名拼写与 DNS，或确认 Base URL 是否完整。", latency: "0.2s", time: "刚刚", stale: false };
      else S.w.health["__draft__"] = { status: "ok", title: "连接正常", body: "端点可达 · HTTP 200 · 发现 12 个模型", latency: "0.4s", time: "刚刚", stale: false, foot: true };
      pushToast("success", "连接正常 · 发现 12 个模型 · 0.4s");
      render();
      return;
    }
    const isC0 = S.c && (S.providerId === id);
    const bad = isC0 && /bad|invalid|unreachable/i.test(S.c.baseUrl || "");
    if (bad) {
      S.w.health[id] = { status: "fail", code: "NOT_FOUND", title: "接口地址或模型 ID 不正确（HTTP 404）", body: "核对 Base URL 路径（是否缺 /v1）与模型 ID。", latency: "0.5s", time: "刚刚", stale: false, foot: true };
      pushToast("error", "测试失败：接口地址或模型 ID 不正确（HTTP 404）");
    } else {
      S.w.health[id] = { status: "ok", title: "连接正常", body: (cfg && cfg.kind === "builtin" ? "发现 " + Math.max(cfg.models || 0, 0) + " 个模型" : "端点可达 · HTTP 200 · 发现 12 个模型"), latency: "0.4s", time: "刚刚", stale: false, foot: true };
      pushToast("success", "连接正常 · 发现 12 个模型 · 0.4s");
    }
    render();
  }, 1200);
}

/* ---------- save pipeline (FLOW-I) ---------- */
function collectSaveErrors() {
  const errs = [], c = S.c, w = S.w;
  if (!c) return errs;
  const push = function (provider, short, text, raw) { errs.push({ provider: provider, short: short, text: text, raw: raw }); };
  if (c.mode === "custom") {
    const id = (c.id || "").trim(), isDraft = S.providerId === "__draft__";
    const label = id || "新服务商";
    const chk = customIdCheck(c.id, isDraft ? null : S.providerId);
    if (!id) push(isDraft ? "__draft__" : S.providerId, "服务商 ID 为必填", "<code>新服务商</code>：服务商 ID <code>id</code> 为必填。", "validateSettingsInput: provider id is required");
    else if (chk && chk.type === "format") push(S.providerId, "ID 格式不正确", "<code>" + esc(id) + "</code>：ID 只能包含字母、数字、点、下划线和连字符，且以字母或数字开头。", 'validateSettingsInput: invalid provider id "' + id + '"');
    else if (chk && chk.type === "dup") push(S.providerId, "服务商 ID 重复", "<code>" + esc(id) + "</code>：已存在同名自定义服务商。", 'validateSettingsInput: duplicate provider id "' + id + '"');
    else if (chk && chk.type === "builtin") push(S.providerId, "与内置服务商同名", "<code>" + esc(id) + "</code>：与内置服务商同名，请选择「作为覆盖项继续」或改名。", 'validateSettingsInput: provider "' + id + '" collides with builtin');
    const urlChk = baseUrlCheck(c.baseUrl);
    if (urlChk && urlChk.level === "err") push(S.providerId, "Base URL 格式不正确", "<code>" + esc(label) + "</code>：Base URL 必须是 http:// 或 https:// 开头的完整地址。", "validateSettingsInput: invalid baseUrl");
    const models = w.manual[S.providerId] || [];
    if (c.type && discImplied(c.discType) && c.type !== discImplied(c.discType)) {
      push(S.providerId, "type 与 discovery.type 冲突", "<code>" + esc(label) + "</code>：<code>type: " + esc(c.type) + "</code> 与 <code>discovery.type: " + esc(c.discType) + "</code> 冲突（后者隐含 <code>" + esc(discImplied(c.discType)) + "</code>）。建议：移除 <code>type</code> 或改为 <code>" + esc(discImplied(c.discType)) + "</code>。", 'Provider "' + id + '": "type: ' + c.type + '" conflicts with "discovery.type: ' + c.discType + '", which implies type "' + discImplied(c.discType) + '"');
    } else if (!c.api && !c.type && models.length) {
      push(S.providerId, "缺少 api", "<code>" + esc(label) + "</code>：有手动模型但未选择 <code>api</code>，或填写端点类型 <code>type</code>；否则 omp 会跳过这些模型。", 'Provider "' + id + '", model "' + models[0].id + '": no "api" specified. Set at provider or model level.');
    } else if (!c.api && !c.type && c.discOn && c.discType && c.discType !== "proxy") {
      push(S.providerId, "自动发现缺少 api 或 type", "<code>" + esc(label) + "</code>：自动发现需要 <code>api</code> 或 <code>type</code>（<code>proxy</code> 除外）。", 'Provider "' + id + '": "api" or "type" is required when discovery is enabled at provider level.');
    }
    if (c.cred === "env" && (c.envName || "").trim()) {
      const nm = c.envName.trim(), fe = envNameFormatError(nm);
      if (fe) push(S.providerId, "环境变量名非法", "<code>" + esc(label) + "</code>：" + fe + "。", 'validateSettingsInput: invalid env name "' + nm + '"');
      else if (!envHas(w, nm) && w.sysEnv.indexOf(nm) < 0) push(S.providerId, "环境变量未设置", "<code>" + esc(label) + "</code>：环境变量 <code>" + esc(nm) + "</code> 未设置 — omp 会把变量名当作 Key 发送并导致 401。建议：立即创建该变量，或改为直接填写 Key。", "ENV_MISSING: " + nm);
    }
    if (c.cred === "command" && (c.cmd || "").trim() && !c.cmd.trim().startsWith("!")) push(S.providerId, "命令型凭据格式错误", "<code>" + esc(label) + "</code>：命令型凭据必须以 <code>!</code> 开头。", 'validateSettingsInput: apiKey command must start with "!"');
    if (c.cred === "key" && (c.key || "").trim() && !/^[\x21-\x7E]+$/.test(c.key.trim())) push(S.providerId, "API Key 含非法字符", "<code>" + esc(label) + "</code>：API Key 只能包含可见 ASCII 字符（不含空格）。", "validateSettingsInput: apiKey contains invalid characters");
    if (c.advOpen) {
      const ce = jsonErr(c.compat), ne = jsonErr(c.native);
      if (ce) push(S.providerId, "compat JSON 无效", "<code>" + esc(label) + "</code>：<code>compat</code> " + esc(ce) + "。", "validateSettingsInput: compat " + ce);
      if (ne) push(S.providerId, "原生字段 JSON 无效", "<code>" + esc(label) + "</code>：其它原生字段 " + esc(ne) + "。", "validateSettingsInput: native fields " + ne);
      (c.headers || []).forEach(function (h, i) { if ((h.k || h.v) && !h.k) push(S.providerId, "请求头缺少名称", "<code>" + esc(label) + "</code>：第 " + (i + 1) + " 个请求头的名称为空。", "validateSettingsInput: headers key is empty"); });
    }
  } else if (c.mode === "override") {
    const label = esc(S.providerId);
    if (isOverrideBlank(c)) push(S.providerId, "覆盖项为空", "<code>" + label + "</code>：还没有填写任何覆盖项；覆盖项至少要填写一项（Base URL、请求头、Key、模型覆盖等）。", 'validateProviderHasSettings: provider "' + S.providerId + '" has no settings');
    const oe = jsonErr(c.overrides);
    if (oe) push(S.providerId, "modelOverrides JSON 无效", "<code>" + label + "</code>：<code>modelOverrides</code> " + esc(oe) + "。", "validateSettingsInput: modelOverrides " + oe);
    const urlChk2 = baseUrlCheck(c.baseUrl);
    if (urlChk2 && urlChk2.level === "err") push(S.providerId, "Base URL 格式不正确", "<code>" + label + "</code>：Base URL 必须是 http:// 或 https:// 开头的完整地址。", "validateSettingsInput: invalid baseUrl");
  }
  return errs;
}
function commitCurrentForm() {
  const c = S.c, w = S.w;
  if (!c) return;
  if (c.mode === "custom") {
    const isDraft = S.providerId === "__draft__", id = (c.id || "").trim();
    if (isDraft) {
      const cfg = ensureCustom(w, id, c.name || id);
      cfg.c = clone(c); cfg.c.draft = false; cfg.c.id = id;
      cfg.apiKeyEnv = c.cred === "env" ? (c.envName || "").trim() : "";
      w.drafts = null; S.providerId = id;
    } else if (w.configured[S.providerId]) {
      const cfg = w.configured[S.providerId];
      cfg.c = clone(c); cfg.badge = "可用"; cfg.models = (w.manual[S.providerId] || []).length;
      cfg.apiKeyEnv = c.cred === "env" ? (c.envName || "").trim() : "";
      if (cfg.prov) cfg.prov.name = c.name || S.providerId;
    }
  } else if (c.mode === "override") {
    const cfg = w.configured[S.providerId];
    if (cfg) { cfg.c = clone(c); cfg.badge = "已保存"; cfg.apiKeyEnv = c.cred === "env" ? (c.envName || "").trim() : ""; }
  }
}
function doSave() {
  if (S.saving) return;
  const errs = collectSaveErrors();
  if (errs.length) {
    S.errorBar = { title: "模型配置校验失败：" + errs.length + " 项需要修正", items: errs.map(function (e) { return e.text; }), raw: errs.map(function (e) { return e.raw; }).join("\n"), open: false, locate: true, locateId: errs[0].provider };
    S.tab = "providers";
    if (errs[0].provider && S.w.configured[errs[0].provider]) S.providerId = errs[0].provider;
    else if (S.providerId === "__draft__") S.mobileDetail = true;
    pushToast("error", "保存失败：" + errs[0].short, "顶部错误条可展开 omp 原文并定位到对应字段。");
    render();
    return;
  }
  S.saving = true; render(false);
  setTimeout(function () {
    S.saving = false; S.dirty = false; S.errorBar = null;
    if (S.drawer) S.drawer = null;
    commitCurrentForm();
    S.w.cat = { status: S.w.cat.status === "loading" ? "ok" : S.w.cat.status, models: S.w.cat.models || 42, warns: S.w.cat.warns || 0, refresh: "刚刚" };
    pushToast("success", "设置已保存", "修改会在下次内核启动时生效；如有进行中的生成会被中断。");
    render();
  }, 700);
}

/* ---------- drawer apply ---------- */
function applyDrawer() {
  const d = S.drawer;
  if (!d) return;
  const st = drawerState();
  if (st.blocked) { d.tried = true; S.focusKey = "drawer.f.id"; render(); return; }
  const f = d.f, pid = d.providerId, idv = f.id.trim();
  const list = S.w.manual[pid] || (S.w.manual[pid] = []);
  const base = d.mode === "edit" ? list.find(function (m) { return m.id === d.modelId; }) : null;
  const ex = {};
  if (f.contextWindow) ex.contextWindow = Number(f.contextWindow);
  if (f.maxContextWindow) ex.maxContextWindow = Number(f.maxContextWindow);
  if (f.maxTokens) ex.maxTokens = Number(f.maxTokens);
  if (f.input && f.input.length) ex.input = f.input.slice();
  if (f.supportsTools !== "inherit") ex.supportsTools = f.supportsTools === "true";
  if (f.reasoning !== "inherit") ex.reasoning = f.reasoning === "true";
  if (f.thinking && f.thinking.on) ex.thinking = clone(f.thinking);
  if (st.costAny) ex.cost = { input: Number(f.cost.input || 0), output: Number(f.cost.output || 0), cacheRead: Number(f.cost.cacheRead || 0), cacheWrite: Number(f.cost.cacheWrite || 0) };
  if (f.imageCountBudget) ex.imageCountBudget = Number(f.imageCountBudget);
  const caps = base && base.caps ? base.caps.slice() : ["tools"];
  if (ex.input && ex.input.indexOf("image") >= 0 && caps.indexOf("image") < 0) caps.push("image");
  if (ex.supportsTools === true && caps.indexOf("tools") < 0) caps.push("tools");
  if (ex.supportsTools === false) { const i = caps.indexOf("tools"); if (i >= 0) caps.splice(i, 1); }
  if (ex.reasoning === true && caps.indexOf("reasoning") < 0) caps.push("reasoning");
  if (ex.reasoning === false) { const i = caps.indexOf("reasoning"); if (i >= 0) caps.splice(i, 1); }
  if (ex.thinking && ex.thinking.efforts.length) {
    for (let i = caps.length - 1; i >= 0; i--) if (caps[i].indexOf("think:") === 0) caps.splice(i, 1);
    caps.push("think:" + ex.thinking.efforts[ex.thinking.efforts.length - 1]);
  }
  const model = {
    id: idv, name: f.name.trim() || idv, kind: f.kind || "chat",
    ctx: ex.contextWindow || (base && base.ctx) || 128000,
    max: ex.maxTokens || (base && base.max) || 8192,
    caps: caps, explicit: ex
  };
  if (base) { const i = list.indexOf(base); list[i] = model; }
  else list.push(model);
  if (S.w.configured[pid]) S.w.configured[pid].models = list.length;
  S.drawer = null; S.dirty = true; S.flash = { model: idv };
  if (S.c && S.c.mode === "custom") S.c.yamlOpen = S.c.yamlOpen || false;
  pushToast("info", d.mode === "edit" ? "已更新模型「" + idv + "」到草稿" : "已添加模型「" + idv + "」到草稿", "点击设置弹窗底部的「保存」后写入 models.yml。", { duration: 3400 });
  render();
}

/* ---------- confirm OK ---------- */
function onConfirmOk() {
  const c = S.confirm;
  if (!c) return;
  if (c.kind === "logout") {
    const id = S.providerId, cfg = S.w.configured[id];
    if (!cfg) { S.confirm = null; render(); return; }
    const idx = c.idx || 0, acc = (cfg.accounts || [])[idx];
    const label = acc ? acc.label : "账号";
    cfg.accounts = (cfg.accounts || []).filter(function (_, i) { return i !== idx; });
    if (!cfg.accounts.length) {
      const envName = ((BY_ID[id] && BY_ID[id].env) || [])[0];
      if (envName && envHas(S.w, envName)) Object.assign(cfg, { users: null, accounts: [], badge: "应用内环境变量", main: "可用", tone: "ok", icon: "check-circle" });
      else if (envName && S.w.sysEnv.indexOf(envName) >= 0) Object.assign(cfg, { accounts: [], badge: "系统环境变量", main: "可用", tone: "ok", icon: "check-circle" });
      else { delete S.w.configured[id]; S.w.order = S.w.order.filter(function (x) { return x !== id; }); S.c = null; }
      delete S.w.health[id];
    } else if (!cfg.accounts.some(function (a) { return a.active; })) cfg.accounts[0].active = true;
    S.confirm = null; S.login = null;
    pushToast("success", "已退出 " + label, "账号与本机凭据已移除，模型目录已刷新。");
    render();
    return;
  }
  if (c.kind === "delete-provider" || c.kind === "danger-demo") {
    const id = c.id || "corp-gw";
    if (refsFor(id).length && !c.clearRefs) { pushToast("error", "删除被阻止：仍有引用", "请先更改引用，或勾选「同时清空这些引用」。"); render(); return; }
    if (c.clearRefs) {
      Object.keys(S.w.roles).forEach(function (k) { if ((S.w.roles[k] || "").indexOf(id + "/") === 0) S.w.roles[k] = ""; });
      if ((S.w.defaultModel || "").indexOf(id + "/") === 0) S.w.defaultModel = "";
    }
    delete S.w.configured[id]; delete S.w.manual[id]; delete S.w.health[id];
    S.w.order = S.w.order.filter(function (x) { return x !== id; });
    S.confirm = null; S.c = null; S.dirty = true;
    if (S.providerId === id || !S.w.configured[S.providerId]) S.providerId = S.w.order[0] || "deepseek";
    S.tab = "providers";
    pushToast("success", "已删除服务商 " + id, "保存前会自动备份当前模型配置。");
    render();
    return;
  }
  if (c.kind === "remove-override") {
    const id = c.id || "anthropic";
    delete S.w.configured[id]; delete S.w.health[id];
    S.w.order = S.w.order.filter(function (x) { return x !== id; });
    const envName = ((BY_ID[id] && BY_ID[id].env) || [])[0];
    const cfg = { kind: "builtin", main: "未配置", tone: "muted", icon: "circle-dot", badge: "", models: 0 };
    if (envName && envHas(S.w, envName)) Object.assign(cfg, { main: "可用", tone: "ok", icon: "check-circle", badge: "应用内环境变量", models: 6 });
    if (envName && S.w.sysEnv.indexOf(envName) >= 0 && !envHas(S.w, envName)) Object.assign(cfg, { main: "可用", tone: "ok", icon: "check-circle", badge: "系统环境变量", models: 6 });
    S.w.configured[id] = cfg;
    if (S.w.order.indexOf(id) < 0) S.w.order.push(id);
    S.confirm = null; S.c = null;
    pushToast("success", "已移除对 " + id + " 的覆盖", "已恢复内置默认配置。");
    render();
    return;
  }
  if (c.kind === "delete-env") {
    const name = c.name;
    delEnv(S.w, name);
    S.confirm = null; S.dirty = true;
    pushToast("success", "已删除环境变量 " + name, "保存后生效；仅影响 OmpBuddy 的应用内环境变量。");
    render();
    return;
  }
  if (c.kind === "delete-model") {
    const id = c.id, pid = c.pid || S.providerId;
    S.w.manual[pid] = (S.w.manual[pid] || []).filter(function (m) { return m.id !== id; });
    if (S.w.configured[pid]) S.w.configured[pid].models = S.w.manual[pid].length;
    if ((S.w.defaultModel || "") === pid + "/" + id) { S.w.defaultModel = ""; S.w.roles.default = ""; }
    S.confirm = null; S.dirty = true;
    pushToast("success", "已删除模型 " + id, "保存后生效。");
    render();
    return;
  }
  if (c.kind === "normal-demo") { S.confirm = null; pushToast("info", "普通确认：演示中继续执行「仍然保存」", "危险操作才使用 --wb-danger-solid 按钮。"); render(); return; }
  if (c.kind === "save-untested") { S.confirm = null; doQuickSave(); return; }
  S.confirm = null; render();
}

/* ---------- click actions ---------- */
function onOverlayBackdrop(overlay, target) {
  if (target !== overlay) return;
  const kind = overlay.dataset.overlay;
  if (kind === "confirm") { S.confirm = null; render(); }
  else if (kind === "import") { S.imp.open = false; render(); }
  else if (kind === "yaml") { S.yaml = null; render(); }
  else if (kind === "drawer") { S.drawer = null; render(); }
  else if (kind === "login") loginCancel();
}
function closePopovers(target) {
  if (S.tplMenu && !target.closest(".mdl-tabbar-actions")) { S.tplMenu = false; S.tplOverride = false; render(); return true; }
  if (S.router && S.router.addMenu && !target.closest(".add-wrap")) { S.router.addMenu = false; render(); return true; }
  if (S.envUI && S.envUI.candOpen && !target.closest(".ear-name") && !target.closest(".cand")) { S.envUI.candOpen = false; render(); return true; }
  if (S.drawer && S.drawer.kindOpen && !target.closest(".dd")) { S.drawer.kindOpen = false; render(); return true; }
  if (S.scene === "picker" && S.picker && S.picker.open && !target.closest(".mp") && !target.closest(".sc-modelbtn")) { S.picker.open = false; render(); return true; }
  return false;
}

function onClick(e) {
  const t = e.target;
  const actionEl = t.closest("[data-action]");
  const overlay = t.closest(".sim-overlay");
  if (!actionEl) {
    if (overlay) { onOverlayBackdrop(overlay, t); return; }
    closePopovers(t);
    return;
  }
  const a = actionEl.dataset.action, d = actionEl.dataset;
  /* close menus when an unrelated action is clicked */
  if (S.tplMenu && !t.closest(".mdl-tabbar-actions") && a !== "toggle-tpl") { S.tplMenu = false; S.tplOverride = false; }
  if (S.router && S.router.addMenu && !t.closest(".add-wrap")) S.router.addMenu = false;
  if (S.envUI && S.envUI.candOpen && !t.closest(".ear-name") && a !== "env-cand") S.envUI.candOpen = false;
  if (S.drawer && S.drawer.kindOpen && !t.closest(".dd")) S.drawer.kindOpen = false;
  if (S.scene === "picker" && S.picker && S.picker.open && !t.closest(".mp") && a !== "toggle-picker" && a !== "pick-config" && a !== "pick-manage" && a !== "pick-retry") S.picker.open = false;

  switch (a) {
    /* toolbar & shell */
    case "set-mode": S.mode = d.mode; render(); return;
    case "set-width": {
      S.width = Number(d.w);
      if (S.width === 760 && ["H-02", "H-03", "H-04", "H-05", "H-06", "H-07", "H-08"].indexOf(S.screen) >= 0) S.mobileDetail = true;
      if (S.width !== 760) S.mobileDetail = false;
      render(); return;
    }
    case "close-settings": pushToast("info", "这是原型外壳", "真实应用中关闭设置会回到工作区；原型保留当前画面以便继续查看。"); render(); return;
    case "nav-stub": pushToast("info", "原型仅演示「模型与密钥」页", "其它设置分区沿用现有实现，本稿不展开。"); render(); return;
    case "tab":
      S.tab = d.tab; S.mobileDetail = false; S.tplMenu = false; S.tplOverride = false; S.errorBar = S.errorBar && d.tab === "providers" ? S.errorBar : null;
      if (d.tab === "catalog") S.catUI.loading = false;
      render(); return;
    case "goto-catalog": S.tab = "catalog"; S.catUI.loading = false; S.mobileDetail = false; render(); return;
    case "goto-env": S.tab = "env"; S.mobileDetail = false; render(); return;
    case "tb-status":
      if (S.w.cat.status === "error") { S.catUI.loading = true; S.w.cat.status = "loading"; render(); setTimeout(function () { S.catUI.loading = false; S.w.cat = { status: "ok", models: 42, warns: 0, refresh: "刚刚" }; pushToast("success", "模型目录已重新读取", "42 个对话模型 · 0 条告警"); render(); }, 1000); }
      else if (S.w.cat.status !== "loading") { S.tab = "catalog"; S.catUI.loading = false; render(); }
      return;
    case "refresh-catalog":
      if (S.catUI.refreshing) return;
      S.catUI.refreshing = true; S.catUI.loading = false; render(false);
      setTimeout(function () {
        S.catUI.refreshing = false;
        S.w.cat = { status: "ok", models: 42, warns: 0, refresh: "刚刚" };
        pushToast("success", "模型目录已刷新 · 42 个模型 · 1.2s");
        render();
      }, 1300);
      return;
    case "retry-catalog":
      S.catUI.loading = true; render(false);
      setTimeout(function () { S.catUI.loading = false; S.w.cat = { status: "ok", models: 42, warns: 0, refresh: "刚刚" }; pushToast("success", "服务商目录已重新读取", "已加载全部内置服务商与本地引擎"); render(); }, 1000);
      return;

    /* template menu */
    case "toggle-tpl": S.tplMenu = !S.tplMenu; if (!S.tplMenu) S.tplOverride = false; S.focusKey = "tb.add"; render(); return;
    case "template": {
      const tpl = d.tpl;
      if (tpl === "override") {
        if (d.id) { S.tplMenu = false; S.tplOverride = false; startOverride(d.id); }
        else { S.tplOverride = !S.tplOverride; render(); }
        return;
      }
      const apiMap = { openai: "openai-completions", anthropic: "anthropic-messages", google: "google-generative-ai", azure: "azure-openai-responses" };
      let c = emptyC("custom");
      if (apiMap[tpl]) c.api = apiMap[tpl];
      if (tpl === "local") { c.cred = "none"; c.discOn = true; c.discType = "ollama"; }
      startCustomDraft(c);
      return;
    }

    /* provider list */
    case "select-provider": {
      const id = d.id, cfg = S.w.configured[id];
      S.providerId = id; S.mobileDetail = true; S.errorBar = null;
      S.c = cfg && (cfg.kind === "custom" || cfg.kind === "override") ? formForProvider(id) : null;
      S.modelQuery = ""; S.router.addMenu = false;
      render(); return;
    }
    case "quick-pick": {
      const id = d.id, cfg = S.w.configured[id];
      S.providerId = id; S.providerSearch = ""; S.mobileDetail = true; S.c = cfg && (cfg.kind === "custom" || cfg.kind === "override") ? formForProvider(id) : null;
      render(); return;
    }
    case "toggle-group": { const g = d.group; S.collapsed[g] = !S.collapsed[g]; render(); return; }
    case "clear-provider-search": S.providerSearch = ""; S.focusKey = "providerSearch"; render(); return;
    case "mobile-back": S.mobileDetail = false; render(); return;

    /* quick setup */
    case "quick-eye": {
      S.quick.show = !S.quick.show; render();
      if (S.quick.show) setTimeout(function () { if (S.quick.show) { S.quick.show = false; render(false); } }, 10000);
      return;
    }
    case "quick-test": runQuickTest(); return;
    case "quick-save":
      if (!quickValid() || S.saving) return;
      if (S.quick.test === "fail") { S.confirm = { kind: "save-untested" }; render(); return; }
      doQuickSave(); return;
    case "login": startLogin(); return;
    case "login-copy": copyText(LOGIN_URL); pushToast("info", "登录链接已复制", "请到浏览器中打开并完成授权。"); render(); return;
    case "login-cancel": loginCancel(); return;
    case "login-submit": {
      const l = S.login; if (!l) return;
      const val = (l.input || "").trim();
      if (l.phase === "risk") { if (val.toLowerCase() !== "yes") return; l.phase = "input"; l.input = ""; l.dialog = true; S.focusKey = "login.input"; render(); return; }
      if (l.phase === "input") { if (!val) return; completeLogin(); return; }
      return;
    }

    /* builtin / detail */
    case "test-conn": runTestConn(d.id || S.providerId); return;
    case "override-start": startOverride(d.id || S.providerId); return;
    case "toggle-disabled": {
      const id = d.id || S.providerId, cfg = S.w.configured[id]; if (!cfg) return;
      if (cfg.disabled) { delete cfg.disabled; Object.assign(cfg, { main: "可用", tone: "ok", icon: "check-circle" }); pushToast("success", "已重新启用 " + provOf(id).name); render(); return; }
      const refs = refsFor(id); if ((S.w.defaultModel || "").indexOf(id + "/") === 0) refs.unshift("默认模型 → <code>" + esc(S.w.defaultModel) + "</code>");
      if (refs.length) { pushToast("warning", "无法停用：该服务商仍被引用", "请先在顶部栏「默认模型」或「角色与预设」中更换后再停用。"); render(); return; }
      Object.assign(cfg, { disabled: true, main: "已停用", tone: "muted", icon: "pause" });
      pushToast("success", "已停用 " + provOf(id).name + "（草稿）", "保存后生效。"); render(); return;
    }
    case "retry-kernel": S.kernelReady = true; pushToast("success", "会话内核已就绪", "账号与登录状态已刷新。"); render(); return;
    case "set-default": {
      const sel = d.model; if (!sel) return;
      S.w.defaultModel = sel; S.w.roles.default = sel; S.flash = { cat: sel };
      pushToast("success", "已设为默认模型", sel); render(); return;
    }
    case "copy": { const ok = copyText(d.text || ""); pushToast(ok ? "info" : "warning", ok ? "已复制到剪贴板" : "复制失败", ok ? "" : "请手动选择文本复制。"); render(); return; }
    case "copy-selector": { const ok = copyText(d.model || ""); pushToast(ok ? "info" : "warning", ok ? "已复制 selector" : "复制失败", ok ? (d.model || "") : ""); render(); return; }
    case "ext-link": pushToast("info", "将在系统浏览器打开", d.url || ""); render(); return;
    case "logout-ask": {
      const idx = Number(d.idx || 0);
      S.confirm = { kind: "logout", idx: idx, referenced: refsFor(S.providerId).length > 0 || (S.w.defaultModel || "").indexOf(S.providerId + "/") === 0 };
      render(); return;
    }
    case "delete-provider-ask": S.confirm = { kind: "delete-provider", id: d.id || S.providerId, clearRefs: false }; render(); return;
    case "remove-override-ask": S.confirm = { kind: "remove-override", id: d.id || S.providerId }; render(); return;
    case "remove-override": S.confirm = { kind: "remove-override", id: d.id || S.providerId }; render(); return;
    case "view-override": {
      const id = d.id || S.providerId;
      const c = overrideCfg({ draft: false, id: id, baseUrl: "https://proxy.corp.local/anthropic", cred: "env", envName: "ANTHROPIC_API_KEY", overrides: '{\n  "claude-*": { "reasoning": false }\n}' });
      S.w.configured[id] = { kind: "override", main: "覆盖中", tone: "warn", icon: "layers", badge: "已保存", models: 6, prov: BY_ID[id], c: c };
      S.providerId = id; S.c = c; S.tab = "providers"; S.errorBar = null; S.focusKey = "c.baseUrl";
      render(); return;
    }
    case "open-yaml": S.yaml = { plain: false, scope: d.scope || "diag", lines: (d.scope === "snippet" && S.c) ? yamlSnippet(S.c) : null }; render(); return;

    /* custom / override form */
    case "set-cred": S.c.cred = d.mode; render(); return;
    case "c-key-eye": {
      S.c.showKey = !S.c.showKey; render();
      if (S.c.showKey) setTimeout(function () { if (S.c && S.c.showKey) { S.c.showKey = false; render(false); } }, 10000);
      return;
    }
    case "c-rename": S.focusKey = "c.id"; render(); return;
    case "use-as-override": {
      const id = d.id, c = S.c || {};
      const oc = overrideCfg({ draft: false, id: id, name: c.name || "", baseUrl: c.baseUrl || "", cred: "key" });
      const prev = S.w.configured[id];
      S.w.configured[id] = { kind: "override", main: "覆盖中", tone: "warn", icon: "layers", badge: "未保存", models: prev ? prev.models || 0 : 0, prov: BY_ID[id] || (prev && prev.prov), c: oc };
      if (S.w.order.indexOf(id) < 0) S.w.order.push(id);
      if (S.w.drafts) S.w.drafts = null;
      S.providerId = id; S.c = oc; S.dirty = true; S.errorBar = null; S.focusKey = "c.baseUrl";
      pushToast("info", "已切换为覆盖模式", "将作为内置服务商 " + id + " 的覆盖项创建，不新增服务商。"); render(); return;
    }
    case "c-adv-toggle": {
      S.c.advOpen = !S.c.advOpen;
      if (S.c.advOpen) { if (!Array.isArray(S.c.headers)) S.c.headers = []; }
      render(); return;
    }
    case "c-yaml-toggle": S.c.yamlOpen = !S.c.yamlOpen; render(); return;
    case "probe": {
      const c = S.c; if (!c || !c.baseUrl.trim() || S.probing) return;
      const chk = baseUrlCheck(c.baseUrl);
      if (chk && chk.level === "err") { S.probe = { ok: false, msg: "请先填写合法的 Base URL", for: c.baseUrl }; render(); return; }
      S.probing = true; render(false);
      setTimeout(function () { S.probing = false; S.probe = /bad|invalid|unreachable/i.test(S.c.baseUrl) ? { ok: false, msg: "域名无法解析", for: S.c.baseUrl } : { ok: true, for: S.c.baseUrl }; render(); }, 900);
      return;
    }
    case "env-create-toggle": S.c.creating = true; S.c.createVal = ""; S.focusKey = "c.createVal"; render(); return;
    case "env-create-cancel": S.c.creating = false; S.c.createVal = ""; render(); return;
    case "env-create-save": {
      const nm = d.name, val = String(S.c.createVal || "").trim();
      if (!val) return;
      if (envHas(S.w, nm)) S.w.env.find(function (e) { return e.name === nm; }).value = val; else S.w.env.push({ name: nm, value: val });
      S.c.envCreated = true; S.c.creating = false; S.c.createVal = ""; S.dirty = true;
      pushToast("success", "已创建变量 " + nm, "已写入草稿的应用内环境变量，底部保存后生效。"); render(); return;
    }
    case "hdr-add": if (!Array.isArray(S.c.headers)) S.c.headers = []; S.c.headers.push({ k: "", v: "", secret: false }); render(); return;
    case "hdr-del": S.c.headers.splice(Number(d.i), 1); render(); return;
    case "hdr-json": {
      const obj = {}; (S.c.headers || []).forEach(function (h) { if (h.k) obj[h.k] = h.secret ? "••••••" : (h.v || ""); });
      pushToast("info", "请求头 JSON（只读示意）", JSON.stringify(obj)); render(); return;
    }
    case "toggle-add-menu": S.router.addMenu = !S.router.addMenu; render(); return;
    case "open-drawer-new": {
      S.router.addMenu = false;
      const pid = draftProviderId();
      S.drawer = { mode: "new", providerId: pid, modelId: null, tab: "common", f: emptyModelF(), orig: null, kindOpen: false, tried: false };
      S.focusKey = "drawer.f.id"; render(); return;
    }
    case "open-drawer": {
      const pid = draftProviderId(), id = d.id;
      const m = (S.w.manual[pid] || []).find(function (x) { return x.id === id; });
      if (!m) return;
      const f = modelToF(m);
      S.drawer = { mode: "edit", providerId: pid, modelId: id, tab: "common", f: f, orig: clone(f), kindOpen: false, tried: false };
      render(); return;
    }
    case "open-import": {
      S.router.addMenu = false;
      const pid = draftProviderId();
      if (!S.w.discovered) { pushToast("warning", "还没有发现结果", "先运行一次「测试连接」，或开启自动发现。"); render(); return; }
      S.imp = { open: true, providerId: pid, builtin: false, query: "", sel: [], expanded: null, filter: "all" };
      render(); return;
    }
    case "paste-model": S.router.addMenu = false; pushToast("info", "粘贴 YAML/JSON 单条（原型示意）", "真实实现会解析为 CustomModelConfig 并走同样的字段校验。"); render(); return;
    case "discard-draft": S.w.drafts = null; S.providerId = S.w.order[0] || "deepseek"; S.c = null; S.dirty = false; pushToast("info", "已放弃新服务商草稿"); render(); return;
    case "copy-yaml-snippet": { const ok = copyText(yamlSnippet(S.c || {}).join("\n")); pushToast(ok ? "info" : "warning", ok ? "已复制 YAML 片段" : "复制失败"); render(); return; }
    case "clear-model-query": S.modelQuery = ""; S.focusKey = "modelQuery"; render(); return;

    /* drawer */
    case "drawer-close": S.drawer = null; render(); return;
    case "drawer-tab": S.drawer.tab = d.tab; S.drawer.kindOpen = false; render(); return;
    case "drawer-inherit": {
      const f = S.drawer.f, fld = d.field;
      if (fld === "thinking") f.thinking = { on: false, mode: "effort", efforts: [], defaultLevel: "", supportsDisplay: false, requiresEffort: false };
      else if (fld === "input") f.input = [];
      else if (fld === "supportsTools" || fld === "reasoning") f[fld] = "inherit";
      else f[fld] = "";
      S.drawer.tried = false; render(); return;
    }
    case "drawer-tok": {
      const f = S.drawer.f, fld = d.field, val = Number(d.val);
      f[fld] = String(f[fld] || "") === String(val) ? "" : val;
      render(); return;
    }
    case "drawer-input": {
      const f = S.drawer.f, v = d.val, i = f.input.indexOf(v);
      if (i >= 0) f.input.splice(i, 1); else f.input.push(v);
      render(); return;
    }
    case "drawer-tri": S.drawer.f[d.field] = d.val; render(); return;
    case "drawer-effort": {
      const t = S.drawer.f.thinking, v = d.val, i = t.efforts.indexOf(v);
      if (i >= 0) t.efforts.splice(i, 1); else t.efforts.push(v);
      render(); return;
    }
    case "drawer-kind-toggle": S.drawer.kindOpen = !S.drawer.kindOpen; render(); return;
    case "drawer-kind-pick": S.drawer.f.kind = d.val; S.drawer.kindOpen = false; render(); return;
    case "drawer-cost-clear": S.drawer.f.cost = { input: "", output: "", cacheRead: "", cacheWrite: "" }; render(); return;
    case "drawer-apply": applyDrawer(); return;

    /* import dialog */
    case "imp-close": S.imp.open = false; render(); return;
    case "imp-toggle": {
      const id = d.id, imp = S.imp;
      if (existingIds(imp.providerId).indexOf(id) >= 0) return;
      const i = imp.sel.indexOf(id);
      if (i >= 0) imp.sel.splice(i, 1); else imp.sel.push(id);
      render(); return;
    }
    case "imp-expand": S.imp.expanded = S.imp.expanded === d.id ? null : d.id; render(); return;
    case "imp-filter": S.imp.filter = d.filter; render(); return;
    case "imp-clear-query": S.imp.query = ""; S.focusKey = "imp.query"; render(); return;
    case "imp-all": {
      const imp = S.imp, existing = existingIds(imp.providerId);
      const q = imp.query.trim().toLowerCase();
      let vis = DISCOVERED.filter(function (x) { return existing.indexOf(x.id) < 0; });
      if (imp.filter === "importable") vis = vis;
      if (q) vis = vis.filter(function (x) { return (x.id + " " + x.name).toLowerCase().indexOf(q) >= 0; });
      const allOn = vis.length > 0 && vis.every(function (x) { return imp.sel.indexOf(x.id) >= 0; });
      if (allOn) imp.sel = imp.sel.filter(function (id) { return !vis.some(function (x) { return x.id === id; }); });
      else vis.forEach(function (x) { if (imp.sel.indexOf(x.id) < 0) imp.sel.push(x.id); });
      render(); return;
    }
    case "imp-import": {
      const imp = S.imp, pid = imp.providerId, existing = existingIds(pid);
      const ids = imp.sel.filter(function (id) { return existing.indexOf(id) < 0; });
      if (!ids.length) return;
      const list = S.w.manual[pid] || (S.w.manual[pid] = []);
      ids.forEach(function (id) {
        const dd = DISCOVERED.find(function (x) { return x.id === id; });
        if (!dd || list.some(function (m) { return m.id === id; })) return;
        const wf = writeFields(dd), ex = {};
        if (wf.indexOf("contextWindow") >= 0) ex.contextWindow = dd.ctx;
        if (wf.indexOf("maxTokens") >= 0) ex.maxTokens = dd.max;
        if (wf.indexOf("input") >= 0) ex.input = dd.input.slice();
        if (wf.indexOf("reasoning") >= 0) ex.reasoning = dd.reasoning;
        if (wf.indexOf("kind") >= 0) ex.kind = dd.kind;
        if (wf.indexOf("cost") >= 0) ex.cost = clone(dd.cost);
        list.push({ id: dd.id, name: dd.name, kind: dd.kind, ctx: dd.ctx, max: dd.max, caps: ["think:" + (dd.thinking[dd.thinking.length - 1] || "high"), "reasoning"].concat(dd.input.indexOf("image") >= 0 ? ["image"] : []), explicit: ex });
      });
      if (S.w.configured[pid]) S.w.configured[pid].models = list.length;
      S.imp.open = false; S.dirty = true; S.flash = { model: ids[0] };
      if (S.c && S.c.id === pid) { /* keep form */ }
      pushToast("success", "已导入 " + ids.length + " 个模型到手动列表", "未导入的模型仍由自动发现提供；保存后写入 models.yml。");
      render(); return;
    }

    /* confirm */
    case "confirm-cancel": S.confirm = null; render(); return;
    case "confirm-ok": onConfirmOk(); return;

    /* yaml overlay & diagnostics */
    case "yaml-close": S.yaml = null; render(); return;
    case "yaml-plain": S.yaml.plain = !S.yaml.plain; render(); if (S.yaml && S.yaml.plain) scheduleMask(); return;
    case "diag-plain": S.diagUI.plain = !S.diagUI.plain; render(); if (S.diagUI.plain) scheduleMask(); return;
    case "yaml-copy": {
      const y = S.yaml; if (!y) return;
      const txt = (y.scope === "snippet" ? (y.lines || []) : yamlLines(y.plain, S.diagUI.preview === "draft")).join("\n");
      copyText(txt); pushToast("info", y.plain ? "已复制明文 YAML" : "已复制（遮罩文本）", y.plain ? "10 秒后会恢复遮罩；请谨慎保管明文。" : "密钥与敏感请求头保持遮罩。"); render(); return;
    }
    case "copy-yaml": { const txt = yamlLines(S.diagUI.plain, S.diagUI.preview === "draft").join("\n"); copyText(txt); pushToast("info", S.diagUI.plain ? "已复制明文 YAML" : "已复制（遮罩文本）"); render(); return; }
    case "diag-validate": {
      if (S.diagUI.validating) return;
      const keepFail = S.diagUI.result === "fail" || S.variant === "fail";
      S.diagUI.validating = true; S.diagUI.result = null; render(false);
      setTimeout(function () { S.diagUI.validating = false; S.diagUI.result = keepFail ? "fail" : "pass"; pushToast(keepFail ? "error" : "success", keepFail ? "校验未通过：2 项需要修正" : "校验通过，无告警"); render(); }, 1100);
      return;
    }
    case "open-path": {
      const map = { "models.yml": PATHS.modelsYml, "settings.json": PATHS.settings, backups: PATHS.backups };
      pushToast("info", "打开路径（原型示意）", map[d.path] || ""); render(); return;
    }
    case "calert-toggle": { const id = d.id, i = S.catUI.expanded.indexOf(id); if (i >= 0) S.catUI.expanded.splice(i, 1); else S.catUI.expanded.push(id); render(); return; }
    case "cat-goto-provider": {
      const id = d.id; S.tab = "providers"; S.providerId = id; S.collapsed = Object.assign({}, S.collapsed);
      const cfg = S.w.configured[id];
      S.c = cfg && (cfg.kind === "custom" || cfg.kind === "override") ? formForProvider(id) : null;
      S.mobileDetail = true; render(); return;
    }
    case "cat-clear-query": S.catUI.query = ""; S.focusKey = "catUI.query"; render(); return;
    case "cat-clear-filters": S.catUI.query = ""; S.catUI.provider = "all"; S.catUI.kind = "chat"; render(); return;

    /* env */
    case "env-add": S.tab = "env"; S.envUI.adding = true; S.envUI.edit = null; S.envUI.name = ""; S.envUI.value = ""; S.envUI.candOpen = false; S.focusKey = "envUI.name"; render(); return;
    case "env-add-cancel": S.envUI.adding = false; S.envUI.edit = null; S.envUI.candOpen = false; render(); return;
    case "env-add-save": {
      const ui = S.envUI, name = (ui.name || "").trim(), val = (ui.value || "").trim();
      if (!ui.edit) { const err = envNameError(name); if (err || !val) return; }
      if (!val) return;
      if (ui.edit) { const e = S.w.env.find(function (x) { return x.name === ui.edit; }); if (e) e.value = val; }
      else S.w.env.push({ name: name, value: val });
      S.envUI.adding = false; S.envUI.edit = null; S.envUI.name = ""; S.envUI.value = ""; S.envUI.candOpen = false; S.dirty = true;
      pushToast("success", ui.edit ? "已更新变量 " + name : "已添加变量 " + name, "保存后生效；会注入内嵌内核与 omp CLI 子进程。");
      render(); return;
    }
    case "env-eye": {
      const name = d.name, ui = S.envUI;
      if (ui.revealed[name]) delete ui.revealed[name];
      else { ui.revealed[name] = true; setTimeout(function () { if (S.envUI.revealed[name]) { delete S.envUI.revealed[name]; render(false); } }, 10000); }
      render(); return;
    }
    case "env-copy": { const e = S.w.env.find(function (x) { return x.name === d.name; }); if (!e) return; copyText(e.value); pushToast("info", "已复制到剪贴板", "值不会回显到界面或通知中。"); render(); return; }
    case "env-edit": {
      const e = S.w.env.find(function (x) { return x.name === d.name; }); if (!e) return;
      S.envUI.adding = true; S.envUI.edit = e.name; S.envUI.name = e.name; S.envUI.value = e.value; S.envUI.candOpen = false; S.focusKey = "envUI.value"; render(); return;
    }
    case "env-delete": S.confirm = { kind: "delete-env", name: d.name }; render(); return;
    case "env-cand": S.envUI.name = d.name; S.envUI.candOpen = false; S.focusKey = "envUI.value"; render(); return;

    /* toasts */
    case "toast-close": S.toasts = S.toasts.filter(function (x) { return String(x.id) !== String(d.toast); }); render(false); return;
    case "toast-action": {
      const tt = S.toasts.find(function (x) { return String(x.id) === String(d.toast); });
      S.toasts = S.toasts.filter(function (x) { return String(x.id) !== String(d.toast); });
      if (tt && tt.action === "set-default" && tt.payload) { S.w.defaultModel = tt.payload; S.w.roles.default = tt.payload; S.flash = { cat: tt.payload }; pushToast("success", "已设为默认模型", tt.payload); }
      render(); return;
    }

    /* error bar */
    case "errbar-toggle": if (S.errorBar) { S.errorBar.open = !S.errorBar.open; } render(); return;
    case "errbar-locate": if (S.errorBar && S.errorBar.locateId) { if (S.w.configured[S.errorBar.locateId]) { S.providerId = S.errorBar.locateId; S.c = formForProvider(S.errorBar.locateId); } S.tab = "providers"; S.focusKey = ""; } render(); return;
    case "cancel-save": S.dirty = false; S.errorBar = null; pushToast("info", "已放弃未保存的修改（原型示意）"); render(); return;
    case "save": doSave(); return;

    /* roles */
    case "roles-adv-toggle": S.rolesAdv = !S.rolesAdv; render(); return;

    /* gallery */
    case "gal-err-a": S.gal.errOpenA = !S.gal.errOpenA; render(); return;
    case "gal-err-b": S.gal.errOpenB = !S.gal.errOpenB; render(); return;
    case "gal-locate": pushToast("info", "已定位到对应字段（原型示意）", "真实实现会选中问题服务商、展开对应卡片并高亮字段 1.5s。"); render(); return;
    case "gal-toast": pushToast(d.kind || "info", d.msg || "通知", d.kind === "error" ? "首条错误摘要会同时出现在设置页顶部错误条。" : ""); render(); return;
    case "open-confirm": S.confirm = { kind: d.kind === "normal" ? "normal-demo" : "danger-demo" }; render(); return;

    /* picker */
    case "toggle-picker": {
      if (!S.picker) return;
      S.picker.open = !S.picker.open;
      if (S.picker.open && S.picker.mode === "p1") S.focusKey = "picker.query";
      render(); return;
    }
    case "pick-row": {
      const model = d.model; S.picker.selected = model; S.picker.current = model.split("/").slice(1).join("/"); S.picker.open = false;
      pushToast("success", "已切换模型", model + "（原型示意，不修改设置）"); render(); return;
    }
    case "pick-config": applyPreset("H-01", "empty"); pushToast("info", "已打开 设置 › 模型与密钥", "从「全部服务商」选择 DeepSeek，或添加自定义网关。"); render(); return;
    case "pick-retry":
      if (S.pickRetrying) return;
      S.pickRetrying = true; render(false);
      setTimeout(function () { S.pickRetrying = false; S.picker.mode = "p1"; S.picker.open = true; pushToast("success", "已重新读取模型列表", "共 175 个可用模型"); render(); }, 1000);
      return;
    case "pick-manage": S.picker.open = false; applyPreset("H-01", "normal"); pushToast("info", "已打开 设置 › 模型与密钥"); render(); return;
    case "pick-refresh": pushToast("success", "模型目录已刷新 · 175 个模型 · 3.2s"); render(); return;
    default: return;
  }
}

function scheduleMask() {
  setTimeout(function () {
    let changed = false;
    if (S.yaml && S.yaml.plain) { S.yaml.plain = false; changed = true; }
    if (S.diagUI && S.diagUI.plain) { S.diagUI.plain = false; changed = true; }
    if (changed) render(false);
  }, 10000);
}

/* ---------- input / change / key handlers ---------- */
function onInput(e) {
  const el = e.target;
  if (!el.dataset || !el.dataset.input) return;
  const key = el.dataset.input;
  let val = el.value;
  if (key.indexOf("drawer.f.cost.") === 0) { val = val.replace(/[^\d.]/g, ""); el.value = val; }
  else if (key === "drawer.f.contextWindow" || key === "drawer.f.maxContextWindow" || key === "drawer.f.maxTokens" || key === "drawer.f.imageCountBudget") { val = val.replace(/[^\d]/g, ""); el.value = val; }
  setByPath(key, val);
  if (key === "envUI.name") S.envUI.candOpen = true;
  if (key === "login.input" || key === "drawer.f.id" || key === "envUI.name" || key === "c.id") S.focusKey = key;
  render();
}
function onChange(e) {
  const el = e.target;
  if (el.dataset && el.dataset.change) {
    const k = el.dataset.change;
    if (k === "tb-screen") {
      const scr = SCREENS.find(function (x) { return x.id === el.value; }) || SCREENS[0];
      applyPreset(scr.id, scr.variants[0].id); S.focusKey = "tb.screen"; render(); return;
    }
    if (k === "tb-variant") { applyPreset(S.screen, el.value); S.focusKey = "tb.variant"; render(); return; }
    if (k === "tb-notes") { S.notes = el.checked; render(); return; }
    if (k === "default-model") {
      S.w.defaultModel = el.value; S.w.roles.default = el.value; S.dirty = true;
      pushToast("success", el.value ? "默认模型已切换" : "已清空默认模型", el.value || "将继承 omp 自动选择"); render(); return;
    }
    if (k === "confirm-clear-refs") { S.confirm.clearRefs = el.checked; render(); return; }
    if (k === "role") {
      const role = el.dataset.role; S.w.roles[role] = el.value; if (role === "default") S.w.defaultModel = el.value;
      S.dirty = true; pushToast("success", "已更新角色 " + role + "（草稿）", el.value || "留空（由 omp 自动选择）"); render(); return;
    }
    if (k === "roles-adv") { S.rolesAdv = el.checked; render(); return; }
    if (k === "catUI.provider") { S.catUI.provider = el.value; render(); return; }
    if (k === "catUI.kind") { S.catUI.kind = el.value; render(); return; }
    if (k === "c.disc-toggle") {
      S.c.discOn = el.checked; if (el.checked && !S.c.discType) S.c.discType = "openai-models-list";
      if (el.checked && !S.c.type && discImplied(S.c.discType)) S.c.type = discImplied(S.c.discType);
      render(); return;
    }
    if (k === "c.discType") {
      S.c.discType = el.value; const imp = discImplied(el.value);
      if (imp && !S.c.type) S.c.type = imp;
      render(); return;
    }
    if (k === "drawer.thinking.on" || k === "drawer.f.thinking.on") {
      const t = S.drawer.f.thinking;
      t.on = el.checked; if (el.checked) { if (!t.mode) t.mode = "effort"; if (!Array.isArray(t.efforts)) t.efforts = []; }
      render(); return;
    }
    if (k.indexOf("drawer.") === 0) {
      const path = k.indexOf("drawer.f.") === 0 ? k : "drawer.f." + k.slice(8);
      setByPath(path, el.type === "checkbox" ? el.checked : el.value);
      render(); return;
    }
    /* generic bound select / checkbox under S */
    setByPath(k, el.type === "checkbox" ? el.checked : el.value);
    render();
    return;
  }
}
function onKeydown(e) {
  if (e.key === "Escape") {
    if (S.confirm) { S.confirm = null; render(); e.preventDefault(); return; }
    if (S.login && S.login.dialog) { loginCancel(); e.preventDefault(); return; }
    if (S.yaml) { S.yaml = null; render(); e.preventDefault(); return; }
    if (S.imp && S.imp.open) { S.imp.open = false; render(); e.preventDefault(); return; }
    if (S.drawer) { S.drawer = null; render(); e.preventDefault(); return; }
    if (S.tplMenu) { S.tplMenu = false; S.tplOverride = false; render(); e.preventDefault(); return; }
    if (S.router && S.router.addMenu) { S.router.addMenu = false; render(); e.preventDefault(); return; }
    if (S.c && S.c.creating) { S.c.creating = false; render(); e.preventDefault(); return; }
    if (S.envUI && S.envUI.candOpen) { S.envUI.candOpen = false; render(); e.preventDefault(); return; }
    if (S.envUI && S.envUI.adding) { S.envUI.adding = false; S.envUI.edit = null; render(); e.preventDefault(); return; }
    if (S.scene === "picker" && S.picker && S.picker.open) { S.picker.open = false; render(); e.preventDefault(); return; }
    if (S.tab !== "providers") { S.tab = "providers"; render(); e.preventDefault(); return; }
    if (S.providerSearch) { S.providerSearch = ""; render(); e.preventDefault(); return; }
    return;
  }
  if (e.key === "Enter" && e.target && e.target.dataset) {
    const inp = e.target.dataset.input;
    if (inp === "login.input" && S.login) {
      const btnEl = document.querySelector('[data-action="login-submit"]');
      if (btnEl && !btnEl.disabled) { e.preventDefault(); onClick({ target: btnEl }); }
      return;
    }
    if (inp === "envUI.value" || inp === "envUI.name") {
      const btnEl = document.querySelector('[data-action="env-add-save"]');
      if (btnEl && !btnEl.disabled) { e.preventDefault(); onClick({ target: btnEl }); }
      return;
    }
    if (inp === "c.createVal") {
      const btnEl = document.querySelector('[data-action="env-create-save"]');
      if (btnEl && !btnEl.disabled) { e.preventDefault(); onClick({ target: btnEl }); }
      return;
    }
  }
}

/* ---------- boot ---------- */
function init() {
  let screen = "H-01", variant = "";
  try {
    const q = new URLSearchParams(location.search);
    const h = (q.get("h") || "").toUpperCase();
    if (SCREENS.some(function (s) { return s.id === h; })) screen = h;
    variant = q.get("v") || "";
    if (q.get("mode") === "dark") S.mode = "dark";
    const w = Number(q.get("w"));
    if ([1040, 920, 760].indexOf(w) >= 0) S.width = w;
    S.notes = q.get("notes") === "1";
    const sc = q.get("scroll");
    if (sc) S.autoScroll = sc === "bottom" ? "bottom" : Number(sc) || 0;
  } catch (e) {}
  applyPreset(screen, variant || undefined);
  document.addEventListener("click", onClick);
  document.addEventListener("input", onInput);
  document.addEventListener("change", onChange);
  document.addEventListener("keydown", onKeydown);
  render(false);
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();

})();
