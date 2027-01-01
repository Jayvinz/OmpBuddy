# OmpBuddy 自定义模型配置与管理 PRD

- 状态：草稿（待评审）
- 范围：OmpBuddy 桌面端模型配置 GUI（服务商/模型/默认模型/登录/刷新/导入导出/诊断）
- 设计原则：**以 omp 原生实现为唯一真源，GUI 只做壳与编辑器**；对齐 vendored omp 19.8.16
- 参考：omp 原生模型管理（基线，必须一致）、WorkBuddy 模型管理、CC Switch（交互参照）
- 关联代码：`electron/store.ts`、`electron/main.ts`、`electron/omp/settings.ts`、`electron/omp/kernel.ts`、`src/components/SettingsModal.tsx`、`src/components/OmpSettingsPanel.tsx`、`src/components/ModelPicker.tsx`、`src/App.tsx`、`src/types.ts`、`src/bridge.ts`、`electron/preload.ts`、`docs/configuration.md`
- omp 原生依据（`vendor/oh-my-pi/packages/coding-agent/src/`）：
  - `config/models-config-schema-bundle.ts`、`config/models-config.ts`：`models.yml` schema、规范化与校验
  - `config/model-discovery.ts`：provider 模型发现与错误分类
  - `config/model-settings.ts`：`config.yml` 模型策略键（`modelRoles`、`disabledProviders`、`enabledModels`、`modelPresets`、`modelPreset`、`modelProviderOrder`、`modelRoleStorage`、`models.*` 等）
  - `config/resolve-config-value.ts`：`apiKey`/`headers` 的值解析（字面量 / 环境变量名 / `!command`）
  - `config/provider-endpoint-type.ts`：provider `type` 与 `discovery.type` 的引擎推导/冲突规则
  - `cli/models-cli.ts`、`commands/models.ts`：`omp models [ls|find|refresh] --json`
  - `commands/auth.ts`：`omp auth export/import/key`（凭据库 `agent.db`）
  - `modes/rpc/rpc-mode.ts`、`modes/rpc/wire/commands.ts`：`get_available_models`、`get_model_picker`、`set_model`、`get_login_providers`、`login`、`get_logout_accounts`、`logout`
  - `config/model-resolver.ts`：默认模型角色 `modelRoles.default`（`DEFAULT_MODEL_ROLE`）

---

## 1. 背景与现状

OmpBuddy 已能把 `settings.json.providers[]` 渲染成 `<profile>/omp/agent/models.yml`，内嵌 omp 内核据此加载模型；`App.tsx` 的 `ModelPicker` 已调用 RPC `get_model_picker` / `set_model`。但 GUI 只暴露了 `models.yml` 的一个子集，且绕开了 omp 的多项原生管理能力，还自造了一些原生不存在的概念。

### 1.1 现状（代码证据）

| 现状 | 位置 | 问题 |
|---|---|---|
| 服务商表单为平铺卡片：服务 ID、显示名、Base URL、API 类型 4 选 1、明文 password 框、模型列表 | `src/components/SettingsModal.tsx:437-530` | 无分组、无校验反馈、无测试；不支持原生 `type`/`discovery`/`headers`/`auth`/`modelOverrides`/`compat` |
| 模型列表是竖线分隔文本 | `SettingsModal.tsx:129-176, 520-526` | 易写错；无法表达 `input` 模态、`cost`、`compat`；`renderModelsYml` 写死 `input: [text, image]` |
| 默认模型存在 `settings.json.defaultModel`，用 `--model` 传给内核 | `electron/store.ts`、`electron/main.ts:...`、`App.tsx` | 与 omp 原生 `config.yml.modelRoles.default` / `modelPreset` 形成**双真源**；改默认模型要重启内核 |
| 每次改 `providers`/`defaultModel`/`env` 直接 `disposeKernel` 重启，无预检、无回滚 | `electron/main.ts:632-656`、`src/App.tsx:1859-1900` | 错误配置直接打断当前会话；omp 的加载告警不可见 |
| 未接 `omp models --json` / `omp models refresh` | — | 模型目录/发现缓存状态不可见；无「刷新模型目录」 |
| 未接 RPC `get_login_providers`/`login`/`logout` | — | 内置 OAuth 服务商无法在 GUI 登录 |
| 服务商停用无原生语义设计 | — | 应使用 omp `config.yml.disabledProviders`（对自定义与内置统一） |
| 自造 `apiKeyEnv` 等字段设想 | — | omp 无此字段；原生 `apiKey` 值本身支持「环境变量名 / `!command` / 字面量」 |
| API Key 明文存在于 `settings.json`/`models.yml`，UI 不脱敏 | `electron/store.ts` | 截屏/导出泄露风险 |
| 无导入导出、无覆盖内置服务商入口 | — | 代理/网关场景、迁移成本高 |

### 1.2 用户核心诉求

1. 3 步接入模型服务：配置内置服务商（填 env Key 或 OAuth 登录）或添加自定义服务商/覆盖内置服务商。
2. 配置前知道对错：校验与发现结果必须与内核一致。
3. 改配置不炸当前任务；改坏能回退；omp 的告警可见。
4. 默认模型/切换模型走 omp 原生角色与 RPC，不再有第二套默认模型存储。
5. 与 omp 设置面板、`omp models`、`omp login`、`omp auth` 的能力和语义完全一致。

---

## 2. 设计原则：omp 原生优先

**核心约束**：GUI 不复制 omp 的逻辑、不新增 omp 没有的持久化概念；优先复用现有通道（`settings-helper`、内核 RPC、原生 CLI）。

### 2.1 原生能力与 GUI 映射表

| 关注点 | omp 原生实现（真源） | GUI 做法 |
|---|---|---|
| 自定义服务商 / 覆盖内置服务商模型定义 | `<agentDir>/models.yml`（`ModelsConfigSchema`） | GUI 编辑结构化表单 → `settings.json.providers[]` → 现有 `renderModelsYml` 生成；字段名与原生 schema 一一对应，未覆盖字段进 `extra` 透传 |
| 默认模型 / 角色 / 启动预设 | `config.yml`：`modelRoles`、`modelPreset`、`modelPresets`、`modelRoleStorage`、`enabledModels`、`modelProviderOrder` | 通过现有 `ompbuddy:omp-settings:list/apply`（`electron/omp/settings.ts`）读写；**废弃 `settings.defaultModel` 与 `--model`**（一次性迁移，见 F6） |
| 服务商停用 / 启用 | `config.yml.disabledProviders`（对自定义与内置统一生效） | 服务商列表的启用开关写 `disabledProviders`（settings-helper）；模型定义层不再有 `enabled` 字段 |
| 内置服务商凭据 | 环境变量（catalog `envVars`）+ OAuth 登录（`agent.db`） | 环境变量沿用现有「环境变量」编辑器（注入内核与 CLI 子进程）；OAuth 走内核 RPC `get_login_providers` / `login` / `logout` |
| 自定义服务商凭据 | `models.yml` 的 `apiKey`（`resolveConfigValue`：字面量 / 环境变量名 / `!command`）或 `auth: none/oauth` | GUI 凭据模式选择映射到原生字段值（F5），**不新增 `apiKeyEnv`** |
| 模型列表 / 发现缓存 | `omp models --json`（读 `models.db`，`online-if-uncached`）、`omp models refresh`（强制在线） | 主进程 spawn 原生 CLI（隔离 env 同内核），解析 JSON + stderr 告警 |
| 保存前校验 / 测试连接 | `omp models` 加载路径：`normalizeModelsConfig` + schema 校验（stderr 告警）+ `ModelRegistry` 发现 | 候选 `models.yml` 写入临时 `PI_CODING_AGENT_DIR` 后 spawn `omp models --json`（`validate` 将 discovery 超时压到 1.5s 避免慢网拦保存；`test` 对无 discovery 的服务商追加一次主进程 `GET /models` 轻量探测），不 import 任何 omp 内部模块，不加新 helper 脚本 |
| 会话内模型切换 / 列表 | RPC `get_model_picker`、`get_available_models`、`set_model`（`App.tsx:1810/1848` 已用） | 继续走现有 `ompbuddy:kernel:command`；输入框模型选择器复用 `get_model_picker` |
| OAuth 交互 | RPC `login` 通过 `extension_ui_request` 发 `open_url`/`input` | 复用 `App.tsx:963` 现有 `extension_ui_request` 处理链，无需新 UI 协议 |
| 凭据库迁移/备份 | `omp auth export/import/key` | 不自行读写 `agent.db`；凭据导入导出列为 P2，直接调用原生 `omp auth` 并明确警告明文包含 refresh token |
| 模型策略面板 | `omp config` 注册表（现有 omp 设置弹窗） | 模型页只做摘要与跳转（定位到对应键），不重复实现 `modelRoles`/`modelPresets` 编辑器 |

### 2.2 原生 schema 关键规则（实现前必读）

`models.yml`（`models-config.ts` / `models-config-schema-bundle.ts`）：
- 顶层：`providers: Record<id, ProviderConfig>`、`providerIcons`、`fallbackImageCountBudget`。
- `ProviderConfig` 字段：`type`、`baseUrl`、`apiKey`、`api`、`headers`、`compat`、`remoteCompaction`、`authHeader`、`auth`（`apiKey|none|oauth`）、`discovery`、`models`、`modelOverrides`、`disableStrictTools`、`guardrailIdentifier/Version/Trace`、`requestMetadata`、`transport`。
- `discovery.type`：`ollama | llama.cpp | lm-studio | openai-models-list | proxy | litellm | openrouter | apple-foundation-models`；`timeoutMs`、`injectV1`（仅 `openai-models-list`）、`advertisedReasoning`（仅 `openai-models-list`/`lm-studio`/`proxy`）。
- 校验（`validate*`）：
  1. `validateProviderHasSettings`：provider 至少给出 `baseUrl`/`headers`/`compat`/`apiKey`/`auth:none`/`disableStrictTools`/`guardrailIdentifier`/`requestMetadata`/`remoteCompaction`/非空 `modelOverrides`/`discovery` 之一；仅 `type`、仅 `api` 不满足。
  2. `validateDeclaredModelsRoute`：定义了 `models` 时 `baseUrl` 必填，且 `apiKey` 必须非空，除非 `auth` 为 `none` 或 `oauth`。
  3. `validateDiscoveryApi`：provider 级 `discovery` 需要同时有 `api` 或 `type`（`proxy` 除外）。
  4. `validateEndpointType`：显式 `type` 与 `discovery.type` 蕴含引擎冲突时报错。
  5. `checkKind`：模型 `kind` 必须被其 `api` 支持。
- `apiKey` / `headers` 值由 `resolveConfigValue` 解析：`!` 开头为 `!command`（`omp models` 元数据列表禁用不执行）；否则若整个字符串恰好是进程环境变量名（`$envExact` 整串、大小写敏感）取其值；否则按字面量。
- 无效条目加载时**跳过并告警**（`models.yml validation failed — the entries named below were skipped` / `custom providers disabled`），不会崩内核。
- 与内置服务商同 id 即**覆盖**：可只写 `baseUrl`/`headers`/`apiKey`/`modelOverrides`/`compat` 而不写 `models`；也可用 `modelOverrides` 修正内置模型元数据。
- 模型条目字段：`id`、`name`、`reasoning`、`input[]`（`text | image | audio | video`）、`contextWindow`、`maxTokens`、`cost`、`compat`、`imageCountBudget`、`kind`、`maxContextWindow` 等；`input` 超集会被降级并告警。
- `models` 可省略：依赖 `discovery`（本地引擎/`/models`）或内置 catalog + 凭据自动列出模型。

`config.yml` 模型相关键（`model-settings.ts`）：`enabledModels`、`disabledProviders`、`modelRoles`、`modelPresets`、`modelPreset`、`modelTags`、`modelProviderOrder`、`modelRoleStorage`、`cycleOrder`、`models.offline/noJudge/noSpotlight` 等，全部由现有 omp 设置注册表读写（`ompbuddy:omp-settings:*`）。

RPC（`rpc-mode.ts` / `wire/commands.ts`）：
- `get_available_models`（已应用 `disabledProviders`/`enabledModels`/角色解析）、`get_model_picker`、`set_model`（支持 `role`）。
- `get_login_providers` → `{ id, name, available, loggedIn }`；`login { providerId }` 经 `extension_ui_request` `open_url`/`input` 交互，成功后 `session.refreshAfterLogin(providerId)`；需要 secret 输入的 provider 在 RPC 模式会失败并要求终端 `omp login`；`get_logout_accounts { providerId }` / `logout`。

---

## 3. 竞品参考与取舍

| 能力 | WorkBuddy | CC Switch | omp 原生 | OmpBuddy 采纳 |
|---|---|---|---|---|
| 服务商接入 | 模板 + 表单 | 大量 CLI 预设 | 内置 catalog（env/OAuth）+ `models.yml` 自定义/覆盖 + 自动发现 | 内置服务商直接走原生 env/OAuth，**不做模板**；自定义只保留少量网关模板（P2 可删） |
| 模型列表 | 表单添加 | 卡片列出 | `models` 手写 + `discovery` + catalog | 表格 + discovery 双模式，模型列表来自 `omp models --json` |
| 测试 | 保存前测试 | 测延迟 | CLI 校验告警 + 发现状态 | 候选配置跑原生 `omp models --json`（临时 agentDir），展示耗时与告警 |
| 默认/切换 | 下拉 + 设为默认 | 一键切换 | `modelRoles.default` + `/model` + 预设 | GUI 写 `modelRoles.default`（settings-helper）+ `get_model_picker`/`set_model` |
| 停用服务商 | — | 开关 | `disabledProviders` | 直接读写原生键 |
| 内置登录 | 账号 | CLI 登录态 | `omp login` / RPC `login` + `agent.db` | P1 通过 RPC 登录，不另存凭据 |
| 导入导出 | 账号同步 | JSON 导出/备份 | `models.yml` + `omp auth export/import` | P0 自定义 JSON（脱敏）；P1 导入 `models.yml`（全字段保留）；凭据迁移 P2 调 `omp auth` |
| MCP / 技能 | 连接器 | 独立面板 | 原生 | 已在能力中心实现，不重复 |

**明确不做**：多 CLI 配置同步、模型广场、费用/余额统计、自动故障转移、自研模型目录/发现/OAuth/存储、自己读写 `agent.db` 或 `models.db`。

---

## 4. 目标与非目标

### 目标

- G1：接入自定义服务商/覆盖内置服务商 ≤3 步；内置服务商只需填 env Key 或 OAuth 登录。
- G2：所有校验、发现、告警、模型列表与 `omp models --json` 输出一致（同一套 CLI 加载与 schema）。
- G3：默认模型与停用状态以 `config.yml` 为唯一真源，废弃 `settings.defaultModel` 与 `--model`。
- G4：保存前预检 + 失败自动回滚，不因坏配置打断任务；omp 告警可见。
- G5：模型页与 omp 设置面板互相跳转，不重复实现策略编辑器。
- G6：导出/导入脱敏，迁移路径清晰（JSON / `models.yml` / `omp auth`）。

### 非目标

- 不修改 `vendor/oh-my-pi`（除既有 `PI_CONFIG_ROOT` 补丁）。
- 不新增 Bun helper 脚本；不 import omp 内部模块（只用原生 CLI / 现有 settings-helper / 内核 RPC）。
- 不实现 `modelRoles` 各自定义角色与 `modelPresets` 的图形编辑器（跳转 omp 设置面板；P2 再评估）。
- 不自行实现快模型/价格/用量/故障转移。

---

## 5. 信息架构

### 5.1 入口

1. **设置弹窗 → 模型**：主入口（服务商列表与详情、默认模型、目录状态）。
2. **输入框模型选择器 → 底部「管理模型…」**：打开设置模型页（新增）。
3. **未配置模型引导**（`App.tsx:1456-1490`）：跳转模型页首次引导态。
4. **omp 设置面板**：保留全部原生键；模型页提供「模型角色与预设…」「启用/禁用服务商…」「模型策略…」跳转（定位到对应键）。
5. **诊断页**模型项：展示 `omp models --json` 汇总（可用模型数、告警数、发现失败数、默认角色解析结果）。

### 5.2 模型页布局

```
┌────────────── 设置 › 模型 ─────────────────────────────────────────────────────┐
│ 默认模型  [ deepseek/deepseek-v4.1-flash   ▾ ]  ← config.yml modelRoles.default   │
│ 目录状态：2 条告警 · 上次刷新 12:04   [刷新模型目录]   [模型角色与预设…]             │
├───────────────────────────────┬───────────────────────────────────────────────┤
│ 自定义服务商            [+ 添加] │  DeepSeek                 [已启用 ●][测试][⋮]   │
│ ● DeepSeek            默认中    │  API 类型  (▾ openai-completions)             │
│ ● 公司网关（覆盖 openai）        │  Base URL  https://api.deepseek.com/v1        │
│ ○ 本地 Ollama（discovery）      │  凭据      (●) 直接填写 ( ) 环境变量 ( ) 无需认证 │
│ ── 内置服务商（omp）──          │           sk-••••••••3f2a  [显示][替换][清除]    │
│ ✓ Anthropic   已登录            │  高级      ▸ 请求头 / 认证 / 发现 / compat / 覆盖 │
│ ○ OpenAI      未配置 Key        │  ── 模型（3）── 模式：手动 | 自动发现           │
│ ○ Gemini      未登录            │  ☑ 推理  模型 ID            名称        上下文…   │
│                               │  ☑      deepseek-chat     DeepSeek Chat 128K   │
├───────────────────────────────┴───────────────────────────────────────────────┤
│ 保存后写入 <agentDir>/models.yml；仅对 OmpBuddy 内嵌内核生效。       [取消] [保存]   │
└───────────────────────────────────────────────────────────────────────────────┘
```

窄窗口（<900px）降级为「列表页 → 详情页」二级导航。

---

## 6. 详细需求

### F1 服务商列表（P0）

- **自定义服务商**（可编辑，来自 `settings.providers[]`）：名称（`name || id`，`name` 仅 OmpBuddy 展示用，不写 models.yml）、`id`、启用状态（读 `config.yml.disabledProviders`）、是否默认角色来源（`modelRoles.default` 前缀匹配）、最近测试/告警徽标、discovery 标记。
- **内置服务商（omp）**（只读）：
  - OAuth 可登录列表来自 RPC `get_login_providers`（`id/name/available/loggedIn`），已登录显示「已登录」并提供退出（`get_logout_accounts`/`logout`，P1）；
  - 其他内置 provider 来自 `omp models --json` 的 provider 分组 + `config.yml.disabledProviders`；未出现在可用模型里的内置 provider 不强行罗列（原生 CLI 不提供 exhaustive 列表，见风险 1）；
  - 行操作：「设为默认」（写 `modelRoles.default`）、「覆盖配置…」（创建同 id 的 models.yml 覆盖项）、「登录/退出」（OAuth，P1）。
- **启用/停用**：统一写 `config.yml.disabledProviders`（settings-helper），对自定义与内置同语义；`models.yml` 保留条目。停用确认文案说明「将不再出现在模型选择器与内核可用模型」。
- 排序：`modelProviderOrder`（原生键）通过拖拽写 settings-helper；或只读跟随默认（P1 再做拖拽）。
- 行内操作：编辑、复制（自动去重 id）、删除（二次确认；默认角色指向它时提示）。
- 空态：「添加自定义服务商」「配置内置服务商（环境变量 / 登录）」。

### F2 添加服务商（P0）

两类入口：
1. **自定义服务商**：表单填写 `id`、`name`（展示名）、`api`、`baseUrl`、凭据、模型（手动或 discovery）。
   - `id` 与内置服务商同名时提示「将覆盖内置服务商 <id> 的配置」并允许（原生覆盖语义）。
   - 模板仅保留**少量网关起点**（P0 只做「空白」；P2 可加 OpenAI 兼容网关 / Anthropic 兼容网关模板，内置服务商不设模板）。
2. **添加覆盖项**：从内置服务商选择一个 → 创建同 id 的覆盖项，表单默认展开 `baseUrl`、`headers`、`apiKey`、`modelOverrides`、`compat`，不要求填 `models`。

表单字段与 `ProviderConfig` 一一对应（不造新名）：
- 常用：`api`（`openai-completions`/`openai-responses`/`azure-openai-responses`/`anthropic-messages`/`google-generative-ai`）、`baseUrl`、`apiKey`（凭据模式见 F5）、`models[]`、`auth`。
- 高级（折叠）：`type`（endpoint type 下拉，值从 omp 侧获取/快照）、`discovery`（`type` + `timeoutMs` + 条件字段 `injectV1`/`advertisedReasoning`）、`headers`、`compat`、`modelOverrides`、`extra`（JSON，透传 `remoteCompaction`/`authHeader`/`disableStrictTools`/`guardrail*`/`requestMetadata`/`transport` 等）。
- 本地模型提示：Ollama / LM Studio / llama.cpp 属 omp 内置隐式发现，通常无需自定义；若需固定配置，选 `discovery.type=ollama|lm-studio|llama.cpp`。

### F3 测试与校验（P0，原生 CLI 为主，纯声明型服务商追加轻量探测）

**执行方式**：主进程 spawn 原生 CLI（不写新 helper、不 import 内部模块）：

```
<bun> <omp-cli> models --json
  env = buildKernelEnv(...) 但 PI_CODING_AGENT_DIR/PI_CONFIG_ROOT 指向新建的临时目录（内含候选 models.yml）
  超时：validate 20s；test（需在线发现）30s
```

- **validate**：校验 schema/加载告警；候选里的 `discovery.timeoutMs` 临时压到 ≤1500ms，避免一个慢/不可达的发现端点拖到整体超时导致合法配置无法保存（关 `!command` 语义由原生 CLI 自动保证）。
- **test**：同一临时配置目录跑 `omp models --json`（`online-if-uncached` 允许对带 `discovery` 的候选 provider 做原生网络发现）；对**没有 `discovery` 的纯声明型服务商**（只写 `models` + `baseUrl` + `apiKey`），原生列表不会发请求，主进程再执行一次 `GET {baseUrl}/models`（Anthropic `/v1/models`、Google `/v1beta/models`）探测，解析 `apiKey` 环境变量名与 `auth: none`，`!command` 不执行并标注「仅校验」。返回耗时、`models`、stderr 告警与 `probe` 状态。
- 解析：stdout JSON `{ models: [{provider, kind, id, selector, name, contextWindow, maxTokens, reasoning, thinking, input, cost, pricingStatus, compat}] }`；stderr 提取 `models.yml validation failed…`、`<provider> model discovery failed (<status>): <detail>`。
- 临时环境中的凭据：若候选 `apiKey` 是环境变量名，从当前 `settings.env` 注入对应值到子进程 env；若为字面量直接写进候选 YAML；`!command` 不执行（元数据模式）。
- UI：按钮 loading；成功显示「验证通过 · 耗时 1.2s · 发现 12 个模型」；失败展示结构化文案（§10）与 omp 原始告警；发现结果可多选加入手动模型列表（来源 `discovered`）。
- 探测错误分类（401/403 auth、404/405 unsupported、429、5xx、DNS/超时/拒连/TLS）返回 `probe`，UI 按结果区分「连接测试通过 / 接口可达但无 /models / 仅配置校验」。

### F4 模型列表管理（P0）

表格替代竖线文本框；两种模式映射原生：

| 模式 | 原生配置 | UI |
|---|---|---|
| 手动列表 | `models: [...]` | 表格：启用（仅 UI 勾选决定是否保存该行？——**不做行级启用**，直接删除/添加即可）、模型 ID、显示名、推理 `reasoning`、上下文 `contextWindow`、最大输出 `maxTokens`、输入模态 `input`、来源 |
| 自动发现 | `discovery: {...}`，`models` 可留空 | discovery 类型 + 选项；只读展示 `omp models --json` 当前发现模型；「固化到手动列表」按钮把发现结果复制成 `models` 条目 |

- 字段与原生 model schema 一致：`id`、`name`、`reasoning`、`input`（`text|image|audio|video`，默认 `[text, image]`）、`contextWindow`、`maxTokens`、`cost`、`compat`（JSON）、`imageCountBudget`、`kind`、`extra`。
- 加模型支持「从发现结果添加」「从 omp catalog 复制」（粘贴 selector 查 `omp models --json`）「手动添加」。
- 同一服务商内模型 `id` 唯一（大小写敏感）；重复即时提示。
- 0 模型且未配 `discovery`：允许保存但警告（原生语义：不产生可选模型）。
- 手动 + discovery 并存按原生语义都生效，UI 明确提示。

### F5 凭据与登录（P0 + OAuth P1）

**自定义服务商凭据**（映射原生 `apiKey`/`auth`，**无新增字段**）：
- 表单三选一，最终只写原生字段：
  - **直接填写 Key**：`apiKey: "<key>"`。
  - **引用环境变量**：输入变量名（如 `DEEPSEEK_API_KEY`），`models.yml` 写 `apiKey: "DEEPSEEK_API_KEY"`（变量名字面量；omp `resolveConfigValue` 运行时按整串精确匹配进程环境解析）。校验变量名格式 `^[A-Za-z_][A-Za-z0-9_]*$` 且非 OmpBuddy 保留键。
  - **无需认证**：`auth: "none"`，不写 `apiKey`（本地模型）。
- UI 根据值推断显示模式（`auth=none` → 无需认证；`apiKey` 以 `!` 开头 → 命令；匹配变量名格式 → 环境变量引用；否则直接填写），并在「环境变量引用」旁提示「若系统中存在同名环境变量（包括 `settings.env`），omp 会优先按环境变量解析」。不引入 `apiKeyEnv` 字段。
- 脱敏：默认 `••••` + 末 4 位；「显示」10 秒后自动隐藏；复制明文到剪贴板并 toast。
- P0 明文存于 `settings.json`/`models.yml`；P1 改为 `safeStorage` 加密存储（`settings.json` 存密文，`models.yml` 仍须明文给 omp，由内核私有目录保护，UI 提示存储位置），导出默认脱敏。
- **内置服务商凭据**：
  - 环境变量：沿用模型页「环境变量」编辑器（`settings.json.env` 注入内核与 CLI 子进程；列出常用变量提示，如 `DEEPSEEK_API_KEY`、`OPENAI_API_KEY`、`ANTHROPIC_API_KEY`、`GEMINI_API_KEY`、`OPENROUTER_API_KEY` 等，不硬编码完整 catalog）。
  - OAuth（P1）：RPC `get_login_providers` 列表 → 点击「登录」→ RPC `login { providerId }` →
    - `extension_ui_request` `open_url`：复用现有处理（`App.tsx:963`），打开系统浏览器（`openExternal`）并提示页面说明；
    - `extension_ui_request` `input`：用现有输入弹窗采集授权码/回调 URL 并回传；
    - RPC 返回需要 secret 的 provider（如要求交互式输入）→ 提示改用终端 `omp login <provider>`；
    - 成功后提示「OAuth 凭据已保存到隔离的 agent.db」，内核 `refreshAfterLogin` 自动刷新该 provider 模型，再刷新模型列表。
  - 退出登录（P1）：`get_logout_accounts { providerId }` 选账号 → RPC `logout`。
  - 不直接读写 `agent.db`；`auth.unpausedProviders`、`auth.encrypt` 等仍由 omp 设置面板管理。

### F6 默认模型与切换（P0，原生角色）

- **真源切换**：默认模型 = `config.yml` 的 `modelRoles.default`（原生 `DEFAULT_MODEL_ROLE`）。GUI 顶部默认模型下拉读写该键（`ompbuddy:omp-settings:apply`，change key `modelRoles`）；值格式 `provider/model`（可用 `provider/*` 等原生 selector，但 UI 只提供具体模型选择）。
- **移除双真源**：
  - 启动迁移：若 `settings.json.defaultModel` 非空且 `config.yml.modelRoles.default` 为空 → 一次性写入 `modelRoles.default`（走 settings-helper），之后忽略/删除 `settings.defaultModel`。
  - 内核启动参数去掉 `--model`（`electron/omp/kernel.ts`），由 omp 自己解析默认角色与 `modelPreset`；OmpBuddy 仅通过 RPC `get_state`/`get_available_models` 获取当前会话模型。
  - `App.tsx` 中所有 `settings.defaultModel` 引用改为读取/写入 `modelRoles.default`（经 settings snapshot 或 `omp-settings:list`）；`ModelPicker` 的「设为默认」写 `modelRoles.default`，切换当前会话仍用 RPC `set_model`。
- 下拉数据源：内核就绪优先 `get_model_picker`（与输入框一致，已应用 `disabledProviders`/`enabledModels`/角色解析）；内核未就绪用 `omp models --json`（含未启用凭据的 provider 时标注「未配置凭据」）。
- 修改 `modelRoles.default` 不需要重启内核（omp 设置 watcher 重载；新建任务生效；当前会话通过 `set_model` 即时切换）。若当前会话有运行中任务，切换当前会话模型前确认「将影响当前任务」。
- 与 `modelPreset` 的关系：`modelRoles.default` 是角色默认；若用户使用原生 `/modelpreset`，显示只读提示「当前启动预设：<modelPreset>」并跳转 omp 设置面板。
- 每个服务商卡/模型行提供「设为默认」（写 `modelRoles.default`）。
- 输入框 `ModelPicker`：继续用 `get_model_picker`；底部增加「管理模型…」；空列表时显示「添加模型服务」。

### F7 保存、生效与回滚（P0）

`ompbuddy:settings:save`（仅模型/provider/env 变更路径）管线：

1. 表单校验（§9），失败返回字段级错误，不写盘。
2. **原生预检**：把候选 `providers` 渲染为临时 `models.yml`，调用 F3 `validate`（原生 CLI 临时目录）；`error`/跳过条目 → 阻止保存并展示 omp 原始告警；仅 closest-value 警告 → 确认后继续。
3. 备份 `settings.json`、`models.yml` 到 `<profile>/backups/models/<ts>.json`（保留最近 10 份）。
4. 原子写 `settings.json` + `models.yml`（`renderModelsYml` 全字段含 `extra`）。
5. `providers/env` 变化会改变内核模型目录：`disposeKernel()`（现有行为）；内核 ready 后调用 `get_available_models` 校验默认角色 `modelRoles.default` 可解析（若配置了且不在列表 → 警告/回滚）。
6. 失败回滚：恢复上一份 `settings.json`/`models.yml`，重启内核，返回「模型配置无效，已回滚到上一个可用配置：<omp 原始告警>」。恢复 `settings.json.bak` 同步处理。
7. `env` 变化：同步影响 CLI 子进程（`buildKernelEnv` 同源）。

- `omp-settings:apply` 写 `modelRoles`/`disabledProviders` 已是现有原子路径，无需重启内核（现有 `tools.approvalMode` 同步逻辑保留）。
- UI：保存 loading；成功 toast；失败顶部错误条可展开 omp 原始告警 +「恢复上一次可用配置」（自动回滚发生后改为「查看回滚前配置」）。
- `models.yml` 只读预览（详情底部），显示当前生成结果。

### F8 模型目录刷新与告警（P0）

- 顶部「刷新模型目录」→ `ompbuddy:omp-models:list { refresh: true }`：主进程先 spawn `omp models refresh`（120s 超时，可取消 kill），完成后跑 `omp models --json` 返回最新列表；显示最后刷新时间。
- 目录状态条：
  - `models.yml` 加载告警（stderr `models.yml validation failed`）；
  - 发现失败（stderr `<provider> model discovery failed (<status>): <detail>`）；
  - 汇总展示（N 条告警，可展开），点击跳转模型页/诊断页。
- 不提供直接编辑 `models.db`；路径只读展示。
- 诊断页模型项（`electron/main.ts:487-494`）扩展：可用模型总数、自定义服务商数、默认角色是否解析、告警数、发现失败数、`models.yml` 路径。

### F9 导入 / 导出 / 迁移（P0 JSON，P1 models.yml，P2 omp auth）

- 导出 JSON（P0）：`{ version: 1, exportedAt, providers: [...] }`，默认脱敏（`apiKey` 置空/`[REDACTED]`、headers 值、`compat.extraBody`、模型 `extra` 中疑似密钥）；勾选「包含密钥」二次确认。
- 导入 JSON（P0）：解析 → 预览（新增/冲突/覆盖内置）→ 冲突策略「跳过/覆盖/重命名」→ 走 F7 保存管线（含原生 validate）。
- 导入 `models.yml`（P1）：原生 schema 解析（主进程用 YAML 解析后交给 omp validate 校验；无法结构化的字段进 `extra` 保留，`providerIcons`/`fallbackImageCountBudget` 作为 settings 顶层可选字段保留），预览保留/忽略项。
- 凭据迁移（P2）：明确使用原生 `omp auth export/import`（含 OAuth refresh token 明文，需二次确认），OmpBuddy 不自行实现凭据文件格式。
- 导入 CC Switch（P2 可选）：只提取 OpenAI/Anthropic 兼容 baseUrl+key，不承诺兼容。

### F10 高级选项与原生策略入口（P1）

- 高级折叠：`headers`（键值对）、`compat` / `modelOverrides`（JSON，语法校验后透传）、`type`、`discovery` 选项、`extra`（其余原生 ProviderConfig 字段 JSON 透传）、模型级 `cost`/`compat`/`kind`/`imageCountBudget`。
- 原生策略摘要与跳转（只读摘要 + 打开 omp 设置对应分组/键）：
  - `enabledModels`（白名单，空 = 全部）、`disabledProviders`（模型页已直接控制启停）、`modelRoles`（含 `default` 与其它角色）、`modelPresets`/`modelPreset`、`modelRoleStorage`、`modelProviderOrder`、`models.offline` 等。
- 不在 OmpBuddy 内重画这些键的专用编辑器，避免与 omp 设置注册表漂移。

---

## 7. 数据模型变更

`settings.json` 仅保留 GUI 所需与 `models.yml` 可渲染字段；其余一律走 omp 配置。保持 `version: 1`、旧文件兼容。

### 7.1 `CustomProvider`（镜像原生 `ProviderConfig` + 展示字段）

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | `providers` 映射键；`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`；可与内置同 id（覆盖） |
| `name` | string? | **仅 OmpBuddy 展示**，不写 `models.yml`（原生 schema 无 `name`） |
| `api` | string? | 原生 `api`；默认 `openai-completions` |
| `type` | string? | 原生 endpoint `type` |
| `baseUrl` | string? | 原生 `baseUrl` |
| `apiKey` | string? | 原生 `apiKey` 值：字面量 / 环境变量名 / `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | 原生 `auth` |
| `headers` | `Record<string,string>`? | 原生 `headers` |
| `discovery` | `{ type, timeoutMs?, injectV1?, advertisedReasoning? }`? | 原生 `discovery` |
| `models` | `CustomModelConfig[]` | 原生 `models`（可空） |
| `modelOverrides` | `Record<string, object>`? | 原生 `modelOverrides` |
| `compat` | object? | 原生 `compat` |
| `extra` | `Record<string, unknown>`? | 其余原生 ProviderConfig 字段原样透传 |
| `source` / `createdAt` / `updatedAt` | — | 仅 UI 元数据（可选，不写 YAML） |

**删除**：`apiKeyEnv`（用原生 `apiKey` 值表达）、`enabled`（用 `config.yml.disabledProviders`）。

### 7.2 `CustomModelConfig`（镜像原生模型条目 + `source`）

`id`、`name`、`reasoning`、`input`（`text|image|audio|video`，默认 `[text, image]`）、`contextWindow`、`maxTokens`、`cost`、`compat`、`imageCountBudget`、`kind`、`extra`、`source`（仅 UI）。

### 7.3 `settings.json` 顶层

- **废弃** `defaultModel`（迁移到 `config.yml.modelRoles.default` 后仅保留只读兼容；读旧值做一次迁移）。
- 保留 `providers`、`env`（现有内核 env 注入，也供 CLI 子进程使用）。
- 可选（P1）：`providerIcons`、`fallbackImageCountBudget`（写 `models.yml` 顶层，透传原生）。

### 7.4 `models.yml` 生成规则（`renderModelsYml`）

- 全量输出 `settings.providers`（不因停用而跳过；停用由 `disabledProviders` 控制）。
- 字段按原生 schema：`id`、`api`、`baseUrl`、`apiKey`、`auth`、`type`、`headers`、`discovery`、`models`、`modelOverrides`、`compat`、`extra`；缺省不输出。
- 模型 `input` 按 `model.input` 输出；`reasoning` 默认 `true`、`contextWindow` 默认 128000、`maxTokens` 默认 16384（保留现有规范化默认）。
- 覆盖型 provider：无 `models` 时允许仅输出 `baseUrl`/`headers`/`apiKey`/`modelOverrides`/`compat` 等（不强制 `models`/`baseUrl`）。
- 全部 providers 为空时删除 `models.yml`（现有行为）。
- `normalizeProvider` 必须保留全部新字段；生成结果必须能被原生 `omp models --json` 校验无 error。
- 字符串使用现有 `JSON.stringify` 转义。

---

## 8. IPC 接口设计

复用现有通道，不新增 Bun helper 脚本。所有通道沿用 `IpcResult<T>`，`preload.ts`/`bridge.ts`/`src/types.ts` 双侧同步。

| 通道 | 入参 | 返回 | 说明 |
|---|---|---|---|
| `ompbuddy:omp-models:run`（新增） | `{ mode: "list" \| "refresh" \| "validate" \| "test"; providers?: CustomProvider[]; targetProvider?: string; timeoutMs?: number }` | 见下 | 主进程 spawn 原生 CLI（`bun <omp-cli> models ...`），env 用 `buildKernelEnv`（`PI_CONFIG_ROOT`/`PI_CODING_AGENT_DIR` 指向真实或临时目录） |
| `ompbuddy:omp-settings:list` / `apply`（现有） | 现有结构 | 现有结构 | 写 `modelRoles`（默认模型）、`disabledProviders`、`enabledModels` 等 |
| `ompbuddy:kernel:command`（现有） | 现有 RPC 命令 | 现有 | `get_model_picker`、`get_available_models`、`set_model`、`get_login_providers`、`login`、`get_logout_accounts`、`logout` 直接透传；`extension_ui_request` 复用现有通道 |
| `ompbuddy:settings:save`（复用） | `Partial<OmpBuddySettings>`（`providers`/`env`） | 现有 `Settings`（失败走 `fail`；回滚后返回错误文案） | 扩展 F7 预检/备份/回滚；**返回结构不变**，避免破坏现有调用方 |
| `ompbuddy:models:export` / `import`（P1） | `{ filePath, includeSecrets?, format? }` / `{ filePath, format }` | `{ filePath }` / `{ providers, warnings, preserved }` | 导入后仍走 `settings:save` 原生校验 |

`ompbuddy:omp-models:run` 返回结构：

```
{
  ok: boolean,
  durationMs: number,
  models: { provider, id, selector, name, contextWindow, maxTokens, reasoning, input, cost?, kind?, compat? }[],
  warnings: string[],           // stderr 中 models.yml validation failed / 逐条告警
  discoveryFailures: { provider, status, error }[],
  stderr: string,               // 截断脱敏后的原始 stderr，供展开查看
  errorKind?: "config" | "timeout" | "spawn" | "auth" | "network" | "unknown"
}
```

- `mode: "validate"` / `"test"`：主进程在 `<tmp>/omp/agent/models.yml` 写入候选生成结果，创建临时目录并在结束时清理；`validate` 20s、`test` 30s 超时；`list` 30s、`refresh` 120s（先 `omp models refresh` 再 `omp models --json`）。
- `mode: "list"` / `"refresh"`：使用真实 profile 的 `PI_CONFIG_ROOT`/`PI_CODING_AGENT_DIR`，与内核共用 `models.db`（原生 SQLite 并发处理；`refresh` 需提示可能耗时）。
- 子进程 env 合并 `settings.env`（与内核一致）以解析环境变量名型 `apiKey`；`!command` 在 `list/validate` 下由原生 CLI 自动禁用。
- stderr 输出可能含 provider 报错细节，返回前对 `Key`/`Authorization`/`Bearer` 做脱敏。

---

## 9. 校验规则

原则：表单只做 UX 级即时检查；**权威校验交给原生 CLI**（F3 validate），保存前必须原生通过（或仅可确认的 warning）。

| 对象 | 表单即时检查 | 原生权威校验（`omp models --json`） |
|---|---|---|
| provider.id | 必填；`^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`；与已有自定义 id 不重复（忽略大小写）；与内置同名仅提示覆盖 | schema 接受任意字符串键；冲突由原生覆盖语义处理 |
| provider 整体 | 提示至少填一项原生允许字段（`baseUrl`/`headers`/`apiKey`/`auth:none`/`compat`/`discovery`/非空 `modelOverrides`/`extra` 等） | `validateProviderHasSettings` |
| baseUrl | 定义 `models` 时必填；`http(s)` URL 可解析；非回环 `http:` 警告 | `validateDeclaredModelsRoute` |
| api | 下拉枚举（omp api-registry 对齐） | `resolveProviderApi` / discovery 需要 `api` 或 `type`（`proxy` 除外） |
| apiKey / auth | `models` 非空时需 `apiKey` 非空或 `auth: none`；环境变量名模式格式校验；`auth:"oauth"` 仍需 `baseUrl` | `validateDeclaredModelsRoute` |
| type / discovery | `type` 与 `discovery.type` 冲突即时提示；条件字段 `injectV1`/`advertisedReasoning` 限制 | `validateEndpointType`、schema 条件校验 |
| headers | 键 `^[A-Za-z0-9-]+$`、值非空 | schema |
| models | `id` 非空、无空白、同 provider 不重复；`contextWindow`/`maxTokens` 正整数，maxTokens > contextWindow 仅警告；`input` 非空子集 | schema/normalize（不支持的 input 模态降级并告警） |
| compat / modelOverrides / extra | JSON 可解析且为对象 | schema 校验（错误阻止，closest-value 告警可确认） |
| 默认模型 | 下拉选择，不手输 | `modelRoles.default` 解析：内核 `get_available_models` 验证存在 |
| disabledProviders | 无 | 原生键，settings-helper 校验 |

---

## 10. 错误分类与文案

| 来源 | 触发 | UI 文案 | 建议 |
|---|---|---|---|
| 原生告警 | stderr `models.yml validation failed — the entries named below were skipped` | 「omp 判定部分配置无效并将跳过：<原始告警>」 | 展开原文；保存前阻止并定位 provider |
| 原生告警 | `custom providers disabled` | 「omp 已禁用全部自定义服务商：<原始告警>」 | 阻止保存 |
| 原生告警 | `<provider> model discovery failed (unauthenticated/unavailable)` | 「<provider> 模型发现失败（未认证/不可用）」 | 检查 Key/地址/本地服务 |
| 登录 | RPC `login` 返回 requires secret/interactive prompts | 「该服务商登录需要交互式输入，请在终端运行 `omp login <provider>`」 | 提供复制命令按钮 |
| 超时 | CLI 子进程超时（validate 20s / test 30s / refresh 120s） | 「原生模型校验/刷新超时」 | 重试/取消 |
| 默认模型 | `modelRoles.default` 不在可用模型列表 | 「默认模型 <selector> 当前不可用（未配置凭据或被禁用）」 | 重新选择/配置凭据 |
| 保存回滚 | 内核启动校验失败 | 「模型配置无效，已回滚到上一个可用配置：<告警摘要>」 | 查看回滚前配置/备份 |
| 通用 | 其他 stderr | 脱敏后截断原文（≤200 字符） | 展开完整 stderr |

---

## 11. 非功能需求

- **安全**：Key 不写日志/诊断/默认导出；UI 脱敏 + 显示 10 秒自动隐藏；P1 `safeStorage` 加密 `settings.json` 中的 `apiKey`（`models.yml` 为内核读取必须可解析明文或环境变量名，UI 明示存储位置）；子进程 stderr 返回前脱敏；OAuth 凭据只写隔离 `<agentDir>/agent.db`；不读写 `~/.omp`。
- **性能**：模型页打开只跑一次 `omp models --json`（缓存可秒回）；validate/test <30s 超时并显示进度/可取消；不新增常驻 helper；表格 >200 行虚拟化。
- **一致性**：模型列表、告警、默认模型解析全部来自原生 CLI/RPC；UI 不在本地推算发现逻辑。
- **并发**：CLI 子进程与内核共享 `models.db`/`agent.db`，依赖 omp 原生 SQLite 并发机制；`refresh` 期间提示，失败可重试。
- **可访问性**：label 关联、`aria-live` 错误、键盘全流程、弹窗焦点锁定。
- **兼容性**：仅 win32；旧 `settings.json`（含 `defaultModel`、旧 `providers`）加载后自动迁移并按新规则生成；现有 `tests/core.test.cjs` 设置规范化/YAML 测试同步更新。
- **可测试性**：`renderModelsYml`、`normalizeProvider`（含 `extra` 透传）、`defaultModel` 迁移、JSON 导出脱敏为纯函数单测；`omp-models:run` 用 fixture 或假 CLI 测试 stderr 解析与超时；原生产物校验用例（生成 YAML 后实跑 `omp models --json` 断言无告警）。

---

## 12. 验收标准

| 编号 | 场景 | 验收 |
|---|---|---|
| AC-01 | 添加自定义服务商填 OpenAI 兼容网关 + Key + 模型，保存 | 预检通过；`models.yml` 含该 provider；`omp models --json` 无 error；模型出现在默认模型下拉 |
| AC-02 | 填错误 Key 点击测试 | 使用临时 agentDir 跑原生 `omp models --json`，返回发现失败（unauthenticated）并展示告警；不写盘、不影响内核 |
| AC-03 | `baseUrl` 填 `not-a-url` | 表单拦截，保存被阻止 |
| AC-04 | 添加 Ollama 自定义（`discovery.type=ollama`, `auth:none`，无 models） | 测试返回发现模型；保存后 `omp models --json` 列出本地模型；内核可选该模型 |
| AC-05 | 停用自定义服务商 | 写 `config.yml.disabledProviders`；`get_available_models` 与 `omp models --json` 不再出现；`models.yml` 条目保留；重新启用恢复 |
| AC-06 | 默认模型选择 | 写 `modelRoles.default`；重启后内核无需 `--model` 即使用该默认角色；`settings.defaultModel` 不再参与 |
| AC-07 | 旧配置升级（有 `settings.defaultModel`、无 `modelRoles.default`） | 首次启动迁移写入 `modelRoles.default`，行为与旧版一致（默认模型不变） |
| AC-08 | 两个自定义服务商相同 id | 表单报重复错误，阻止保存 |
| AC-09 | 模型 `input` 仅选 `text` | 生成 YAML 该模型 `input: [text]`，通过原生校验 |
| AC-10 | 创建与内置 `openai` 同 id 覆盖项（baseUrl+headers+modelOverrides，无 models） | 提示覆盖内置；保存通过原生校验；内核可用模型走新 baseUrl |
| AC-11 | 模型凭据选「引用环境变量」`DEEPSEEK_API_KEY` | `models.yml` 写 `apiKey: "DEEPSEEK_API_KEY"`；环境变量存在时内核解析成功 |
| AC-12 | 导出配置（默认） | 不含 Key/敏感 header/extraBody；勾选包含密钥需二次确认 |
| AC-13 | 导入 JSON 含冲突与覆盖内置项 | 预览列出并可按策略应用，走原生预检后保存 |
| AC-14 | 导入 `models.yml`（含 `compat`/`discovery`/`providerIcons`/未知字段） | 字段全部保留（结构化或 `extra`），重新生成通过原生校验 |
| AC-15 | 模型选择器点「管理模型…」 | 打开设置模型页，关闭后聊天上下文不丢失 |
| AC-16 | 模型选择器切换模型 | 会话用 `set_model` 切换；「设为默认」写 `modelRoles.default`；有运行中任务先确认 |
| AC-17 | 候选配置被原生判定跳过条目 | 保存被阻止，展示 omp 原始告警并定位 |
| AC-18 | 保存后内核校验失败 | 自动回滚上一份可用配置并重启内核，返回告警摘要 |
| AC-19 | 点击「刷新模型目录」 | 执行 `omp models refresh` 后列表与 `omp models --json` 一致；超时可重试 |
| AC-20 | 连续保存 11 次 | `backups/models/` 仅保留最近 10 份 |
| AC-21 | OAuth 登录（P1） | `get_login_providers` 显示状态；`login` 触发 `open_url` 打开浏览器/`input` 粘贴授权码；成功写隔离 `agent.db` 并刷新模型；需 secret 的 provider 提示终端 `omp login` |
| AC-22 | 设置 `disabledProviders` 禁用内置服务商 | `get_available_models` 不返回该 provider；内置分组标记「已禁用」 |
| AC-23 | 高级 `type: openai` + `discovery.type: ollama` | 表单即时提示或原生 validate 报错并阻止保存 |
| AC-24 | 生成 YAML 实跑原生校验（自动化） | 覆盖停用/覆盖型/`auth:none`/discovery/headers/input/cost/compat/modelOverrides/extra 的 fixture 全部通过 `omp models --json` 无告警 |

自动化测试：`normalizeProvider`/`renderModelsYml`（含 `extra` 透传、覆盖型无 models、`apiKey` 三种值）、迁移函数、导出脱敏、stderr 解析/超时/取消、真实原生校验 fixture。

---

## 13. 里程碑与任务拆分

| 阶段 | 内容 | 依赖 | 预估 |
|---|---|---|---|
| M0 数据与生成层 | `CustomProvider`/`CustomModelConfig` 扩展（原生字段 + `extra`，删 `apiKeyEnv`/`enabled`）、`normalizeProvider`、`renderModelsYml`、`src/types.ts` 同步、单测；`settings.defaultModel` 迁移写到 `modelRoles.default` | — | 1 天 |
| M1 原生 CLI 包装 | `ompbuddy:omp-models:run`（spawn `omp models --json`/`refresh`；validate/test 用临时 agentDir；stderr 解析与脱敏、超时取消）；`ompbuddy:omp-settings` 读写 `modelRoles`/`disabledProviders` 的桥接；去掉内核 `--model` 参数 | M0 | 1.5 天 |
| M2 模型页基础 | 主从布局、自定义服务商 CRUD（原生字段 + 高级折叠）、覆盖内置入口、模型表格 + discovery 模式、真实表单校验、删除确认、内置服务商只读分组（OAuth + 模型分组 + disabledProviders） | M0 | 1.5 天 |
| M3 测试与告警 | 测试/校验按钮、发现结果多选导入、目录状态条、告警展开、诊断页模型项扩展 | M1, M2 | 1 天 |
| M4 默认模型迁移 | 模型页默认模型下拉（`modelRoles`）、`ModelPicker`「设为默认」→ `modelRoles.default`、`App.tsx` 去 `settings.defaultModel`、启动迁移与测试 | M0, M1 | 1 天 |
| M5 保存与回滚 | `settings:save` 预检/备份/回滚；内核重启后 `get_available_models` 校验默认角色；错误条 UI | M1 | 0.5 天 |
| M6 凭据安全 | 脱敏显示/复制/自动隐藏、导出脱敏；P1 `safeStorage` 加密与迁移 | M2 | 1 天 |
| M7 导入导出与高级 | JSON 导出/导入、`models.yml` 导入（P1）、高级字段编辑器、备份 UI | M1, M2 | 1 天 |
| M8 OAuth 登录与策略入口（P1） | RPC `get_login_providers`/`login`/`logout` 接入（复用 `extension_ui_request`）、终端 `omp login` 回退提示；模型角色/预设/策略摘要与 omp 设置跳转 | M1, M2 | 1 天 |
| M9 收尾 | 文档 `docs/configuration.md` 更新、可访问性、键盘、错误文案 | 全部 | 0.5 天 |

P0 = M0–M5 + M6 脱敏；P1 = M6 加密、M7 `models.yml` 导入、M8；P2 = `omp auth` 凭据迁移、CC Switch 导入、模型模板、`modelPresets` 图形编辑。

---

## 14. 风险与开放问题

1. **内置服务商列表不完整**：omp 没有「列出全部内置 provider + 凭据状态」的 CLI/API；当前只能展示 `get_login_providers`（OAuth）+ `omp models --json` 分组 + `disabledProviders`。未配置凭据且无模型的内置 provider 不会出现在列表，产品接受此原生限制；如需完整列表需引入 internal helper，暂不做。
2. **默认模型迁移**：去掉 `--model` 与 `settings.defaultModel` 涉及 `App.tsx` 多处读取（新任务视图、模型标签、重启恢复）。迁移需覆盖「从未设置过」「旧值指向已删除模型」「同时有 `modelPreset`」三种情况；`modelRoles.default` 选择器格式与现有 `provider/model` 兼容，但模糊 selector 只在 omp 内支持，GUI 仅写具体 `provider/model`。
3. **CLI 子进程与内核并发访问 SQLite**：`models.db`/`agent.db` 共享；并发写由 omp 自身加锁；`omp models refresh` 期间可能与内核发现刷新竞争，失败给出可重试文案；validate/test 用临时 agentDir 不影响真实库。
4. **临时目录测试的网络环境**：CLI 子进程在宿主机网络发起，与内核进程网络可能不一致；测试结果仅代表本机 CLI 环境，文案注明。`!command` 凭据在 validate/list 下不执行（原生行为），test 模式也不执行（仍是 metadata listing，不会真正请求带 `!command` 的服务商）——此类 provider 测试会提示「需完整运行才能解析命令凭据」。
5. **OAuth 登录流程**：`login` 依赖内核就绪；需要 secret 输入的 provider 在 RPC 模式被拒；多 workspace 内核共享同一 `agent.db`，刷新只发生在目标内核；登录后需刷新模型列表并提示。
6. **告警解析稳定性**：stderr 文案（`models.yml validation failed`、`model discovery failed`）属于文案级契约，可能随 omp 版本变化；解析层集中放置并有 fixture 测试，无法解析时保留原始 stderr 至少可展开查看。
7. **`settings.json` 明文 Key 与 `models.yml` 明文**：P1 仅加密 settings 存储，`models.yml` 仍按 omp schema 存字面量或环境变量名；推荐默认引导使用环境变量模式，并在 UI 提示风险。
8. **原生字段演进**：`models.yml` schema 随 omp 升级变化；`extra` 透传 + 保存前原生 validate 是兜底；升级 vendored omp 时跑原生校验 fixture 测试。
9. **模型列表缓存时延**：`omp models --json` 使用 24h 缓存（online-if-uncached），新加服务商在 `test` 后可能仍缓存旧发现；提供「刷新模型目录」（`omp models refresh`）并提示。
10. **停用影响默认模型**：禁用含 `modelRoles.default` 的 provider 后默认角色解析失败，保存 `disabledProviders` 前需检查并提示改默认。
