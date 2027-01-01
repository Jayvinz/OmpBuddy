/* ==========================================================================
   OmpBuddy · 首启初始化向导 · 高保真交互原型（设计稿）
   --------------------------------------------------------------------------
   仅服务 docs/assets/uiux-onboarding/index.html：无框架、无依赖、无外链。
   结构：
     0. 工具函数            1. 内联图标 / 品牌 Logo / 服务商徽标
     2. 示例数据与屏幕表     3. 原型状态与预设
     4. 渲染（工具条 → 模拟窗口 → 应用上下文 → 非模态卡片 → 各屏幕 → 外壳）
     5. 交互（事件委托、流程状态机、URL 直达、焦点与键盘）
   ========================================================================== */
(function () {
"use strict";

/* ============ 0. helpers ============ */
const esc = (v) => String(v == null ? "" : v).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const cx = (...a) => a.filter(Boolean).join(" ");

/* ============ 1. inline icons & brand ============ */
const IC = {
  search: '<circle cx="7" cy="7" r="4.3"/><path d="m10.2 10.2 3.4 3.4"/>',
  x: '<path d="m4 4 8 8M12 4l-8 8"/>',
  check: '<path d="m3.2 8.6 3 3L12.8 4.6"/>',
  "check-circle": '<circle cx="8" cy="8" r="6.2"/><path d="m5.2 8.2 1.9 1.9 3.7-4"/>',
  "x-circle": '<circle cx="8" cy="8" r="6.2"/><path d="M5.7 5.7l4.6 4.6M10.3 5.7l-4.6 4.6"/>',
  "alert-triangle": '<path d="M8 2.3 14.3 13H1.7z" stroke-linejoin="round"/><path d="M8 6.3v3.2"/><path d="M8 11.5h.01" stroke-width="2"/>',
  "alert-circle": '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.7v3.8"/><path d="M8 11h.01" stroke-width="2"/>',
  info: '<circle cx="8" cy="8" r="6.2"/><path d="M8 7.2v4"/><path d="M8 4.8h.01" stroke-width="2"/>',
  loader: '<path d="M8 1.8a6.2 6.2 0 1 0 6.2 6.2"/>',
  eye: '<path d="M1.6 8S4 3.8 8 3.8 14.4 8 14.4 8 12 12.2 8 12.2 1.6 8 1.6 8z"/><circle cx="8" cy="8" r="1.9"/>',
  "eye-off": '<path d="M2.2 2.2l11.6 11.6"/><path d="M6.4 4.1A6.2 6.2 0 0 1 8 3.8c4 0 6.4 4.2 6.4 4.2a11.4 11.4 0 0 1-2 2.5M9.9 9.9A2 2 0 0 1 6.1 6.1"/>',
  copy: '<rect x="5.4" y="5.4" width="8.2" height="8.2" rx="1.6"/><path d="M3.4 10.4V3.9c0-.8.6-1.5 1.5-1.5h6.2"/>',
  refresh: '<path d="M13.2 3.4v3.4H9.8"/><path d="M12.9 6.6A5.3 5.3 0 1 0 13.3 8.6"/>',
  external: '<path d="M9.2 2.6h4.2v4.2M13.4 2.6 7.6 8.4M11.8 9.4v2.8c0 .6-.5 1.2-1.2 1.2H3.8c-.7 0-1.2-.6-1.2-1.2V5.4c0-.6.5-1.2 1.2-1.2h2.8"/>',
  key: '<circle cx="5.4" cy="10.2" r="2.6"/><path d="m7.3 8.3 5.9-5.9M10.6 5l1.7 1.7M12.3 3.3l1.5 1.5"/>',
  server: '<rect x="2.4" y="2.6" width="11.2" height="4.6" rx="1.3"/><rect x="2.4" y="8.8" width="11.2" height="4.6" rx="1.3"/><path d="M5 4.9h.01M5 11.1h.01" stroke-width="2"/>',
  cube: '<path d="M8 1.9 13.4 5v6L8 14.1 2.6 11V5z" stroke-linejoin="round"/><path d="M2.6 5 8 8.1 13.4 5M8 8.1v6"/>',
  terminal: '<path d="m3.2 5.2 2.8 2.8-2.8 2.8M8 10.8h4.8"/>',
  shield: '<path d="M8 1.9 13 3.6v3.9c0 3-2 5.2-5 6.6-3-1.4-5-3.6-5-6.6V3.6z" stroke-linejoin="round"/>',
  sparkle: '<path d="M8 2.2 9.2 6.4l4.2 1.2-4.2 1.2L8 12.8 6.8 8.8 2.6 7.6l4.2-1.2z" stroke-linejoin="round"/>',
  gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M12.4 3.6l-1.1 1.1M4.7 11.3l-1.1 1.1"/>',
  "arrow-left": '<path d="M7 3.4 2.4 8 7 12.6M2.6 8h11"/>',
  "arrow-right": '<path d="M9 3.4 13.6 8 9 12.6M13.4 8h-11"/>',
  "chevron-right": '<path d="m6 3.8 4.2 4.2L6 12.2"/>',
  "chevron-down": '<path d="m3.8 6 4.2 4.2L12.2 6"/>',
  message: '<path d="M2.4 3.4h11.2v7.2H8l-3 2.4v-2.4H2.4z" stroke-linejoin="round"/>',
  folder: '<path d="M2 4.4c0-.7.5-1.2 1.2-1.2h2.9l1.3 1.5h5.4c.7 0 1.2.5 1.2 1.2v6c0 .7-.5 1.2-1.2 1.2H3.2c-.7 0-1.2-.5-1.2-1.2z"/>',
  sliders: '<path d="M2.2 5h6M11 5h2.8M2.2 11h2.8M7.8 11h6"/><circle cx="9.6" cy="5" r="1.6"/><circle cx="6.4" cy="11" r="1.6"/>',
  "panel-left": '<rect x="2" y="2.6" width="12" height="10.8" rx="1.8"/><path d="M6.2 2.6v10.8"/>',
  plus: '<path d="M8 3.2v9.6M3.2 8h9.6"/>',
  send: '<path d="M2.4 8 13.6 2.8 10.5 13.6 8 9.4z" stroke-linejoin="round"/><path d="M8 9.4 13.6 2.8"/>',
  "list-checks": '<path d="M2.6 4.6 3.8 5.8 6 3.4M2.6 10l1.2 1.2L6 8.8M8.4 4.8h5M8.4 10.2h5"/>',
  clock: '<circle cx="8" cy="8" r="6.2"/><path d="M8 4.4V8l2.4 1.5"/>',
  link: '<path d="M6.6 9.4a2.8 2.8 0 0 1 0-4l1.6-1.6a2.8 2.8 0 0 1 4 4l-.8.8M9.4 6.6a2.8 2.8 0 0 1 0 4l-1.6 1.6a2.8 2.8 0 0 1-4-4l.8-.8"/>',
  database: '<ellipse cx="8" cy="3.6" rx="5.2" ry="1.8"/><path d="M2.8 3.6v8.8c0 1 2.3 1.8 5.2 1.8s5.2-.8 5.2-1.8V3.6M2.8 8c0 1 2.3 1.8 5.2 1.8s5.2-.8 5.2-1.8"/>',
  "shield-check": '<path d="M8 1.9 13 3.6v3.9c0 3-2 5.2-5 6.6-3-1.4-5-3.6-5-6.6V3.6z" stroke-linejoin="round"/><path d="m5.7 7.9 1.6 1.6 3-3.2"/>'
};
function ic(name, size) {
  const body = IC[name] || IC.info;
  return '<svg class="ic" width="' + (size || 15) + '" height="' + (size || 15) + '" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + body + "</svg>";
}
let logoSeq = 0;
function logo() {
  const id = "ob-logo-" + (++logoSeq);
  return '<svg viewBox="0 0 1024 1024" fill="none" role="img" aria-label="OmpBuddy">' +
    '<defs><linearGradient id="' + id + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#0B7F68"/><stop offset="1" stop-color="#129A62"/></linearGradient></defs>' +
    '<rect x="64" y="64" width="896" height="896" rx="224" fill="url(#' + id + ')"/>' +
    '<path d="M280 360 H744" stroke="#F7F2E7" stroke-width="112" stroke-linecap="round"/>' +
    '<path d="M362 360 V720" stroke="#F7F2E7" stroke-width="112" stroke-linecap="round"/>' +
    '<path d="M662 360 V720" stroke="#F7F2E7" stroke-width="112" stroke-linecap="round"/>' +
    '<rect x="430" y="454" width="76" height="120" rx="38" fill="#F7F2E7"/>' +
    '<rect x="518" y="454" width="76" height="120" rx="38" fill="#F7F2E7"/></svg>';
}
function tag(text, tone, mono) {
  return '<span class="onb-tag' + (tone ? " is-" + tone : "") + (mono ? " is-mono" : "") + '">' + esc(text) + "</span>";
}
function avatar(p, sm) {
  if (p && p.kind === "local") return '<span class="onb-avatar' + (sm ? " is-sm" : "") + ' is-soft" aria-hidden="true">' + ic("server", sm ? 14 : 18) + "</span>";
  if (p && p.kind === "gateway") return '<span class="onb-avatar' + (sm ? " is-sm" : "") + ' is-neutral" aria-hidden="true">' + ic("cube", sm ? 14 : 18) + "</span>";
  return '<span class="onb-avatar' + (sm ? " is-sm" : "") + '" aria-hidden="true">' + esc(p ? p.mark : "?") + "</span>";
}
function banner(tone, title, body, actionHtml, iconName) {
  return '<div class="onb-banner' + (tone ? " is-" + tone : "") + '" role="status">' +
    ic(iconName || (tone === "err" ? "alert-triangle" : tone === "warn" ? "alert-triangle" : tone === "ok" ? "check-circle" : "info"), 15) +
    '<div class="onb-banner-body">' + (title ? '<div class="onb-banner-title">' + esc(title) + "</div>" : "") +
    (body ? '<div>' + body + "</div>" : "") + "</div>" +
    (actionHtml ? '<div class="onb-banner-actions">' + actionHtml + "</div>" : "") + "</div>";
}
function resultCard(tone, title, bodyHtml, actionsHtml) {
  return '<div class="onb-result' + (tone ? " is-" + tone : "") + '" role="status" aria-live="polite">' +
    '<div class="onb-result-head">' + ic(tone === "err" ? "x-circle" : tone === "warn" ? "alert-triangle" : "check-circle", 15) + "<span>" + esc(title) + "</span></div>" +
    (bodyHtml ? '<div class="onb-result-body">' + bodyHtml + "</div>" : "") +
    (actionsHtml ? '<div class="onb-result-actions">' + actionsHtml + "</div>" : "") + "</div>";
}

/* ============ 2. sample data ============ */
const PROVIDERS = [
  { id: "deepseek", name: "DeepSeek", mark: "DS", modes: "API Key", env: "DEEPSEEK_API_KEY", kw: "深度 deepseek 推理 便捷", recommended: true, oauth: false, fallback: true },
  { id: "openai", name: "OpenAI", mark: "OA", modes: "Key / 登录", env: "OPENAI_API_KEY", kw: "openai gpt chatgpt codex", recommended: true, oauth: true, fallback: true },
  { id: "anthropic", name: "Anthropic", mark: "AN", modes: "Key / 登录", env: "ANTHROPIC_API_KEY", kw: "claude 订阅 登录", recommended: true, oauth: true, fallback: true },
  { id: "ollama", name: "Ollama", mark: "", modes: "本地引擎", env: "", kw: "本地 ollama 离线 自动发现", kind: "local" },
  { id: "google", name: "Google", mark: "GO", modes: "Key / 登录", env: "GEMINI_API_KEY", kw: "gemini 谷歌", oauth: true, fallback: true },
  { id: "openrouter", name: "OpenRouter", mark: "OR", modes: "Key / 登录", env: "OPENROUTER_API_KEY", kw: "路由 聚合 模型市场", oauth: true, fallback: true },
  { id: "groq", name: "Groq", mark: "GQ", modes: "API Key", env: "GROQ_API_KEY", kw: "groq 高速 推理", fallback: true },
  { id: "mistral", name: "Mistral", mark: "MI", modes: "API Key", env: "MISTRAL_API_KEY", kw: "mistral 欧洲", fallback: true }
];
const GATEWAY = { id: "custom", name: "自定义网关", mark: "", modes: "OpenAI 兼容 / 自建服务", env: "", kind: "gateway", kw: "自定义 网关 公司 代理 兼容" };
const MODELS = {
  deepseek: [
    { id: "deepseek-chat", caps: ["工具", "推理"], desc: "通用对话 · 支持工具调用", ctx: "128K" },
    { id: "deepseek-reasoner", caps: ["推理"], desc: "深度推理 · 复杂分析", ctx: "128K" },
    { id: "deepseek-v4.1-flash", caps: ["工具", "快速"], desc: "低延迟 · 高吞吐", ctx: "256K" }
  ],
  openai: [
    { id: "gpt-5", caps: ["工具", "推理", "图像"], desc: "旗舰通用模型", ctx: "400K" },
    { id: "gpt-5-mini", caps: ["工具", "快速"], desc: "轻量高性价比", ctx: "400K" }
  ],
  anthropic: [
    { id: "claude-opus-4-5", caps: ["工具", "推理", "图像"], desc: "旗舰模型 · 深度推理", ctx: "200K" },
    { id: "claude-sonnet-4-6", caps: ["工具", "推理"], desc: "均衡性能", ctx: "200K" }
  ],
  ollama: [
    { id: "qwen3-coder:30b", caps: ["工具", "代码"], desc: "本地代码与工具调用", ctx: "256K" },
    { id: "llama3.3:70b", caps: ["工具"], desc: "本地通用对话", ctx: "128K" },
    { id: "gemma3:12b", caps: ["图像"], desc: "轻量多模态", ctx: "128K" }
  ],
  custom: [{ id: "gpt-5", caps: ["工具"], desc: "来自自定义网关 · 自动发现", ctx: "128K" }]
};
function provOf(id) { return PROVIDERS.find((p) => p.id === id) || (id === "custom" ? GATEWAY : PROVIDERS[0]); }
function modelsOf(id) { return MODELS[id] || MODELS.deepseek; }

const SCREENS = [
  { id: "S-01", title: "欢迎与接入方式", fr: "FR-03/04/05/06/15", ac: "AC-01/04/05/08", variants: [
    { id: "fresh", label: "fresh · 全新欢迎" },
    { id: "configured", label: "configured · 已接入自适应" },
    { id: "catalog-error", label: "catalog-error · 目录降级" },
    { id: "loading", label: "loading · 目录加载" },
    { id: "narrow", label: "narrow · 760 窄屏" },
    { id: "dark", label: "dark · 深色" }
  ] },
  { id: "S-02", title: "API Key 快捷接入", fr: "FR-07/16/21", ac: "AC-02/09", variants: [
    { id: "empty", label: "empty · 空输入禁用" },
    { id: "valid", label: "valid · 格式有效待测试" },
    { id: "testing", label: "testing · 测试连接中" },
    { id: "test-ok", label: "test-ok · 测试成功" },
    { id: "test-fail", label: "test-fail · 鉴权失败" },
    { id: "env-override", label: "env-override · 系统变量覆盖" }
  ] },
  { id: "S-03", title: "OAuth 登录", fr: "FR-08/15/23", ac: "AC-10", variants: [
    { id: "waiting", label: "waiting · 等待授权码" },
    { id: "risk", label: "risk · 风险确认" },
    { id: "success", label: "success · 登录成功" },
    { id: "restricted", label: "restricted · 受限说明" },
    { id: "kernel-off", label: "kernel-off · 内核不可用" }
  ] },
  { id: "S-04", title: "应用内终端登录回退", fr: "FR-08", ac: "AC-10", variants: [
    { id: "terminal", label: "terminal · 隔离会话" },
    { id: "exit-fail", label: "exit-fail · 登录未完成" }
  ] },
  { id: "S-05", title: "本地引擎", fr: "FR-09", ac: "AC-08", variants: [
    { id: "available", label: "available · Ollama 可用" },
    { id: "stopped", label: "stopped · 未运行三步引导" },
    { id: "undetectable", label: "undetectable · 无法检测" }
  ] },
  { id: "S-06", title: "自定义网关入口", fr: "FR-10", ac: "AC-07", variants: [
    { id: "guide", label: "guide · 说明与跳转设置" }
  ] },
  { id: "S-07", title: "选定默认模型", fr: "FR-11/12", ac: "AC-02/11", variants: [
    { id: "list", label: "list · 模型列表与搜索" },
    { id: "empty", label: "empty · 暂无可用模型" },
    { id: "saving", label: "saving · 写入角色中" },
    { id: "done", label: "done · 已接入与完成态" }
  ] },
  { id: "S-08", title: "全局状态与重开入口", fr: "FR-04/13/14", ac: "AC-03/05/12", variants: [
    { id: "skip-menu", label: "skip-menu · 两种跳过语义" },
    { id: "settings-reopen", label: "settings-reopen · 设置页重开" },
    { id: "menu-reopen", label: "menu-reopen · 标题栏菜单重开" },
    { id: "hidden-by-settings", label: "hidden-by-settings · 打开设置时隐藏" }
  ] }
];
function screenOf(id) { return SCREENS.find((s) => s.id === id) || SCREENS[0]; }
function variantOf(sId, vId) {
  const s = screenOf(sId);
  return s.variants.find((v) => v.id === vId) || s.variants[0];
}

const SPECS = {
  "S-01": { title: "欢迎与接入方式", desc: "S-01：非模态悬浮卡片，第 1 / 3 步", rows: [["卡片宽度", "min(760px, 100% - 48px)"], ["卡片最大高", "min(620px, 100% - 36px) · 内部滚动"], ["卡片外壳", "圆角 16px · --wb-shadow-xl · 无遮罩"], ["推荐卡", "3 列 / 2 列（920）/ 1 列（760）"], ["步骤条", "● 当前 --wb-brand-strong · aria-current=step"], ["搜索框", "高 34px · 匹配名称 / ID / 环境变量名"]], list: ["卡片始终位于主内容区，侧栏与顶栏可正常点击（R-01）", "role=dialog + aria-modal=false；无全屏遮罩", "目录失败用静态回退目录 + 降级横幅 + 重试（FR-06/15）", "760 窄屏：推荐卡单列、步骤条压缩为「1/3 选择方式」"], fr: "FR-03/04/05/06/15 · AC-01/04/05/08" },
  "S-02": { title: "API Key 快捷接入", desc: "S-02：一个输入框 + 测试连接 + 保存并继续", rows: [["Key 输入", "高 38px · type=password · 等宽 12.5px"], ["测试按钮", "高 34px / 圆角 8px / 12.5px·500"], ["成功结果", "左 3px --wb-success · --wb-success-soft"], ["失败结果", "--wb-danger-soft + --wb-border-danger"], ["覆盖提示", "--wb-warning-soft + --wb-text-warning"], ["环境变量", "代码胶囊显示变量名，不要求用户填写"]], list: ["未测试通过时「保存并继续」禁用（R-05）", "测试失败保留输入，支持「重新测试」「打开设置排查」", "任何提示与诊断原文都不回显 Key 明文（NFR-02）", "系统同名环境变量将覆盖时给出明确提示（FR-07）"], fr: "FR-07/16/21 · AC-02/09" },
  "S-03": { title: "OAuth 登录", desc: "S-03：应用内授权、风险确认与诚实降级", rows: [["方式切换", "高 26px 分段控件 · 改用 API Key"], ["授权链接", "等宽代码框 + 复制 / 打开授权页"], ["风险全文", "12px / 行高 1.65 · 最大高 148px 滚动"], ["成功状态", "--wb-success-soft + 账号行"], ["受限 / 内核", "warning-soft / danger-soft"]], list: ["风险确认需输入 yes 才启用继续按钮", "受限登录仅提供应用内隔离终端或诚实说明，不给无效命令（AC-10）", "内核按需启动，展示卡片时不强制拉起内核（FR-23）", "全程不出现任何引导使用本机终端登录的文案"], fr: "FR-08/15/23 · AC-10" },
  "S-04": { title: "应用内终端登录回退", desc: "S-04：应用内隔离 PTY，非本机终端", rows: [["终端容器", "--wb-bg-code-block / --wb-code-block-text"], ["输出区", "等宽 11.5px / 行高 1.7 · 最大高 190px"], ["输入行", "单行输入 + 发送 · 高 26px"], ["失败卡", "左 3px --wb-danger · 退出码提示"], ["隔离声明", "明确说明凭据仅保存在应用隔离目录"]], list: ["仅用于受限登录回退，绝不引导用户打开本机终端", "失败时给出退出码与安全说明，不写入任何凭据", "支持重新登录与改用 API Key / 打开设置排查"], fr: "FR-08 · AC-10" },
  "S-05": { title: "本地引擎", desc: "S-05：Ollama 自动发现与三步引导", rows: [["状态胶囊", "可用 / 未检测到 / 无法检测"], ["模型行", "行高约 42px · 单选 radio · 等宽模型 ID"], ["引导步骤", "序号圆 20px · --wb-bg-active-accent"], ["命令块", "--wb-bg-code + 复制按钮"], ["重试检测", "spinner 1.1s 后原地更新状态"]], list: ["零配置：不需要填写 Key，模型来自自动发现", "未运行：安装启动 → 拉取模型 → 重试检测", "无法检测：提供云端服务商与自定义网关替代路径"], fr: "FR-09 · AC-08" },
  "S-06": { title: "自定义网关入口", desc: "S-06：简短说明 + 跳转设置弹窗既有表单", rows: [["引导卡", "圆角 12px · --wb-bg-main"], ["步骤列表", "3 条要点 · 12px / 行高 1.6"], ["主按钮", "前往自定义服务商设置 · --wb-brand-strong"], ["设置页", "模型与密钥 › 服务商 · 预置空白自定义草稿"]], list: ["向导不复制自定义服务商表单（FR-10）", "打开设置时隐藏首启卡片（R-02）", "关闭设置后若仍未完成则恢复卡片与当前步骤"], fr: "FR-10 · AC-07" },
  "S-07": { title: "选定默认模型", desc: "S-07：第 3 / 3 步与完成态", rows: [["模型行", "圆角 10px · 选中 2px 品牌左竖条"], ["能力徽标", "工具 / 推理 / 图像 / 快速 · 10.5px"], ["保存中", "spinner + 禁用主按钮（约 0.8s）"], ["完成态", "渐变底 + 44px 成功圆标 + 状态读数"], ["写入顺序", "先 setDefaultModel，再 mark-complete（R-07）"]], list: ["必须选中一个可用模型才可点「开始使用」（R-06）", "空态提供「返回接入服务商」", "完成态展示「已接入 + 默认模型」，点击开始使用写版本并关闭"], fr: "FR-11/12 · AC-02/11" },
  "S-08": { title: "全局状态与重开入口", desc: "S-08：跳过语义、设置页与标题栏重开", rows: [["状态读数", "setup-state.json · completedVersion / skippedVersion / forced"], ["稍后设置", "仅关闭本次视图，不写盘（R-03）"], ["不再提示", "写 skippedVersion=1，绝不写假配置"], ["设置页入口", "数据与目录 › 重新运行设置向导"], ["标题栏入口", "设置 › 设置向导… → forced=true"]], list: ["Escape 等价于「稍后设置」（R-08）", "打开 SettingsModal 隐藏卡片；关闭后按条件恢复（R-02）", "手动重开优先于 OB_SKIP_SETUP 抑制与完成标记（R-10）", "重开不修改任何已有 provider / env / 默认模型配置"], fr: "FR-04/13/14 · AC-03/05/12" }
};

/* ============ 3. prototype state & presets ============ */
const SAMPLE_KEY = "sk-7c2f9e4b1a8d5f03";
const S = {
  screen: "S-01", variant: "fresh", mode: "light", width: 1040, notes: false,
  cardOpen: true, settings: null, menuOpen: false,
  step: 1, providerId: "", method: "key",
  catalogStatus: "ok", providerSearch: "", catalogExpanded: true,
  key: "", keyReveal: false, testStatus: "idle", envOverride: false,
  oauth: { status: "waiting", riskYes: "", code: "", account: "lin.zhou@example.com" },
  pty: { status: "terminal", input: "" },
  ollama: { status: "available", selected: "qwen3-coder:30b" },
  modelsQuery: "", selectedModel: "", noModels: false, saveStatus: "idle",
  connectedProvider: "", defaultModel: "",
  setup: { completedVersion: 0, skippedVersion: 0, forced: false, suppressed: false },
  toasts: [], toastSeq: 0, timer: null, focusKey: "", caret: null, reopenFrom: null
};
function clearTimer() { if (S.timer) { clearTimeout(S.timer); S.timer = null; } }
function baseState() {
  clearTimer();
  S.cardOpen = true; S.settings = null; S.menuOpen = false;
  S.providerSearch = ""; S.catalogExpanded = true; S.catalogStatus = "ok";
  S.key = ""; S.keyReveal = false; S.testStatus = "idle"; S.envOverride = false;
  S.oauth = { status: "waiting", riskYes: "", code: "", account: "lin.zhou@example.com" };
  S.pty = { status: "terminal", input: "" };
  S.ollama = { status: "available", selected: "qwen3-coder:30b" };
  S.modelsQuery = ""; S.selectedModel = ""; S.noModels = false; S.saveStatus = "idle";
  S.connectedProvider = ""; S.defaultModel = "";
  S.setup = { completedVersion: 0, skippedVersion: 0, forced: false, suppressed: false };
  S.reopenFrom = null;
}
function applyPreset(screen, variant) {
  const sc = screenOf(screen);
  const v = variantOf(sc.id, variant);
  S.screen = sc.id; S.variant = v.id;
  baseState();
  if (v.id === "narrow") S.width = 760;
  if (v.id === "dark") S.mode = "dark";
  switch (sc.id) {
    case "S-01":
      S.step = 1; S.method = "key";
      if (v.id === "configured") { S.connectedProvider = "deepseek"; S.providerId = "deepseek"; }
      if (v.id === "catalog-error") S.catalogStatus = "error";
      if (v.id === "loading") S.catalogStatus = "loading";
      break;
    case "S-02":
      S.step = 2; S.providerId = "deepseek"; S.method = "key";
      S.key = v.id === "empty" ? "" : SAMPLE_KEY;
      if (v.id === "testing") S.testStatus = "testing";
      if (v.id === "test-ok" || v.id === "env-override") S.testStatus = "ok";
      if (v.id === "test-fail") S.testStatus = "fail";
      S.envOverride = v.id === "env-override";
      break;
    case "S-03":
      S.step = 2; S.providerId = "anthropic"; S.method = "oauth";
      S.oauth.status = v.id;
      S.connectedProvider = v.id === "success" ? "anthropic" : "";
      break;
    case "S-04":
      S.step = 2; S.providerId = "anthropic"; S.method = "pty";
      S.pty.status = v.id;
      break;
    case "S-05":
      S.step = 2; S.providerId = "ollama"; S.method = "local";
      S.ollama.status = v.id;
      S.ollama.selected = v.id === "available" ? "qwen3-coder:30b" : "";
      break;
    case "S-06":
      S.step = 2; S.providerId = "custom"; S.method = "gateway";
      break;
    case "S-07":
      S.step = 3; S.connectedProvider = "deepseek"; S.method = "key";
      S.selectedModel = v.id === "empty" ? "" : "deepseek-chat";
      S.noModels = v.id === "empty";
      S.saveStatus = v.id === "saving" ? "saving" : v.id === "done" ? "done" : "idle";
      S.defaultModel = v.id === "done" ? "deepseek-chat" : "";
      break;
    case "S-08":
      S.step = 1; S.providerId = ""; S.method = "key";
      if (v.id === "settings-reopen") { S.cardOpen = false; S.settings = "data"; }
      if (v.id === "hidden-by-settings") { S.cardOpen = false; S.settings = "providers"; S.step = 2; S.providerId = "deepseek"; S.method = "key"; }
      if (v.id === "menu-reopen") S.menuOpen = true;
      break;
  }
}
function setScreen(screen, variant) {
  S.screen = screen;
  S.variant = variant || screenOf(screen).variants[0].id;
  if (screen === "S-01") S.step = 1;
  else if (screen === "S-07") S.step = 3;
  else if (screen !== "S-08") S.step = 2;
}

/* ============ 4. render: toolbar / stage / app context ============ */
function renderToolbar() {
  const scr = screenOf(S.screen);
  const opts = SCREENS.map((s) => '<option value="' + s.id + '"' + (s.id === S.screen ? " selected" : "") + ">" + s.id + " · " + esc(s.title) + "</option>").join("");
  const vopts = scr.variants.map((v) => '<option value="' + v.id + '"' + (v.id === S.variant ? " selected" : "") + ">" + esc(v.label) + "</option>").join("");
  return '<header class="proto-bar">' +
    '<div class="pb-brand"><span class="pb-logo">' + logo() + '</span><div><strong>OmpBuddy · 首启初始化向导</strong><small>高保真交互原型 · 设计稿外壳（非产品 UI）</small></div></div>' +
    '<div class="pb-ctl">' +
    '<label class="pb-field">屏幕<select class="pb-select" data-change="tb-screen" aria-label="选择屏幕">' + opts + "</select></label>" +
    '<label class="pb-field">变体<select class="pb-select" data-change="tb-variant" aria-label="选择变体">' + vopts + "</select></label>" +
    '<div class="pb-field">主题<div class="pb-seg" role="group" aria-label="主题">' +
    '<button type="button" class="' + (S.mode === "light" ? "is-on" : "") + '" data-action="set-mode" data-mode="light">浅色</button>' +
    '<button type="button" class="' + (S.mode === "dark" ? "is-on" : "") + '" data-action="set-mode" data-mode="dark">深色</button></div></div>' +
    '<div class="pb-field">窗口<div class="pb-seg" role="group" aria-label="窗口尺寸">' +
    [[1040, "1040×700"], [920, "920×640"], [760, "760 窄屏"]].map((x) => '<button type="button" class="' + (S.width === x[0] ? "is-on" : "") + '" data-action="set-width" data-w="' + x[0] + '">' + x[1] + "</button>").join("") +
    "</div></div>" +
    '<label class="pb-check"><input type="checkbox" data-change="tb-notes"' + (S.notes ? " checked" : "") + "> 显示设计标注</label>" +
    "</div></header>";
}
function renderStage() {
  const h = S.width === 1040 ? 700 : 640;
  return '<div class="stage">' +
    '<div class="sim-window" data-win="' + S.width + '" style="--win-w:' + S.width + "px;--win-h:" + h + 'px">' +
    '<div class="sim-titlebar"><span class="stb-logo">' + logo() + '</span><span class="stb-title">OmpBuddy</span><span class="stb-sep"></span>' +
    '<span class="stb-doc">新任务 · 默认工作区</span><span class="stb-spacer"></span>' +
    '<button type="button" class="stb-menu-btn' + (S.menuOpen ? " is-open" : "") + '" data-action="toggle-menu" aria-haspopup="menu" aria-expanded="' + (S.menuOpen ? "true" : "false") + '">设置 ' + ic("chevron-down", 11) + "</button>" +
    '<span class="stb-win" aria-hidden="true"><span>—</span><span>▢</span><span>✕</span></span>' +
    (S.menuOpen ? renderTitleMenu() : "") +
    "</div>" +
    '<div class="sim-content">' + renderAppContext() + (S.settings ? renderSettingsModal() : "") + renderToasts() + "</div>" +
    "</div>" +
    (S.notes ? renderSpecPanel() : "") +
    "</div>";
}
function renderTitleMenu() {
  return '<div class="onb-menu" role="menu" aria-label="设置菜单">' +
    '<button type="button" class="onb-menu-item" role="menuitem" data-action="menu-stub" data-label="偏好设置…">' + ic("gear", 14) + "<span>偏好设置…</span></button>" +
    '<button type="button" class="onb-menu-item" role="menuitem" data-action="menu-stub" data-label="打开设置弹窗">' + ic("sliders", 14) + "<span>模型与密钥…</span></button>" +
    '<div class="onb-menu-sep"></div>' +
    '<button type="button" class="onb-menu-item is-accent" role="menuitem" data-action="reopen-menu">' + ic("sparkle", 14) + "<span>设置向导…</span></button>" +
    "</div>";
}
function renderAppContext() {
  const dm = S.defaultModel;
  return '<div class="app-shell">' +
    '<aside class="app-sidebar" aria-label="会话侧栏">' +
    '<div class="as-brand">' + logo() + "<span>OmpBuddy</span></div>" +
    '<button type="button" class="as-btn is-active" data-action="new-task">' + ic("plus", 15) + "<span>新任务</span></button>" +
    '<button type="button" class="as-btn" data-action="sidebar-note" data-label="任务列表">' + ic("list-checks", 15) + "<span>任务列表</span></button>" +
    '<div class="as-label">最近会话</div>' +
    '<button type="button" class="as-session" data-action="sidebar-note" data-label="重构用户认证模块">' + ic("message", 13) + "<span>重构用户认证模块</span></button>" +
    '<button type="button" class="as-session" data-action="sidebar-note" data-label="整理季度数据报表">' + ic("message", 13) + "<span>整理季度数据报表</span></button>" +
    '<button type="button" class="as-session" data-action="sidebar-note" data-label="梳理模型配置">' + ic("message", 13) + "<span>梳理模型配置</span></button>" +
    '<div class="as-foot"><span class="as-foot-avatar">林</span><span>林晓 · 默认工作区</span></div>' +
    "</aside>" +
    '<div class="app-main">' +
    '<div class="app-topbar">' +
    '<span class="at-workspace">' + ic("folder", 14) + '<span>默认工作区</span><span class="at-crumb">/ 新任务</span></span>' +
    '<span class="at-spacer"></span>' +
    '<button type="button" class="at-model-btn' + (dm ? "" : " is-empty") + '" data-action="top-model">' + ic("sparkle", 13) + "<span>" + esc(dm || "未设置默认模型") + "</span>" + ic("chevron-down", 12) + "</button>" +
    '<button type="button" class="at-btn" data-action="open-settings" data-section="providers">' + ic("gear", 14) + "<span>设置</span></button>" +
    "</div>" +
    '<div class="app-content">' + renderNewTask() + renderOnboardingLayer() + "</div>" +
    "</div></div>";
}
function renderNewTask() {
  return '<div class="newtask">' +
    '<span class="nt-logo">' + logo() + "</span>" +
    '<h1 class="nt-title">今天想一起做什么？</h1>' +
    '<p class="nt-sub">OmpBuddy 已就绪，可随时打开设置与已有会话。首次接入请参考主内容区的设置向导。</p>' +
    '<div class="nt-chips">' +
    '<button type="button" class="nt-chip" data-action="nt-chip" data-label="帮我分析代码库">帮我分析代码库</button>' +
    '<button type="button" class="nt-chip" data-action="nt-chip" data-label="生成单元测试">生成单元测试</button>' +
    '<button type="button" class="nt-chip" data-action="nt-chip" data-label="整理项目文档">整理项目文档</button>' +
    "</div>" +
    '<div class="nt-composer"><div class="nt-composer-ph">向 OmpBuddy 提问，或输入 / 调用命令…</div>' +
    '<div class="nt-composer-foot"><span>默认工作区</span><span class="nt-spacer"></span><span>' + (S.defaultModel ? esc(S.defaultModel) : "请选择默认模型") + '</span><span class="nt-send">' + ic("send", 13) + "</span></div></div>" +
    "</div>";
}

/* ============ 4.2 onboarding card shell ============ */
function renderOnboardingLayer() {
  if (!S.cardOpen || S.settings) return '<div class="onb-layer" aria-hidden="true"></div>';
  return '<div class="onb-layer">' + renderOnboardingCard() + "</div>";
}
function stepperHtml() {
  const s = S.step;
  const names = ["选择接入方式", "接入凭据", "设定默认模型"];
  const short = ["选择方式", "接入凭据", "默认模型"];
  const narrow = S.width === 760;
  let out = '<div class="onb-stepbar"><div class="onb-step-top">' +
    '<span class="onb-step-count">第 ' + s + " / 3 步</span>" +
    '<span class="onb-step-hint">' + (s === 1 ? "不锁死界面，可随时跳过或关闭" : s === 2 ? "凭据仅保存在应用隔离目录" : "完成默认模型设定后即可开始对话") + "</span></div>" +
    '<div class="onb-steps" aria-label="向导步骤">';
  for (let i = 1; i <= 3; i++) {
    const state = i < s ? "is-done" : i === s ? "is-current" : "";
    const cur = i === s ? ' aria-current="step"' : "";
    out += '<div class="onb-step ' + state + '"' + cur + ">" +
      '<span class="onb-step-num">' + (i < s ? "✓" : i) + "</span>" +
      '<span class="onb-step-label">' + esc(narrow ? short[i - 1] : names[i - 1]) + "</span></div>";
    if (i < 3) out += '<div class="onb-step-line' + (i < s ? " is-done" : "") + '"></div>';
  }
  return out + "</div></div>";
}
function headerHtml() {
  let title = "欢迎使用 OmpBuddy", sub = "先接入一个模型服务商，即可开始对话。", badge = "";
  let showBack = S.step > 1;
  if (S.screen === "S-02") { title = "接入 " + provOf(S.providerId).name; sub = "填入凭据后测试连接，无需手动配置环境变量。"; }
  if (S.screen === "S-03") { title = "登录 " + provOf(S.providerId).name; sub = "在应用内完成授权，凭据仅保存在应用隔离目录。"; }
  if (S.screen === "S-04") { title = "应用内终端登录"; sub = "隔离 PTY 会话仅在受限登录时使用，不会调用本机终端。"; }
  if (S.screen === "S-05") { title = "本地引擎 · Ollama"; sub = "自动发现本机已运行的模型，无需填写 API Key。"; }
  if (S.screen === "S-06") { title = "自定义网关"; sub = "使用公司或自建 OpenAI 兼容服务，统一在设置页配置。"; }
  if (S.screen === "S-07") { title = "设定默认模型"; sub = "选择对话默认使用的模型角色，完成后即可开始使用。"; }
  if (S.screen === "S-08" && (S.variant === "skip-menu")) title = "稍后设置与跳过语义";
  if (S.variant === "configured" && S.screen === "S-01") badge = tag("已接入服务商", "ok");
  if (S.variant === "catalog-error" && S.screen === "S-01") badge = tag("静态回退目录", "warn");
  return '<div class="onb-head"><div class="onb-head-main"><span class="onb-head-logo">' + logo() + "</span>" +
    '<div class="onb-head-text"><div class="onb-title-row">' +
    (showBack ? '<button type="button" class="onb-back" data-action="prev-step" aria-label="返回上一步">' + ic("arrow-left", 12) + "上一步</button>" : "") +
    '<h2 class="onb-title" id="onb-title" tabindex="-1">' + esc(title) + "</h2>" + badge + "</div>" +
    '<p class="onb-subtitle">' + esc(sub) + "</p></div></div>" +
    '<div class="onb-head-actions">' +
    '<button type="button" class="mdl-icon-btn" data-action="later" aria-label="关闭设置向导（稍后设置）" title="稍后设置（Escape）">' + ic("x", 15) + "</button></div></div>";
}
function renderOnboardingCard() {
  let body = "", foot = "";
  switch (S.screen) {
    case "S-01": body = bodyS01(); foot = footS01(); break;
    case "S-02": body = bodyS02(); foot = footS02(); break;
    case "S-03": body = bodyS03(); foot = footS03(); break;
    case "S-04": body = bodyS04(); foot = footS04(); break;
    case "S-05": body = bodyS05(); foot = footS05(); break;
    case "S-06": body = bodyS06(); foot = footS06(); break;
    case "S-07": body = bodyS07(); foot = footS07(); break;
    case "S-08": body = bodyS08(); foot = footS08(); break;
  }
  return '<section class="onb-card" role="dialog" aria-modal="false" aria-labelledby="onb-title">' +
    headerHtml() + stepperHtml() +
    '<div class="onb-body">' + body + "</div>" +
    '<div class="onb-foot">' + foot + "</div></section>";
}
function footerSkipButtons() {
  return '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="later">稍后设置</button>' +
    '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="skip-all">暂不设置，不再提示</button>';
}

/* ============ 4.3 S-01 ============ */
function bodyS01() {
  let html = "";
  if (S.catalogStatus === "error") {
    html += banner("warn", "服务商目录读取失败", "已切换为静态回退目录，可继续选择常用内置服务商；目录异常不会阻塞其他步骤。",
      '<button type="button" class="onb-banner-btn" data-action="retry-catalog">' + ic("refresh", 12) + "重试</button>", "alert-triangle");
  }
  if (S.catalogStatus === "loading") {
    html += '<div class="onb-sec-title"><span>推荐接入</span><span>正在读取服务商目录…</span></div>' +
      '<div class="onb-grid">' + [1, 2, 3].map(() => '<div class="onb-prov-card"><div class="onb-row"><div class="onb-skeleton" style="width:36px;height:36px"></div><div class="onb-skeleton" style="width:54px;height:14px"></div></div><div class="onb-skeleton" style="width:72%;height:12px"></div></div>').join("") + "</div>" +
      '<div class="onb-list">' + [1, 2, 3, 4].map(() => '<div class="onb-skel-row"><div class="onb-skeleton" style="width:28px;height:28px"></div><div class="onb-skeleton" style="height:13px;flex:1"></div></div>').join("") + "</div>" +
      '<p class="mdl-hint">目录加载期间仍可点击右上角关闭或按 Escape 稍后设置。</p>';
    return html;
  }
  if (S.variant === "configured" && S.connectedProvider) {
    html += banner("ok", "已接入服务商", "检测到已配置 " + esc(provOf(S.connectedProvider).name) + " 的凭据，本步骤已自动折叠；可直接使用现有接入，或点击下方更换服务商。",
      tag("已配置", "ok"), "check-circle");
  }
  html += '<div class="onb-search-wrap">' + ic("search", 15) +
    '<input type="search" class="mdl-input onb-search" data-input="providerSearch" data-focus="providerSearch" value="' + esc(S.providerSearch) + '" placeholder="搜索服务商、环境变量名或中文名…" aria-label="搜索服务商">' +
    (S.providerSearch ? '<button type="button" class="onb-search-clear" data-action="clear-provider-search" aria-label="清空搜索">' + ic("x", 12) + "</button>" : "") + "</div>";

  const q = S.providerSearch.trim().toLowerCase();
  const match = (p) => !q || (p.name + " " + p.id + " " + p.env + " " + p.kw).toLowerCase().indexOf(q) >= 0;
  const recList = PROVIDERS.filter((p) => p.recommended && match(p));
  const restList = PROVIDERS.filter((p) => !p.recommended && p.kind !== "local" && match(p));
  const localMatch = match(PROVIDERS.find((p) => p.id === "ollama"));
  const gwMatch = match(GATEWAY);

  if (S.catalogStatus === "error" && !q) {
    const fb = ["deepseek", "openai", "anthropic", "google", "openrouter"].map((id) => PROVIDERS.find((p) => p.id === id));
    html += '<div class="onb-sec-title"><span>推荐接入（静态回退目录）</span>' + tag("5 个内置服务商", "muted") + "</div>";
    html += '<div class="onb-grid">' + fb.map(providerCard).join("") + "</div>";
  } else {
    if (recList.length) {
      html += '<div class="onb-sec-title"><span>推荐接入</span><span>按常用程度排序</span></div>' +
        '<div class="onb-grid">' + recList.map(providerCard).join("") + "</div>";
    }
    if (restList.length || localMatch || gwMatch) {
      html += '<div class="onb-sec-title"><button type="button" class="mdl-link-btn" data-action="toggle-catalog">' +
        (S.catalogExpanded ? "▾" : "▸") + " 全部服务商与接入方式</button><span>内置服务商 · 本地引擎 · 其它</span></div>";
      if (S.catalogExpanded) {
        html += '<div class="onb-list">';
        if (localMatch) html += providerRow(PROVIDERS.find((p) => p.id === "ollama"), "检测状态 · 自动发现");
        restList.forEach((p) => { html += providerRow(p, "内置服务商 · " + p.env); });
        html += "</div>";
      }
    }
  }
  if (!recList.length && !restList.length && !localMatch && !gwMatch) {
    html += '<div class="mdl-empty">没有找到与「' + esc(S.providerSearch) + '」匹配的服务商。<br>可尝试输入 <code>deepseek</code>、<code>DEEPSEEK_API_KEY</code> 或 <code>本地</code>。</div>';
  }
  if (gwMatch) {
    html += '<div class="onb-other-row"><div class="onb-row">' + avatar(GATEWAY, true) +
      '<div><div class="onb-strong">其它方式 · 自定义网关</div><div class="mdl-hint-sm">公司 OpenAI 兼容网关或自建服务，前往设置页配置</div></div></div>' +
      '<button type="button" class="mdl-btn mdl-btn-outline" data-action="choose-gateway">' + ic("arrow-right", 13) + "前往</button></div>";
  }
  return html;
}
function providerCard(p) {
  const sel = S.providerId === p.id;
  const cfg = S.variant === "configured" && S.connectedProvider === p.id;
  return '<button type="button" class="onb-prov-card' + (sel ? " is-selected" : "") + '" data-action="choose-provider" data-id="' + p.id + '">' +
    '<div class="onb-prov-card-top">' + avatar(p) + (cfg ? tag("已配置", "ok") : sel ? tag("已选择", "accent") : "") + "</div>" +
    '<div class="onb-prov-text"><div class="onb-prov-name">' + esc(p.name) + "</div>" +
    '<div class="onb-prov-meta">' + esc(p.modes) + " · " + (p.env ? "环境变量 " + esc(p.env) : "自动发现") + "</div></div></button>";
}
function providerRow(p, sub) {
  const sel = S.providerId === p.id;
  return '<button type="button" class="onb-list-row' + (sel ? " is-selected" : "") + '" data-action="choose-provider" data-id="' + p.id + '">' +
    avatar(p, true) +
    '<div class="onb-list-row-main"><div class="onb-list-row-title">' + esc(p.name) +
    (p.kind === "local" ? tag("本地引擎", "accent") : tag("内置服务商", "muted")) + "</div>" +
    '<div class="onb-list-row-sub">' + esc(sub) + "</div></div>" +
    (p.kind === "local" ? '<span class="mdl-dot is-ok" title="已检测到运行中的 Ollama"></span>' : "") +
    ic("chevron-right", 13) + "</button>";
}
function footS01() {
  const configured = S.variant === "configured" && S.connectedProvider && !S.providerId;
  const canNext = Boolean(S.providerId) || configured;
  const label = configured ? "设定默认模型" : "下一步";
  return '<div class="onb-foot-left">' + footerSkipButtons() + "</div>" +
    '<div class="onb-foot-right"><span class="onb-foot-note">' + (S.providerId ? "已选 " + esc(provOf(S.providerId).name) : "请选择接入方式") + "</span>" +
    '<button type="button" class="mdl-btn mdl-btn-primary" data-action="s01-next"' + (canNext ? "" : " disabled") + ">" + label + " " + ic("arrow-right", 13) + "</button></div>";
}

/* ============ 4.4 S-02 ============ */
function keyValid() { return /^[\x21-\x7E]+$/.test(S.key.trim()); }
function bodyS02() {
  const p = provOf(S.providerId);
  let html = "";
  html += '<div class="onb-form-label"><span>填入 API Key</span>' + tag("凭据默认掩码", "muted") + "</div>" +
    '<p class="onb-copy">保存时将写入环境变量 <code>' + esc(p.env || "PROVIDER_API_KEY") + '</code>，无需手动配置环境变量；凭据仅保存在 OmpBuddy 的应用隔离目录。</p>' +
    '<div class="onb-key-row"><div class="onb-key-wrap">' +
    '<input class="mdl-input mono" type="' + (S.keyReveal ? "text" : "password") + '" data-input="key" data-focus="key" value="' + esc(S.key) + '" placeholder="粘贴你的 API Key" autocomplete="off" spellcheck="false" aria-label="API Key">' +
    '<button type="button" class="onb-eye" data-action="toggle-key" aria-label="' + (S.keyReveal ? "隐藏 API Key" : "显示 API Key 10 秒") + '" title="' + (S.keyReveal ? "隐藏" : "显示 10 秒后自动隐藏") + '">' + ic(S.keyReveal ? "eye-off" : "eye", 15) + "</button></div>" +
    '<button type="button" class="mdl-btn mdl-btn-outline" data-action="test-key"' + (keyValid() && S.testStatus !== "testing" ? "" : " disabled") + ">" +
    (S.testStatus === "testing" ? '<span class="spin">' + ic("loader", 14) + "</span> 测试中…" : ic("sparkle", 14) + " 测试连接") + "</button></div>" +
    '<p class="mdl-hint">测试连接由 OmpBuddy 发起，会同时自动发现可用模型；未通过测试前不会写入任何配置。</p>';

  if (S.envOverride) {
    html += banner("warn", "系统中已存在同名环境变量 " + p.env, "保存后将<strong>覆盖</strong>系统同名值，仅作用于 OmpBuddy 的内核配置；你原有的系统环境变量不会被删除。", tag("覆盖提示", "warn"), "alert-triangle");
  }
  if (S.testStatus === "testing") {
    html += banner("info", "正在连接 " + esc(p.name) + "…", "验证凭据并自动发现可用模型，请稍候。", '<span class="spin">' + ic("loader", 14) + "</span>", "loader");
  } else if (S.testStatus === "ok") {
    html += resultCard("ok", "测试成功：已自动发现 " + modelsOf(p.id).length + " 个模型",
      '<div class="onb-models-chips">' + modelsOf(p.id).map((m) => tag(m.id, "is-mono", true)).join("") + "</div>" +
      '<p class="mdl-hint-sm">凭据尚未写入，点击「保存并继续」后将保存 ' + esc(p.env) + " 并进入默认模型设定。</p>");
  } else if (S.testStatus === "fail") {
    html += resultCard("err", "鉴权失败（HTTP 401）",
      "请检查 API Key 是否正确、是否已启用，或账户额度是否充足。输入内容已保留，凭据未写入配置。" +
      '<pre>POST /models · 401 Unauthorized · Authorization: Bearer ••••（已脱敏）</pre>',
      '<button type="button" class="onb-btn-sm" data-action="test-key">' + ic("refresh", 12) + "重新测试</button>" +
      '<button type="button" class="onb-btn-sm" data-action="open-settings" data-section="providers">打开设置排查</button>');
  }
  if (p.oauth) {
    html += '<div class="onb-row"><span class="mdl-hint-sm">也可以直接使用订阅账号登录</span>' +
      '<button type="button" class="mdl-link-btn" data-action="switch-oauth">改用登录方式 →</button><span class="onb-spacer"></span></div>';
  }
  return html;
}
function footS02() {
  const ok = S.testStatus === "ok";
  return '<div class="onb-foot-left"><button type="button" class="mdl-btn mdl-btn-ghost" data-action="prev-step">上一步</button>' +
    (S.testStatus === "fail" ? '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="open-settings" data-section="providers">打开设置排查</button>' : "") + "</div>" +
    '<div class="onb-foot-right"><span class="onb-foot-note">' + (ok ? "测试已通过，可以保存" : "请先通过连接测试") + "</span>" +
    '<button type="button" class="mdl-btn mdl-btn-primary" data-action="save-key"' + (ok ? "" : " disabled") + ">保存并继续 " + ic("arrow-right", 13) + "</button></div>";
}

/* ============ 4.5 S-03 ============ */
function bodyS03() {
  const st = S.oauth.status;
  let html = '<div class="onb-method-tabs" role="tablist" aria-label="登录方式">' +
    '<button type="button" class="onb-method-tab is-on" role="tab" aria-selected="true">应用内登录</button>' +
    '<button type="button" class="onb-method-tab" role="tab" aria-selected="false" data-action="switch-key">改用 API Key</button></div>';
  if (st === "waiting") {
    html += '<p class="onb-copy">请在应用内打开授权页完成确认，再将授权码粘贴到下方。授权码仅用于本次登录，不会写入配置文件。</p>' +
      '<div class="onb-code-box">' + ic("link", 14) + "<span>console.anthropic.com/oauth/authorize?client_id=ompbuddy&amp;state=••••</span>" +
      '<button type="button" class="onb-btn-sm" data-action="copy-auth">' + ic("copy", 12) + "复制链接</button></div>" +
      '<div class="onb-row"><button type="button" class="mdl-btn mdl-btn-outline" data-action="open-auth-page">' + ic("external", 13) + "打开授权页 ↗</button>" +
      tag("有效期 10 分钟", "muted") + "</div>" +
      '<div class="onb-form-label"><span>授权码</span></div>' +
      '<input class="mdl-input mono" data-input="oauth.code" data-focus="oauth.code" value="' + esc(S.oauth.code) + '" placeholder="粘贴浏览器显示的授权码" aria-label="授权码">' +
      '<p class="mdl-hint">输入授权码后点击「继续验证」；若当前服务商需要额外交互，可切换至应用内隔离终端。</p>';
  } else if (st === "risk") {
    html += banner("warn", "登录前请确认以下风险", "复用应用内登录浮层的风险确认说明，确认后才会发起授权。", "", "shield");
    html += '<div class="onb-risk-text" tabindex="0">此登录方式会在 OmpBuddy 应用内启动受限的授权会话，并将订阅凭据保存在应用隔离目录中（不会写入你电脑上的全局配置）。' +
      '请勿在共享设备上完成登录；授权完成后可随时在「设置 › 模型与密钥」中退出登录并清除本机凭据。' +
      '若当前服务商拒绝应用内授权，向导会提供应用内隔离终端登录或改用 API Key，绝不要求你在系统终端执行任何命令。</div>' +
      '<div class="onb-form-label"><span>确认风险</span>' + tag("输入 yes 继续", "warn") + "</div>" +
      '<input class="mdl-input mono" data-input="oauth.riskYes" data-focus="oauth.riskYes" value="' + esc(S.oauth.riskYes) + '" placeholder="输入 yes 表示已了解上述风险" aria-label="输入 yes 确认风险">';
  } else if (st === "success") {
    html += resultCard("ok", "已登录 Anthropic 订阅账号",
      '<div class="onb-row"><span class="onb-avatar is-sm">AN</span><div><div class="onb-strong">' + esc(S.oauth.account) + "</div>" +
      '<div class="mdl-hint-sm">凭据已加密保存在应用隔离目录 · 自动发现 ' + modelsOf("anthropic").length + " 个模型</div></div></div>") +
      banner("ok", "接入完成", "可直接进入下一步设定默认模型，或返回更换其它服务商。", "", "check-circle");
  } else if (st === "restricted") {
    html += banner("warn", "该服务商需要额外交互才能登录",
      "当前授权方式在应用内受限。你可以在 OmpBuddy <strong>应用内安全终端</strong>完成登录，或改用 API Key；无论选择哪种方式，都不需要打开本机终端。", "", "alert-triangle") +
      '<div class="onb-guide-steps">' +
      '<div class="onb-guide-step"><span class="onb-guide-num">1</span><div class="onb-guide-body"><strong>在应用内隔离终端完成授权</strong>会话由 OmpBuddy 托管并隔离，登录凭据仅写入应用目录。</div></div>' +
      '<div class="onb-guide-step"><span class="onb-guide-num">2</span><div class="onb-guide-body"><strong>改用 API Key 快捷接入</strong>只需粘贴 Key、测试连接并保存，不依赖订阅登录。</div></div></div>';
  } else if (st === "kernel-off") {
    html += resultCard("err", "无法启动对话内核，请重试或稍后设置",
      "登录需要按需启动应用内对话内核，当前内核未就绪。展示首启卡片本身不会强制拉起内核；你可以重试登录，或改用 API Key 接入。",
      '<button type="button" class="onb-btn-sm" data-action="retry-kernel">' + ic("refresh", 12) + "重试</button>" +
      '<button type="button" class="onb-btn-sm" data-action="switch-key">改用 API Key</button>');
  }
  return html;
}
function footS03() {
  const st = S.oauth.status;
  let primary = "";
  if (st === "waiting") primary = '<button type="button" class="mdl-btn mdl-btn-primary" data-action="oauth-code-submit"' + (S.oauth.code.trim() ? "" : " disabled") + ">继续验证 " + ic("arrow-right", 13) + "</button>";
  if (st === "risk") primary = '<button type="button" class="mdl-btn mdl-btn-primary" data-action="oauth-risk-submit"' + (S.oauth.riskYes.trim().toLowerCase() === "yes" ? "" : " disabled") + ">确认并继续 " + ic("arrow-right", 13) + "</button>";
  if (st === "success") primary = '<button type="button" class="mdl-btn mdl-btn-primary" data-action="goto-models">设定默认模型 ' + ic("arrow-right", 13) + "</button>";
  if (st === "restricted") primary = '<button type="button" class="mdl-btn mdl-btn-primary" data-action="start-pty">' + ic("terminal", 13) + "在应用内终端登录</button>";
  if (st === "kernel-off") primary = '<button type="button" class="mdl-btn mdl-btn-primary" data-action="retry-kernel">' + ic("refresh", 13) + "重试</button>";
  return '<div class="onb-foot-left"><button type="button" class="mdl-btn mdl-btn-ghost" data-action="prev-step">上一步</button>' +
    '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="switch-key">改用 API Key</button>' +
    '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="later">稍后设置</button></div>' +
    '<div class="onb-foot-right">' + primary + "</div>";
}

/* ============ 4.6 S-04 ============ */
function bodyS04() {
  const fail = S.pty.status === "exit-fail";
  const out = fail
    ? "正在启动应用内隔离登录会话…\n服务商：Anthropic（订阅账号）\n授权页已打开，等待浏览器确认…\n授权未完成：会话超时，已安全退出。\n[退出码 1] 未写入任何凭据。"
    : "正在启动应用内隔离登录会话…\n服务商：Anthropic（订阅账号）\n隔离目录：<userData>/omp/auth · 仅对 OmpBuddy 生效\n请选择登录方式：1. 浏览器授权  2. 授权码\n> 1\n已打开授权页，请在浏览器中完成确认…\n等待授权结果…";
  let html = banner("info", "应用内隔离终端", "这是 OmpBuddy 内置的安全登录会话，不会调用本机终端；登录凭据仅写入应用隔离目录。", "", "shield") +
    '<div class="onb-term"><div class="onb-term-head">' + ic("terminal", 14) + "<strong>应用内安全终端 · 隔离会话</strong>" +
    tag("仅用于本次授权", "muted") + '<span class="onb-spacer"></span>' +
    '<button type="button" data-action="later">结束会话</button></div>' +
    '<pre class="onb-term-out">' + esc(out) + "</pre>";
  if (!fail) {
    html += '<div class="onb-term-in"><span class="onb-term-prompt">&gt;</span>' +
      '<input data-input="pty.input" data-focus="pty.input" value="' + esc(S.pty.input) + '" placeholder="如需要，可在此输入授权码" aria-label="应用内终端输入">' +
      '<button type="button" data-action="pty-send">发送</button></div>';
  }
  html += "</div>";
  if (fail) {
    html += resultCard("err", "应用内登录未完成（退出码 1）",
      "授权超时或未完成确认。隔离会话已安全退出，未写入任何凭据或默认模型；可重新登录或改用 API Key。",
      '<button type="button" class="onb-btn-sm" data-action="restart-pty">' + ic("refresh", 12) + "重新登录</button>" +
      '<button type="button" class="onb-btn-sm" data-action="switch-key">改用 API Key</button>' +
      '<button type="button" class="onb-btn-sm" data-action="open-settings" data-section="providers">打开设置排查</button>');
  }
  return html;
}
function footS04() {
  return '<div class="onb-foot-left"><button type="button" class="mdl-btn mdl-btn-ghost" data-action="prev-step">上一步</button>' +
    '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="switch-key">改用 API Key</button></div>' +
    '<div class="onb-foot-right">' + (S.pty.status === "exit-fail"
      ? '<button type="button" class="mdl-btn mdl-btn-primary" data-action="restart-pty">重新登录</button>'
      : '<button type="button" class="mdl-btn mdl-btn-primary" data-action="pty-complete">完成授权并继续 ' + ic("arrow-right", 13) + "</button>") + "</div>";
}

/* ============ 4.7 S-05 ============ */
function bodyS05() {
  const st = S.ollama.status;
  let html = banner("info", "本地引擎 · 零配置", "OmpBuddy 会自动发现本机已运行的模型，无需填写 API Key 或环境变量。", "", "server");
  if (st === "available") {
    html += '<div class="onb-row"><span class="mdl-dot is-ok"></span><span class="onb-strong">已运行 · 自动发现 ' + modelsOf("ollama").length + " 个模型</span>" +
      '<span class="onb-spacer"></span>' + tag("来源：自动发现", "accent") + "</div>" +
      '<div class="onb-model-list">' + modelsOf("ollama").map((m) => modelRow(m, "ollama", S.ollama.selected === m.id)).join("") + "</div>" +
      '<button type="button" class="mdl-link-btn" data-action="detect-ollama" style="align-self:flex-start">' + ic("refresh", 12) + " 重新检测本地引擎</button>";
  } else if (st === "stopped") {
    html += '<div class="onb-row"><span class="mdl-dot is-muted"></span><span class="onb-strong">未检测到运行中的 Ollama</span></div>' +
      '<div class="onb-guide-steps">' +
      '<div class="onb-guide-step"><span class="onb-guide-num">1</span><div class="onb-guide-body"><strong>安装并启动 Ollama</strong>启动后保持后台运行，OmpBuddy 会自动发现，无需重启应用。<button type="button" class="mdl-link-btn" data-action="stub" data-label="已打开 Ollama 安装说明">查看安装说明 ↗</button></div></div>' +
      '<div class="onb-guide-step"><span class="onb-guide-num">2</span><div class="onb-guide-body"><strong>拉取一个模型</strong><div class="onb-code-box" style="margin-top:6px"><span>ollama pull qwen3-coder</span><button type="button" class="onb-btn-sm" data-action="copy-pull">' + ic("copy", 12) + "复制</button></div></div></div>" +
      '<div class="onb-guide-step"><span class="onb-guide-num">3</span><div class="onb-guide-body"><strong>点击「重试检测」</strong>检测到模型后即可直接选为默认模型。</div></div></div>';
  } else {
    html += resultCard("warn", "无法检测本地引擎",
      "当前环境不允许访问本地引擎端口，或检测服务暂时不可用。可改用内置服务商的 API Key / 登录，或配置自定义网关继续。",
      '<button type="button" class="onb-btn-sm" data-action="goto-s01">改用云端服务商</button>' +
      '<button type="button" class="onb-btn-sm" data-action="goto-gateway">前往自定义网关</button>' +
      '<button type="button" class="onb-btn-sm" data-action="detect-ollama">' + ic("refresh", 12) + "重试检测</button>");
  }
  return html;
}
function footS05() {
  const st = S.ollama.status;
  let primary = "";
  if (st === "available") primary = '<button type="button" class="mdl-btn mdl-btn-primary" data-action="ollama-continue"' + (S.ollama.selected ? "" : " disabled") + ">选为默认并继续 " + ic("arrow-right", 13) + "</button>";
  if (st === "stopped") primary = '<button type="button" class="mdl-btn mdl-btn-primary" data-action="detect-ollama">' + ic("refresh", 13) + "重试检测</button>";
  return '<div class="onb-foot-left"><button type="button" class="mdl-btn mdl-btn-ghost" data-action="prev-step">上一步</button>' +
    '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="later">稍后设置</button></div>' +
    '<div class="onb-foot-right">' + primary + "</div>";
}

/* ============ 4.8 S-06 ============ */
function bodyS06() {
  return '<div class="onb-set-card">' +
    '<div class="onb-row">' + avatar(GATEWAY) + '<div><div class="onb-set-card-title">接入公司或自建 OpenAI 兼容网关</div>' +
    '<div class="mdl-hint-sm">向导不复制自定义服务商表单，统一复用「设置 › 模型与密钥 › 服务商」的既有配置与校验管线。</div></div></div>' +
    '<div class="onb-guide-steps">' +
    '<div class="onb-guide-step"><span class="onb-guide-num">1</span><div class="onb-guide-body"><strong>填写 Base URL 与服务 ID</strong>支持 OpenAI 兼容协议，自定义服务商可与内置服务商并存。</div></div>' +
    '<div class="onb-guide-step"><span class="onb-guide-num">2</span><div class="onb-guide-body"><strong>配置凭据或环境变量</strong>可使用 API Key 或引用已有环境变量，密钥输入默认掩码。</div></div>' +
    '<div class="onb-guide-step"><span class="onb-guide-num">3</span><div class="onb-guide-body"><strong>测试连接并回到向导</strong>配置保存后，继续在本向导选定默认模型即可完成首启。</div></div></div>' +
    '<div class="onb-row"><button type="button" class="mdl-btn mdl-btn-primary" data-action="goto-gateway-settings">' + ic("external", 13) + "前往自定义服务商设置</button>" +
    '<button type="button" class="mdl-btn mdl-btn-outline" data-action="goto-s01">返回选择接入方式</button></div>' +
    "</div>" +
    '<p class="mdl-hint">打开设置弹窗时，首启卡片会按 R-02 自动隐藏；关闭设置后若仍未完成则恢复当前步骤。</p>';
}
function footS06() {
  return '<div class="onb-foot-left"><button type="button" class="mdl-btn mdl-btn-ghost" data-action="prev-step">上一步</button>' +
    '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="later">稍后设置</button></div>' +
    '<div class="onb-foot-right"><button type="button" class="mdl-btn mdl-btn-primary" data-action="goto-gateway-settings">前往自定义服务商设置 ' + ic("arrow-right", 13) + "</button></div>";
}

/* ============ 4.9 S-07 ============ */
function modelRow(m, pid, selected) {
  return '<button type="button" class="onb-model-row' + (selected ? " is-selected" : "") + '" data-action="select-model" data-id="' + esc(m.id) + '">' +
    '<span class="onb-radio" aria-hidden="true"></span>' +
    '<div class="onb-model-main"><div class="onb-model-id">' + esc(m.id) + "</div>" +
    '<div class="onb-model-sub"><span>' + esc(provOf(pid).name) + "</span><span>·</span><span>" + esc(m.desc) + "</span><span>·</span><span>上下文 " + esc(m.ctx) + "</span></div></div>" +
    '<div class="onb-caps">' + m.caps.map((c) => tag(c, c === "推理" ? "accent" : "muted")).join("") + "</div></button>";
}
function bodyS07() {
  if (S.saveStatus === "done") {
    const p = provOf(S.connectedProvider || "deepseek");
    return '<div class="onb-done"><span class="onb-done-icon">' + ic("check-circle", 24) + "</span>" +
      '<div class="onb-done-title">已接入 ' + esc(p.name) + " · 默认模型 " + esc(S.defaultModel) + "</div>" +
      '<div class="onb-done-sub">默认模型角色 <code>default</code> 已生效，新会话将直接使用该模型。点击「开始使用」写入首启完成标记并关闭卡片；已有配置不会被覆写。</div>' +
      '<div class="onb-done-line">' + tag("已接入 " + p.name, "ok") + tag("默认模型 " + S.defaultModel, "accent", true) + "</div>" +
      '<div class="onb-state-box"><span>setup-state.json</span><code>completedVersion: ' + S.setup.completedVersion + "</code><code>skippedVersion: " + (S.setup.skippedVersion || "未写入") + "</code><code>forced: " + S.setup.forced + "</code></div>" +
      '<div class="onb-row" style="margin-top:6px"><button type="button" class="mdl-link-btn" data-action="reopen-menu-inline">从设置菜单重新运行向导</button></div></div>';
  }
  if (S.noModels) {
    return resultCard("warn", "暂无可用模型",
      "当前服务商下没有可选择的模型。请返回步骤 1 更换接入方式，或检查凭据是否已完成测试连接。未选择模型时无法点「开始使用」。",
      '<button type="button" class="onb-btn-sm" data-action="goto-s01">' + ic("arrow-left", 12) + "返回接入服务商</button>");
  }
  const pid = S.connectedProvider || "deepseek";
  const p = provOf(pid);
  let html = banner("ok", "已接入 " + p.name, "接入凭据已保存，现在为默认模型角色选择对话模型。" + (p.env ? " 环境变量 <code>" + esc(p.env) + "</code> 已写入。" : ""), tag("已配置", "ok"), "check-circle");
  if (S.saveStatus === "saving") {
    html += '<div class="onb-row"><span class="spin">' + ic("loader", 15) + "</span><span class=\"onb-strong\">正在写入默认模型角色 " + esc(S.selectedModel) + "…</span></div>" +
      '<p class="mdl-hint">按 R-07 先调用 setDefaultModel，成功后再写 setup-state.json 的 completedVersion；任一失败都会保留卡片与错误提示。</p>';
  }
  html += '<div class="onb-search-wrap">' + ic("search", 15) +
    '<input type="search" class="mdl-input onb-search" data-input="modelsQuery" data-focus="modelsQuery" value="' + esc(S.modelsQuery) + '" placeholder="搜索模型 ID、服务商或能力…" aria-label="搜索模型">' +
    (S.modelsQuery ? '<button type="button" class="onb-search-clear" data-action="clear-model-search" aria-label="清空搜索">' + ic("x", 12) + "</button>" : "") + "</div>" +
    '<div class="onb-sec-title"><span>可用模型</span><span>' + esc(p.name) + " · " + modelsOf(pid).length + " 个</span></div>";
  const q = S.modelsQuery.trim().toLowerCase();
  const list = modelsOf(pid).filter((m) => !q || (m.id + " " + m.desc + " " + m.caps.join(" ") + " " + p.name).toLowerCase().indexOf(q) >= 0);
  if (!list.length) {
    html += '<div class="mdl-empty">没有找到匹配「' + esc(S.modelsQuery) + '」的模型，请调整搜索词或返回更换服务商。</div>';
  } else {
    html += '<div class="onb-model-list">' + list.map((m) => modelRow(m, pid, S.selectedModel === m.id)).join("") + "</div>";
  }
  return html;
}
function footS07() {
  if (S.saveStatus === "done") {
    return '<div class="onb-foot-left"><button type="button" class="mdl-btn mdl-btn-ghost" data-action="reopen-wizard">重新运行设置向导</button></div>' +
      '<div class="onb-foot-right"><span class="onb-foot-note">完成后可随时从设置中重开</span>' +
      '<button type="button" class="mdl-btn mdl-btn-primary" data-action="finish">开始使用 ' + ic("arrow-right", 13) + "</button></div>";
  }
  return '<div class="onb-foot-left"><button type="button" class="mdl-btn mdl-btn-ghost" data-action="prev-step">上一步</button>' +
    '<button type="button" class="mdl-btn mdl-btn-ghost" data-action="later">稍后设置</button></div>' +
    '<div class="onb-foot-right"><span class="onb-foot-note">' + (S.selectedModel ? "将设为默认模型：" + esc(S.selectedModel) : "请先选择一个可用模型") + "</span>" +
    '<button type="button" class="mdl-btn mdl-btn-primary" data-action="finish"' + (S.selectedModel && S.saveStatus !== "saving" ? "" : " disabled") + ">开始使用 " + ic("arrow-right", 13) + "</button></div>";
}

/* ============ 4.10 S-08 ============ */
function stateReadout() {
  return '<div class="onb-state-box"><span>setup-state.json</span>' +
    '<code>completedVersion: ' + S.setup.completedVersion + "</code>" +
    '<code>skippedVersion: ' + (S.setup.skippedVersion ? S.setup.skippedVersion : "未写入") + "</code>" +
    '<code>forced: ' + S.setup.forced + "</code>" +
    '<code>suppressed: ' + S.setup.suppressed + "</code></div>";
}
function bodyS08() {
  let html = stateReadout();
  html += '<div class="onb-guide-steps">' +
    '<div class="onb-guide-step"><span class="onb-guide-num">1</span><div class="onb-guide-body"><strong>稍后设置（Escape 等价）</strong>仅关闭本次视图，<code>setup-state.json</code> 不写盘，下次启动仍会提示。<button type="button" class="mdl-link-btn" data-action="later">立即执行「稍后设置」</button></div></div>' +
    '<div class="onb-guide-step"><span class="onb-guide-num">2</span><div class="onb-guide-body"><strong>暂不设置，不再提示</strong>写 <code>skippedVersion = 1</code> 并清 forced，绝不写任何 provider / env / 默认模型假配置。<button type="button" class="mdl-link-btn" data-action="skip-all">立即执行「不再提示」</button></div></div>' +
    '<div class="onb-guide-step"><span class="onb-guide-num">3</span><div class="onb-guide-body"><strong>手动重开（forced = true）</strong>设置弹窗「数据」区按钮或标题栏「设置」菜单 ›「设置向导…」，可强制展示且不改动已有配置。<button type="button" class="mdl-link-btn" data-action="reopen-wizard">模拟 setup:reset 重开</button></div></div></div>';
  html += banner("info", "非模态与遮挡规则", "卡片不设遮罩，侧栏与顶栏始终可操作；打开设置弹窗时按 R-02 隐藏卡片，关闭设置后若未完成且未跳过则恢复当前步骤。", "", "info");
  return html;
}
function footS08() {
  return '<div class="onb-foot-left">' + footerSkipButtons() + "</div>" +
    '<div class="onb-foot-right"><button type="button" class="mdl-btn mdl-btn-primary" data-action="s01-next">继续接入方式 ' + ic("arrow-right", 13) + "</button></div>";
}

/* ============ 4.11 settings modal, toasts, spec panel ============ */
function renderSettingsModal() {
  const data = S.settings === "data";
  const nav = [
    ["外观", false], ["通用", false], ["模型与密钥", !data], ["工具与权限", false], ["数据与目录", data], ["关于", false]
  ];
  let body = "";
  if (data) {
    body = '<div class="onb-set-card"><div class="onb-set-card-title">重新运行设置向导</div>' +
      '<p class="onb-copy">调用 <code>ompbuddy:setup:reset</code> 清除 <code>skippedVersion</code> 并置 <code>forced = true</code>，强制展示首启卡片。不会修改 <code>settings.json</code>、<code>models.yml</code> 或 <code>config.yml</code> 中的任何已有配置。</p>' +
      '<div class="onb-row"><button type="button" class="mdl-btn mdl-btn-primary" data-action="reopen-wizard">' + ic("sparkle", 14) + "重新运行设置向导</button>" +
      tag("FR-14 / AC-05 / AC-12", "accent") + "</div></div>" +
      '<div class="onb-set-card"><div class="onb-set-card-title">首启状态文件</div>' +
      '<div class="onb-code-box"><span>&lt;userData&gt;/setup-state.json</span></div>' + stateReadout() +
      '<p class="mdl-hint">原子写入；文件损坏时保留 <code>.corrupt-*</code> 并按默认状态恢复，结合客观可用信号判定是否需要引导。</p></div>';
  } else {
    body = '<div class="onb-set-card"><div class="onb-set-card-title">服务商 · 空白自定义草稿</div>' +
      '<p class="onb-copy">已按 FR-10 预置一个空白自定义服务商草稿。填写 Base URL、凭据并测试连接后，返回首启向导选定默认模型即可。</p>' +
      '<div class="onb-code-box"><span>Base URL：待填写 · 协议：openai-completions · 凭据：未设置</span></div>' +
      '<div class="onb-row"><button type="button" class="mdl-btn mdl-btn-primary" data-action="gateway-configured">' + ic("check", 14) + "模拟保存配置并返回向导</button>" +
      '<button type="button" class="mdl-btn mdl-btn-outline" data-action="goto-models">直接选定默认模型</button></div></div>' +
      '<div class="onb-set-card"><div class="onb-set-card-title">环境变量与默认模型</div>' +
      '<p class="onb-copy">首启卡片与设置页共用既有保存管线，支持校验、备份与回滚；任何凭据输入均默认掩码。</p>' + stateReadout() + "</div>";
  }
  return '<div class="onb-settings" role="dialog" aria-modal="true" aria-label="设置">' +
    '<aside class="onb-set-nav"><div class="onb-set-nav-title">设置</div>' +
    nav.map((x) => '<button type="button" class="onb-set-nav-item' + (x[1] ? " is-active" : "") + '"' +
      (x[1] ? ' aria-current="page"' : ' data-action="set-nav" data-label="' + esc(x[0]) + '"') + ">" + esc(x[0]) + "</button>").join("") +
    "</aside>" +
    '<div class="onb-set-main"><div class="onb-set-head"><span class="onb-set-title">' + (data ? "数据与目录" : "模型与密钥") + "</span>" +
    '<button type="button" class="mdl-icon-btn" data-action="close-settings" aria-label="关闭设置">' + ic("x", 15) + "</button></div>" +
    '<div class="onb-set-body">' + body + "</div>" +
    '<div class="onb-set-foot"><span>设置弹窗打开期间，首启卡片按 R-02 自动隐藏</span><button type="button" class="mdl-btn mdl-btn-ghost" data-action="close-settings">关闭设置</button></div></div></div>';
}
function renderToasts() {
  if (!S.toasts.length) return "";
  return '<div class="onb-toasts" aria-live="polite">' + S.toasts.map((t) => {
    const icon = t.kind === "success" ? "check-circle" : t.kind === "error" ? "x-circle" : t.kind === "warning" ? "alert-triangle" : "info";
    return '<div class="onb-toast is-' + t.kind + '">' + ic(icon, 15) + '<div class="onb-toast-body"><div class="onb-toast-title">' + esc(t.title) + "</div>" +
      (t.msg ? '<div class="onb-toast-msg">' + esc(t.msg) + "</div>" : "") +
      (t.action ? '<button type="button" data-action="' + esc(t.action) + '">' + esc(t.actionLabel || "查看详情") + "</button>" : "") +
      "</div></div>";
  }).join("") + "</div>";
}
function renderSpecPanel() {
  const sp = SPECS[S.screen] || SPECS["S-01"];
  const scr = screenOf(S.screen);
  return '<aside class="spec-panel" aria-label="设计标注"><div class="sp-kicker">Design notes</div>' +
    "<h4>" + esc(S.screen) + " · " + esc(sp.title) + "</h4>" +
    '<div class="sp-desc">' + esc(sp.desc) + "</div>" +
    '<div class="sp-sec"><b>尺寸 / 变体</b>' +
    '<div class="sp-row"><span>模拟窗口</span><span>' + S.width + "×" + (S.width === 1040 ? 700 : 640) + "</span></div>" +
    '<div class="sp-row"><span>当前变体</span><span>' + esc(S.variant) + "</span></div>" +
    sp.rows.map((r) => '<div class="sp-row"><span>' + esc(r[0]) + "</span><span>" + esc(r[1]) + "</span></div>").join("") + "</div>" +
    '<div class="sp-sec"><b>状态 / 交互</b><ul class="sp-list">' + sp.list.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul></div>" +
    '<div class="sp-sec"><b>状态色</b>' +
    '<div class="sp-swatch"><i style="background:var(--wb-success)"></i>成功 --wb-success</div>' +
    '<div class="sp-swatch"><i style="background:var(--wb-warning)"></i>警告 --wb-warning</div>' +
    '<div class="sp-swatch"><i style="background:var(--wb-danger)"></i>危险 --wb-danger</div>' +
    '<div class="sp-swatch"><i style="background:var(--wb-brand-strong)"></i>强调 --wb-brand-strong</div></div>' +
    '<div class="sp-sec"><b>键盘 / 焦点</b>Escape 等价于「稍后设置」；aria-current="step"；role="dialog" + aria-modal="false"；:focus-visible 2px --wb-focus-ring。</div>' +
    '<div class="sp-sec"><b>需求对照</b>' + esc(sp.fr) + "</div>" +
    '<div class="sp-link">完整标注与 AC 对照见 README.md · ' + esc(scr.ac) + "</div></aside>";
}

/* ============ 5. flow helpers & toast ============ */
function pushToast(kind, title, msg, action) {
  const id = ++S.toastSeq;
  S.toasts.push({ id: id, kind: kind, title: title, msg: msg || "", action: action || "" });
  if (S.toasts.length > 3) S.toasts.shift();
  setTimeout(function () {
    S.toasts = S.toasts.filter((t) => t.id !== id);
    render(false);
  }, 4800);
}
function syncUrl() {
  try {
    const q = "?s=" + encodeURIComponent(S.screen) + "&v=" + encodeURIComponent(S.variant) +
      "&mode=" + S.mode + "&w=" + S.width + (S.notes ? "&notes=1" : "");
    history.replaceState(null, "", q);
  } catch (e) {}
}
function render(restoreFocus) {
  document.documentElement.setAttribute("data-mode", S.mode);
  const app = document.getElementById("app");
  let sel = null, start = null, end = null;
  if (restoreFocus && S.focusKey) {
    sel = document.querySelector('[data-focus="' + S.focusKey + '"]');
    if (sel) {
      start = typeof sel.selectionStart === "number" ? sel.selectionStart : null;
      end = typeof sel.selectionEnd === "number" ? sel.selectionEnd : null;
    }
  }
  app.innerHTML = renderToolbar() + renderStage();
  syncUrl();
  if (restoreFocus) {
    if (sel) {
      const fresh = document.querySelector('[data-focus="' + S.focusKey + '"]');
      if (fresh) {
        fresh.focus();
        if (start != null && typeof fresh.setSelectionRange === "function") {
          try { fresh.setSelectionRange(start, end); } catch (e) {}
        }
      }
    } else if (S.cardOpen && !S.settings && S.focusKey === "card") {
      const title = document.getElementById("onb-title");
      if (title) title.focus();
    }
  }
}
function goScreen(screen, variant) {
  setScreen(screen, variant);
  S.focusKey = "card";
  render(true);
}
function chooseProvider(id) {
  S.providerId = id;
  S.connectedProvider = "";
  const p = provOf(id);
  if (p.kind === "local") {
    S.method = "local"; S.ollama.status = "available"; S.ollama.selected = "qwen3-coder:30b";
    goScreen("S-05", "available");
  } else if (p.kind === "gateway") {
    S.method = "gateway";
    goScreen("S-06", "guide");
  } else if (p.oauth) {
    S.method = "oauth"; S.oauth.status = "waiting"; S.oauth.code = ""; S.oauth.riskYes = "";
    goScreen("S-03", "waiting");
  } else {
    S.method = "key"; S.key = ""; S.keyReveal = false; S.testStatus = "idle"; S.envOverride = false;
    goScreen("S-02", "empty");
  }
}
function prevStep() {
  if (S.step === 3) {
    S.step = 2; S.saveStatus = "idle";
    if (S.method === "key") goScreen("S-02", S.testStatus || "empty");
    else if (S.method === "oauth") goScreen("S-03", S.oauth.status);
    else if (S.method === "pty") goScreen("S-04", S.pty.status);
    else if (S.method === "local") goScreen("S-05", S.ollama.status);
    else goScreen("S-06", "guide");
  } else {
    S.step = 1; S.providerId = "";
    goScreen("S-01", S.catalogStatus === "error" ? "catalog-error" : "fresh");
  }
}
function toggleKeyReveal() {
  S.keyReveal = !S.keyReveal;
  if (S.keyReveal) {
    clearTimeout(S.revealTimer);
    S.revealTimer = setTimeout(function () { S.keyReveal = false; render(false); }, 10000);
  }
  render(true);
}
function testKey(forceFail) {
  if (!keyValid()) return;
  S.testStatus = "testing";
  render(false);
  clearTimer();
  S.timer = setTimeout(function () {
    S.timer = null;
    const fail = forceFail === true || S.key.trim().indexOf("bad") === 0 || S.key.trim().indexOf("invalid") === 0;
    S.testStatus = fail ? "fail" : "ok";
    setScreen("S-02", fail ? "test-fail" : S.envOverride ? "env-override" : "test-ok");
    pushToast(fail ? "error" : "success", fail ? "连接测试未通过" : "连接测试成功",
      fail ? "鉴权失败，请检查 Key；输入内容已保留，凭据未写入配置。" : "已自动发现 " + modelsOf(S.providerId || "deepseek").length + " 个可用模型。");
    render(false);
  }, 1100);
}
function saveKey() {
  if (S.testStatus !== "ok") return;
  S.connectedProvider = S.providerId || "deepseek";
  S.step = 3; S.selectedModel = modelsOf(S.connectedProvider)[0].id; S.noModels = false; S.saveStatus = "idle"; S.modelsQuery = "";
  pushToast("success", "凭据已保存", "已写入 " + provOf(S.connectedProvider).env + "，现在选择默认模型。");
  goScreen("S-07", "list");
}
function gotoModels() {
  S.step = 3; S.saveStatus = "idle"; S.noModels = false;
  S.connectedProvider = S.connectedProvider || S.providerId || "deepseek";
  S.selectedModel = modelsOf(S.connectedProvider)[0].id;
  goScreen("S-07", "list");
}
function finishWizard() {
  if (!S.selectedModel) return;
  S.saveStatus = "saving";
  setScreen("S-07", "saving");
  render(false);
  clearTimer();
  S.timer = setTimeout(function () {
    S.timer = null;
    S.defaultModel = S.selectedModel;
    S.setup.completedVersion = 1;
    S.setup.forced = false;
    S.cardOpen = false;
    S.saveStatus = "done";
    setScreen("S-07", "done");
    pushToast("success", "默认模型已生效", "已接入 " + provOf(S.connectedProvider || "deepseek").name + " · " + S.defaultModel + "；首启完成标记已写入。", "reopen-wizard");
    render(false);
  }, 800);
}
function skipLater() {
  S.cardOpen = false;
  S.menuOpen = false;
  pushToast("info", "已稍后设置", "本次不写任何配置或标记，下次启动仍会提示；可随时从设置中重新打开。", "reopen-wizard");
  render(false);
}
function skipForever() {
  S.cardOpen = false;
  S.menuOpen = false;
  S.setup.skippedVersion = 1;
  S.setup.forced = false;
  pushToast("warning", "已跳过首启引导", "skippedVersion = 1；未写入任何 provider、环境变量或默认模型，可从设置中重开。", "reopen-wizard");
  render(false);
}
function reopenWizard() {
  clearTimer();
  S.cardOpen = true;
  S.settings = null;
  S.menuOpen = false;
  S.setup.skippedVersion = 0;
  S.setup.forced = true;
  S.step = 1;
  S.providerId = "";
  S.catalogStatus = "ok";
  S.method = "key";
  setScreen("S-01", "fresh");
  pushToast("info", "已重新运行设置向导", "forced = true；已跳过标记已清除，现有配置不会被修改。");
  render(true);
}
function openSettings(section) {
  S.settings = section || "providers";
  S.menuOpen = false;
  S.focusKey = "card";
  render(true);
}
function closeSettings() {
  S.settings = null;
  S.focusKey = "card";
  render(true);
}
function copyText(text, label) {
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
  } catch (e) {}
  pushToast("success", label || "已复制", "内容已复制到剪贴板，凭据类内容不会出现在提示中。");
  render(false);
}

/* ============ 6. event delegation ============ */
function onClick(e) {
  let el = e.target;
  while (el && el !== document && !el.dataset) el = el.parentNode;
  if (!el || !el.dataset) return;
  const a = el.dataset.action;
  if (!a) return;
  if (a === "set-mode") { S.mode = el.dataset.mode; render(false); return; }
  if (a === "set-width") { S.width = Number(el.dataset.w); render(false); return; }
  if (a === "toggle-menu") { S.menuOpen = !S.menuOpen; render(false); return; }
  if (a === "menu-stub") { S.menuOpen = false; pushToast("info", el.dataset.label || "菜单项", "设计稿仅演示「设置向导…」重开入口。"); render(false); return; }
  if (a === "reopen-menu" || a === "reopen-menu-inline") { reopenWizard(); return; }
  if (a === "open-settings") { openSettings(el.dataset.section); return; }
  if (a === "close-settings") { closeSettings(); return; }
  if (a === "set-nav") { pushToast("info", el.dataset.label, "设计稿仅演示「模型与密钥」与「数据与目录」两个分区。"); render(false); return; }
  if (a === "reopen-wizard") { reopenWizard(); return; }
  if (a === "later") { skipLater(); return; }
  if (a === "skip-all") { skipForever(); return; }
  if (a === "prev-step") { prevStep(); return; }
  if (a === "toggle-catalog") { S.catalogExpanded = !S.catalogExpanded; render(false); return; }
  if (a === "clear-provider-search") { S.providerSearch = ""; S.focusKey = "providerSearch"; render(true); return; }
  if (a === "clear-model-search") { S.modelsQuery = ""; S.focusKey = "modelsQuery"; render(true); return; }
  if (a === "retry-catalog") {
    S.catalogStatus = "loading"; render(false); clearTimer();
    S.timer = setTimeout(function () { S.timer = null; S.catalogStatus = "ok"; setScreen("S-01", "fresh"); pushToast("success", "服务商目录已恢复", "已加载最新内置服务商列表。"); render(false); }, 900);
    return;
  }
  if (a === "choose-provider") { chooseProvider(el.dataset.id); return; }
  if (a === "choose-gateway" || a === "goto-gateway") { S.providerId = "custom"; S.method = "gateway"; goScreen("S-06", "guide"); return; }
  if (a === "s01-next") {
    if (S.variant === "configured" && S.connectedProvider && !S.providerId) { gotoModels(); return; }
    if (!S.providerId) return;
    chooseProvider(S.providerId);
    return;
  }
  if (a === "toggle-key") { toggleKeyReveal(); return; }
  if (a === "test-key") { testKey(); return; }
  if (a === "save-key") { saveKey(); return; }
  if (a === "switch-oauth") {
    S.method = "oauth"; S.providerId = S.providerId === "deepseek" ? "anthropic" : S.providerId;
    S.oauth.status = "waiting"; S.oauth.code = ""; S.oauth.riskYes = "";
    goScreen("S-03", "waiting"); return;
  }
  if (a === "switch-key") {
    S.method = "key"; S.key = ""; S.keyReveal = false; S.testStatus = "idle"; S.envOverride = false;
    goScreen("S-02", "empty"); return;
  }
  if (a === "copy-auth") { copyText("console.anthropic.com/oauth/authorize?client_id=ompbuddy", "授权链接已复制"); return; }
  if (a === "open-auth-page") { pushToast("info", "已请求打开授权页", "应用内登录会打开系统浏览器；完成后请粘贴授权码继续。"); render(false); return; }
  if (a === "oauth-code-submit") {
    if (!S.oauth.code.trim()) return;
    S.oauth.status = "risk"; S.oauth.riskYes = ""; setScreen("S-03", "risk");
    pushToast("info", "请确认登录风险", "输入 yes 后继续应用内授权。"); render(false); return;
  }
  if (a === "oauth-risk-submit") {
    if (S.oauth.riskYes.trim().toLowerCase() !== "yes") return;
    S.connectedProvider = "anthropic"; S.oauth.status = "success"; setScreen("S-03", "success");
    pushToast("success", "登录成功", "已登录 " + S.oauth.account + "，可继续设定默认模型。"); render(false); return;
  }
  if (a === "retry-kernel") {
    pushToast("info", "正在启动对话内核…", "仅在用户主动登录时按需启动。");
    S.oauth.status = "waiting"; S.oauth.code = ""; setScreen("S-03", "waiting"); render(false); return;
  }
  if (a === "start-pty" || a === "restart-pty") {
    S.method = "pty"; S.pty.status = "terminal"; S.pty.input = ""; goScreen("S-04", "terminal"); return;
  }
  if (a === "pty-send") {
    if (!S.pty.input.trim()) return;
    pushToast("info", "已提交输入", "应用内隔离会话已接收内容，请等待授权结果。");
    S.pty.input = ""; render(false); return;
  }
  if (a === "pty-complete") {
    S.connectedProvider = "anthropic"; gotoModels();
    pushToast("success", "应用内授权完成", "凭据已保存在应用隔离目录。"); return;
  }
  if (a === "select-model") { S.selectedModel = el.dataset.id; render(false); return; }
  if (a === "ollama-continue") {
    S.connectedProvider = "ollama"; S.selectedModel = S.ollama.selected;
    S.noModels = false; S.saveStatus = "idle"; S.modelsQuery = "";
    goScreen("S-07", "list"); return;
  }
  if (a === "detect-ollama") {
    S.ollama.status = "available"; S.ollama.selected = "qwen3-coder:30b";
    setScreen("S-05", "available");
    pushToast("success", "本地引擎检测成功", "已自动发现 3 个 Ollama 模型。"); render(false); return;
  }
  if (a === "copy-pull") { copyText("ollama pull qwen3-coder", "命令已复制"); return; }
  if (a === "goto-s01") { S.step = 1; S.providerId = ""; S.catalogStatus = "ok"; goScreen("S-01", "fresh"); return; }
  if (a === "goto-gateway-settings") { openSettings("providers"); return; }
  if (a === "gateway-configured") {
    S.connectedProvider = "custom"; S.providerId = "custom"; S.method = "gateway";
    S.settings = null; gotoModels();
    pushToast("success", "自定义网关已保存", "返回向导设定默认模型即可完成首启。"); return;
  }
  if (a === "goto-models") { S.settings = null; gotoModels(); return; }
  if (a === "finish") { finishWizard(); return; }
  if (a === "new-task") { pushToast("info", "新任务", "侧栏与顶栏始终可用，首启卡片不会锁死界面。"); render(false); return; }
  if (a === "sidebar-note" || a === "nt-chip") { pushToast("info", el.dataset.label || "已选择", "已切换到应用上下文；首启进度不会重置（R-01）。"); render(false); return; }
  if (a === "top-model") {
    if (!S.cardOpen || S.settings) { openSettings("providers"); return; }
    goScreen("S-07", S.noModels ? "empty" : "list");
    return;
  }
  if (a === "stub" || a === "dismiss-toast") { pushToast("info", el.dataset.label || "操作提示", "设计稿中该项为示意，不影响首启流程状态。"); render(false); return; }
}
function onInput(e) {
  const el = e.target;
  if (!el || !el.dataset || !el.dataset.input) return;
  const k = el.dataset.input, v = el.value;
  S.focusKey = k;
  if (k === "providerSearch") S.providerSearch = v;
  else if (k === "modelsQuery") S.modelsQuery = v;
  else if (k === "key") {
    S.key = v;
    if (S.testStatus !== "testing") S.testStatus = "idle";
    S.envOverride = false;
    if (S.variant === "test-fail" || S.variant === "test-ok" || S.variant === "env-override" || S.variant === "testing") {
      setScreen("S-02", keyValid() ? "valid" : "empty");
    }
  } else if (k === "oauth.code") S.oauth.code = v;
  else if (k === "oauth.riskYes") S.oauth.riskYes = v;
  else if (k === "pty.input") S.pty.input = v;
  render(true);
}
function onChange(e) {
  const el = e.target;
  if (!el || !el.dataset) return;
  const k = el.dataset.change;
  if (k === "tb-screen") {
    applyPreset(el.value);
    S.focusKey = "tb.screen";
    render(true);
  } else if (k === "tb-variant") {
    applyPreset(S.screen, el.value);
    S.focusKey = "tb.variant";
    render(true);
  } else if (k === "tb-notes") {
    S.notes = el.checked;
    render(false);
  }
}
function onKeydown(e) {
  if (e.key === "Escape") {
    if (S.menuOpen) { S.menuOpen = false; render(false); e.preventDefault(); return; }
    if (S.settings) { closeSettings(); e.preventDefault(); return; }
    if (S.cardOpen) { skipLater(); e.preventDefault(); return; }
  }
  if (e.key === "Enter" && e.target && e.target.dataset) {
    const k = e.target.dataset.input;
    if (k === "oauth.code" && S.oauth.code.trim()) { onClick({ target: { dataset: { action: "oauth-code-submit" }, parentNode: document } }); e.preventDefault(); }
    else if (k === "oauth.riskYes" && S.oauth.riskYes.trim().toLowerCase() === "yes") { onClick({ target: { dataset: { action: "oauth-risk-submit" }, parentNode: document } }); e.preventDefault(); }
    else if (k === "pty.input" && S.pty.input.trim()) { onClick({ target: { dataset: { action: "pty-send" }, parentNode: document } }); e.preventDefault(); }
  }
}

/* ============ 7. boot ============ */
function init() {
  let screen = "S-01", variant = "";
  try {
    const q = new URLSearchParams(location.search);
    const s = (q.get("s") || "").toUpperCase();
    if (SCREENS.some((x) => x.id === s)) screen = s;
    variant = q.get("v") || "";
    if (q.get("mode") === "dark") S.mode = "dark";
    const w = Number(q.get("w"));
    if ([1040, 920, 760].indexOf(w) >= 0) S.width = w;
    S.notes = q.get("notes") === "1";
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
