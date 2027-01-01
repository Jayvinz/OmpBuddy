# OmpBuddy 模型服务商与自定义模型 v2 需求文档（PRD）

- 文档版本：v1.0（评审定稿）
- 状态：已评审，待排期（P0 可进入高保真设计 / 开发）
- 日期：2027-01-01
- 评审对象：`docs/plan-model-provider-optimization.md`（状态：调研完成，待评审）
- 前置文档：
  - `docs/prd-model-management.md`（v1 模型管理 PRD）：本文档在其基础上**重构模型页信息架构与内置接入流程**，并修正其 §7.4「`input` 默认 `[text,image]`」「`api` 默认 `openai-completions`」等已被本版推翻的规则；v1 文档其余内容（保存管线、非法条目跳过语义、默认模型真源）继续有效。
  - `docs/prd-model-roles-advisor.md`（角色矩阵 / Advisor，P0 已实施）：角色面板与 Hero 共用 `defaultModelDraft` 的定案**继续有效**，本文档只做布局迁移，不改其行为。
- 基线：vendored omp 19.8.16（`vendor/oh-my-pi/`）；本机 WorkBuddy 5.13.2 仅作交互参考，不进入对外文案
- 关联 UI/UX 文档：`docs/uiux-prototype-model-provider-v2.md`
- 关联代码（评审时只读核对，本文档不改代码）：
  - `electron/store.ts`、`electron/omp/models.ts`、`electron/omp/kernel.ts`、`electron/omp/settings.ts`、`electron/omp/settings-helper.ts`、`electron/omp/cli.ts`、`electron/main.ts`、`electron/preload.ts`
  - `src/bridge.ts`、`src/types.ts`、`src/components/ModelsSettingsPanel.tsx`、`ModelPicker.tsx`、`ModelRolesPanel.tsx`、`SettingsModal.tsx`、`OmpSettingsPanel.tsx`、`src/lib/modelConfig.ts`、`src/locales/*`、`src/styles/app.css`、`src/styles/tokens.css`
- omp 原生依据（关键行，供实现核对）：
  - `vendor/oh-my-pi/packages/coding-agent/src/config/models-config-schema-bundle.ts`：`ProviderConfigSchema`（446-488）、`ModelDefinitionSchema`（276-340）、`ModelOverrideSchema`（342-397）、`ModelThinkingSchema`（198-232）、`ApiSchema`（170-174）、`ModelKindSchema`（180）、`ModelInputSchema`（182）
  - `vendor/oh-my-pi/packages/coding-agent/src/config/models-config.ts`：`validateProviderFields / validateProviderHasSettings / validateDeclaredModelsRoute / validateDiscoveryApi / validateDeclaredModel / validateModelOverride`（195-397）、`getUnknownCompatKeys`（456-499）
  - `vendor/oh-my-pi/packages/coding-agent/src/config/provider-endpoint-type.ts`：`resolveProviderApi`（90-92）
  - `vendor/oh-my-pi/packages/coding-agent/src/cli/models-cli.ts`：`toModelJson`（68-87，`--json` 行字段的唯一权威）
  - `vendor/oh-my-pi/packages/coding-agent/src/modes/rpc/rpc-mode.ts`：`get_login_providers`（3406-3418）、`login`（3420-3473）、`get_logout_accounts`（3475-3486）、`logout`（3488-3501）、`get_model_picker`（3163-3169）
  - `vendor/oh-my-pi/packages/ai/src/registry/oauth/index.ts`：`builtInOAuthProviders`（25-36）、`getOAuthProviders`（276-290）
  - `vendor/oh-my-pi/packages/ai/src/auth/oauth.ts`（70-110，`riskAcknowledgement` 走 `onPrompt` 输入 `yes`）
  - `vendor/oh-my-pi/packages/catalog/src/compat/auth.ts`、`compat/providers.ts`、`compat/types.ts`（`CompiledAuthProvider` 621-708、`CompiledLogin` 425-560）
  - `vendor/oh-my-pi/packages/coding-agent/src/slash-commands/helpers/logout.ts`（`toLogoutAccounts` 账号结构）

| 版本 | 日期 | 变更 |
|---|---|---|
| v1.0 | 2027-01-01 | 首版评审定稿：收录 R-01…R-24 评审结论，重划 P0/P1/P2，细化字段映射、状态机、OAuth 边界、健康持久化与验收 |

**ID 约定**：`US-xx` 用户故事、`FR-xx` 功能需求、`AC-P0-xx`/`AC-P1-xx` 验收、`FLOW-x` 关键流程、`R-xx` 评审条目、`P-xx` 问题、`M-xx` 指标、`OQ-xx` 开放问题、`NFR-xx` 非功能需求。所有 ID 在 §14 追溯矩阵中互相对应。

---

## 1. 评审结论速览

原方案方向（「三张底座 + 六条产品工作流」、omp 唯一真源、无损表示、字段不写就不改继承）**成立**，但存在 6 类问题需要修正后才能进入开发（详见 §13）：

| 类别 | 结论 | 关键修改 |
|---|---|---|
| 方向与原则（R-01/R-02） | 采纳 | 无损数据模型、去默认值、不推导 api |
| 与 omp schema 语义冲突（R-03/R-04/R-05/R-06/R-07） | 调整 | `models[].cost` 必须四字段齐全；`extra` 不是任意键透传（封闭 schema）；`kind` 不含 `search`；`thinking` 必须带 `efforts`；「或明确需要时」不得再推导 `api` |
| 旧配置兼容（R-08/R-09） | 调整 | 保留旧值不净化 + 对「缺 `api` 且含 `models` 的旧 provider」做一次性补写迁移，避免升级后模型被静默跳过；模型 ID 空白字符保留为阻断错误 |
| 状态口径（R-10） | 调整 | 内置目录状态改为「来源枚举 × 派生主状态」，`authenticated` 只表示「存在已存凭据」；「可 RPC 登录」只认 `get_login_providers` |
| OAuth 边界（R-11/R-12/R-13/R-14） | 调整 + 延后 | 新增专用 `omp-auth` IPC 与长超时（现有 `kernel:command` 90s 硬超时必超）；`riskAcknowledgement` 走 `input` 敲 `yes` 而非 `confirm`；`open_url` 当前未处理需新增；应用内终端登录**延后 P1**（`OmpCli` 单实例且要求无活跃内核，不能复用） |
| P0 范围与优先级（R-19/R-20/R-21/R-22） | 调整 | P0 收窄为「能看、能接、能测、能存、能定位」的 9 项闭环（≈10–11 人日）；ModelPicker 升级、结构化高级表单、备份恢复、导入导出、批量 `.env`、顶层字段、chat probe 全移 P1；不采纳「移除 Hero 默认模型编辑」（与已实施定案冲突） |

**P0 一句话**：用户能在设置里看到全部内置服务商（含未配置的），用 API Key 或 OAuth 接上并能看到真实状态；自定义网关与覆盖内置能无损保存；保存前能被 omp 原生校验拦住并定位到 provider/字段；测试结果持久可见；模型能从发现结果中挑选导入。

---

## 2. 背景与问题陈述

### 2.1 已有能力（必须保留，不得回归）

| 能力 | 现状证据 |
|---|---|
| `settings.json.providers[]` → `models.yml` 生成 → `<agentDir>/models.yml` | `electron/store.ts:441-488, 640-645` |
| 保存前预检：`validateSettingsInput` + `runOmpModels({mode:"validate"})`（临时 agentDir，不写真实 profile） | `electron/main.ts:884-904`；`electron/omp/models.ts:440-564` |
| 变更前备份 `backups/models/*.json`（保留 10 份）+ `last-good.json`；内核启动失败按 `isRollbackableModelConfigFailure` 回滚 | `electron/store.ts:651-712`；`electron/main.ts:798-824, 905-929` |
| 测试：`runOmpModels("test")`（带 discovery 走原生发现；无 discovery 时主进程 `GET /models`） | `electron/omp/models.ts:272-367, 523-553` |
| 脱敏：`sanitizeModelText`（Bearer / `sk-*` / `api_key=` 等） | `electron/omp/models.ts:93-115` |
| 角色矩阵 / Advisor / 备用链 / `default` 共用 draft | `ModelRolesPanel.tsx`；`SettingsModal.tsx:150-330`（`modelRoles` 合并 `defaultModelDraft`） |
| 默认模型 = `config.yml.modelRoles.default`（已废弃 `settings.defaultModel` 写入） | `electron/main.ts:421-446`；`src/lib/modelConfig.ts`（`clearDanglingDefaultModel`） |
| 环境变量注入：`settings.env` 覆盖宿主同名，剥离 `OB_*`/`PI_*`/`OMP_*` 与保留键 | `electron/omp/kernel.ts:34-64` |

### 2.2 问题清单

| # | 问题 | 证据 | 影响用户 |
|---|---|---|---|
| P-01 | 未配置的内置服务商不可见：列表只从 `omp models --json` 的模型反推 + `disabledProviders` 补位 | `ModelsSettingsPanel.tsx:440-450`（`builtinProviders` 逻辑） | 新用户 |
| P-02 | OAuth 无入口，且旧文案提示在终端运行 `omp login`——隔离 `PI_CONFIG_ROOT` 下无效 | `ModelsSettingsPanel.tsx:589-609`；kernel env 注入 `kernel.ts:61-62` | 订阅类用户 |
| P-03 | 模型字段被强写默认：`name=id`、`reasoning=true`、`contextWindow=128000`、`maxTokens=16384`、`input=[text,image]`，渲染再无条件输出 | `electron/store.ts:131-157, 466-485` | 所有想「只覆盖一个字段」的用户 |
| P-04 | 覆盖内置时被默认写入 `api: openai-completions`（`provider.api` 默认值 + render 兜底） | `ModelsSettingsPanel.tsx:63`；`electron/store.ts:455` | 用自定义 baseUrl 代理 Anthropic 等的用户 |
| P-05 | 测试结果只存组件 state，切换 provider / 重开设置即丢失 | `ModelsSettingsPanel.tsx:342-404`（`setTestResult(null)`） | 排障用户 |
| P-06 | 原生告警是一段聚合字符串，无法定位到 provider / 模型 / 字段 | `electron/omp/models.ts:163-189` | 排障用户 |
| P-07 | 自定义服务商只有一个大 JSON 框承载 `compat / headers / modelOverrides`，`api` 仅 5 个选项，`type` 自由文本无枚举 | `ModelsSettingsPanel.tsx:1027-1097`；`API_TYPES` 常量 | 网关 / 自建服务用户 |
| P-08 | 发现导入仅展示前 50 条、无搜索多选；导入会用默认值固化整条模型并丢掉 `thinking/cost/kind` | `ModelsSettingsPanel.tsx:71-80, 398-443` | 本地引擎 / 聚合网关用户 |
| P-09 | 引用环境变量模式不校验变量是否存在；omp 把未定义变量名当字面量 Key 发送 → 401 | `electron/omp/models.ts:205-227`（`resolveProbeApiKey` 回退）；`resolve-config-value` 语义 | 自定义服务商用户 |
| P-10 | 信息架构拥挤：Hero、角色矩阵、自定义主从、发现、环境变量同处 1195 行；默认模型下拉扁平无分组 | `ModelsSettingsPanel.tsx:463-1189`；`ModelPicker.tsx:131` 空态文案「还没有配置自定义模型」 | 所有用户 |

### 2.3 为什么现在做

- 核心链路（校验 / 备份 / 回滚 / 脱敏）已经稳定，剩下的差距集中在产品面与 schema 无损性，此时改造代价最低。
- 继续维持「强写默认值」会让老用户数据里堆积无法区分「有意」与「系统补全」的字段；越晚迁移越难。
- 订阅类服务商（OAuth）与本地引擎是留存关键，目前完全无 GUI 路径。

---

## 3. 目标、成功指标与非目标

### 3.1 产品目标

| ID | 目标 | 对应用户故事 |
|---|---|---|
| G1 | 内置服务商「看得见、接得上」：目录列出全部内置 provider，未配置也可见，API Key 接入 ≤ 3 次交互，全程不需要用户知道环境变量名 | US-01、US-02 |
| G2 | OAuth 登录在 GUI 内闭环（RPC 可完成的 provider），受限 provider 给出诚实、可执行的说明，绝不出现无效的本机 `omp login` 引导 | US-03、US-04 |
| G3 | 自定义网关 / 覆盖内置无损可编辑：未填字段不落盘，不推导 `api`，不改变继承语义 | US-05、US-06、US-17 |
| G4 | 错误可定位：保存前被原生校验拦住，原生诊断能归属到 provider（及可解析到的 model/字段），并给修复建议 | US-10 |
| G5 | 状态可见且持久：服务商主状态与测试结果（含过期）在重开设置后仍可见 | US-11 |
| G6 | 日常切换可用：选择器空态与入口文案正确，不把未配置模型的用户引向「自定义模型」 | US-14 |

### 3.2 成功指标（P0 上线后 2 个迭代内观察）

| ID | 指标 | 目标 | 测量方式 |
|---|---|---|---|
| M-01 | 新用户完成「内置 API Key 接入」的步骤数 | ≤ 3 次交互（选服务商 → 填 Key → 保存并启用） | 可用性走查（5 名用户） |
| M-02 | 目录覆盖 | 内置 provider 条目数 ≥ catalog `authProviders()` ∪ `providerEntries()` 的去重数（当前约 130+） | 自动化对拍测试（数量随 vendored 版本变化，只断言「目录数 == helper 输出数」） |
| M-03 | 无损往返 | 只填 `id` 的模型，`models.yml` 该条只有 `id` 一行；新增字段往返 fixture 0 告警 | 自动化 `omp models --json` fixture |
| M-04 | 错误定位率 | `models.yml validation failed` 场景中，能被解析到 provider 的条目 ≥ 90%；其余可展开原文 | 诊断解析单测 + 手工样本 |
| M-05 | 测试状态持久 | 重开设置后上次测试结果仍显示率 100%，配置变更后显示「结果已过期」 | 手工验收 AC-P0-16 |
| M-06 | 回归 | `npm run typecheck`、`npm test`、`npm run build:debug` 通过；角色/备用链/默认模型无回归 | CI / 手工 |

### 3.3 非目标（本文档范围内明确不做）

- 不修改 `vendor/oh-my-pi`（沿用在 `providerEntries/authProviders` 之上包一层 `providers-helper` 的既有模式，与 `settings-helper` 同级）。
- 不引入状态库、CSS 框架、UI 组件库；沿用 React hooks + plain CSS + `mdl-*` 卡片语言。
- 不自行读写 `agent.db`、`models.db`；不实现 OAuth 协议、不实现模型发现、不实现凭据库。
- 不做模型广场、余额/用量统计、自动故障转移、本地模型下载运行时。
- 不实现 `modelPresets` 图形编辑器、`modelProviderOrder` 拖拽、`enabledModels` 可视化（P2 只做摘要与跳转评估）。
- 不做 `omp auth export/import` 的图形化（P2 仅入口 + 警告）。
- 不改变「保存 → 重启内核」的既有语义；不承诺配置热加载。
- 不承诺对**已安装的本机全局 `omp`** 生效；所有配置只作用于 `<userData>/omp` 隔离 profile。

---

## 4. 角色与用户画像

| 画像 | 特征 | 关键诉求 | 对应场景 |
|---|---|---|---|
| **新用户 · 小林** | 刚装 OmpBuddy，有一个 DeepSeek / OpenAI 的 Key，不懂环境变量 | 三步接上、知道成功了没有、知道模型能不能用 | S1 |
| **订阅用户 · 阿哲** | 用 Claude Pro / ChatGPT 订阅或 GitHub Copilot，希望直接登录而不是贴 Key | GUI 内点登录、能看到账号、能退出、失败知道为什么 | S2 |
| **网关 / 自建用户 · 老王** | 公司 LiteLLM/OpenAI 兼容网关、自建 Ollama/vLLM、或想用代理覆盖内置 Anthropic | 任意 baseUrl、自定义认证头、覆盖内置不破坏协议、只覆盖需要的模型字段 | S3、S4 |
| **排障用户 · 小周** | 模型时好时坏，改过 Key、代理、模型 ID | 上次测试结果还在、错误能指到具体配置项、有修复建议、能看到生成的 YAML | S5 |

---

## 5. 核心场景

| ID | 场景 | 对应流程 |
|---|---|---|
| S1 | 新用户把 DeepSeek Key 接入并在 30 秒内选为默认模型 | FLOW-A |
| S2 | 订阅用户用 OAuth 登录 Anthropic / OpenAI Codex，失败（需终端交互）时得到明确解释 | FLOW-B |
| S3 | 用户接入公司 OpenAI 兼容网关并导出模型清单 | FLOW-C |
| S4 | 用户只覆盖内置 Anthropic 的 `baseUrl` + 一条 `modelOverrides`，不破坏原有模型 | FLOW-E |
| S5 | 保存被原生校验拦住，用户直接在服务商详情里看到是哪一项错并修好 | FLOW-G |
| S6 | 本地 Ollama 已在运行，用户在「本地引擎」看到状态并把它加入默认候选 | FLOW-D |
| S7 | 用户从 80+ 个发现模型中勾选 3 个导入，未导入的仍随自动发现更新 | FLOW-F |
| S8 | 用户改错 Key 后测试失败，关闭设置再打开，失败徽标仍在；改 Key 后显示「结果已过期」 | FLOW-G |
| S9 | 老用户升级：原有配置不被静默改写，模型一个都不少 | FLOW-I |

---

## 6. 范围拆分

### 6.1 P0（第一迭代，建议 2 周 / 约 10–11 人日）

**In Scope**

1. 数据模型与渲染无损化：`CustomProvider` / `CustomModelConfig` 扩展、规范化去默认、渲染只写显式字段且不推导 `api`、旧配置一次性兼容迁移、schema 对齐的校验（error/warning 拆分）、原生 fixture 自动化（FR-01…FR-07）。
2. `providers-helper` + catalog IPC + 进程内缓存 + 静态回退（FR-09、FR-10）。
3. 模型设置页新骨架：顶部栏（默认模型 + 目录状态 + 刷新）+ 5 个页内标签（服务商 / 模型目录 / 角色与预设 / 环境变量 / 诊断与备份）；服务商主从布局、搜索、分组、状态徽标、本地引擎区块（FR-11…FR-13）。
4. 内置 API Key 快捷接入（写 `settings.env`）+ 面板内测试 + 保存反馈（FR-14、FR-15）。
5. OAuth：`get_login_providers` 状态 + `login`（专用 IPC、长超时、前置内核）+ `open_url`/`input`/`riskAcknowledgement`/progress 交互 + 账号列表/登出 + 受限登录的诚实提示（FR-16…FR-19）。
6. 自定义服务商基础编辑：模板、连接区（`api` 全量下拉、`type` 枚举、`baseUrl`）、凭据区（四模式 + 草稿保留 + env 存在校验 + 内联创建 + 命令型说明 + oauth 警示）、discovery 区、覆盖内置规则、引用保护、高级区 P0（headers 键值 + 其余 JSON 透传）（FR-21…FR-27）。
7. 模型表格、模型编辑抽屉（常用 / 能力 / cost）、发现导入弹窗、发现行映射、行操作（FR-29、FR-30、FR-32…FR-34）。
8. 测试与诊断：`ModelDiagnostic`、`OmpModelRow` 扩展、测试分级（配置校验 / 端点发现）、健康持久化与过期、保存前预检结构化诊断、错误码映射、目录状态与告警、诊断页 P0（YAML 预览 / 路径打开 / 重新校验）（FR-35…FR-37、FR-39…FR-43）。
9. 环境变量基础升级：脱敏自动隐藏、复制、catalog 补全、引用反查、系统同名提示、删除引用保护（FR-44…FR-46）。
10. 保存管线保持并透出结构化诊断；providers/env 变更差异规则（FR-48…FR-50）。
11. 模型选择器空态与入口修正（FR-51）；角色面板迁入标签页且行为不变（FR-53）。
12. 非功能：安全脱敏、7 语言 i18n、可访问性、性能、自动化（FR-61…FR-65）。

**Out of Scope（P0 不做，划入 P1/P2）**

- 应用内终端登录 PTY（P1）、模型级 chat probe（P1）、结构化 compat/modelOverrides 表单（P1）、模型抽屉高级字段（P1）。
- ModelPicker 搜索/分组/最近/键盘/徽标升级（P1），仅做空态与入口修正。
- 备份列表/一键恢复、JSON / `models.yml` 导入导出（P1）、批量粘贴 `.env`（P1）、顶层字段 `providerIcons` / `fallbackImageCountBudget`（P1）。
- 角色候选不可用原因（P1）、策略摘要卡（P2）、`omp auth` 凭据迁移（P2）。

### 6.2 P1（第二迭代，约 7–8 人日）

- 应用内隔离终端登录（PTY，FR-20）；模型级 chat probe（FR-38）；结构化高级表单（FR-28）；模型抽屉高级字段（FR-31）；顶层字段（FR-08）。
- 备份列表/恢复（FR-59）；JSON 导出/导入（FR-56、FR-57）；`models.yml` 导入导出（FR-58）；批量粘贴 `.env`（FR-47）。
- ModelPicker 升级（FR-52）；角色候选不可用原因（FR-54）。

### 6.3 P2（按反馈排期）

- 策略摘要卡与跳转（FR-55，`enabledModels` / `modelProviderOrder` / `modelPresets` / `modelRoleStorage`）。
- `omp auth export/import/key` 入口（FR-60）；`safeStorage` 加密 `settings.json` 凭据评估；扩展注册的 provider / 扩展 OAuth 登录展示。

### 6.4 与原方案 P0 的差异

| 项目 | 原方案 | 本 PRD | 理由 |
|---|---|---|---|
| 服务商目录 + API Key 接入 | P0 | P0 | 不变 |
| OAuth 登录 | P0，含应用内终端回退 | P0 仅 RPC 可完成部分 + 诚实提示；终端登录 P1 | `OmpCli` 单实例且要求工作区无活跃内核（`electron/main.ts:1833-1836`），无法复用为登录终端 |
| ModelPicker | P0 全套升级 | P0 仅空态/入口；升级 P1 | 不阻塞「接入闭环」，降低首版风险 |
| 结构化 compat / modelOverrides 表单 | P1（部分在 M3） | P1 | P0 用 JSON + 原生校验兜底即可闭环 |
| 备份恢复 / 导入导出 | P1 | P1 | 不变 |
| 批量粘贴 `.env` | P0 基础 / P1 | P1 | 非闭环必需 |
| `providerIcons` / `fallbackImageCountBudget` | 数据模型 P0、UI P1 | 数据+UI 均 P1 | 无用户诉求证据，避免提前固化 |
| 模型级 chat probe | P1（P0 可选） | P1 | 涉及计费请求与协议适配 |
| 角色面板 | P0 迁移 + 去重 default | P0 仅迁移；**不去重**（Hero 与矩阵共用 draft 已是定案） | 与 `prd-model-roles-advisor.md` §0 冲突 |

### 6.5 迭代排期建议（P0 内部顺序）

| 批次 | 内容 | 依赖 | 估算 |
|---|---|---|---|
| B1 底座 | FR-01…FR-07 + fixture | — | 2 人日 |
| B2 目录 | FR-09…FR-13（helper、IPC、目录 UI、状态、本地引擎） | B1 | 2.5 人日 |
| B3 接入 | FR-14、FR-15、FR-16…FR-19（OAuth 含新 IPC + 交互） | B2 | 2 人日 |
| B4 自定义/覆盖/模型 | FR-21…FR-27、FR-29、FR-30、FR-32…FR-34 | B1、B2 | 2.5 人日 |
| B5 诊断/健康/环境变量/骨架收尾 | FR-35…FR-37、FR-39…FR-46、FR-48…FR-51、FR-53 | B2…B4 | 2.5 人日 |

> 说明：B3 的 OAuth 与 B4 的自定义编辑器可在 B2 之后并行；B5 的诊断解析建议与 B1 同步先写 fixture。

---

## 7. 用户故事

| ID | 作为 | 我希望 | 以便 | 关联 FR | 阶段 |
|---|---|---|---|---|---|
| US-01 | 新用户 | 在服务商目录里看到 DeepSeek / OpenAI / Anthropic 等我听说过的服务商，粘贴 Key 就能用 | 不用去查环境变量名 | FR-11、FR-12、FR-14、FR-15、FR-48 | P0 |
| US-02 | 已经在系统里配了 `OPENAI_API_KEY` 的用户 | 目录里能看出「已检测到系统环境变量」，并且不被要求重复填写 | 不误以为没配置 | FR-12、FR-13、FR-45 | P0 |
| US-03 | 订阅用户 | 点「登录」后在浏览器完成授权（必要时粘贴授权码），并能看到、退出我的账号 | 不用手工折腾 Key | FR-16、FR-17、FR-18 | P0 |
| US-04 | 使用受限登录方式的服务商用户 | 明确知道为什么这里登不了、下一步能做什么 | 不被无效的 `omp login` 提示误导 | FR-19、（FR-20） | P0 / P1 |
| US-05 | 公司网关用户 | 选模板、填 baseUrl 与 Key、读取并勾选模型，保存后能选用 | 快速接入私有网关 | FR-21、FR-22、FR-23、FR-24、FR-29、FR-32、FR-33 | P0 |
| US-06 | 想代理官方 API 的用户 | 只覆盖内置服务商的 baseUrl / headers / 模型元数据，不破坏它的协议和模型 | 安全地走代理 | FR-04、FR-25 | P0 |
| US-07 | 本地模型用户 | 在「本地引擎」看到 Ollama / LM Studio 是否在运行，并能填自定义地址 | 不用读文档 | FR-13、FR-21、FR-24 | P0 |
| US-08 | 本地/网关模型很多的用户 | 在 80+ 个发现模型里搜索、多选、预览，只导入我勾选的 | 不把目录一口气固化成手动模型 | FR-30、FR-32、FR-33 | P0 |
| US-09 | 高级用户 | 精细设置模型的思考档位、上下文、成本等字段，且没填的字段保持继承 | 不误改 catalog 默认 | FR-30、FR-31 | P0 / P1 |
| US-10 | 配置改错的用户 | 保存前就被告知哪里错了，并直接定位到那个服务商/字段 | 不用读一大段 stderr | FR-03、FR-04、FR-06、FR-35、FR-40、FR-41 | P0 |
| US-11 | 多次排障的用户 | 测试结果关掉设置再打开还在，改了配置会标「已过期」 | 不重复测试 | FR-39 | P0 |
| US-12 | 自己管理 Key 的用户 | 环境变量默认打码、显示后自动隐藏、可复制、能看到被哪个服务商引用 | 安全地管理密钥 | FR-44、FR-45、FR-46、（FR-47） | P0 / P1 |
| US-13 | 想核对真实配置的用户 | 看到即将生效的 `models.yml` 预览、打开配置目录、重新校验 | 确认 GUI 没改坏我的配置 | FR-42、FR-43 | P0 |
| US-14 | 日常使用者 | 选择器空态正确指引我去配置服务商，并能快速切换模型 | 少绕路 | FR-51、（FR-52） | P0 / P1 |
| US-15 | 多机 / 重装用户 | 导出脱敏配置、导入合并、从备份恢复 | 迁移成本低 | FR-08、FR-56、FR-57、FR-58、FR-59 | P1 |
| US-16 | 角色 / Advisor 用户 | 角色矩阵、备用链、默认模型行为完全不变，只是换个位置 | 不回归 | FR-53、FR-54、FR-55 | P0 / P1 / P2 |
| US-17 | 老版本升级的用户 | 升级后我的模型一个不少，配置不被静默删除，也不会被悄悄改写 | 放心升级 | FR-05、FR-07、FR-65 | P0 |

---

## 8. 功能需求

> 每条需求末尾的「可测」即验收口径；括号内为验收编号。

### 8.1 数据模型与渲染（P0）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-01 | P0 | `CustomModelConfig` 增加无损字段：`api`、`kind`、`baseUrl`、`headers`、`supportsTools`、`thinking`、`imageInputDecoder`、`imageCountBudget`、`maxContextWindow`、`omitMaxOutputTokens`、`preferWebsockets`、`sideTurnCache`、`promptCache`、`premiumMultiplier`、`voice`、`speechFormats`、`tokenizer`、`snapcompactShape`、`contextPromotionTarget`、`compactionModel`、`remoteCompaction`、`cost`、`compat`、`extra`；`electron/store.ts` 与 `src/types.ts` 双边同步；未设字段保持 `undefined`（不落 `null`） | US-09、US-17 | AC-P0-11 |
| FR-02 | P0 | `CustomProvider` 增加：`authHeader`、`disableStrictTools`、`guardrailIdentifier`、`guardrailVersion`、`guardrailTrace`、`requestMetadata`、`remoteCompaction`、`transport`；`ProviderDiscovery` 保留 `type`、`timeoutMs`、`injectV1`（仅 `openai-models-list`）、`advertisedReasoning`（仅 `openai-models-list` / `lm-studio` / `proxy`）；`name` 仍为展示字段不写入 YAML | US-06 | AC-P0-11 |
| FR-03 | P0 | `normalizeModel` / `normalizeProvider` 不再补默认值：不补 `name/reasoning/contextWindow/maxTokens/input`；空字符串视为未设置；数值字段仅保留合法值（正数等），非法值丢弃但不兜底；`cost` 只保留显式给出的合法非负数；未知键进 `extra` | US-10、US-17 | AC-P0-09、AC-P0-12 |
| FR-04 | P0 | `renderModelsYml` 只输出显式字段：`!== undefined` 且非空字符串（数组/对象非空）；对**任何** provider 都不推导 `api`；`models` 为空不输出该键；输出顺序固定（见 §9.2）；空 `providers` 时删除 `models.yml`（既有行为） | US-06、US-10 | AC-P0-09、AC-P0-10、AC-P0-11 |
| FR-05 | P0 | 兼容迁移（一次性、幂等）：加载 `settings.json` 时若某 provider `models.length > 0` 且 provider 与全部模型都无 `api` 且无 `type`，把 `api: "openai-completions"` 写入该 provider（等价于旧渲染行为）并记一条 info 诊断；旧版本写入的其它默认字段（`name/reasoning/contextWindow/maxTokens/input`）**保留不动**，仅在 UI 标记「显式值」并提供逐字段「恢复继承」 | US-17 | AC-P0-12 |
| FR-06 | P0 | `validateSettingsInput` 拆分为 `{ errors, warnings }`：errors 阻断保存，warnings 仅提示。error 规则对齐 schema：provider id 必填/格式/去重；`models[].id` 必填/去重/不允许空白字符（保留现有硬错误）；`models[].cost` 若存在必须四字段齐全且为非负数；`thinking` 必须含 `efforts`（或 `levels` 或 `minLevel+maxLevel`）且 `mode` 合法；`maxContextWindow ≥ contextWindow`；`maxTokens`、`contextWindow`、`maxContextWindow` 为正；`kind` 属于模型 kind 枚举；`api` 属于对应枚举；`discovery.timeoutMs` 为正有限数；`headers` 键非空；环境变量名合法且非保留键（既有）。warning 规则：非回环 `http://` baseUrl、`maxTokens > contextWindow`、带 `models` 但未设 `api`（仅提示，实际由原生校验报 error） | US-10 | AC-P0-13 |
| FR-07 | P0 | 自动化：新增/扩展单测覆盖 render 往返（只填 `id`、partial override cost、thinking、headers、modelOverrides 通配键、覆盖型不写 api、旧配置迁移）；用内嵌 Bun 实跑 `omp models --json` fixture 断言无告警/无跳过，fixture 覆盖 `ProviderConfigSchema` / `ModelDefinitionSchema` 的全部 P0 字段 | US-17 | AC-P0-24 |
| FR-08 | P1 | `OmpBuddySettings` 增加可选 `providerIcons`（`Record<string,string>`）与 `fallbackImageCountBudget`（正整数或 `"off"`），仅在用户设置时写入 `models.yml` 顶层；提供简单编辑入口（诊断与备份页或高级区） | US-15 | AC-P1-10 |

### 8.2 目录、元数据与状态（P0）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-09 | P0 | 新增 `electron/omp/providers-helper.ts`（Bun，沿用 `settings-helper` 的 `import(fileURL)` 加载方式，从 `@oh-my-pi/pi-catalog/compat/*`、`coding-agent/config/*` 读取）与 `electron/omp/providers.ts` 包装；IPC `ompbuddy:omp-providers:catalog` 返回 `ProviderCatalog`（字段见 §9.12），不写 `settings.json`、不落盘缓存 | US-01 | AC-P0-01 |
| FR-10 | P0 | catalog 进程内缓存（首次打开模型设置或应用就绪后拉取一次）；helper 超时 8s；失败时回退到内置最小静态目录（常用 provider id/名称/env 名 + 现有枚举）并在目录顶部显示「服务商目录读取失败，部分条目可能缺失」+ 重试 | US-01 | AC-P0-01 |
| FR-11 | P0 | 服务商页采用主从布局：左列表含「已配置（含自定义与覆盖项）」「本地引擎」「全部服务商（按类别分组）」三段与搜索框（匹配名称、id、环境变量名，不区分大小写）；搜索无结果显示空态；左侧列表可键盘上下选择 | US-01、US-05 | AC-P0-01 |
| FR-12 | P0 | 按 §9.5 规则为每个 provider 计算「来源 × 凭据来源 × 停用 × 可用性 × 健康」并派生**唯一主状态** + 最多 1 个副徽标；不得同时出现互相矛盾的状态（如「已登录」与「未配置」）；目录无数据时显示「未验证」而非「未配置」 | US-02 | AC-P0-03 |
| FR-13 | P0 | 「本地引擎」区块展示 Ollama / LM Studio / llama.cpp / Apple Foundation Models（仅 macOS 时列出 Apple）的检测状态：`可用（N 个模型）` / `未检测到（未运行）` / `无法检测`，附说明「omp 会自动发现本地引擎，无需填写 Key」、启动提示、`重试检测` 与 `自定义地址`（打开新建服务商模板并预填 `auth: none` + `discovery.type` + `baseUrl`） | US-07 | AC-P0-23 |

### 8.3 内置接入与 OAuth（P0；终端登录 P1）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-14 | P0 | 未配置的内置 provider 详情显示「快捷接入」面板：显示名称、简介（来自 catalog `instructions`/`loginHint`，无则不显示）、该 provider 的 `envVars`（多个时按顺序展示且可都填）、获取 Key 的链接（catalog `authUrl` 或文档链接，系统浏览器打开）；Key 输入为密码框 + 显示/隐藏（显示 10s 自动隐藏）+ 去首尾空白 + 可见 ASCII 校验（`^[\x21-\x7E]+$`）；保存目标默认「写入环境变量 `<ENV>`（推荐）」，写入 `settings.env[ENV]` | US-01 | AC-P0-02 |
| FR-15 | P0 | 接入面板提供 `测试`（用草稿 env 覆盖跑 `omp-models:run test`，不写盘）与 `保存并启用`（走 `settings:save`）；保存成功 toast 提供「设为默认」动作（写 `modelRoles.default`，需要至少一个可用模型）；若 `settings.env` 或宿主环境已存在同名变量，保存前提示「将覆盖系统环境变量 / 应用内已有值」；若宿主环境存在但 `settings.env` 未设，显示「已检测到系统环境变量 `<ENV>`」并允许直接保存为应用内值或跳过 | US-01 | AC-P0-02 |
| FR-16 | P0 | OAuth 登录只对 `get_login_providers` 返回且 `available !== false` 的 provider 提供「登录」入口（权威集合）；新增专用 IPC `ompbuddy:omp-auth:providers` / `ompbuddy:omp-auth:login` / `ompbuddy:omp-auth:accounts` / `ompbuddy:omp-auth:logout`：调用前 `ensureKernel(workspace)`；`login` 的等待超时 660s（不得复用 90s 的 `ompbuddy:kernel:command`），失败返回结构化错误 | US-03 | AC-P0-05 |
| FR-17 | P0 | 登录交互：`open_url` → 系统浏览器打开 `url`（优先 `launchUrl`/`url`），同时把链接与 `instructions` 显示为可复制；`input` → 现有输入弹窗（标题/提示来自 omp）；`riskAcknowledgement`（提示中出现要求输入 `yes`）→ 输入弹窗展示风险全文并要求输入 `yes`；`notify` → 进度 toast；登录成功后刷新登录状态、账号与模型目录，并清除该 provider 的健康记录 | US-03 | AC-P0-05 |
| FR-18 | P0 | 服务商详情显示账号列表（来自 `get_logout_accounts`：`label`、`detail`、`active`），可退出单个账号（`logout {providerId, credentialId}`）；退出前确认；若该 provider 被 `modelRoles.default` 或其它角色引用，确认文案列出引用；退出后刷新状态与目录并清除健康记录 | US-03 | AC-P0-07 |
| FR-19 | P0 | 受限登录说明：当 `login` 返回错误包含 `requires secret input` 或 `requires interactive prompts` 时，显示「该服务商需要终端交互才能登录，当前版本暂不支持在应用内完成」并**不**提示运行本机 `omp login`；当内核不可用/未启动失败时显示「无法启动对话内核，请先打开一个工作区会话后重试」；页面上任何位置不得再出现「在终端运行 `omp login`」类无效引导 | US-04 | AC-P0-06 |
| FR-20 | P1 | 应用内隔离终端登录：新增 `ompbuddy:omp-auth:terminal-login`，用 `node-pty` 启动独立短生命周期进程 `<bun> <cli> login <providerId>`（env 走 `buildKernelEnv`，`PI_CONFIG_ROOT`/`PI_CODING_AGENT_DIR` 指向隔离目录），在弹窗内渲染终端；退出码 0 → 刷新状态并提示；弹窗关闭时终止进程；**不复用** `OmpCli` 会话终端 | US-04 | AC-P1-02 |

### 8.4 自定义服务商、覆盖与高级设置

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-21 | P0 | 「添加服务商」提供模板：`空白`、`OpenAI 兼容网关`、`Anthropic 兼容`、`Google Gemini 兼容`、`Azure OpenAI`、`本地引擎（自定义地址）`（Ollama / LM Studio / llama.cpp）；模板只预填明确的字段（如 `api`/`auth`/`discovery.type`）并显示「将作为新的自定义服务商创建」；`空白` 不预置 `api` | US-05、US-07 | AC-P0-08 |
| FR-22 | P0 | 连接区：`id`（实时校验：必填、`PROVIDER_ID_PATTERN`、与已有自定义不重复忽略大小写、与内置同名显示「将覆盖内置服务商 `<id>`」且需选择「作为覆盖项继续 / 改名」）；`name`（可选展示名）；`api`（下拉来自 catalog `providerApis`，常用 5 个置顶，其余含判定/runner 协议折叠在「更多协议」，每项一句说明；可留空，但保存时按 §9.3 规则校验）；`type`（下拉来自 `endpointTypes`，引擎/网关分组；与 `discovery.type` 冲突即时提示）；`baseUrl`（URL 校验、非回环 http 警告、接口路径预览、`探测端点`） | US-05 | AC-P0-08、AC-P0-13 |
| FR-23 | P0 | 凭据区四模式（映射 §9.1 字段，不新增字段）：直接填写 Key / 引用环境变量 / 命令型凭据（`!` 开头）/ 无需认证（`auth: none`）；`auth: oauth` 仅在高级区提供并提示「自定义服务商不会创建登录流程」；模式切换时按模式分别保留草稿输入，切回恢复，不直接清空；引用环境变量的变量名实时校验（格式 + 保留键）并检查是否在 `settings.env` 或宿主环境中存在——未定义时显示黄色提示「变量未定义时 omp 会把变量名当作 Key 发送，导致 401」并提供「立即创建变量」（内联输入值写入 `settings.env`）；命令型显示「元数据/校验模式不执行命令，仅校验语法」；直接填写 Key 时提示「Key 将明文写入 `models.yml`，建议改用环境变量」；`authHeader` 在高级区开关并附说明 | US-05 | AC-P0-04、AC-P0-08 |
| FR-24 | P0 | 自动发现区：`discovery.type` 下拉（8 个枚举，每项中文说明与典型地址/端口示例）、`timeoutMs`（占位说明默认值）、按类型显示 `injectV1` / `advertisedReasoning`（说明 + tooltip）；缺少 `api` 且无 `type` 且类型非 `proxy` 时即时提示「discovery 需要 api 或 type（proxy 除外）」；选择 `ollama`/`llama.cpp`/`lm-studio`/`litellm`/`openrouter` 且 `type` 为空时自动填入隐含 type（可清除）；显示本次会话最近一次该 provider 的发现结果数或失败原因 | US-05、US-07 | AC-P0-08 |
| FR-25 | P0 | 覆盖内置服务商：从内置详情或自定义 id 同名触发；覆盖型表单默认只开放 `baseUrl`、`apiKey`（含 env/命令）、`headers`、`modelOverrides`（P0 为 JSON，附通配符 `*` 说明）、`compat`、`authHeader`、`disableStrictTools`、`discovery`、`modelOverrides` 等 provider 级字段；**不自动写 `api`、`type`，不写 `models`**；覆盖型不提供「添加手动模型」（P1 如开放须二次确认并说明 `validateDeclaredModelsRoute` 会要求 `baseUrl + apiKey`）；保存后主状态显示「覆盖中」；提供「移除覆盖」→ 确认后删除该 provider 条目、刷新状态与目录 | US-06 | AC-P0-10 |
| FR-26 | P0 | 引用保护：删除 provider、删除模型、改名 provider id、停用 provider 前，检查 `config.yml` 的 `modelRoles`（全部角色）、`retry.fallbackChains`（键与值数组）是否引用该 `providerId` 或 `providerId/modelId`；有引用时列出具体位置与角色，删除/改名阻止（要求先改引用或选择「同时清空引用」并确认），停用按既有规则阻止并提示先更换默认模型 | US-05、US-06 | AC-P0-21 |
| FR-27 | P0 | 高级区 P0：`请求头 headers` 键值编辑器（增删行、键非空、值非空、`!command` 说明、敏感值默认掩码、可切换 JSON 查看）；`compat`、`modelOverrides` 与其它已建模原生字段（`remoteCompaction`、`guardrail*`、`requestMetadata`、`transport`、`authHeader`、`disableStrictTools`、`extra`）以 JSON 编辑（语法与对象类型即时校验），并在原生校验失败后回填错误；未知键不阻塞输入，但保存时由原生 validate 拦截并定位 | US-05、US-06 | AC-P0-08 |
| FR-28 | P1 | 高级区结构化：`compat` 常用开关表单（`maxTokensField`、`supportsDeveloperRole`、`supportsToolChoice`、`supportsStore`、`supportsUsageInStreaming`、`supportsReasoningEffort`、`thinkingFormat`、`reasoningContentField`、`extraBody`、`streamMarkupHealingPattern`、`whenThinking` 等），其余键保留 JSON；`modelOverrides` 表格（key + 字段）与字段抽屉（`ModelOverrideSchema` 子集）；未知 `compat` key 显示告警但不丢失 | US-09 | AC-P1-08 |

### 8.5 模型管理与发现导入（P0；高级字段 P1）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-29 | P0 | 模型区改为表格：列为模型 ID + 显示名、能力徽标（工具/图片/推理/thinking 档位数）、上下文/最大输出、来源（手动/发现/覆盖）、状态（默认/被角色引用/测试失败）、操作；顶部搜索、`添加模型`（手动添加 / 从发现结果选择 / 粘贴 YAML/JSON 单条）、来源筛选；空态显示引导（添加手动模型 / 配置自动发现 / 从发现结果导入）；>100 行使用虚拟滚动或分页 | US-05、US-08 | AC-P0-08、AC-P0-14 |
| FR-30 | P0 | 模型编辑抽屉（新建/编辑）：分「常用」「能力」两组；常用：`id`（必填）、`name`（占位「留空继承」）、`kind`（来自 helper `modelKinds`，默认 `chat`，不落盘除非选非 chat）、`api`（继承 provider / 显式覆盖）、`contextWindow`、`maxContextWindow`、`maxTokens`（令牌快捷按钮 32K/64K/128K/200K/256K/1M、4K/8K/16K/32K/64K）、`input` 多选（text/image/audio/video，可留空继承）、`supportsTools`、`reasoning`；能力：`thinking`（开关 + `mode` + `efforts` 多选 chips + `defaultLevel` + `supportsDisplay`/`requiresEffort`）、`imageCountBudget`、`cost`（四字段，未填字段以 0 写入并提示「未填按 0 写入」；全空 = 不写 `cost`）；每个字段有「继承（不写）」状态与「恢复继承」清除动作；保存后即时更新 YAML 预览 | US-09 | AC-P0-14、AC-P0-13 |
| FR-31 | P1 | 模型编辑抽屉「高级」组：`baseUrl` 覆盖、`headers`、`compat`（含 `extraBody`）、`tokenizer`、`snapcompactShape`、`promptCache`、`premiumMultiplier`、`omitMaxOutputTokens`、`sideTurnCache`、`preferWebsockets`、`contextPromotionTarget`、`compactionModel`、`remoteCompaction`、`imageInputDecoder`、`voice`/`speechFormats`（按 kind 显示）、`extra` JSON；复制模型（生成唯一 id） | US-09 | AC-P1-08 |
| FR-32 | P0 | 发现导入弹窗：展示该 provider 的全部发现结果（不设 50 条上限，虚拟滚动）；搜索、全选/反选已选、逐项展开查看上下文/最大输出/输入模态/思考档位/cost/定价状态（只读）；底部固定显示「将导入 N 个模型」；仅导入勾选项；已存在的模型 id 显示「已存在」且不可勾选 | US-08 | AC-P0-14 |
| FR-33 | P0 | 发现行 → 手动模型映射按 §9.8：只复制 `id/name/reasoning/input/contextWindow/maxTokens/cost/kind`；**不复制** `thinking`、`compat`、`pricingStatus`、`selector`（原因见 §9.8）；弹窗内提供「保留为自动发现（不固化）」说明：未导入的模型继续由 discovery / catalog 提供；对内置 provider 提示优先使用 `modelOverrides` | US-08 | AC-P0-14 |
| FR-34 | P0 | 模型行操作：`编辑`、`设为默认`（写 `modelRoles.default`，与 Hero 同一路径）、`复制 selector`（`provider/model`）、`删除`（确认；被角色引用时按 FR-26 展示引用）；批量操作仅保留「删除所选」不做（P0 单行操作即可） | US-08 | AC-P0-14 |

### 8.6 测试、诊断与健康状态（P0；chat probe P1）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-35 | P0 | 定义 `ModelDiagnostic`（§9.10）并从 `omp models` 的 stdout/stderr 生成：识别 `models.yml validation failed — the entries named below were skipped`（整体一条 error + 逐条明细）、`custom providers disabled`（error，scope=config）、`Provider "<id>"` / `Provider <id>:` 前缀、`model "<id>"` / `model <id>:`、`model override "<id>"`、`model discovery failed (<status>)`；能归属的填 `provider`/`model`/`entryType`/`field`，不能归属的进 `raw`；`runOmpModels` 结果新增 `diagnostics` 且保留旧字段 `warnings/discoveryFailures/configInvalid` | US-10 | AC-P0-15 |
| FR-36 | P0 | `OmpModelRow` 增加 `thinking?: string[]`、`pricingStatus?: string`、`compat?: Record<string, unknown>`；`toModelRow` 映射（`thinking: null` 不落字段；`compat` 仅对象时映射） | US-13 | AC-P0-18 |
| FR-37 | P0 | 测试分级：① `配置校验`（validate：临时 agentDir、不触网、discovery timeout 压到 ≤1500ms）；② `连接/发现测试`（test：有 discovery 走原生发现；无 discovery 用主进程 `GET /models` 探测，补 `api` 路径、请求头、`authHeader`、env 解析；结果明确区分「配置通过」「端点可达但无 /models」「命令型凭据未执行」「环境变量缺失」）；界面标注「连接测试由 OmpBuddy 发起，网络环境可能与内核不同」 | US-10 | AC-P0-02、AC-P0-17 |
| FR-38 | P1 | 模型级 chat probe：对指定模型发一次最小请求（仅支持 `openai-completions`/`anthropic-messages`/`google-generative-ai` 与 `openai-responses`），仅判定 HTTP 状态与响应结构，不保留响应正文；界面明确「将发起一次可能计费的请求」；命令型凭据不执行；其余协议回退端点探测 | US-10 | AC-P1-01 |
| FR-39 | P0 | 健康持久化：主进程读写 `<userData>/model-health.json`（§9.10）；测试完成（成功/失败/跳过）写一条；`fingerprint` 不一致时 UI 标「结果已过期」；登录/登出/清除凭据/删除 provider/恢复备份时清除对应条目；最多保留 200 条，按 `testedAt` 淘汰最旧；文件损坏时视为空 | US-11 | AC-P0-16 |
| FR-40 | P0 | 保存前预检失败时，`settings:save` 返回结构化诊断（`error` 字段保留可读文本，新增 `diagnostics`，IPC 错误对象或 `IpcResult` 扩展字段需前后端同步）；前端按 `provider`/`model` 定位到服务商并展开对应卡片、高亮字段并滚动到可见；无法定位的列在顶部错误条并可展开原文与复制 | US-10 | AC-P0-15 |
| FR-41 | P0 | 错误码与中文文案映射表（§9.10）：`ModelErrorCode` 与既有 `OmpModelsErrorKind` 合一，不新增第二套枚举；每条含标题、说明、建议动作；测试结果与保存失败统一使用 | US-10 | AC-P0-17 |
| FR-42 | P0 | 页内顶部栏常驻「目录状态」：状态点（正常/告警/错误）、可用模型数、告警数（warnings + discoveryFailures + 原生校验摘要）、上次刷新时间（相对时间，>7 天显示日期）；`刷新模型目录` 按钮执行 `refresh`（loading、可超时重试）；「模型目录」标签页展示 `--kind all` 表格（provider / 模型 / kind / 能力 / 思考档位 / 上下文 / 最大输出 / 定价状态 `/100万 tokens` / 来源），支持按 provider、kind、能力过滤与搜索；顶部告警条可展开每条告警，标注其 provider，可复制（脱敏后）并跳转到对应服务商 | US-13 | AC-P0-18 |
| FR-43 | P0 | 「诊断与备份」标签页 P0 内容：`models.yml` 路径与「打开文件 / 显示所在文件夹」；只读 YAML 预览（与最近一次保存后的磁盘内容一致，生成规则来自草稿时标注「草稿预览，尚未保存」；Key、headers 敏感值、`extraBody` 默认遮罩，可切换明文并 10s 后自动恢复遮罩）；「重新校验当前配置」（不保存，调用 validate 并展示诊断）；`settings.json` 路径；备份目录路径（P0 只显示路径，不列出/不恢复）；`disabledProviders` 中来自项目层的条目只读列出并注明「来自项目配置」 | US-13 | AC-P0-18 |
| FR-44 | P0 | 环境变量页升级：已配置变量行显示变量名（mono）、来源标签（`应用内设置` / `系统环境变量（只读）`）、被哪些 provider 引用（catalog `envVars` 与自定义 provider `apiKey` 环境变量名反向索引）；值默认掩码（`••••` + 末 4 位，长度 < 8 显示 `已隐藏`），显示后 10s 自动隐藏；可复制（不回显）；新增行输入时展示 catalog 环境变量候选（名称 + 对应服务商名）；页首说明「这些变量注入内嵌内核与 omp CLI 子进程，`models.yml` 中 `apiKey` 写环境变量名时会读取它」 | US-12 | AC-P0-19 |
| FR-45 | P0 | 与宿主环境变量同名时：行内提示「系统环境中已存在同名变量，保存后将覆盖（仅对 OmpBuddy 内核生效）」；未在 `settings.env` 设置但宿主存在的 provider 相关变量以只读行显示「来自系统环境」；主进程只返回「是否存在」布尔，不返回宿主值 | US-02、US-12 | AC-P0-03、AC-P0-19 |
| FR-46 | P0 | 删除环境变量时若被某 provider 的 `apiKey`（环境变量名模式）或 catalog 映射引用，确认框列出引用方并说明「删除后该服务商将无法解析 Key / omp 会把变量名当 Key 发送」；保留键与非法名维持现有阻断错误 | US-12 | AC-P0-21 |
| FR-47 | P1 | 批量粘贴 `.env`：解析 `KEY=VALUE`（忽略空行与 `#` 注释，去可选 `export ` 前缀与成对引号），预览新增/覆盖/非法项后合并进 `settings.env` | US-12 | AC-P1-07 |

### 8.7 保存管线（P0）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-48 | P0 | 保存管线保持并满足 §9.6：① 表单校验（errors 阻断）→ ② `providers` 变化时原生 validate（临时目录；`configInvalid` 或有 error 诊断则阻断，不写盘）→ ③ 备份快照（`last-good.json` + `backups/models/*.json` 保留 10 份）→ ④ 原子写 `settings.json` 与 `models.yml` → ⑤ `providers`/`env` 变化时 `disposeKernel()` 并置入回滚快照 → ⑥ 下次内核启动失败且 `isRollbackableModelConfigFailure` 时恢复上一份可用配置并重启，错误文案为「模型配置无效，已回滚到上一个可用配置：…」；`config.yml` 类失败不回滚 | US-01、US-10 | AC-P0-02、AC-P0-15 |
| FR-49 | P0 | 保存反馈与并发：保存期间设置弹窗底部保存按钮 loading 且禁用重复提交；保存成功 toast「设置已保存」；失败时 toast 显示首条错误摘要 + 设置页顶部错误条（可展开、可复制）；若本次保存包含 `providers`/`env` 变更，保存按钮旁静态提示「保存后将重启模型内核，进行中的生成会中断」；测试/校验进行中时禁用保存（或保存时提示先等待） | US-01 | AC-P0-02 |
| FR-50 | P0 | 变更差异规则：仅 `env` 变化时**不**跑 `models.yml` 原生校验（沿用现状），仍重启内核；`providers` 变化时必跑；`ompChanges`（角色、`disabledProviders` 等）走 `omp-settings:apply` 不重启；三者同次保存时顺序为 `settings:save` →（默认模型变化）`models:default:set` → `omp-settings:apply`（沿用 `SettingsModal.save` 现有逻辑） | US-16 | AC-P0-02、AC-P0-22 |

### 8.8 模型选择器与角色（P0 最小改动；升级 P1）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-51 | P0 | 模型选择器空态文案改为「还没有可用模型」+ 主按钮「配置模型服务」（打开设置 › 模型与密钥）；保留底部「管理模型…」；选择器错误态显示可读错误 + 重试 | US-14 | AC-P0-20 |
| FR-52 | P1 | 选择器升级：打开自动聚焦搜索框；输入防抖调用 `get_model_picker { query, limit }`（RPC 支持服务端过滤与排序，返回 `recent`/`total`）；分组展示「最近使用（`recent` 行）」「按服务商分组」；行内显示名称、`provider/id`、能力徽标（`thinking` 档位、上下文不可得时不显示）、角色标签（`roles`）、当前思考强度（`thinkingLevel`）、`overContext` 警示；键盘 ↑/↓/Enter/Esc/Tab；底部「刷新模型目录」；无结果区分「无匹配」与「无可用模型」 | US-14 | AC-P1-06 |
| FR-53 | P0 | 将现有 `ModelRolesPanel` 原样迁入「角色与预设」标签页（`default` 与 Hero 共用 `defaultModelDraft`、保存走既有 `onSaveDefaultModel` 的定案不变）；移除 `models` 区块内角色面板的重复挂载；不改变任何角色/备用链/Advisor 的读写逻辑 | US-16 | AC-P0-22 |
| FR-54 | P1 | 角色模型下拉增强：服务商分组、搜索、状态标注（可用 / 未配置凭据 / 已停用 / 被 `enabledModels` 排除时仅提示不强行过滤）；不可用模型置灰并说明原因；保留「手动输入 selector」 | US-16 | AC-P1-06 |
| FR-55 | P2 | 策略摘要卡：只读展示 `enabledModels`、`modelProviderOrder`、`modelPresets`/`modelPreset`、`modelRoleStorage` 的当前值与条目数，附「在 omp 设置中编辑」跳转；不自建编辑器 | US-16 | — |

### 8.9 导入导出、备份与凭据迁移（P1 / P2）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-56 | P1 | JSON 导出：`{ version: 1, exportedAt, app: { version }, providers, env?, providerIcons?, fallbackImageCountBudget? }`；默认脱敏（`apiKey` 字面量 → `"[REDACTED]"`、环境变量名保留、`headers` 敏感值、`compat.extraBody`、`model.extra` 中疑似密钥、`env` 值）；勾选「包含密钥」需二次确认并显示明文风险提示 | US-15 | AC-P1-03 |
| FR-57 | P1 | JSON 导入：解析 → 与当前配置 diff 预览（新增 / 覆盖 / 冲突 / 与内置同名 / 无效项）→ 合并策略（跳过冲突 / 覆盖 / 重命名）→ 走保存管线（表单校验 + 原生 validate + 备份） | US-15 | AC-P1-04 |
| FR-58 | P1 | `models.yml` 导入/导出：导入经 helper 用 omp schema 解析成 `providers`（schema 已知但未结构化字段进 `extra`，未知键在预览中列为「将被 omp 拒绝」），预览后导入；导出直接另存当前 `models.yml` | US-15 | AC-P1-09 |
| FR-59 | P1 | 备份列表/恢复：列出 `backups/models/*.json`（时间、服务商数、默认模型）与 `last-good.json` 状态；恢复前先备份当前、确认后恢复并走预检；恢复失败保留原配置 | US-15 | AC-P1-05 |
| FR-60 | P2 | 凭据迁移入口：说明并引导使用 `omp auth export/import/key`（仅文档与只读命令说明，明确 refresh token 明文风险）；不读写 `agent.db` | — | — |

### 8.10 非功能与自动化（P0）

| ID | 阶段 | 需求 | 关联 US | 验收 |
|---|---|---|---|---|
| FR-61 | P0 | 安全与脱敏：Key 不写日志、不进错误文案、不进默认导出；错误/告警展示前经 `sanitizeModelText` 等价脱敏且截断 ≤4KB；UI 不把完整 Key 放进 `title`/`aria-label`；`models.yml` 预览默认遮罩；测试/探测请求头不落盘 | US-12 | AC-P0-19 |
| FR-62 | P0 | i18n：所有新增文案进入 `src/locales/*.ts`（7 个语言：zh-CN、zh-TW、en、ja、ko、ru、ar）与 `electron/locales/*.ts`（主进程文案），`MessageKey` 类型约束下 7 份同步，避免 `typecheck` 失败；字段标签中文在前、原字段名保留（如「自动发现类型 `discovery.type`」） | 全部 | AC-P0-24 |
| FR-63 | P0 | 可访问性：表单 label 关联、错误 `aria-describedby` / `aria-invalid`、`role="status"` / `aria-live` 通知、弹窗焦点锁定与 Esc 关闭、抽屉与弹窗关闭后焦点归还触发元素、列表键盘导航、状态不只靠颜色（徽标带文字） | 全部 | AC-P0-24 |
| FR-64 | P0 | 性能：catalog 进程内缓存；`omp models --json` 结果在模型页内复用并缓存（刷新才重跑）；目录与模型目录长列表虚拟滚动（>100 行）；搜索本地过滤防抖 ≤120ms；测试/校验互斥避免并发重复；保存只触发一次 `disposeKernel` | 全部 | AC-P0-24 |
| FR-65 | P0 | 自动化测试：单测（render 往返、迁移、校验、诊断解析、健康指纹、导出脱敏、`.env` 解析）；原生 fixture（`omp models --json`）；IPC 契约（前后端类型同步/字段存在）；`npm run typecheck`、`npm test`、`npm run build:debug` 通过 | 全部 | AC-P0-24 |

---

## 9. 业务规则与字段映射

### 9.1 `settings.json` 数据模型变更

> 原则：`settings.json` 仍是 OmpBuddy 的草稿库；`models.yml` 是 omp 的唯一真源产物。**`settings.json` 中 `undefined` ⇔ YAML 不写该键 ⇔ 继承 omp/catalog**。

**`CustomModelConfig`（`providers[].models[]`）**

| 字段 | 类型 | 阶段（数据 / UI） | YAML 键 | 规则 |
|---|---|---|---|---|
| `id` | string | 既有 / 既有 | `id` | 必填、去首尾空白、不允许空白字符（阻止保存）、同 provider 内唯一 |
| `name` | string? | 既有 / P0 | `name` | 留空不写；`""` 视为未设 |
| `api` | string? | P0 / P0 | `api` | 枚举 = `providerApis`(18) + runner apis（去 `web-search`）；未设继承 provider |
| `kind` | enum? | 既有 / P0 | `kind` | `modelKinds` = chat/tiny/image/tts/stt/judge/embedding/rerank/video（**不含 `search`**）；`chat` 可不写 |
| `baseUrl` | string? | P0 / P0 | `baseUrl` | 模型级地址覆盖；非空字符串 |
| `reasoning` | boolean? | 既有 / P0 | `reasoning` | 未设不写 |
| `thinking` | object? | P0 / P0 | `thinking` | 见下 |
| `input` | string[]? | 既有 / P0 | `input` | 子集 `text,image,audio,video`；空数组视为未设；去重 |
| `supportsTools` | boolean? | P0 / P0 | `supportsTools` | 未设不写 |
| `contextWindow` | number? | 既有 / P0 | `contextWindow` | 正整数 |
| `maxContextWindow` | number? | P0 / P0 | `maxContextWindow` | 正整数且 ≥ `contextWindow`（若后者设） |
| `maxTokens` | number? | 既有 / P0 | `maxTokens` | 正整数 |
| `imageCountBudget` | number? | 既有 / P0 | `imageCountBudget` | 正整数 |
| `cost` | object? | 既有 / P0 | `cost` | **`models[]` 必须四字段齐全** `{input,output,cacheRead,cacheWrite}` 且非负数；部分字段为 error；全空不写 |
| `headers` | Record<string,string>? | P0 / P1（JSON 可编辑 P0） | `headers` | 键、值非空；值支持 `!command` |
| `compat` | object? | 既有 / P0（JSON） | `compat` | 未知 key 由 omp 告警并保留 |
| `extra` | object? | 既有 / P0（JSON） | 原键名 | **仅允许当前 schema 已定义但本版本未结构化的字段**（P0 如 `promptCache`、`imageInputDecoder` 等即便在 extra 也合法）；任意未知键会被 omp 拒绝，保存前 validate 拦截并定位 |
| `promptCache` | `{short?,long?}` | P0 / P1 | `promptCache` | — |
| `premiumMultiplier` | number? | P0 / P1 | `premiumMultiplier` | — |
| `omitMaxOutputTokens` | boolean? | P0 / P1 | `omitMaxOutputTokens` | — |
| `sideTurnCache` | `"always"\|"turn-end"\|"never"` | P0 / P1 | `sideTurnCache` | — |
| `preferWebsockets` | boolean? | P0 / P1 | `preferWebsockets` | — |
| `tokenizer` | enum? | P0 / P1 | `tokenizer` | 枚举来自 helper（schema `MODEL_TOKENIZERS`） |
| `snapcompactShape` | object? | P0 / P1 | `snapcompactShape` | — |
| `contextPromotionTarget` | string? | P0 / P1 | `contextPromotionTarget` | 非空 |
| `compactionModel` | string? | P0 / P1 | `compactionModel` | 非空 |
| `remoteCompaction` | object? | P0 / P1 | `remoteCompaction` | — |
| `imageInputDecoder` | `"stb"`? | P0 / P1 | `imageInputDecoder` | — |
| `voice` / `speechFormats` | string? / string[]? | P0 / P1 | 同名 | 仅 tts 等类型相关 |

`thinking` 子结构（P0）：
- 必填 `mode ∈ {effort, budget, google-level, anthropic-adaptive, anthropic-budget-effort}`（以 schema `ThinkingControlModeSchema` 为准，helper 输出枚举）。
- 至少给出 `efforts: Effort[]`（或旧式 `levels` / `minLevel+maxLevel`）；**缺 efforts 系为 error**（schema: `thinking with efforts (or legacy levels/minLevel+maxLevel)`）。
- 可选 `defaultLevel`（`STANDARD_EFFORTS`）、`effortMap`、`supportsDisplay`、`requiresEffort`。
- 编辑器：开启 `thinking` 时自动带 `mode: "effort"` 与空 `efforts`，未选 efforts 前保存报错并高亮。

**`CustomProvider`（`providers[]`）**

| 字段 | 类型 | 阶段（数据 / UI） | YAML 键 | 规则 |
|---|---|---|---|---|
| `id` | string | 既有 / P0 | 映射键 | `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$`；与内置同名 = 覆盖 |
| `name` | string? | 既有 / P0 | **不写** | 仅 OmpBuddy 展示名 |
| `api` | string? | 既有 / P0 | `api` | 18 个 provider 协议；**不推导** |
| `type` | string? | 既有 / P0 | `type` | `endpointTypes` 枚举 + 别名（UI 只列枚举 id） |
| `baseUrl` | string? | 既有 / P0 | `baseUrl` | URL 形态；有 `models` 时必填（原生规则） |
| `apiKey` | string? | 既有 / P0 | `apiKey` | 字面量 / 环境变量名 / `!command`；空串不写 |
| `auth` | `"apiKey"\|"none"\|"oauth"`? | 既有 / P0 | `auth` | `apiKey` 默认不写 |
| `authHeader` | boolean? | P0 / P1（高级区 P0 可 JSON） | `authHeader` | — |
| `headers` | Record<string,string>? | 既有 / P0 | `headers` | 键值编辑器 |
| `discovery` | object? | 既有 / P0 | `discovery` | §9.1 末 |
| `models` | CustomModelConfig[] | 既有 / P0 | `models` | 为空不写；覆盖型 P0 不提供手动模型 |
| `modelOverrides` | Record<string, object>? | 既有 / P0（JSON）/ P1（表格） | `modelOverrides` | key 支持 `*`；条目字段为 `ModelOverrideSchema` 子集（`cost` 可部分） |
| `compat` | object? | 既有 / P0（JSON） | `compat` | — |
| `remoteCompaction` | object? | P0 / P1（JSON） | `remoteCompaction` | — |
| `disableStrictTools` | boolean? | P0 / P1（JSON） | `disableStrictTools` | — |
| `guardrailIdentifier` / `guardrailVersion` / `guardrailTrace` | string? / string? / `"enabled"\|"disabled"\|"enabled_full"`? | P0 / P1（JSON） | 同名 | Bedrock Guardrail |
| `requestMetadata` | Record<string,string>? | P0 / P1（JSON） | `requestMetadata` | ≤16 项 |
| `transport` | `"pi-native"`? | P0 / P1（JSON） | `transport` | — |
| `extra` | object? | 既有 / P0（JSON） | 原键名 | 同模型：仅 schema 已定义未结构化字段 |

`ProviderDiscovery`（`discovery`）：`type`（8 枚举：`ollama`、`llama.cpp`、`lm-studio`、`openai-models-list`、`proxy`、`litellm`、`openrouter`、`apple-foundation-models`）、`timeoutMs`（正有限数，>0）、`injectV1`（仅 `openai-models-list`）、`advertisedReasoning`（`openai-models-list` / `lm-studio` / `proxy`）。

**`OmpBuddySettings` 顶层**：`version` 保持 `1`；P0 不新增顶层字段；P1 新增可选 `providerIcons`、`fallbackImageCountBudget`（不设不写 YAML）。

### 9.2 `models.yml` 渲染规则

1. `providers` 为空 → 删除 `models.yml`（既有）。
2. 文件头固定注释行 `# Generated by OmpBuddy from settings.json. Manual edits will be overwritten.`。
3. provider 字段输出顺序（稳定，便于 diff 与测试）：
   `type, baseUrl, api, apiKey, auth, authHeader, headers, compat, discovery, models, modelOverrides, disableStrictTools, guardrailIdentifier, guardrailVersion, guardrailTrace, requestMetadata, remoteCompaction, transport, extra`。
4. 模型字段输出顺序：
   `id, name, api, kind, baseUrl, reasoning, thinking, input, imageInputDecoder, imageCountBudget, supportsTools, contextWindow, maxContextWindow, maxTokens, omitMaxOutputTokens, cost, promptCache, premiumMultiplier, voice, speechFormats, headers, compat, sideTurnCache, preferWebsockets, tokenizer, snapcompactShape, contextPromotionTarget, compactionModel, remoteCompaction, extra`。
5. 只输出「显式」值：`undefined`、`null`（归一化为 undefined）、空字符串、空数组、空对象不输出；布尔 `false`、数值 `0` 是显式值，必须输出。
6. **不推导 `api`**：任何 provider/模型都不因「有 models」或「有 type」而写入 `api`。新建自定义服务商若既无 `api` 也无 `type` 且含手动 `models`，保存前校验直接报错（见 §9.3 表）。
7. `models` 为空数组 → 不输出 `models:` 键。
8. 覆盖型 provider（id 与内置同名）按同样规则输出，不做任何特殊补全；`models` 未设时不输出。
9. `extra` 中与已建模字段同名的键被忽略（字段本身为准）；其余按 `yamlKey`/`yamlValue` 输出。
10. 字符串用 `JSON.stringify` 转义（与现有实现一致）；对象/数组用 `JSON.stringify` 作为 flow 值（与现有 YAML 解析兼容）。
11. 顶层 `providerIcons` / `fallbackImageCountBudget`（P1）在 `providers` 之后输出，未设不写。
12. 验收级事实（自动化）：每个 fixture 生成后实跑 `omp models --json`，断言 stderr 无 `models.yml validation failed` / `custom providers disabled`。

### 9.3 provider / model 字段分组与继承语义

**继承原则**：`models.yml` 是对 catalog / 内置 provider 的 **patch**；不写的字段由 omp 按「catalog → 内置默认」解析。UI 中：
- 「继承（不写）」= 输入框为空 + 占位文案（`继承默认` 或具体建议值，如「继承默认（128K 仅作提示，不会写入）」）；
- 「显式」= 有值，字段标签旁显示小圆点或 `已设置`；
- 每个可继承字段旁提供「恢复继承」；旧版本写入的默认值在 UI 中按「已显式设置」展示，可一键清除。

**分组（服务商详情 / 模型抽屉）**

| 区域 | 字段 | 阶段 |
|---|---|---|
| 服务商 · 连接 | `id`、`name`、`api`、`type`、`baseUrl` | P0 |
| 服务商 · 凭据 | 凭据模式（映射 `apiKey`/`auth`）、`authHeader`（高级） | P0 |
| 服务商 · 模型 | `models[]`、`discovery`、`modelOverrides`（高级区 JSON P0 / 表格 P1） | P0 |
| 服务商 · 高级 | `headers`、`compat`、`remoteCompaction`、`guardrail*`、`requestMetadata`、`transport`、`disableStrictTools`、`extra` | P0（JSON）/ P1（结构化） |
| 模型 · 常用 | `id`、`name`、`kind`、`api`、`contextWindow`、`maxContextWindow`、`maxTokens`、`input`、`supportsTools`、`reasoning`、`baseUrl` | P0 |
| 模型 · 能力 | `thinking`、`imageCountBudget`、`cost`、`compat` | P0（`cost`/`thinking`）/ P0 JSON（`compat`） |
| 模型 · 高级 | `headers`、`tokenizer`、`snapcompactShape`、`promptCache`、`premiumMultiplier`、`omitMaxOutputTokens`、`sideTurnCache`、`preferWebsockets`、`contextPromotionTarget`、`compactionModel`、`remoteCompaction`、`imageInputDecoder`、`voice`、`speechFormats`、`extra` | P1 |

**「什么时候必须有 api」决策表（P0，写入 FR-06/FR-22/FR-25 的校验口径）**

| 场景 | provider `api` | 手动 `models` | omp 校验结果 | OmpBuddy 规则 |
|---|---|---|---|---|
| 覆盖内置，仅 `baseUrl/headers/apiKey/modelOverrides/compat/...`，不写 `models` | 不写 | 不写 | 通过（`validateProviderHasSettings` 满足至少一项） | 允许，UI 不提供 `api` 默认值 |
| 覆盖内置 + 写 `models` | 不写 | 写 | 需 `baseUrl` + `apiKey`（或 `auth:none/oauth`）；模型需 `api`（模型级或 provider 级） | **P0 不提供**；P1 若开放需二次确认并说明会替换内置模型 |
| 新建自定义 + 仅 `discovery` | 需 `api` 或 `type`（`proxy` 除外） | 不写 | 缺则 `validateDiscoveryApi` 报错 | 保存前 error：`api` 或 `type` 至少一个 |
| 新建自定义 + 手动 `models` | 需 `api` 或 `type`，或每个模型自带 `api` | 写 | 缺则 `no "api" specified` | 表单必选 `api`（或类型/模型级 api），不隐式补默认 |
| 新建自定义 + 无 `api`/`type`/`models`/`discovery` | — | — | `validateProviderHasSettings` 报错 | 保存前 error：「至少填写 Base URL、凭据、请求头、discovery 等一项」 |
| `auth: none` | 视上 | 需 `baseUrl` | 通过 | 允许 |

### 9.4 兼容与迁移规则（FR-05）

| 旧数据形态 | 处理 | 是否写回 `settings.json` |
|---|---|---|
| provider 由旧 UI 创建（带 `api: openai-completions`、模型带 5 个默认字段） | 视为显式值，行为不变；UI 可逐字段「恢复继承」 | 否（除非用户操作） |
| provider 由旧 UI 创建但手工删掉了 `api`，且 `models.length>0`、无 `type`、模型也无 `api` | 旧渲染会补 `api: openai-completions`；新渲染不补会报 `no "api" specified`。**迁移：加载时补写 `api: "openai-completions"`**（写回 settings.json 一次，幂等） | 是（仅此一项） |
| provider 有 `type` 无 `api` | 旧渲染会写 `api: openai-completions`（等于把 type 的协议覆盖面缩到 openai-completions）；新渲染不写，由 omp 按 `resolveProviderApi`（`api ?? type → openai-completions`）解析。**不补写**，但在 UI 提示「旧版本曾强制 `openai-completions`，当前继承由 omp 决定」 | 否 |
| `discovery` 含 `timeoutMs` 非正数 / 非法 type | 归一化丢弃非法字段（既有行为） | 下次保存时自然清理 |
| 顶层出现旧版未知键 | 忽略（`normalizeSettings` 不保留） | — |
| 模型带非法 `input` 模态 | 归一化过滤（既有） | 下次保存清理 |

### 9.5 状态计算规则（FR-12）

**输入事实（全部可观测，不猜）**

| 事实 | 来源 | 备注 |
|---|---|---|
| `isBuiltin` | catalog 含该 id | catalog 失败时按静态表 + 自定义 id 判断，状态标注「未验证」 |
| `hasOverride` / `isCustom` | `settings.providers[]` 是否含该 id | 两者互斥（同名即覆盖） |
| `disabled` | `config.yml` `disabledProviders` 含该 id（**仅精确匹配裸 id**；含路径/其它语法的条目在诊断页原样列出，不参与判定） | 来自 `ompSnapshot`（`omp-settings:list`） |
| `catalogEnv` | provider 的 `envVars[]`（auth 的 `env.vars` ∪ provider entry 的 `envVars`，保序去重） | helper 输出 |
| `envApp` | `catalogEnv` 中存在于 `settings.env` 的变量 | 主进程判定 |
| `envSystem` | `catalogEnv` 中不在 `settings.env` 但存在于宿主 `process.env` 的变量（只返回布尔） | 主进程判定 |
| `cfgCredential` | 该 id 对应 `CustomProvider` 的 `apiKey/auth`：`literal` / `env-name`（再分 `resolved-app`、`resolved-system`、`missing`）/ `command` / `none` / `oauth` | 主进程判定 |
| `stored` | `get_login_providers` 中该 id 的 `authenticated === true`，或 `get_logout_accounts` 账号数 > 0 | 内核 RPC；内核不可用 → `unknown` |
| `keyless` | catalog `allowUnauthenticated` 为真或本地引擎隐式 provider | helper 输出 + 内置本地引擎表 |
| `hasModels` | `omp models --json --kind all` 中存在 `provider === id` 的模型行 | catalog 结果；无结果时 `unknown` |
| `loginable` | `get_login_providers` 中该 id 存在且 `available !== false` | 内核 RPC；未就绪 → 未知（不显示登录按钮，只显示说明） |
| `health` | `model-health.json` 该 id 记录 + 指纹比对 → `ok` / `failed` / `stale` / 无 | 主进程 |

**派生主状态（互斥，按优先级从高到低取第一个命中）**

| 序 | 条件 | 主状态（中文） | 语气 | 副徽标上限 1 个 |
|---|---|---|---|---|
| 1 | `disabled` | 已停用 | 中性灰 | 覆盖中 / 自定义 |
| 2 | `hasOverride` | 覆盖中 | 强调 | 凭据来源 / 测试失败 |
| 3 | `isCustom` | 自定义 | 强调 | 凭据来源 / 测试失败 |
| 4 | 凭据可用（`envApp`/`envSystem`/`stored`/`cfgCredential` 已解析/`keyless`）且 `hasModels` | 可用 | 成功绿 | 来源（系统环境 / 已登录 / 应用内变量…） |
| 5 | 凭据可用但 `hasModels` 非真（`unknown` 或 false） | 已配置 · 未发现模型 / 已配置 · 未验证 | 警告 / 中性 | 来源 |
| 6 | 仅 `cfgCredential = env-name(missing)` 或 `missing-env` 命中（无其他凭据） | 环境变量未设置 | 危险 | — |
| 7 | `stored` 为真但无模型 | 已登录 · 未发现模型 | 警告 | 账号数 |
| 8 | 以上都不满足 | 未配置 | 中性 | 若 `loginable` 提示「可登录」 |

> 规则：任何情况下「未验证」（catalog 或内核不可用导致的未知）不得显示为「未配置」。`hasModels` 是「能不能用」的唯一事实；凭据存在但没模型时不得显示「可用」。

**凭据来源枚举（用于副徽标与详情头部）**：`应用内环境变量`（settings.env）、`系统环境变量`（只读）、`已登录（OAuth/已存凭据）`、`配置内 Key（models.yml）`、`命令型凭据（!command）`、`无需认证`、`未配置`。

**本地引擎（隐式 provider）状态**：`hasModels` 为真 → 「可用（N 个模型）」；catalog 无该 provider 的模型行 → 「未检测到（未运行）」；`omp models` 执行失败 → 「无法检测」。本地引擎不计入「未配置」。

### 9.6 保存 — 预检 — 备份 — 回滚 — 内核重启流程（FR-48…FR-50）

```
用户点击保存（SettingsModal.save）
  │
  ├─ 0. 前端：modelErrors（FR-06 errors）非空 → 阻断并定位
  ├─ 1. IPC ompbuddy:settings:save(patch)
  │      a. validateSettingsInput(合并后的设置) → errors 非空 ⇒ 失败（不写盘）
  │      b. providers 有变化？
  │           ├─ 是：runOmpModels(validate, providers=候选, 临时 agentDir, timeout 20s)
  │           │        configInvalid 或（!ok 且无模型）或 diagnostics 含 error ⇒ 失败（不写盘），返回 diagnostics
  │           └─ 否（仅 env / 其它键）：跳过 omp validate
  │      c. providers 或 env 有变化：
  │           写 last-good 快照（内存 pendingModelRollback + last-good.json）+ backupModelsConfig（保留 10 份）
  │      d. store.save(patch)：原子写 settings.json → 写 models.yml（空则删除）
  │      e. providers/env 有变化 ⇒ disposeKernel()（下次 ensureKernel 重建）
  │      f. 返回 { settings } / 失败 { error, diagnostics? }
  ├─ 2. 默认模型变化 ⇒ models:default:set（写 config.yml modelRoles.default）
  ├─ 3. ompChanges 非空 ⇒ validateOmpSettings → applyOmpSettings（不重启内核）
  └─ 4. 下次 ensureKernel 启动失败：
           isRollbackableModelConfigFailure(message) 为真 ⇒ 还原 pending/last-good 快照
           → disposeKernel → 重新 ensureKernel → 抛出「模型配置无效，已回滚到上一个可用配置：…」
           启动成功 ⇒ 清除 pendingModelRollback 与 last-good.json
```

| 触发 | 表单校验 | 原生 validate | 备份 | 写盘 | 重启内核 | 回滚可能 |
|---|---|---|---|---|---|---|
| `providers` 变化 | 是 | 是 | 是 | 是 | 是 | 是（启动失败时） |
| `env` 变化（如写内置 Key） | 是 | 否 | 是 | 是 | 是 | 否（env 不影响 models.yml 结构；启动失败不回滚） |
| `disabledProviders` / `modelRoles` 等（`ompChanges`） | helper 校验 | 否 | 否 | `config.yml` | 否 | 否 |
| 仅 `defaultModel` 变化 | — | 否 | 否 | `config.yml` | 空闲时重启（既有 `onSaveDefaultModel`） | 否 |

> 注意：`isRollbackableModelConfigFailure` 只覆盖 `models.yml` 结构类错误（`electron/omp/models.ts:199-202`）；`config.yml` 类错误不回滚。回滚发生在**下一次内核启动**，不是保存请求的同步返回；UI 依赖保存响应的错误条与内核启动失败的 toast。

### 9.7 环境变量规则（FR-44…FR-46）

1. `settings.env` 仅接受合法变量名 `^[A-Za-z_][A-Za-z0-9_]*$`；拒绝保留键（`RESERVED_KERNEL_ENV`：`PI_CONFIG_ROOT`、`PI_CODING_AGENT_DIR`、`PI_CONFIG_DIR`、`PI_PROFILE`、`OMP_PROFILE`、`PI_NO_PTY`、`NODE_OPTIONS`、`ELECTRON_RUN_AS_NODE`）与 `OB_` 前缀；值必须非空（去首尾空白后）。
2. 注入顺序（`buildIsolatedOmpEnv`）：先复制宿主 env（剔除 `OB_*`、`PI_*`、`OMP_*`、`ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`），再写入 `settings.env`，最后写入 `PI_CONFIG_ROOT`/`PI_CODING_AGENT_DIR`/`PI_NO_PTY`。**同名时 `settings.env` 覆盖宿主（Windows 不区分大小写）**。
3. 内置 provider 凭据解析优先级由 omp 决定：`models.yml` 字面量/`apiKey` > 已存 OAuth 凭据 > 环境变量（catalog `env` 顺序）；OmpBuddy 只负责把 `settings.env` 注入进程，不自行判断「哪个生效」——状态中用「应用内环境变量 / 系统环境变量 / 已登录 / 配置内 Key」标注来源。
4. 自定义 provider `apiKey` 值为环境变量名时：omp 按整串精确匹配进程 env；**匹配不到时按字面量发送**。OmpBuddy 必须在编辑器保存前与测试时给出 `ENV_MISSING`，并在提示中说明该后果。
5. 宿主环境变量只读：主进程仅通过 `envExists`（布尔）参与状态与提示，绝不把宿主值回传渲染层或写入 `settings.env`。
6. 本机 `.env` 文件不是 OmpBuddy 管理对象（omp 可能从 `<cwd>/.env`、`<agentDir>/.env` 读取）；诊断页提示这一点，但不读取、不展示其内容。
7. 复制值到剪贴板后 toast「已复制」，不回显值；显示 10s 后自动掩码。
8. 删除被引用变量：确认框列出引用方（catalog 映射的 provider、`apiKey === 变量名` 的自定义 provider）。

### 9.8 发现导入规则（FR-32、FR-33）

`omp models --json` 行字段（权威：`models-cli.ts:69-87`）：`provider, kind, id, selector, name, contextWindow, maxTokens, reasoning, thinking (effort[] | null), input, cost, pricingStatus, compat (对象或 null，extraBody 值脱敏为 "[redacted]")`。**没有 `supportsTools`**。

| 发现行字段 | 是否写入手动模型 | 规则 |
|---|---|---|
| `id` | 是 | 必填；已存在则不可勾选 |
| `name` | 是（仅当与 `id` 不同且非空） | 避免无意义重复 |
| `reasoning` | 是 | 仅当为 `false` 或该模型需要显式声明；`true` 可省略（继承）——实现取「仅在 `false` 时写入」更符合无损；`true` 写入无害但冗余，UI 在预览中展示将写入的字段 |
| `input` | 是 | 仅当数组非空且不是 `["text","image"]` 默认组合时写入（保持继承）；至少保证不把 `[]` 写盘 |
| `contextWindow` / `maxTokens` | 是 | 正整数时写入 |
| `cost` | 是 | 四字段齐全且均为非负数时写入；否则不写 |
| `kind` | 是 | 仅当 `kind !== "chat"` 时写入 |
| `thinking` | **否** | 行内只有 efforts 列表，缺 `mode`（schema 要求 `{mode, efforts}`），无法还原为合法结构；写错会覆盖 catalog 的 thinking 定义。保持不写 = 继承 |
| `compat` | **否** | 是「合并后的生效值」且 `extraBody` 已被脱敏为 `[redacted]`，回写会固化环境态并污染配置 |
| `pricingStatus` | 否 | 只读展示（定价来源状态） |
| `selector` | 否 | 派生值 |
| `supportsTools` | 不适用 | 不在输出中，无法复制 |

- 弹窗提示：「导入会把所选模型固化为手动模型，之后 catalog 更新不再自动生效；未导入的模型仍由自动发现 / catalog 提供。」
- 对内置 provider：提示「内置服务商优先用 `modelOverrides` 调整模型字段，而不是新增 `models`」。
- 「粘贴 YAML/JSON 单条」：解析为 `CustomModelConfig`，走 FR-06 校验。

### 9.9 模型选择器规则（FR-51、FR-52）

1. 数据源：`get_model_picker { query, limit }`（内核 RPC），返回 `rows`（含 `role?`、`roles?`、`thinking?`、`thinkingLevel?`、`overContext?`、`current?`）、`recent`、`total`。
2. `query` 为空时为首屏（含最近使用块，`recent` 为最近区块行数）；输入触发服务端过滤（防抖 120ms），不再用「一次拉 500 条再本地过滤」。
3. `limit` 默认 200；`total > rows.length` 时底部显示「还有 N 个结果，继续输入以缩小范围」，不静默截断。
4. 分组：`query` 为空时「最近 / 已用（前 recent 行）」置顶，其余按 provider 分组（固定常见 provider 顺序 + 字母序）；`query` 非空时保持 RPC 排序（相关性优先）并显示 provider 小标签。
5. 行内容：模型名 + `provider/id`（次级）+ 角色标签（`roles[].label` 或 `@role`）+ 思考档位（`thinking.length`）+ 当前强度（`thinkingLevel`）+ `overContext` 警示图标 + 当前项对勾。
6. 选择行为：`set_model`（保持现有）；不在此处修改 `modelRoles.default`（「设为默认」在设置页/角色页）。
7. 空态：无模型 → 「还没有可用模型」+「配置模型服务」；有模型但无匹配 → 「没有匹配的模型」；错误 → 错误文案 + 「重试」。
8. 底部：`刷新模型目录`（P1，调用 list/refresh 后重查）、`管理模型…`（既有）。

### 9.10 诊断、健康与错误码

**`ModelDiagnostic`（新增，主进程 → 渲染层）**

```ts
interface ModelDiagnostic {
  severity: "error" | "warning" | "info";
  code: ModelErrorCode;                       // 见 9.11
  scope: "config" | "provider" | "model" | "modelOverride" | "discovery" | "endpoint" | "health";
  provider?: string;
  model?: string;
  entryType?: "provider" | "model" | "modelOverride" | "discovery" | "config" | "endpoint";
  field?: string;                             // 如 baseUrl / apiKey / api / models[2].contextWindow
  message: string;                            // 面向用户中文（已脱敏）
  suggestion?: string;                        // 可操作建议
  raw?: string;                               // omp 原文（已脱敏、截断）
}
```

**`OmpModelsRunResult` 扩展**：新增 `diagnostics: ModelDiagnostic[]`；旧字段 `warnings`、`discoveryFailures`、`configInvalid`、`stderr` 保留（兼容现有调用方）。

**解析规则（FR-35）**

| stderr 形态（示例） | 诊断 |
|---|---|
| `Warning: models.yml validation failed — the entries named below were skipped` 后续每行明细 | 整体一条 `CONFIG_INVALID` error（scope=config）+ 每条明细 `entryType` 依据明细文本判定；能提取引号内 provider/model 名则填 |
| `Provider "x", model "y": no "api" specified. Set at provider or model level.` | `CONFIG_INVALID`，provider=x，model=y，field=`api` |
| `Provider x: "baseUrl" is required when defining custom models.` | provider=x，field=`baseUrl` |
| `Provider x: "api" or "type" is required when discovery is enabled at provider level.` | provider=x，field=`api`/`type` |
| `Provider x: "type: a" conflicts with "discovery.type: b", which implies type "c"` | provider=x，field=`type`/`discovery.type` |
| `Provider x: must specify "baseUrl", "headers", "apiKey", ...` | provider=x，field=`（至少一项设置）` |
| `custom providers disabled` | `CONFIG_INVALID` error，scope=config |
| `Warning: <provider> model discovery failed (<status>): <detail>` | `DISCOVERY_FAILED`，provider，raw=detail |
| 其他 `Warning:` 行 | `warning`，无法归属则仅 raw |

> 解析是「尽力而为」：无法归属的必须保留 `raw` 并可展开/复制，不得吞掉。

**`model-health.json`（`<userData>/model-health.json`）**

```json
{
  "version": 1,
  "entries": {
    "deepseek": {
      "status": "ok",              // ok | failed | skipped
      "code": "OK",                // ModelErrorCode 或 OK
      "message": "",               // 已脱敏的简短文案
      "latencyMs": 412,
      "httpStatus": 200,
      "testedAt": "2027-01-01T10:00:00.000Z",
      "scope": "endpoint",         // config | discovery | endpoint | chat
      "fingerprint": "<sha256 hex>"
    }
  }
}
```

**指纹（fingerprint）**：`sha256(JSON.stringify({ provider: 规范化后的 CustomProvider（无则 null）, env: [[NAME, sha256(value) 或 "missing"], ...按名排序] }))`，其中 `env` 名单 = 该 provider 的 catalog `envVars` ∪（`apiKey` 为环境变量名时的该名）。哈希只存结果，**不存明文或盐值敏感信息**；指纹不一致 → `stale`。

**写入/清除时机**

| 事件 | 动作 |
|---|---|
| `test` / `validate` 完成 | 写对应 provider 条目（validate 为 `scope: config`，`test` 为 `discovery`/`endpoint`） |
| 保存（providers/env 变化） | 不主动删；由指纹自然判定过期（`stale`） |
| 编辑草稿未保存 | 不改文件；前端按「草稿指纹 ≠ 已存指纹」即时显示「未保存的修改」提示（可选） |
| 登录成功 / 登出成功 / 清除凭据 | 删除该 provider 条目 |
| 删除 provider / 恢复备份 | 删除对应条目 / 整体清除已不存在 provider 的条目 |
| 文件损坏/缺失 | 视为无记录，下次测试重写 |
| 容量 | 最多 200 条，超出按 `testedAt` 淘汰 |

**`ModelErrorCode`（§9.10 与既有 `OmpModelsErrorKind` 的映射）**

| ModelErrorCode | 来源/触发 | 旧 `OmpModelsErrorKind` | 文案建议 | 建议动作 |
|---|---|---|---|---|
| `OK` | 测试通过 | — | 连接正常 | — |
| `CONFIG_INVALID` | 原生校验跳过/禁用 | `config` | omp 判定配置无效并跳过：{摘要} | 定位字段并修正 |
| `ENV_MISSING` | `apiKey` 为变量名但未定义（客户端预检） | `auth`（部分） | 环境变量 `X` 未设置 | 一键创建变量 / 改为直接填写 |
| `COMMAND_SKIPPED` | `!command` 元数据模式不执行 | — | 命令型凭据未在测试中执行，仅校验语法 | 保存后由内核实际请求验证 |
| `AUTH_FAILED` | HTTP 401/403 | `auth` | API Key 无效或无权限 | 检查/替换 Key，确认服务商选择正确 |
| `NOT_FOUND` | HTTP 404 或模型 id 不存在 | `not-found` | 接口地址或模型 ID 不正确 | 核对 Base URL 路径（是否缺 `/v1`）与模型 ID |
| `RATE_LIMITED` | HTTP 429 | `rate-limit` | 请求过于频繁或额度不足 | 稍后重试 / 查看账单 |
| `SERVER_ERROR` | HTTP 5xx | `server` | 服务端异常（HTTP {status}） | 稍后重试 |
| `TIMEOUT` | 请求/CLI 超时 | `timeout` | 服务响应超时 | 检查网络/代理/超时设置后重试 |
| `NETWORK` | 拒连/重置/不可达 | `network` | 无法连接到服务（{detail}） | 检查地址与网络 |
| `DNS_FAILED` | DNS 解析失败 | `dns` | 域名无法解析 | 检查域名拼写与 DNS |
| `TLS_FAILED` | 证书/握手失败 | `tls` | TLS 证书校验失败 | 检查代理/自签证书 |
| `BAD_URL` | URL 非法 | `bad-url` | 接口地址格式不正确 | 修正 Base URL |
| `REQUEST_REJECTED` | HTTP 400/422 | `unknown` | 服务拒绝了测试请求 | 检查协议类型（`api`）与 `compat` 设置 |
| `INVALID_RESPONSE` | 响应非预期结构 | `unknown` | 服务返回了无效响应 | 确认 Base URL 指向正确的 API |
| `DISCOVERY_FAILED` | 发现失败 stderr | — | 模型发现失败（{status}）：{detail} | 检查地址/服务是否启动/认证/发现类型 |
| `NOT_RUN` | 未测试 | — | 尚未测试 | 点击测试 |

> 实现要求：主进程只产出 `ModelErrorCode`；渲染层维护中文文案表（`src/lib/modelErrors.ts`），主进程侧文案用于 toast/错误返回。

### 9.11 OAuth 登录规则（FR-16…FR-19）

1. **权威集合**：`get_login_providers`（`rpc-mode.ts:3406-3418`）返回 `{ id, name, available, authenticated }[]`，其中 `authenticated = keys.source(storeCredentialsAs ?? id) !== undefined`（存在已存凭据，不区分 OAuth 或 API key）。只有该列表中的 provider 才显示「登录」按钮；catalog `authProviders()` 的 `loginKinds`（`oauth-code | device-code | api-key`）只用于：① 未启动内核时的静态说明（「此服务商在 omp 中支持浏览器登录 / 设备码登录」）；② 选择环境变量名与 `authUrl`。**不得**把 catalog 的 `loginKinds` 当作「可 RPC 登录」的依据。
2. **不使用 `login` 的情况**：`available === false`（`login` 会报 `Unknown OAuth provider`）；仅通过环境变量/Key 接入的 provider（目录不显示登录按钮，详情只显示 Key 接入）；用户已通过 Key 接入（仍可登录，登录后凭据优先级按 omp 规则更高，见 §9.7-3）。
3. **前置条件**：需要目标 workspace 的内核就绪。主进程在 `omp-auth:login` 内部先 `ensureKernel(workspace)`；取 `workspace = 当前设置所属 workspace || settings.defaultWorkspace`。失败返回 `{ code: "KERNEL_UNAVAILABLE" }`，UI 显示 FR-19 文案。
4. **超时**：`login` 的 RPC 等待超时 660s（内部 input 等待 600s + 余量）。不得使用 `ompbuddy:kernel:command`（90s 硬编码超时，`electron/main.ts:1603`）。
5. **交互映射**（全部经 `ompbuddy:frame` 的 `extension_ui_request`）：

| omp 方法 | 场景 | OmpBuddy 行为 | 已有/新增 |
|---|---|---|---|
| `open_url`（`url`/`launchUrl`/`instructions`） | onAuth：浏览器授权入口 | `shell.openExternal(launchUrl ?? url)` + 设置页内联横幅显示链接与 `instructions` + 「复制链接」 | **新增**（`App.tsx:1845-1872` 当前只处理 notify/cancel/select/confirm/input/editor/ask/form） |
| `input` | 粘贴授权码/回调 URL（onAuth 之后）；或 `riskAcknowledgement`（onAuth 之前，要求输入 `yes`，`oauth.ts:81-98`） | 复用现有输入弹窗（`pendingUi` → `ExtensionDialog`）；`riskAcknowledgement` 用多行展示风险全文，占位 `yes`；空值/取消 = 放弃登录（omp 将失败） | 复用 + 文案适配 |
| `notify` | `onProgress` 进度 | 现有 toast（`info`）→ P1 升级为登录状态行 | 复用 |
| `confirm` | （当前登录路径不使用） | 现有 | 复用 |
| `cancel` | 超时/取消 | 关闭对应输入弹窗 | 复用 |

6. **失败判定**：
   - 错误文本含 `requires secret input` 或 `requires interactive prompts` → `loginUnsupported` → FR-19 文案（不显示 `omp login`）。
   - 错误文本含 `Unknown OAuth provider` → 刷新 `get_login_providers` 后重试一次；仍失败显示通用错误。
   - 超时 → 「登录超时，请重试」。
   - 用户关闭输入弹窗 → 「已取消登录」（不当作错误 toast 的 error 级别，用 info）。
7. **成功后**：刷新 `get_login_providers`、`get_logout_accounts`、`omp models` 列表；清除该 provider 健康记录；toast「已登录 <名称>」+（若有）模型数变化说明。
8. **跨 workspace**：凭据写入共享的 `<agentDir>/agent.db`；登录时的 `refreshAfterLogin` 只作用于发起登录的 session（`rpc-mode.ts:3468`）。其它已启动的 workspace 内核可能仍持旧凭据，OmpBuddy 不强制重启它们；切换会话后由内核重新读取。列为开放问题 OQ-03。
9. **账号列表**：`get_logout_accounts { providerId }` 返回 `accounts[]`，结构 `LogoutAccount`（`credentialId:number`、`provider`、`label`、`detail`、`active`、可选 `connection`），`logout { providerId, credentialId }` 返回 `{ removed, remainingSource?, signOutError? }`；UI 只展示 `label`/`detail`/`active`，不解析内部字段含义。
10. **不提示本机 `omp login`**：全应用文案检查（含设置页、诊断页、错误文案）。

### 9.12 `providers-helper` 输出契约（FR-09）

```ts
interface ProviderCatalog {
  generatedAt: string;            // 运行 helper 的时间（ISO）
  ompVersion: string;             // 来自 app-info / package
  providers: CatalogProvider[];   // 按 displayName 排序
  providerApis: string[];         // 18 个 provider api
  modelApis: string[];            // 18 + runner apis（去 web-search）
  endpointTypes: Array<{ id: string; kind: "engine" | "gateway" }>;
  discoveryTypes: Array<{ id: string; options: string[]; impliedType?: string }>; // 8 个，options 如 ["timeoutMs","injectV1","advertisedReasoning"]
  modelKinds: string[];           // MODEL_KINDS 去 "search"
  thinkingModes: string[];        // ThinkingControlModeSchema 枚举
  efforts: { standard: string[]; all: string[] }; // STANDARD_EFFORTS / THINKING_EFFORTS
  compatKeys: string[];           // AXES wire 轴 key（有则输出，缺则不阻塞）
}
interface CatalogProvider {
  id: string;
  name: string;                   // 显示名（auth: connectedName ?? name ?? id；provider entry 无名称时回退）
  connectedName?: string;
  logo?: string;                  // catalog logo 别名
  envVars: string[];              // auth env.vars ∪ provider entry envVars（保序去重）
  loginKinds: Array<"oauth-code" | "device-code" | "api-key">;
  loginGroup?: { title: string; label: string };
  showInLoginList?: boolean;
  listedFrom?: number;
  disabledReason?: string;        // auth disabled
  allowUnauthenticated?: boolean;
  defaultModel?: string;
  baseUrl?: string;
  baseUrlEnv?: string;
  local: boolean;                 // 本地引擎集合：ollama / llama.cpp / lm-studio / apple-foundation-models
  authUrl?: string;               // 来自 api-key 型 login 的 authUrl（有则展示「获取 Key」）
}
```

- 数据来源：`@oh-my-pi/pi-catalog/compat/auth`（`authProviders()`）、`@oh-my-pi/pi-catalog/compat/providers`（`providerEntries()`、`endpointTypes()`、`endpointTypeAliases()`）、`@oh-my-pi/pi-catalog`（`MODEL_KINDS`、`INPUT_MODALITIES`）、`@oh-my-pi/pi-catalog/effort`（`STANDARD_EFFORTS`、`THINKING_EFFORTS`）、coding-agent `config/models-config-schema-bundle.ts`（`getModelsConfigSchemaBundle` 取 api/thinking 枚举；若无法稳定取值，退化为计划里的静态兜底并由 helper 标记 `degraded: true`）。
- 合并：以 `id` 为键，auth ∪ provider 条目；两者都没有但属于内置本地引擎（`ollama`、`llama.cpp`、`lm-studio`、`apple-foundation-models`）补入。
- 分类（`category`）由**前端**映射表决定：`常用`（deepseek、openai、anthropic、google、openrouter、groq、mistral、xai、ollama、lm-studio）、`订阅与登录`（loginKinds 非空且含 oauth-code/device-code）、`其他 API Key`、`本地引擎`、`网关与云平台`（bedrock/azure/vertex/gateway 类）、`其他`；未识别的落到「其他」。
- 不把 catalog 写入 `settings.json`；每次启动/升级自动跟随。

### 9.13 核心流程（FLOW-A…FLOW-J）

> 每步方括号内为实现落点/规则编号；括号外为产品行为。P1 流程在标题标注。

#### FLOW-A 内置 API Key 接入（P0｜FR-11、FR-12、FR-14、FR-15、FR-48｜AC-P0-01/02）

1. 打开 设置 › 模型与密钥 › 服务商：顶部栏显示目录状态与默认模型；左列表显示「已配置」「本地引擎」「全部服务商」。
2. 左列表点「DeepSeek」（或搜索 `deepseek`）：右侧显示未配置态详情（简介、环境变量名 `DEEPSEEK_API_KEY`、获取 Key 链接、Key 输入框）。
3. 粘贴 Key：去首尾空白 + 可见 ASCII 校验；输入框旁显示「测试」。
4. 点「测试」→ `omp-models:run { mode: "test", providers: [草稿内置 provider（apiKey=env 方式或直接 key）], targetProvider, env: 草稿 env }`（不写盘）。成功显示「连接正常 · 12 个模型 · 0.4s」；失败按 §9.10 给错误码 + 建议。
5. 点「保存并启用」→ `settings:save({ env: { ...env, DEEPSEEK_API_KEY: key } })` → 校验 → 备份 → 写盘 → 重启内核 → toast「已保存，DeepSeek 已可用」+ 动作「设为默认」（`models:default:set`）→ 刷新目录/状态 → 主状态变「可用」。
6. 若宿主已存在同名变量：第 3 步前提示「将覆盖系统环境变量（仅对 OmpBuddy 生效）」；若用户放弃保存，可看到「已检测到系统环境变量」状态（主状态「可用」+ 副徽标「系统环境变量」）。

**异常**：Key 无效 → 测试失败 `AUTH_FAILED`，不阻断保存？—— P0：测试失败不阻止保存（用户可能想先存后用），但保存前若用户未测试则保存后内核模型仍为空，状态显示「已配置 · 未发现模型」。文案提示「测试未通过，仍要保存吗？」。

#### FLOW-B OAuth 登录、账号管理与受限回退（P0：1–8；P1：9｜FR-16…FR-20｜AC-P0-05/06/07、AC-P1-02）

1. 服务商目录中，`loginable` 的 provider（来自 `get_login_providers`）显示「登录」；点开右侧详情显示「OAuth 登录」区块与「登录」按钮（无内核就绪时可点击，主进程会先尝试启动内核）。
2. 点「登录」→ `omp-auth:login(workspace, providerId)`（660s）。
3. 若返回 `riskAcknowledgement` 输入提示：弹窗显示风险全文，用户输入 `yes` 确认（不区分大小写），否则取消。
4. `open_url` 到达：系统浏览器打开授权页 + 设置页内联横幅显示链接、`instructions`、「复制链接」。
5. 用户在浏览器完成授权（或 omp 要求粘贴回调 URL/授权码）：弹窗输入 → 回传。
6. 期间 `notify` 进度显示为状态行/toast。
7. 成功 → 状态变「已登录」（或「可用」），账号列表出现账号；模型目录刷新。
8. 失败分类：`loginUnsupported` → 显示「该服务商需要终端交互才能登录，当前版本暂不支持在应用内完成」（无 `omp login` 提示）；超时 → 可重试；取消 → info。
9. （P1）若 `loginUnsupported` 且存在终端登录能力：按钮「在应用内终端登录」→ 打开 PTY 弹窗运行 `bun <cli> login <providerId>`（隔离 env）→ 退出码 0 后刷新状态；关闭弹窗终止进程。
10. 账号管理：详情 › 账号 → `omp-auth:accounts` 列表 → 选账号「退出登录」→ 确认（含角色引用提示）→ `omp-auth:logout` → 刷新。

#### FLOW-C 自定义网关（OpenAI 兼容）（P0｜FR-21…FR-24、FR-29、FR-32｜AC-P0-08）

1. 服务商页右上「添加服务商」→ 选模板「OpenAI 兼容网关」→ 生成草稿：`api: openai-completions`、其余为空、`id` 占位 `my-gateway`。
2. 填 `id`（实时校验格式/重复/同名内置）、`baseUrl`（URL 校验 + 警告）、凭据（直接填 Key / 引用环境变量 / 命令 / 无需认证）。
3. 凭据若选「引用环境变量」且未定义 → 黄色提示 + 「立即创建变量」。
4. 模型：`获取发现结果`（测试连接，走 `test`）→ 展示发现结果 →「从发现结果选择」弹窗（FR-32）勾选导入，或保留不固化、仅开启 discovery。
5. 「测试」→ 成功/失败反馈；「保存」→ 走 FLOW-I → 成功后服务商状态「自定义 · 可用」，模型目录出现模型。
6. 「设为默认」（模型行或保存 toast）。

#### FLOW-D 本地引擎（P0｜FR-13、FR-21、FR-24｜AC-P0-23）

1. 左列表「本地引擎」区块显示 Ollama / LM Studio / llama.cpp（及 macOS 的 Apple）状态。
2. Ollama 运行中：状态「可用（N 个模型）」，展开可见模型（点击可设为默认或查看详情；不可用时显示启动提示与文档链接）。
3. 未运行：状态「未检测到（未运行）」+「重试检测」+ 说明「安装并启动 Ollama 后，omp 会自动发现，无需在这里配置 Key」。
4. 远程/自定义地址：点「自定义地址」→ 模板「本地引擎（自定义地址）」预填 `auth: none`、`discovery.type`、`baseUrl`，选择 `api`（或 `type`）后测试发现。

#### FLOW-E 覆盖内置服务商（P0｜FR-04、FR-25｜AC-P0-10）

1. 内置详情右上「覆盖默认配置」（或新建自定义时填了内置同名 id）。
2. 表单提示「正在覆盖内置服务商 `<id>` 的默认行为；未填写的字段继续沿用内置默认」。
3. 只开放 provider 级字段：`baseUrl`、凭据、`headers`、`modelOverrides`（JSON，通配符说明）、`compat`、`authHeader`、`disableStrictTools`、`discovery`、`extra`；不出现 `api` 默认值、不出现「添加模型」。
4. 填 `baseUrl` + `modelOverrides`（如 `{"claude-*": {"reasoning": false}}`）→ 测试（走 test；覆盖型无 discovery 时主进程 `GET /models` 探测新地址）→ 保存。
5. 状态变「覆盖中」；模型目录中该 provider 模型反映覆盖结果。
6. 「移除覆盖」→ 确认（说明会恢复内置默认，若已被角色引用需先确认）→ 删除 provider 条目 → 保存 → 状态回「可用/未配置」。

#### FLOW-F 模型编辑与从发现导入（P0｜FR-29、FR-30、FR-32…FR-34｜AC-P0-14）

1. 服务商详情 › 模型区 →「从发现结果选择」→ 弹窗（搜索、多选、展开预览、已存在不可选）→ 勾选 →「导入所选（N）」→ 生成手动模型（映射见 §9.8）→ 表格出现行且标记来源「手动」。
2. 未导入的模型仍在「发现」视图只读展示（标签「自动发现」）。
3. 行「编辑」→ 抽屉：只改 `contextWindow` 等字段；留空字段保持「继承」；保存后 YAML 预览即时更新（草稿预览提示）。
4. 行「设为默认」→ `models:default:set`；「复制 selector」→ 剪贴板；「删除」→ 确认（被引用时列出引用）。
5. 保存 → 预检（若模型缺 api 或 cost 不全 → 定位到该模型字段）。

#### FLOW-G 错误定位与修复（P0｜FR-35、FR-39、FR-40、FR-41、FR-43｜AC-P0-15/16/17）

1. 保存触发原生校验失败 → 设置页顶部错误条（首条摘要 + 「展开详情」）→ 自动选中并展开问题 provider；对应字段高亮 + 错误文案 + 建议；模型级错误定位到该模型行。
2. 无法定位的诊断列在错误条内，可展开原文、复制（已脱敏）。
3. 测试失败：详情头部显示红色结果卡（错误码标题、说明、建议、耗时、时间）；服务商列表行出现失败徽标。
4. 切换服务商 / 关闭重开设置：徽标与结果仍在（`model-health.json`）。
5. 修改该 provider 任意字段并保存：指纹变化 → 结果卡显示「结果已过期（配置已变更）」；重新测试成功 → 清除失败徽标。
6. 「诊断与备份」页：查看 YAML 预览（遮罩 Key）→ 「重新校验当前配置」→「打开 models.yml」。

#### FLOW-H（P1）导入导出 / 备份 / 凭据迁移｜FR-56…FR-60｜AC-P1-03/04/05/09

1. 导出：默认脱敏 → 保存文件；勾选「包含密钥」→ 二次确认 → 导出。
2. 导入：选文件 → diff 预览（新增/覆盖/冲突/与内置同名/无效项）→ 选策略 → 合并 → 走 FLOW-I。
3. `models.yml` 导入：解析预览（保留字段 / `extra` / 将被拒绝的未知键）→ 导入到草稿 → 保存。
4. 备份：列出备份（时间/服务商数/默认模型）→ 恢复：先备份当前 → 恢复 → 预检 → 若失败保留当前。
5. 凭据迁移（P2）：展示说明与风险；不自动执行。

#### FLOW-I 保存 — 预检 — 回滚（横切，P0｜FR-48…FR-50｜AC-P0-02/15/22）

见 §9.6 流程图；UI 表现为：底部保存按钮 loading → 失败 toast + 顶部错误条（可定位）/ 成功 toast → 若内核重启后启动失败且可回滚 → toast/错误条「模型配置无效，已回滚到上一个可用配置：…」。

#### FLOW-J 环境变量管理（P0：1–6；P1：7｜FR-44…FR-47｜AC-P0-19、AC-P1-07）

1. 环境变量页列出 `settings.env` 全部变量（掩码）与系统只读同名提示。
2. 新增：输入变量名 → 出现 catalog 候选（`DEEPSEEK_API_KEY · DeepSeek`）→ 选中 → 填值 → 自动去空白 → 保存。
3. 显示/隐藏：点眼睛显示 10s 后自动隐藏；复制 toast「已复制」。
4. 行内显示引用方（「被 DeepSeek、自定义网关 `corp-gw` 引用」）。
5. 删除被引用变量 → 确认框列出引用方与后果。
6. 保存 → 走 FLOW-I（env-only 不跑 models 校验，仍重启内核）→ 目录状态刷新。
7. （P1）批量粘贴 `.env` → 预览（新增/覆盖/非法）→ 合并。

### 9.14 非功能需求

| ID | 类别 | 要求 |
|---|---|---|
| NFR-01 | 安全 / 脱敏 | 见 FR-61；`model-health.json` 不存 Key；错误/告警/导出/预览全部默认脱敏；主进程不向渲染层返回宿主 env 值；OAuth 凭据只在隔离 `agent.db` |
| NFR-02 | i18n | 7 个 locale + `electron/locales`；新增 `MessageKey` 必须 7 份同步（`typecheck` 保障）；技术字段保留英文原名 + 中文标签（「自动发现类型 `discovery.type`」）；中文文案用词统一（「服务商」指 provider、「模型」指 model、「凭据」指 credential） |
| NFR-03 | 可访问性 | 见 FR-63；对比度沿用现有 token；交互元素 ≥ 28×28 px 命中区；键盘可达全部功能；`prefers-reduced-motion` 下不使用动效旋转以外动画；RTL（ar）下主从布局镜像（沿用现有 `rtl.css` 机制） |
| NFR-04 | 性能 | 打开模型设置首屏：catalog（缓存命中 ≈0ms，未命中 helper ≤2s）+ `omp models list`（既有缓存路径，≤3s 典型）；搜索输入到结果 ≤150ms；测试/校验按钮防重复；保存只重启一次内核 |
| NFR-05 | 离线 / 失败降级 | catalog helper 失败 → 静态目录 + 横幅；`omp models` 失败 → 目录区显示错误 + 重试，不阻塞本地编辑与保存（保存仍会跑 validate）；内核不可用 → OAuth 区域显示说明，Key 接入、自定义编辑、YAML 预览仍可用；`model-health.json` 损坏 → 视为空 |
| NFR-06 | 兼容性 | 旧 `settings.json`（任意历史版本）可加载并满足 §9.4；`version` 仍为 1；Windows/macOS/Linux 桌面端一致（本地引擎检测按平台） |
| NFR-07 | 可测试性 | 纯函数（normalize/render/validate/迁移/诊断解析/指纹/`.env` 解析）单测；IPC 契约测试；原生 fixture 测试 |
| NFR-08 | 可维护性 | 拆分 `ModelsSettingsPanel.tsx` 为 `ModelSettingsShell`、`ProvidersPanel`、`ProviderDetail`、`ProviderQuickSetup`、`ProviderModelsSection`、`ModelEditDrawer`、`DiscoverImportDialog`、`ModelCatalogPanel`、`EnvVarsPanel`、`DiagnosticsPanel` 等组件（见 UX 文档 §10）；状态仍走现有 `SettingsModal` 草稿 + `ompChanges`；不新增状态库 |

---

## 10. 验收标准（Given / When / Then）

### 10.1 P0

| ID | FR | Given | When | Then |
|---|---|---|---|---|
| AC-P0-01 | FR-09、FR-10、FR-11 | 全新 profile，catalog helper 正常 | 打开 设置 › 模型与密钥 › 服务商 | 列表显示「已配置（空态引导）」「本地引擎」「全部服务商（按类别分组）」；可见 DeepSeek、OpenAI、Anthropic、Google、OpenRouter、Groq、Mistral、Ollama；搜索 `deepseek`、`DEEPSEEK_API_KEY`、`深度` 任一可命中 DeepSeek；helper 失败时显示回退目录 + 「服务商目录读取失败」横幅 + 重试 |
| AC-P0-02 | FR-14、FR-15、FR-48 | 全新 profile，有效 DeepSeek Key | 服务商 › DeepSeek › 粘贴 Key → 测试 → 保存并启用 | 测试显示「连接正常 · N 个模型 · 耗时」；`settings.json.env.DEEPSEEK_API_KEY` 写入；保存后 toast 含「设为默认」；`models.yml` 内容不含 DeepSeek 条目（内置走 env）；状态变「可用」；模型目录出现 DeepSeek 模型；已存在宿主同名变量时保存前有覆盖提示 |
| AC-P0-03 | FR-12、FR-45 | 宿主环境已设 `OPENAI_API_KEY`，`settings.env` 未设 | 打开服务商页 | OpenAI 主状态为「可用」或「已配置 · 未发现模型」，副徽标「系统环境变量」；页面不出现任何宿主 Key 的值；未配置项显示「未配置」而非「未验证」以外的错误状态；catalog 不可用时显示「未验证」 |
| AC-P0-04 | FR-23、FR-41 | 自定义 provider 草稿，`apiKey` 引用 `NOT_SET_KEY` | 查看字段 / 点击测试 / 点「立即创建变量」填值后测试 | 字段旁黄色提示「变量未定义时 omp 会把变量名当作 Key 发送，导致 401」；测试返回 `ENV_MISSING` 且文案含变量名；创建变量后重测不再报 `ENV_MISSING`，`settings.env.NOT_SET_KEY` 已写入 |
| AC-P0-05 | FR-16、FR-17 | 内核就绪，`get_login_providers` 含 `available:true` 的 `anthropic` | 服务商 › Anthropic › 登录 → 输入 `yes`（若要求）→ 浏览器授权 → 粘贴授权码 | 系统浏览器打开授权 URL 且页面内可复制链接；输入弹窗标题/提示来自 omp；等待超过 90s 不超时（660s 内成功返回）；成功后状态含「已登录/可用」、账号列表 ≥1、模型目录刷新；`model-health` 中该 provider 条目被清除 |
| AC-P0-06 | FR-19 | `get_login_providers` 含 `available:true` 的受限 provider（或 `login` 返回 requires secret/interactive） | 点击登录 | 显示「该服务商需要终端交互才能登录，当前版本暂不支持在应用内完成」；全页面不出现 `omp login` 字样；P1 上线后出现「在应用内终端登录」（AC-P1-02） |
| AC-P0-07 | FR-18 | 已登录且有 ≥1 个账号 | 详情 › 账号 › 退出登录 → 确认 | 确认框列出账号 `label`；若被角色引用则列出引用；退出后账号列表减少、模型目录刷新、状态按剩余凭据回退（仍有其他凭据 → 可用，否则未配置） |
| AC-P0-08 | FR-21…FR-24、FR-27、FR-29 | 空白 profile | 添加服务商 → 模板「OpenAI 兼容网关」→ 填 id `gw`、baseUrl、Key → 测试 → 保存 | 草稿带 `api: openai-completions`；保存后 `models.yml` 含 `"gw"` 且字段顺序符合 §9.2；`omp models --json` 无告警；模型目录与默认模型下拉可选 `gw/...`；「空白」模板不写 `api`；`type: openai` + `discovery.type: ollama` 即时提示 |
| AC-P0-09 | FR-03、FR-04 | 自定义服务商，添加一个只填 `id: m1` 的模型 | 保存 | 生成的 `models.yml` 中该模型仅有 `id: "m1"` 一行，不出现 `name/reasoning/input/contextWindow/maxTokens`；`omp models --json` 加载该模型成功（catalog/默认补齐） |
| AC-P0-10 | FR-04、FR-25 | 内置 `anthropic` 未配置 | 详情 › 覆盖默认配置 → 只填 `baseUrl` 与 `modelOverrides: {"claude-*": {"reasoning": false}}` → 保存 | 生成 YAML 中 `"anthropic"` 仅有 `baseUrl` 与 `modelOverrides`，无 `api`、无 `models`、无 `type`；`omp models --json` 无 `validation failed`；状态「覆盖中」；「移除覆盖」后条目消失、状态恢复 |
| AC-P0-11 | FR-01、FR-02、FR-04 | 自定义 provider 配置 `thinking{mode,efforts,defaultLevel}`、`cost` 四字段、`supportsTools:false`、`maxContextWindow`、`headers`、`compat`、`modelOverrides` 通配键、`authHeader`、`disableStrictTools` | 保存并实跑 `omp models --json` | YAML 完整输出且字段名/结构与 schema 一致；原生无告警；`thinking.efforts` 等值在目录行中体现（`thinking` 数组） |
| AC-P0-12 | FR-05 | 旧 `settings.json`：A）旧 UI 创建的 provider（含默认字段与 `api`）；B）手工删掉 `api` 但含 `models` 的 provider；C）带 `name/reasoning/contextWindow/maxTokens/input` 默认值的旧模型 | 升级后首次启动 | A：配置不变、模型可用；B：加载时补写 `api: "openai-completions"` 一次，模型仍可用，不出现 `no "api" specified`；C：字段保留，模型抽屉中显示为「显式设置」可「恢复继承」；再次启动无重复写入（幂等） |
| AC-P0-13 | FR-06、FR-22、FR-30 | 模型编辑抽屉 | 构造非法输入：`cost` 只填 input；`thinking` 只选 mode 不选 efforts；`maxContextWindow < contextWindow`；`kind` 选 `search` 不存在；`api` 留空且 provider 无 `api/type` | 每项即时或保存前报错并定位到字段；错误文案指出具体规则；无法保存；修正后可保存 |
| AC-P0-14 | FR-29、FR-30、FR-32…FR-34 | 发现返回 80 个模型，其中 5 个已存在 | 打开发现导入弹窗 → 搜索 → 勾选 3 个 → 导入 → 保存 | 80 个全部可滚动浏览；已存在 5 个不可勾选并标「已存在」；仅新增 3 行手动模型；导入行含 `id/name/reasoning/input/contextWindow/maxTokens/cost/kind` 中适用字段，不含 `thinking/compat/pricingStatus`；未导入模型仍显示为「自动发现」；有「保留为自动发现」说明文案 |
| AC-P0-15 | FR-35、FR-40 | 草稿含 `type: openai` + `discovery.type: ollama` 的 provider | 保存 | 顶部错误条显示摘要；自动选中并展开该 provider；`type`/`discovery.type` 字段高亮并给出建议；无法拒绝保存；点击「展开详情」可看到脱敏后的 omp 原文 |
| AC-P0-16 | FR-39 | 对 provider X 测试失败 | 切换到其他 provider → 关闭设置 → 重新打开设置 | provider X 行仍显示失败徽标与上次时间；结果卡显示原错误码与文案；修改 X 任一字段并保存后显示「结果已过期」；重测成功徽标消失；`model-health.json` 中无任何 Key 明文 |
| AC-P0-17 | FR-37、FR-41 | 模拟场景：401、404、429、5xx、超时、DNS 失败、非法 URL、非 JSON 响应、命令型凭据、环境变量缺失 | 执行测试 | 分别显示 §9.10 对应错误码的中文标题 + 说明 + 建议；命令型显示「未执行，仅校验语法」；环境变量缺失显示变量名；stderr 与 toast 中无原始 Key |
| AC-P0-18 | FR-36、FR-42、FR-43 | 存在告警与至少 1 个发现失败 | 打开模型目录 / 诊断与备份 | 顶部栏显示告警数与上次刷新时间；目录表格可按 provider 与 kind 过滤；行显示思考档位与定价状态；告警展开后标注 provider、可复制（脱敏）、可跳转；YAML 预览默认遮罩 Key，切明文 10s 后自动遮罩；「重新校验当前配置」展示诊断结果；「打开文件」可用 |
| AC-P0-19 | FR-44、FR-61 | `settings.env` 含 3 个变量，其中 1 个被自定义 provider 引用 | 打开环境变量页 → 点显示 → 点复制 → 删除被引用变量 | 默认全部掩码；点显示 10s 后自动掩码；复制 toast 不显示值；引用行显示「被 … 引用」；删除弹出确认并列出引用方与后果；新增变量输入时出现 catalog 候选 |
| AC-P0-20 | FR-51 | 没有任何可用模型 | 打开输入框模型选择器 | 显示「还没有可用模型」+「配置模型服务」按钮，点击打开设置 › 模型与密钥；不再出现「还没有配置自定义模型」 |
| AC-P0-21 | FR-26、FR-46 | `modelRoles.default = "gw/m1"`、`fallbackChains.default` 含 `gw/m2` | 删除 `gw` / 删除 `m1` / 停用 `gw` / 删除被 `apiKey` 引用的环境变量 | 删除与改名被阻止并列出引用（角色、备用链、模型）；停用提示先更换默认模型；删除环境变量列出引用方；选择「同时清空引用」并确认后可完成且配置合法 |
| AC-P0-22 | FR-50、FR-53 | 现有角色配置（含 `default`、`advisor`、`fallbackChains`） | 打开「角色与预设」标签页并修改非 default 角色后保存 | 角色矩阵、Advisor 卡、备用链行为与改造前一致；Hero 与矩阵 `default` 仍共享同一 draft 且只写入一次；`default` 仅在 Hero/矩阵同一路径保存；无重复挂载的角色面板 |
| AC-P0-23 | FR-13 | 本机 Ollama 已启动且有模型 / 未启动 | 打开服务商页 | 已启动：本地引擎显示「Ollama · 可用（N 个模型）」并列出模型；未启动：显示「未检测到（未运行）」+ 启动说明 + 「重试检测」；「自定义地址」打开预填 `auth:none` + `discovery.type` 的模板 |
| AC-P0-24 | FR-07、FR-62、FR-63、FR-64、FR-65 | 仓库根目录 | 运行 `npm run typecheck`、`npm test`、`npm run build:debug` | 全部通过；7 个 locale 与 electron locale 实现编译无缺 key 报错；新增单测/fixture 全绿；消息/按钮有可访问名称 |

### 10.2 P1（关键项）

| ID | FR | Given | When | Then |
|---|---|---|---|---|
| AC-P1-01 | FR-38 | 已配置的 OpenAI 兼容模型 | 点「测试该模型」 | 先显示计费提示并确认后发起一次 `max_tokens=1` 请求；仅返回状态与延迟，不保留响应正文；不支持协议回退端点测试并注明 |
| AC-P1-02 | FR-20 | 受限登录 provider | 点「在应用内终端登录」 | 弹窗内出现隔离 profile 的 `login <provider>` 终端；完成授权并退出码 0 后状态刷新为已登录；关闭弹窗进程被终止；不启动 `OmpCli` 会话终端、不影响已运行内核 |
| AC-P1-03 | FR-56 | 配置含字面量 `apiKey`、敏感 header、`extraBody`、`env` 值 | 默认导出 JSON | 导出文件不含上述明文，`apiKey` 为 `[REDACTED]`、环境变量名保留；勾选「包含密钥」需二次确认，取消则不导出 |
| AC-P1-04 | FR-57 | 导出文件含与现有配置冲突的 provider 与与内置同名的覆盖项 | 导入 | 预览列出新增/覆盖/冲突/同名内置；选择策略后合并；保存走原生校验；无效项被跳过并说明 |
| AC-P1-05 | FR-59 | `backups/models` 有 ≥2 份快照 | 打开备份列表 → 恢复某份 | 列表显示时间/服务商数/默认模型；恢复前先创建当前备份；恢复后预检通过并重启内核；预检失败时当前配置不变 |
| AC-P1-06 | FR-52、FR-54 | 模型 > 200 个 | 打开选择器输入关键词 / 使用键盘 ↑↓ Enter Esc | 输入后服务端过滤返回并展示「还有 N 个结果」；最近分组置顶；Enter 选中并 `set_model`；Esc 关闭且焦点归还；角色下拉分组并标注不可用原因 |
| AC-P1-07 | FR-47 | 剪贴板含 `.env` 文本（含注释、`export`、引号、非法行） | 点击「批量粘贴」 | 预览区列出新增/覆盖/非法项；确认后仅合并合法项；非法项被忽略并说明 |
| AC-P1-08 | FR-28、FR-31 | 高级区/模型抽屉 | 编辑 `compat.extraBody`、`modelOverrides` 表格、`thinking.effortMap`、`promptCache`、`baseUrl` 覆盖等 | 结构化控件读写 round-trip 与 JSON 等价；未知 `compat` key 保存后仍保留并显示告警；YAML 预览一致 |
| AC-P1-09 | FR-58 | 含 `providerIcons`、`fallbackImageCountBudget`、未知键的 `models.yml` | 导入 | 合法字段解析进草稿，未知键在预览中标为「将被 omp 拒绝」；导入后保存通过原生校验 |
| AC-P1-10 | FR-08 | 设置 `providerIcons: {"gw":"provider:deepseek"}` 与 `fallbackImageCountBudget: "off"` | 保存 | `models.yml` 顶层出现这两个键且原生校验通过；未设置时不出现 |

---

## 11. 依赖、风险与开放问题

### 11.1 依赖

| 依赖 | 说明 | 风险缓解 |
|---|---|---|
| vendored omp 19.8.16 的 catalog / schema 内部模块 | `providers-helper` 通过源码相对路径动态 import（同 `settings-helper`） | helper 失败回退静态目录 + 标记降级；catalog 输出只断言字段存在与数量一致，不硬编码易变数量 |
| `omp models --json` 输出字段与 stderr 文案 | 诊断解析是文案级契约 | fixture 测试；无法解析保留 raw；升级 omp 时跑 fixture |
| `get_login_providers` / `login` / `get_logout_accounts` / `logout` RPC | 登录能力 | 专用 IPC + 660s 超时；受限错误映射为诚实提示 |
| `node-pty`（P1 终端登录） | 已有 `OmpCli` 使用 | P1 才引入独立生命周期进程 |
| 现有保存管线（预检、备份、回滚、内核重启） | P0 不改变语义 | 结构化诊断只做加法；旧字段保留 |

### 11.2 风险

| 风险 | 影响 | 缓解 |
|---|---|---|
| 旧配置默认值固化，用户以为「我设了 128K」 | 行为与预期不符 | UI 标「显式设置」+「恢复继承」；文档说明；不自动净化（R-09） |
| 去掉 `api` 推导导致旧手工配置报错 | 保存被拦 | FR-05 一次性迁移；校验文案明确给出修复动作 |
| OAuth 在部分 provider 上失败（需 secret/前置交互） | 用户失望 | P0 诚实提示 + P1 终端登录；不出现无效引导 |
| 登录后其它 workspace 内核凭据未刷新 | 切会话后模型列表异常 | 开放问题 OQ-03；文档提示「切换会话后重新选择模型」 |
| stderr 格式随 omp 升级变化 | 定位失效 | 保留 raw；解析器集中 + fixture；升级清单加入模型 fixture 回归 |
| 主进程 `GET /models` 探测与内核网络环境不同（代理/CA） | 测试通过但内核调用失败 | UI 明确注明；P1 评估将探测迁到 Bun helper（OQ-04） |
| 保存触发内核重启打断进行中任务 | 体验受损 | P0 静态提示 + 保存时禁用重复；P1 加入运行中任务确认（OQ-05） |
| helper 覆盖字段不足（如 `compatKeys` 取不到） | 高级区缺说明 | `degraded` 标记 + 前端静态说明表兜底 |
| 目录条目过多（130+）造成左侧列表冗长 | 导航负担 | 分组折叠（默认只展开「已配置」「本地引擎」「常用」）、搜索优先 |
| 多语言 7 份同步成本 | 漏译 | `MessageKey` 类型约束 + 先 zh-CN/en 定稿再同步 |

### 11.3 开放问题

| ID | 问题 | 当前倾向 | 需要谁决定 |
|---|---|---|---|
| OQ-01 | `get_login_providers` 的 `authenticated` 是否包含 API key 型凭据（`storeCredentialsAs`）？若包含，状态文案「已登录」应改为「已有已存凭据」 | 文案用「已登录 / 已存凭据」，账号数 >0 才显示「已登录」 | 开发核对 `keys.source` 行为后定稿 |
| OQ-02 | `login` 在 RPC 模式下若浏览器授权长时间无响应，是否可取消？（当前无 cancel 命令，只能等 660s 超时或 dispose 内核） | P0 不清求取消；超时后提示重试；P1 评估 dispose 目标内核作为取消 | 开发 |
| OQ-03 | 登录/登出后是否需要 `disposeKernel` 其它 workspace 内核以强制刷新凭据？ | P0 不做；切换会话时由 `get_available_models` 重新解析；若实测仍陈旧，P1 在登录成功后对其它 workspace 发一次性提示或 dispose | 开发 + 测试 |
| OQ-04 | 无 discovery 的端点探测是否迁移到 Bun helper 以复用 omp 的网络/代理配置？ | P0 保持主进程 fetch + 注明差异；P1 评估 | 开发 |
| OQ-05 | 内核有运行中任务时保存是否二次确认？ | P1；需要 App 暴露 busy 状态 | 产品 + 开发 |
| OQ-06 | 模型目录/选择器是否需要对非 chat 模型（image/tts/judge）做分区展示？ | P0 只在目录标签页展示 kind 列并过滤；选择器按 RPC 返回为准 | 产品 |
| OQ-07 | `providerIcons` 是否应默认由 `ModelVendorIcon` 映射生成并写回 `settings.json`？ | 不自动写；仅用户显式设置时写入（避免与 catalog logo 冲突） | 设计 + 开发 |
| OQ-08 | 覆盖型 provider 在 P1 若允许手动 `models`，是否同时提示「将替换（而非追加）内置模型」并强制二次确认？ | 是 | 产品 |
| OQ-09 | 环境变量页是否展示来自工作区 `.env` 文件的变量（只读）？ | P0 不展示，仅诊断页文字提示；隐私与解析成本待评估 | 产品 |
| OQ-10 | 测试结果是否需要在会话/模型选择器里也展示失败徽标？ | P0 只在设置页；P1 评估选择器行 | 产品 |

---

## 12. 里程碑建议

| 里程碑 | 内容 | 出口条件 | 建议时间 |
|---|---|---|---|
| M0 评审定稿 | 本 PRD + UI/UX 文档评审通过；OQ-01 确认 | 评审记录签字 | 第 0 周 |
| M1 底座 | B1（FR-01…FR-07）+ fixture | AC-P0-09/11/12/13/24 通过 | 第 1 周前半 |
| M2 目录 + 接入 | B2、B3（FR-09…FR-19） | AC-P0-01/02/03/04/05/06/07 通过 | 第 1 周后半 – 第 2 周前半 |
| M3 自定义 + 模型 | B4（FR-21…FR-27、FR-29、FR-30、FR-32…FR-34） | AC-P0-08/10/14 通过 | 第 2 周前半 |
| M4 诊断 + 收尾 | B5（FR-35…FR-37、FR-39…FR-46、FR-48…FR-51、FR-53）+ 回归 | 全部 AC-P0 + `typecheck`/`test`/`build:debug` 通过 | 第 2 周后半 |
| M5 P0 发布候选 | 手工走查 FLOW-A…FLOW-G、FLOW-I、FLOW-J；埋点/文档更新（`docs/configuration.md`） | 走查记录 | 第 2 周末 |
| M6 P1 | 见 §6.2 | AC-P1 通过 | 第 3–4 周 |

---

## 13. 对原方案的评审意见（采纳 / 调整 / 延后 / 不采纳）

> 说明：「落点」列为本文档对应章节/FR；「依据」为代码或 vendor 行号。

| ID | 原方案条目 | 结论 | 评审理由与修改 | 落点 |
|---|---|---|---|---|
| R-01 | 「三张底座 + 六条工作流」总体方向；omp 唯一真源；不修改 vendor | **采纳** | 方向成立，且 `settings-helper` 已证明「Bun helper 读 omp 内部模块」可行（`electron/omp/settings-helper.ts:246-254`） | §1、§3 |
| R-02 | 无损数据模型：去 `normalizeModel` 默认、render 只写显式字段 | **采纳** | 与 omp「patch 语义」一致；旧字段保留 + 逐字段恢复继承 | FR-01…FR-04 |
| R-03 | 「覆盖型 provider 不默认写 `api`；只有用户显式设置或模板/明确需要时才输出」 | **调整** | 删除「或明确需要时」——`renderModelsYml` 一律不推导；并补「必须有 api」决策表：覆盖型不写 models 合法；覆盖型写 models / 新建无 api 有 models 都会触发 `no "api" specified`（`models-config.ts:283-290`）；新建仅 discovery 需 `api` 或 `type`（`:237-243`） | §9.2、§9.3、FR-04/FR-25 |
| R-04 | `cost` 允许部分字段 | **不采纳（对 models[]）；仅对 modelOverrides 采纳** | `ModelDefinitionSchema.cost` 四字段必填（`models-config-schema-bundle.ts:290-295`），部分字段会使模型被 schema 拒绝；`ModelOverrideSchema.cost` 才可选（`:354-359`） | §9.1、FR-06、FR-30 |
| R-05 | 「未知字段继续进 `extra` 原样输出」 | **调整** | `ProviderConfigSchema` / `ModelDefinitionSchema` 为封闭 schema（`:446-488`、`:276-340`），schema 外未知键会导致条目被跳过或整配置禁用；`extra` 只能承载「当前 schema 已定义但本版本未结构化」的字段；任意键由保存前 validate 拦截并定位。只有 `compat` 内的未知 key 是「告警并保留」（`models-config.ts:456-499`） | §9.1、FR-27、FR-35 |
| R-06 | 模型 `kind` 枚举含 `search` | **调整（修正）** | `ModelKindSchema = MODEL_KINDS.filter(k => k !== "search")`（schema bundle:180），`search` 不可写入 `models.yml`；模型级 `api` 还允许 runner apis（`ModelApiSchema`，:177-180） | §9.1、§9.12 |
| R-07 | `thinking` 只提「mode 下拉 + efforts」 | **补充（采纳并明确）** | schema 要求 `thinking` 至少含 `efforts` 或旧式 `levels`/`minLevel+maxLevel`（:210-216），只选 mode 非法 | §9.1、FR-30 |
| R-08 | 模型 ID 空白字符从硬错误降为警告 | **不采纳** | omp 虽接受（schema 只要求非空），但 selector `provider/model id` 与角色值难以区分，且现有 `validateSettingsInput` 已阻断（`electron/store.ts:352`）；保留阻断最稳 | FR-06 |
| R-09 | 旧配置「保留旧值、不迁移」 | **调整（追加一次性迁移）** | 旧 UI 创建的 provider 都带 `api`（`ModelsSettingsPanel.tsx:63`），但手工删掉 `api` 且含 models 的配置在旧 render 下会补 `openai-completions`（`store.ts:455`），新 render 不补会使模型被跳过；加载时一次性补写等价 `api` 并幂等 | FR-05、§9.4 |
| R-10 | 内置状态判定：`configured` 含系统 env、`authenticated` 取自 RPC，四项布尔并列 | **调整** | ① 字段名是 `authenticated`（非旧 PRD 的 `loggedIn`），语义为「存在已存凭据」（`rpc-mode.ts:3413-3415`），不等于 OAuth 已登录；② 「可 RPC 登录」只认 `get_login_providers`（`getOAuthProviders()`，`registry/oauth/index.ts:25-36,276-290`），不是 catalog `authProviders()` 的 `loginKinds`（catalog `auth.ts:17-20` 是 /login 列表，含 api-key 型）；③ 状态改为「来源枚举 × 派生主状态」，`hasModels` 为一等事实；④ 内核/catalog 不可用时显示「未验证」而非「未配置」 | §9.5、FR-12、FR-16 |
| R-11 | OAuth 登录「复用 `ompbuddy:kernel:command` 或封装新 bridge 方法」、600s 超时 | **调整（强制新 IPC）** | `kernel:command` 超时硬编码 90s（`electron/main.ts:1603`），RPC 内 input 等待 600s（`rpc-mode.ts:3465`），长流程必然客户端超时；必须新增专用 `omp-auth:login`（≥660s）。另 `open_url` 当前**未处理**（`App.tsx:1845-1872` 无该分支），要新增而非「复用」 | §9.11、FR-16、FR-17 |
| R-12 | 风险确认「用 confirm 弹窗」 | **调整** | `riskAcknowledgement` 走 `onPrompt`（`ai/src/auth/oauth.ts:81-98`），RPC 下由 `uiCtx.input` 呈现（`rpc-mode.ts:3455-3465`），要求输入 `yes`；用 `input` 弹窗展示风险全文 | FR-17 |
| R-13 | 受限 provider「打开终端登录」，复用 `CliTerminal` 运行 `login <provider>` | **延后 P1 + 不能复用 `OmpCli`** | `OmpCli` 单实例（`activeCli`）且 `cli:start` 要求工作区无活跃内核、必须带 sessionId 启动 TUI（`electron/main.ts:1812-1862`）；登录需要独立的短生命周期 PTY。P0 只做诚实提示，P1 新增 `terminal-login` | FR-19、FR-20、R-19 |
| R-14 | 登录成功后 `refreshAfterLogin` + 刷新目录 | **采纳，但限定范围** | `refreshAfterLogin` 只作用于发起登录的 session（`rpc-mode.ts:3468`）；跨 workspace 凭据热更新列为 OQ-03 | §9.11-7/8 |
| R-15 | OAuth「若内核未启动→引导先打开工作区或终端登录」 | **调整** | 改为主进程在 `omp-auth:*` 内先 `ensureKernel(默认 workspace)`；失败才提示「无法启动内核」；不再提供终端登录（P1 才有） | FR-16、FR-19 |
| R-16 | 结构化诊断 + health 持久化 + 字段定位 | **采纳，收敛承诺** | 解析「尽力而为」：能归属的归属，其余保留 raw；诊断条目区分 `configInvalid` 与逐条跳过；health 指纹用 sha256 且不存明文；健康文件独立于 `settings.json` | §9.10、FR-35、FR-39、FR-40 |
| R-17 | 模型级 chat probe（「P1 可选」） | **延后 P1（明确）** | 涉及计费请求与多协议适配，不进入 P0 闭环 | FR-38、§6.1 |
| R-18 | 新错误码表（12 个） | **调整** | 与既有 `OmpModelsErrorKind`（`electron/omp/models.ts:42-54`）合并为一个 `ModelErrorCode` 枚举并给映射表，避免双枚举 | §9.10、FR-41 |
| R-19 | P0 = M0–M7 基础 + ModelPicker + 目录 + 诊断 + 发现导入 + 角色迁移 + 环境变量（估算 > 11 人日） | **调整（P0 收窄）** | 一个迭代无法闭环；重划为 §6.1 的 9 项（≈10–11 人日），ModelPicker 全套、结构化高级表单、备份/导入导出、批量 `.env`、顶层字段、chat probe 移 P1；ModelPicker 只保留空态与入口修正 | §6、§3 |
| R-20 | 「移除 Hero 中的重复 default 编辑，避免双入口」 | **不采纳** | 与已实施定案冲突：`default` 在 Hero 与矩阵共用 `defaultModelDraft` 且保存时由 `SettingsModal.save` 合并进 `modelRoles`（`prd-model-roles-advisor.md` §0；`SettingsModal.tsx:262-300`）；只迁移布局不改行为 | FR-53、AC-P0-22 |
| R-21 | i18n「中英齐全」 | **调整** | 项目为 7 个 locale + `MessageKey` 类型约束（`src/lib/i18n.ts:1-23`、`electron/i18n.ts`）；7 份同步，否则 typecheck 失败 | FR-62、NFR-02 |
| R-22 | 估算 M0–M8 ≈ 17 人日，P0 覆盖 M0–M7 基础 | **调整** | P0 ≈ 10–11 人日（§6.5 批次），P1 ≈ 7–8 人日，P2 另评；批次依赖按 B1→B2→(B3∥B4)→B5 | §6.5、§12 |
| R-23 | 覆盖型「隐藏『手动模型』默认展开，引导使用 `modelOverrides`」 | **调整** | P0 覆盖型不提供手动 `models`（写 models 会触发 `validateDeclaredModelsRoute` 且替换内置模型）；P1 开放需二次确认（OQ-08） | FR-25、§9.3 |
| R-24 | 发现导入「保留 `thinking / cost / supportsTools`，不强制默认」 | **调整（修正字段）** | `--json` 行不含 `supportsTools`；`thinking` 只有 efforts 数组、缺 `mode`，无法构成合法结构；`compat` 是生效值且 `extraBody` 已脱敏，不应回写；复制范围收敛为 `id/name/reasoning/input/contextWindow/maxTokens/cost/kind` | §9.8、FR-33 |

**采纳但保留原方案表述的部分**：§2.1–§2.7 的原生调研（合并顺序、`apiKey` 解析、`.env` 查找顺序、`modelOverrides` 通配合并、`omp models` 输出、`modelRoles`/`enabledModels` 等）经核对与 vendor 一致，作为实现参考；§3 的 WorkBuddy 交互借鉴（行内测试、失败徽标、复制/覆盖确认、Token 预设、可打开配置文件路径）全部采纳并落到 UX 文档；§7.9 的安全/可访问性/性能原则采纳并细化为 NFR。

---

## 14. 追溯矩阵

| US | FR | AC |
|---|---|---|
| US-01 | FR-11、FR-12、FR-14、FR-15、FR-48 | AC-P0-01、AC-P0-02、AC-P0-08 |
| US-02 | FR-12、FR-13、FR-45 | AC-P0-03、AC-P0-19 |
| US-03 | FR-16、FR-17、FR-18 | AC-P0-05、AC-P0-07 |
| US-04 | FR-19、（FR-20） | AC-P0-06、AC-P1-02 |
| US-05 | FR-21、FR-22、FR-23、FR-24、FR-29、FR-32、FR-33 | AC-P0-08、AC-P0-14 |
| US-06 | FR-04、FR-25 | AC-P0-10 |
| US-07 | FR-13、FR-21、FR-24 | AC-P0-23 |
| US-08 | FR-30、FR-32、FR-33 | AC-P0-14 |
| US-09 | FR-01、FR-02、FR-30、FR-31 | AC-P0-11、AC-P0-13、AC-P1-08 |
| US-10 | FR-03、FR-04、FR-06、FR-35、FR-40、FR-41 | AC-P0-13、AC-P0-15、AC-P0-17 |
| US-11 | FR-39 | AC-P0-16 |
| US-12 | FR-44、FR-45、FR-46、FR-47 | AC-P0-19、AC-P0-21、AC-P1-07 |
| US-13 | FR-36、FR-42、FR-43 | AC-P0-18 |
| US-14 | FR-51、FR-52 | AC-P0-20、AC-P1-06 |
| US-15 | FR-08、FR-56、FR-57、FR-58、FR-59 | AC-P1-03/04/05/09/10 |
| US-16 | FR-50、FR-53、FR-54、FR-55 | AC-P0-22、AC-P1-06 |
| US-17 | FR-05、FR-07、FR-65 | AC-P0-12、AC-P0-24 |

---

*本文档只描述需求与规则，不修改任何源码、方案原文、`package.json` 或 `vendor/`。实施时如与 vendor 行为不一致，以 vendor 为准并回写本 PRD 的修订记录。*
