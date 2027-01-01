# OmpBuddy Chat 面板精简 需求方案（P13）

- 状态：已实施并实机验证（Gate 2–4 完成，审核结论与修订见 §10，验证记录见 §11）
- 范围：精简 chat 面板（ChatView 输入区及其上方）常驻的辅助 UI：Autoresearch 空态面板、Goal/Loop 空态入口与创建表单、输入区模式/压缩行、常驻 magic keywords 行（插入入口移入 `+` 菜单「魔法词」）；移除 PiMascot 与免责声明；不修改 vendored omp 内核与 RPC 协议，不新增 OmpBuddy 设置项，不删除任何内核能力
- 对齐：vendored omp 19.8.16
- 关联代码：`src/App.tsx`、`src/components/AutoresearchPanel.tsx`、`src/components/GoalLoopBar.tsx`、`src/components/ContextQueueControls.tsx`、`src/components/Composer.tsx`、`src/components/ChatView.tsx`、`src/lib/contextQueue.ts`、`src/lib/magicKeywords.ts`、`src/lib/goalLoop.ts`、`src/types.ts`、`src/styles/app.css`、`tests/context-queue.test.cjs`、`tests/composer-polish.test.cjs`、`tests/goal-loop.test.cjs`
- omp 依据：
  - 斜杠命令清单由 `get_available_commands` → `buildAvailableSlashCommands`（`vendor/oh-my-pi/packages/coding-agent/src/slash-commands/available-commands.ts:54-100`）返回 builtin + skill + extension 命令；RPC host features `{ plan, loop: true, goal: true }`（`modes/rpc/rpc-mode.ts:2309`）；Composer 输入 `/` 即展示斜杠菜单（`src/components/Composer.tsx:136-146`），`chooseSlash` 填入 `/<name> ` 后经 `prompt` RPC 执行
  - 内置命令：`/fast`、`/ultrafast`、`/slow`（`slash-commands/builtin-modes.ts:199,634`）；`/goal`（`:449`，语法 `Usage: /goal <objective> | set <objective> | show | pause | resume | drop | budget <N|off>`，`modes/rpc/rpc-goal.ts:286`）；`/loop`（`:504`）；`/extended-context on|off|status`（`:700`，session override）；`/compact`（`slash-commands/builtin-lifecycle.ts:74,634`）；扩展命令 `/autoresearch`（`autoresearch/index.ts:130`）
  - 设置键：`extendedContext`（context/General，默认 false，`session/context-settings.ts:108`）；`compaction.enabled`（context/Compaction，默认 true，`session/context-settings.ts:122`）；`magicKeywords.enabled` + `magicKeywords.<id>`（interaction/Magic Keywords，默认 true，`modes/settings.ts:1917-1940`）
  - `/goal` 自动续跑要求 `goal.continuationModes` 含 `"rpc"`（`modes/rpc/rpc-goal.ts:764`）；当前仅表单路径 `createGoal` 调用 `ensureGoalRpcContinuation`（`src/App.tsx:2921`）
  - 斜杠命令输出走 `command_output` frame（`rpc-mode.ts:2404`）；当前 App 仅在 `commandCaptureRef` 非空时收集，其余丢弃（`src/App.tsx:1805`）
  - `/goal` 返回的 `prompt`（首轮目标文本）由 RPC prompt 流程自动提交（`rpc-mode.ts:2448-2470`），OmpBuddy 不需要再发一次 prompt

---

## 1. 背景与目标

P1/P9/P10/P12 依次把 Goal/Loop、Autoresearch、magic keywords、上下文/模式控制搬进输入区，结果是**无活动状态时也常驻 4 组辅助 UI**：

1. Autoresearch 空态整块面板（标题栏 + 空态说明 + 「插入命令」）；
2. Goal/Loop 空态入口（「目标」「循环」两个 pill；点「目标」展开创建表单）；
3. 模式/压缩行（`Fast（不支持）`、`Slow（不支持）`、`长上下文`、`自动压缩`、`压缩`）；
4. 关键词行（`关键词` + 5 个 magic keyword chip）。

这些能力本身都有更合适的入口：动作类由 omp 斜杠命令完整覆盖；全局偏好已有 omp 设置键；只有存在活动状态（goal/loop 进行中、autoresearch 实验进行中、消息排队）时才有必要展示状态卡。

目标：**无活动时输入区只保留输入框 + 底栏核心控件；斜杠命令作为动作入口；设置页承载全局开关；活动状态卡按需出现。**

非目标：

- 不改 `vendor/oh-my-pi`，不改 RPC/事件契约，不改 omp 设置 schema。
- 不新增 OmpBuddy 设置项（不提供「显示旧面板」开关；旧 UI 直接删除）。
- 不动消息区、header（ModeToggle/Advisor 启用时/搜索/会话信息/右侧面板）、Composer 底栏（`+` 菜单、权限、上下文用量环、模型选择、排队/发送）、`SubagentDock`、`BackgroundTaskPanel`、`TodoPanel`、`TtsrEventCard`、`ReviewFindingsCard`、队列 chips。
- Magic keywords 能力本身保留（内核功能 + 设置开关 + `+` 菜单插入入口），仅移除输入框上方常驻行。

## 2. 现状调研

| 元素 | 代码位置 | 当前显示条件 | 判定 |
|---|---|---|---|
| Autoresearch 空态面板 | `src/App.tsx:4165` → `AutoresearchPanel.tsx:135-145` | 始终渲染；无实验也占整块 + 空态文案 + 插入命令 | 改为仅活动实验显示；空态/已关闭不渲染 |
| Goal/Loop 空态入口 + 创建表单 | `src/App.tsx:4175` → `GoalLoopBar.tsx:117-190` | 始终渲染；无 goal/loop 时显示「目标」「循环」pill，点「目标」展开表单 | 空态与表单移除；仅活动状态卡显示 |
| 模式/压缩行 | `Composer.tsx:314` → `ContextQueueControls.tsx:113-160` | 始终渲染 5 个按钮（不支持项显示禁用态） | 整行移除；队列 chips 保留 |
| 队列 chips | `ContextQueueControls.tsx:82-112` | 仅 `queuedMessages` 非空 | 保留 |
| 关键词行 | `Composer.tsx:343-355`、`lib/magicKeywords.ts` | 始终渲染 5 个 chip | 移除行与插入逻辑 |
| Composer 底栏 | `Composer.tsx:398-460` | 始终 | 保留 |
| ChatView 头部 / 消息区 | `ChatView.tsx:800-1200` | 始终 | 保留 |
| 上下文卡片（Todo/子代理/后台任务/TTSR/Review） | `ChatView.tsx:1170-1200` 等 | 仅数据存在时 | 保留 |
| PiMascot / 免责声明 | `Composer.tsx:278`、`NewTaskView.tsx:610,974`、`ChatView.tsx:1200` | 始终 | 移除（组件、引用、样式一并删除） |

截图对应：从上到下依次为 Autoresearch 空态面板、Goal/Loop pill、模式/压缩行、关键词行；无任何活动状态时仍占据输入区上方大部分高度。

## 3. 精简原则

1. **常驻只留核心输入链路**：输入框、`+` 菜单、权限、上下文用量、模型、发送/停止/排队。
2. **动作类 → 斜杠命令**：`/` 菜单由内核 `get_available_commands` 提供 builtin + extension 命令，可发现、带描述；不再为同一动作做常驻按钮。
3. **全局偏好 → 复用现有 omp 设置**：不新增 OmpBuddy 设置键，避免双份状态；设置页已有「上下文」「交互」tab。
4. **状态类 → 有活动才显示**：空态、已关闭、未排队时不占位。
5. **删干净**：同步删除不再使用的回调、props、纯函数、样式与单测，不保留 shim/开关。

## 4. 逐项方案

### 4.1 AutoresearchPanel：仅活动实验显示

- 渲染条件（App 侧）：`snapshot?.session` 存在且 `session.closedAt == null`，或 `snapshot?.controlMode === "on"`（模式已开启、等待 `init_experiment`）。
- 无实验 / 已关闭（`/autoresearch clear` 后 `closedAt` 非空）：不渲染面板，删除空态文案与「插入命令」。
- 活动时保留现有内容：头部（标题/状态/目标/刷新/折叠）、目标与统计、内联折线、最近运行、停止/继续/清空（含确认）。
- `controlMode === "on"` 且无 session：只显示头部状态「等待实验」，不再渲染空态 body。
- 触发/管理：`/autoresearch <目标>`、`/autoresearch off`、`/autoresearch clear [--keep-tree|--reset-tree]`；扩展命令已在斜杠菜单中（`source: "extension"`）。
- 删除 `AutoresearchPanel` 的 `onInsertComposer` prop；`App.insertComposerText` 若因此无调用则一并删除。
- snapshot 刷新逻辑不变（仍随会话切换 / 内核就绪 / 回合结束刷新，仅在 App 内存中保存，不渲染）。

### 4.2 GoalLoopBar：移除空态入口与创建表单，仅活动状态卡

- 移除：无 goal/loop 时的「目标」「循环」pill、内联 `goal-form`（目标/Token 预算/创建/取消）、`planModeEnabled` 提示、`onCreateGoal` / `onInsertComposer` / `planModeEnabled` props 及表单本地 state。
- 保留：`goal` 非空时 goal 卡片（目标、状态、tokens/用时、预算进度条、暂停/继续/放弃）；`loop` 非空时 loop 卡片（状态、上限、条件、暂停/结束）。`loop_updated` 传 `null` 后卡片自然消失（`parseLoopUpdatedFrame`）。
- 触发/控制：`/goal <目标>`、`/goal set <目标>`、`/goal show|pause|resume|drop|budget <N|off>`；`/loop <任务> [次数|时长] [--while|--until '<cmd>']`、`/loop off`。预算可在创建后 `/goal budget <N>` 调整（表单的「创建时带预算」不是 omp `/goal` 语法的一部分）。
- **关键兼容（必须实现）**：`/goal` 经 prompt 创建/替换时，omp 不会自动补 `goal.continuationModes` 的 `"rpc"`（`rpc-goal.ts:764` 要求包含 rpc 才会自动续跑；当前只有表单路径 `createGoal` 调 `ensureGoalRpcContinuation`）。
  - 在 `sendPromptTo`（覆盖 chat 与新建任务发送）发送前识别 `/goal` 创建/替换命令（`/goal <非子命令>` 或 `/goal set <目标>`；排除 `show|pause|resume|drop|budget`），调用现有 `ensureGoalRpcContinuation(ws)`；返回 `true`（写入了配置）时复用现有 1s 等待让 omp 配置 watcher 生效，再发送 prompt。
  - `ensureGoalRpcContinuation` 抛错（如 `goal.enabled=false` 或工作区覆盖）时 toast 错误、返回 `false` 保留输入，不发送无自动续跑的 `/goal`。
  - 注意声明顺序：`ensureGoalRpcContinuation` 目前定义在 `sendPromptTo` 之后（`src/App.tsx:2921`），需上移或用 ref 调用，避免 useCallback 依赖 TDZ。
  - 抽取纯函数（如 `src/lib/goalLoop.ts` 的 `isGoalCreateCommand(text)`）并补单测，覆盖 `set`/子命令/大小写/空白/多行。
- `/goal` 首轮 prompt 由内核返回并由 RPC prompt 流程自动提交（`rpc-mode.ts:2448-2470`），无需 OmpBuddy 再发。
- `createGoal` 回调删除；`goalOp` / `pauseLoop` / `stopLoop` 保留给活动卡片。

### 4.3 ContextQueueControls：移除模式行，保留队列 chips

- 删除：`Fast`、`Slow`、`长上下文`、`自动压缩`、`压缩` 5 个按钮及 `.composer-context-modes` 容器；`ContextQueueControls` 仅保留队列区（`queueItems` 非空时渲染）。
- 保留：队列 chip（插话/排队标签、followUp 提升、移除）；Composer 运行中的「排队」按钮（`follow_up` RPC）。
- 替代入口：

| 原按钮 | 替代入口 | 作用域 / 说明 |
|---|---|---|
| Fast | `/fast on\|off`（`/ultrafast`、`/fast ultra` 兼容） | 会话/模型级；不支持的模型由命令输出说明 |
| Slow | `/slow on\|off` | OpenAI/Google：会话 flex tier；Anthropic：写 `providers.anthropic.slowMode`（全局，与现有行为一致） |
| 长上下文 | 设置 → 上下文 → General → **Extended Context**（`extendedContext`）；临时覆盖 `/extended-context on\|off` | 全局默认 + 会话 override |
| 自动压缩 | 设置 → 上下文 → Compaction → **Auto-Compact**（`compaction.enabled`） | 全局设置；omp 配置热加载（约 200ms debounce + 500ms stat poll） |
| 压缩 | `/compact [mode] [focus]` | 会话；`/compact` 仍触发 `manual_compaction_start/end` 事件，现有 toast 保留 |

- 代码清理：
  - `Composer` 删除 `fastMode*` / `slowMode*` / `extendedContextEnabled` / `autoCompactionEnabled` / `compacting` props 与 `onToggle*` / `onCompact`。
  - `App` 删除 `toggleFastMode`、`toggleSlowMode`、`toggleAutoCompaction`、`toggleExtendedContext`、`compactContext` 回调；删除仅服务压缩按钮的 `compacting` state 与 `manualCompactionSeenRef`；保留 `auto_compaction_start/end`、`manual_compaction_start/end` 事件里的 toast 与 `refreshState`。
  - `src/lib/contextQueue.ts` 删除 `fastModeDisabledReason`、`slowModeDisabledReason`；保留 `parseQueueSnapshot` / `queueItems` / `queueContains` / `compactionEndMessage`。
  - `src/types.ts` 的 `KernelState` 删除不再有消费方的字段（`fastModeEnabled`、`fastModeActive`、`fastModeSupported`、`slowModeEnabled`、`slowModeSupported`、`slowModeScope`、`extendedContextEnabled`、`autoCompactionEnabled`、`isCompacting`）；`queuedMessages` / `queuedMessageCount` 保留。

### 4.4 Magic keywords：移除常驻行，插入入口移入 `+` 菜单「魔法词」

- 删除 `Composer` 的 `.composer-keywords` 行与 `MAGIC_KEYWORDS` 渲染；保留 `src/lib/magicKeywords.ts`（`MAGIC_KEYWORDS` + `insertMagicKeyword`）。
- `PlusMenu` 新增「魔法词」子菜单项（`sub === "magic"`）：列出 5 个关键词及说明（`title` + 描述行），点击后在输入框光标/选区处插入（沿用 `insertMagicKeyword` 补空格规则、`execCommand("insertText")` 保留原生撤销、失败回退 `onChange`）并关闭菜单。
  - 新增 prop `onInsertMagicKeyword: (word: string) => void`；Composer 与 NewTaskView 均传入（共享 helper `insertMagicKeywordAtCaret(el, value, word, onChange)` 放 `src/lib/magicKeywords.ts`，避免两处重复 DOM 逻辑）。
- 关键词能力仍由内核提供：用户也可直接输入独立小写词（`ultrathink` / `chillax` / `orchestrate` / `workflowz` / `jevify`）触发。
- 开关复用 omp 设置：设置 → 交互 → Magic Keywords（`magicKeywords.enabled` 全局 + `magicKeywords.<id>` 逐词），默认全开。
- `tests/composer-polish.test.cjs` 的 magic keyword 插入用例保留；新增 `insertMagicKeywordAtCaret` 空元素回退用例。

### 4.5 PiMascot 与免责声明：移除

- 删除 `src/components/PiMascot.tsx`；移除 `Composer.tsx`、`NewTaskView.tsx` 的 import 与 `<PiMascot />`。
- 移除 `ChatView.tsx` 的 `<div className="chat-disclaimer">…</div>` 与 `NewTaskView.tsx` 的 `<div className="new-task-disclaimer">…</div>`。
- 删除 `.home-mascot`、`.composer-wrap .home-mascot`、`.chat-disclaimer`（两处重复定义）、`.new-task-disclaimer` 样式。

### 4.6 斜杠命令反馈（精简的前置条件）

移除常驻按钮后，斜杠命令的输出与失败原因必须可见：

- `App` 的 `command_output` frame 处理（`src/App.tsx:1805`）：当前 `commandCaptureRef.current` 为空时直接丢弃。新增：无 capture 且 `text` 非空时 `pushToast("info", text, "命令")`。
  - 覆盖 `/fast`（不支持的模型返回 error 文本）、`/slow`、`/goal show|pause|resume|drop|budget`、`/loop off`、`/extended-context status` 等所有 builtin 输出。
  - `/autoresearch` 的 `ctx.ui.notify` 仍走 `extension_ui_request` notify → toast（现有）。
  - `/compact` 仍走 `manual_compaction_*` 事件 toast（现有）。
  - `prompt_result` 的 `status: "error"` 已有 toast（现有）。
- 多个 `command_output` frame 会逐条 toast；实机若出现刷屏，再在后续按回合合并（本次不预做）。

### 4.7 保留项（明确不改）

- ChatView 头部：标题、worktree badge、ModeToggle、Advisor badge（仅 `advisorEnabled` 时）、ChatSearch、会话信息、右侧面板。
- Composer 底栏：`PlusMenu`、`PermissionControl`、`ContextUsageControl`、模型 chip、排队/发送/停止。
- 上下文 UI：`SubagentDock`、`SubagentPanel`、`BackgroundTaskPanel`、`TodoPanel`、`TtsrEventCard`、`ReviewFindingsCard`、队列 chips、附件预览。

## 5. 精简前后布局

精简前（无活动状态时）：

```text
[chat-header]
[消息区 ...]
[TodoPanel（有数据时）]
[SubagentDock（有子代理时）]
[BackgroundTaskPanel（有后台任务时）]
[AutoresearchPanel  常驻：标题 + 无实验空态 + 插入命令]
[GoalLoopBar        常驻：目标 / 循环 pill（+ 创建表单）]
[Composer]
  ├─ ContextQueueControls 常驻：Fast / Slow / 长上下文 / 自动压缩 / 压缩
  ├─ 关键词行 常驻：ultrathink chillax orchestrate workflowz jevify
  ├─ textarea
  └─ bar：+ | 权限 | 上下文环 | 模型 | 发送
[免责声明]
```

精简后（无活动状态时）：

```text
[chat-header]
[消息区 ...]
[TodoPanel / 事件卡（仅存在时）]
[SubagentDock / BackgroundTaskPanel（仅存在时）]
[Composer]
  ├─ 队列 chips（仅排队时）
  ├─ textarea
  └─ bar：+ | 权限 | 上下文环 | 模型 | 发送
```

有活动状态时按需插入：`AutoresearchPanel`（实验进行中）、`GoalLoopBar`（goal/loop 卡片）。

## 6. 代码改动清单

| 文件 | 改动 |
|---|---|
| `src/App.tsx` | AutoresearchPanel / GoalLoopBar 条件渲染；删除 `createGoal`、`insertComposerText`（若无人用）、`toggleFastMode` / `toggleSlowMode` / `toggleAutoCompaction` / `toggleExtendedContext` / `compactContext`、`compacting` state、`manualCompactionSeenRef`；`sendPromptTo` 增加 `/goal` 创建前 `ensureGoalRpcContinuation`（含 1s 等待与失败中止）；`command_output` 无 capture 时 toast；Composer props 精简 |
| `src/components/AutoresearchPanel.tsx` | 删除空态/加载态 body 与「插入命令」；删除 `onInsertComposer`；`controlMode === "on"` 无 session 仅保留头部状态 |
| `src/components/GoalLoopBar.tsx` | 删除 idle pills、`goal-form`、`planModeEnabled` / `onCreateGoal` / `onInsertComposer` 及相关 state；仅保留 goal/loop 活动卡片 |
| `src/components/ContextQueueControls.tsx` | 删除模式/压缩行与 5 个回调 props；仅保留队列区 |
| `src/components/Composer.tsx` | 删除模式 props、关键词行、`MAGIC_KEYWORDS` 引用、`compacting`、`PiMascot`；`insertKeyword` 改为调用共享 `insertMagicKeywordAtCaret` 并传给 `PlusMenu` |
| `src/components/PlusMenu.tsx` | 新增「魔法词」子菜单与 `onInsertMagicKeyword` prop；列出 5 个关键词，点击插入并关闭 |
| `src/components/NewTaskView.tsx` | 移除 `PiMascot` 与 `new-task-disclaimer`；`PlusMenu` 传 `onInsertMagicKeyword` |
| `src/components/ChatView.tsx` | 移除 `chat-disclaimer` |
| `src/components/PiMascot.tsx` | 删除文件 |
| `src/lib/contextQueue.ts` | 删除 `fastModeDisabledReason` / `slowModeDisabledReason` |
| `src/lib/magicKeywords.ts` | 保留 `MAGIC_KEYWORDS` / `insertMagicKeyword`；新增 `insertMagicKeywordAtCaret(el, value, word, onChange)` 共享插入 helper |
| `src/lib/goalLoop.ts` | 新增 `isGoalCreateCommand(text)` 纯函数 |
| `src/types.ts` | 删除无消费方的 `KernelState` 模式/压缩字段 |
| `src/styles/app.css` | 删除 `.composer-keywords*`、`.magic-keyword-chip*`、`.ctx-mode-chip`、`.ctx-compact-btn`、`.composer-context-modes`、`.composer-context-row`、`.goal-loop-idle`、`.goal-loop-pill*`、`.goal-loop-hint`、`.goal-form*`、`.ar-empty*`、`.home-mascot`、`.composer-wrap .home-mascot`、`.chat-disclaimer`、`.new-task-disclaimer` 等死样式；新增 `.nt-submenu-magic` / `.nt-magic-row` / `.nt-magic-word` |
| `tests/context-queue.test.cjs` | 删除模式禁用原因用例；保留队列与压缩文案用例 |
| `tests/composer-polish.test.cjs` | 保留 magic keyword 插入用例；新增 `insertMagicKeywordAtCaret` 空元素回退用例 |
| `tests/goal-loop.test.cjs` | 新增 `isGoalCreateCommand` 用例（`/goal x`、`/goal set x`、`/goal pause`、`/goal budget 100`、`/goal` 空、大小写/前导空白、非 `/goal` 前缀如 `/goals`） |

## 7. 边界与风险

| 场景 | 行为 |
|---|---|
| `/goal <目标>` 且 `goal.continuationModes` 缺 `rpc` | `sendPromptTo` 先补齐配置并等待生效；失败 toast、保留输入、不发送 |
| `/goal` 在 goal 已激活/暂停时 | 内核拒绝并经 `command_output` toast 原文（如 `GOAL_ALREADY_ACTIVE`）；不破坏当前 goal |
| `/fast`、`/slow` 当前模型不支持 | 命令输出 toast 说明（此前为按钮禁用 + title） |
| `/slow` 在 Anthropic 模型 | 写全局 `providers.anthropic.slowMode`（与 P12 按钮一致，非本次回归） |
| 设置里改 `extendedContext` / `compaction.enabled` | omp 配置 watcher 热加载（约 0.7–1s）；新请求生效，无需重启内核；不刷新 UI 状态 |
| 旧会话曾用按钮设置 `set_auto_compaction` 会话级 override | 该会话内 override 仍优先于全局设置（omp 既有行为）；新会话跟随设置 |
| `/compact` 在回合运行中 | 内核拒绝或排队；输出 toast；`manual_compaction_*` 事件 toast 保留 |
| `/autoresearch` 启动后 | 回合结束 `refreshAutoresearch` 刷新 snapshot → 活动面板出现；`/autoresearch off` 仍显示面板（会话未关闭）；`/autoresearch clear --keep-tree` 关闭后隐藏 |
| 斜杠菜单 12 条上限 | 空 `/` 显示前 12 条；输入前缀过滤（`/go`、`/lo`、`/au`、`/fa`、`/sl`、`/co`、`/ex`）即可命中；不改现有菜单逻辑 |
| 队列消息 | 队列 chips、运行中「排队」按钮不变 |
| `+` 菜单「魔法词」 | 无输入时插入 `word `；词中插入两侧补空格；选区替换；Ctrl+Z 可撤销；点击后菜单关闭 |
| 无活动状态 | 输入区上方零常驻块；`GoalLoopBar` / `AutoresearchPanel` 均返回 `null` |

## 8. 验收标准

1. 新会话且无 goal/loop/autoresearch/排队时，输入区上方没有任何常驻辅助块；仅有 textarea + 底栏（`+`、权限、上下文环、模型、发送）；无 PiMascot、无免责声明。
2. 输入 `/` 可见并可执行 `/fast`、`/slow`、`/compact`、`/extended-context`、`/goal`、`/loop`、`/autoresearch`；输出/错误以 toast 显示。
3. 设置 → 上下文可切换 Extended Context（General）与 Auto-Compact（Compaction）；设置 → 交互可切换 Magic Keywords（全局 + 逐词）；保存后生效。
4. `+` 菜单含「魔法词」项，列出 5 个关键词与说明；点击在光标/选区处插入并关闭菜单，Ctrl+Z 可撤销（chat 与新建任务两处）。
5. `/goal <目标>` 自动补齐 `goal.continuationModes` 的 `rpc` 并创建目标，Goal 卡片出现；`/goal pause|resume|drop` 与卡片按钮均可用；完成/放弃后卡片消失。
6. `/loop <任务> 2` 出现 Loop 卡片；`/loop off` 或卡片结束按钮后消失。
7. `/autoresearch <目标>` 后活动面板出现；`/autoresearch clear --keep-tree` 关闭后隐藏；无实验时 DOM 无面板。
8. 提示词中直接输入 `ultrathink` 等关键词仍由内核生效；`magicKeywords.enabled=false` 后不注入。
9. 队列 chips、子代理 dock/面板、后台任务、Todo、TTSR、Review 卡片不受影响。
10. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 `OB_HOME` 实机截图验证前后布局。

## 9. 测试与实测计划

- 单测：`isGoalCreateCommand` 纯函数用例（`goal-loop.test.cjs`）；更新 `context-queue.test.cjs`（删模式禁用原因用例）；`composer-polish.test.cjs` 保留关键词插入并补 `insertMagicKeywordAtCaret` 回退用例。
- 实机（隔离 `OB_HOME` + mock 模型）：
  - 无活动状态截图确认输入区零额外块；
  - `/goal` 创建（含 `goal.continuationModes` 原为 `["interactive"]`）→ 卡片出现、`/goal pause|resume|drop`、卡片按钮；
  - `/loop 2 <prompt>` → 卡片出现、`/loop off` 消失；
  - `/fast`、`/slow`、`/compact`、`/extended-context on|off` 输出 toast 与状态变化；
  - 设置页切换 Extended Context / Auto-Compact / Magic Keywords 后生效；
  - `/autoresearch <目标>`（预置 DB）面板出现、清空后隐藏；
  - `+` 菜单「魔法词」插入（空输入/词中/选区/Ctrl+Z，chat 与新建任务）；无 PiMascot/免责声明截图；
  - 排队/子代理/Todo 等上下文 UI 回归。

## 10. 审核结论与修订（Gate 2）

用户确认：

1. 活动中的 Goal/Loop/Autoresearch 状态卡**保留**（仅活动时出现）。
2. `PiMascot` 与免责声明**移除**（chat 与新建任务两处）。
3. Magic keywords **移入 `+` 菜单**，新增「魔法词」子菜单项，保留光标/选区插入与撤销。

对照 omp 源码复核修订：

| 项 | 复核结论 | 修订 |
|---|---|---|
| `/goal` 解析 | `slashCommandName` 要求文本以 `/` 开头且命令名大小写敏感；`parseGoalSubcommand` 首 token 小写匹配 `set/show/pause/resume/drop/budget`，其余整串为 objective | `isGoalCreateCommand` 按同一规则判定：仅 `/goal <objective>` 与 `/goal set <objective>` 返回 true；`/goal` 空参、`/goal show\|pause\|resume\|drop\|budget` 返回 false |
| `/goal` 续跑 | `goal.continuationModes` 缺 `rpc` 时不自动续跑（`rpc-goal.ts:764`） | `sendPromptTo` 发送前补齐并等待 1s；失败 toast 中止发送 |
| 斜杠输出 | builtin 命令输出走 `command_output`，无 capture 时当前被丢弃 | 无 capture 时 `pushToast("info", text, "命令")` |
| 活动判定 | `AutoresearchSnapshot.session.closedAt` 为空且非 closed，或 `controlMode === "on"`；`loop_updated`/`goal_updated` 传 null 时清空 | 组件内早退 `return null`，App 无需新增条件渲染 |
| 魔法词插入 | 原 Composer `execCommand("insertText")` 逻辑可复用；NewTaskView 也有输入框与 PlusMenu | 抽 `insertMagicKeywordAtCaret` 共享，Composer 与 NewTaskView 各自传入 |

## 11. 实施与验证记录（Gate 3–5）

- 代码改动：`App.tsx`（条件/回调/事件清理、`/goal` 发送前 `ensureGoalRpcContinuation`、`command_output` toast）、`AutoresearchPanel`（活动判定早退、删空态）、`GoalLoopBar`（仅保留活动卡片）、`ContextQueueControls`（仅队列 chips）、`Composer`（删模式 props/关键词行/Mascot）、`PlusMenu`（「魔法词」子菜单）、`NewTaskView`（删 Mascot/免责声明、接入魔法词插入）、`ChatView`（删免责声明）、`lib/magicKeywords.ts`（`insertMagicKeywordAtCaret`）、`lib/goalLoop.ts`（`isGoalCreateCommand`）、`lib/contextQueue.ts` / `types.ts` / `app.css` 死代码清理、删除 `PiMascot.tsx`。
- 单测：`goal-loop.test.cjs` 新增 `isGoalCreateCommand` 18 例；`composer-polish.test.cjs` 新增 `insertMagicKeywordAtCaret` 空元素回退；`context-queue.test.cjs` 删除模式禁用原因用例；`npm test` 140 pass / 0 fail。
- 构建：`npm run typecheck`、`npm run build:debug`、`npm run build:prod` 通过。
- 实机（隔离 `OB_HOME` + mock OpenAI 兼容模型 + 预置 autoresearch DB）：
  - 新建任务/chat 视图无 `PiMascot`、无免责声明、无 Autoresearch 空态/Goal-Loop 入口/模式压缩行/关键词行；底栏保留 `+`、权限、上下文环、模型、发送；
  - `+` 菜单出现「魔法词」子菜单（5 词 + 说明）；在词中插入自动补空格、菜单关闭并保持焦点，Ctrl+Z 可撤销（chat 与新建任务）；
  - 斜杠菜单命中 `/goal`、`/loop`、`/autoresearch`、`/fast`、`/slow`、`/compact`、`/extended-context`；`/extended-context status`、`/fast on` 输出以 toast 显示；
  - `/goal ship it` 发送前自动写入 `goal.continuationModes: [interactive, rpc]`，Goal 卡片出现（目标/进行中/暂停/放弃），点击放弃后卡片消失；
  - `/loop 20 ping` 出现 Loop 卡片（循环运行中/剩余次数/暂停本轮/结束），点击结束后卡片消失；
  - 活动实验存在时 Autoresearch 面板出现（运行中/统计/停止/继续/清空），`/autoresearch clear --keep-tree` 关闭后隐藏；
  - omp 设置条目确认：`extendedContext`（context）、`compaction.enabled`（context）、`magicKeywords.enabled` + 逐词（interaction）均暴露。
- 复审修复：`.nt-magic-row` 与 `.nt-sub-row` 同优先级导致居中，改为 `.nt-sub-row.nt-magic-row` 后左对齐（截图复核）。
- 评审修复（ponytail-review）：Autoresearch 读取失败时即使无活动实验也保留错误面板与「重试」（实机 corrupt DB 验证）；`/compact` 的 `manual_compaction_end` 仅在 `aborted` 时 toast，成功/跳过/失败统一由 `command_output` 提示（实机 `/compact` 由 3 条降为 2 条）；修正 §10 表格 `\|` 转义。
- 布局修复：`.chat-composer-area` 定义 `--composer-max-width: 784px`，新增 `.chat-shell .chat-composer-area > * { width: 100%; max-width: var(--composer-max-width); margin-left/right: auto; }` 统一约束所有子块（dock/后台任务/状态卡/Composer），并为 `.autoresearch-panel` 显式加 `width: 100%; max-width: var(--composer-max-width); margin: 0 auto 8px`；实机宽/窄视口验证 Autoresearch 面板、Goal 卡片、Composer 三者左右边界与宽度完全一致（784px / 窄屏 656px）。
