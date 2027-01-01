# OmpBuddy Goal + Loop 自动任务面板 接入需求文档（P1）

- 状态：已审核并实施合入（提交 `dcacc53`；见 `docs/feat-plan.md` P1）
- 范围：会话内 Goal 目标模式状态/创建/暂停/继续/放弃，Loop 循环模式状态/暂停/结束；不包含 `/guided-goal` 访谈 UI、定时任务、后台无人值守调度
- 对齐：vendored omp 19.8.16（`vendor/oh-my-pi/OMPBUDDY_VENDOR.md`）
- 关联代码：`src/App.tsx`、`src/types.ts`、`src/components/GoalLoopBar.tsx`（新）、`src/lib/goalLoop.ts`（新）、`src/styles/app.css`、`tests/goal-loop.test.cjs`（新）
- omp 原生依据：
  - `packages/coding-agent/src/modes/rpc/wire/commands.ts:129-133`：`goal` 命令（`op: get|create|resume|pause|drop`，可选 `objective` / `token_budget`）
  - `packages/coding-agent/src/modes/rpc/rpc-goal.ts:541-578`：create/resume 的校验与 `#enter`（添加 goal 工具、按 `goal.continuationModes` 决定是否自动续跑）
  - `packages/coding-agent/src/modes/rpc/wire/events.ts:201`：`goal_updated { goal, state? }`
  - `packages/coding-agent/src/modes/rpc/wire/frames.ts:147`：`loop_updated { loop }`
  - `packages/coding-agent/src/modes/rpc/wire/rpc-wire.generated.ts:416-516`：`GoalOp`、`GoalStatus`、`Goal`、`GoalModeState`、`GoalResult`、`LoopState`、`LoopCondition`、`LoopLimit`
  - `docs/rpc.md:519-524,660-704`：`/goal`、`goal` payload、`goal.continuationModes` 必须含 `"rpc"`、`/loop` 行为与 `abort` 语义
  - `packages/coding-agent/src/goals/settings.ts:1-42`：`goal.enabled` 默认 `true`；`goal.continuationModes` 默认 `["interactive"]`

---

## 1. 背景与目标

omp 已支持 Goal 目标模式和 `/loop` 循环模式，RPC 也提供了 `goal` 命令与 `get_state.goal` / `get_state.loop`、`goal_updated` / `loop_updated` 事件。OmpBuddy 当前：

- `src/types.ts:858-859` 只有 `goal?: unknown; loop?: unknown;`，无类型、无 UI；
- `src/App.tsx` 的 frame handler 不处理 `goal_updated` / `loop_updated`；
- 用户只能在输入框里手打 `/goal ...` / `/loop ...`，看不到状态、预算、进度，也不能暂停/继续/放弃。

目标：在聊天输入区上方增加紧凑的「目标 / 循环」状态条：

- 无任务时：两个轻量入口按钮（目标 / 循环）。
- Goal 活动时：目标文案、状态、token 预算/用量/进度、用时；暂停 / 继续 / 放弃按钮；预算用尽等状态明确提示。
- Loop 活动时：状态（等待/运行/暂停）、次数或时长上限、条件；暂停 / 结束按钮。
- 创建 Goal 前自动确保 `goal.continuationModes` 含 `"rpc"`，否则 RPC 下目标不会自动续跑（只停在首轮之前/之后无续跑）。若 `goal.enabled=false` 则明确提示用户去 omp 设置开启，不擅自覆盖。

## 2. omp 原生契约

### 2.1 `goal` RPC

```json
{ "type": "goal", "op": "create", "objective": "...", "token_budget": 50000 }
```

- 返回 `data: { goal: Goal | null, state: GoalModeState | null }`。
- `op`: `get | create | resume | pause | drop`；`create` 需要 `goal.enabled`、非空 `objective`、无 active/paused goal、非 plan 模式；`token_budget` 若提供必须为正整数。
- `resume` 只对 paused goal 有效；`pause`/`drop` 会恢复进入 goal 前的工具集。
- 目标完成时 `get_state.goal` 变为 `null`。
- 失败为普通 `success:false` 响应，错误信息是英文原句（UI 需转成中文提示并保留细节）。

### 2.2 自动续跑配置

- `goal.continuationModes` 默认 `["interactive"]`；RPC（含 `--mode rpc-ui`）自动续跑必须包含 `"rpc"`（`docs/rpc.md:673-675`）。
- OmpBuddy 在创建 Goal 时读取 `ompbuddy:omp-settings:list` 的 `goal.continuationModes`：
  - 若 `effective` 数组已含 `"rpc"`，不写盘；
  - 否则用全局 `value` 合并 `"rpc"` 后调用 `ompbuddy:omp-settings:apply` 写入，保留已有值。
- `goal.enabled` 若 `effective === false`，直接报错提示，不自动打开。

### 2.3 Loop

- 启动/控制通过 prompt 发送 `/loop ...`（`docs/rpc.md:704-717`）：
  - `/loop <prompt>` 开启并发送 prompt；active 时 `/loop <prompt>` 替换 prompt，裸 `/loop` 结束，`/loop off` 总是结束。
  - `/loop` 支持次数、时长、`--while`/`--until` 条件（具体语法由 omp 解析，GUI 只负责状态展示与发送 `/loop off`）。
- `get_state.loop`：`null` 或 `{ state: "waiting" | "running" | "paused", limit?, condition? }`。
- `loop_updated { loop }` 每次变化推送；结束原因通过 `notice { source: "loop" }` 提示（现有 `notice` 处理已会 toast）。
- `abort` 会暂停 loop；下一次 host prompt 会恢复。`goal` 续跑在 loop 开启时等待。

### 2.4 状态类型

```ts
interface Goal {
  id: string;
  objective: string;
  status: "active" | "paused" | "budget-limited" | "complete" | "dropped";
  tokensUsed: number;
  timeUsedSeconds: number;
  createdAt: number;
  updatedAt: number;
  tokenBudget?: number;
}
interface GoalModeState { enabled: boolean; mode: "active" | "exiting"; goal: Goal; reason?: "completed"; }
interface LoopIterationsLimit { kind: "iterations"; initial: number; remaining: number; }
interface LoopDurationLimit { kind: "duration"; durationMs: number; deadlineMs: number; }
interface LoopCondition { command: string; until: boolean; }
interface LoopState { state: "waiting" | "running" | "paused"; limit?: LoopIterationsLimit | LoopDurationLimit; condition?: LoopCondition; }
```

## 3. GUI 设计

### 3.1 位置

`ChatView` 的 `chat-composer-area` 中，`<Composer>` 之前渲染 `GoalLoopBar`（与 `subagentDock` / `BackgroundTaskPanel` 同级）。宽度与 composer 一致（`max-width: 784px; margin: 0 auto`）。

### 3.2 无活动状态

- 一条轻量 `.goal-loop-idle`：按钮「目标」（`Target` 图标）与「循环」（`Repeat` 图标）。
- 点「目标」展开内联表单：
  - 目标输入框（`aria-label="目标描述"`，placeholder「这个会话要完成什么目标？」）；
  - 可选 token 预算输入（`aria-label="Token 预算"`，type number，min 1）；
  - 「创建」/「取消」按钮；创建中禁用并显示忙碌。
  - 若当前 `planModeEnabled`，显示提示「规划模式下无法创建目标，请先退出规划模式」并禁用创建。
- 点「循环」把 `/loop ` 写入 composer 并聚焦（通过 `onInsertComposer` 回调），不直接发送。

### 3.3 Goal 活动状态

`.goal-card`：

- 头部：图标 + `目标` 标签 + 状态徽章（active 进行中 / paused 已暂停 / budget-limited 预算用尽 / complete 已完成 / dropped 已放弃）+ 收起/展开（默认展开）。
- 目标文案（长文本换行，可省略显示完整 title）。
- 元信息：`tokensUsed`（有 `tokenBudget` 时 `formatTokenCount(tokensUsed) / formatTokenCount(tokenBudget)`，否则 `formatTokenCount(tokensUsed)` tokens）+ 用时（`timeUsedSeconds`）。
- 有预算时显示进度条，百分比 = `min(100, tokensUsed / tokenBudget * 100)`。
- 操作：
  - active：`暂停`（`op:pause`）、`放弃`（`window.confirm("确定放弃当前目标吗？")` 后 `op:drop`）
  - paused：`继续`（`op:resume`）、`放弃`
  - budget-limited：`放弃`，并提示「预算已用尽，可在输入框用 `/goal budget <N|off>` 调整预算」
  - complete / dropped：不显示操作（正常完成后 `get_state.goal` 会变 null，卡片消失）
- 按钮操作期间禁用，失败 toast 错误。

### 3.4 Loop 活动状态

`.loop-card`：

- 头部：图标 + `循环` 标签 + 状态徽章（waiting 等待首轮 / running 循环运行中 / paused 循环已暂停）。
- 详情：
  - iterations limit：`剩余 N / M 次`
  - duration limit：`截止 HH:mm`（本地时间；若已过期显示「已到期」）
  - condition：`条件：直到命令成功/失败 · <command>`
- 操作：
  - waiting/running：`暂停`（调用 `abort`，与 omp 语义一致，loop 变为 paused）、`结束`（发送 `/loop off`）
  - paused：`结束`；提示「发送任意消息可继续循环」
- 若同时存在 goal 与 loop，先显示 goal 卡片，再显示 loop 卡片。

## 4. 数据流与实现

### 4.1 类型（`src/types.ts`）

替换 `goal?: unknown; loop?: unknown;` 为 `goal?: GoalModeState | null; loop?: LoopState | null;`，并导出上述接口。

### 4.2 纯逻辑（`src/lib/goalLoop.ts`）

- `goalStatusMeta(status)` → `{ label, tone }`（tone: ok / muted / warn / err）
- `formatGoalTokens(goal)`、`formatGoalDuration(seconds)`、`goalBudgetPercent(goal)`
- `loopStateMeta(state)`、`loopLimitText(limit)`、`loopConditionText(condition)`
- `parseGoalUpdatedFrame(frame)`：返回 `GoalModeState | null | undefined`（`undefined` 表示帧不完整，不更新）
  - 优先 `frame.state`；`state === null` 或 `goal === null` 返回 `null`；
  - `state` 缺失但 `frame.goal` 是对象时构造 `{ enabled: true, mode: "active", goal }`。
- `parseLoopUpdatedFrame(frame)`：`loop === null` → `null`；对象 → `LoopState`；否则 `undefined`。
- `continuationModesWithRpc(effective, global)`：
  - `effective` 是数组且含 `"rpc"` → `null`（无需写）；
  - 否则合并 `global` 数组 + `"rpc"`，去重保序返回 `string[]`。

### 4.3 App 集成（`src/App.tsx`）

- frame handler：
  - `goal_updated`：`const next = parseGoalUpdatedFrame(frame); if (next !== undefined) applyGoalState(next);` 并 `scheduleGoalLoopRefresh(ws)`? 直接更新本地 `kernelState.goal`，并在 `prompt_result` / `session_settled` 已有 `refreshState` 兜底；`goal_updated` 也可能在 turn 中途由 `goal` 工具触发，直接更新即可。
  - `loop_updated`：同理更新 `kernelState.loop`。
- `applyGoalState` / `applyLoopState`：同时更新 `setKernelState` 与 `kernelStateRef.current`（保持 ref 与 state 同步）。
- 回调：
  - `createGoal(objective, budget)`：
    1. `ensureKernel(ws)`；
    2. `ensureGoalRpcContinuation(ws)`（见 2.2）；
    3. `cmd(ws, { type: "goal", op: "create", objective, ...(budget ? { token_budget: budget } : {}) })`；
    4. 从响应 `state` 解析并更新；`refreshState(ws)` 刷新工具/运行状态；
    5. 失败 toast「创建目标失败」+ 错误文本（如含 plan 模式/已存在/已关闭等英文原句，映射中文前缀）。
  - `goalOp(op)`：`cmd(ws,{type:"goal",op})`，更新 `state`，失败 toast。
  - `pauseLoop()`：调用 `stopRun()`（abort）；`stopLoop()`：`cmd(ws,{type:"prompt", message:"/loop off"})`，随后 `refreshState(ws)`。
- 传给 `GoalLoopBar`：`goal`、`loop`、`kernelStatus`、`running`、`planModeEnabled`、callbacks、`onInsertComposer`。

### 4.4 组件（`src/components/GoalLoopBar.tsx`）

- 纯展示 + 表单本地状态；所有 RPC 通过 props 回调。
- 使用 lucide 图标：`Target`、`Repeat`、`Pause`、`Play`、`Square`、`Trash2`、`ChevronDown/Up`、`Loader2`。
- 可访问性：按钮有 `title`/文本，输入框有 `aria-label`，状态徽章可读文本。

## 5. 错误与边界

| 场景 | 行为 |
|---|---|
| 内核未就绪（idle/starting/error） | 创建/操作按钮禁用，title 说明「会话就绪后可用」 |
| `goal.enabled=false` | 不创建；toast「目标模式已在 omp 设置中关闭，请先在 omp 设置 → 任务 中开启」 |
| `goal.continuationModes` 读取/写入失败 | 不创建；toast「无法开启目标自动续跑：…」 |
| 已有 active/paused goal | 由 RPC 拒绝；toast 显示 omp 原句并提示先放弃/继续 |
| 规划模式 | 表单提示并禁用创建；RPC 仍可能拒绝，兜底 toast |
| 预算非正整数 | 表单校验：空 = 不设置；非整数/<=0 提示错误，不发送 |
| 目标完成/放弃 | `goal_updated` 或 `refreshState` 得到 `null` 后卡片消失 |
| 切换会话/工作区 | `kernelState` 重置，卡片自动消失；旧 workspace 的事件被忽略 |
| Loop 结束 | `loop_updated {loop:null}` 卡片消失；`notice source:"loop"` 现有逻辑 toast |
| 同时有 goal 与 loop | 两张卡片都显示；Loop 暂停/结束时不影响 goal |
| 长目标文案 | 卡片换行/截断，title 显示完整文案 |

## 6. 验收标准

1. 无目标/循环时，聊天输入区上方显示「目标」「循环」两个入口。
2. 创建目标（带预算）后：卡片显示目标文案、进行中、`tokens / budget` 与进度条；`get_state.goal` 与 `config.yml` 的 `goal.continuationModes` 含 `rpc`。
3. 暂停 → 卡片显示已暂停并出现「继续」「放弃」；继续 → 回到进行中；放弃 → 卡片消失且 `get_state.goal=null`。
4. `goal.enabled=false` 时创建被拒绝并给出中文提示；`goal.continuationModes` 缺失时自动合并 `rpc` 且保留其他值。
5. 发送 `/loop 2 ...` 后显示循环卡片（状态/次数），`loop_updated` 能实时更新；暂停后状态为已暂停；结束卡片消失。
6. 点击「循环」入口把 `/loop ` 插入输入框；规划模式下目标创建入口禁用并提示。
7. 内核未就绪、已有目标、预算非法等错误路径均有明确提示，不出现未捕获异常。
8. 切换会话后状态条不串会话。

## 7. 测试与实测计划

- 单测 `tests/goal-loop.test.cjs`：
  - `parseGoalUpdatedFrame`：state 优先、goal null、state 缺失回退构造、无效帧 undefined。
  - `parseLoopUpdatedFrame`：null/对象/无效帧。
  - `continuationModesWithRpc`：已含 rpc 返回 null、合并保留其他值、global 缺失。
  - 文案/进度：`goalBudgetPercent` 边界（无预算、超预算、0 预算）、`loopLimitText` iterations/duration、`loopConditionText`、状态 meta。
- 实测（Gate 4）：
  - 隔离 `OB_HOME` + mock OpenAI 服务（可返回普通回复）；创建目标 → 断言 `config.yml` 中 `goal.continuationModes` 包含 `rpc`、`goal` 卡片出现、状态 active；暂停/继续/放弃逐一验证 `get_state.goal` 与 UI。
  - 设置 `goal.enabled=false` → 创建失败提示。
  - `/loop 2 ...` 开启后检查循环卡片与 `loop_updated`；暂停/结束验证。
  - 无模型/内核未就绪状态检查按钮禁用。

## 8. 审核修订（Gate 2）

| 议题 | 结论 |
|---|---|
| `goal_updated` 终端态 | 事件可能带 `status: complete/dropped` 的 state；本地先应用状态，若为终端态或 `goal` 为 null，随后调用 `refreshState` 兜底（正常完成时 `get_state.goal` 为 null，卡片消失） |
| `goal create` 首轮 | `goal` RPC `create` 依赖 `goal.continuationModes` 含 `rpc` 才会自动续跑；PRD 已要求创建前自动合并 `rpc`，保留原值 |
| 暂停 Loop | omp 无独立 loop pause RPC；`abort` 会暂停 loop（同时暂停 goal）。按钮文案用「暂停本轮」，tooltip 说明会中止当前轮次；`/loop off` 才是彻底结束 |
| 预算用尽 | `goal resume` 只接受 paused；`budget-limited` 只提供「放弃」并提示用 `/goal budget <N|off>` 调整 |
| 错误文案 | RPC 错误为英文原句；保留原文并加中文前缀，不翻译丢失细节 |
| 入口可见性 | 无 goal/loop 时也显示「目标」「循环」轻量入口，保证可发现；有活动卡片时隐藏入口按钮 |
| 创建竞态（实测发现） | 写入 `goal.continuationModes` 后立即 `goal create`，omp 的 config watcher（200ms debounce + 500ms stat poll）尚未重载，目标不会启动首轮；实现为写入后等待 1s（`shortcut:` 注释标记，若 omp 暴露 config-reload 事件则升级），并在等待后校验 workspace 未切换 |
| 自动续跑验证 | 在 `goal.continuationModes` 仅含 `interactive` 的隔离配置下实测：创建带预算目标 → 自动补齐 `rpc` → 首轮 goal continuation 实际执行；`goal.enabled=false` 时创建被拒绝并提示 |
| 复审 #1（同 workspace 切换会话） | `createGoal`/`goalOp`/`pauseLoop`/`stopLoop` 捕获进入时的 `switchSeqRef.current`，每个 await 后校验；传捕获的 seq 给 `refreshState`，避免把旧会话/旧工作区状态写到新会话 |
| 复审 #2（组件状态跨会话） | `GoalLoopBar` 加 `key={current.file ?? current.id ?? current.workspace}`，与 `Composer` 一致；表单/折叠/busy 状态不跨会话 |
| 复审 #3（显式空 continuationModes） | `continuationModesWithRpc` 区分「缺失」与「显式空数组」：`[]` 只追加 `"rpc"`，不回填 `"interactive"`；新增单测 |
| 复审 #4（globalValue 与覆盖层） | 合并基准改用 `entry.globalValue`（全局配置）而非 layered `value`；写入后检查 `snapshot` 的 `effective` 是否包含 `rpc`，被项目覆盖时明确报错 |
| 复审 #5（长目标与折叠） | `.goal-objective` 三行 clamp；目标文案移入展开区，收起时真正隐藏；`title` 保留完整文本 |
| 复审 #6（可访问性） | 表单错误 `role="alert"`，输入框 `aria-invalid`；规划模式目标按钮 title 明确禁用原因 |
| 复审 #7（循环入口） | 插入 `/loop ` 后聚焦 `.composer-input`；已以 `/loop` 开头时不重复拼接 |
| 复审 #8（刷新失败） | 目标/循环操作成功后 `refreshState` 失败不再误报操作失败（`.catch(() => undefined)`），状态由后续事件兜底 |
| 复审 #9（Loop 阻塞目标） | 目标卡在 loop 存在时提示「循环开启期间目标续跑会等待；结束循环后可继续目标」 |

## 9. 风险

- 自动续跑会消耗 token；预算为空时需用户自行停止，卡片必须显眼显示当前 token 用量。
- `goal` 工具可能在 turn 中途修改目标；事件更新需避免覆盖 `get_state` 的完整状态（仅更新 goal 字段）。
- `goal.continuationModes` 写入会修改用户 `config.yml`，必须保留原有值并在 UI 明确说明（创建目标时自动补齐 `rpc`）。
- `/loop` 语法由 omp 解析，GUI 不重复实现；仅提供状态与结束/暂停。
