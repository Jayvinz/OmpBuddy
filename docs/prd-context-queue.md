# OmpBuddy 上下文 / 队列小控制 接入需求文档（P12）

- 状态：已审核，已合并（`e1111c6`，见 `docs/feat-plan.md` P12）
- 范围：输入区（Composer）增加队列 chip（可移除/提升，运行中可排队发送）、手动压缩按钮与压缩状态、Fast/Slow/长上下文状态提示与切换、自动压缩开关；不支持项显示禁用原因；队列/状态来自 RPC `get_state` 与 `queue_update` 事件。
- 对齐：vendored omp 19.8.16
- omp 依据（`vendor/oh-my-pi/docs/rpc.md`）：
  - `get_state`：`queuedMessages: { steering: string[]; followUp: string[] }`、`queuedMessageCount`、`fastModeEnabled`、`fastModeActive`、`fastModeSupported`、`slowModeEnabled`、`slowModeSupported`、`slowModeScope`、`extendedContextEnabled`、`autoCompactionEnabled`、`isCompacting`
  - `queue_update` 事件：`{ type: "queue_update", steering: string[], followUp: string[] }`；`remove_queued_message { message, queue: "steering" | "followUp" }`（message 必须与队列文本完全一致）→ `{ removed: boolean }`；`promote_queued_message { message }` → `{ promoted: boolean }`
  - `follow_up` RPC 在运行中把消息加入 `followUp` 队列（`prompt` 的 `streamingBehavior` 也可排队，但 OmpBuddy 采用 `follow_up` 避免被移除的排队 prompt 触发 `prompt_result` 误结束当前回合）
  - `compact`（手动压缩，返回 `CompactionResult`，进度事件 `manual_compaction_start`/`manual_compaction_end`）、`set_auto_compaction { enabled }`
  - `set_fast_mode { enabled }`（`fastModeSupported` 为 false 时启用会被拒绝）、`set_slow_mode { enabled }`（`slowModeSupported` 为 false 时启用被拒绝，关闭幂等）
  - 长上下文：`/extended-context on|off` 内置 slash 命令（经 RPC `prompt` 执行，session 级 override；`get_state.extendedContextEnabled` 反映）
- 关联代码：新增 `src/components/ContextQueueControls.tsx`、`tests/context-queue.test.cjs`（纯函数解析/队列文本匹配/禁用原因）；修改 `src/types.ts`、`src/App.tsx`、`src/components/Composer.tsx`、`src/styles/app.css`

## 1. 状态与事件

- `KernelState`（`src/types.ts`）补充：`queuedMessageCount?`、`fastModeEnabled?`、`fastModeActive?`、`fastModeSupported?`、`slowModeEnabled?`、`slowModeSupported?`、`slowModeScope?: "global" | "session"`、`extendedContextEnabled?`、`autoCompactionEnabled?`、`isCompacting?`。
- App frame 处理：
  - `queue_update`：用 frame 的 `steering`/`followUp`（字符串数组）更新 `kernelState.queuedMessages`（同时更新 ref）；
  - `manual_compaction_start`：设置本地 `compacting=true` + info toast；`manual_compaction_end`：`compacting=false`，根据 `aborted`/`skipped`/`errorMessage` 给 info/success/error toast，刷新 state；
  - `auto_compaction_end`：刷新 state（并保留 start toast）。
- `get_state` 刷新会带回上述字段；`parseState` 直接透传。

## 2. 输入区 UI（`ContextQueueControls` 嵌入 Composer）

- 队列区（有队列项时显示在输入框上方）：
  - 每个 chip 显示来源标签（steering→「插话」，followUp→「排队」）与截断文本（title 完整文本）；
  - steering：仅「移除」按钮；
  - followUp：「提升」按钮（`promote_queued_message`）+「移除」按钮；
  - 文本严格使用队列快照原字符串（不 trim/不改写）传给 RPC；
  - 操作后依赖 `queue_update`/`refreshState` 更新；`removed:false`/`promoted:false` 时 warning toast 并刷新。
- 运行中排队：Composer 在 `running && value.trim() && onQueue` 时显示「排队」按钮（调用 `follow_up` RPC）；成功后清空输入；不重置当前回合计时/状态。
- 模式控制行（输入框下方或关键词行旁）：
  - `Fast` 按钮：active 样式按 `fastModeEnabled`；`!fastModeSupported && !fastModeEnabled` 时禁用并显示 `Fast（不支持）`，title「当前模型不支持 Fast 模式」；点击调用 `set_fast_mode` 后刷新 state；`fastModeActive && !fastModeEnabled` 时 title 提示 provider 强制激活。
  - `Slow` 按钮：active 按 `slowModeEnabled`；`!slowModeSupported && !slowModeEnabled` 时禁用并显示 `Slow（不支持）`，title「当前模型不支持 Slow 模式」；点击调用 `set_slow_mode` 后刷新 state。
  - `长上下文` 按钮：active 按 `extendedContextEnabled`；点击发送 `/extended-context on|off` 后刷新 state；内核未就绪时禁用（title「会话未就绪」）。
  - `自动压缩` 按钮：active 按 `autoCompactionEnabled !== false`；点击 `set_auto_compaction` 后刷新 state；内核未就绪时禁用。
  - `压缩` 按钮：`compacting` 时显示 spinner 并禁用；`running`/内核未就绪时禁用并 title 说明；点击 `compact`，期间显示「正在压缩上下文…」。
- 所有切换/操作失败用 toast 展示 RPC 错误；不支持的模型显示可见禁用原因（按钮文案+title）。

## 3. App 命令封装

- `queuePrompt(text)`：内核就绪后直接发 `{ type: "follow_up", message: text }`，成功后清空输入；失败 toast 且不打断当前回合。
- `removeQueued(queue, message)` / `promoteQueued(message)`：检查内核就绪，发对应 RPC；解析 `removed`/`promoted`；warning toast；`refreshState`。
- `toggleFastMode(enabled)` / `toggleSlowMode(enabled)` / `toggleAutoCompaction(enabled)`：发 RPC 并 `refreshState`；错误 toast。
- `toggleExtendedContext(enabled)`：发 `prompt` `/extended-context on|off`（不经 sendPromptTo，避免启动回合）；错误 toast；刷新 state。
- `compactContext()`：发 `compact`；本地 `compacting` 状态；错误 toast；结束刷新 state。
- Composer props 透传上述状态与回调；`kernelReady = kernelStatus === "ready" && !loadingSession`（与 P9 一致）。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| 队列文本重复 | 严格按文本匹配；RPC 决定移除/提升第一个匹配；失败/未匹配 toast 并刷新 |
| 队列为空 | 不渲染队列区；无额外高度 |
| 运行中点击排队 | 发 `follow_up` 排队，清空输入；不重置计时、不调用 finishTurn |
| 队列发送失败 | error toast；不结束当前 running 回合（已从 prompt streamingBehavior 改为 follow_up，避免 prompt_result 干扰） |
| 模型不支持 Fast/Slow | 按钮禁用并显示「不支持」+ title 原因；若当前已开启仍允许关闭 |
| `set_fast_mode`/`set_slow_mode`/`set_auto_compaction` 失败 | error toast；state 不变（刷新确认） |
| 压缩中/运行中 | 压缩按钮禁用；压缩中显示 spinner/文案 |
| 手动压缩被跳过/中止/失败 | 依 `manual_compaction_end` 的 `skipped`/`aborted`/`errorMessage` toast；刷新 state |
| 内核未就绪 | 控制按钮禁用并 title「会话未就绪」；队列操作不发送 |
| 长上下文命令失败 | error toast；state 不变 |

## 5. 验收标准

1. 运行中排队后 `queue_update`/队列 chip 显示；移除/提升后队列快照同步；队列文本与 `remove_queued_message` 完全一致。
2. 手动压缩按钮触发 `compact`，压缩状态显示与结束结果 toast 正确。
3. Fast/Slow 在不支持模型上显示禁用原因；长上下文与自动压缩可切换并反映 `get_state` 状态；长上下文切换实际改变 `extendedContextEnabled`。
4. 现有 Composer/关键词/附件/发送/停止行为不回归。
5. 单测覆盖队列/禁用原因纯逻辑；`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 OB_HOME 实机验证并截图。

## 6. 实测计划

- 单测 `tests/context-queue.test.cjs`（队列项解析/匹配/禁用原因/压缩状态文案等纯函数）。
- 实机：隔离 OB_HOME + mock 模型（含 `loop-slow` 延迟 6s 触发运行中）：
  - 发送 `loop-slow` 开始长回合；输入 `queued follow up` 点击「排队」→ 出现 followUp chip；点击提升/移除验证 `queue_update` 与队列状态同步（实测移除后内核仍 streaming/running）；
  - 点击长上下文/自动压缩切换，读取 `get_state` 验证 `extendedContextEnabled`/`autoCompactionEnabled` 变化；Fast/Slow 在 mock 模型显示不支持禁用原因；
  - 点击压缩（无内容/已有内容）观察 toast/状态与 `manual_compaction_end`；截图确认视觉。
