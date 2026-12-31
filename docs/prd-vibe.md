# OmpBuddy Vibe 模式（常驻 worker 团队）接入需求文档（P8）

- 状态：已审核，已合并（只读降级，`ccc5aad`，见 `docs/feat-plan.md` P8）
- 范围（降级只读）：`/vibe` 切换与 `vibe_send`/`vibe_kill` 控制经核实 RPC 不可达；P8 仅做只读展示——从会话 `vibe-session-lifecycle` 持久化记录与 task 子代理 transcript 识别 Vibe worker，在 `SubagentDock` 显示 tier 标签与只读说明，在 `SubagentPanel` 显示只读横幅、禁用的发送/终止控件提示与 worker 输出摘要；不新增 vendor RPC，不执行发送/终止/切换
- 对齐：vendored omp 19.8.16
- 关联代码：`electron/sessions.ts`、`src/types.ts`、`src/lib/subagents.ts`、`src/components/SubagentDock.tsx`、`src/components/SubagentPanel.tsx`、`src/styles/app.css`、`tests/subagents.test.cjs`
- omp 依据：`docs/vibe-mode.md`；`packages/coding-agent/src/slash-commands/builtin-modes.ts:419-433`；`packages/coding-agent/src/slash-commands/acp-builtins.ts:36-58`；`packages/coding-agent/src/modes/rpc/rpc-types.ts:205-275`；`packages/coding-agent/src/modes/interactive-mode.ts:5846-5975`；`packages/coding-agent/src/vibe/lifecycle.ts`；`packages/coding-agent/src/vibe/runtime.ts:1341-1410`

## 0. 阻塞证据（RPC 不可达，已核实）

1. **`/vibe` 仅有 TUI handler**：`builtin-modes.ts` 中 `vibe` 命令定义只有 `handleTui: draftModeHandler(...)`，没有 `handle`（对比 `/plan` 有 `handle`）。`acp-builtins.ts` 的 `executeAcpBuiltinSlashCommand` 查找 `command?.handle`，不存在时返回 `false`；RPC 模式（`rpc-mode.ts:2399`）随后把文本当普通 prompt 转发给模型，无法切换 Vibe 模式。
2. **RPC 状态/命令无 Vibe 字段**：`RpcSessionState`（`rpc-types.ts:205-275`）只有 `planModeEnabled`、`goal`、`loop` 等，没有 `vibeModeEnabled`/worker 列表；RPC wire（`rpc-types.ts`/`wire/frames.ts`）无 vibe 命令或事件；`rpc-mode.ts` 全文无 vibe 控制实现。
3. **Vibe 工具仅在模式激活时安装**：`createVibeTools` 通过 `session.activateVibeTools`（`AgentSession`/`SessionTools`）安装；激活/退出逻辑位于 `interactive-mode.ts` 的 `#enterVibeMode`/`#exitVibeMode`（含工具集裁剪/恢复、director 提示注入、worker scope 激活/清理、mode change 持久化），依赖 TUI 控制器状态，RPC 无等价入口；直接调 `vibe_*` 工具不可用。
4. **只读数据可用**：Vibe worker 生命周期以 custom entry `vibe-session-lifecycle` 持久化在父会话 JSONL（`vibe/lifecycle.ts`：`spawn {cli, agent, childSessionFile, createdAt}`、`turn-started/turn-settled`、`tombstone`、`tombstone-revoked`）；worker 是 task-executor 子代理（`forkTrigger: "task"`），子 transcript 位于父会话 artifacts 目录，`readSessionSubagents` 可扫描。
5. **结论**：P8 按计划降级为只读展示，不复制 TUI 模式控制器到 RPC（高耦合、易与 prompt cache/worker registry 状态失配）。未来升级路径：在 vendored omp 增加 `set_vibe_mode`/`vibe_list` RPC 与 vibe 事件，再开放发送/终止。

## 1. 数据层（`electron/sessions.ts`）

- 新增导出纯函数 `parseVibeLifecycleEvents(text: string): VibeLifecycleRecord[]`：
  - 逐行解析 JSONL，仅处理 `type==="custom" && customType==="vibe-session-lifecycle"`；
  - `spawn`：校验 `id`、`cli ∈ fast|good`、`childSessionFile`（缺省 `${id}.jsonl`）、`createdAt`，建立记录 `{id, cli, childSessionFile, createdAt, state:"idle", turns:0}`；
  - `turn-started`：`state="running"`，`turns += 1`；`turn-settled`：`state="idle"`；
  - `tombstone`：`state="stopped"`；`tombstone-revoked`：`state="idle"`；
  - 忽略 malformed/未知 action/无 spawn 的孤立事件；返回记录数组（按 spawn 顺序）。
- `SessionSubagentTranscript` 增加可选 `vibeTier?: "fast"|"good"`、`vibeState?: "running"|"idle"|"stopped"`。
- `readSessionSubagents(agentDir, sessionFile)`：
  - 读取父会话文本并构建 vibe 记录映射（按 childSessionFile basename 与 id）；
  - 扫描 artifacts 下 `forkTrigger==="task"` 的子 transcript 时，命中 vibe 记录则附加 `vibeTier`/`vibeState`；
  - 对没有 child transcript 的 vibe spawn 记录补一条合成 transcript（`sessionFile` 指向 artifacts 下 childSessionFile，`agent=sonic|task`，`task="vibe <tier> session"`，`status` 由 vibeState 推导：running→running，stopped→aborted，idle→completed，`updatedAt=createdAt`）；
  - 既有普通 task subagent 行为不变。

## 2. 纯逻辑（`src/lib/subagents.ts`）

- `SubagentInfo` 增加 `vibeTier?`、`vibeState?`。
- `vibeTierOf(info): "fast"|"good"|null`：优先 `info.vibeTier`；否则匹配 description `^vibe\s+(fast|good)\s+session\b`（大小写不敏感）。
- `vibeStateText(state)`：`running`→"运行中"，`idle`→"待命"，`stopped`→"已停止"，未知返回 ""。
- `subagentInfoFromTranscript` 透传 `vibeTier`/`vibeState`；若 `vibeTier` 存在且无 description，补 `description: "vibe <tier> session"`，保证现有 `subagentRole`/解析路径一致。
- `parseSubagentLifecycle`/`parseSubagentProgress`/`parseSubagentSnapshot`：若 description 匹配 vibe 模式则写入 `vibeTier`；`vibeState` 按 status 推导（running→running，其余 completed→idle，aborted/failed→stopped）。

## 3. UI（只读降级）

### 3.1 `SubagentDock`

- 计算 `vibeWorkers`；存在 vibe worker 时：
  - kicker：有活跃 worker →「Vibe 常驻 worker 运行中 · 只读」，否则「Vibe 常驻 worker · 只读」；
  - 列表顶部显示 `.vibe-readonly-note`：「RPC 未暴露 /vibe 切换与 vibe_send / vibe_kill 控制；此处只读展示 worker 状态与输出，控制请在 omp TUI/CLI 中使用 /vibe。」；
  - 每个 vibe 行显示 tier 徽标（`fast` / `good`，`.vibe-tier-badge`）；角色显示「Vibe worker」而非原始 agent/description；状态文本优先 `vibeStateText`；
  - 普通子代理行保持原样。
- 点击 vibe worker 仍复用 `onSelect` 打开 `SubagentPanel`，加载并显示 worker 输出摘要/完整 transcript（`readSessionSubagentMessages` 已支持其 child sessionFile）。

### 3.2 `SubagentPanel`

- `vibeTierOf(subagent)` 命中时：
  - 头部角色显示「Vibe worker」，带 tier 徽标与状态（待命/运行中/已停止）；
  - 顶部 `.vibe-panel-banner`：「只读模式：RPC 未暴露 /vibe 与 vibe_send / vibe_kill；当前仅展示 worker 输出，发送消息/终止请在 omp TUI/CLI 中操作。」；
  - 提供禁用按钮「发送消息」「终止 worker」（`disabled`，title 说明 RPC 不支持），明确降级而非缺失；
  - transcript 内容照常渲染（输出摘要）。
- 普通子代理面板不变。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| 父会话无 vibe lifecycle 记录 | 不显示 vibe 提示；普通子代理行为不变 |
| lifecycle 记录损坏/缺字段 | 忽略该条，不崩溃 |
| spawn 后无 child transcript | 合成 worker 行显示 tier/状态；点击面板显示“没有可显示的会话消息” |
| worker 已 tombstone | 状态「已停止」，保留在列表中（只读） |
| 普通 task 子代理 | 不误判为 vibe（无 lifecycle 且 description 不匹配） |
| RPC 无 vibe 控制 | 不提供发送/终止可点击入口；禁用按钮 + 横幅 + 提示 |
| 历史/实时数据 | 历史来自父会话 lifecycle + child transcript；实时 worker 由既有 subagent 事件/描述匹配识别 |

## 5. 验收标准

1. 会话含 `vibe-session-lifecycle` 记录时，SubagentDock 显示「只读」说明与 worker 行：tier 徽标正确、状态（待命/运行中/已停止）正确、普通子代理不误标。
2. 点击 worker 打开 SubagentPanel，显示只读横幅、禁用的发送/终止按钮、worker transcript 输出摘要。
3. 无 vibe 记录的会话与普通 task 子代理列表/面板不回归。
4. `parseVibeLifecycleEvents` 与 `vibeTierOf` 单测覆盖 spawn/turn/tombstone/revoked、损坏行、普通 description。
5. PRD 明确记录 RPC 不可达证据与降级范围。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 PB_HOME 实机验证并截图。

## 6. 实测计划

- 单测：`tests/subagents.test.cjs` 增加 vibe lifecycle 解析与 `vibeTierOf` 断言。
- 实机：隔离 PB_HOME + 构造父会话 JSONL（3 个 worker：fast 待命、good 运行中、fast 已停止，含 child transcript 输出）：
  - 打开会话 → SubagentDock 显示只读说明、tier 徽标、状态；
  - 点击 fast worker → SubagentPanel 显示只读横幅、禁用按钮、worker 输出；
  - 截图确认视觉；普通会话/子代理不回归。
