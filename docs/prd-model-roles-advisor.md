# OmpBuddy 模型角色矩阵 + Advisor 开关 接入需求文档

- 状态：已审核；P0 已实施（审核修订见 §0）
- 范围：设置 → 模型与密钥中的「模型角色」矩阵、Advisor 开关 / 模型绑定 / 实时状态、会话头部 Advisor 徽章；P1 回退链编辑与 Advisor 备注卡片；P2 WATCHDOG.yml roster
- 修订：`docs/prd-model-management.md` §2.1 / §4 非目标中「不实现 `modelRoles` 各自定义角色与 `modelPresets` 的图形编辑器（跳转 omp 设置面板；P2 再评估）」——本文档提前实施 **角色矩阵**；`modelPresets` 编辑器仍不做
- 对齐：vendored omp 19.8.16（`vendor/oh-my-pi/OMPBUDDY_VENDOR.md`）
- 关联代码：`src/components/ModelsSettingsPanel.tsx`、`src/components/SettingsModal.tsx`、`src/components/OmpSettingsPanel.tsx`、`src/components/ModelPicker.tsx`、`src/components/ChatView.tsx`、`src/App.tsx`、`src/lib/messages.ts`、`src/types.ts`、`src/bridge.ts`、`electron/main.ts`、`electron/preload.ts`、`electron/omp/settings.ts`、`electron/omp/settings-helper.ts`
- omp 原生依据（`vendor/oh-my-pi/`）：
  - `packages/coding-agent/src/config/model-settings.ts`：`modelRoles`、`modelRoleStorage`、`cycleOrder`
  - `packages/coding-agent/src/config/model-roles.ts` 与 `src/modes/view-model/overlays/model-browser.ts`：角色清单、候选模型 `accepts` 规则
  - `packages/coding-agent/src/advisor/settings.ts`、`docs/advisor-watchdog.md`：`advisor.*` 设置、roster
  - `packages/coding-agent/src/modes/rpc/rpc-types.ts`、`rpc-model-picker.ts`、`wire/events.ts`、`docs/rpc.md`：`get_state`、`get_model_picker`、`set_model`、advisor 事件
  - `packages/coding-agent/src/session/agent-session.ts`：配置热重载监听（`cfgModelRoles`、`cfgAdvisorRuntimeInputs`）
  - `docs/settings.md:111-117,540,581-595`、`docs/models.md:1092-1101`：解析规则、热重载、advisor 语义

---

## 0. 审核修订（实施前定稿）

| 议题 | 原方案 | 审核结论（已实施） |
|---|---|---|
| 默认模型双入口（Q1） | 矩阵内改 `default` 走 `onSaveOmp`，与 hero 的 `onSaveDefaultModel` 二选一 | **保留 hero 既有路径**：矩阵 `default` 行与 hero 共用 `defaultModelDraft` + `onDefaultModelChange`，保存仍走 `onSaveDefaultModel`（空闲时重启内核，行为不变）。其他角色走 `ompChanges` 的 `modelRoles`；`SettingsModal.save()` 在提交前把 `defaultModelDraft` 合入待保存的 `modelRoles` 整记录，避免互相覆盖 |
| 保存入口 | 矩阵卡片自带「保存角色配置 / 放弃」按钮 | 统一用设置弹窗底部「保存」：面板只把编辑写入 `SettingsModal` 既有 `ompChanges`（`onOmpDraftChange`），无需新增保存状态机；`models` section 也加载 `ompSnapshot` |
| 数据源（Q2） | 生效模型由 picker `roles` 推导；大目录 limit 上限未定 | 内核就绪时 `get_available_models` + `get_model_picker {query:"", limit: 500}`；不可用时退回 `omp models --json`（`source: "catalog"`，无生效解析，界面注明）。`total > rows.length` 时未覆盖角色显示「—」，不复制 omp 解析逻辑 |
| `vision` 候选过滤 | 额外过滤 `input` 含 `image` | 与 omp `MODEL_ROLES.vision.accepts` 一致仅过滤 `chat`（模型是否支持图片输入由请求时校验），行说明提示需支持图片输入 |
| 草稿态 | 面板本地 `roleEdits` draft | 直接以 `ompChanges` 为单一草稿源：面板从 `changes.modelRoles.value` 读取待保存记录，保存成功后 `SettingsModal` 清空 `ompChanges` 并刷新 snapshot，自动复位 |
| 组件 | `ModelRolesPanel` + `AdvisorCard` 两个文件 | 单文件 `src/components/ModelRolesPanel.tsx`，渲染「模型角色」「Advisor 审稿」两张 `mdl-card`，挂在 `ModelsSettingsPanel` hero 之后 |
| Advisor 覆盖层 | 未提及 | 若 project/覆盖层设置 `advisor.enabled` 与 global 不同，卡片显示黄色提示；开关编辑 global 值 |
| 清空角色（复审 #1） | `resolveRoleDraft` 把 pending 记录叠在 global 上 | 改为：pending `modelRoles` change 已是完整记录，直接作为 draft；删除 `resolveRoleDraft`。新增「清空后继续编辑」回归测试 |
| default-only 保存（复审 #2） | 保存默认模型不刷新 snapshot | 默认模型变更且无其他 omp 待保存项时，保存后立即 `listOmpSettings` 刷新 `ompSnapshot`（失败则触发重载），避免 stale 状态与后续角色保存覆盖回旧 default |
| 模型种类角色候选（复审 #3） | 两种数据源都只返回 chat 模型 | `OmpModelsRunRequest` 新增 `kind`，`ModelsSettingsPanel` 单次加载 `omp models --json --kind all`；`ModelRolesPanel` 在 catalog 源使用全部种类，内核就绪时合并内核 chat 模型（含 webSearch）与 catalog 非 chat 模型；catalog 源 web 角色在缺 webSearch 元数据时接受 chat/search 并提示；catalog 源已配置角色生效列显示「启动会话后解析」，不误标「不可用」（实测修复） |
| 原始 selector（复审 #3） | 仅复杂值显示原始输入 | 每行新增「手动输入 / 选择模型」切换，任意角色可手写 selector |
| 重复加载（复审 #4） | Models 与 Roles 面板各自跑 `omp models --json`，且两处 `listOmpSettings` | 角色目录复用 `ModelsSettingsPanel` 的 `catalog`（kind all）并去掉 `App.loadRoleData` 的 CLI 回退；`disabledProviders` 改用父级 `ompSnapshot`，不再重复调用 `listOmpSettings` |
| 可访问性与选项复用（复审 #5） | 无 aria-label、17 个 select 各自构造选项、矩阵与 Advisor 卡片重复 advisor 行 | select/input 增加 `aria-label`；按 accepts 组复用 option 节点；矩阵列出 10 个 chat 角色，advisor 仅在 Advisor 卡片配置 |
| 多 advisor 徽标（实测发现） | `paused` 严重度高于 `running`，一个 paused 条目会让整枚徽标显示「已暂停」 | `paused` 降为最低 rank（0）；任一 running 条目在无 error/quota/no_model 时显示「运行中」，徽标 tooltip 与卡片仍逐条列出 paused 条目。新增回归测试 |

---

## 1. 背景与目标

### 1.1 调研结论：角色是什么、不是什么

**角色 = 固定功能位的模型槽位**。哪个功能用哪个角色由 omp 代码写死，运行时不做意图分类路由；角色也不是子代理（子代理是独立会话，角色只决定它跑在哪个模型上）。

| 功能位 | 角色 | 证据（`packages/coding-agent/src/`） |
|---|---|---|
| 主会话每轮 | active 模型（`default` 槽位） | `docs/models.md:1092-1101` |
| `task` 子代理 | agent 定义 / `task.agentModelOverrides` / `task` 角色 | `task/index.ts:163`、`task/settings.ts:782` |
| 上下文压缩扫描 / 技能描述 | `@smol` | `session/compaction/smolscan.ts:6-7`、`extensibility/skill-descriptions.ts:93` |
| `omp commit` 提交信息 | `commit`（未配置回退 `smol` → `default`） | `commit/model-selection.ts:33-47` |
| Advisor 审稿 | `advisor`（未配置 → `slow` → 内置 advisor 链） | `docs/settings.md:581` |
| 会话标题 / 步骤摘要 | `tiny`（未配置 → `@smol`） | `docs/models.md:1097` |
| 记忆整理 | `memory`（未配置 → `@tiny`） | `docs/models.md:1097` |
| 图片分析 | `vision` | `docs/models.md:1095` |
| judge / 打分 | `tiny` → `smol` → `default` | `config/settings.ts:4349` |
| 后台任务 widget | `widget`（未配置 → `@smol`） | `docs/models.md:1097` |
| prewalk 交接 | `prewalk.from`（默认 `@default`）→ `prewalk.into`（默认 `@smol`） | `docs/prewalk.md` |

“自动”只发生在两处：主请求失败时按 `retry.fallbackChains` 换同一槽位的备用模型；会话里 `/model` 只改 `default` 槽位（已启动子代理保持 spawn 时的模型）。

### 1.2 现状与缺口（代码证据）

| 项 | 现状 / 证据 | 缺口 |
|---|---|---|
| 默认模型 | `ModelsSettingsPanel.tsx:437-470` 只编辑 `modelRoles.default`；`electron/main.ts:319-351` 整记录 read-modify-write | 其余 10 个 chat 角色 + 5 个 model-kind 角色无入口 |
| `modelRoles` 通用编辑 | `cfgModelRoles` 无 `ui` 元数据（`config/model-settings.ts:212`）→ `settings-helper` 归入 `advanced` tab 的 `json` 文本框 | 只能手写 JSON，无候选模型、无角色说明、无生效值 |
| 角色信息浪费 | `get_model_picker` 行带 `roles[{role,label,auto}]`（`rpc-model-picker.ts`、`docs/rpc.md:181`）；`src/types.ts:845-850` 已有 `PickerRow.roles` | `App.tsx:168-189 parsePicker` 只解析 `role`，丢弃 `roles` |
| Advisor 开关 | `advisor.*` 有 `ui`（`advisor/settings.ts:12-25`），在 `omp:model` tab 的 Advisor 分组有通用开关；RPC/ACP 的 `protocolDefault` 默认关闭（`docs/rpc.md:30`） | 无专用卡片：不显示模型绑定、不解释 RPC 默认关闭、不显示状态/不可用原因 |
| Advisor 状态 | `get_state` 已返回 `advisorEnabled` + `advisors[{name,status,model?}]`（`rpc-types.ts:245-248`、`docs/rpc.md:552`） | `KernelState`（`src/types.ts:814`）缺字段；`applyOmpSettings`（`App.tsx:2693-2729`）只刷新 defaultModel，不刷新 state |
| Advisor 备注（P1） | `role:"custom"`、`customType:"advisor"`、`details.notes[{note,severity,advisor?,turn?,turnsAgo?}]`（`session/session-advisors.ts:2121`、`session/transcript/messages.ts:415-441`） | `normalizeRawMessage` 丢 `customType`（`src/lib/messages.ts:33-51`）；`groupChatMessages` 只渲染 user/assistant（`src/lib/messages.ts:187-220`）→ 目前完全不可见 |
| 写入链路 | `ompbuddy:omp-settings:list/apply` → `electron/omp/settings-helper.ts` 经 omp 注册表校验/规范化/写 global `config.yml`（`electron/omp/settings.ts:139-145`，串行队列） | 可直接复用，无需新 helper / 新 IPC |

### 1.3 用户价值

一句话：“主力用好的，跑腿用便宜的，审稿用第二个模型，失败自动切备用；一个界面配完。” Advisor 用 status/徽章让“每轮有第二个模型盯着”可见。

---

## 2. omp 原生契约（实现前必读）

### 2.1 角色清单与解析规则

`MODEL_ROLE_IDS`（`model-browser.ts:40-57`）：chat 角色 `default, smol, slow, vision, plan, commit, tiny, memory, task, advisor, widget`；model-kind 角色 `image, web, speech, dictation, judge`。

| 角色 | 类别 | 中文用途 | 未配置时解析（`docs/models.md:1092-1101`） | 候选池 accepts（`model-roles.ts`） |
|---|---|---|---|---|
| `default` | chat | 主对话 | omp 自动选择 | chat |
| `smol` | chat | 快速跑腿（子代理/压缩/技能描述） | 继承显式 `default` → 内置优先级 | chat |
| `slow` | chat | 深度推理 | 继承显式 `default` → 内置优先级 | chat |
| `plan` | chat | 规划模式 | 内置优先级 | chat |
| `commit` | chat | 提交信息 | 内置优先级（`commit` → `smol` → chat 链） | chat |
| `task` | chat | 子代理默认 | 内置优先级 | chat |
| `advisor` | chat | 监工审稿 | 配置的 `slow` → 内置 advisor / slow 链 | chat |
| `tiny` | chat | 标题/步骤摘要/judge/memory 回退 | `@smol` | tiny 或 chat |
| `memory` | chat | 记忆整理 | `@tiny` | tiny 或 chat |
| `widget` | chat | 后台任务 widget | `@smol` | chat |
| `vision` | chat | 图片分析 | 内置优先级 | chat（另需模型支持 image input，`docs/models.md:1095`） |
| `image` | kind | 生图 | 内置 | `kind=image` |
| `web` | kind | 搜索/grounded chat | 内置 | `kind=search` 或 `kind=chat && webSearch` |
| `speech` | kind | TTS | 内置 | `kind=tts` |
| `dictation` | kind | STT | 内置 | `kind=stt` |
| `judge` | kind | 打分/判定 | `@tiny` → `@smol` → `@default` | judge / tiny / chat |

关键规则：
- 解析优先级：单次调用/agent 覆盖 > `modelRoles.<role>` > 内置回退链（`docs/settings.md:540`）。**显式赋值不可用时不会静默换模型**（advisor 见 `docs/settings.md:581`）。
- 值格式（`docs/models.md:1101`、`docs/settings.md:487,540`）：`provider/model`，可带思考后缀 `:minimal|:low|:medium|:high|...`；也允许 `@role` 别名、逗号分隔有序列表、通配（`provider/*`）。`*` 选 `@default`。
- `modelRoles` 是 `record<string,string>`（`model-settings.ts:212`）；配置 `null` 视为未设置；**project 层的 null 会回退到 global 角色**（`settings.md:177`）。存在未知/自定义角色键时需保留。
- `modelRoleStorage`（`global|project|session`，默认 `global`，`model-settings.ts:182-210`）只影响 TUI `/models` 把角色编辑写到哪里；OmpBuddy 通过 settings-helper 固定写 **global `config.yml`**。

### 2.2 写入与热重载

- 写入：`ompbuddy:omp-settings:apply` 传 `{ key: "modelRoles", value: nextRecord }`（整记录 read-modify-write；现有 `setNativeDefaultModel` 同路径）。`advisor.enabled` 传 `{ key: "advisor.enabled", value: boolean }`；`reset: true` 表示 unset（RPC 中即恢复默认关闭）。
- 热重载：内核（RPC/RPC-UI host）watch 全局 config.yml 与项目配置，debounce 后重载（`docs/settings.md:111`）。`cfgModelRoles.listen` → `#advisors.reconcileModelRoles()`（`agent-session.ts:4143`）；`cfgAdvisorRuntimeInputs.listen`（enabled/maxNotes/tier）→ `setAdvisorEnabled(next.enabled)`（`agent-session.ts:4343-4348`）。
- 生效范围：角色/回退链修改对后续子代理启动与回退决策生效，**不重启 host、不切换健康会话的 active 模型**（`docs/settings.md:117`）；修改 `default` 槽位不影响当前会话正在跑的模型（新会话生效）。
- 项目层覆盖：`settings-helper` 以工作区为 `cwd` 加载（`Settings.loadReadOnly/loadIsolated({cwd, agentDir})`），snapshot 的 `provenance`、`value`、`effective`、`globalValue` 可用于提示「项目 `.omp/config.yml` 覆盖」。

### 2.3 Advisor 契约

- 开关：`advisor.enabled`，`default: false`，`protocolDefault: ["rpc","acp"]`（`advisor/settings.ts:12-25`）→ **RPC 内核必须显式在 config.yml 写 `true` 才启用**（`docs/rpc.md:30`、`advisor-watchdog.md:26`）。
- 模型：默认单一 advisor 用 `modelRoles.advisor`；未配置时用配置的 `slow` 角色或内置 advisor 链；显式赋值不可用 → 状态 `no_model`，不静默回退（`docs/settings.md:581`）。
- 状态：`get_state` 返回
  - `advisorEnabled: boolean`（设置是否开启，即使没解析到模型）
  - `advisors: Array<{ name, status, model?: { provider, id } }>`，`status ∈ running | paused | quota_exhausted | error | no_model`；有 `model` 表示 live runtime 已挂载（error/quota 时仍挂载）；无 `model` 表示无运行时、不能审稿（`docs/rpc.md:552`）。`paused` 来自 roster `enabled:false`；进程级 `/pause` 不算 paused。
- 事件（`wire/events.ts:161-172`）：`advisor_catchup_start`（主循环等待 advisor 补审）、`advisor_catchup_end`、`advisor_yielded`、`advisor_cost_changed`。
- 备注消息（P1）：`role: "custom"`, `customType: "advisor"`, `details.notes: [{ note, severity?: "nit"|"concern"|"blocker", advisor?: string, turn?: number, turnsAgo?: number }]`（`transcript/messages.ts:415-441`、`session-advisors.ts:2121`）。
- `WATCHDOG.yml` roster（P2）：项目根 / `<agentDir>/WATCHDOG.yml`（`.omp/` 优先）可定义多个具名 advisor，各自 `enabled/model/tools/instructions/reviewMode/...`（`advisor-watchdog.md:330-390`）。P0 只消费 `get_state.advisors`，不解析/编辑 WATCHDOG.yml。
- 其他 `advisor.*` 回调设置（`syncBacklog` 等 8 项）已在 omp 通用设置 `omp:model` 的 Advisor 分组里，本功能不重复做专用控件。

### 2.4 数据源（模型目录与生效值）

| 用途 | 数据源 | 说明 |
|---|---|---|
| 角色下拉候选池 | 内核 `get_available_models` → `{ models }`（`rpc-mode.ts:3156-3160`）；内核未就绪时 `ompbuddy:omp-models:run {mode:"list"}` 的 `catalog.models`（`OmpModelRow` 已有 `kind/input`） | 按角色 `accepts` 规则过滤；`Model` 含 `kind?`、`input`、`webSearch?`（`catalog/src/types.ts:145-147,1819+`） |
| 生效模型（角色实际解析到哪个模型） | `get_model_picker {query:"", limit:N}` 的 `rows[].roles[{role,label,auto}]`（`rpc-model-picker.ts`、`docs/rpc.md:181`） | `auto:true` = 该角色未显式配置、走自动解析；需要让 `parsePicker` 解析 `roles` |
| 当前配置值 | `ompbuddy:omp-settings:list` snapshot 的 `modelRoles` entry（`globalValue` / `value` / `provenance`） | 草稿与写入用 `globalValue`（global layer） |
| 内核不可用时 | 仅展示配置值 + catalog；生效值/状态显示「内核未启动」 | |

注意：`set_model {role}` 只是 quick-role 切换且**不持久化**（`docs/rpc.md:179`），不能拿来改角色配置；配置真源只有 `config.yml.modelRoles`。quick roles 来自 `cycleOrder`（默认 `["smol","default","slow"]`，`model-settings.ts:52`）。

---

## 3. 目标与非目标

### 目标
- G1：设置内一屏查看/编辑全部角色，显示每行：当前配置、生效模型（自动/显式）、来源（global / project 覆盖 / 不可用）。
- G2：每个角色可从可用模型目录选择（按角色 `accepts` 过滤）；支持清空恢复自动解析；支持保留/展示思考后缀。
- G3：Advisor 专用卡片：开关（显式写 `advisor.enabled`）+ `advisor` 角色绑定 + 实时状态（running / paused / quota_exhausted / error / no_model）+ 针对 `no_model` / RPC 默认关闭的下一步提示。
- G4：保存走现有 `omp-settings:apply`（不新增持久化字段、不改 vendor、不新增 helper 脚本、不重启内核）；失败给出 omp 原始错误且不破坏已有会话。
- G5：会话头部 Advisor 徽章可见（含 catchup 状态）； Advisor 变更对当前会话实时生效（watcher 热重载）。

### 非目标（P0）
- 不做自动意图路由（omp 不存在此能力）。
- 不做 `modelPresets` / `modelPreset` 编辑器（保留 `omp:model` 跳转）。
- 不做 `retry.fallbackChains` 图形编辑器（P1；P0 仍是 `omp:model` 通用设置里的 JSON）。
- 不做 `WATCHDOG.yml` roster 编辑（P2）。
- 不做 Advisor 备注卡片渲染（P1；P0 只做状态徽章）。
- 不做费用/性能统计、模型排序、自定义角色新增（未知角色键原样保留）。

---

## 4. 信息架构与交互

### 4.1 入口

1. **设置 → 模型与密钥（`models` section）**：主入口。现有默认模型 hero 卡片保留（等价于 `default` 角色），其下新增：
   - 「模型角色」卡片（角色矩阵）
   - 「Advisor」卡片（开关 + advisor 角色绑定 + 状态）
2. **设置 → omp 设置 → 模型（`omp:model` tab）**：保留全部原生设置（`advisor.enabled` 等仍可在此编辑）；两处读同一 snapshot、保存都走 `omp-settings:apply`，保存后互相刷新，不制造第二真源。
3. **会话头部**：Advisor 状态徽章（ChatView header actions 区，当前 `state: KernelState` 已是 props）；点击打开 设置 → 模型与密钥。
4. **输入框 ModelPicker**：不改交互；可复用已解析的 `rows[].roles` 显示 `@role` 标签（P1 可选）。

### 4.2 布局（设置 → 模型与密钥，新增部分）

```
┌────────────── 设置 › 模型与密钥 ──────────────────────────────────────────────┐
│ 默认模型  [ deepseek/deepseek-v4.1-flash ▾ ]        ← modelRoles.default       │
│ ...（现有 hero：目录状态 / 刷新 / 告警）                                       │
├──────────────────────────────────────────────────────────────────────────────┤
│ 模型角色 · 每个功能位单独配模型                       [刷新模型列表]         │
│                                                                              │
│ 对话角色                                                                     │
│ default   主对话         [deepseek/deepseek-v4.1-flash ▾]  生效: 已配置      │
│ smol      快速跑腿       [未设置（自动：anthropic/haiku ▾）]                  │
│ slow      深度推理       [openai/gpt-5.2:high ▾]            项目覆盖 ⚠      │
│ plan      规划模式       [未设置 ▾]                                           │
│ commit    提交信息       [未设置 ▾]                                           │
│ vision    图片分析       [未设置 ▾]                                           │
│ task      子代理默认     [未设置 ▾]                                           │
│ tiny      标题/摘要      [未设置 ▾]                                           │
│ memory    记忆整理       [未设置 ▾]                                           │
│ widget    后台任务卡     [未设置 ▾]                                           │
│ ▸ 模型种类角色（生图 / 搜索 / 语音 / 转写 / 判定）  5 行折叠                   │
│                                                                              │
│ 提示：写 config.yml 的 modelRoles；保存后新任务与后续子代理/回退立即生效，     │
│ 当前会话正在用的模型不变。                                                     │
├──────────────────────────────────────────────────────────────────────────────┤
│ Advisor                                                       [ 开 ● ]       │
│ 审稿模型（advisor 角色）  [anthropic/claude-sonnet-4-5 ▾]                     │
│ 状态  ● 运行中 · anthropic/claude-sonnet-4-5                                 │
│       （或：待解析 / 无可用模型 / 配额耗尽 / 运行错误 / 已暂停）                │
│ 提示：RPC 会话默认关闭，需显式开启；未配置 advisor 角色时按 slow 角色解析。      │
└──────────────────────────────────────────────────────────────────────────────┘
```

### 4.3 角色矩阵交互

- **分组**：对话角色 11 个默认展开；模型种类角色 5 个折叠（默认收起，显示已配置数量）。
- **每行**：
  - 角色标识 + 中文用途 + 说明 tooltip（hover 显示解析规则）。
  - 当前值来源徽标：`已配置（全局）` / `项目覆盖` / `自动解析` / `不可用`（配置值不在可用模型列表）/ `自定义 selector`。
  - 下拉选择：第一项「未设置（自动：<生效模型或无>）」；其余为按角色 `accepts` 过滤后的可用模型（`provider/id · name`）；选中即进入草稿。
  - 「清空」：把该角色从草稿 record 删除（不等于写空串）。
  - 思考后缀：显示已有 `:level`（如 `gpt-5.2:high`）为徽标/当前值选项；P0 不编辑后缀，改选新模型时清空后缀（不携带不兼容 effort），后缀编辑放 P1。
- **复杂值处理**：当前值含 `,`、以 `@` 开头、含 `*`、或不是 `provider/id` 形式 → 该行渲染原始值输入框（mono，原样保存，不尝试结构化改写）+「清空」按钮，避免破坏用户手写 selector；点「清空」后恢复为下拉。
- **项目覆盖提示**：当 snapshot entry `provenance === "project"` 或 `value` 与 `globalValue` 不同 → 卡片顶部黄色提示「项目 `.omp/config.yml` 覆盖了以下角色：<role…>；此处保存写入全局 config.yml，被项目层覆盖的角色不会改变生效值」。
- **草稿态**：所有编辑经 `onOmpDraftChange(key, change)` 进入 `SettingsModal` 既有 `ompChanges`（待保存计数显示在底部「omp 设置：N 项待保存」）；点击弹窗底部「保存」统一提交，成功后 `ompChanges` 清空并刷新 snapshot，面板自动回到新值。
- **`modelRoleStorage` 提示**：若 snapshot 中 `modelRoleStorage` 值为 `project` 或 `session`，卡片顶部说明「omp 角色存储策略为 <x>；OmpBuddy 固定写全局配置，项目/会话层覆盖以上方提示为准」。

### 4.4 Advisor 卡片交互

- 开关：读取 snapshot 的 `advisor.enabled`（`globalValue`，默认 false）；切换进入草稿，与角色草稿一起保存（一次 `omp-settings:apply` 可带多个 change）。
- 模型绑定：复用矩阵的 `advisor` 角色下拉，改动同进 `modelRoles` 草稿；两个位置显示同一个 draft 值。若 advisor 角色未设置，卡片显示「未显式配置：将按 slow 角色 / 内置优先级解析」。
- 状态区：数据来自 `get_state`（内核就绪时）：

| `advisorEnabled` | advisors | 展示 |
|---|---|---|
| false | [] | 「已关闭」 |
| true | `[]` | 「已开启，但未解析到可用 advisor 模型」+ 按钮「去选 advisor 模型」 |
| true | 存在 `status: running` | ● 绿「运行中」+ 每个 advisor 的 `name`、`model` |
| true | 存在 `status: no_model`（且无 model） | ● 橙「无可用模型」：提示配置 advisor 角色或检查凭据/显式赋值不可用（不静默回退） |
| true | 存在 `status: quota_exhausted` | ● 红「配额耗尽」+ model |
| true | 存在 `status: error` | ● 红「运行错误」+ model |
| true | 存在 `status: paused` | ● 灰「已暂停（roster enabled:false）」 |
| 多 advisor | 多个条目 | 列表逐条显示 name/status/model；徽标取最严重状态 |

- 内核未就绪 / `get_state` 不可用：状态区显示「启动会话后显示状态」；不阻止保存。
- 「恢复默认」语义：`advisor.enabled` reset 后在 RPC 内核 = 关闭；按钮文案写明「恢复默认（RPC 会话中默认关闭）」。
- 保存后立即 `get_state` 刷新状态（config watcher 有 debounce，600-800ms 后再补一次刷新；advisor 事件也会触发刷新）。

### 4.5 会话头部 Advisor 徽章

- 显示条件：`state.advisorEnabled === true` 时显示；`false`/字段缺失不显示。
- 图标 + 文字「Advisor」+ 状态点：
  - `advisor_catchup_start` 收到后显示琥珀「补审中…」，`advisor_catchup_end` 清除（或 `refreshState` 结果覆盖）。
  - 否则按 4.4 规则取最严重状态点的颜色（绿 / 红 / 橙 / 灰）。
- tooltip：逐行 `name · status · provider/id`（与 4.4 同源）。
- 点击：打开设置 `section = "models"`。
- 数据源：ChatView 已接收 `state` prop；扩展 `KernelState` 后直接读取，无需新 props。

---

## 5. 详细需求

### F1 角色矩阵（P0）

- 读取 `ompbuddy:omp-settings:list(workspace)`（`SettingsModal` 已有 `ompSnapshot`），找到 `modelRoles` entry；用 `globalValue` 为基线草稿（若无则 `{}`），保留全部未知键。
- 渲染 16 个内置角色（分组、过滤规则见 5.1/2.1/2.4；矩阵内 10 个 chat 角色，advisor 只在 Advisor 卡片，5 个种类角色折叠）；候选数据来自 `ModelsSettingsPanel` 的 `omp models --json --kind all`（`catalogModels` prop），内核就绪时 `App.loadRoleData` 另取 `get_available_models` + `get_model_picker`，由 `mergeRoleModels` 合并内核 chat（含 webSearch）与 catalog 非 chat；候选按 `accepts` 过滤（`vision` 同 omp 仅过滤 chat；`tiny`/`memory` 接受 tiny|chat；`web` search 或 chat+webSearch，catalog 源 webSearch 未知时接受 chat/search 并提示）；每行可切「手动输入」写原始 selector。
- 生效模型：解析 `get_model_picker {query:"", limit: 500}` 的 `rows[].roles`（需扩展 `parsePicker`）；得到 `role → { provider, id, name, auto }`。`total > rows.length` 或内核不可用时生效列显示「—」。
- 编辑：选择/清空进入 draft；支持复杂值原文编辑器；保存前校验单值无空白、非空（清空 = 删键）。
- 验收：未设置的角色显示自动解析值（auto），已设置显示「已配置」；`default` 行与 hero 默认模型下拉同步（同一 draft/同一保存）。
- **`default` 一致性（已定稿）**：矩阵 `default` 行与 hero 使用同一个 `defaultModel` draft 和 `onDefaultModelChange`，保存仍走既有 `onSaveDefaultModel`（空闲时重启内核，保持现有行为）。其他角色进入 `ompChanges.modelRoles`；`SettingsModal.save()` 在调用 `onSaveOmp` 前把 `nextDefault` 合并进待保存的 `modelRoles` 整记录（空值删 `default` 键），防止两条写入路径互相覆盖。

### F2 保存与刷新管线（P0，复用弹窗「保存」）

1. 草稿：面板编辑实时写入 `ompChanges`（`modelRoles` 整记录 / `advisor.enabled` 单键）；不维护第二套本地 draft。
2. 点击设置弹窗底部「保存」：
   - `SettingsModal.save()` 合并待保存 change：`modelRoles` 记录会合入 `defaultModelDraft`（空则删除 `default` 键）；随后调用 `onSave(next)` →（默认模型有变时）`onSaveDefaultModel` → `onSaveOmp(pending)`。
   - 成功：返回 snapshot 替换 `ompSnapshot`，清空 `ompChanges`，toast「设置已保存」；`App.applyOmpSettings` 对 `modelRoles` / `advisor.enabled` / `retry.fallbackChains` 变更在 内核就绪时调用 `refreshState` 并延迟 800ms 再刷新一次；`modelRoles` 变更同时 `refreshDefaultModel`。
   - 失败：toast 显示 helper 返回的原始错误（含 key），`ompChanges` 不清空，不写半成品。
3. 其他角色保存不重启内核（现有 `tools.approvalMode` 分支不受影响）；不修改 `settings.json`。`default` 行沿用现有 `onSaveDefaultModel`（空闲时重启内核）。

### F3 Advisor 开关与模型绑定（P0）

- 开关读写 `advisor.enabled`（snapshot entry 存在，control=boolean）；草稿态同 F1；「恢复默认」= `{key:"advisor.enabled", reset:true}`，文案注明 RPC 默认关闭。
- advisor 模型绑定与矩阵 `advisor` 行共享同一 draft；未设置时说明解析链（`slow` → 内置 advisor 链）。
- 显示只读提示：「advisor 需要可用模型；显式配置不可用不会静默回退（状态会显示 no_model）」。
- 保存路径同 F2；若同时改了 `modelRoles.advisor` 与 `advisor.enabled`，一次 `apply` 提交两个 change。
- P0 不读取/编辑 WATCHDOG.yml；但若 `get_state.advisors` 出现多个具名 advisor，状态区按 4.4 列表展示。

### F4 Advisor 状态展示与刷新（P0）

- `src/types.ts`：`KernelState` 增加
  ```ts
  advisorEnabled?: boolean;
  advisors?: Array<{ name: string; status: string; model?: { provider: string; id: string } }>;
  ```
- `App.tsx` frame handler：对 `advisor_catchup_start` / `advisor_catchup_end` / `advisor_yielded` / `advisor_cost_changed` 走 `scheduleAdvisorStateRefresh(ws)`（350ms 合并后调用 `refreshState(ws, switchSeqRef.current)`）；`advisor_catchup_start` 置 `advisorCatchup=true`，`advisor_catchup_end` 置 false；`kernelStatus !== "ready"` 时复位。
- `applyOmpSettings` 成功且 changes 含 `advisor.enabled`/`modelRoles` 时，若当前内核就绪，触发一次 `refreshState`（以及延迟 800ms 再刷新）。
- 已有 `prompt_result` / `session_settled` 已调用 `refreshState`，无需新增。
- 状态映射函数放 `src/lib/modelRoles.ts`（纯函数 `advisorSummary` / `advisorStatusMeta`，可测）；`KernelState` 增加 `advisorEnabled`/`advisors`，`advisorCatchup` 作为 `ChatView` 独立 prop 传入。

### F5 会话头部 Advisor 徽章（P0）

- 在 `ChatView` header actions 区（`ModeToggle` 后）内联渲染 Advisor 徽章；数据取 `state.advisorEnabled/advisors` + `advisorCatchup` prop，点击调用现有 `onOpenSettings("models")`。
- 无 advisor 字段时不渲染（向后兼容旧内核/旧会话）。
- 样式复用现有 chat header 徽标/状态点 CSS 变量（参考 `chat-branch-badge`）。

### F6 回退链编辑（P1）

- `retry.fallbackChains` 是 `record<string,string[]>`（`session/settings.ts:1032-1043`）：键可为角色名、`provider/model`、`provider/*`；值为有序 selector 数组。
- UI：每个角色行展开「备用模型链」，展示该角色键对应数组（复用模型下拉依次添加、拖拽/上下移）；保存提交 `{key:"retry.fallbackChains", value: nextRecord}`（read-modify-write 保留其它键）。
- 提示：`retry.enabled`/`retry.modelFallback`/`retry.fallbackRevertPolicy` 仍由 omp 设置管理；失败切换只换同一槽位模型。

### F7 Advisor 备注卡片（P1）

- `src/lib/messages.ts`：`RawMessage` 增加 `customType?: string`（`normalizeRawMessage` 保留 `customType`）；`groupChatMessages` 对 `role === "custom"` 不再丢弃：
  - `customType === "advisor"` 且 `display !== false` → 渲染 Advisor 卡片：标题「Advisor 提示」+ 徽标 severity（`blocker` 红 / `concern` 琥珀 / `nit` 灰）+ 逐条 `note` 文本 + `advisor` 名称（具名时）+ 行数/turn 简洁信息；
  - 其它 `customType` 仍忽略（或 P2 再逐个支持）。
- 历史加载（`parseMessages`/`loadSessionHistory`）与 live `message_end` 自动共用 `normalizeRawMessage`。
- 备注消息不可作为 user/assistant 参与 `lastAssistantIndex` / 轮次统计；`deriveTitle` 等逻辑不受影响。

### F8 WATCHDOG.yml roster（P2）

- 只读展示 roster 文件位置与 `get_state.advisors`；编辑写 `WATCHDOG.yml`（项目/用户）需 omp 侧 schema 校验（`advisor/config.ts` 有 serialize/write 能力），不在 P0/P1。

---

## 6. 数据与接口

### 6.1 类型变更（`src/types.ts`）

- `KernelState`：`advisorEnabled?`、`advisors?: AdvisorStatusEntry[]`；`advisorCatchup` 走 `ChatView` 独立 prop。新增 `RoleAssignment` / `RoleMatrixData`。
- `PickerRow.roles` 已有（`src/types.ts:850`）；只需 `parsePicker` 解析：
  ```ts
  if (Array.isArray(item.roles)) row.roles = item.roles.filter(isRecord).map(r => ({ role: String(r.role), label: String(r.label ?? r.role), ...(r.auto === true ? { auto: true } : {}) })).filter(r => r.role);
  ```
- `KernelModel` 可加 `kind?: string; webSearch?: unknown`（用于 `get_available_models` 解析与角色过滤）。
- 新增 `src/lib/modelRoles.ts` 纯逻辑（不依赖 React）：
  - `ROLE_DEFS`：16 个角色的 `{ id, section: "chat"|"kind", labelZh, description, accepts(model) }`（对照 `model-roles.ts`）
  - `parseRoleSelector(value: string): { provider?: string; id?: string; thinking?: string; complex: boolean; raw: string }`
  - `applyRoleDraft(current: Record<string,string>, edits: Record<string, string | null>): Record<string,string>`（null 删除键；空串删除；保留未知键）
  - `resolveRoleAssignments(pickerRows: PickerRow[]): Record<string, RoleAssignment>`（非 auto 优先，首个显式赋值生效）
  - `resolveRoleDraft(globalRoles, pendingRoles)` / `sameRoleRecord(a, b)`：合并 pending 与比较记录
  - `advisorSummary(state): { kind, label, tone, entries }`（取最严重状态；unknown/off/pending 兜底）、`advisorStatusMeta(status)`
  - `modelsForRole(roleId: string, models: KernelModel[]): KernelModel[]`（对照 omp `MODEL_ROLES.accepts`）

### 6.2 IPC / RPC 复用（无新增通道）

| 用途 | 调用 | 来源 |
|---|---|---|
| 读 snapshot（含 modelRoles / advisor.enabled） | `api.listOmpSettings(workspace)` | 现有 `ompbuddy:omp-settings:list` |
| 保存 modelRoles / advisor.enabled / fallbackChains | `api.applyOmpSettings(workspace, changes)` | 现有 `ompbuddy:omp-settings:apply`（helper 串行、原子 flush） |
| 候选模型 | 内核 RPC `get_available_models`（`api.kernelCommand` / `cmd`）；内核未就绪 → `api.runOmpModels({mode:"list"})` | 现有 |
| 生效角色 | 内核 RPC `get_model_picker {query:"", limit: 500}` | 现有（需扩展 `parsePicker`） |
| Advisor 状态 | 内核 RPC `get_state`（现有 `refreshState`） | 现有 |
| Advisor 事件 | `ompbuddy:frame`：`advisor_catchup_start/end`、`advisor_yielded`、`advisor_cost_changed` | 现有 frame 通道 |

### 6.3 主进程变更

- **无新增 IPC、无 helper 修改**。需确认（实现时）：
  - `settings-helper` `setting.set(instance, change.value)` 对 `modelRoles` 记录值走 omp 注册表校验（现有 `setNativeDefaultModel` 已用同一路径写对象，证明可行）。
  - `advisor.enabled` boolean 写入同路径（注册表 `cfgAdvisorEnabled.set`）。
  - 失败返回 `{ ok:false, key, error }` 已由 `electron/omp/settings.ts` 包装为 `IpcResult` 错误（现有）。
- 可选（P1）：`ompbuddy:omp-settings:list` 无需改，快照已包含 `modelRoles`/`advisor.enabled` entry（见 `settings-helper.ts` `orderedSettings()` 全量）。

### 6.4 组件与状态流

- `SettingsModal`：新增 props `kernelState: KernelState | null`、`loadRoleData: (workspace: string) => Promise<RoleMatrixData>`；`ompSnapshot` 加载条件扩展为 `omp:*` 或 `section === "models"`；`save()` 合并 `defaultModelDraft` 进 `modelRoles` change；向 `ModelsSettingsPanel` 传 `ompSnapshot`/`ompLoading`/`ompError`/`ompChanges`/`onOmpDraftChange`/`kernelState`/`loadRoleData`。
- `ModelsSettingsPanel`：hero 卡片后渲染 `ModelRolesPanel`（新文件 `src/components/ModelRolesPanel.tsx`，同时包含「模型角色」与「Advisor 审稿」两张卡）；编辑一律回调 `onOmpDraftChange`。
- `App.tsx`：新增 `loadRoleData`（内核 `get_available_models` + `get_model_picker`，回退 `api.runOmpModels` catalog）；`parsePicker` 解析 `roles`；新增 `parseAvailableModels`、`advisorCatchup` 状态与 `scheduleAdvisorStateRefresh`；`applyOmpSettings` 后刷新 state；frame handler 处理 advisor 事件；向 `SettingsModal` 传 `kernelState`/`loadRoleData`，向 `ChatView` 传 `advisorCatchup`。
- `ChatView`：`advisorCatchup?: boolean` prop + header Advisor 徽章。

---

## 7. 边界与错误处理

| 场景 | 行为 |
|---|---|
| 内核未启动（新任务页/内核挂） | 矩阵仍可读/写 snapshot（settings-helper 独立于内核）；生效列与 Advisor 状态显示「启动会话后显示」；候选模型用 `omp models --json` catalog（标注来源）；不阻止保存 |
| 没有可用模型 / 未配置凭据 | 内核可用时仅列出 `get_available_models` 的模型；回退到 `omp models --json` catalog 时可能含未配置凭据的模型（界面注明数据源），advisor 开启后状态可能 no_model |
| 配置的模型已不可用 | 行内「不可用」徽标 + 保留原值（不自动改写），提示「该模型不在当前可用列表（凭据/服务商被禁用）」 |
| 复杂 selector（`@role`/逗号/`*`） | 渲染原始值输入框（mono）+ 清空；不结构化改写；保存原样 |
| 项目层覆盖（`.omp/config.yml`） | 卡片顶部提示覆盖角色；保存只写 global；行内显示项目生效值只读 |
| `modelRoleStorage=project/session` | 顶部提示策略说明（见 4.3） |
| helper 校验失败 | 保留 draft，展示 `key: error` 原文；不更新 snapshot |
| 连续快速保存 / 并发 | helper 已有串行队列（`electron/omp/settings.ts:59-67`）；按钮 disabled 直至完成 |
| 保存后 watcher 尚未重载 | 保存后立即 refreshState + 延迟 ~800ms 再 refreshState；advisor 事件触发收敛 |
| advisorEnabled true 但无 advisor 模型 | 状态「已开启但未解析到可用模型」，给两种动作：选 advisor 模型 / 检查 slow 角色或凭据；说明显式不可用不回退 |
| advisorEnabled false | 徽标隐藏（ChatView），设置卡片显示「已关闭」；`advisors` 为空按协议语义 |
| toggle 恢复默认 | `reset:true` 后 RPC 默认关闭；文案写明 |
| 旧内核/字段缺失 | `KernelState` 字段 optional；徽标/状态优雅降级 |
| 多 advisor（WATCHDOG.yml roster） | 状态区列表显示；paused 灰；徽标取最严重 |
| `vision` 选到不支持 image 的模型 | 候选按 omp 规则仅过滤 chat 模型；是否支持图片输入由 omp 请求时校验（行说明提示） |
| 矩阵中编辑 default 与 hero 默认模型 | 共用 `defaultModelDraft` + `onDefaultModelChange`，保存走现有 `onSaveDefaultModel`；`SettingsModal.save()` 把 `defaultModelDraft` 合入 pending `modelRoles`，避免覆盖 |

---

## 8. 验收标准

1. 设置 → 模型与密钥 出现「模型角色」卡片，列出 11 个对话角色（+5 个折叠的 model-kind 角色），`default` 当前值正确显示。
2. 为 `smol` 选择一个可用模型并保存 → `ompbuddy:omp-settings:list` 返回的 `modelRoles` 含该键；其它角色与未知键保持不变；内核无需重启；重新打开面板显示已配置；生效列刷新。
3. 清空 `smol` 保存 → `modelRoles` 中该键被删除（不是空串），生效列回到自动解析（auto）。
4. 选择 `advisor` 模型 + 打开 Advisor 开关保存 → `config.yml` 中 `modelRoles.advisor` 与 `advisor.enabled: true` 均写入；内核 watcher 重载后 `get_state.advisorEnabled === true`，`advisors` 出现对应 model/status（或 no_model 并显示提示）。
5. 关闭 Advisor 保存 → `advisor.enabled: false`（或 reset），`get_state.advisorEnabled === false`，会话头部徽标消失。
6. 内核运行时出现 `advisor_catchup_start/end` → 徽标短暂显示琥珀「补审中…」后恢复；`advisor_yielded`/`advisor_cost_changed` 触发状态刷新且不刷屏。
7. 项目 `.omp/config.yml` 覆盖 `modelRoles.slow` 时，卡片显示项目覆盖提示，且保存全局不改变项目生效值。
8. helper 写入失败（例如模拟返回错误）→ draft 保留、显示错误原文、snapshot 不变。
9. 内核未启动时打开设置：面板可读 snapshot、显示「启动会话后显示状态」，候选来自 `omp models --json`。
10. `npm run typecheck`、`npm test`、`npm run build:debug` 通过；手动 smoke（`npm run dev`）覆盖上述 1-6。

---

## 9. 测试与验证

- **纯逻辑单测**（新增 `tests/model-roles.test.cjs`，按 `tests/subagents.test.cjs` 的 `loadTsModule` 模式加载 `src/lib/modelRoles.ts`）：
  - `applyRoleDraft`：设置/清空/删除键/保留未知键/非法空值。
  - `parseRoleSelector`：`provider/id`、带 `:high` 后缀、`@slow`、逗号列表、通配 → `complex` 判定。
  - `resolveRoleAssignments`：从 picker rows `roles`（auto true/false）构造映射；重复角色取首个/非 auto。
  - `advisorSummary`：七种输入（off / enabled empty / running / paused / quota / error / no_model）→ kind 与文案映射；多 advisor 取最严重。
  - `modelsForRole`：按 `accepts` 过滤（chat/tiny/web/judge/image/speech/dictation；`vision` 同 omp 仅过滤 chat）；`webSearchUnknown` 下 web 接受 chat/search。
- `mergeRoleModels`：内核 chat + catalog 非 chat，按 provider/id 去重（内核优先）。
- `runOmpModels({mode:"list", kind:"all"})`：fake CLI 断言 `--kind all` 透传，默认 list 不含非 chat 模型。
- **构建/类型检查**：`npm run typecheck`、`npm test`（`node --test tests/*.test.cjs`）、`npm run build:debug`、`npm run build:prod`。
- **手动 smoke（`npm run dev`）**：验收标准 1-9：矩阵读写、清空、advisor 开关/状态、会话徽章、项目覆盖提示、内核重启不丢失。
- 不修改 `vendor/oh-my-pi`；不新增 Bun helper 脚本；不改 `tests/core.test.cjs` 现有断言（如涉及 `applyOmpSettings` 刷新行为可加新用例）。

---

## 10. 实施清单与优先级

**P0（本迭代）**
- `src/lib/modelRoles.ts`（新，纯逻辑）+ `tests/model-roles.test.cjs`（新）
- `src/types.ts`：`KernelState` advisor 字段、`parsePicker` 相关类型补充、`KernelModel.kind/webSearch`
- `src/App.tsx`：`parsePicker` 解析 `roles`；frame handler advisor 事件 + catchup；`applyOmpSettings` 后刷新 state（及延迟刷新）；`SettingsModal` 传 `kernelState`
- `src/components/ModelRolesPanel.tsx`（新，矩阵 + Advisor 卡片，复用 catalog props）+ `ModelsSettingsPanel.tsx` 挂载并加载 `kind: "all"`；`SettingsModal.tsx` 传 props/合并 default 到 modelRoles/默认模型保存后刷新 snapshot
- `electron/omp/models.ts` + `electron/main.ts` + `src/types.ts`：`OmpModelsRunRequest.kind?: "chat" | "all"`，list/refresh 透传 `--kind all`
- `src/components/ChatView.tsx`：Advisor 徽章
- `src/styles/*.css`：矩阵/徽章样式（复用现有 `settings-*` / `mdl-*` 风格）
- `docs/configuration.md`：第 6.2 节补充「模型角色与 Advisor 真源在 config.yml；OmpBuddy 设置页提供矩阵编辑器」说明（实现后）

**P1**
- 思考后缀编辑器；`retry.fallbackChains` 角色行展开编辑；Advisor 备注卡片（`normalizeRawMessage` 保留 `customType`、`groupChatMessages` 渲染 `advisor` custom）；ModelPicker `@` quick roles 查询与 `roles` 标签展示

**P2**
- WATCHDOG.yml roster 只读/编辑；`modelPresets` 编辑器评估

**待确认问题**
- Q1（已决）：保留 hero 现有保存路径；矩阵 `default` 行共用同一 draft，`SettingsModal.save()` 合并 `defaultModelDraft` 到 pending `modelRoles` 整记录。
- Q2（已决）：`get_model_picker` 用 `limit: 500`；未覆盖到的角色生效值显示「—」，不复制 omp 解析逻辑；内核未就绪退回 `omp models --json` 并注明数据源。

**风险**
- 双入口（omp:model 通用设置 vs OmpBuddy 卡片）编辑同一 `advisor.enabled`；依赖保存后 snapshot 刷新保持一致（现有 `SettingsModal` 每次 apply 更新 `ompSnapshot`）。
- watcher 热重载 debounce 与 `refreshState` 的竞态：用「立即 + 延迟 + 事件」三重收敛。
- 候选过滤规则（`accepts`）若与 omp 未来版本漂移，以 `model-roles.ts` 为准并在实现时从 vendored 源码抄录规则表；不改 vendor。
