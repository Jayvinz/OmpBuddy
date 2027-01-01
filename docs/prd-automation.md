# OmpBuddy 自动化（定时任务）功能 需求文档

- 状态：已实现并实机验证（`docs/feat-plan.md` P14）
- 日期：2026-12-31
- 范围：应用级定时自动化——单次 / 间隔 / 5 字段 cron（每天/每周预设 + 时区）；两种动作（发起对话：每次新建会话或复用同一会话、可选模型；执行 shell 命令）；有效期、预检命令、错过运行宽限与启动补偿；新建/模板/编辑/暂停/恢复/立即运行/停止/删除；任务列表与全局运行记录（搜索/筛选/输出/耗时/token 用量/打开会话/再次运行）；运行中等待审批；系统通知；启动收敛与中断恢复
- 非目标（后续候选）：事件触发（MCP/webhook/IM）、Code Mode 脚本动作、每次运行新建 worktree、多主机/SSH、云端执行、CLI、agent 工具/对话创建、每个自动化独立审批模式、托盘常驻/开机自启
- 关联现有代码：`electron/main.ts`、`electron/omp/kernel.ts`、`electron/sessions.ts`、`electron/store.ts`、`electron/preload.ts`、`src/App.tsx`、`src/types.ts`、`src/bridge.ts`、`src/components/Sidebar.tsx`、`src/components/ExtensionDialog.tsx`、`src/styles/app.css`
- 关联新增（计划）：`electron/automations/`（`schedule.ts`、`store.ts`、`runner.ts`、`service.ts`、`index.ts`）、`src/lib/automations.ts`、`src/lib/uiRequest.ts`、`src/components/AutomationsView.tsx`、`src/components/AutomationDialog.tsx`、`tests/automations.test.cjs`
- 调研对象：WorkBuddy（腾讯，闭源桌面端文档）、OpenCode Desktop（开源，`anomalyco/opencode` v2.4.x）、Orca（开源，`stablyai/orca`，本机安装版 + CLI + 源码）

---

## 1. 调研摘要

### 1.1 三家实现对比

| 维度 | WorkBuddy（定时任务/自动化） | OpenCode Desktop（Automations） | Orca（Automations） | OmpBuddy 本期取舍 |
|---|---|---|---|---|
| 入口 | 左侧导航「定时任务」；两个标签页：定时任务 / 运行记录 | 侧边栏、标题栏、Home 的 Automations 视图；按 Active / Paused / Done 分组 | 桌面 Automations 页面（跨主机表格 + 详情 + Runs）；CLI `orca automations *` | 侧边栏「自动化」入口 → 全宽 `AutomationsView`（列表 + 运行记录） |
| 任务模型 | 名称、提示词、模型/专家/技能/连接器、工作空间、权限（默认/完全访问）、重复规则、时间、有效期、推送 | `Automation.Info`：id、name、projectID、sessionID、directory、trigger、tz、action、status、nextDueAt、runCount、lastRunAt、lastOutcome、lastOutput、timeout、state | `Automation`：name、prompt、precheck、agentId、workspaceMode（existing/new_per_run）、workspaceId、reuseSession、timezone、rrule、dtstart、enabled、nextRunAt、lastRunAt、missedRunPolicy、missedRunGraceMinutes 等 | 名称、动作（prompt/shell）、工作区、调度（once/interval/cron）+ 时区、预检、有效期、错过宽限、状态 active/paused/done、nextRunAt/lastRunAt/lastOutcome、reuse 会话 id |
| 触发类型 | 间隔、单次、每天、每周、每双周、每月、每年（周可多选星期、月可多选日期） | `at`（一次）、`every`（时长间隔）、`cron`、`event`（MCP 事件） | 预设 hourly/daily/weekdays/weekly、5 字段 cron、RRULE（HOURLY/DAILY/WEEKLY + BYDAY/BYHOUR/BYMINUTE）；bot 事件与一次性 wait | `once`（时间戳）、`interval`（每 N 分钟，≥5）、`cron`（5 字段，IANA 时区，默认系统时区）；UI 预设：单次/间隔/每天/每周/自定义 cron + 时区选择 |
| 动作类型 | 发起一次完整任务（提示词 + 模型/技能/连接器） | `prompt`（发到会话或子代理会话）、`code`（Code Mode JS，32KB 输出上限）、`shell`（固定命令，创建时授权一次） | 启动 agent（chat/terminal 表面）执行 prompt | `prompt`（每次新建会话 / 复用同一会话；可选模型）与 `shell`（在工作区执行固定命令，捕获 stdout/stderr/退出码） |
| 运行目标 | 本地工作空间 / 项目 / 云端沙箱 | 会话所属 project + directory；prompt 可定向已有会话或 `{subagent, model}` 每次新建子会话 | 每次新建 worktree（`--repo`）或已有 worktree（`--workspace`）；可选 `--reuse-session` | 指定工作区；prompt 动作默认每次新建独立 omp 会话，可选复用同一会话（跨运行保留上下文） |
| 调度器 | 本地客户端内执行；需电脑开机、客户端运行 | 核心进程内 tick；SQLite `LeaderLease` 选一个调度者；`automations:false` 可按目录关闭 | `AutomationService` 定时 tick + 每自动化串行 lane + 合并 keyed runner；启动补偿 | Electron 主进程 `AutomationService`，30s tick，全局串行队列（一次只跑 1 个 run） |
| 错过运行 | 离线导致错过会在运行记录里提示失败/错过；云端任务不受影响 | 过期槽位跳过（`expired`）；`late` 阈值 1 分钟；`DisabledError` 时 1 小时后重试 | `run_once_within_grace`：宽限内启动补偿跑一次，超宽限记 `skipped_missed`；启动时 `restartCatchUpDecision` 分 launch/due/strand/settled | 可配置宽限（默认 60 分钟）：宽限内补跑一次，超出记 `skipped`（错过执行时间）并推进下次；启动时对遗留 running 记 `failed`（应用退出中断） |
| 重复/并发 | 运行中不能再次触发；暂停不打断当前运行；编辑对下一轮生效 | 每个自动化只占自己一个槽位；Run now 不消耗槽位；暂停不中断在飞运行 | 每自动化 lane；同刻到期按 list 顺序；重复槽位折叠（occurrenceCount）或排队 | 每自动化同时最多 1 个 run，重复到期记 `skipped`（上一次运行尚未结束）；全局 FIFO 串行 |
| 重试 | 模型排队失败自动重新排队，多次失败才标记失败 | 失败退避，不在每次 tick 重试 | 启动失败退避 2m/5m/15m/30m，最多 5 次尝试 | 不自动重试；失败记录可见，用户可「立即运行」/运行记录里「再次运行」 |
| 超时 | 有最大执行时长与系统并发控制 | `timeout`（仅 code/shell 可设） | precheck 默认 60s 超时 | run 固定 30 分钟超时（prompt：abort + 释放内核；shell：杀进程树 → failed）；预检超时默认 60s 可配 |
| 权限/审批 | 任务级「默认权限 / 完全访问权限」；默认权限会停在等待确认；推荐完全访问 | shell/code 创建时一次性授权（`unattended:true`），运行不再问；prompt 走会话权限 | agent 自身审批；run 记录 `waitingOn: permission/question`、`skipped_needs_interactive_auth` | 继承 OmpBuddy 全局审批模式（`--approval-mode`）；运行中收到 `extension_ui_request` 进入 `waiting` 并在自动化页展示审批卡；不自动批准任何工具 |
| 运行记录 | 运行记录页（名称/状态/时间/耗时/类型），可按状态/类型/任务筛选；失败原因与建议；可归档/删除 | 详情页 run 历史、lastOutput、lastOutcome（fired/late/skipped/disabled/failed/expired）、runCount | `AutomationRun`：状态机（pending/dispatching/dispatched/completed/skipped_precheck/skipped_missed/skipped_unavailable/skipped_needs_interactive_auth/dispatch_failed）、trigger（scheduled/manual/event）、usage、output 快照、错误码、保留上限 100/自动化（skip 最多 10 条） | `AutomationRun`：pending/running/waiting/completed/failed/skipped/aborted；trigger scheduled/manual；错误、输出（≤4000 字符）、token 用量、预检结果、会话引用；保留 100/自动化（活跃 run 不淘汰）；任务页 + 全局「运行记录」页（搜索/筛选） |
| 结果查看 | 任务运行页 = 会话，可继续追问；运行中输入禁用 | 列表显示下次运行、目标会话；Run now 立即触发 | Runs 详情、输出、Rerun（保留原 scheduledFor 语义） | 运行记录可展开输出、打开对应会话（切到 ChatView 继续追问）；「立即运行」不改变计划 |
| 通知 | 桌面通知（产物）、App 推送、企业微信推送 | 桌面 UI 状态 | 桌面通知/Inbox | 系统通知（窗口未聚焦时：完成/失败/等待确认）+ 应用内 toast + 侧边栏等待徽标 |
| 创建方式 | 手动新建、从对话新建、从模板新建 | agent 工具 `automation.create/...` + `/automation` 斜杠命令（可对话创建） | CLI `orca automations create`（agent 可调用）+ 桌面编辑器 | 手动新建（含内置模板快速填充）/编辑弹窗（本期不做对话创建/agent 工具） |
| 存储 | 本地客户端保存任务配置与运行记录 | SQLite `automation` 表（next_due_at 部分索引）+ 迁移 | 主进程 store（整包序列化，运行记录上限 100/自动化，防 28.5MB 阻塞） | `<profile>/automations.json`（定义 + 运行记录，原子写，损坏保留 `.corrupt-*`，保留 100 条/自动化） |
| 运行前提 | 本地任务需电脑开机且客户端运行（云端任务除外） | 桌面/服务运行；后台保活可配置 | Orca 运行（桌面或 headless server） | 应用运行期间（Windows 关窗即退出，见 §2.4）；关机期间错过的计划由宽限/跳过处理 |

### 1.2 调研来源

- WorkBuddy：`https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Automation-Guide`、`https://www.workbuddy.ai/docs/zh/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Automation`。
- OpenCode Desktop：`https://opencode.ai/changelog/v2.4.0`、`https://opencode.ai/changelog/v2.4.3`；源码 `anomalyco/opencode`（`dev` 分支）`packages/schema/src/automation.ts`、`packages/core/src/automation.ts`、`packages/core/src/automation/{lifecycle,event,shell,code,author,sql}.ts`、`packages/core/src/database/migration/20261116043204_automation.ts`、`packages/desktop/features/automations/src/{list,format}.rs`、`packages/core/src/tool/plugin/automation.ts`、`packages/core/src/plugin/command/automation.txt`。另有社区插件 `opencode-scheduled` / `opencode-scheduled-tasks` / `opencode-schedule-center`，说明桌面端定时任务需求真实存在。
- Orca：`https://orca.dev/docs/cli/automations`；本机 CLI `orca automations create --help` 与 `orca skills get orca-cli --reference automations`；源码 `stablyai/orca`（`main` 分支）`src/shared/automations/automation-definition.ts`、`src/shared/automations/history/automation-run.ts`、`src/shared/automations/history/automation-run-retention.ts`、`src/shared/automations/scheduling/automation-schedule-{parsing,occurrences,spread}.ts`、`src/shared/automations/scheduling/automation-start-retry.ts`、`src/main/automations/automation-service.ts`、`src/main/automations/automation-due-runs.ts`、`src/main/automations/dispatch/automation-restart-catch-up.ts`、`src/main/automations/dispatch/precheck-runner.ts`、`src/cli/specs/automations.ts`。
- 本机 omp 契约：`vendor/oh-my-pi/docs/rpc.md`、`vendor/oh-my-pi/docs/approval-mode.md`、`vendor/oh-my-pi/packages/coding-agent/src/modes/rpc/wire/frames.ts`、`vendor/oh-my-pi/packages/coding-agent/src/session/scheduled-prompts.ts`、`vendor/oh-my-pi/packages/coding-agent/src/slash-commands/builtin-session.ts`。

### 1.3 结论（借鉴与取舍）

**借鉴**：

- WorkBuddy：侧边栏单入口；运行即普通会话、可打开继续追问；暂停不打断当前运行；立即运行不改计划、暂停态也可立即运行；任务级提示词写全上下文；审批模式风险提示；运行记录失败原因可见；单次任务完成后进入结束态。
- Orca：调度以 cron/间隔/单次规范化存储 + 人类可读标签；错过运行宽限内只补一次、超宽限记 `skipped`；启动时对中断 run 收敛；运行记录保留上限；每个自动化串行、全局合并调度；「Run now」与计划解耦。
- OpenCode：`status: active | paused | done` 三态；`nextDueAt` 持久化；单次 `at`、间隔 `every`、`cron` 三类定时触发器；运行结果 `lastOutcome`；超时后 abort 并记 failed；每自动化同一时刻只跑一个；桌面端列表按状态分组、展示下次运行与最近结果。

**不借鉴（本期）**：云端沙箱、IM/连接器推送、MCP 事件触发、Code Mode 脚本动作（OpenCode `code` 耦合其运行时）、模板市场、多主机/SSH、bot/watch-pr、对话式创建（agent 工具）、CLI、每运行新建 worktree。

---

## 2. 本项目现状与可复用基础

### 2.1 架构约束

- Electron 37 主进程 + React 渲染层；每工作区一个交互内核 `OmpKernel`（`electron/omp/kernel.ts`，`bun <cli> --mode rpc-ui [--approval-mode <mode>]`，cwd = 工作区）。
- 内核环境严格隔离：`PI_CONFIG_ROOT=<profile>/omp`、`PI_CODING_AGENT_DIR=<profile>/omp/agent`，过滤宿主 `OB_*`/`PI_*`/`OMP_*`（`buildKernelEnv`）。
- 渲染层通过 `window.ompbuddy`（`electron/preload.ts`）→ `ipcRenderer.invoke("ompbuddy:*")` → `electron/main.ts` 的 `ipcMain.handle` 交互，返回 `IpcResult<T>`，`src/bridge.ts` 的 `unwrap()` 抛错。
- 会话是 omp JSONL 文件（`<profile>/omp/agent/sessions/**/*.jsonl`），`electron/sessions.ts` 扫描为 `SessionInfo[]` 显示在侧边栏；`session-status.json`（`SessionStatusStore`）记录 `working/completed/failed/pending/planning`。
- 设置存 `<profile>/settings.json`（`SettingsStore`，`normalizeSettings` 手写校验 + 原子写 + `.bak` 回退）；审批模式 `settings.approvalMode` 为 `yolo | write | always-ask | always-ask-cached`，启动时同步到 omp `tools.approvalMode`，并作为 `--approval-mode` 传给内核。
- 渲染层状态机在 `src/App.tsx`（`view: "chat" | "skills"`，`CapabilitiesView` 为全宽视图，`openSession(session)` 打开会话，`openSettings(section)` 打开设置页）。

### 2.2 omp RPC 契约（自动化运行依赖）

来自 `vendor/oh-my-pi/docs/rpc.md` 与 `wire/frames.ts`：

| 能力 | 帧 / 命令 | 关键语义 |
|---|---|---|
| 新建会话 | `{ type: "new_session", sessionId?: string }` | `sessionId` 为小写 UUID，且不得与已保存/运行中的会话重复；否则失败且当前会话不变 |
| 命名会话 | `{ type: "set_session_name", name: string }` | RPC 模式下自动标题生成关闭，需显式设置 |
| 选模型 | `{ type: "set_model", provider, modelId, thinkingLevel?, role? }` | 不设置则用会话默认模型（omp `modelRoles.default`） |
| 发送提示词 | `{ id?, type: "prompt", message, images?, streamingBehavior? }` | 响应是「已受理」；`data.agentInvoked: false` 表示本地完成（无 `prompt_result`）；否则后续必有同 `id` 的 `prompt_result` |
| 提示词结果 | `{ type: "prompt_result", id?, agentInvoked, status: "completed"\|"aborted"\|"error", error?, sessionSettled }` | `error: { message, provider?, model?, httpStatus?, retryable, code? }`；`sessionSettled: false` 时后续会有 `session_settled` |
| 会话静默 | `{ type: "session_settled" }` | 无运行、无排队、无后台任务可再唤醒会话 |
| 状态 | `{ type: "get_state" }` | 含 `sessionFile`、`sessionId`、`model`、`isSettled` 等 |
| 消息 | `{ type: "get_messages" }` | 读取会话消息（用于提取最后 assistant 文本作为运行输出） |
| 中止 | `{ type: "abort" }` | 中止当前运行，`prompt_result.status: "aborted"` |
| UI 请求 | `{ type: "extension_ui_request", id, method, ... }` | `select/confirm/input/editor/ask/form`；工具审批为 `select` 且带 `approval: true`、`toolCallId`、`options`（如 Approve Once/Deny）；`notify/cancel` 为展示/撤销 |
| UI 响应 | `{ type: "extension_ui_response", id, value\|confirmed\|cancelled\|answers\|data }` | 通过 `OmpKernel.respondUi()` 发送 |
| 命令输出 | `{ type: "command_output", text }` | 斜杠命令/扩展命令的文本输出 |

**重要发现**：omp 自带 `/schedule`（`packages/coding-agent/src/session/scheduled-prompts.ts`，持久化在会话文件 `scheduled_prompts` 自定义条目）但**仅 interactive-mode 启动调度器**（`interactive-mode.ts#runScheduledPrompts`）；RPC 模式下 `AgentSession.scheduledPrompts` 明确为「inert until a host calls start()」，且 `/schedule` 只有 TUI handler（`slash-commands/builtin-session.ts#handleScheduleTui`）。因此 OmpBuddy 不能复用 `/schedule`，必须由主进程自行调度（与 WorkBuddy/OpenCode/Orca 的本地调度器一致）。

### 2.3 审批模式与无人值守

`vendor/oh-my-pi/docs/approval-mode.md`：

| 模式 | 自动允许 | 需要确认 |
|---|---|---|
| `always-ask` | read | write、exec |
| `always-ask-cached` | 已授权读/文件 | 其余 read、write、exec |
| `write`（OmpBuddy 默认） | read、write | exec（bash、eval、browser、task、MCP 等） |
| `yolo` | read、write、exec | 无 |

RPC 模式下确认请求就是 `extension_ui_request`（`method: "select"` + `approval: true`），无人应答时会一直挂起。自动化无人值守运行时必须显式处理：展示审批请求等待用户点击，或在超时后中止并记失败。

### 2.4 应用生命周期

`electron/main.ts`：`window-all-closed` 在 Windows 上执行 `killAllKernelsSync()` 后 `app.quit()`；`before-quit` 同样清理。**自动化只在 OmpBuddy 运行期间触发**；关机/退出期间错过的计划由「错过宽限 + 启动补偿」处理（与 WorkBuddy 本地任务、Orca 桌面端一致）。

---

## 3. 需求范围

### 3.1 本期范围（对齐竞品的完整功能集）

1. **任务管理**：侧边栏「自动化」入口与 `AutomationsView`（「任务」/「运行记录」两个标签页）；任务卡片展示名称、状态徽章、启停开关、调度标签（含时区）、动作类型、工作区、模型、下次/上次运行、有效期；支持搜索（名称/提示词/命令/工作区）、状态筛选（全部/启用/已暂停/已完成）、立即运行、编辑、删除（确认）、展开单任务运行记录。
2. **新建/编辑弹窗**：内置模板（每日简报/每周周报/待办整理/代码巡检）快速填充；名称、动作类型（发起对话 / 执行命令）、提示词或命令、工作区、模型（对话动作可选，默认跟随 omp 默认模型）、会话模式（每次新建 / 复用同一会话）、调度（单次/间隔/每天/每周/自定义 cron）、时区（IANA，默认系统时区）、有效期（可选结束时间）、预检命令（可选，仅定时运行前执行，默认 60s 超时）、错过宽限（默认 60 分钟）、启用开关；字段级校验错误 + 中文提示。
3. **调度服务（主进程）**：30s tick、due 认领、宽限补跑/跳过、有效期过期、全局串行队列、单次任务结束态、暂停/恢复（不打断运行）、立即运行（不改计划，暂停态可用，跳过预检）、停止（abort）、删除（先停止并清理）、启动收敛（遗留非终态 run → failed）、变更事件推送。
4. **运行执行器**：
   - `prompt` 动作：按需创建独立 `OmpKernel`（与交互内核分离）→ 新建或切换会话（指定 UUID）→ 命名 → 可选 `set_model` → `prompt` → 等待 `prompt_result`/`session_settled` → 提取输出与 token 用量 → 释放内核；处理 `extension_ui_request`（进入 `waiting`，用户在自动化页确认后继续）、取消、30 分钟超时、内核退出、应用退出中断；复用会话模式下跨运行保留同一会话并持久化 `sessionId`。
   - `shell` 动作：在工作区通过系统 shell 执行命令（不经内核），捕获 stdout/stderr 尾部（≤4000 字符）、退出码、耗时；超时/取消杀进程树。
   - 预检：定时运行前执行（exit 0 继续；非 0/超时/失败 → run `skipped` 并记录预检结果）；「立即运行」跳过预检。
5. **运行记录**：单任务与全局运行记录（倒序）、状态/耗时/token 用量/预检结果/错误原因/输出（≤4000 字符）、打开运行会话（切到 ChatView 继续追问）、失败/跳过/中止记录「再次运行」；每自动化保留 100 条（活跃不淘汰）。
6. **通知与提醒**：窗口未聚焦时系统通知（完成/失败/等待确认，点击聚焦窗口）；应用内 toast（等待确认）；侧边栏「自动化」导航项等待确认数量徽标。
7. **持久化**：`<profile>/automations.json`（定义 + 运行记录；原子写；损坏保留 `.corrupt-*` 并从空配置恢复 + 警告；规范化校验；保留上限）。
8. **IPC/preload/bridge/类型**：快照、保存、删除、启停、立即运行、取消、UI 响应、变更事件。
9. **安全**：继承全局审批模式（不自动批准工具）；工作区/路径/长度/枚举校验；自动化内核独立于交互内核，不进入 `ompbuddy:frame`。
10. **测试**：调度/存储/校验单测 + 隔离 `OB_HOME` + mock 模型实机验证（含审批、补跑、跳过、中断恢复、shell 动作、复用会话）。

### 3.2 非目标（明确不做）

- 不提供事件触发（MCP/webhook/IM）、Code Mode 脚本动作、云端执行。
- 不做「从对话创建」/agent 工具/CLI；不做模板市场（仅内置 4 个本地模板）。
- 不做托盘常驻/开机自启；不改变「关窗即退出」。
- 不改交互内核 `kernels` 映射与 `ompbuddy:frame` 转发路径（自动化内核独立，帧不进入渲染层通用帧流）。
- 不做每自动化独立审批模式；不自动批准工具。
- 不做每运行新建 worktree；不做多主机/SSH；不做导入/导出。
- 不改 `settings.json` schema（自动化数据独立文件）。

---

## 4. 数据模型与持久化

### 4.1 类型

```ts
export type AutomationSchedule =
  | { kind: "once"; at: number }                                  // epoch ms，单次
  | { kind: "interval"; everyMinutes: number; anchorAt: number }  // 5..10080，anchorAt = 创建时刻
  | { kind: "cron"; expression: string };                         // 5 字段：分 时 日 月 周（按 timezone 解释）

export type AutomationAction =
  | { kind: "prompt"; prompt: string; sessionMode: "new" | "reuse"; model?: string }
  | { kind: "shell"; command: string };

export type AutomationPrecheck = { command: string; timeoutSeconds: number }; // 1..600，默认 60

export type AutomationStatus = "active" | "paused" | "done";
export type AutomationOutcome = "completed" | "failed" | "skipped" | "aborted";

export interface Automation {
  id: string;                    // crypto.randomUUID()
  name: string;                  // 1..100 字符
  action: AutomationAction;
  workspace: string;             // 绝对路径，保存时目录必须存在
  schedule: AutomationSchedule;
  timezone: string;              // IANA 时区；默认系统时区；用于 cron 解释与展示
  precheck?: AutomationPrecheck;
  missedGraceMinutes: number;    // 0..1440，默认 60；0 = 不补跑
  expiresAt?: number;            // 有效期结束（epoch ms），过期后置 done
  status: AutomationStatus;
  nextRunAt: number | null;      // status=done 时为 null
  lastRunAt?: number;
  lastOutcome?: AutomationOutcome;
  sessionId?: string;            // prompt 动作 sessionMode=reuse 时跨运行复用的会话 id
  createdAt: number;
  updatedAt: number;
}

export type AutomationRunStatus =
  | "pending"    // 已认领/入队，等待启动内核与会话
  | "running"    // prompt 已受理 / 命令执行中
  | "waiting"    // 等待用户确认（extension_ui_request）
  | "completed"
  | "failed"
  | "skipped"    // 错过宽限、上次未结束、预检未通过、过期
  | "aborted";

export interface AutomationRunUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
}

export interface AutomationPrecheckResult {
  command: string;
  exitCode: number | null;
  durationMs: number;
  timedOut: boolean;
  output?: string;               // stdout+stderr 尾部，≤1000 字符
  error?: string;
}

export interface AutomationRun {
  id: string;                    // crypto.randomUUID()
  automationId: string;
  trigger: "scheduled" | "manual";
  scheduledFor: number;          // 计划时刻；manual = 触发时刻
  status: AutomationRunStatus;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  sessionId?: string;
  sessionFile?: string;
  error?: string;                // 失败/跳过原因（中文前缀 + 原始信息）
  output?: string;               // 最后 assistant 文本或命令输出，≤4000 字符
  usage?: AutomationRunUsage;    // prompt 动作：本次运行 assistant 消息 usage 合计
  precheck?: AutomationPrecheckResult;
}
```

- `AutomationDraft`（渲染层 → 主进程保存入参）：`{ id?: string; name; action; workspace; schedule; timezone?; precheck?: { command: string; timeoutSeconds?: number } | null; missedGraceMinutes?: number; expiresAt?: number | null; status?: "active" | "paused" }`。主进程只接受这些字段：`id` 由主进程生成（更新时校验存在），`status` 只允许 `active | paused`（`done` 仅由系统在单次任务认领/错过/过期时产生），`timezone` 缺省取系统时区，`nextRunAt/lastRunAt/lastOutcome/sessionId/createdAt/updatedAt` 由主进程计算；渲染层多传的任何字段一律忽略。
- `AutomationPendingUi`（快照内）：`{ runId: string; automationId: string; workspace: string; frame: Record<string, unknown> }`（原始 `extension_ui_request` 帧，渲染层用 `parseUiRequest` 解析）。
- 渲染层 `src/types.ts` 与主进程类型手工保持同步（沿用现有约定）。

### 4.2 存储文件

`<profile>/automations.json`：

```json
{
  "version": 1,
  "automations": [ /* Automation[] */ ],
  "runs": [ /* AutomationRun[] */ ]
}
```

- 位置由 `APP_PATHS.userDataDir` 决定（debug/prod/OB_HOME 自动隔离）；加入 `docs/configuration.md` 目录表。
- 写入：进程内串行队列（Promise 链）→ 写唯一临时文件 → rename（失败直接覆盖并删临时文件）；`fsync` 与 `settings.json` 一致（尽力而为）。
- 读取：`normalizeAutomationsFile` 手写校验：丢弃非法条目、裁剪字段长度、枚举回落、`runs` 中未知 `automationId` 丢弃、非终态 run 在启动时统一收敛（见 §5.1）。主文件无法解析时重命名为 `automations.json.corrupt-<timestamp>`，以空数据启动，并把警告文本放进快照 `recoveryWarning`，在自动化页顶部提示（参照 settings 的 `settingsRecoveryWarning` 模式）。
- 保留策略：每个自动化保留最近 **100** 条运行记录（终态），非终态（pending/running/waiting）一律保留；按 `createdAt` 倒序淘汰；保存时统一裁剪；`automationId` 不存在的孤立 run 丢弃。
- 删除自动化：连同其全部运行记录一起删除；**不删除会话文件**（用户可在会话列表/聊天中继续查看历史）。
- 迁移：`version: 1`，未来不兼容变更时在读取层处理；当前无历史数据。

### 4.3 调度计算（纯函数，`electron/automations/schedule.ts`）

- **cron 解析**：5 字段（分 0-59、时 0-23、日 1-31、月 1-12、周 0-7 且 0/7 均为周日）；支持 `*`、`n`、`a-b`、`a,b,c`、`*/n`、`a-b/n`；拒绝空字段、越界、范围倒置、步长 ≤0、字段数 ≠5、长度 >200 字节。日与周同时受限时采用标准 Vixie cron 的 OR 语义。
- **时区**：`timezone` 为 IANA 名称（`Intl.DateTimeFormat` 校验；非法则回退/拒绝）；缺省取 `Intl.DateTimeFormat().resolvedOptions().timeZone`（无则 `UTC`）。`cron` 按该时区墙钟解释；`once`/`interval` 存 epoch ms，不受时区影响。
- **`nextOccurrenceAfter(schedule, after, timezone)`**（严格大于 `after`）：
  - `once`：`at`（仅当 `at > after`，否则 null）；
  - `interval`：`anchorAt + k * everyMinutes * 60000`（`k ≥ 1`），取严格大于 `after` 的最小值；`after < anchorAt` 时返回 `anchorAt + period`（首次运行 = `createdAt + everyMinutes`）；
  - `cron`：取 `after` 在 `timezone` 下的墙钟日期，从下一分钟起按天扫描匹配日（日/周 OR 语义）、再扫匹配的时/分；用 `Intl.DateTimeFormat` 取墙钟 → 反推 UTC（`zonedWallTimeToUtc`，校验往返一致），最多扫描 **9 年**（覆盖 2 月 29 日跨世纪 8 年间隔），找不到返回 null（保存时校验为「永不触发」拒绝）。
  - DST：春季不存在的墙钟时刻（往返校验失败）当天跳过、不补触发；秋季重复的小时只取严格大于 `after` 的最早 UTC 时刻，不会重复触发。
- **保存时校验**：`once.at` 必须 > 当前时间（更新已有单次任务时，若仅改名称/提示词而 `at` 未变且已过，允许保存）；`interval.everyMinutes` 为 5..10080 整数；`cron` 必须可解析且 9 年内有匹配；`timezone` 合法；`missedGraceMinutes` 为 0..1440 整数；`expiresAt` 若提供必须 > 当前时间；`precheck.command` 非空且 ≤1000 字符，`timeoutSeconds` 1..600；`workspace` 为绝对路径且 `fs.statSync().isDirectory()`；`name` 1..100、prompt 1..20000、shell command 1..2000；`action.model` 形如 `provider/model`。
- **下次运行推进**：
  - 新建：`status=active` → `nextRunAt = nextOccurrenceAfter(schedule, now, timezone)`；
  - 编辑：仅改 `name/action/workspace/missedGraceMinutes/precheck` 不改 `nextRunAt`；改 `schedule`/`timezone` 或从 `done` 改回（单次改时间）→ 重新计算（单次要求 `at > now`，`status` 置 `active`）；`paused → active` 恢复时按 `now` 重新计算（暂停期间错过的计划不补跑）；`active → paused` 保留 `nextRunAt` 仅用于展示，tick 跳过非 `active`；
  - 认领到期：`once` → `status=done`、`nextRunAt=null`（在认领时即置终态，失败也不重试，避免重跑循环）；`interval`/`cron` → `nextRunAt = nextOccurrenceAfter(schedule, max(now, occurrence), timezone)`；
  - 有效期：`expiresAt` 存在且下一个 occurrence 超过 `expiresAt`（或 `expiresAt <= now` 且尚未执行）→ 置 `status=done`、`nextRunAt=null`（不产生 run）。
- **调度标签**（`formatScheduleLabel`，中文本地化）：`单次 2027-01-01 09:00`、`每 2 小时`、`每 30 分钟`、`每天 09:00`、`每周一、三 09:00`（cron 反推友好标签：单小时单分钟 + 单星期/多星期/工作日/每天/每小时）；其余 `自定义 cron：0 9 * * 1-5`；cron 任务标签后附时区（非系统时区时）。

---

## 5. 调度服务与运行执行器（主进程）

### 5.1 `AutomationService`（`electron/automations/service.ts`）

- 生命周期：`app.whenReady()` 内、`store`/`statusStore` 初始化后创建并 `start()`；`before-quit` 调 `stop()`。单实例锁已存在，无需 leader 选举。
- 状态：内存中的 `automations`、`runs`、`pendingUi`、`queue`、`activeRunId`、`tickTimer`；所有变更经串行写队列落盘并推送 `ompbuddy:automations:changed`（无 payload）。
- `start()`：
  1. 读取存储；**启动收敛**：所有 `pending|running|waiting` 的遗留 run → `status: "failed"`、`error: "应用退出，运行中断"`、`finishedAt: now`；若其自动化 `lastRunAt` 落后则更新 `lastRunAt/lastOutcome="failed"`（单次任务在认领时已是 `done`，保持不变）；清空 `pendingUi`。
  2. `tick()` 一次（处理启动补偿）。
  3. `setInterval(() => void this.tick(), 30_000)`（timer `.unref?.()` 不必，`stop()` 清理）。
- `tick()`（重入保护：`ticking` 标志；串行）：
  ```
  now = Date.now()
  for a of automations where a.status === "active":
    if a.expiresAt !== undefined && (a.nextRunAt === null || a.nextRunAt > a.expiresAt || a.expiresAt <= now):
      a.status = "done"; a.nextRunAt = null; changed = true
  due = automations
    .filter(a => a.status === "active" && a.nextRunAt !== null && a.nextRunAt <= now)
    .sort((a, b) => a.nextRunAt - b.nextRunAt)
  for a of due:
    occ = a.nextRunAt
    missed = now - occ > a.missedGraceMinutes * 60000
    if a.schedule.kind === "once":
      a.status = "done"; a.nextRunAt = null
      if missed:
        recordRun(a, "skipped", occ, error: "错过执行时间（超出宽限）")
      else:
        enqueue(createRun(a, "scheduled", occ))
    else:
      a.nextRunAt = nextOccurrenceAfter(a.schedule, Math.max(now, occ), a.timezone)
      if a.expiresAt !== undefined && (a.nextRunAt === null || a.nextRunAt > a.expiresAt):
        a.nextRunAt = null; a.status = "done"
      if missed:
        recordRun(a, "skipped", occ, error: "错过执行时间（超出宽限）")
      else if hasQueuedOrActiveRun(a.id):
        recordRun(a, "skipped", occ, error: "上一次运行尚未结束")
      else:
        enqueue(createRun(a, "scheduled", occ))
  persistIfChanged(); drainQueue()
  ```
  - 宽限 `0` 等价于不补跑（`now - occ > 0` 恒真）。
  - 到期判断与 `nextRunAt` 推进都在认领时完成，避免同一 occurrence 重复入队。
  - 任一 run 进入终态（`completed/failed/skipped/aborted`）时更新所属自动化的 `lastRunAt`（取 `finishedAt ?? createdAt`）与 `lastOutcome`；`skipped` 记录同样计入（与 WorkBuddy/Orca 的「上次运行结果」一致）。
  - 多自动化同刻到期按 `nextRunAt` 升序依次入队，由全局队列串行执行（不丢失）。
  - 通知：run 进入 `waiting` 或终态时调用 `notify`（主进程仅在窗口未聚焦时发系统通知）。
- 队列与并发：全局 `MAX_CONCURRENT_RUNS = 1`（FIFO）；每自动化同时最多一个 `pending|running|waiting` run；`runNow` 在同自动化已有活跃/排队 run 时拒绝（错误「该自动化正在运行中」）。`drainQueue()` 在无 active run 时取队首执行。
- `runNow(id)`：允许 `active`/`paused`（`done` 拒绝：「单次任务已完成，可编辑时间后重新启用」）；创建 `trigger: "manual"`、`scheduledFor: now` 的 run 入队；**不修改** `nextRunAt`/`status`（暂停态运行后仍为暂停）。同自动化已有活跃 run 时拒绝。
- `save(draft)`：见 §4.3 校验与推进规则；`id` 存在则更新（运行中的 run 使用启动时快照，不受编辑影响；编辑不打断当前运行）；不存在则创建。校验失败抛 `Error`（中文消息），IPC 包装为 `{ ok: false, error }`。
- `setStatus(id, "active" | "paused")`：`done` 不可恢复（错误）；`paused` 不打断当前 run；`active` 时若原 `nextRunAt` 已过则按 `now` 重新计算（暂停期间错过不补跑）。
- `delete(id)`：若该自动化有活跃/排队 run → 先 `abort`（等待最多 10s）→ 移除自动化与其全部 runs → 释放内核 → 落盘/推送。
- `cancelRun(runId)`：对活跃 run 发送 `abort`（见 §5.2）；对 `pending` 排队 run 直接移出队列并标 `aborted`。
- `uiResponse(runId, response)`：仅接受当前 `waiting` run 且 `response.id` 等于挂起请求 id；调用内核 `respondUi(response)`，移除挂起项，run 回到 `running`；否则报错「请求已失效」。
- `stop()`：清 timer；对活跃 run 发送 `abort` 并终止子进程（不等待）；`kill` 自动化内核；把活跃 run 标 `failed`（应用退出，运行中断）并同步落盘（尽力而为，下次启动收敛兜底）。
- `uiResponse` 路由：服务保存活跃 run 的 `respond(response)` 回调（由 runner 在创建内核后注册）；`pendingUi` 记录 `{ runId, automationId, workspace, requestId, frame }`。

### 5.2 运行执行器（`electron/automations/runner.ts`）

每次 run 独立执行；内核**按 run 创建、结束即释放**（不进入 `kernels` 映射，不向 `ompbuddy:frame` 转发帧；运行中出现的 `extension_ui_request` 只进入自动化快照的 `pendingUi`）：

1. 运行前检查：`fs.existsSync(workspace)` 且为目录，否则 `failed`（「工作区不存在：<path>」）。
2. 预检（仅 `trigger === "scheduled"` 且配置了 `precheck`；「立即运行」跳过）：在工作区用系统 shell 执行 `precheck.command`，超时 `timeoutSeconds`（默认 60）；记录 `precheck: { command, exitCode, durationMs, timedOut, output, error }`；exit 0 继续，否则 run → `skipped`（`error: "预检未通过（退出码 N）"` / `"预检超时"` / `"预检执行失败：…"`），不启动内核。
3. `action.kind === "shell"`：在工作区用系统 shell 执行 `action.command`（超时 30 分钟，可被取消杀进程树），捕获 stdout+stderr 尾部（≤4000 字符）为 `output`；exit 0 → `completed`；非 0 → `failed`（`error: "命令退出码 N"` + stderr 尾部）；`startedAt/finishedAt` 记录；不创建内核、不写会话、无 usage。
4. `action.kind === "prompt"`：
   - 模型检查：`action.model` 为空时调用 `getNativeDefaultModel(workspace)`，为 null 则 `failed`（「未配置模型，请先在设置 → 模型与密钥中配置默认模型，或为自动化指定模型」）。
   - 创建内核：复用 `OmpKernel` 与 `ensureKernel` 相同配置（`workspace/ompRoot/agentDir/approvalMode: store.get().approvalMode/env: store.get().env/paths: kernelPaths()/logDir: APP_PATHS.logsDir`）——在 `electron/main.ts` 抽出 `buildKernel(workspace)` 供交互与自动化共用，避免配置漂移。
   - `await kernel.start()`（90s 启动超时）。
   - 会话：`sessionMode === "new"` → `sessionId = randomUUID()`、`new_session { sessionId }`、`set_session_name { name: "自动化：<name> · MM-DD HH:mm" }`；`sessionMode === "reuse"` → `sessionId = automation.sessionId ?? randomUUID()`，已有 id 先 `switch_session { sessionId }`（失败回退 `new_session { sessionId }`），新建时 `set_session_name { name: "自动化：<name>" }`，并把 `sessionId` 持久化到自动化（`onSessionId` 回调）。
   - `get_state` 取 `sessionFile`、`sessionId` 记入 run；若 `action.model` 指定 → `set_model { provider, modelId }`（按 `/` 拆分，失败即 `failed`）。
   - 设置 `status: "running"`、`startedAt`；`sessionStatusStore.set(sessionId, "working")`；落盘/推送。
   - 发送 `prompt { message: prompt, id: "auto-<runId>" }`（受理超时 60s）：
   - 响应 `data.agentInvoked === false`：本地完成（如斜杠命令）→ 提取输出（`get_messages` 最后 assistant 文本；无则拼接本次 `command_output`）→ `completed`。
   - 响应失败或超时 → `failed`（错误文本）。
   - 受理成功 → 监听帧：
     - `prompt_result`（匹配 id）：`status === "completed"` → 若 `sessionSettled === true` 立即完成，否则等 `session_settled`；`status === "error"` → `failed`（`error.message`，可附 `code`）；`status === "aborted"` → `aborted`。
     - `session_settled`（在等待 settle 时）→ 完成。
     - `response` 且 `success === false` 且 `id` 匹配（受理后失败）→ `failed`。
     - `extension_ui_request`：`method` 为 `select|confirm|input|editor|ask|form` → 记入 `pendingUi`，run 置 `waiting`，推送变更；收到 `uiResponse` 后回 `running`。`method === "cancel"` → 移除 `targetId` 对应挂起项（若在等待则回 `running`）。`notify` 忽略。
     - `command_output`：收集到本次运行的文本缓冲（用于无 assistant 文本时的输出）。
   - 结束：`get_messages` 取最后一条 `role === "assistant"` 消息的 text 块拼接（无则用 `command_output` 缓冲），截断 4000 字符存入 `output`；`usage` = 本次运行期间（`timestamp >= startedAt - 1000`，无时间戳时取最后一条 assistant 消息）assistant 消息 `usage.input/output/totalTokens` 合计（缺失字段按 0）；`finishedAt = now`；更新 run 状态与 `automation.lastRunAt/lastOutcome`；`sessionStatusStore.set(sessionId, "completed" | "failed", reason)`；落盘/推送。
   - `finally`：移除挂起 UI 项；`await kernel.dispose(3000)`（失败则 `kill()`），释放会话租约。
   - 取消/超时：
     - `cancelRun`：`kernel.send({ type: "abort" }, 10_000)`，等待 `prompt_result` 最多 10s，然后 `dispose`，run → `aborted`（若先收到 `completed` 则以完成为准）。
     - 运行超时：固定 **30 分钟**（`RUN_TIMEOUT_MS`）从 `startedAt` 计；到点按取消流程 `abort` → `dispose` → `failed`（「运行超时（30 分钟）」）。等待审批的时间计入超时。
     - 内核意外退出（`exit` 事件且 run 未终态）→ `failed`（「内核异常退出（code/signal）」）。
     - 取消/超时同样适用于 shell 动作与预检：杀子进程树（Windows `taskkill /pid <pid> /T /F`，其他平台 `SIGKILL`）。

### 5.3 与交互内核/会话的关系

- 自动化会话是普通 omp 会话，位于 `<agentDir>/sessions/` 下，运行完成后出现在 OmpBuddy 会话列表（`listSessions` 扫描），可正常打开、继续追问、删除。
- 复用会话模式：同一自动化跨运行复用同一 omp 会话（`automation.sessionId` 持久化；会话文件被删时下一次运行以同一 id 新建）；不与其他自动化共享会话。
- 自动化内核在 run 结束时 `dispose` 释放会话租约；运行期间用户若在 ChatView 打开同一会话，交互内核 `switch_session` 可能因租约失败——UI 会显示现有错误提示，用户可在运行结束后再打开（运行记录卡片标注「运行中」）。
- 渲染层 `ompbuddy:frame` 不接收自动化内核的任何帧，`kernelState`/`pendingUi`/活跃 turn 状态不受影响。
- 会话状态：`sessionStatusStore.set(sessionId, "working")` → `completed|failed`，侧边栏会话状态与运行记录一致。

---

## 6. IPC 契约

主进程 `ipcMain.handle`（全部返回 `IpcResult<T>`，错误经 `errorMessage` 转字符串）：

| 通道 | 入参 | 返回 `data` |
|---|---|---|
| `ompbuddy:automations:list` | — | `AutomationSnapshot`：`{ automations: Automation[]; runs: AutomationRun[]; pendingUi: AutomationPendingUi[]; recoveryWarning?: string }`（runs 按 `createdAt` 倒序，保留上限内全部） |
| `ompbuddy:automations:save` | `draft: AutomationDraft` | `{ automation: Automation }` |
| `ompbuddy:automations:delete` | `id: string` | `{ ok: true }` |
| `ompbuddy:automations:set-status` | `id: string, status: "active" \| "paused"` | `{ automation: Automation }` |
| `ompbuddy:automations:run-now` | `id: string` | `{ run: AutomationRun }` |
| `ompbuddy:automations:cancel-run` | `runId: string` | `{ run: AutomationRun }` |
| `ompbuddy:automations:ui-response` | `runId: string, response: Record<string, unknown>` | `{ ok: true }` |

事件（主进程 → 渲染层）：

- `ompbuddy:automations:changed`（无 payload）：任何自动化/运行/挂起请求变化后推送；渲染层 200ms 去抖后重新 `list` 并 `scheduleSessionsRefresh()`。

`electron/preload.ts` 新增：`listAutomations`、`saveAutomation`、`deleteAutomation`、`setAutomationStatus`、`runAutomationNow`、`cancelAutomationRun`、`automationUiResponse`、`onAutomationsChanged(cb)`（返回取消订阅函数，模式同 `onFsChanged`）。

`src/bridge.ts`：对应 `unwrap(api.*)` 包装；`src/types.ts` 增加 `Automation`、`AutomationSchedule`、`AutomationRun`、`AutomationDraft`、`AutomationPendingUi`、`AutomationSnapshot`、`AutomationStatus`、`AutomationOutcome`、`AutomationRunStatus`。

`src/lib/uiRequest.ts`：把 `src/App.tsx` 的 `parseUiRequest` 移到独立纯函数文件，供 `App.tsx` 与 `AutomationsView` 共用（不改变现有行为）。

`src/components/ExtensionDialog.tsx`：新增可选 prop `respond?: (response: Record<string, unknown>) => Promise<unknown>`，缺省仍调用 `api.uiResponse(workspace, ...)`；自动化页用它渲染挂起审批/提问（`workspace` 仅作展示字段）。

---

## 7. GUI 设计

### 7.1 入口与路由

- `Sidebar.tsx`：`ViewMode = "chat" | "skills" | "automations"`；`navItems` 增加 `{ id: "automations", label: "自动化", icon: <Clock size={16} /> }`（位于「能力中心」之后）；等待确认数量 > 0 时在导航项右侧显示 badge（数字，来自 App 级快照）。
- `App.tsx`：`view === "automations"` 渲染 `<AutomationsView … />`（与 `CapabilitiesView` 同级，占满 `main-area`）；进入视图时刷新快照；启动时也加载一次快照（用于侧边栏 badge 与等待提示）；监听 `ompbuddy:automations:changed`。
- 等待审批时：若当前不在自动化页，`pushToast("info", "有自动化任务等待确认", "自动化")`（同一 run 只提示一次，避免重复）。

### 7.2 自动化列表（`AutomationsView`）

顶部：

- 标题「自动化」+ 说明「按计划在指定工作区自动发起任务；应用需保持运行」；右侧「刷新」与主按钮「新建自动化」。
- 标签页：「任务」（数量）与「运行记录」（数量）；任务页工具栏含搜索框（名称/提示词/命令/工作区）与状态筛选（全部/启用/已暂停/已完成）；运行记录页工具栏含搜索框（自动化名/输出/错误）与状态筛选（全部/成功/失败/已跳过/已中止/运行中/等待确认/排队中）。
- 审批提示条（当 `settings.approvalMode !== "yolo"`）：「当前审批模式为「<默认权限/写入与执行前询问/记住授权的确认>」：自动化运行到需要确认的工具时会暂停并等待你在这里确认。无人值守任务建议在 设置 → 工具与权限 中切换为「允许完全访问」。」带「打开设置」链接（`onOpenSettings("permissions")`）。
- `recoveryWarning` 存在时显示警告条（「automations.json 无法读取，已保留原文件为 …，当前从空配置开始」）。

任务卡片（`.automation-card`，每个自动化一张）：

| 行 | 内容 |
|---|---|
| 头部 | 名称 + 状态徽章（运行中 / 等待确认 / 已暂停 / 已完成；active 空闲不显示徽章或显示「已启用」弱徽章）+ 启停开关（`role="switch"`，`active ↔ paused`；`done` 不显示开关，显示「已完成」） |
| 元信息 | 调度标签（§4.3）· 动作徽章（对话 / 命令）· 工作区名（`workspaceNames[path]` 或 basename）· 模型（`model` 或「默认模型」）· 会话模式（复用同一会话时显示）· 有效期（若设置）· 预检（若设置，title 显示命令） |
| 运行信息 | `下次运行：<相对时间>（<绝对时间>）`；`上次运行：<状态> · <相对时间>`（失败用红色徽章/文字；从未运行显示「从未运行」）；`done` 显示「已完成」不显示下次运行 |
| 操作 | 「立即运行」（`pending/running/waiting` 时禁用并 title「该自动化正在运行中」；`done` 禁用并 title「单次任务已完成」）、「编辑」、「删除」（`window.confirm("确定删除自动化「<name>」吗？其运行记录将一并删除，已产生的会话会保留。")`）、「运行记录」展开/收起 |

- 活跃 run 区块（卡片内，存在 `pending/running/waiting` run 时显示）：
  - 状态文案：`排队中` / `运行中` / `等待确认`；已运行时长（每 500ms 更新，仅对 running/waiting）；触发方式（定时/手动）；
  - 按钮「停止」（`pending` 直接取消；`running/waiting` 发送 abort；操作中禁用）；
  - `waiting` 且快照有 `pendingUi` 时，渲染 `<ExtensionDialog workspace={…} request={parseUiRequest(frame)} respond={(resp) => api.automationUiResponse(runId, resp)} onDone={…} onToast={…} />`（或内联审批卡；直接复用 `ExtensionDialog` 的完整交互，含 `approval` 选择、input、confirm、ask、form）；
  - 提示「等待确认期间计入运行超时（30 分钟）」。
- 运行记录区（展开后）：该自动化最近 20 条 run 行：
  - 时间（`MM-DD HH:mm`）、触发徽章（定时/手动）、状态徽章（成功/失败/已跳过/已中止/运行中/等待确认/排队中）、耗时（`finishedAt - startedAt`，进行中显示已运行）、token 用量（`usage.totalTokens`）、错误/跳过原因（若有）、预检结果（若有：退出码/超时/输出摘要）；
  - 「输出」展开：`output` 全文（≤4000 字符，等宽/可滚动），无输出显示「无输出」；
  - 「打开会话」（有 `sessionId` 时）：刷新会话列表并按 `sessionId`/`sessionFile` 找到 `SessionInfo` → `openSession(session)` + `setView("chat")`；找不到（会话文件被删）→ toast「会话不存在或已被删除」；
  - 「再次运行」（失败/跳过/中止的记录）：调用 `runAutomationNow(automationId)`（同「立即运行」）。
- 全局「运行记录」页：所有自动化的 run 倒序列表（每行显示自动化名、触发、状态、时间、耗时、token、错误/输出展开、打开会话、再次运行），支持搜索与状态筛选；点击自动化名可切回任务页并展开其运行记录。
- 空状态：`<Clock />` + 「还没有自动化任务」+ 说明 + 「新建自动化」按钮；运行记录空状态「暂无运行记录」。

### 7.3 新建/编辑弹窗（`AutomationDialog`）

模态（沿用 `SettingsModal`/`GroupDialog` 的遮罩与样式约定；`role="dialog" aria-modal="true"`；Esc/取消关闭；busy 时禁用）：

| 字段 | 控件 | 规则/说明 |
|---|---|---|
| 模板（仅新建） | 4 个内置模板按钮（每日简报 / 每周周报 / 待办整理 / 代码巡检） | 点击填充名称、动作、提示词、调度（不改工作区/模型/启用）；可继续修改 |
| 名称 | 文本输入（必填，≤100） | 占位「例如：每日项目简报」 |
| 动作类型 | 分段控件：发起对话 / 执行命令 | 默认「发起对话」；切换保留两边输入 |
| 工作区 | 下拉：`settings.workspaces` ∪ `{ defaultWorkspace }`，显示「名称（路径）」 | 必填；默认当前工作区/默认工作区 |
| 提示词 | 多行文本（必填，≤20000，仅对话动作） | 说明文案：「自动化运行时没有当前对话的上下文，请写清目标、范围、输出格式与保存位置；涉及文件修改/命令执行的请先小范围试跑。」 |
| 命令 | 单行文本（必填，≤2000，仅命令动作） | 说明文案：「将在工作区通过系统 shell 执行（不经模型），输出与退出码记录到运行记录；请确认命令安全。」 |
| 模型 | 下拉：「跟随默认模型（<defaultModel 或 未配置>）」+ 可用模型列表（仅对话动作） | 可选；列表复用现有模型数据源（`api.runOmpModels`，`mode: "list"`, `kind: "all"`, `workspace`）；加载失败时仅保留「跟随默认模型」并提示 |
| 会话模式 | 单选：每次新建会话 / 复用同一会话（仅对话动作） | 默认每次新建；复用模式跨运行保留上下文并持久化会话 id |
| 调度 | 分段控件：单次 / 间隔 / 每天 / 每周 / 自定义 | 见下方各分支；切换保留各自已填值 |
| 时区 | 下拉（仅 cron 类：每天/每周/自定义；默认系统时区；列出常用 IANA 时区 + 系统时区） | 保存到 `timezone`；卡片调度标签非系统时区时附注 |
| 有效期 | `datetime-local`（可选，清空 = 不设） | 若设置必须晚于当前时间；过期后自动 `done` |
| 预检命令 | 单行文本（可选，≤1000）+ 超时秒（默认 60，1..600） | 仅定时运行前执行；exit 0 继续，否则跳过本次运行并记录预检结果；立即运行跳过 |
| — 单次 | `datetime-local`（本地时间） | 必须晚于当前时间；存 `{ kind: "once", at }` |
| — 间隔 | 数字 + 单位（分钟/小时） | 最小 5 分钟，最大 7 天（10080 分钟）；存 `{ kind: "interval", everyMinutes, anchorAt }` |
| — 每天 | `time`（HH:mm） | 存 cron `M H * * *` |
| — 每周 | 星期多选（一~日，至少 1 个）+ `time` | 存 cron `M H * * <dows>`（周日=0，一=1…六=6，升序） |
| — 自定义 | 文本输入（5 字段 cron） | 渲染层仅做非空/5 字段提示；保存时由主进程校验，错误显示在字段下方（「cron 表达式无效：…」/「该表达式永不触发」）；保存成功后在卡片显示调度标签与下次运行 |
| 错过宽限 | 数字（分钟，默认 60，0..1440） | 说明：「应用未运行时错过的计划：在宽限内启动会补跑一次，超过则记为已跳过」 |
| 启用 | 开关（默认开） | 编辑 `done` 的单次任务并改时间时自动置 `active` |
| 高级 | 可折叠区：有效期 / 预检命令 / 超时 / 错过宽限 | 默认折叠，含已填值时显示摘要 |

底部：取消 / 保存（保存中禁用）；校验错误显示在字段下方（`role="alert"`）并 toast；保存成功后关闭弹窗、刷新快照。

### 7.4 文案与状态映射

| 状态 | 文案 | 色调 |
|---|---|---|
| run pending | 排队中 | muted |
| run running | 运行中 | info/ok |
| run waiting | 等待确认 | warn |
| run completed | 成功 | ok |
| run failed | 失败 | err |
| run skipped | 已跳过 | muted |
| run aborted | 已中止 | muted |
| automation active | 已启用（空闲不显示徽章，仅在开关上体现） | ok |
| automation paused | 已暂停 | muted |
| automation done | 已完成 | muted |
| automation lastOutcome | 成功 / 失败 / 已跳过 / 已中止 | 对应色调 |

时间显示：相对时间（「3 分钟后」「2 小时前」）+ 绝对时间 title/括号；`nextRunAt` 已过但尚未 tick 时显示「即将运行」。

---

## 8. 错误与边界

| 场景 | 行为 |
|---|---|
| 未配置模型且自动化未指定模型 | 运行直接 `failed`（「未配置模型，请先在设置 → 模型与密钥中配置默认模型，或为自动化指定模型」），不启动内核 |
| 工作区目录被删除/移动 | 运行 `failed`（「工作区不存在：<path>」）；列表卡片显示工作区警告；保存时目录不存在直接拒绝 |
| 内核启动失败/超时（90s） | `failed`（内核启动失败：<原因>） |
| `new_session`/`set_session_name`/`set_model` 失败 | `failed`（原始错误 + 中文前缀），释放内核 |
| `prompt` 受理失败/超时（60s） | `failed`（提示词发送失败：<原因>） |
| 运行中 provider 错误 | `prompt_result.status === "error"` → `failed`（`error.message`，保留 `code` 如 `cost_cap`） |
| 等待确认（审批/提问） | run `waiting`，自动化页/全局 toast 提示；用户响应后回到 `running`；不自动批准、不自动取消 |
| 等待确认无人响应 | 计入 30 分钟运行超时 → `abort` + 释放 → `failed`（运行超时） |
| 用户点「停止」 | `abort` → `aborted`（若已先完成则以 `completed` 为准）；会话保留 |
| 应用退出/崩溃中断运行 | `before-quit` 标 `failed`（应用退出，运行中断）；下次启动收敛遗留非终态 run 为同一失败 |
| 错过的计划在宽限内 | 启动/唤醒后补跑一次（`trigger: "scheduled"`、`scheduledFor` 为原计划时刻） |
| 错过的计划超出宽限 | 记 `skipped`（「错过执行时间（超出宽限）」），`nextRunAt` 推进到下一个匹配时刻；单次任务同时置 `done` |
| 宽限为 0 | 过期即跳过，不补跑 |
| 上一次运行尚未结束又到期 | 记 `skipped`（「上一次运行尚未结束」），推进下次；不排队堆积 |
| 立即运行与计划并存 | 立即运行不改 `nextRunAt`；`paused` 下立即运行后仍为 `paused`；`done` 拒绝 |
| 立即运行/定时到期同时竞争 | 同自动化已有 `pending/running/waiting` 时拒绝/跳过，保证同时最多一个 |
| 多个自动化同刻到期 | 按 `nextRunAt` 升序入队，全局串行执行，不丢失 |
| 编辑正在运行的自动化 | 保存成功；当前 run 用启动快照继续；新配置对下一次运行生效 |
| 删除正在运行的自动化 | 先 `abort` 并等待 ≤10s → 删除定义与记录；会话文件保留；删除不可恢复 |
| 运行中打开同一会话 | 自动化内核持有会话租约，交互内核 `switch_session` 可能失败并显示现有错误提示；运行结束释放后恢复 |
| 会话文件被手动删除 | 运行记录保留；「打开会话」toast「会话不存在或已被删除」 |
| `automations.json` 损坏 | 重命名 `.corrupt-<ts>`，空数据启动，`recoveryWarning` 在自动化页提示；不阻塞应用启动 |
| 无效输入（空名称/空提示词/过去时间/非法间隔/非法或永不触发 cron/非绝对或不存在工作区/超长） | 保存被拒，字段下方错误 + toast，不写盘 |
| 系统睡眠/唤醒后 tick 延迟 | 30s tick + `nextRunAt <= now` 比较自然补上；按宽限规则决定补跑或跳过 |
| 时钟回拨/前拨 | `nextRunAt` 基于墙钟计算；`nextOccurrenceAfter` 严格大于 `after`，不会重复触发同一 occurrence |
| 单次任务已完成 | `status=done`、无下次运行；不可启停；编辑改时间为未来时间后恢复 `active` |
| 预检未通过/超时/执行失败 | 定时 run 记 `skipped`（含 `precheck` 结果与原因），不启动内核；立即运行跳过预检 |
| 命令动作非 0 退出/超时/取消 | `failed`（退出码 + stderr 尾部）/ `failed`（运行超时）/ `aborted`；进程树被杀 |
| 有效期已过 | tick 将自动化置 `done`、`nextRunAt=null`，不产生 run；列表显示已完成 |
| 复用会话已被删除 | 下一次运行以同一 `sessionId` 新建会话并继续 |
| 运行输出为空 | `output` 省略；运行记录显示「无输出」 |
| 超长输出 | 截断到 4000 字符（末尾追加 `…` 标记可选）；不写全文 |
| 并发保存/删除 | 主进程写队列串行化；快照读内存状态，不读半写文件 |

---

## 9. 安全与权限

- **不自动批准任何工具**：自动化内核使用 `settings.approvalMode`（与交互一致）；`extension_ui_request` 必须由用户在自动化页/弹窗显式响应。`yolo` 下的无人值守风险在创建弹窗与列表提示条中明确告知；建议首次先「立即运行」试跑（借鉴 WorkBuddy 使用建议）。
- **隔离**：复用 `OmpKernel` 与 `buildKernelEnv`（`PI_CONFIG_ROOT`/`PI_CODING_AGENT_DIR` 隔离，过滤宿主 `OB_*`/`PI_*`/`OMP_*` 与保留键），不读写宿主 `~/.omp`；`PI_NO_PTY=1`。
- **IPC 信任边界**：渲染层只能提交 `AutomationDraft`；`id/status/nextRunAt/lastRunAt/lastOutcome/sessionId/sessionFile/output/error` 由主进程生成或计算；`normalizeAutomationDraft` 手写校验（枚举、长度、范围、绝对路径、目录存在、cron 校验）；未知字段丢弃；`ui-response` 校验 `runId` 与挂起请求 `id` 匹配后才转发。
- **输出与存储体积**：`output` ≤4000 字符；每自动化 runs ≤100；`automations.json` 单文件原子写，损坏不覆盖原文件（保留 `.corrupt-*`）。
- **无外部输入**：本期无事件触发，提示词完全由用户撰写，不拼接外部/不可信内容，无提示注入面。
- **shell 动作显式创建**：命令由用户本人填写并在弹窗中显示风险说明；运行使用系统 shell、cwd 固定为所选工作区、超时 30 分钟、可取消杀进程树；输出截断存储。不做创建时二次授权弹窗（与 WorkBuddy/Orca 无此动作对齐，风险通过提示与运行记录可审计）。
- **删除不删会话**：删除自动化仅删配置与运行记录，保留 omp 会话文件，避免数据丢失。

---

## 10. 验收标准

1. 侧边栏出现「自动化」入口；空状态显示说明与「新建自动化」按钮；审批模式非 `yolo` 时显示提示条并可跳转设置 → 工具与权限。
2. 新建「每天 09:00」自动化（名称、工作区、提示词）保存成功：列表显示调度标签「每天 09:00」、下次运行时间、启用开关；`<profile>/automations.json` 落盘且含正确 `nextRunAt`。
3. 新建单次自动化（时间设为约 1 分钟后）→ 到点自动运行：生成新 omp 会话文件并出现在会话列表；run 状态 `completed`，输出为最后 assistant 文本；点击「打开会话」切到 ChatView 且可继续追问。
4. 「立即运行」立即触发且不改变 `nextRunAt`；暂停状态下「立即运行」可执行且运行后仍为 `paused`；`done` 状态按钮禁用并提示。
5. 暂停不打断进行中的运行；恢复后 `nextRunAt` 按当前时间重新计算（暂停期间错过的不补跑）。
6. 运行中卡片显示「运行中」与「停止」；停止后 run 为 `aborted`，自动化内核退出（无残留 bun 进程），会话保留可查看。
7. 审批模式 `write` 下触发需要确认的工具：run 进入 `waiting`，自动化页显示审批请求（允许/拒绝选项）；点允许后运行继续并 `completed`；拒绝后按 omp 语义继续/结束且不崩溃；等待期间切换页面/会话不会丢失挂起请求。
8. 等待审批或运行超过 30 分钟：自动 `abort`、释放内核、run 记 `failed`（运行超时）。
9. 删除自动化（确认）：其运行记录一并删除；正在运行时先停止；对应会话文件仍保留在会话列表。
10. 错过运行：把 `nextRunAt` 置为过去 30 分钟内（宽限 60）启动应用 → 补跑一次（`trigger: "scheduled"`，`scheduledFor` 为原计划时刻）；置为过去 2 小时 → 记 `skipped`（错过执行时间）且 `nextRunAt` 推进，不补跑。
11. 应用退出中断：运行中强退应用，重开后该 run 为 `failed`（应用退出，运行中断）；自动化保持启用并按 `nextRunAt` 继续。
12. 单次任务运行后 `status=done`、不再触发；编辑为未来时间后恢复 `active` 并按新时间触发。
13. 非法输入（空名称、空提示词、单次时间在过去、间隔 <5 分钟、无效 cron、永不触发 cron、不存在的工作区）保存被拒并给出明确中文错误，不写盘。
14. 损坏 `automations.json` 后启动：生成 `.corrupt-<ts>` 保留原文件，自动化页显示警告，应用正常启动。
15. 未配置模型且未指定模型时运行失败并提示配置模型；工作区被删时运行失败并提示工作区不存在。
16. 两个自动化同刻到期：按顺序串行执行，两者都有完整 run 记录；同一自动化运行中再次到期记 `skipped`（上一次运行尚未结束），不并发、不丢记录。
17. 新建/编辑弹窗：4 个模板可一键填充；动作类型切换（对话/命令）；对话动作可选模型与会话模式（复用同一会话连续两次运行进入同一会话文件、上下文延续）；cron 类可选时区（保存后调度标签带时区）；有效期设置后过期自动 `done`；预检命令在定时运行时生效（非 0 退出 → run `skipped` 且含预检结果），立即运行跳过预检。
18. shell 动作：命令在所选工作区执行，输出/退出码/耗时记录；非 0 退出 → `failed`；「立即运行」可手动触发。
19. 运行记录页：显示全部自动化的运行记录，可按状态筛选、按名称/输出搜索；单任务运行记录与全局运行记录均可展开输出、打开会话、再次运行。
20. 系统通知：窗口未聚焦时完成/失败/等待确认触发 Electron 系统通知（点击聚焦窗口）；等待确认时侧边栏「自动化」徽标显示数量、应用内 toast 提示。
21. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 全部通过。

---

## 11. 测试与实测计划

### 11.1 单元测试（`tests/automations.test.cjs`，针对编译产物 `out/debug/electron/automations/*.js`）

- `schedule.ts`：
  - cron 解析/校验：合法（`* * * * *`、`*/10 * * * *`、`0 9 * * 1-5`、`0 9 1,15 * *`、`30 8 * * 1,3,5`）、非法（字段数、越界、倒置范围、步长 0、非数字）、永不触发（`0 0 30 2 *`）拒绝。
  - `nextOccurrenceAfter`：每天/每周/工作日/每月/每小时；跨月/跨年；闰年 2 月 29 日（含 8 年间隔）；`after` 恰为匹配分钟时返回下一次（严格大于）；DST 本地墙钟（用固定本地时间构造验证不重复）。
  - interval：首次为 `anchorAt + everyMinutes`；推进 `nextOccurrenceAfter` 跳过多个周期；`after < anchorAt` 边界。
  - once：`at <= after` 返回 null；过去时间保存校验。
  - 标签格式化：单次/间隔（分钟、小时）/每天/每周多选/工作日/每小时/自定义 cron。
- `store.ts`：
  - 规范化：丢弃非法条目、裁剪长度、范围回落、孤立 run 丢弃、非终态 run 启动收敛、保留上限 100 且保护活跃 run、删除自动化连带删除 runs。
  - 损坏文件：保留 `.corrupt-*`、返回空数据与 warning。
  - 原子写：写入后可读回、临时文件清理。
- 草稿校验：名称/提示词/工作区绝对路径与存在性（用 `os.tmpdir()` 临时目录）/模型格式/调度/宽限范围。
- 状态推进：新建/编辑/暂停/恢复/认领/单次完成/宽限判断（含 `missedGraceMinutes=0`）、有效期过期、预检结果判定、shell 退出码映射。
- 时区：`Asia/Shanghai`、`America/New_York`（DST 春季跳过/秋季不重复）、`UTC` 的 cron 下次时间；非法时区拒绝。

### 11.2 实机验证（Gate 4 模式）

- 隔离 `OB_HOME=<temp>` 启动 `out/debug` Electron；本地 mock OpenAI 兼容 SSE 服务（可返回普通回复与工具调用）。
- 主流程：UI 新建自动化（单次设为约 1 分钟后 / 间隔 5 分钟 + 立即运行）→ 验证内核启动、会话创建（`sessions/**/*.jsonl` 出现、侧边栏可见）、`completed`、输出、token 用量、打开会话继续追问；模板填充；复用会话连续两次运行写入同一会话文件。
- shell 动作：新建命令动作（如 `node -e "console.log('auto-ok')"`）→ 立即运行 → `completed` 且输出包含 `auto-ok`；非 0 退出 → `failed`。
- 预检：配置 `node -e "process.exit(1)"` 预检 → 定时触发（改 nextRunAt 过去 1 分钟）→ run `skipped` 且含预检结果；立即运行跳过预检成功。
- 时区/有效期：cron 任务选 `Asia/Shanghai` 保存后下次运行正确；有效期设为 1 分钟后，到期后置 `done`。
- 审批：`approvalMode=write` + mock 返回 `bash` 工具调用 → 等待确认卡 → 允许 → 完成；拒绝 → 不崩溃；等待期间切到 Chat 再回自动化页请求仍在。
- 计划/补偿：直接改 `automations.json` 的 `nextRunAt`（过去 10 分钟 / 过去 2 小时）重启 → 补跑一次 / 记 skipped；运行中杀进程 → 重启收敛 failed。
- 取消/超时/删除/暂停恢复/单次完成/非法输入/损坏文件/未配置模型。
- 截图确认列表、弹窗、运行记录、等待确认卡、空状态布局；结束后清理临时目录与 mock 进程。

---

## 12. 实施拆分与文件清单（建议）

| 文件 | 职责 |
|---|---|
| `electron/automations/schedule.ts`（新） | 纯函数：类型、cron 解析/校验、时区转换、`nextOccurrenceAfter`、`formatScheduleLabel`、草稿校验（除目录存在性）、规范化 |
| `electron/automations/store.ts`（新） | `automations.json` 读写、规范化、损坏恢复、保留裁剪（100/自动化）、原子写 |
| `electron/automations/runner.ts`（新） | 单次 run 执行器：预检、shell 动作、`OmpKernel` prompt 流程、输出/token 提取、审批帧、超时/取消/杀进程树 |
| `electron/automations/service.ts`（新） | `AutomationService`：tick、全局队列、状态推进、启动收敛、快照、pendingUi、通知、事件推送 |
| `electron/automations/index.ts`（新） | 导出服务与纯函数（便于单测） |
| `electron/main.ts` | 创建/启动/停止服务；抽出 `buildKernel(workspace)` 供交互与自动化共用；注册 §6 IPC；系统通知；`window-all-closed`/`before-quit` 调 `stop()` |
| `electron/preload.ts` | 新增 `ompbuddy:automations:*` 与 `onAutomationsChanged` |
| `src/bridge.ts`、`src/types.ts` | IPC 包装与类型镜像 |
| `src/lib/automations.ts`（新） | 渲染层纯函数：状态/结果文案与色调、相对时间、耗时/token 格式化、调度表单 ↔ `AutomationSchedule` 转换（每天/每周/间隔/单次 → 模型；cron 原样提交）、内置模板、轻量必填/范围校验（cron/时区合法性以主进程保存校验为准） |
| `src/lib/uiRequest.ts`（新） | 从 `App.tsx` 提取 `parseUiRequest` |
| `src/components/AutomationsView.tsx`（新） | 列表、卡片、运行记录、活跃 run、审批弹窗、空状态、警告条 |
| `src/components/AutomationDialog.tsx`（新） | 新建/编辑弹窗与调度表单 |
| `src/components/ExtensionDialog.tsx` | 新增可选 `respond` prop |
| `src/components/Sidebar.tsx` | `ViewMode` 增 `"automations"`、导航项与等待 badge |
| `src/App.tsx` | `automations` 视图分支、快照状态与刷新、事件监听、toast、`onOpenSession`、`onOpenSettings` |
| `src/styles/app.css` | 自动化页/弹窗/徽章样式（复用现有变量与 `mdl-*`/`capabilities-*` 风格） |
| `tests/automations.test.cjs`（新） | §11.1 单测 |
| `docs/configuration.md` | 目录表新增 `automations.json` |
| `docs/feat-plan.md` | 登记本 Plan 与进度（实施时） |

---

## 13. 风险与后续

- **无人值守副作用**：`yolo` 下自动化可改文件/执行命令；通过审批模式提示、不自动批准、创建弹窗说明与「先立即运行试跑」降低风险；后续可加每自动化独立审批模式/只读模式。
- **应用退出即停**：Windows 关窗退出，自动化只在应用运行时触发；错过宽限（默认 60 分钟）补一次，超出记跳过。若后续需要后台常驻，需单独设计托盘/开机自启。
- **冷启动延迟**：每次运行创建内核（约 1–3 秒）；对分钟级计划可接受；后续可做自动化内核复用池。
- **会话并发**：运行期间打开同一会话会因会话租约失败；运行结束后释放。后续可考虑运行完成自动刷新侧边栏/打开提示。
- **token 消耗**：运行记录展示本次运行 assistant 消息 usage 合计（来自 `get_messages`），不做费用估算与预算限制；复用会话模式下只统计本次运行时间段的消息。
- **文件体积**：运行记录保留 100/自动化 + 输出截断 4000 字符控制 `automations.json` 大小；若后续增加输出全文/附件需迁移到独立文件或 SQLite。
- **shell 动作安全**：命令由用户显式创建，cwd 固定为所选工作区，超时与取消会杀进程树；不在创建时二次授权（与竞品无此动作对齐），风险通过弹窗提示与运行记录审计。
- **系统通知**：Electron `Notification` 在 Windows 未打包构建上以应用名显示；仅在窗口未聚焦时发送，避免打扰。
- **时钟与时区**：调度保存 IANA 时区（默认系统时区，cron 类可在弹窗选择常用时区）；DST 规则按所选时区墙钟（春季跳过不存在的时刻、秋季只跑第一次）；`nextOccurrenceAfter` 严格大于 `after`。
- **cron 语义**：标准 5 字段 Vixie 语义（日/周 OR）；不支持秒、`L`、`W`、`#`；保存时拒绝不支持语法，避免静默错算。
- **后续候选（按价值排序）**：托盘常驻/后台运行、每自动化独立审批模式、启动失败退避重试（Orca 2/5/15/30 分钟）、「从对话创建」/agent 工具、事件触发（MCP/webhook）、每运行新建 worktree、模板市场、费用预算限制、导入/导出。

---

## 14. 审核修订

- 功能完备性：初版仅 prompt 动作 + 三种调度；修订后补齐 shell 动作、预检、有效期、时区选择、复用会话、模型选择、token 用量、全局运行记录页、搜索/筛选、模板、再次运行、系统通知、侧边栏等待徽标、启动收敛与损坏恢复，对齐 WorkBuddy / OpenCode / Orca 主流能力。
- 并发与补偿：明确全局串行队列（1 并发）、每自动化同时最多一个活跃 run、认领即推进 `nextRunAt`、单次任务认领即 `done`、宽限判断 `now - occurrence > grace*60000`（0 = 不补跑）、暂停/恢复按当前时间重算。
- 隔离与安全：每次运行独立 `OmpKernel`（不进交互内核映射、不转发 `frame`），通过 `buildKernel(workspace)` 与交互内核共用配置；不自动批准工具；shell 动作 cwd 固定为工作区、超时/取消杀进程树；IPC 只接受 `AutomationDraft` 并手写校验。
- 存储：`<profile>/automations.json` 原子写，每自动化保留 100 条 run（活跃不淘汰），输出/预检输出截断，损坏保留 `.corrupt-*` 并提示。
- 测试：单测覆盖 cron/时区/DST/间隔/单次/标签/草稿校验/状态推进/存储规范化与损坏恢复/shell 退出码/预检/取消/超时/调度器补偿/中断收敛；实机验证覆盖 UI 主流程、模板、审批、shell、预检、复用会话、时区/有效期、补跑/跳过、中断收敛、通知与徽标。
