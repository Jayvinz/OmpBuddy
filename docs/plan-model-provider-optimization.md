# OmpBuddy 模型服务商与自定义模型优化方案

- 日期：2027-01-01
- 状态：调研完成，待评审
- 调研基线：OmpBuddy 当前工作区（vendored omp 19.8.16）、本机 WorkBuddy Desktop 5.13.2
- 关联文档：`docs/prd-model-management.md`、`docs/configuration.md`
- 关联代码：`electron/store.ts`、`electron/omp/models.ts`、`electron/main.ts`、`src/components/ModelsSettingsPanel.tsx`、`src/components/ModelPicker.tsx`、`src/components/ModelRolesPanel.tsx`、`src/components/OmpSettingsPanel.tsx`、`src/lib/modelConfig.ts`、`src/types.ts`

---

## 0. 结论摘要

当前实现已经打通了「`settings.json` → `models.yml` → `omp models --json` 校验 → 内核加载」的主链路，也做了保存前预检、备份、回滚、脱敏和模型角色面板；问题不在链路，而在**产品面**：

1. **内置服务商几乎不可见**：服务商页只从 `omp models --json` 反推已配置/已停用的内置服务商。用户第一次想接 DeepSeek / OpenAI / Anthropic / Gemini 时，看不到这些条目，只能自己猜环境变量名，在页面底部的手工环境变量表里逐字输入。
2. **OAuth 登录能力完全没接**：omp 原生有 `get_login_providers` / `login` / `logout` RPC 与 `omp login`，OmpBuddy 没接；页面还提示「可在终端运行 `omp login`」，但 OmpBuddy 使用隔离的 `PI_CONFIG_ROOT`，本机 `omp` 登录并不会写进 OmpBuddy 的 `agent.db`，该提示实际无效。
3. **schema 覆盖不全且会丢语义**：UI 只覆盖 `models.yml` 的一小部分字段；`normalizeModel` 对每个模型强制补 `name / reasoning / input / contextWindow / maxTokens`，`renderModelsYml` 再无条件写回，导致用户想「只覆盖一个字段、其余继承 catalog」时做不到；`newProvider()` 默认写 `api: openai-completions`，创建「覆盖内置服务商」时可能把 `anthropic` 等内置 provider 的协议改坏。
4. **发现的模型导入粗暴**：仅展示前 50 个、无搜索/多选、无字段预览；「添加全部」会把发现结果固化成完整手动模型（且丢掉 `cost / thinking / supportsTools` 等），后续 catalog 更新不再生效。
5. **测试与诊断弱**：测试结果只在当前选中项内存活，切换服务商即清空；无持久状态、无结构化错误、无字段级定位；无服务商目录缓存时间/刷新状态；告警只是一段 `<pre>` 原始 stderr。
6. **页面信息架构拥挤**：默认模型 Hero、巨大的模型角色矩阵、自定义服务商主从列表、自动发现、环境变量全堆在一个 1195 行组件里；关键操作（接入、测试、修复）路径长、反馈弱。
7. **日常使用侧**：`ModelPicker` 只有列表，无搜索、无按服务商分组、无最近使用、无思考强度/能力展示、无空态引导，`get_model_picker` 一次拉 500 条硬上限。

本方案建议按「**三张基础底座 + 六条产品工作流**」推进：

- 底座 1：**无损数据模型与渲染**（可选字段保持 `undefined`，不再默默写默认值；补齐 schema 字段；覆盖型 provider 不默认写 `api`）。
- 底座 2：**原生 provider 元数据 helper**（用内嵌 Bun 读取 omp catalog 的 provider 名称、env 变量、登录方式、endpoint type、api/discovery 枚举、kind 等，替代前端硬编码枚举）。
- 底座 3：**结构化校验/测试/诊断服务**（`omp models` 错误解析到 provider/model/字段 + 测试结果持久化 + 错误码分类）。
- 工作流：内置服务商快速接入（API Key / OAuth / 本地引擎）→ 自定义网关与覆盖内置 → 完整模型编辑器与发现导入 → 模型目录与诊断 → 环境变量与凭据 → 模型选择器与管理入口。

参考 WorkBuddy GUI（本机 5.13.2 `ModelsSettingsPanel`）：采用其「**provider 元数据驱动表单、列表行内测试/失败徽标、内联错误码、覆盖确认、参数快速预设、能力开关 + 说明 tooltip、接好文件路径入口**」的易用性做法，但其封闭的单个 `models.json` 数据模型不照搬，最终仍以 omp 原生 `models.yml` / `config.yml` 为唯一真源。

---

## 1. 调研范围与方法

| 维度 | 来源 | 说明 |
|---|---|---|
| omp 模型/服务商 schema | `vendor/oh-my-pi/packages/coding-agent/src/config/models-config.ts`、`models-config-schema-bundle.ts`、`provider-endpoint-type.ts`、`model-settings.ts`、`resolve-config-value.ts` | 以 `models.yml` schema 校验与合并逻辑为权威 |
| omp 文档 | `vendor/oh-my-pi/docs/models.md`、`providers.md`、`environment-variables.md`、`secrets.md`、`site/.../custom-models.mdx`、`providers.mdx` | 行为语义与限制 |
| omp catalog 元数据 | `packages/catalog/src/compat/rules/auth/*.kdl`、`rules/providers/*.kdl`（当前 checkout 分别为 123 / 131 个）、`compat/auth.ts`、`compat/providers.ts`、`packages/ai/src/env-api-key.ts`、`registry/registry.ts` | 内置服务商名称、环境变量、登录方式、endpoint type 等元数据来源 |
| omp CLI / RPC | `cli/models-cli.ts`、`commands/login.ts`、`cli/login-cli.ts`、`commands/auth.ts`、`modes/rpc/rpc-mode.ts`、`modes/rpc/wire/commands.ts`、`slash-commands/helpers/logout.ts` | 可用外部接口 |
| OmpBuddy 当前实现 | `electron/store.ts`、`electron/omp/models.ts`、`electron/main.ts`、`src/components/ModelsSettingsPanel.tsx`、`ModelPicker.tsx`、`ModelRolesPanel.tsx`、`OmpSettingsPanel.tsx`、`src/types.ts` | 差距对照 |
| WorkBuddy GUI | 本机 `C:\Program Files\WorkBuddy\versions\5.13.2\resources\app.asar` → `renderer/assets/ModelsSettingsPanel-CkSAnd0m.js` 及 `zh-cn` locale | 提取阅读其交互与校验实现 |

---

## 2. omp 原生模型服务商与自定义模型能力调研

### 2.1 模型来源与合并顺序

omp 的模型注册表按以下顺序组合（`docs/models.md`「Merge and override order」）：

1. `models.yml` / `models.yaml`：provider 覆盖项、自定义 models、`modelOverrides`、`discovery` 配置。
2. 内置 catalog（`@oh-my-pi/pi-catalog`）：bundled providers/models + provider 覆盖、上下文策略。
3. 缓存与运行时发现行（`models.db`，`online-if-uncached`）。
4. 用户手动声明的 `models`，随后是扩展注册的模型：同 `provider + id` 时替换传输元数据并 patch 已声明字段；否则追加，缺失字段从 bundled reference / 本地默认补齐。
5. 折叠 effort 变体、应用 `modelOverrides`、选扩展上下文窗口。
6. 应用 provider 的 Bedrock 字段、运行时覆盖、发现策略、扩展 OAuth catalog 投影。

对 GUI 的直接含义：

- 自定义模型条目**不是整条替换**，而是 patch 语义；因此「字段不写」和「字段写默认值」行为不同。当前 OmpBuddy 全部写死默认值是错误的建模方式。
- 同名 provider 条目可以只写 `baseUrl` / `apiKey` / `headers` / `modelOverrides` / `compat` 来做**覆盖**，不需要写 `models`。
- 内置 provider 已经存在；用户要覆盖它时应走「覆盖型 provider」，不是新建一个普通自定义 provider。

### 2.2 内置服务商体系

- 内置 provider 来自 catalog `rules/auth/*.kdl`（登录/凭据策略）与 `rules/providers/*.kdl`（默认模型、env 变量、端点/发现配置、seed 模型）。
- 常见分类（见 `docs/providers.md`）：
  - 主流 API：`anthropic`、`openai`、`google`、`deepseek`、`groq`、`mistral`、`openrouter`、`xai`。
  - 订阅 / OAuth：`openai-codex`、`google-ai-ultra`、`anthropic`（Claude Pro/Max）、`github-copilot`、`cursor`、`kiro`、`devin`、`kimi-code*` 等。
  - Coding/Token plans、Hosted inference APIs、Gateways、Cloud identity（`amazon-bedrock` / `azure` / `google-vertex`）、本地引擎（`ollama` / `llama.cpp` / `lm-studio` / `vllm` / `apple`）。
- 登录方式分三类：`oauth-code`（浏览器回调/粘贴 code）、`device-code`（设备码）、`api-key`（引导式粘贴 key，有的校验 endpoint）；部分 provider 还通过 env hook 解析云凭证（Bedrock/Vertex/Foundry 等）。
- 本地引擎是**隐式发现**，无需 `models.yml`：
  - Ollama `http://127.0.0.1:11434`（`OLLAMA_BASE_URL` / `OLLAMA_HOST`）
  - llama.cpp `http://127.0.0.1:8080` 及 `:9931`（`LLAMA_CPP_BASE_URL`）
  - LM Studio `http://127.0.0.1:1234/v1`（`LM_STUDIO_BASE_URL`）
  - Apple Foundation Models（macOS arm64，`apple/on-device`）
- 在 `models.yml` 中声明与本地引擎同 id 的 provider 会**替换**自动发现；`disabledProviders` 命中也会跳过自动发现。

**OmpBuddy 现状缺口**：大部分内置 provider 在未配置凭据时根本不出现在 `omp models --json` 中，而 OmpBuddy 没有独立读取 catalog 元数据，因此无法在 GUI 中把它们作为「可接入项」列出来。

### 2.3 凭据与登录

`docs/models.md` 给出的有效凭据解析优先级：

1. 运行时覆盖（CLI `--api-key`）
2. `models.yml` `providers.<id>.apiKey`
3. 已存 OAuth 凭据（可刷新）
4. `/login` 来源的 API key
5. 扩展注册的 config fallback
6. 环境变量映射（catalog `env` / registry `envKeys`，如 `DEEPSEEK_API_KEY`）
7. 其他已存 API key（例如 broker 迁移来的）

`models.yml` 的 `apiKey` 值语义（`resolve-config-value.ts`）：

- `!` 开头：执行 shell 命令取 stdout 作为密钥；10s 超时；失败/空输出视为无凭据；在 `omp models ls/find/validate` 等元数据路径**不会执行**，`refresh`（显式执行）与真实请求才会执行并缓存。
- 否则先按整串、大小写敏感匹配进程环境变量名；**匹配不到时回落为字面量**（容易把写错的变量名当 key 发出去，导致 401）。
- 否则字面量 key。
- `headers` 的值同样支持 `!command`。
- `authHeader: true`：当设置 `apiKey` 时注入 `Authorization: Bearer <resolved-key>`（用于只认 Bearer 的网关）。
- `auth: none` 不要求 key；`auth: oauth` 只是请求形状，不会创建登录流程，凭据必须来自已存认证/环境/配置。
- 未知 `apiKey` 不报错；需要产品侧对「环境变量名模式但当前 env 未定义」给出显式警告。

`.env` 查找顺序：shell env → `<cwd>/.env` → `<agentDir>/.env` → `~/.omp/.env` → `~/.env`（OmpBuddy 下 agentDir 是隔离的 `<userData>/omp/agent`；OmpBuddy 当前通过 `settings.env` 注入子进程）。

`omp login` 与 `omp auth`：

- `omp login [provider]`：在终端走 OAuth/API key 登录，写入隔离/配置的 `agent.db`，随后重跑该 provider 发现。
- `omp auth export/import/key`：导出/导入凭据 JSON（可能包含 OAuth refresh token 明文，带警告），查看/设置主密钥。
- RPC：`get_login_providers` 返回 `{ id, name, available, authenticated }`（`authenticated` 为 credential source 是否存在）；`login { providerId }` 经 `extension_ui_request` 的 `open_url` / `input` 交互；需要 secret 输入或 `onPrompt` 在 `onAuth` 之前的 provider 在 RPC 模式下会报错，需要终端 UI；成功后调用 `session.refreshAfterLogin`；`get_logout_accounts { providerId }` 列出账号；`logout { providerId, credentialId }`。

### 2.4 `models.yml` 能力清单

#### 2.4.1 顶层与 Provider 字段

顶层：`providers`、`providerIcons`（picker 图标：图标名 / `provider:<id>` / 本地图片路径）、`fallbackImageCountBudget`（`"off"` 或正整数）。

`ProviderConfig` 全字段（与当前 OmpBuddy UI 对比）：

| 字段 | 说明 | OmpBuddy 现状 |
|---|---|---|
| `type` | 端点类型（engine/gateway，来自 catalog `endpointTypes()`；`type` 与 `discovery.type` 蕴含类型冲突会校验失败） | 有输入框，自由文本，无枚举/冲突即时校验 |
| `baseUrl` | 服务地址 | 有 |
| `apiKey` | 字面量 / 环境变量名 / `!command` | 有（4+1 模式），无「环境变量是否存在」校验 |
| `api` | 协议，schema 共 18 个值（常用 chat：`openai-completions` / `openai-responses` / `openai-codex-responses` / `azure-openai-responses` / `anthropic-messages` / `bedrock-converse-stream` / `google-generative-ai` / `google-vertex`；其余为判定/runner 协议） | 仅 5 个下拉值 |
| `auth` | `apiKey`（默认）/ `none` / `oauth` | 有 |
| `headers` | 请求头 map；值支持 `!command` | 仅高级 JSON textarea |
| `compat` | 大量 wire 兼容开关（`maxTokensField`、`supportsDeveloperRole`、`supportsToolChoice`、`supportsStore`、`supportsUsageInStreaming`、`supportsReasoningEffort`、`reasoningContentField`、`thinkingFormat`、`reasoningDisableMode`、`extraBody`、`streamMarkupHealingPattern`、`whenThinking`、Anthropic/Bedrock 字段等） | 仅 JSON textarea，无说明 |
| `remoteCompaction` | `{ enabled, api, endpoint, model, v2StreamingEnabled, v2Endpoint, streamingEndpoint }` | 无 |
| `authHeader` | 强制 Bearer 头 | 无 |
| `disableStrictTools` | Anthropic 兼容端点拒绝 `strict` 工具字段时置 true | 无（只能塞 extra） |
| `guardrailIdentifier` / `guardrailVersion` / `guardrailTrace` | Bedrock Guardrail | 无 |
| `requestMetadata` | Bedrock 请求标签（最多 16 项） | 无 |
| `transport` | `"pi-native"`，走 `omp auth-gateway` 兼容网关 | 无 |
| `discovery` | 自动发现配置（见 2.4.3） | 有（仅部分选项，原始字段名） |
| `models` | 手动声明模型 | 有（字段不全，且强制默认值） |
| `modelOverrides` | 按模型 id/通配符覆盖模型字段；仅支持子集字段 | 仅 JSON textarea |

#### 2.4.2 Model / ModelOverride / Thinking

`ModelDefinition` 全字段：

- 身份/协议：`id`（必填、非空）、`name`、`api`（可按模型覆盖 provider 协议）、`kind`（`chat|tiny|image|tts|stt|search|judge|embedding|rerank|video`，须与 `api` 服务能力匹配）、`baseUrl`（可按模型覆盖）、`headers`。
- 能力：`reasoning`、`thinking`、`input`（`text|image|audio|video`，不支持的模态会被丢弃并告警）、`supportsTools`、`imageInputDecoder: "stb"`、`imageCountBudget`、`voice`、`speechFormats`。
- 限额：`contextWindow`、`maxContextWindow`（须 ≥ `contextWindow`）、`maxTokens`、`omitMaxOutputTokens`、`premiumMultiplier`。
- 成本/缓存：`cost: { input, output, cacheRead, cacheWrite }`（每百万 token 美元）、`promptCache: { short, long }`。
- 运行策略：`sideTurnCache`（`always|turn-end|never`）、`preferWebsockets`、`contextPromotionTarget`、`compactionModel`、`remoteCompaction`、`tokenizer`、`snapcompactShape`、`compat`。
- `modelOverrides` 条目是去掉 `id` 的同构子集。

`thinking` 子结构：`mode: effort | budget | google-level | anthropic-adaptive | anthropic-budget-effort`，`efforts: Effort[]`（`minimal|low|medium|high|xhigh|max|persistent` 等），`defaultLevel`，`effortMap`，`supportsDisplay`，`requiresEffort`；兼容旧 `levels` / `minLevel`+`maxLevel`。

**OmpBuddy 现状**：`CustomModelConfig` 仅 `id/name/reasoning/contextWindow/maxTokens/input/cost/compat/imageCountBudget/kind/extra`；无 `api/baseUrl/supportsTools/thinking/maxContextWindow/headers/tokenizer/...`；`cost`、`compat`、`imageCountBudget`、`kind` 有字段但 UI 无入口；`normalizeModel` 对缺省字段强写默认值（`name=id`、`reasoning=true`、`contextWindow=128000`、`maxTokens=16384`、`input=["text","image"]`），`renderModelsYml` 无条件输出。

#### 2.4.3 Discovery

`discovery.type`：

| type | 适用 | 选项/备注 |
|---|---|---|
| `ollama` | Ollama（非默认地址/固定配置） | 调用 Ollama 自有端点，不能当通用 OpenAI `/models` 用 |
| `llama.cpp` | llama.cpp | 与 `type` 冲突校验 |
| `lm-studio` | LM Studio | 支持 `advertisedReasoning` |
| `openai-models-list` | 任意 OpenAI 兼容 `/v1/models` | `injectV1`（默认 true；false 时直接 `{baseUrl}/models` 不补 `/v1`）、`advertisedReasoning` |
| `proxy` | 同时提供 OpenAI/Anthropic 风格的代理 | 可不设 `api`；支持 `advertisedReasoning` |
| `litellm` | LiteLLM gateway | 不支持 `advertisedReasoning`；权威 reasoning 来自 `/model_group/info` |
| `openrouter` | 自建 OpenRouter 兼容网关 | |
| `apple-foundation-models` | Apple 设备模型 | |

- `timeoutMs` 为正有限数；未设时本地 loopback 探针 150–250ms、远端/LAN 10s、通用 models-list/proxy 10s。
- `discovery` 在 provider 级启用时要求 provider 有 `api` 或 `type`（`proxy` 除外）。
- 发现失败在 stderr 以 `Warning: <provider> model discovery failed (<status>): <detail>` 报告。

#### 2.4.4 校验、跳过与告警

- 校验顺序：`validateEndpointType` → 无 `models` 时 `validateProviderHasSettings` / 有 `models` 时 `validateDeclaredModelsRoute` → `validateDiscoveryApi` → 逐 model `validateDeclaredModel` → 逐 override `validateModelOverride`。
- 跳过粒度：单个坏模型只跳该模型；一个 provider 的 `models` 缺少 `baseUrl`/key 时只跳该 provider 的 `models` 列表，provider 自身其他字段仍保留；provider 自身字段非法才整体跳过该 provider；`modelOverrides` 单条非法只跳该 override。错误按条目汇总，`omp models` stderr 输出 `models.yml validation failed — the entries named below were skipped` + 每条详细信息。
- 解析/ schema 级失败则整个自定义配置不生效（`custom providers disabled`）。
- 未知 `compat` key 是非致命告警并保留原样。
- `input` 不支持的模态会被丢弃并告警（空列表则删除该键让 catalog 默认生效）；`type` / `reasoningDisableMode` 未知拼写会尝试 closest value 并告警，否则丢弃。
- 值约束：`baseUrl`/`apiKey`/`model.name`/`model.baseUrl` 等非空；自定义 model 的 `contextWindow`/`maxTokens` 为正；`maxContextWindow` 为正安全整数且 ≥ `contextWindow`；`imageCountBudget` 正整数（`modelOverrides` 当前未做正数校验）。

#### 2.4.5 合并与覆盖

- `modelOverrides` key 可含 `*`（匹配任意长度，含 `/`）；所有匹配 key 按文件顺序 layer，随后精确 key 覆盖最上层。
- `compat / headers / cost / promptCache / remoteCompaction` 按字段合并；其余字段（含 `thinking`）整体替换。
- `models` 中自定义模型的 `baseUrl` 可单独覆盖 provider baseUrl；内置模型的 provider baseUrl 覆盖作用域受「继承它的自定义模型所生效的 api」约束。

### 2.5 模型目录缓存与 `omp models --json`

- `omp models` 默认 `ls`（可用 `omp models <provider>` 过滤）；`omp models find <substring>`；`omp models refresh` 强制执行在线刷新（会执行 `!command` 凭据）；`--json` 输出 `{ models: [...] }`，`--kind chat|all|<kind>` 选择种类；`-e/--extension`、`--no-extensions`、`--config` 可用。
- `ls/find` 使用缓存（`online-if-uncached`，`models.db`），只读元数据，不执行 `!command`。
- 每行 JSON 字段：`provider, kind, id, selector, name, contextWindow, maxTokens, reasoning, thinking (effort[] | null), input, cost, pricingStatus, compat (extraBody 值被脱敏为 [redacted])`。
- 当前 OmpBuddy 的 `OmpModelRow` 只映射到 `kind`，**丢掉了 `thinking`、`pricingStatus`、`compat`**。

### 2.6 模型角色、默认模型、预设与策略

omp 把「选模型」拆成多层，均在 `config.yml`，不在 `models.yml`：

- `modelRoles`：chat 角色 `default / smol / slow / vision / plan / commit / tiny / memory / task / advisor / widget`；kind 角色 `image / web / speech / dictation / judge`。值可为 `provider/modelId`、`provider/modelId:high`（thinking 后缀）、`:fast|ultrafast|slow|std`（speed 后缀）、`@role` 别名、逗号分隔候选（取首个可用）。未设置的 `smol/slow` 在配置了 `default` 时继承 `default` 再走内置优先级链；`advisor` 默认用 `slow` 或自身强模型链。
- 请求失败回退用 `retry.fallbackChains`（按 role / 精确 model / provider 通配），不是 role 逗号列表。
- `modelPresets` / `modelPreset`：命名预设 = role 集合 + `defaultThinkingLevel`；`/modelpreset` 管理。
- `enabledModels`（chat 范围白名单，支持 path-scoped 条目）、`disabledProviders`（支持 path-scoped）、`modelProviderOrder`（bare id 多 provider 冲突时的优先级）、`modelRoleStorage`（global/project/session）。
- 可用模型（`getAvailable` / `get_available_models`）排除 `disabledProviders` 且要求有凭据或 keyless；不执行 secret command、不刷新 OAuth。

**OmpBuddy 现状**：`ModelRolesPanel` 已较完整覆盖 `modelRoles`、`retry.fallbackChains`、`advisor`、prewalk 部分、`modelRoleStorage` 提示，并支持 kind 角色；但 `enabledModels`、`modelProviderOrder`、`modelPresets`、`modelTags/cycleOrder` 未在模型页暴露；默认模型在 Hero 与角色面板各编辑一份，存在重复入口。

### 2.7 可用接口与 OmpBuddy 使用现状

| 接口 | 能力 | OmpBuddy 现状 |
|---|---|---|
| `omp models [ls|find|refresh] --json [--kind]` | 列表 / 搜索 / 刷新 / 校验 | 用 `--json --kind all` 做 list/refresh；validate/test 通过临时 agentDir 写入候选 `models.yml` |
| `omp login [provider]` | 终端登录、刷新发现 | 未使用，且 UI 提示在隔离 profile 下无效 |
| `omp auth export/import/key` | 凭据导出/导入/主密钥 | 未使用 |
| `omp config` | 读写 config.yml | 主进程走 `settings-helper`（更贴近 UI 元数据），未直接用 CLI |
| RPC `get_login_providers` / `login` / `get_logout_accounts` / `logout` | OAuth/API key 登录状态与账号管理 | 未接 |
| RPC `get_model_picker` / `get_available_models` / `set_model` | 可用模型、角色、切换 | 已用（`App.tsx`） |
| RPC `get_state` 等 | 会话状态 | 已用 |
| `extension_ui_request` (`open_url` / `input`) | 登录交互 | `App.tsx` 已有处理链可复用 |
| catalog 元数据（`authProviders()` / `providerEntries()` / `endpointTypes()` / `providerBaseUrl()` 等） | 内置服务商名称、env、登录方式、类型枚举 | 未暴露；当前 UI 硬编码枚举 |

---

## 3. 本机 WorkBuddy GUI 实现调研

### 3.1 提取到的实现位置

- App 版本：5.13.2（`C:\Program Files\WorkBuddy\versions\5.13.2\resources\app.asar`）
- 组件：`renderer/assets/ModelsSettingsPanel-CkSAnd0m.js`（约 57 KB，含本地模型、辅助模型与自定义模型三个区块）
- 文案：`renderer/assets/zh-cn-BLpttwtC.js`（`settings.models.*` 约 197 条 key）

其自定义模型数据存于本地 `models.json`（路径随部署为 `~/.workbuddy/models.json` 或 `~/.codebuddy/models.json`），一条记录即一个模型（`id / name / vendor / url / apiKey / supportsToolCall / supportsImages / supportsReasoning / onlyReasoning / reasoning {...} / useCustomProtocol / useResponsesApi / maxInputTokens / maxOutputTokens / api`）。这与 omp 的 provider→models 结构不同，但交互设计值得借鉴。

### 3.2 交互与功能拆解

1. **页面头部**
   - 标题「自定义模型」；说明文案内嵌本地配置路径；路径可点击打开本地文件（`openLocalFile`，失败回退 `file://`）；列表上方空态/加载态。
   - 右上「添加模型」按钮；企业策略禁用时按钮置灰 + tooltip 说明原因 + 顶部策略横幅（DISABLED/NOT_IN_WHITELIST/IN_BLACKLIST/INVALID_MODE）。
2. **模型列表（按模型，不按 provider）**
   - 每行：provider 图标、模型名、provider 显示名（tooltip 溢出显示）、测试失败徽标。
   - 行内操作：编辑、测试连接（行内 spinner，失败后该行显示红色「连接测试失败」徽标，直到下次成功）、删除（确认弹窗）。
3. **新增/编辑弹窗（640×610）**
   - 表单由 **provider 元数据配置** 驱动：`endpointMode`（readonly/editable）、`authMode`（apiKey/none）、`modelInputMode`（selectOrInput）、`showCapabilitiesInForm`、`advancedConfigMode`、`savePolicy`（如 `autoFromModel`）、`providerLinkUrl`（文档/购买）。
   - Provider 下拉：按分组（优先推荐/国际模型/其他标准提供商/自定义）展示 icon + 名称；选项 > 6 时显示搜索；只读 endpoint 的 provider 以 tooltip 展示 endpoint。
   - 接口地址：可编辑时有 `http/https` URL 校验与红色错误态；`placeholder=https://api.example.com/v1/chat/completions`。
   - API Key：输入时**自动去掉所有空白字符**并按 `^[\x21-\x7E]+$`（可见 ASCII）校验格式；密码框 + 显示/隐藏按钮；右侧内联「测试连接」按钮（测试中禁用/转圈）。
   - 模型名称：如果 provider 有候选模型，用可搜索下拉（支持选择或输入），选中后自动带出该模型的能力/上下文/思考默认值；否则普通输入框。
   - 高级配置（可折叠/按 provider 模式隐藏）：能力复选框（工具调用、图片输入、思考模式、仅思考模式、允许关闭思考、自定义协议、OpenAI Responses API），每项带 tooltip 说明；推理开启后出现默认思考强度下拉（Auto/低/中/高/超高/极致）和支持强度多选；最大输入/输出 Token 输入 + 常用快速预设（如 32K/64K/128K/256K/1M 等，K/M 格式）；占位符提示「使用提供商默认值」。
   - 校验时机：保存时逐项校验并 toast 具体原因（未选 provider / 模型名必填 / 接口必填/无效 / API Key 必填/非法）；保存前做「最后一公里」策略再校验；重复模型 id 弹「覆盖现有模型」确认框（覆盖并保存/取消）；删除弹确认框；加载/保存错误 toast。
   - 测试连接错误码：`INVALID_CONFIG / UNAUTHORIZED / NOT_FOUND / RATE_LIMITED / TIMEOUT / UNREACHABLE / REQUEST_REJECTED / INVALID_RESPONSE / NETWORK_UNAVAILABLE`，每个映射到一条面向用户的文案；主进程/组件均兜底 `defaultError`。
4. **附加区块**
   - 「辅助任务模型」下拉（默认/已配置模型，失效自动回退并 toast；带 fallbackHint）。
   - 「本地模型」区块：运行时下载/更新、模型下载/暂停/校验/解压/断点续传、硬件要求（CPU/内存/GPU/显存）不满足二次确认、切换本地模型确认。
   - 模型选择器底部「配置自定义模型」快捷入口。
5. **可访问性/反馈细节**
   - 按钮禁用/loading/aria-label、tooltip、空态/错误态、`savedTitle` toast、文件路径可打开、provider 文档/购买链接。

### 3.3 借鉴与取舍

| WorkBuddy 做法 | 是否借鉴 | 落到 OmpBuddy 的方式 |
|---|---|---|
| provider 元数据驱动表单（endpoint 模式/auth 模式/可选能力/是否显示高级） | ✅ | 用 omp catalog helper 输出能力/登录方式/环境变量，前端按 provider 动态渲染 |
| 列表行内测试 + 失败徽标持久到该行 | ✅ | 新增 per-provider health 状态（main 侧持久化），字段变更后失效 |
| 内联测试按钮放在 Key 输入旁 | ✅ | 自定义服务商 header + Key 区都提供「测试连接」 |
| 空白裁剪、可见字符校验、密码显示/隐藏 | ✅ | API Key / 环境变量值统一 sanitize + 可见字符提示 |
| 内联错误文案 + 错误码映射 | ✅ | 定义 OmpBuddy 错误码表，映射 omp 告警与 HTTP 状态 |
| 重复 id 覆盖确认、删除确认 | ✅ | 提供商 id、模型 id 冲突确认；删除 provider 提及默认/角色引用 |
| Token 常用预设、默认值占位提示 | ✅ | 用于 `contextWindow` / `maxTokens` 等，提示「留空继承 omp/catalog 默认」 |
| 能力开关 + 说明 tooltip | ✅ | `supportsTools / reasoning / thinking / input / imageInputDecoder` 等 |
| 可打开配置文件路径 | ✅ | 显示并打开 `models.yml` / `settings.json` / 备份目录 |
| 单个扁平 `models.json` 数据模型 | ❌ | 必须保留 omp `models.yml` 的 provider/models/overrides 结构 |
| 仅支持 OpenAI 兼容协议 | ❌ | 支持 omp 全部 api、discovery、auth、compat 等 |
| 自管本地模型运行时 | ❌（暂不做） | 本地引擎由 omp 隐式发现/Ollama 等自管；GUI 只做接入与发现展示 |

---

## 4. OmpBuddy 当前实现与差距分析

### 4.1 现状链路（保留优点）

- `settings.json.providers[]` → `renderModelsYml` 生成 `<agentDir>/models.yml`；`env` 注入内核与 CLI 子进程。
- 保存时 `validateSettingsInput` 表单校验 + `runOmpModels({mode:"validate"})` 临时目录跑 `omp models --json`；写前备份 `backups/models/*.json`（保留 10 份）与 `last-good.json`；内核启动失败可回滚。
- `runOmpModels` 支持 `list / refresh / validate / test`；`test` 对无 discovery 的 provider 额外做 `GET /models`；stderr 解析 `models.yml validation failed` / discovery failed 并脱敏。
- `ModelRolesPanel`、`OmpSettingsPanel`、`ModelVendorIcon`、`ModelPicker` 已有基础；`settings-helper`/`capabilities-helper` 已证明「内嵌 Bun helper 读取 omp 元数据」模式可行。

### 4.2 完整度差距（vs omp 能力）

| # | 差距 | 级别 | 代码证据/影响 |
|---|---|---|---|
| C1 | 内置服务商未配置时不可见、无法一键接入；无 provider 目录 | P0 | `ModelsSettingsPanel.tsx` `builtinProviders` 仅来自 `chatModels` + `disabledProviders`；`OmpModelsRunResult.models` 只含可用模型；环境变量区独立手工输入 |
| C2 | 无 OAuth/API-key 登录 UI 与账号管理；错误提示 `omp login` 在隔离 profile 下不生效 | P0 | 未调用 `get_login_providers` / `login` / `logout`；`ModelsSettingsPanel.tsx` 内置分组提示 `OMP` 终端命令 |
| C3 | `models.yml` schema 覆盖严重不足（provider/model/override/top-level 均有缺项） | P0 | `electron/store.ts` `CustomProvider`/`CustomModelConfig`；`ModelsSettingsPanel.tsx` `API_TYPES` 只有 5 个常量；无 structured 高级字段 |
| C4 | 默认值覆盖语义错误：模型字段自动补默认并写回，无法「只覆盖部分字段、其余继承 catalog」 | P0 | `normalizeModel`（store.ts:131-157）强制填充；`renderModelsYml`（store.ts:441-488）无条件输出 5 个字段 |
| C5 | 覆盖型 provider 会默认写 `api: openai-completions`，可能破坏内置 provider 协议 | P0 | `newProvider()` 默认 `api`；`renderModelsYml` 中 `const api = provider.api || (models.length > 0 || type ? "openai-completions" : undefined)`；表单始终保留 api |
| C6 | `omp models --json` 解析丢弃 `thinking / pricingStatus / compat`；模型行无法展示思考档位、定价状态 | P1 | `electron/omp/models.ts:23-34` `OmpModelRow` 与 `:117-135` `toModelRow` |
| C7 | `modelOverrides` / `compat` / `headers` 只有原始 JSON textarea；无字段校验、无常用预设/说明 | P1 | `ModelsSettingsPanel.tsx` 高级折叠（JsonObjectField） |
| C8 | 发现模型只展示前 50 个、无搜索/多选/字段预览；「添加全部」写入完整默认字段且丢 `cost/thinking/supportsTools` | P1 | `ModelsSettingsPanel.tsx` `discoveredRows.slice(0,50)`、`appendModels`、`modelFromRow` |
| C9 | 测试结果仅存于组件 state，切 provider/重开设置即丢；无测试历史/状态徽标；`!command` / env missing 语义展示弱 | P1 | `ModelsSettingsPanel.tsx` `useEffect` 在 `selectedIndex` 变化时 `setTestResult(null)`；无持久化 |
| C10 | 测试仅 `GET /models`（非 discovery provider），不验证实际模型可调用；错误文案零散；网络路径与内核可能不一致（主进程 fetch 不走 omp `PI_PROXY`/自定义 CA） | P1 | `electron/omp/models.ts:272-367` `probeProviderEndpoint` |
| C11 | 无 `models.yml` 预览、导入/导出、备份列表/一键恢复 UI；备份文件写了但用户不可见 | P1 | `store.ts:675-703` 备份；UI 无入口 |
| C12 | 无 `providerIcons` / `fallbackImageCountBudget` 顶层配置 | P2 | `OmpBuddySettings` 无字段；`renderModelsYml` 不写顶层 |
| C13 | 模型角色页面未表面化 `enabledModels` / `modelProviderOrder` / `modelPresets` | P2 | `ModelRolesPanel` 仅 `modelRoles` / `fallbackChains` / `advisor` 等 |
| C14 | 扩展注册的 provider / 扩展 OAuth 登录不可见 | P2 | 未通过 `omp models -e`/扩展登录路径 |

### 4.3 易用性差距（vs WorkBuddy 及基本体验）

| # | 问题 | 级别 | 说明 |
|---|---|---|---|
| U1 | 信息架构拥挤：Hero 默认模型、角色矩阵、自定义服务商主从、发现、环境变量全在一列 | P0 | 关键任务在长页面下方；`ModelsSettingsPanel.tsx` 1195 行 |
| U2 | 原文字段名直出：`type / timeoutMs / injectV1 / advertisedReasoning / headers / compat / modelOverrides` 无中文说明、示例、默认值 | P0 | 用户不知道填什么 |
| U3 | 校验反馈弱：错误集中在顶部/底部列表，字段无红框/说明；原生 omp 报错是一段 raw stderr，不能定位到 provider/model 卡片 | P0 | `jsonErrors` 仅 JSON 语法；`errors` 汇总数组 |
| U4 | 凭据流程不闭环：环境变量模式不检查变量是否存在（omp 会回退字面量导致 401）；切换认证模式会丢已填 Key；Key 无「去空白/格式」提示；OAuth 自定义 provider 选项误导 | P0 | `setCredentialMode` 清空 `apiKey`；`credentialModeOf` 推断；`resolveProbeApiKey` 缺 env 提示不够前置 |
| U5 | 服务商列表无图标（字母头像）、无搜索/筛选/排序、无每行模型数/状态/测试入口；无复制服务商；无覆盖内置快捷入口 | P1 | 仍已有 `ModelVendorIcon` 但服务商列表未使用 |
| U6 | 模型列表卡片占空间大、无搜索/折叠/批处理/设为默认/分配到角色；新增模型默认填入 128K/16K 等，缺少空值占位与继承提示 | P1 | `newModel()` 默认值；模型卡片 |
| U7 | 测试按钮只在详情头部，单个模型不可测；测试结果、目录告警 `<pre>` 无法复制/收起；无加载时间/上次刷新时间 | P1 | |
| U8 | 默认模型 Hero 与 ModelRolesPanel 重复编辑 `default`；默认模型下拉扁平排序无分组/搜索 | P1 | |
| U9 | `ModelPicker` 无搜索、无分组、无最近、无 thinking 能力/上下文展示、无键盘导航；空态文案「还没有配置自定义模型」误导；一次 `get_model_picker limit 500` 无检索 | P1 | `ModelPicker.tsx` |
| U10 | 保存是全页级按钮，无 per-provider dirty 标识/保存/取消；删除 provider 无确认；测试未阻止保存并发 | P1 | `SettingsModal.tsx` |
| U11 | 环境变量区：无 catalog 变量名建议、无按服务商分组、无来源/冲突提示、无批量粘贴 `.env`、reavel 不自动隐藏、无复制 | P1 | `ModelsSettingsPanel.tsx:1104-1189` |
| U12 | 无引导式空态/模板：新用户不知道先做什么；本地 Ollama/LM Studio 没有说明与入口 | P0 | 空态只是一句说明 |
| U13 | 中英混排、部分标签未 i18n；窄屏/键盘/aria 细节不足 | P2 | |

---

## 5. 优化目标与设计原则

### 5.1 目标（可验证）

- **G1 三步接入内置服务商**：新用户在服务商目录选择 DeepSeek / OpenAI / Anthropic / Gemini 等 → 粘贴 Key 或点 OAuth 登录 → 测试并保存；全程不需要知道环境变量名。目标 ≤ 3 次交互。
- **G2 自定义服务商最小必填 4 项**：id、Base URL、凭据（或 auth none）、模型或 discovery；其余全部折叠。本地引擎提供一键预设。
- **G3 schema 无损往返**：`models.yml` 中 chat 相关 provider/model/override/top-level 字段 100% 可在 GUI 中表达；未填字段不写盘、不改变继承语义。
- **G4 错误可定位**：omp validate/保存/测试抛出的每条错误都能归属到 provider / model / 字段，并给出可操作建议（修复、创建环境变量、改用 discovery 等）。
- **G5 状态可见**：服务商状态（未配置 / 已配置 / 已登录 / 已停用 / 覆盖中 / 失败）、上次测试时间与结果、目录刷新时间与告警数均可持久显示。
- **G6 日常切换体验**：模型选择器可搜索、按服务商分组、展示思考能力/角色/最近使用，空态可引导到模型设置。
- **G7 安全与可迁移**：Key 默认脱敏、显示自动隐藏、复制可控；导出默认脱敏；备份/预览/导入可用。

### 5.2 设计原则

1. **omp 唯一真源，GUI schema 驱动**：不在前端硬编码 provider 名单、env 变量、api/discovery 枚举、endpoint type；通过 helper 从 catalog 导出，升级 omp 自动跟随。
2. **无损表示**：可选字段保持 `undefined`。UI 的默认值只作为 placeholder/建议，不写入保存结果。显式设置与继承默认在视觉上可区分，并提供「恢复继承」。
3. **渐进披露**：基础（连接、模型、测试）优先；高级（compat、headers、overrides、remoteCompaction、guardrail、extra）折叠但完整。
4. **一个意图一条路径**：内置接入 / 自定义网关 / 覆盖内置 / 本地引擎分别有专用入口和模板，不要求用户理解全部 schema 才能开始。
5. **反馈就地、持久、可执行**：输入框旁校验、保存前预检、原生错误回填字段、测试状态持久化、修复建议一键执行。
6. **复用现有原生能力**：角色/预设/策略继续写 `config.yml`；登录走内核 RPC；凭据导入导出复用 `omp auth`；不复制 omp 逻辑。
7. **不修改 vendor**：如确需新增 Bun helper，沿用 `settings-helper` 模式，仅新增 `providers-helper`，并保持隔离 `PI_CONFIG_ROOT`。

---

## 6. 目标信息架构与关键流程

### 6.1 信息架构

设置弹窗 › **模型与服务商**（保留现有元素但重组）：

```
┌ 顶部栏 ─────────────────────────────────────────────────────────────────────┐
│ 默认模型 [DeepSeek / deepseek-v4.1-flash           ▾]  ⟳ 分组/可搜索         │
│ 目录状态：● 正常 · 42 个对话模型 · 0 告警 · 上次刷新 2 分钟前  [刷新模型目录] │
├ 子标签 ─────────────────────────────────────────────────────────────────────┤
│ [服务商]  [模型目录]  [角色与预设]  [环境变量]  [诊断与备份]                 │
└────────────────────────────────────────────────────────────────────────────┘
```

**服务商标签页**（主从布局，窄屏二级导航）：

- 左侧列表（带搜索）：
  - `快捷接入` / `已配置`（自定义 + 已配置/已登录的内置 + 覆盖项，置顶）
  - `本地引擎`（Ollama/LM Studio/llama.cpp，显示检测状态）
  - `全部服务商`（按类别折叠：常用 / 订阅与 OAuth / 其他 API Key / 网关 / 云平台；可搜索 id、名称、env 变量）
  - 每行：图标、显示名、状态徽标（已登录/已配置/未配置/已停用/覆盖中/测试失败）、模型数、来源标识。
- 右侧详情：
  - 未配置的内置 provider：引导接卡（方式选择：API Key / OAuth 登录 / 终端登录回退；环境变量名；文档链接；「设为默认前先测试」）。
  - 已配置/自定义/覆盖 provider：统一详情页：
    1. 头部：图标、名称、id（可复制）、状态、启用开关、`测试连接`、`复制`、`删除`（确认）。
    2. 连接配置：协议、Base URL、认证（Key/Env/Command/None）、显示名、ID、覆盖提示。
    3. 模型：手动 / 发现 / 覆盖条目表格，统一在一个区块；支持搜索、多选、添加、从发现导入、设为默认。
    4. 高级设置（折叠分组）：端点类型、请求头、兼容性、模型覆盖、远程压缩、Guardrails、请求元数据、传输、extra。
    5. 底部：YAML 预览（只读）、上次测试结果/耗时、告警。

**模型目录标签页**：全部 `omp models --json --kind all` 的可搜索表格（provider/kind/能力/思考/上下文/成本/定价状态/来源）；支持按服务商、kind、能力筛选；每行设为默认/复制 selector/跳所属服务商；顶部告警条与发现失败列表（可展开原文、可复制）；刷新按钮显示时间与进度。

**角色与预设标签页**：把现有 `ModelRolesPanel` 从服务商页移出；保留现有角色、备用链、Advisor、prewalk 功能；新增策略摘要卡（`enabledModels`、`modelProviderOrder`、`modelPresets`、`modelRoleStorage` 当前值与跳转/编辑入口，P1）。

**环境变量标签页**：按服务商建议/已配置分组，支持 catalog 变量自动补全、显示哪些服务商会读取、系统环境变量同名的只读提示、批量粘贴 `.env`、脱敏与显示自动隐藏、复制值、复制变量名、删除确认。

**诊断与备份标签页**：`models.yml` 路径与打开按钮、只读 YAML 预览（Key 可遮罩切换）、备份列表（时间/服务商数/恢复）、导出配置/导入配置（脱敏默认）、`omp auth export/import` 入口（P2，终端警告）。

### 6.2 关键流程

**流程 A：内置 API Key 三步接入**
1. 设置 › 模型与服务商 › 服务商，默认展示常用服务商卡片（DeepSeek、Anthropic、OpenAI、Google Gemini、OpenRouter、Groq、Mistral、Ollama…）与搜索。
2. 点 DeepSeek「接入」→ 粘贴 Key（输入旁有「测试」按钮，走 Provider 详情草稿 test）。页面自动显示环境变量名 `DEEPSEEK_API_KEY`（来自 catalog）与存储位置说明；若检测到系统/已存在同名变量则提示将覆盖。
3. 点击「保存并启用」→ 写 `settings.env` → 预检 → 刷新目录/状态变「已配置」→ 可直接「设为默认」。

**流程 B：OAuth 登录**
1. 服务商目录中 `Anthropic / OpenAI Codex / GitHub Copilot / Google AI Ultra` 等显示「登录」按钮；点开详情确认登录账号可多账号。
2. 调用 RPC `get_login_providers` 获取 `{id,name,available,authenticated}`；已登录展示「已登录」与账号列表（`get_logout_accounts`）。
3. 点「登录」→ 内核 RPC `login` → `extension_ui_request`：`open_url` 用系统浏览器打开并展示说明/复制链接；`input` 弹输入框收集授权码/回调 URL；显示 progress；成功后 `refreshAfterLogin`、刷新目录、状态变已登录。
4. 若 RPC 返回需 secret/交互输入限制：展示解释与「在终端登录」按钮，启动应用内 CLI 终端（隔离 env 运行内嵌 Bun 的 `cli.ts login <provider>`），结束后提示回来刷新；不再提示本机 `omp login`。
5. 退出登录：`get_logout_accounts` 列表选择账号 → `logout` → 刷新状态与目录。

**流程 C：自定义网关（OpenAI 兼容）**
1. 服务商标签页右上「添加服务商」→ 选择模板：`OpenAI 兼容网关` / `Anthropic 兼容` / `本地引擎（自定义地址）` / `空白`。
2. 填 ID（默认占位 `my-gateway`，实时格式/重复/覆盖内置检查）、Base URL、API Key（或环境变量/无需认证）。
3. 点「读取模型列表」→ 自动设置/校验 `api: openai-completions`，探测并展示候选模型；勾选需要的模型（或直接开启 `discovery.type=openai-models-list` 动态发现）。
4. 测试连接（配置校验 + 发现/端点探测）→ 保存 → 「设为默认」。

**流程 D：本地引擎**
- 服务商目录「本地引擎」区块展示 Ollama / LM Studio / llama.cpp / Apple（如可用）检测状态与说明（默认无需配置，omp 自动发现）。
- 若未检测到，给启动提示/文档链接/「重试检测」；若需远程地址，点「自定义地址」→ 预填 `type/discovery/auth:none/baseUrl`，无需 Key，测试发现模型。

**流程 E：覆盖内置服务商**
- 内置 provider 详情（或操作菜单）→「覆盖默认行为」→ 创建同 id 覆盖项，表单默认只开放 `baseUrl / apiKey / headers / modelOverrides / compat / authHeader / disableStrictTools` 等，**不自动写 `api`、不写 `models`**；保存后显示「覆盖中」徽标，可「移除覆盖」恢复内置默认。
- 或已有自定义 id 与内置相同时提示「与内置服务商同名，将覆盖其配置」并给出「作为覆盖项继续 / 改名」。

**流程 F：模型管理/从发现导入**
- Provider 详情 › 模型区：表格视图；搜索；「添加模型」下拉（手动添加 / 从发现结果选择 / 粘贴 YAML/JSON）；「从发现结果选择」弹窗支持搜索、全选/反选、逐项展开上下文/能力/成本、仅添加勾选项。
- 每行模型操作：编辑（抽屉）、测试该模型、设为默认、复制 selector、删除。
- 编辑抽屉中字段分组 + 继承开关/占位符；保存后实时更新草稿与 YAML 预览。

---

## 7. 详细功能设计

> 优先级：P0 = 第一版必须；P1 = 第二版；P2 = 后续增强。

### 7.1 数据模型与 YAML 渲染（P0，基础底座）

**目标**：把 `settings.json.providers[]` 从「简化的默认值表单」升级为 `models.yml` 的**无损镜像**。

#### 7.1.1 扩展类型（`electron/store.ts` 与 `src/types.ts` 同步）

1. `CustomModelConfig` 增加（结构同 schema，均可选）：
   - `api`, `kind`, `baseUrl`, `headers`, `supportsTools`, `reasoning`, `thinking`, `input`, `imageInputDecoder`, `imageCountBudget`, `maxContextWindow`, `omitMaxOutputTokens`, `preferWebsockets`, `sideTurnCache`, `promptCache`, `premiumMultiplier`, `voice`, `speechFormats`, `tokenizer`, `snapcompactShape`, `contextPromotionTarget`, `compactionModel`, `remoteCompaction`, `cost`, `compat`。
2. `CustomProvider` 增加：`remoteCompaction`, `authHeader`, `disableStrictTools`, `guardrailIdentifier`, `guardrailVersion`, `guardrailTrace`, `requestMetadata`, `transport`；保留 `extra` 透传未知字段。
3. `OmpBuddySettings` 增加可选顶层：`providerIcons: Record<string,string>`, `fallbackImageCountBudget: number | "off"`（写入 `models.yml` 顶层；仅在用户设置时输出）。
4. 明确「显式值 vs 继承」：`undefined` = 不写 YAML；UI 用 `placeholder` 显示「默认（继承 omp/catalog）」或推荐值；提供「恢复继承默认」按钮清除字段。

#### 7.1.2 规范化与渲染规则修订

- `normalizeModel`：
  - 删除强制默认：不再补 `name/reasoning/contextWindow/maxTokens/input`；仅在用户设置时保留；数值字段仅做合法性校验（正数等），不做兜底填充。
  - `name` 允许为空/未设（若用户显式填了空串则省略）。
  - `cost` 允许部分字段（仅保留显式给出的合法非负数）。
  - 保留所有新字段；未知字段继续进 `extra`。
- `normalizeProvider`：
  - 保留新字段；`name` 仍仅 OmpBuddy 展示，不写 YAML；空字符串视为 `undefined`。
  - 未知字段进 `extra`；删除 provider 时也清理默认/角色引用由上层处理。
- `renderModelsYml`：
  - 仅输出存在（`!== undefined` 且非空串）的字段；**禁止**对模型写默认 `reasoning/input/contextWindow/maxTokens/name`。
  - 覆盖型 provider 不再推导默认 `api`：只有用户显式设置 `api` 或选择模板/明确需要时才输出；`models` 为空时不输出 `models` 键。
  - 模型级 `api/baseUrl/headers/...` 与 provider 级按字段输出；`extra` 中未识别字段原样输出；最后写顶层 `providerIcons` / `fallbackImageCountBudget`（若有）。
  - 输出顺序稳定（便于 diff 与测试）：`type, baseUrl, api, apiKey, auth, authHeader, headers, compat, discovery, models, modelOverrides, disableStrictTools, guardrail*, requestMetadata, remoteCompaction, transport, extra`。
  - 保持 `JSON.stringify` 作为标量/flow 值转义（与现有 YAML 解析兼容），并继续用原生 `omp models --json` 校验每个 fixture。
- `validateSettingsInput`：
  - 与 omp 规则对齐而不是另造规则：至少提供字段基本数据类型/非空；不再拒绝 omp 允许的模型 ID 字符（空白字符做警告而非硬错误）；覆盖型 provider 允许只有 `modelOverrides`/`headers` 等而无 `baseUrl`。
  - 区分 error（阻止保存）与 warning（可确认继续，如 `name` 为空、`maxTokens > contextWindow`、baseUrl 非 https 等）。
- `newProvider()` / 模板：
  - 「空白服务商」不预置 `api`（不写除非用户选择/模板明确设置）；「OpenAI 兼容网关」模板才设 `api: openai-completions`。
  - 覆盖型创建走独立函数，不带 `models`、不带默认 `api`。

#### 7.1.3 兼容旧配置

- 已有 `settings.json` 中旧版本自动补全的字段仍视为用户显式值（无法可靠区分），迁移时不擅自删除；UI 为每个字段提供「恢复继承/清除」。
- 新增 `models.yml` 顶层字段与所有新字段加入 `normalizeSettings`，保持旧文件可加载。
- 单元测试覆盖：render → `omp models --json` 原生 fixture（无告警）、既有默认值 fixture、只设部分字段不补默认、覆盖型不写 api、跨字段非法校验。

### 7.2 Provider 目录与内置服务商接入（P0，底座 + 工作流 A/B/D）

#### 7.2.1 新增 `providers-helper`（Bun，读取 omp catalog 元数据）

沿用 `electron/omp/settings-helper.ts` 的模式，新增 `electron/omp/providers-helper.ts` 和 `electron/omp/providers.ts` 包装器：

- action `catalog` 输出 JSON：
  - `providers`: 来自 `authProviders()`（`rules/auth/*.kdl`）与 `providerEntries()`/`providerEntry()`：
    - `id`, `name`, `connectedName`, `logo`, `loginGroup`, `envVars`（auth `env.vars` 或 provider entry `envVars`）, `loginKinds`（由 `login.kind`：`oauth-code | device-code | api-key`，无登录则空）, `apiKeyFormat`, `available`, `showInLoginList`, `disabled`, `local`（本地引擎集合或 endpoint 规则）, `defaultModel`, `category`（由前端按 id/规则映射或 helper 返回基础分类）, `authUrl`/`instructions`（可给接入页展示）。
  - `endpointTypes`: 来自 `endpointTypes()` 与 `endpointTypeAliases()`：`{ id, kind: "engine"|"gateway", aliases[] }`。
  - `apiValues`: 来自 schema bundle `ApiSchema` 或 catalog 常量；区分 chat 传输 / 判定与 runner。
  - `discoveryTypes`: 固定枚举 + 各类型适用选项 map。
  - `kinds`: `MODEL_KINDS`。
  - `thinkingEfforts`: `STANDARD_EFFORTS` + `THINKING_EFFORTS`。
  - `compatKeys`: 从 `AXES` wire 轴 / schema 提取 key 列表，前端维护中文说明表（可选项）。
- 主进程调用与缓存：首次打开模型设置或启动时获取一次，进程内缓存；helper 失败时回退到内置最小静态目录（仅常用列表 + 现有枚举），并提示「服务商目录读取失败，部分条目可能缺失」。
- 说明：不把这些元数据写进 `settings.json`，每次跟随 vendored omp 升级变化。

#### 7.2.2 服务商目录 UI

- 左侧分「快捷接入 / 已配置 / 本地引擎 / 全部服务商」；全部服务商按 `category` 分组，支持搜索（名称、id、环境变量名）。
- 每个内置 provider 计算状态：
  - `disabled`: `disabledProviders` 含 id；
  - `configured`: 存在 provider entry（覆盖）或在 `settings.env` 中存在其 env 变量（或系统 env 存在同名，主进程只返回 key 名是否存在，不返回值）或在 models 列表中已有其模型；
  - `authenticated`: RPC `get_login_providers` 返回 `authenticated` 或 `get_logout_accounts` 非空账号；
  - `hasModels`: `omp models --json` 中存在该 provider 的模型。
- 行内主要操作：
  - 未配置且支持 API Key：`填写 Key`（打开接入面板）。
  - 支持 OAuth/API-key 登录：`登录` / `已登录 › 管理账号`。
  - 已配置：`设为默认`、`覆盖配置…`、`停用`。
  - 本地引擎：`检测`/说明/`自定义地址`。
- 快捷接入面板（内联网格/模态）：
  - 显示 provider 图标/名称/说明、环境变量名（多变量时可选择/都填）、获取 Key 的链接（`authUrl` 或文档）；
  - 输入 Key：密码框、显示/隐藏（10s 自动隐藏）、去首尾空白、可见 ASCII 校验、错误提示；
  - 选项「写入环境变量 `DEEPSEEK_API_KEY`（推荐）」（默认，落到 `settings.env`）或「写入 models.yml 覆盖项（仅 OmpBuddy 内核）」（高级，给偏好/冲突说明）；
  - 按钮「测试」（草稿环境变量注入后跑 test）与「保存并启用」；
  - 若系统/已有环境变量同名：提示将覆盖并显示当前来源（值不显示）。
- 保存后：写 `settings.env`（或覆盖 provider）→ 现有 settings save 管线（预检、备份、重启内核）→ 刷新 catalog 与状态 → Toast 可点「设为默认」。

#### 7.2.3 OAuth 登录与账号管理

- 复用内核 RPC（`ompbuddy:kernel:command` 或封装新 bridge 方法）：
  - `get_login_providers` → 目录中标记登录方式与已登录状态；未配置的内置服务商即使尚未在 `omp models --json` 中，也可由 catalog `loginKinds` 显示「登录」。
  - `login`：使用现有 `extension_ui_request` 处理 `open_url`（系统浏览器打开 + 展示可复制链接/说明）与 `input`（带 label/placeholder 的输入弹窗，可取消并回传）；`onProgress` 通知以 toast/状态行展示；处理 600s 超时。
  - 如果内核未启动（无 workspace / 未 ready）：引导先打开一个工作区或提供「在终端登录」入口。
  - 需要 secret 输入或受限交互时：提示「该服务商登录需要终端交互」，提供「打开终端登录」——新建一个隔离环境的内嵌终端（复用 CliTerminal 能力）运行 `bun <omp-cli> login <providerId>`，退出后提示刷新状态/目录；不提示本机全局 `omp`。
  - `get_logout_accounts` / `logout`：服务商详情展示账号列表（email/org/active 等由 RPC 返回结构展示，具体字段按类型适配），退出登录后刷新状态/模型目录；若当前默认模型/会话在用该 provider，确认提示。
- 测试：无真实 OAuth 的自动化用例可 mock RPC 返回；手工验收用 `openai-codex`/`anthropic` 等有 `oauth-code` 的 provider（或按网络环境选可用项）。

### 7.3 自定义服务商编辑器（P0/P1）

#### 7.3.1 基础连接区

- `id`：实时校验（必填、`PROVIDER_ID_PATTERN`、与自定义重复忽略大小写、与内置同名提示覆盖）；提供「使用内置同名（覆盖）」入口；若被 `modelRoles.default`/`fallbackChains` 引用，改名/删除前提示影响。
- `name`：仅展示；placeholder = id。
- 模板：首次创建时选模板（空白 / OpenAI 兼容 / Anthropic 兼容 / Google Gemini 兼容 / Azure OpenAI / 本地引擎自定义地址）；模板仅预填合理字段（包括 `api`/`auth`/`discovery`），并明确告知模板生成的是普通自定义 provider。
- `api`：下拉展示全部 chat 协议（常用 5 个置顶，其他协议/判定协议折叠在「更多协议」），每项带一句说明和典型 baseUrl；允许不选（若模型级各自设置或走 `proxy`）；override 创建时不默认设置。
- `baseUrl`：URL 格式即时校验；非 http 协议或非回环 http 给出 warning；显示「接口路径预览」提示（如 OpenAI compatible → `/chat/completions`）；提供「探测端点」按钮：用当前草稿运行 validate/probe 并反馈。
- 凭据区（模式单选/分段）：
  - `直接填写 Key`：密码框 + 显示/隐藏（10s 自动隐藏）+ 去空白 + 可见字符校验 + 「测试」按钮；提示 key 将写入 `models.yml` 明文或建议改用环境变量。
  - `引用环境变量`：输入/选择变量名（catalog env 名 + 当前 `settings.env` 名自动补全）；实时检查该变量是否已在 `settings.env` 或系统 env 中定义：未定义则黄色警告「变量未定义时 omp 会把变量名当 Key 发送，导致 401」，提供「立即创建变量」按钮（切到环境变量或内联弹窗写 `settings.env`）。变量名格式校验；前缀说明 `models.yml` 会写 `apiKey: "VAR_NAME"`。
  - `命令型凭据`：`!` 开头校验；显示安全说明；测试时明确标注「元数据/校验模式不执行命令，仅校验语法」。
  - `无需认证`：显示说明。
  - `OAuth`：仅保留给高级/原生场景，明确提示「自定义服务商不会创建登录流程，需已有对应存储凭据；通常应选内置服务商登录」，避免误导。
  - 模式切换时保留已输入的 key（按模式分别保存在本地草稿 hidden state 中，切回恢复），不要直接清空。
- `authHeader` 开关：仅当非 Bearer 协议或用户展开高级时显示；说明用途。
- 覆盖型 provider 专属：顶部提示「正在覆盖内置服务商 `<id>` 的默认行为」；隐藏「手动模型」默认展开，引导使用 `modelOverrides`。

#### 7.3.2 模型区（手动 / 发现 / 覆盖统一）

- 顶部视图切换：
  - `手动模型 (n)`：用户声明 `models[]`。
  - `自动发现`：`discovery` 配置 + 当前发现结果；开关 + 类型下拉（带中文说明与典型地址/端口示例）+ `timeoutMs`（占位说明默认值）+ 仅适用 type 显示 `injectV1` / `advertisedReasoning`（中文说明 + tooltip）；`api/type` 缺失时即时提示「discovery 需要 api 或 type（proxy 除外）」，选择 discovery 类型时若 provider.type 为空可自动填入 implied type（如 ollama/lm-studio/llama.cpp/litellm/openrouter 对应）；显示上次发现状态/失败原因。
  - `覆盖 (n)`（仅覆盖型或已有 override）：`modelOverrides` 表格，按模型 id/通配符 key 编辑字段子集，支持通配符 `*` 说明（`gpt-6*`、`*/gpt-6*`）；提供「添加 override」选择内置模型（从目录或手输 id）与字段编辑抽屉。
- 模型表格（替代卡片堆）：
  - 列：模型 ID + 显示名、能力徽标（工具/图片/推理/thinking 档位）、上下文/最大输出、来源（手动/发现/覆盖）、状态（测试失败/默认使用/被角色引用）、操作。
  - 顶部：搜索框、`添加模型` 下拉（手动添加 / 从发现结果选择 / 粘贴 YAML/JSON）、排序。
  - 批量：从发现结果导入的弹窗（搜索、全选、多选、每项可展开详情、显示将写入的字段）；不再固定 50 条上限，使用虚拟滚动。
  - 行操作：编辑、测试该模型（若已实现 chat probe）、设为默认、分配到角色（打开小菜单选择 role）、复制 selector、删除（确认）。
  - `添加全部`改为「导入所选」；并新增选项「保留为自动发现（不固化）」提示，避免无意覆盖 catalog 更新。
- 从发现结果转换为手动模型（`modelFromRow`）：
  - 保留更多字段：`name/reasoning/thinking?/input/supportsTools?/contextWindow/maxTokens/cost/kind`；
  - 不强制把 `input` 填成 `["text","image"]`（若发现行没有则留空/按客户端默认显示占位）；不写无意义默认值；
  - 对内置 provider，优先建议用 `modelOverrides` 而不是新增 `models` 条目（提示两者差异）。

#### 7.3.3 模型编辑抽屉/弹窗（P0 基础字段，P1 全量）

分「常用 / 能力 / 高级」三组，所有字段带「继承默认（不写）」语义与清除按钮：

- 常用：`id`（必填）、`name`、`kind`（chat 默认，全部枚举）、`api`（继承 provider / 覆盖）、`contextWindow`、`maxContextWindow`（校验 ≥ contextWindow）、`maxTokens`、`input` 模态多选（text/image/audio/video，至少选一个或留空继承）、`supportsTools`、`reasoning`。
- 能力：`thinking`（开关 + mode 下拉 + efforts 多选 chips + defaultLevel + supportsDisplay/requiresEffort 高级）；`imageCountBudget`；`imageInputDecoder`（stb）；`cost`（input/output/cacheRead/cacheWrite 数值，单位 $/1M，placeholder 提示可留空）；`pricingStatus` 仅展示（来自目录）。
- 高级：`baseUrl` 覆盖、`headers` KV、`compat`（结构化常用 + JSON 模式）、`tokenizer`、`snapcompactShape`、`promptCache`、`premiumMultiplier`、`omitMaxOutputTokens`、`sideTurnCache`、`preferWebsockets`、`contextPromotionTarget`、`compactionModel`、`remoteCompaction`、`voice`/`speechFormats`（按 kind 显示）、`extra`。
- 交互："恢复继承"清除该字段；数值输入支持令牌快捷按钮（32K/64K/128K/200K/256K/1M、4K/8K/16K/32K/64K 等，参考 WorkBuddy 的 K/M 格式）；保存/取消；复制模型（生成唯一 id 或提示冲突）。

#### 7.3.4 高级设置区（结构化，不再只有 JSON）

- `端点类型 type`：下拉来自 helper `endpointTypes`（引擎/网关分组）；实时检查与 `discovery.type` 冲突（如 `type: openai` 与 `discovery.type: ollama`）并在字段下方提示，保存时原生校验兜底。
- `请求头 headers`：键值对编辑器（增删行、key 非空、`!command` 说明、敏感值默认掩码）；保留 JSON 查看切换。
- `compat`：常用开关表单（`maxTokensField`、`supportsDeveloperRole`、`supportsToolChoice`、`supportsStore`、`supportsUsageInStreaming`、`supportsReasoningEffort`、`thinkingFormat`、`reasoningContentField`、`extraBody`、`streamMarkupHealingPattern`、`whenThinking` 等），其余键通过「完整 JSON」保留；未知 key 保存后告警提示但不丢失。
- `modelOverrides`：表格化 key + 字段抽屉（同上模型字段子集，无 id）。
- 其他原生字段：`authHeader`、`disableStrictTools`、`remoteCompaction`、`guardrailIdentifier/Version/Trace`、`requestMetadata`、`transport`、`extra`（未知字段 JSON）；可通过分组的「显示全部原生字段」展开，避免默认界面过载。
- 全局顶层：`providerIcons`（每 provider 图标名/内置别名/本地路径；可默认使用 ModelVendorIcon）、`fallbackImageCountBudget`（数字或 off）放在诊断/目录或高级全局区。

### 7.4 测试、校验与诊断（P0/P1，底座 3）

#### 7.4.1 结构化测试/校验结果

扩展 `runOmpModels` 结果与 UI 类型：

```ts
interface ModelDiagnostic {
  severity: "error" | "warning" | "info";
  provider?: string;
  model?: string;
  field?: string;       // 如 baseUrl / apiKey / models[2].contextWindow
  entryType?: "provider" | "model" | "modelOverride" | "discovery" | "config";
  code: string;         // 如 INVALID_CONFIG / UNAUTHORIZED / ENV_MISSING / DISCOVERY_FAILED
  message: string;      // 面向用户文案
  raw?: string;         // omp 原始文本
  suggestion?: string;  // 可操作建议
}
```

- `OmpModelRow` 增加 `thinking?: string[]`, `pricingStatus?: string`, `compat?: Record<string, unknown>`；`toModelRow` 映射更多字段。
- 修正解析：从 `omp models` stderr 逐条提取并尝试解析 `Provider "x"`, `model "y"` 等前缀映射到 `provider/model`；无法解析的保留在 `raw` 中。
- `runOmpModels` 的 `validate`/`test` 返回 `diagnostics` 与兼容旧字段 `warnings/discoveryFailures/configInvalid`。

#### 7.4.2 测试分级

1. **配置校验**（已有）：临时 agentDir 写候选 `models.yml`（`validate` 把 discovery.timeoutMs 压 ≤1500ms）跑 `omp models --json`，不触网、不写真实 profile。
2. **端点/发现测试**：带 discovery 的 provider 用 `test`（原生发现路径，临时目录，超时 30s）；无 discovery 的 provider 保留主进程 `GET /models` 探测（补齐 api 路径规则、请求头、`authHeader`、env 解析、状态码分类）；明确展示每种结果语义（配置通过 / 端点可达无 `/models` / 命令型凭据未执行 / 环境变量缺失）。
3. **模型级聊天探测（P1）**：当用户针对某个模型点「测试该模型」或测试带 `models` 的 provider 时，向 `baseUrl` 发送一次最小请求（OpenAI-compatible: `POST /chat/completions` max_tokens=1；Anthropic: `POST /v1/messages` max_tokens=1；Google: `POST /v1beta/models/{id}:generateContent` 小内容；Responses: `/responses`），只判定 HTTP 状态与响应结构，不保留响应正文。捕获 401/403、404、400、429、5xx、超时、网络错误。UI 明确标注已发起一次计费请求。
   - 若实现成本/协议适配过高，先在 P1 只覆盖 3 个主流协议，其他回退第 2 级；命令型 key 不执行（与 omp 元数据路径一致）。
4. **测试状态持久化**：主进程新增 `<userData>/model-health.json`（或 settings 旁独立文件，避免污染 settings 保存）记录 `{ providerId: { status, errorCode?, message?, latencyMs?, testedAt, configHash } }`；草稿字段变化导致 `configHash` 不一致时 UI 标记「结果已过期」；服务商列表行显示迷你状态点（成功绿/失败红/未测灰）与 tooltip。
5. **保存前预检联动**：`settings:save` 保持现有 validate；校验失败时返回结构化诊断，前端定位到对应 provider/model 字段并展开详情；不再只显示一大段字符串。

#### 7.4.3 错误码与文案表

| code | 触发 | 文案建议 | 建议动作 |
|---|---|---|---|
| `CONFIG_INVALID` | models.yml schema/条目被跳过 | omp 判定配置无效并跳过：… | 定位字段并修正 |
| `ENV_MISSING` | 环境变量模式引用的变量未定义（测试/客户端预检） | 环境变量 `X` 未设置 | 一键创建/切换为直接填写 |
| `COMMAND_SKIPPED` | `!command` 凭据在元数据校验不执行 | 命令型凭据未在测试中执行，仅校验语法 | 保存后由内核实际请求验证 |
| `UNAUTHORIZED` | HTTP 401/403 | API Key 无效或无权限 | 检查/替换 Key，检查是否选错 provider |
| `NOT_FOUND` | HTTP 404，或模型 id 不存在 | 接口地址或模型 ID 不正确 | 核对 Base URL 路径（是否需要 `/v1`）与模型 ID |
| `RATE_LIMITED` | HTTP 429 | 请求过于频繁或额度不足 | 稍后重试/查看账单 |
| `TIMEOUT` | 请求/CLI 超时 | 服务响应超时 | 检查网络/代理/超时设置，重试 |
| `UNREACHABLE` / `NETWORK_UNAVAILABLE` | DNS/拒连/网络不可用/TLS | 无法连接到服务（详情） | 检查地址/网络/代理/证书 |
| `REQUEST_REJECTED` | HTTP 400/422、无效参数、兼容性错误 | 服务拒绝了测试请求 | 检查协议类型与 compat 设置 |
| `INVALID_RESPONSE` | 响应不是预期 JSON/结构 | 服务返回了无效响应 | 检查 Base URL 是否指向正确的 API |
| `DISCOVERY_FAILED` | `Warning: <provider> model discovery failed (...)` | 模型发现失败（状态码/详情） | 检查地址/服务是否启动/认证/发现类型 |

#### 7.4.4 诊断与配置可见性

- 模型目录顶部状态：模型总数、告警数、发现失败数、上次刷新时间、是否使用缓存；告警可展开为卡片列表（每条含 provider、原文、复制、跳转对应服务商）。
- 诊断与备份：`models.yml` 预览（与磁盘生成结果一致；默认 key 打码，可切换明文）、路径、在文件夹中显示；备份列表（时间戳/服务商数/一键恢复，确认）；`重新校验当前配置`（不保存）显示结果。
- 解析 config.yml 中 `disabledProviders` 来源（global/project）在列表/详情标注，避免用户误以为丢失。

### 7.5 环境变量与凭据（P0/P1）

- 列表结构：
  - 按「已配置」分组，行显示变量名（mono）、被哪些内置/自定义服务的 `apiKey` 引用或 catalog 对应（反向索引）、值掩码（`sk-••••a1b2` 或 `已隐藏`）、来源标签（`settings.env` / 系统环境变量只读存在）、操作（显示/隐藏 10s 自动隐藏、复制、删除确认）。
  - 新增行自动补全：输入时展示 catalog env 变量候选（如 `DEEPSEEK_API_KEY`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY`、`OPENROUTER_API_KEY` 等，来自 helper 的 provider `envVars` + 常用搜索变量列表）；选中后显示对应服务商名称。
  - 「批量粘贴 `.env`」：解析 `KEY=VALUE` 行、忽略注释/空行，预览冲突/非法项后合并。
  - 与系统环境变量同名：提示系统中已存在（主进程可检查 `process.env` 存在性，只显示存在不显示值），说明 `settings.env` 会注入内核并覆盖/优先（按 buildKernelEnv 实际行为写文案）。
  - 显示「这些变量注入内嵌内核与 omp CLI 子进程，不等同于 models.yml apiKey」，并给「哪些服务商未配置 Key」快捷接入链接。
- 每次修改 Key 后由 provider 快捷接入自动写对应 env 变量；删除被引用变量时提示影响。
- 安全：值永不写日志/错误/导出；复制可提示已复制但不回显；截屏防护不做。

### 7.6 模型选择器与管理入口（P1）

`ModelPicker` 升级：

- 打开自动聚焦搜索框；用 RPC `get_model_picker` 传 `query`（若 RPC 支持动态过滤则输入时防抖查询；否则本地过滤已返回列表）；不再硬编码 limit 500 或在结果中提示已截断。
- 分组展示：常用/最近（如 `recent` 计数支持）、按 provider 分组（provider 图标 + 显示名 + 状态），当前模型打勾；行内显示模型名、ID、能力小徽标（思考档位 `thinking[]`、上下文、角色标签 `roles`）；`thinkingLevel` 当前值。
- 空态：不再显示「还没有配置自定义模型」；显示「还没有可用模型」+「配置模型服务」按钮。
- 键盘：↑/↓ 移动、Enter 选择、Esc 关闭；底部「管理模型…」保留并新增「刷新模型目录」；错误态可重试。
- 若当前模型所属 provider 被停用/凭据缺失：列表不会返回它，但设置页与选择器空态给出提示（目前选中模型标识仍可显示）。
- NewTask/Chat 中模型切换后继续走 `set_model`；不在选择器内做 `modelRoles.default`（仅设置页/角色页设置默认）。

### 7.7 角色、预设与策略（P1/P2）

- 现有 `ModelRolesPanel` 整体迁移到独立标签页；移除 Hero 中的重复 default 编辑（Hero 只读展示 + 跳转/快速改），避免双入口。
- 角色模型下拉增强：分组/搜索/状态（可用/未配置凭据/已停用/被 `enabledModels` 排除）；不可用模型置灰并说明原因；支持 `@role`、通配/原始 selector 保留现有能力。
- 新增策略摘要卡：
  - `enabledModels`（显示当前范围与条目数，跳 omp 设置或简单列编辑）P2；
  - `modelProviderOrder`（显示顺序，支持上下移动写 settings-helper）P2；
  - `modelPresets` / `modelPreset`（只读摘要 + 名称列表 + 跳 omp 设置）P2；是否提供完整预设编辑器单列评估（不重复造轮子）；
  - `modelRoleStorage` 提示保留。
- 禁用 provider/删除模型前检查 `modelRoles.default`、其他角色、`fallbackChains` 引用，给出引用列表与「同时更换」选项。

### 7.8 导入 / 导出 / 备份（P1/P2）

- **导出 JSON（P1）**：结构 `{ version: 1, exportedAt, providers, env?, providerIcons?, fallbackImageCountBudget? }`；默认脱敏（`apiKey`、headers 敏感值、`compat.extraBody`、模型 `extra` 疑似密钥、env 值）；勾选「包含密钥」需二次确认并提示明文风险。
- **导入 JSON（P1）**：解析 → 与当前配置 diff 预览（新增/覆盖/冲突/与内置同名）→ 选择合并策略 → 走现有保存管线（表单校验 + omp validate + 备份）。
- **导入 `models.yml`（P1/P2）**：通过 helper 调用 omp schema/规范化解析为 `providers` 等结构（保留未知字段到 extra/顶层扩展），预览后导入；导出 `models.yml` 用现有生成器或直接下载当前文件。
- **备份列表/恢复（P1）**：列出 `backups/models/` 快照（时间、服务商数、默认模型），支持预览摘要与恢复（先备份当前再恢复+预检）；`last-good.json` 状态展示。
- **凭据迁移（P2）**：提供 `omp auth export/import/key` 入口（内嵌终端/文件选择），明确警告 refresh token 明文与跨机失效风险，不自行读写 `agent.db`。

### 7.9 安全、国际化、可访问性与性能

- **安全**：沿用 `sanitizeModelText` 脱敏并扩展到新错误/诊断；前端 Key 显示 10s 自动隐藏；不把完整 Key 放入 DOM title/aria；导出脱敏；日志不打印请求头/Key；错误消息截断但可复制原文前先脱敏。P1 可评估对 `settings.json` 里的 `apiKey`/`env` 值使用 `safeStorage` 加密（models.yml 仍需可解析值，保持明文或环境变量名；迁移需谨慎，列为独立子项）。
- **i18n**：所有新增文案进 `src/locales/*` 与 `electron/locales/*`，中英齐全；字段名保留英文同时给中文 label/说明（例如 `timeoutMs（发现超时，毫秒）`）。
- **可访问性**：表单 label 关联、错误 `aria-describedby`/`aria-invalid`、按钮 aria-label、对话框焦点锁定与 Esc 处理、状态 `role=status`/`aria-live`、列表键盘导航。
- **性能**：provider catalog 缓存；`omp models --json` 结果缓存并在模型页复用；长列表（>100 模型/provider）虚拟滚动/分页；搜索前端过滤；草稿校验 debounce；测试/校验显式 loading 且避免并发重复触发；保存只重启一次内核。

---

## 8. 技术实现方案

### 8.1 主进程 / 数据层

| 模块 | 改造 |
|---|---|
| `electron/store.ts` | 扩展 `CustomProvider` / `CustomModelConfig` / `OmpBuddySettings`；`normalizeModel` 去默认值；`renderModelsYml` 仅输出显式字段 + 顶层字段 + 覆盖型不推导 api；`validateSettingsInput` 对齐 omp（error/warning 分离）；备份保留现有机制 |
| `electron/omp/providers.ts`（新） | 启动/按需调用 `providers-helper.js`，返回并缓存 `ProviderCatalog`；helper 超时/失败回退 |
| `electron/omp/providers-helper.ts`（新） | Bun 入口，从 `@oh-my-pi/pi-catalog`（通过相对源码 import，沿用 settings-helper 加载方式）导出 provider 元数据、endpointTypes、api 列表、discovery、kinds、efforts、compat keys |
| `electron/omp/models.ts` | `OmpModelRow` 扩展 `thinking/pricingStatus/compat`；解析诊断结构化；test 支持目标模型/探测模式；保留现有临时目录 validate 与安全脱敏；超时/错误码完善 |
| `electron/omp/model-health.ts`（新） | 读写 `<userData>/model-health.json`，测试结果按 provider configHash 缓存；压测/清理策略（最多记录当前 providers + 最近 N） |
| `electron/omp/auth.ts`（新，可选） | 封装内核 RPC 登录/登出（或直接复用 `ompbuddy:kernel:command`）+ 启动隔离终端登录入口（需 spawn 内嵌 cli.ts + PTY/现有终端能力） |
| `electron/main.ts` | 新增 IPC：catalog、health、preview/render、export/import、backups、terminal-login；扩展 `omp-models:run`；save 返回结构化诊断；将模型 helper 调用与现有 settings-helper 风格统一 |
| `electron/preload.ts` / `src/bridge.ts` | 新 API 方法与类型 |

### 8.2 IPC 接口草案

| 通道 | 入参 | 返回 | 说明 |
|---|---|---|---|
| `ompbuddy:omp-providers:catalog`（新） | 无 | `IpcResult<ProviderCatalog>` | 内置服务商元数据、endpointTypes、api/discovery/kinds/efforts |
| `ompbuddy:omp-models:run`（扩展） | `OmpModelsRunRequest` 增加 `targetModel?`, `probeMode?: "auto"\|"config"\|"endpoint"\|"chat"`, `env?`, `workspace?` | `OmpModelsRunResult` 增加 `diagnostics: ModelDiagnostic[]`, `models[].thinking`, `models[].pricingStatus`, `models[].compat` | list/refresh/validate/test |
| `ompbuddy:omp-auth:login`（新或直接用 kernel command） | `providerId` | `{ providerId }` / error | 代理内核 RPC，确保扩展 UI 请求路由已有处理；也可前端直接用 `ompbuddy:kernel:command` |
| `ompbuddy:omp-auth:logout` / `accounts` / `providers` | `providerId` / `credentialId` | 对应结果 | 或复用 kernel command |
| `ompbuddy:omp-auth:open-terminal-login`（P1） | `providerId` | `{ started }` | 启动隔离环境内嵌终端执行 `login <provider>` |
| `ompbuddy:model-health:get` / `set`（新） | 无 / `{providerId, result}` | health map / ok | 测试结果持久化与失效 |
| `ompbuddy:models:render`（新） | `providers`, `providerIcons?`, `fallbackImageCountBudget?` | `{ yaml, warnings? }` | 设置页 YAML 预览（只读、可遮罩） |
| `ompbuddy:models:export` / `import`（P1） | `{ filePath?, includeSecrets?, format: "json"\|"yaml" }` / `{ filePath, format }` | 路径 / `{ providers, warnings }` | 使用系统保存/打开对话框；后端脱敏/解析校验；导入后仍走保存管线 |
| `ompbuddy:models:backups:list` / `restore`（P1） | 无 / `{ file }` | 列表 / `Settings` | 读取 `backups/models`；恢复前备份当前并预检 |
| `ompbuddy:models:open-file`（P1） | `"models.yml" \| "settings.json" \| "backups"` | ok | 用系统打开/显示文件夹 |

所有通道沿用 `IpcResult<T>`，renderer/electron 类型手工同步并增加契约测试。

### 8.3 前端拆分

将 1195 行的 `ModelsSettingsPanel.tsx` 拆分为可维护组件：

- `ModelSettingsShell.tsx`（顶部栏 + 标签页 + 保存草稿协调）
- `ProvidersPanel.tsx`（左侧导航 + 详情路由）
- `ProviderCatalogQuickSetup.tsx`（内置快捷接入/OAuth/登录状态）
- `ProviderDetail.tsx`（连接/凭据/测试/高级）
- `ProviderModelsSection.tsx`（模型表格、发现、覆盖）
- `ModelEditDrawer.tsx`（模型/override 字段编辑）
- `ProviderAdvancedSection.tsx`（headers/compat/overrides/原生字段）
- `ModelCatalogPanel.tsx`、`EnvVarsPanel.tsx`、`DiagnosticsPanel.tsx`
- `src/lib/modelSchema.ts`（字段说明/默认提示/工具函数）、`src/lib/modelErrors.ts`（错误码/诊断解析展示）
- 保留 `ModelRolesPanel.tsx` 独立标签页。

状态管理仍用现有 `SettingsModal` 草稿机制，但拆分出 `useModelDraft`/per-provider dirty 计算；测试/health 通过主进程读取而非纯 UI state。

### 8.4 测试计划

- 单元测试（`tests/core.test.cjs` 扩展或新增 `tests/models*.test.cjs`）：
  - `normalizeModel/normalizeProvider/renderModelsYml` 无损往返：只填 id、只填覆盖字段、partial cost、thinking、headers、modelOverrides 通配、顶层字段、覆盖型不写 api；
  - `OmpModelRow` 映射 `thinking/pricingStatus/compat`；
  - 诊断解析：各类 `omp models` stderr 文本 → `ModelDiagnostic`；新增错误码映射；
  - `envEntries` 校验与 `.env` 解析；
  - helper catalog 输出快照（字段存在性/数量范围，不硬编码易变数量）；
  - health 存储与 configHash 失效；
  - export 脱敏（apiKey/headers/extraBody/env）。
- 集成 fixture：生成 YAML 后用内嵌 Bun 跑 `omp models --json` 断言无告警（沿用现有 `runOmpModels` 测试方式），新增覆盖新字段的 fixture。
- 手工/自动化 UI：关键流程 AC 列表。

---

## 9. 路线图与工作量估算

| 阶段 | 内容 | 依赖 | 预估 |
|---|---|---|---|
| **M0 底座** | 数据模型扩展、去默认值、render 无损、顶层字段、类型同步；单测/fixture | — | 1.5 天 |
| **M1 Provider 元数据 + 目录** | `providers-helper` + `providers.ts` + catalog IPC；服务商目录 UI + 状态徽标 + 搜索/分类；内置 API Key 快捷接入（写 env）+ 测试/保存联动 | M0 | 2.5 天 |
| **M2 OAuth 登录/登出** | 接 `get_login_providers/login/logout` + `extension_ui_request` 交互 + 账号管理；终端登录回退入口；提示文案修正 | M1 | 1.5 天 |
| **M3 自定义服务商编辑器重构** | 模板/覆盖内置流程、api 全量下拉、baseUrl 校验/提示、凭据四模式（保留 key、env 存在校验、内联创建）、discovery 配置增强、高级结构化字段（headers/compat/overrides/原生字段） | M0/M1 | 3 天 |
| **M4 模型管理与发现导入** | 模型表格/搜索/批量、发现结果多选搜索导入、模型编辑抽屉（基础字段 + 能力 + cost）、modelOverrides 编辑、设为默认/复制 | M3 | 2.5 天 |
| **M5 测试/诊断/目录** | 诊断结构调整、错误码/文案、health 持久化、服务商行状态、模型目录标签页、YAML 预览、告警卡片、备份 UI、测试（含 P1 chat probe 可选） | M0/M1 | 2.5 天 |
| **M6 模型选择器与角色/策略** | ModelPicker 搜索/分组/能力/键盘/空态；ModelRolesPanel 迁标签页、去重 default、不可用原因、策略摘要（少量） | M1/M5 | 1.5 天 |
| **M7 环境变量升级** | catalog 自动补全、反向引用、掩码/自动隐藏/复制、`.env` 批量粘贴、系统 env 提示 | M1 | 1 天 |
| **M8 导入导出/备份/收尾** | JSON/YAML 导入导出脱敏、备份恢复、i18n/可访问性、文档更新、回归测试 | M1–M7 | 2 天 |

- **P0（建议第一迭代）**：M0、M1、M2、M3 基础部分、M4 基础、M5 基础、M6 ModelPicker、M7 基础。
- **P1**：M3 全量高级、M4 全量、M5 chat probe、M6 策略、M8 导入导出/备份恢复。
- **P2**：`modelPresets` 编辑器、`modelProviderOrder` 拖拽、`enabledModels` 可视化、`safeStorage` 加密、`omp auth` 凭据迁移、扩展 provider 展示。

---

## 10. 验收标准

| 编号 | 场景 | 验收 |
|---|---|---|
| AC-01 | 全新配置打开模型设置 | 服务商目录展示 DeepSeek/OpenAI/Anthropic/Gemini/OpenRouter/Ollama 等（来自 catalog），状态「未配置」；搜索可找到并按类别分组 |
| AC-02 | 内置 API Key 三步接入 | 选择 DeepSeek → 粘贴 Key（自动去空白/格式校验）→ 测试成功/保存；`settings.env.DEEPSEEK_API_KEY` 写入；模型目录刷新出现 DeepSeek 模型；服务商显示「已配置」；无需手动输入环境变量名 |
| AC-03 | 环境变量不存在提示 | 自定义 provider 选「引用环境变量」填 `NOT_SET_KEY`：字段实时警告且测试报 `ENV_MISSING`；点「立即创建变量」写入后测试通过 |
| AC-04 | OAuth 登录 | 支持 OAuth 的内置 provider 点击登录触发浏览器 `open_url`/输入框，成功后显示「已登录」、账号可列出、退出后状态回退；无需隐藏 secret 的 provider 全流程 GUI 完成；受限 provider 显示终端回退说明且不误导本机 `omp login` |
| AC-05 | 自定义网关 | 选 OpenAI 兼容模板填 id/BaseURL/Key → 测试发现模型 → 保存后 `omp models --json` 无告警且模型出现在目录与默认模型下拉 |
| AC-06 | 本地引擎 | 本地引擎区块显示 Ollama/LM Studio 状态；对未运行引擎给启动提示/重试；自定义本地地址预填 `discovery`/`auth:none` 并测试通过 |
| AC-07 | 无损模型字段 | 仅填模型 `id` 保存：生成的 `models.yml` 该条仅含 `id`，不出现 `name/reasoning/input/contextWindow/maxTokens`；内核目录仍由 catalog 给出正确元数据 |
| AC-08 | 覆盖内置 | 对 `anthropic` 创建覆盖项只填 `baseUrl` + `modelOverrides`：不生成 `api: openai-completions`、不生成 `models`；保存通过原生校验并显示「覆盖中」；移除覆盖可恢复 |
| AC-09 | 全字段往返 | 模型配置 `thinking`、`cost`、`supportsTools`、`maxContextWindow`、`headers`、`compat`、`modelOverrides` 通配键、`providerIcons`、`fallbackImageCountBudget`：YAML 输出完整，`omp models --json` 无告警且字段/合并结果符合预期 |
| AC-10 | 模型编辑器 | 编辑抽屉可设置能力/思考强度/成本/上下文/最大输出/上下文扩展/兼容项/继承清除；不在前端硬编码默认值；保存后 YAML 预览即时一致 |
| AC-11 | 发现模型导入 | 发现 80+ 模型时可搜索、多选、展开预览；只添加勾选项；不丢 `thinking/cost/supportsTools`（发现行提供时）；不会把所有发现项默认强制覆盖为手动模型 |
| AC-12 | 错误定位 | 发送非法配置（如 `type: openai` + `discovery.type: ollama`、`maxContextWindow < contextWindow`）：字段即时提示；原生校验失败时诊断定位到对应 provider/model 字段并展开详情，阻止保存 |
| AC-13 | 测试持久化 | 测试失败后切换服务商/关闭重开设置，行仍显示失败徽标与上次时间；修改该 provider 任一配置后徽标变为「结果已过期/未测」；重新测试成功清除 |
| AC-14 | 错误分类 | 模拟 401/404/429/超时/DNS/坏 URL/无效响应，分别显示对应中文错误码文案与建议；stderr 与导出均脱敏 |
| AC-15 | 模型目录诊断 | 可搜索/筛选目录模型，显示思考档位、能力、kind、来源；刷新显示耗时与上次时间；告警可展开、复制、跳转 provider；显示 `models.yml` 路径并可打开 |
| AC-16 | 预览/备份/恢复 | YAML 预览与磁盘文件一致（Key 默认遮罩）；备份列表显示最近 10 份，一键恢复前确认且先备份当前配置；恢复走预检 |
| AC-17 | 环境变量管理 | 输入时出现 catalog 变量补全；已配置行显示被哪个 provider 引用；值默认掩码，显示后 10s 自动隐藏；可复制；`.env` 批量粘贴预览冲突；系统同名变量有提示 |
| AC-18 | 模型选择器 | 打开聚焦搜索；可按 provider 分组/搜索/最近使用；展示 thinking 档位/角色/上下文徽标；上下键+Enter 切换；无模型时 CTA 跳模型设置；空态不再说「自定义模型」 |
| AC-19 | 停用/删除保护 | 停用或删除被 `modelRoles.default` / 其他角色 / `fallbackChains` 引用的 provider/模型时，提示具体引用并阻止或提供替换选择；确认后配置合法 |
| AC-20 | 导出脱敏 | 默认导出不含 Key、敏感 header、`extraBody`、env 值；勾选包含密钥需二次确认；导入预览冲突并合并成功 |
| AC-21 | 模型角色/迁移 | 现有角色/备用链功能不回归；默认模型仅一个主编辑入口（Hero 与角色页不再重复可编辑互相覆盖）；窄屏布局可用 |
| AC-22 | 自动化 | 新增单测与原生 fixture 全绿；`npm run typecheck`、`npm test` 通过；i18n 测试通过 |

---

## 11. 风险与开放问题

1. **omp 升级 schema 漂移**：`models.yml` 字段与 catalog 元数据来自 vendored omp。通过 providers-helper 动态导出 + 无损 `extra` 透传 + 保存前原生 validate + fixture 测试降低风险；升级 omp 时需跑模型 fixture 回归。
2. **旧配置默认值迁移**：旧版写入的默认字段无法区分「用户有意」与「系统补全」。方案保留旧值并提供逐字段「恢复继承」；不擅自剥离，避免行为突变。可在后续版本按用户操作逐步净化。
3. **OAuth 在桌面端的限制**：RPC `login` 需要内核就绪；部分 provider 需要 secret/前置交互，RPC 模式拒绝。需提供隔离终端回退（不能用本机全局 `omp`）。另外登录后需刷新内核模型目录与 `models.db`（`refreshAfterLogin` 已处理部分，CLI/目录需再刷）。
4. **测试网络与内核不一致**：主进程 `fetch` 未必遵循 omp 的 `PI_PROXY` / `HTTPS_PROXY` / 自定义 CA 与 SDK 行为。P0 先保证现有探测并明确展示差异；P1 评估把探测移到 Bun helper 或复用内核通道，保证与真实请求同源。
5. **保存与内核重启**：修改 providers/env 会 `disposeKernel()` 重启；测试/保存时若内核有运行中任务会打断。维持现状，但 UI 需在保存确认/提示中说明并在测试中不与保存并发。
6. **密钥存储**：`settings.json` / `models.yml` 仍可能明文（环境变量名模式可避免写入 models.yml）。P1 评估 `safeStorage` 加密 settings 中的密钥与 env（运行时解密注入），但 `models.yml` 若直接写字面量 Key 必须可被 omp 读取，需在 UI 明确提示或引导环境变量模式；导出始终默认脱敏。
7. **helper 依赖 vendored 内部模块路径**：`settings-helper` 已验证可解析；新增 helper 需随 `scripts/build.mjs` 编译并在 `assertVendorReady`/fresh clone 流程中验证。若 helper 失败，前端回退静态目录但会缺少新 provider。
8. **模型聊天探测的成本与协议适配**：P1 只对主流协议实现，需明确标注可能产生费用；对未知协议/命令型凭据回退端点探测。
9. **Provider 图标**：catalog 可提供 `logo` 与 `providerIcons`，但前端已有 `ModelVendorIcon` 的独立 SVG 映射；需要统一策略（优先自带图标，缺失用 catalog logo 或字母头像）。
10. **`enabledModels` / `modelPresets` 等策略是否自建编辑器**：建议 P2 只做摘要与跳转，避免与 `OmpSettingsPanel` 漂移；若用户反馈强烈再评估轻量编辑器。

---

## 12. 附录：关键参考索引

### A. omp 源码与文档

- Schema：`vendor/oh-my-pi/packages/coding-agent/src/config/models-config-schema-bundle.ts`（`ModelDefinitionSchema`、`ModelOverrideSchema`、`ProviderConfigSchema`、`ProviderDiscoverySchema`、顶层 `ModelsConfigSchema`）
- 校验/跳过：`vendor/oh-my-pi/packages/coding-agent/src/config/models-config.ts`（`validateProviderConfiguration`、`dropInvalidModelsConfigEntries`、`normalizeModelsConfig`）
- 凭据解析：`vendor/oh-my-pi/packages/coding-agent/src/config/resolve-config-value.ts`、`packages/ai/src/env-api-key.ts`
- 端点类型：`vendor/oh-my-pi/packages/coding-agent/src/config/provider-endpoint-type.ts`
- `omp models` CLI：`vendor/oh-my-pi/packages/coding-agent/src/cli/models-cli.ts`
- 登录/凭据：`vendor/oh-my-pi/packages/coding-agent/src/commands/login.ts`、`cli/login-cli.ts`、`commands/auth.ts`、`modes/rpc/rpc-mode.ts`（`get_login_providers` ~3406、`login` ~3420、`logout` ~3475）
- Catalog 元数据：`vendor/oh-my-pi/packages/catalog/src/compat/auth.ts`、`providers.ts`、`rules/auth/*.kdl`、`rules/providers/*.kdl`
- 文档：`vendor/oh-my-pi/docs/models.md`、`providers.md`、`environment-variables.md`、`secrets.md`、`site/src/docs/pages/models/custom-models.mdx`、`providers.mdx`

### B. OmpBuddy 当前实现

- `electron/store.ts`：`CustomModelConfig`/`CustomProvider`（38-74）、`normalizeProvider`（185-220）、`normalizeModel`（131-157）、`renderModelsYml`（441-488）、`validateSettingsInput`（319-379）、备份（675-703）
- `electron/omp/models.ts`：`OmpModelRow`（23-34）、`parseOmpModelsOutput`（138-190）、`resolveProbeApiKey`（205-227）、`probeProviderEndpoint`（272-367）、`runOmpModels`（440-564）
- `electron/main.ts`：settings save 预检/备份/回滚（887-933）、`ompbuddy:omp-models:run`（953-988）
- `src/components/ModelsSettingsPanel.tsx`：默认模型 Hero（463-518）、角色面板（520-535）、服务商主从（537-1102）、模型卡片（793-880）、自动发现（883-1002）、高级（1027-1097）、环境变量（1104-1189）
- `src/components/ModelPicker.tsx`（全文件）；`src/components/ModelRolesPanel.tsx`；`src/components/OmpSettingsPanel.tsx`
- 测试：`tests/core.test.cjs`（128-417 模型相关）

### C. WorkBuddy 提取文件（本机）

- `C:\Program Files\WorkBuddy\versions\5.13.2\resources\app.asar`
  - `renderer/assets/ModelsSettingsPanel-CkSAnd0m.js`
  - `renderer/assets/zh-cn-BLpttwtC.js`（`settings.models.*`）
- 调研摘录：自定义模型存储为 `models.json`；表单由 provider 配置驱动；测试连接错误码 9 类；列表行内测试/失败徽标；重复模型覆盖确认；Token 预设与能力 tooltip。

---

*本方案由调研整理，未改动任何代码。后续实施建议先评审 M0（数据模型/渲染规则）与 M1（Provider 目录 + 快捷接入）的范围，再按里程碑拆分 issue。*
