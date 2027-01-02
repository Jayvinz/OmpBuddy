# 远程自动化 Phase B 实现方案（查看与控制）

## 目标与边界

在现有桌面自动化（`electron/automations/`）和远控通道（`electron/remote/` + Android）上增加“查看 + 运行控制 + 自动化审批”，不开放新建/编辑/删除自动化，不修改中继。

包含：

- 手机查看自动化列表、状态、调度摘要、工作区名、动作摘要、下次/上次运行、等待审批数量。
- 手机查看单个自动化的分页运行记录（输出、错误、耗时、token、预检、会话入口）。
- 手机执行暂停/恢复、立即运行、取消运行。
- 手机处理自动化运行中的 `extension_ui_request` 审批（复用现有 `ApprovalDialog` / 表单渲染），并同步通知。
- 手机在运行记录中打开对应会话。
- 连接/重连和 `automations.changed` 事件后刷新；运行完成/失败/等待通知。
- 桌面端自动化变化实时通知远控。

不包含：

- 自动化新建、编辑、删除、模板、调度/时区/cron 编辑器。
- 远程 shell 命令编辑或绕过审批；仍继承桌面全局审批模式。
- 中继协议或存储变更。

## 协议（remote v1 增量）

新增白名单方法：

| 方法 | 参数 | 结果 |
|---|---|---|
| `automations.list` | `{}` | `{automations: RemoteAutomation[], pendingUi: RemoteAutomationPendingUi[]}` |
| `automations.runs` | `{automationId, before?: number, limit?: number}` | `{runs: RemoteAutomationRun[], nextBefore: number \| null}` |
| `automations.setStatus` | `{id, status:"active"\|"paused"}` | `{automation: RemoteAutomation}` |
| `automations.runNow` | `{id}` | `{run: RemoteAutomationRun}` |
| `automations.cancelRun` | `{runId}` | `{run: RemoteAutomationRun}` |
| `automations.ui.respond` | `{runId, requestId, response}` | `{ok:true}` |

约束：

- 字符串 ID 去空白后 1..200；`before >= 0`；`limit` 1..50，默认 20。
- `response` 只允许 `UI_RESPONSE_KEYS`（`value/confirmed/cancelled/answers/data`）；桌面端补 `id: requestId` 再交给 `AutomationService.uiResponse`。
- `automations.list` 中不出现 `workspace` 绝对路径、`sessionFile` 路径；工作区映射为 `workspaceId + workspaceName`。
- 运行输出/错误/预检输出沿用已有上限并再次裁剪；`automations.runs` 分页，避免 100 条/任务的大快照。
- 待审批请求复用 `parseUiRequestForRemote` + `fitFormForRemote` + 计划文件读取逻辑，最多 10 条、总字节预算 512 KiB；超出时省略表单保留请求，仍无法容纳则跳过。
- 自动化动作返回 `{kind:"prompt", prompt, sessionMode, model?}` 或 `{kind:"shell", command}`；远程投影列表最多 100 个任务且总字节预算 1 MiB，prompt 截断 4000 字符，shell/预检命令截断 2000 字符，运行输出/错误截断 4000、预检输出 1000，runs 默认 20/页、最大 50、单页总字节预算 1.5 MiB。
- 调度以结构化 `schedule` + `timezone` 返回，由 Android 显示中文摘要，避免桌面/Android 两套 cron 解析。

事件：

- `automations.changed` `{reason, ts}`（无 seq，广播给 ready 连接）：自动化配置状态、运行状态、pending UI 增删、桌面响应后触发；Android 防抖刷新列表，若打开详情同时刷新运行记录。
- `automation.notice` `{kind:"completed"\|"failed"\|"waiting", title, body, ts}`：由桌面自动化通知桥接；Android 对 completed/failed 发本地通知，waiting 由 pending UI 通知承担。

## 桌面端改造

1. `electron/automations/service.ts`
   - `addPendingUi` / `removePendingUi` / `clearPendingUi` 在状态变化时调用 `emit()`；`uiResponse` 在仍有 pending 时也 `emit()`，确保远控能感知审批出现/消失。
   - 不改调度/运行语义。

2. `electron/remote/types.ts`
   - 增加 `RemoteAutomationDeps`（`snapshot/setStatus/runNow/cancelRun/uiResponse`）并挂到 `RemoteDeps.automations?`。
   - 增加投影类型：`RemoteAutomation`、`RemoteAutomationRun`、`RemoteAutomationPendingUi`。

3. `electron/remote/protocol.ts`
   - 新增方法与参数校验（见上）。

4. `electron/remote/service.ts`
   - 新方法处理函数 + 投影函数：
     - 工作区路径 → `workspaceIdFor` + `listWorkspaces()` 名称。
     - `activeRun`、`pendingUiCount` 从 snapshot 计算。
     - pending UI 规范化复用现有 `parseUiRequestForRemote` / `fitFormForRemote` / `readPlanFile`。
     - 错误映射：不存在 → `NOT_FOUND`；正在运行/忙 → `BUSY`；其他校验/状态错误 → `BAD_REQUEST`。
   - 公开 `handleAutomationsChanged(reason)` 与 `handleAutomationNotice(notification)`，通过 `broadcastEvent` 发送；stop/重置时清理无需额外状态。
   - 不把自动化运行帧写入任何 session 事件流。

5. `electron/main.ts`
   - 提供 `requireAutomationService()`，把 `snapshot/setStatus/runNow/cancelRun/uiResponse` 作为 `automations` 依赖注入 `RemoteService`（闭包延迟读取，保持现有初始化顺序）。
   - `AutomationService.onChange` 追加 `remoteService?.handleAutomationsChanged("changed")`。
   - `AutomationService.notify` 追加 `remoteService?.handleAutomationNotice(notification)`（先发远控，再走桌面本地通知逻辑）。

## Android 端改造

1. 协议模型（新 `Automation.kt`，`protocol` 包）
   - `AutomationSchedule` / `AutomationAction` / `AutomationPrecheck` / `AutomationSummary` / `AutomationRun` / `AutomationPendingUi` / `AutomationsSnapshot` 及安全解析函数；未知字段忽略、缺失必填字段返回 null。

2. `RemoteRepository.kt`
   - 状态：`automations: List<AutomationSummary>`、`automationPendingUi: List<AutomationPendingUi>`、`automationsLoading`、`automationsRefreshing`、`selectedAutomationId`、`automationRuns`、`runsLoading`、`runsHasMore`、`runsNextBefore`、`automationNotice`。
   - 请求：`refreshAutomations()`、`openAutomationDetail(id)`、`closeAutomationDetail()`、`loadOlderAutomationRuns()`、`setAutomationStatus(id,status)`、`runAutomationNow(id)`、`cancelAutomationRun(runId)`、`respondAutomationUi(pending,response)`、`openSessionById(workspaceId,sessionId)`。
   - 事件：`automations.changed` 防抖刷新（含选中详情）；`automation.notice` 写入通知事件；`server.ready` 时刷新自动化和会话。
   - 审批成功或 `NOT_FOUND` 时从本地 `automationPendingUi` 移除。

3. Android UI
   - `AppRoot`：会话列表增加“自动化”入口；自动化页返回栈；全局审批弹窗兼容会话 pending 与自动化 pending（复用 `ApprovalDialog`，显示“自动化：名称”上下文）。
   - 新 `AutomationsScreen.kt`：
     - 列表：名称/状态/工作区/动作/调度/下次运行/上次结果/pending 徽标/活动运行状态；暂停/恢复、立即运行（二次确认）、打开详情。
     - 详情：完整配置摘要、运行记录分页、取消非终态运行（二次确认）、打开运行会话。
     - 下拉/刷新按钮；空态/错误提示。
   - `UiHelpers.kt`：调度/状态/结果/耗时/触发来源中文格式化。
   - `Notifications.kt` / `RemoteApp.kt`：自动化审批通知（独立 key 避免与会话审批冲突）、完成/失败通知、移除已解决审批通知。
   - 旋转保持：所有自动化状态放 Repository，页面选择状态放 `rememberSaveable`/Repository。

4. 文档
   - 更新 `docs/prd-remote-control.md`、`docs/impl-remote-desktop.md`、Android `docs/impl-remote-android.md`、README；PRD 同步到 Android 仓库。

## 测试

- Desktop protocol：新方法参数校验（合法/非法）。
- Desktop service：列表投影安全（无绝对路径/sessionFile）、pending UI 规范化/预算、runs 分页与裁剪、状态/立即运行/取消/审批调用端口、错误码、`automations.changed` 广播、审批响应键校验。
- AutomationService：pending UI 增删触发 `onChange`。
- Android ProtocolTest：自动化模型与 pending 请求解析。
- Android RepositoryTest：列表/审批刷新、详情分页、操作请求与本地状态更新、审批响应移除、事件刷新、打开运行会话。
- 验证：`npm run typecheck`、`npm test`、`npm run build:prod`；Android `:shared:testDebugUnitTest :app:assembleDebug`；可选 `emulator-5554` 安装启动。

## 复杂度与风险

预计 Phase B 约 1,500–2,500 行（含测试/文档），6–10 人日；主要风险：

- 自动化快照/输出体积：必须分页和预算，避免超过 2 MiB 传输上限。
- 路径/命令隐私：列表和详情不返回绝对路径/`sessionFile`。
- 多端审批竞争：以桌面 `AutomationService.uiResponse` 的 requestId 校验为准，事件刷新清掉其他端 pending。
- 远程触发 shell 自动化具有执行风险：保留二次确认，且不开放远程创建/编辑 shell 命令。
- 自动化会话可见性：运行失败/空会话可能不在 `session.open` 列表中，打开失败给出提示而不崩溃。
