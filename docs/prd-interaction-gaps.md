# OmpBuddy omp 交互模式 GUI 缺口补齐 PRD

- 状态：已主理人审核修订并完成 P0 实施（2027-01-01）
- 对齐：vendored omp `19.8.16`（`vendor/oh-my-pi`），OmpBuddy `--mode rpc-ui` + 协议 v2（`electron/omp/kernel.ts:273`）
- 范围：复核并补齐 omp 交互模式在 OmpBuddy GUI 中缺失或错配的交互能力；**本轮实施范围 = 本文全部 P0**；P1/P2 延后；Out of scope 明确不改
- 视觉基准：沿用现有 `HtmlFormDialog` 的 WorkBuddy 风格底部停靠卡（`src/components/HtmlFormDialog.tsx`、`src/styles/app.css:4469-4770`）与 `--wb-*` 主题 token；不引入新状态库、UI 框架或依赖
- 关联既有文档：`docs/prd-model-provider-v2.md`（FR-17 open_url 可复制链接与说明）、`docs/prd-automation.md`（§2.3 审批挂起、§5.1 `uiResponse` 按请求 id、§5.2 `notify` 忽略）；本文与二者口径一致，不修改它们

## 1. 背景与目标

上一轮（`7a05fae`）已支持 omp `ask` 工具的整表 `form` 交互，但 omp 交互模式（extension UI sub-protocol）其余能力在 OmpBuddy 仍存在缺口：表单约束无提示、`setStatus/setWidget/set_editor_text` 被丢弃、审批与计划上下文未解析、`select` 标记与键盘不可用、扩展 `ask` 从未启用、`open_url` 链接不可复制、自动化挂起请求会被覆盖。

产品目标（3 个正交目标）：

1. **交互语义对齐**：表单、选择、审批、ask、presentation、open_url 的收发帧与 omp 实际语义一致；不丢请求、不误答、不把目前 RPC 无法表达的能力假装实现。
2. **可审查与可操作**：用户能在提交前看到表单校验提示、在审批/计划审批时看到完整提示并打开/复制计划文件、在 OAuth 时复制授权链接；操作可键盘完成且不阻塞已有流程。
3. **自动化一致性**：无人值守运行中的多个并发挂起请求按请求 id 排队、逐条可答、可单独取消；表现层请求在自动化场景明确忽略而非混入交互内核状态。

## 2. 现状与证据（逐条复核）

> 复核原则：以 vendored 代码实际行为为准；`vendor/oh-my-pi/docs/rpc.md` 与实现不一致处显式标注（本轮不修改 vendor）。

| # | 候选缺口 | 复核结论（代码/协议证据） | 分类 | 本轮 |
|---|---|---|---|---|
| 1 | form 约束未校验 | **属实，但 rpc.md 与实现有冲突**。`src/lib/htmlForm.ts:8-45,206-309` 只解析控件，不解析 `required/min/max/minlength/maxlength/pattern`；`HtmlFormDialog.tsx` 无行内错误、无提交前提示。**关键事实**：`rpc-mode.ts:1489-1494` 明确注释「`required`/`pattern` 等规则不检查，form 对话框只做标记」；`parseFormDialogResponse`（`rpc-mode.ts:1467-1520`）只拒绝未知 name、类型/形状错误、禁用/不存在选项、非 boolean card、无可承接字段的条目；`ask.ts:694` 仅在 `timedOut` 时检查 `fieldError`；TUI form（`ui/forms/html-form/model.ts:443-455,769-780`）只**显示警告**，`submit()` 仍提交（注释：「rule breaks included — flagged, never blocking」）。因此 rpc.md:1497-1514「hosts must enforce / 无效 data 令 ask 失败」是过时描述。正确落地：客户端解析并显示错误提示，但不硬拦截（见 FR-01）。 | 正确性+体验 | P0 |
| 2 | presentation 请求被丢弃 | **属实**。`src/App.tsx:1872-1912` 仅处理 `notify/open_url/cancel/select|confirm|input|editor|ask|form`；`setStatus/setWidget/setTitle/set_editor_text` 落空。协议字段见 `rpc-types.ts:952-975`、`rpc-mode.ts:2038-2110`。`setTitle` 默认被 `shouldEmitRpcTitles()`（`rpc-mode.ts:1228-1237,2076-2084`，仅 `PI_RPC_EMIT_TITLE=1`）抑制；RPC 的 `setWidget` 仅支持 `string[]`（`rpc-mode.ts:2053-2068`），组件工厂被忽略；`setWorkingMessage` RPC no-op（`rpc-mode.ts:2071-2074`）。 | 体验+正确性 | P0 |
| 3 | 审批/计划上下文 | **部分属实**。`src/lib/uiRequest.ts:1-31` 解析了 `toolCallId`，但**未解析 `planFilePath`、`parentToolCallId`、`timeout`**；`ExtensionDialog` 未用 `toolCallId`。`planFilePath` **确实由 RPC 发出**：`rpc-plan.ts:247-331` 通过 `requestRpcDialog(method:"select", approval:true, ...request)`（`rpc-mode.ts:1881-1891`）带 `planFilePath`（注意它不走 `requestRpcSelect`，所以 `requestRpcSelect` 未带该字段并不影响计划审批）；审批 select 来自 `tools/approval.ts:972-988`（`approval:true`, `toolCallId`, `parentToolCallId`）。`ExtensionDialog` 目前只显示标题和选项，标题中的多行计划预览因 `.dialog-title` 无 `white-space: pre-wrap`（`app.css:4307-4315`）会被折叠。 | 体验+正确性 | P0（解析+打开/复制）；P1（内嵌预览/工具名绑定） |
| 4 | select 标记语义 | **主要属实；「每次点击立即回传」不是缺陷**。omp 的 checkbox select 约定由 host 点击后回传一个 `value`，omp 再带新的 `checkedIndices` 重发 select（`tools/ask.ts:332-380`；RPC `select` 响应只有单个 `value`，`rpc-types.ts:1098-1108`）。真实问题是：`ExtensionDialog.tsx:97-165` 对所有行统一渲染 checkbox，`markableCount` 之后的 Done/Other 动作行也被画成复选框；`checked` 从 `checkedIndices` 得出但未做边界说明；`initialIndex` 未聚焦、无键盘导航/焦点管理；`approval:true` 仅换图标，没有「关闭即拒绝」提示。`optionDetails.label` 实际不会被 RPC 发出（`rpc-types.ts:865-868` 只有 `description`），无需实现。 | 体验+可访问性 | P0 |
| 5 | legacy ask | **属实**。OmpBuddy 从未发送 `set_ask_dialog`，故扩展 `ui.askDialog` 调用总是退回 `select/editor`；`ExtensionDialog` 的 `ask` 分支（`:232-305`）实际不可达，且 `parseQuestions` 丢弃 `header` 与选项 `preview`。`ask` 工具本身始终发 `form`（`rpc.md:1401`、`ask.ts:624-690`），不受该开关影响。RPC 在 `session_start` 期间也会即时处理 `set_ask_dialog`（`rpc.md:34`、`rpc-mode.ts:2174-2176`）。 | 体验/能力缺失 | P0 |
| 6 | form 富内容 | **需纠正范围**。RPC `form` 响应只有 `data` 或 `cancelled/timedOut`（`rpc-types.ts:1097-1108`）；`RpcExtensionUIContext` 无 `declinableFormDialog`（`rpc-mode.ts:1954-1982`），故**选项 notes、图片粘贴、Decline、MCP elicitation 在 RPC 下不可表达**，不是 OmpBuddy 缺口，设为 Out of scope。SVG/Mermaid/图片/内联富样式属于 HTML 表单内容：当前解析器忽略 `svg`（`SKIP_TAGS`）、`img` 只保留 `alt`、把列表/表格压平（`htmlForm.ts`）；本轮不做图形/富文本渲染（无新依赖原则），`pre`/文本已保留。`booldeck` 简化 yes/no 行可用（`walkBooldeck`，`htmlForm.ts:311-334`），卡片富内容延后 P2。**新发现**：`ExtensionDialog.tsx:311` 要求 `fields/cards > 0` 才渲染表单，纯文本或仅 hidden 的 form 会被误判为不支持并取消，应修复。 | 体验/边界 | P0（纯文本/仅 hidden）；其余 OOS/P2 |
| 7 | open_url | **属实**。`src/App.tsx:1886-1897` 自动 `openExternal(launchUrl ?? url)` 并 toast，不可复制，toast 6 秒后消失（`App.tsx:500-506`）。RPC 中 `open_url` 只由 `login` 的 `onAuth` 发出（`rpc-mode.ts:3434-3445`；extension UI context 无 openUrl 方法）；与 `docs/prd-model-provider-v2.md` FR-17 要求一致但实现未补齐。`launchUrl` 是推荐的复制目标（`rpc-types.ts:977-981`）。 | 体验/正确性 | P0 |
| 8 | 自动化路径 | **属实且是并发正确性缺陷**。`electron/automations/runner.ts:360-415` 只保存单个 `pendingRequestId`，新请求覆盖旧请求与 pendingUi；`cancel` 只匹配当前 id；`service.ts:391-411` 的 `uiResponse` 用 pendingUi 的 frame.id **覆盖**客户端 response.id，且 `AutomationPendingUi`（`schedule.ts:81-86`）没有 `requestId`，与既有 `docs/prd-automation.md:312` 约定不符。`notify/open_url/setStatus/setWidget/set_editor_text` 被忽略（`docs/prd-automation.md:335` 已约定 notify 忽略）。启用 `set_ask_dialog` 后 `ask` 会进入自动化内核，runner 已把 `ask/form` 列入对话框方法，但必须与队列修复一起验证。 | 正确性 | P0（队列+id 校验）；表现层忽略维持/写明 |
| 9 | 未接入协议 | **范围外，无需实现**。OmpBuddy 不发送 `set_host_tools/host_tool_call`、host URI、`dictation_*`；终端专属 UI 在 RPC 不支持（`rpc.md:1554-1557`）；RPC 文档亦明确这些边界（host tools `rpc.md:1559+`、dictation `rpc.md:1712+`）。本轮列为 Out of scope，不增加最小需求。 | 协议外 | OOS |
| 10 | 其他细节 | ① 对话框 `timeout`：RPC 服务端计时，超时/abort 发 `cancel {targetId}` 并走默认值（`rpc-mode.ts:1584-1649`），host 无需倒计时；form 超时由服务端提交 defaults（`rpc-mode.ts:1550-1565`），ask 超时取推荐项/首项（`rpc-mode.ts:1370-1392`）。② `optionDetails.label` 不发（见 #4）。③ `editor promptStyle` 是终端视觉提示（`ask.ts:380-400`），当前 textarea 可接受，视觉适配列 P2。④ `notify/open_url` 内容来自 omp 不翻译，新增 UI 文案走 7 语言；`notify` 现有 toast 保持。⑤ form 提交后：host 发送成功即关闭，RPC 不回报服务端解析错误；宿主必须保证 shape（`buildFormData` 已按解析字段生成），`timedOut`/cancel 通过 `cancel` 帧关闭。⑥ 普通/自动化/模态：常规 `pendingUi` 是数组队列（`App.tsx:1903-1909,4557-4568`），弹窗 `dialog-overlay` z-index 150、toast 220、设置模态 120，顺序正常；自动化改为队列后同样按序显示。 | 边界/细节 | P0（①⑤；新文案）；②不实现；③ P2 |

**复核新增发现（必须纳入 P0）**

- `ExtensionDialog` 的 `.dialog-title` 不保留换行，计划审批/工具审批的多行标题会被压成一行（`app.css:4307-4315` vs `rpc-plan.ts:302-309`）。
- `ExtensionDialog` 未给 `role="dialog" aria-modal="true"`、未按 Escape 取消、未聚焦 `initialIndex`；`HtmlFormDialog` 的标签用 `div` 而非关联 label（`HtmlFormDialog.tsx:150,177`），输入无可访问名称与错误关联。
- 表单 `buildFormData` 对无名 card 也会写入空字符串 key（`htmlForm.ts:500-503`），应跳过。

## 3. 用户故事

- **US-01** 作为使用 `ask` 工具/扩展表单的用户，我想要在必填、邮箱、范围、长度、pattern 不满足时看到行内提示，并且不会因误触一次提交就把不完整数据发给模型，以便纠正或在确实想跳过时明确确认。
- **US-02** 作为执行工具审批或计划审批的用户，我想要看清完整审批标题，能打开并复制计划文件，知道关闭对话框等于拒绝，并能用键盘选择选项，以便安全地授权。
- **US-03** 作为使用带 `ui.askDialog` 扩展的用户，我想要问题带有 header、推荐项、选项说明/预览、单选/多选与自由输入，而不是退化成逐题 select/editor 或缺少信息。
- **US-04** 作为使用扩展的对话用户，我想要扩展设置的状态文本、上方/下方 widget、写入输入框的内容可见，同时窗口/会话标题不被扩展抢改，以便扩展的交互反馈可用且不干扰会话。
- **US-05** 作为通过 OAuth 登录服务商的用户，我想要在自动打开浏览器的同时，随时可复制短回环 `launchUrl` 和授权说明（即使在登录弹窗与粘贴授权码时），以便手动流程也能完成。
- **US-06** 作为配置了自动化的用户，我想要一次运行中若同时挂起多个确认/审批请求，它们按顺序逐条展示且能按请求响应，取消被中止的那一条不会影响其他挂起项，以便自动化不卡死也不误答。

## 4. 需求池（P0/P1/P2 与纳入理由）

### P0（本轮必须交付）

| 编号 | 需求摘要 | 验收标准（可验证） | 纳入理由 |
|---|---|---|---|
| FR-01 | 表单约束解析与行内校验提示；两段式提交确认；可访问性；纯文本/仅 hidden 表单可提交；无名 card 跳过 | ① 表单解析出 `required/min/max/minLength/maxLength/pattern` 与选项组 required；② 字段失焦/选择后或「下一步」后显示对应错误；③ 无错误时一次点击提交并发送 `{data}`；有错误时第一次点击不发送、显示全部错误与「仍然提交」、聚焦首个错误字段所在页，第二次点击发送当前数据；编辑任一字段后重置确认态；④ 无硬拦截（与服务端实际语义一致）；⑤ 空 HTML/无法解析表单仍走「不支持交互」取消；纯文本/仅 hidden 表单可提交；⑥ label/输入关联、`aria-invalid`/`aria-describedby`、Escape 取消（busy 除外）；⑦ 无名 card 不出现在提交数据；⑧ 单测/组件测试覆盖 | 用户最先遇到的表单正确性与可用性缺口；现状与 rpc.md 冲突已按实现裁决 |
| FR-02 | `select` 标记/键盘/审批/计划上下文 | ① 仅 `index < markableCount`（缺省=全部）渲染 checkbox/radio 标记，后续动作行渲染为动作样式且点击仍回传该选项值；② `checkedIndices` 为权威勾选态，勾选计数只统计可标记项；③ 挂载聚焦 `initialIndex`（越界钳制到 0..n-1），方向键/Home/End 移动焦点，Enter/Space 激活当前行，Escape 取消；鼠标悬停不改写值；④ `approval` 显示「关闭或选非批准项即拒绝」提示；多行标题 `pre-wrap`；⑤ `parseUiRequest` 解析 `planFilePath/parentToolCallId/timeout`；存在 `planFilePath` 时显示「查看计划文件」「复制计划路径」按钮，打开失败 toast、复制失败 toast；⑥ 关闭/取消回 `{cancelled:true}`；⑦ 组件/单测覆盖 | 审批与计划审批是高风险操作，必须可读、可查、可键盘操作 |
| FR-03 | 启用扩展 `ask` 对话框并补全渲染 | ① 每个内核 `ready` 后发送 `set_ask_dialog {enabled:true}`（10s 超时，失败忽略，不阻塞就绪）；② 继续保留 `select/editor` 回退处理；③ `ask` 帧渲染 `header`（问题上方小标题）、`question`、选项 label/description、`preview`（可展开查看）、推荐标记、单选/多选、自由输入；④ 回答按请求 question 顺序/原 id/精确 label，`customInput` trim 且空串不附带，单选不与 selectedOptions 同时提交；⑤ 服务端 `cancel` 帧关闭对话框；⑥ 空/非法 questions 安全取消或按原样提交空答案（含单测） | 既有 UI 分支已写好但从未启用；启用后才能兑现 omp 结构化问答能力 |
| FR-04 | presentation：`setStatus`/`setWidget`/`set_editor_text`；`setTitle` 保持忽略 | ① `setStatus` 按 key 增改，`statusText===undefined` 清除，字符串（含空串）写入；② `setWidget` 按 key 替换，`widgetLines:undefined` 移除，字符串数组写入，`widgetPlacement` 缺省 `aboveEditor`，同 key 变更放置位置时从旧位置移除；③ 状态与 widget 仅显示于当前活动工作区会话视图的 composer 区域（widget above 在 composer 上方、below 在 composer 下方；状态行在上方 widget 之后、composer 之前）；④ 文本一律按纯文本渲染（不解析 HTML/Markdown），widget 最大高度可滚动；⑤ `set_editor_text` 仅当帧工作区=当前可见会话工作区、chat 视图、非新任务、非 loading 时替换 composer 草稿文本且不抢焦点；其余忽略；⑥ 会话切换/新任务/内核退出或 dispose 时清空该工作区 presentation；⑦ `setTitle` 不处理且内核不设置 `PI_RPC_EMIT_TITLE`；⑧ 纯 reducer + 组件测试覆盖 | 协议已发送但被黑箱丢弃；`setTitle` 语义是终端标题，不应覆盖 OmpBuddy 会话标题 |
| FR-05 | `open_url` 可复制链接与登录内联横幅 | ① 解析 `url/launchUrl/instructions`，`copyTarget = launchUrl || url`；② 保持自动用系统浏览器打开（仅 `http(s)`，失败 toast）；③ 同时 toast（标题「授权链接」，消息为 `instructions || copyTarget`）带「复制链接」action，复制成功/失败 toast；④ `LoginHelperOverlay` 订阅当前 workspace 的 `open_url` 帧，在等待状态持久显示授权链接（`copyTarget` 可选中/复制）、`instructions`、「复制链接」「打开」按钮；关闭/成功/切换 provider 时清理；⑤ 复制失败/打开失败不丢失链接展示；连续 `open_url` 以后者替换；⑥ 纯解析 helper 单测 | OAuth 手动复制是既有 P0 承诺；避免 toast 消失后无入口 |
| FR-06 | 自动化挂起请求队列与响应校验 | ① runner 按到达顺序保存多条挂起请求（不再覆盖），`cancel {targetId}` 只移除对应请求；② `AutomationPendingUi` 增加 `requestId` 字段（主进程 `schedule.ts` 与 `src/types.ts` 同步）；③ 快照 `pendingUi` 含该 run 全部挂起项（顺序稳定），UI 显示第一个并在 >1 时提示还有多少个；④ `uiResponse(runId, response)` 要求 `response.id` 等于该 run 某挂起请求 id，否则抛「审批请求已失效或已处理」；转发时强制 `type:"extension_ui_response", id`；移除该项后仍有挂起则保持 waiting，无则回 running；⑤ 运行结束/取消/停止清理该 run 全部挂起；⑥ 自动化忽略 `notify/open_url/setStatus/setWidget/setTitle/set_editor_text`（不报错、不进入 UI 状态）；⑦ `ask` 启用后自动化可响应 `ask`；⑧ 更新/新增自动化测试 | 并发审批会覆盖并导致运行卡住或误判；与 `docs/prd-automation.md` 约定对齐 |
| FR-07 | 多语言与可访问性（横切） | ① 所有新增可见 UI 文案加入 `src/locales/{zh-CN,zh-TW,en,ja,ko,ru,ar}.ts` 并在 `tests/i18n.test.cjs` 通过；协议值/omp 选项 label 不翻译；② 新组件/交互遵循既有 `--wb-*` token、`dialog-*`/`form-dock-*` 类与简约层级，不新增依赖/状态库；③ 弹窗 `role="dialog" aria-modal`、焦点管理、Escape、焦点可见；④ 无新 electron i18n 文案（本轮无新主进程用户文案） | 7 语言一致性是仓库硬约束；可访问性覆盖新增输入与键盘交互 |

### P1（延后，本轮不实施；保留设计）

| 编号 | 需求 | 延后理由 |
|---|---|---|
| FR-P1-01 | 计划审批内嵌预览：新增 `ompbuddy:fs:read-plan`（仅允许读取 `APP_PATHS.agentDir` 内真实路径、`.md`、大小上限），在审批卡内 `<details>` 展开只读内容 | 需新增主进程 IPC 与路径安全校验；本轮用系统打开 `.md` + 复制路径已可完成审查与修改（`omp` 批准时读取最新文件，`rpc-plan.ts:318`） |
| FR-P1-02 | 审批绑定工具名：解析 `parentToolCallId || toolCallId` 从当前消息 tool call 块查 `toolName`，在审批标题显示「待审批工具」 | 当前审批标题 `prompt.full`（`approval.ts:927-975`）已含工具名与参数；仅在消息未就绪时降级；非阻塞 |
| FR-P1-03 | 自动化 waiting 通知节流（每 run 0→1 挂起才发一次系统通知） | 体验优化，不阻塞正确性 |

### P2（更后可做）

| 编号 | 需求 | 说明 |
|---|---|---|
| FR-P2-01 | `editor` 的 `promptStyle` 单行/紧凑视觉 | 仅视觉；协议保留值 |
| FR-P2-02 | `booldeck` 卡片保留列表/代码/段落结构 | 当前卡片 `textContent` 压平（`htmlForm.ts:311-334`）；ask 工具已拒绝坏 deck，简单 yes/no 可用 |
| FR-P2-03 | `select`/`confirm`/`input` 超时倒计时展示 | 服务端超时立即发 `cancel`；倒计时需本地计时与取消竞态，收益低 |
| FR-P2-04 | `notify` toast 标题本地化/去重 | 现有标题固定 `"omp"`，不阻塞 |
| FR-P2-05 | form 富图形渲染（SVG/Mermaid/图片/富文本样式） | 需渲染依赖或安全 SVG 清洗，本轮不做；保留 `pre`/alt 降级 |
| FR-P2-06 | 清理 `optionDetails.label` 未用字段 | 协议不发送 label（`rpc-types.ts:865-868`） |

## 5. 详细功能需求

### 5.1 FR-01 表单约束、校验与提交（`htmlForm.ts`、`HtmlFormDialog.tsx`、`ExtensionDialog.tsx`）

**输入与解析**

- 扩展 `FormChoiceField`（radio/checkbox 组、select）与 `FormTextField`（input/textarea）：
  - `required: boolean`：radio/checkbox 组对组内任一控件 `required` 取或（对齐 `parse.ts:684`）；select/input/textarea 取自身 `required` 属性。
  - TextField 增加 `min?: number`、`max?: number`、`minLength?: number`、`maxLength?: number`、`pattern?: string`（对齐 `parse.ts:630-720` 与 `numberAttr` 语义：空/非有限数字视为未设置；`pattern` 保留原始字符串，空/非法编译时忽略）。
- label 回退对齐：文本字段无 label 时用 name 转为词组（`sentry_dsn → sentry dsn`，`parse.ts:#nameLabel`）；选项无 label 回退 `value`/name。
- `buildFormData` 保持现有输出形状（hidden 在前；radio/单选 select/单 checkbox → 单值，缺失则不发；checkbox 组/多选 select → 数组；text → string；card → boolean，跳过未作答与无名 card；禁用选项不提交）。数字/range 仍可发送字符串（`parseFormText` 会归一为数字，`rpc-mode.ts:1457-1465`），不做额外转换。

**校验语义（镜像 `tools/html-form/data.ts:117-149`，但文案本地化）**

新增纯函数 `validateField(form, state, fieldIndex): FormFieldError | undefined` 与 `validateForm(form, state)`，错误码：

| 条件 | 错误码 | 7 语言 key 建议 |
|---|---|---|
| 必填选择为空（undefined 或 `[]`） | `required`（非数组）/ `chooseAtLeastOne`（数组） | 「此项必填」/「请选择至少一项」 |
| 文本框 trim 后为空 | `required`（仅 required 时；可选字段跳过后续校验） | 「此项必填」 |
| number/range 非有限数 | `notANumber` | 「请输入数字」 |
| number/range 小于 min / 大于 max | `min` / `max` | 「不能小于 {min}」/「不能大于 {max}」 |
| 长度（原始文本）小于 minlength / 大于 maxlength | `minLength` / `maxLength` | 「至少输入 {minLength} 个字符」/「最多输入 {maxLength} 个字符」 |
| type=email 不匹配 `/^[^\s@]+@[^\s@]+$/` | `email` | 「请输入有效的邮箱地址」 |
| type=url 不满足 `URL.canParse`（不可用时等价 `new URL`） | `url` | 「请输入完整的 URL」 |
| `pattern` 存在且 `new RegExp("^(?:"+p+")$","v")` 可编译但测试失败 | `pattern` | 「需匹配 {pattern}」 |

- 顺序与短路对齐 `fieldError`：先空值，再数字格式，再 min/max，再长度，再 email/url，再 pattern；非法 `pattern` 忽略；booldeck card 不校验（可跳过）。
- **不硬拦截提交**：omp RPC 服务端不校验这些规则，TUI 也只标记但允许提交（`rpc-mode.ts:1493`、`model.ts:769-780`）。UI 不发送非法结构（未知字段/类型/禁用项由解析器和 `buildFormData` 保证排除）。

**交互与状态（`HtmlFormDialog`）**

- 布局沿用现有 `.form-dock`：头部问题/页码/关闭，正文 `.form-dock-body` 分段/text/card/field，底部提交。新增：
  - 行内错误 `.form-dock-error`（`--wb-text-danger`，12px，`role` 由 `aria-describedby` 关联）；首次打开不显示空必填错误。
  - 字段「touched」集合：文本框 blur 后加入；选择/下拉发生变更即加入；点击「上一步/下一步」时把当前页控件加入；首次点击有错误的提交时全部加入。
  - 提交按钮状态机：
    - `errors.length === 0`：点击即 `onSubmit(buildFormData(form, state))`。
    - `errors.length > 0 && !confirmSubmit`：不调用 onSubmit；标记全部 touched；切到首个错误字段所在页并聚焦该控件；保留 WorkBuddy 圆形箭头按钮，但 `aria-label`/`title` 变为「仍然提交」，并显示摘要警告行「仍有 {count} 项未通过校验，点击「仍然提交」继续」。
    - 再次点击「仍然提交」：`onSubmit(buildFormData(form, state))`（当前数据，规则破坏照发，对齐 TUI 与 RPC 实际语义）。
    - 任意字段编辑后 `confirmSubmit=false`（若错误清零按钮恢复「提交」）。
  - `busy` 时禁用所有输入/按钮并隐藏/冻结错误变更；Escape 触发 `onCancel`（busy 除外）。
- 可访问性：
  - 卡片保持 `role="dialog"`、`aria-label={question}`（不设 aria-modal，作为底部停靠卡）。
  - 文本/textarea/select 用 `<label htmlFor>` + 稳定 id（如 `form-field-{index}`）；radio/checkbox 组用 `role="radiogroup"|"group"` + `aria-labelledby`；按钮已有 `role`/`aria-checked`；错误文本 id 与 `aria-describedby` 关联；文本框/组设置 `aria-invalid`；`aria-required`。
  - 打开时聚焦当前页首个可操作控件（无则提交按钮）；切换页后聚焦首个错误（若有）否则该页首个控件。
- 纯文本/仅 hidden 表单：
  - `ExtensionDialog` 的 form 分支改为：只要 `parseFormHtml` 得到可渲染内容（`sections` 有 title/blocks、`fields`、`cards`、`hidden` 任一）就渲染 `HtmlFormDialog`；`HtmlFormDialog` 允许无字段页面，提交发送 `buildFormData`（含 hidden，可能为 `{}`）。完全空 HTML/解析失败仍显示「不支持的交互请求」并取消。
- 响应与超时：
  - 提交：`{ type:"extension_ui_response", id, data: Record<string, unknown> }`；取消/关闭：`{ type:"extension_ui_response", id, cancelled: true }`。
  - 不发送 `timedOut`（host 无本地计时器）；omp 超时发 `cancel` 帧，宿主移除挂起对话框并关闭；ask 服务端随后按 `defaultFormData`/超时规则处理。
  - `send` 失败（内核已退出/IPC 错误）保留对话框并 toast 错误；成功后关闭。服务端 data 解析失败没有回传通道，靠 shape 约束规避（见风险）。

**边界**

| 情况 | 行为 |
|---|---|
| 可选文本框留空 | 不发错误；提交时按 `buildFormData` 原样（`""` 或被省略）发送；文本字段实际总会发送 `""`（对齐 `defaultFormData` 语义） |
| 纯空白必填文本 | 视为空错误 |
| 禁用选项/已选项被禁用 | 不可选择；提交数据过滤禁用项 |
| 同 name 多种控件形状 | 沿用现有 last-wins 覆盖 + 服务端规则；不专门支持（记录为已知边界） |
| 非法 `pattern` / 不支持的 input type | 忽略 pattern；type 回退 `text`（已有 `INPUT_TYPES` 逻辑） |
| 提交后仍有错误 | 允许发送；RPC 19.8.16 接受；未来若 vendor 改为强校验则须改为硬拦截（风险 R-1） |
| card 无 name / 跳过 | 不出现在 data；跳过即无条目 |
| 表单只有说明文字 | 渲染正文 + 提交按钮，提交 hidden/`{}` |

### 5.2 FR-02 select / 审批 / 计划上下文（`ExtensionDialog.tsx`、`uiRequest.ts`）

**协议字段**

- `parseUiRequest` 新增：`planFilePath?: string`、`parentToolCallId?: string`、`timeout?: number`（types 同步；`timeout` 仅保留不用于本地计时）。保留 `toolCallId`、`approval`、`selectionMarker`、`checkedIndices`、`markableCount`、`initialIndex`、`optionDetails[].description`。
- 忽略/不实现：`optionDetails[].label`（协议不发）。

**select 行为**

- 选项行分类：`markable = index < markableCount`（缺省 `markableCount = options.length`）。仅 markable 行渲染 `checkbox`/`radio` 标记；非 markable 行是动作行：不渲染复选框，显示右箭头，可用同款行样式；点击任何行均 `send({ value: option })`（包括动作行），保持「立即回传、omp 重发」协议约定。
- `checkedIndices` 为唯一勾选状态来源（缺省空）；`checked` 仅用于 markable 行；提示计数过滤 `< markableCount`。`selectionMarker==="checkbox"` 时保留底部提示（可标记动作区分）：有动作行用「已选择 {size} 项，点击底部操作项完成选择。」，否则「点击选项继续。」；`radio` 或普通 select 不显示该提示。
- 焦点与键盘：维护 `activeIndex = clamp(initialIndex ?? 0, 0, options.length-1)`；挂载后聚焦该行按钮（`ref` 存按钮列表）。`ArrowUp/ArrowDown/Home/End` 移动 active 并 focus（不发送）；`Enter`/`Space` 触发当前行（等同点击）；`Escape` 取消；鼠标悬停只更新 active 视觉，不改变已发值。无选项时显示空态并允许取消。
- 多行标题：`.dialog-title` 增加 `white-space: pre-wrap; word-break: break-word; align-items: flex-start;`，卡片最大高度滚动（已有 `max-height`）；审批/计划预览完整可见。
- `approval`：保留盾牌图标；在选项下方显示提示「选择任意非批准项或关闭均视为拒绝」（`t()`），点 X / Escape / 取消均回 `{cancelled:true}`（omp 解析为 deny，`approval.ts:1289-1294`）。
- 计划审批：当 `planFilePath` 为非空字符串时，在选项前显示一行计划文件区：显示 basename（`title` 为完整路径）、按钮「查看计划文件」调用 `api.openPath(planFilePath)`（失败 toast 错误）、「复制计划路径」写剪贴板（成功 toast，失败 toast）；不改变选项回传值（仍以精确选项 label 回复）。

**响应与边界**

- 选中：`{type:"extension_ui_response", id, value: option}`；取消：`{cancelled:true}`。`confirm`：`{confirmed:boolean}`；`input`：`{value:string}`（`secret` 已用 password 输入框）；`editor`：`{value:string}`（保持 textarea；`promptStyle` P2）。
- 同一时间展示队列首项（沿用 App `pendingUi`）；`cancel {targetId}` 精确移除对应项。
- 重复点击由 `submitting` 防抖；`send` 失败保持对话框并 toast。

### 5.3 FR-03 启用扩展 `ask`（`kernel.ts`、`ExtensionDialog.tsx`）

- 内核初始化：在 `OmpKernel.onFrame` 收到 `ready` 帧（已发送 `negotiate_protocol`，`kernel.ts:270-277`）后发送 `{ type: "set_ask_dialog", enabled: true }`，10s 超时，`.catch(() => {})`；不等待响应、不阻塞 `ready`/`start()`。对交互内核与自动化内核一律生效（均在 `OmpKernel` 内）。不传 `PI_RPC_EMIT_TITLE`。
- 回退：`App` 继续接受 `select/confirm/input/editor/ask/form`；若老版本服务端返回失败响应（`set_ask_dialog` 失败），扩展回退到 `select/editor`，OmpBuddy 无需感知。
- `ask` 渲染：
  - 解析 `questions`：`id, question, header?, options[{label, description?, preview?}], multi?, recommended?`；保留顺序与原始 id。
  - 每问题渲染：`header`（可选，小号 eyebrow 文案）→ `question` → 选项列表（`dialog-option` 行，点击切换；单选互斥，多选可多；多选/单选用 checkbox/radio 标记与 `aria-checked`）→ 推荐项徽标（沿用「推荐」）→ `preview`（`<details>` 摘要「预览」+ 等宽文本，仅存在时）→ 自由输入（占位「或输入自定义回答」，空则忽略）。问题无选项时只显示自由输入。
  - 提交时构造 `answers`：按请求 question 顺序；`id` 原样；`selectedOptions` 为精确 option label 且不重复；单选若 `customInput.trim()` 非空则 `selectedOptions: []`；`customInput` 仅非空时附带。空/取消分别 `{answers}`/`{cancelled:true}`。
  - `cancel` 帧关闭（超时/中止由 omp 发）；不本地倒计时。`timeout` 字段保留不展示。
  - 非法/空问题列表：解析出 0 题时显示空态（提交禁用）并只提供「取消」；不抛出。`submitting` 防重；失败 toast 保留。

### 5.4 FR-04 Presentation（`App.tsx`、新 `extensionPresentation.ts`/组件、CSS）

**状态与作用域**

```ts
// src/lib/extensionPresentation.ts
export interface ExtensionWidgetEntry { placement: "aboveEditor" | "belowEditor"; lines: string[] }
export interface ExtensionPresentationState {
  statuses: Record<string, string>;
  widgets: Record<string, ExtensionWidgetEntry>;
}
```

- App 维护 `presentationByWorkspace: Record<string, ExtensionPresentationState>`（用现有路径规范化键），只处理 `extension_ui_request`：
  - `method === "setStatus"`：`statusKey` 非空字符串；`statusText` 为 `undefined`（字段缺失/非字符串）时删除该 key；为字符串（含空串）时写入。
  - `method === "setWidget"`：`widgetKey` 非空；`widgetLines === undefined` 删除；为字符串数组时写入（非数组/含非字符串忽略以防注入）；`widgetPlacement === "belowEditor"` 否则默认 `"aboveEditor"`；同 key 直接替换（位置随之更新）。
  - `method === "set_editor_text"`：`text` 须为字符串；仅当 `samePath(frameWorkspace, currentRef.current.workspace || activeWorkspaceRef.current)`、`viewRef.current === "chat"`、`!isNewTaskViewRef.current`、`sessionModeRef.current === "chat"` 且该工作区非会话加载中时 `setInput(text)`；不聚焦输入框、不追加（覆盖草稿，对齐 `setEditorText`）；否则忽略。
  - `setTitle`：不处理（默认不发出；不开启 env）。
  - `setWorkingMessage`：协议 RPC no-op，不处理。
- 清理：`kernel-exit`/`dispose` 删除对应 workspace 条目；切换会话（`loadSessionHistory`/`openSession`/`startNewTask` 对目标 workspace 清空）、进入 CLI 重置等清空相关条目；避免把旧会话状态带入新会话。

**渲染**

- 新组件 `ExtensionPresentation`：
  - 上方区域：按插入顺序渲染 `aboveEditor` widget 卡片（`.extension-widget`），再渲染状态行（`.extension-status-row`，各 key 以「·」分隔，空字符串不显示但仍保留 key）；无内容返回 `null`。
  - 下方区域：按插入顺序渲染 `belowEditor` widget。
  - widget：纯文本行（每行 `.extension-widget-line`，`white-space: pre-wrap`，`word-break: break-word`），无 Markdown/HTML；容器 `max-height: 160px; overflow-y: auto`。status：12px、`--wb-text-tertiary`、可换行；长文本 `title` 悬停全文。
  - 在 `App.tsx` 的 `ChatView` children 中按序放置：`ExtensionPresentation(above)` → `GoalLoopBar` → `Composer` → `ExtensionPresentation(below)`；仅在 chat 视图显示；`.chat-composer-area > *` 已有统一宽度约束（`app.css:2299-2304`）。
- 自动化/新任务/设置页不渲染也不保存 presentation；自动化忽略这些帧（见 5.6）。

### 5.5 FR-05 open_url 复制体验（`openUrl.ts`、`App.tsx`、`ProviderPanels.tsx`、`models-v2.css`）

- 新纯 helper `parseOpenUrlFrame(frame): OpenUrlInfo | null`：
  - 仅 `method === "open_url"` 且 `url` 为非空字符串时有效；`instructions?: string`；`copyTarget = (launchUrl 非空字符串 ? launchUrl : url)`；`openTarget = copyTarget`；`canOpen = /^https?:\/\//i.test(openTarget)`（安全边界与 `electron/main.ts:2398-2405` 一致）。
  - 复制统一复用 `window.ompbuddy` 现有 `api.writeClipboard(text)` IPC（返回 `IpcResult`，不依赖渲染层 clipboard 权限）；失败由调用方 toast，不新增桥接方法。
- `App.handleFrame`：
  - 保持现有自动打开系统浏览器（仅 `canOpen` 时调用 `api.openExternal`，失败 toast 警告）；
  - 增加 toast：标题 `t("授权链接")`，消息 `instructions || copyTarget`，action `{ label: t("复制链接"), onClick: 复制成功→toast 成功/t("已复制链接"), 失败→toast 错误 }`；6s 自动消失但登录弹窗内仍有持久入口。
- `LoginHelperOverlay`（`src/components/models-v2/ProviderPanels.tsx`）：
  - 在现有 effect 中订阅 `api.onFrame`，过滤 `frame.type === "extension_ui_request" && frame.method === "open_url"` 且 payload.workspace 与传入 `workspace` 规范化相等（Windows 大小写/斜杠）；解析后保存 `openUrl` 状态（新 open_url 替换旧值）；卸载/providerId 切换时清理。
  - 等待状态渲染 `.mdl-auth-link` 框：标签「授权链接」、`instructions`（若有）、链接文本（`copyTarget`，可选择、`title` 全 URL）、按钮「复制链接」「打开」（`canOpen` 才显示或禁用；打开失败 toast）。成功/关闭时随 overlay 卸载。
- 说明：当前 RPC 只有 login 会发 `open_url`（`rpc-mode.ts:3434-3445`），因此入口定位在登录 overlay；若未来扩展也能发，`App` 的 toast 复制仍可用，overlay 不受影响。

### 5.6 FR-06 自动化挂起请求（`runner.ts`、`service.ts`、`schedule.ts`、`types.ts`、`AutomationsView.tsx`）

**协议处理（runner）**

- `extension_ui_request`：
  - `select|confirm|input|editor|ask|form` 且 `id` 非空字符串：解析不在此处，原样加入有序挂起表 `pending: Map<requestId, frame>`（保持插入顺序）；首次进入调用 `addPendingUi(frame)`，run `update({status:"waiting"})`。若已有挂起只增加，新请求也会通知一次？服务层按 waiting 转换发通知（P1 节流；本轮至少状态正确）。
  - `cancel` 且 `targetId` 命中 `pending`：删除该项并 `removePendingUi(targetId)`；若 `pending.size === 0` 且 run 仍等待则 `update({status:"running"})`；未命中忽略。
  - `notify/open_url/setStatus/setWidget/setTitle/set_editor_text`：忽略（不改变 pending/状态/不弹窗）；`notify` 原有约定保持。
  - 其他未知 method：忽略（向前兼容）。
- `finally`：`clearPendingUi()`（清空该 run 全部），`registerRespond(null)`。
- `RunnerContext` 调整（实现可保留兼容别名，但最终测试只依赖新语义）：
  - `addPendingUi(frame)`、`removePendingUi(requestId)`、`clearPendingUi()`（替代单帧覆盖 `setPendingUi(frame|null)`）。

**服务与快照**

- `AutomationPendingUi` 增加 `requestId: string`（取 `frame.id`）；`schedule.ts:81-86` 与 `src/types.ts:1504-1509` 同步。
- `AutomationService`：按 run 保存 `AutomationPendingUi[]`（或 `Map<runId+requestId>`），`snapshot()` 展平为有序数组（同 run 按到达顺序）；`uiResponse(runId, rawResponse)`：
  - 校验 rawResponse 为对象且 `typeof rawResponse.id === "string" && rawResponse.id`，否则抛「审批请求已失效或已处理」；
  - 查该 run 匹配 `requestId` 的挂起项，不存在抛同错误；`active.runId !== runId` 或无 `respond` 抛「运行已结束，无法响应」；
  - 转发 `{ ...rawResponse, type: "extension_ui_response", id: pending.requestId }`；移除该项；若该 run 仍有挂起则保持 `waiting`，否则 `applyRunUpdate(runId,{status:"running"})`；
  - 保留既有删除自动化/结束运行/停止时清理挂起项；删除自动化中途失败时回滚挂起列表。
- `AutomationsView`：`pendingUi[0]` 展示（沿用 `ExtensionDialog`，key = `${runId}:${requestId}`）；当同一 run 或全局挂起数 `>1` 时在对话框上方或页面提示「还有 {count} 个待处理请求」；响应回调传 `onUiResponse(runId, response)`，由 service 按 id 匹配。`refreshAutomations` 的等待 toast 仍按 runId 去重。

### 5.7 FR-07 多语言、视觉与无障碍约定

- 新增 key（须同时写入 7 个 locale 文件；已存在可复用：`复制链接`、`打开`、`打开失败`、`复制失败`、`取消`、`提交`、`上一步`、`下一步`、`已复制`、`需要你回答几个问题`、`推荐`、`或输入自定义回答`、`不支持的交互请求`、`取消请求`）：
  - 校验：「此项必填」「请选择至少一项」「请输入数字」「不能小于 {min}」「不能大于 {max}」「至少输入 {minLength} 个字符」「最多输入 {maxLength} 个字符」「请输入有效的邮箱地址」「请输入完整的 URL」「需匹配 {pattern}」「仍有 {count} 项未通过校验，点击「仍然提交」继续」「仍然提交」。
  - 审批/计划/ask：「选择任意非批准项或关闭均视为拒绝」「查看计划文件」「复制计划路径」「已复制计划路径」「待审批工具：{tool}」（P1 预留可后加）「预览」。
  - 链接：「授权链接」「已复制链接」（可将 `复制链接` 复用于按钮/action，已有）。
  - 自动化队列：「还有 {count} 个待处理请求」。
- 视觉：只使用现有 `--wb-*` 变量与 `dialog-*`/`form-dock-*`/`mdl-*` 类体系；错误文字用现有 danger token；新增 `.form-dock-error`、`.form-dock-warning`、`.extension-*`、`.mdl-auth-link` 少量样式；不新增高保真装饰、不新增主题色。会话交互弹窗（select/confirm/input/editor/ask/表单）必须限制在当前会话区域：覆盖层避让左侧栏与标题栏，表单停靠卡从侧栏右侧起算，只阻塞当前会话操作；左侧栏始终可切换其他会话，切走后旧会话弹窗不显示于新会话。背景模糊只保留给设置/全局搜索等大型全窗口遮罩（`.modal-overlay.is-blurred`）；会话交互弹窗与其他紧凑弹窗只用半透明变暗遮罩，不使用 `backdrop-filter`。
- 无障碍：所有可点击行/按钮有可读名称；组有 `role`/`aria-labelledby`；错误 `aria-invalid`/`aria-describedby`；对话框 `role="dialog"`（overlay 加 `aria-modal="true"`）；Escape 取消；挂载聚焦首控件/`initialIndex`；`busy` 禁用；键盘可完成 select/表单/确认/输入/ask。
- 组件状态：loading/submitting 禁用 + spinner/文案已有；错误保持对话框；空态（无选项/空问题）显示说明并提供取消。

## 6. 数据与类型变更

```ts
// src/types.ts — ExtensionUiRequest 补齐协议字段
export interface ExtensionUiRequest {
  // ...现有字段
  planFilePath?: string;
  parentToolCallId?: string;
  timeout?: number;
}

// src/types.ts — 自动化挂起（与 electron/automations/schedule.ts 同步）
export interface AutomationPendingUi {
  runId: string;
  automationId: string;
  workspace: string;
  requestId: string;
  frame: Record<string, unknown>;
}

// src/lib/htmlForm.ts — 解析新增约束
export interface FormChoiceField { /* ...现有 */ required: boolean; }
export interface FormTextField {
  /* ...现有 */ required: boolean;
  min?: number; max?: number;
  minLength?: number; maxLength?: number;
  pattern?: string;
}
export type FormFieldErrorCode =
  | "required" | "chooseAtLeastOne" | "notANumber" | "min" | "max"
  | "minLength" | "maxLength" | "email" | "url" | "pattern";
export interface FormFieldError { code: FormFieldErrorCode; value?: number | string }
export function validateField(form: ParsedHtmlForm, state: FormState, fieldIndex: number): FormFieldError | undefined;
export function validateForm(form: ParsedHtmlForm, state: FormState): Record<number, FormFieldError>;

// src/lib/extensionPresentation.ts（新）
export interface ExtensionWidgetEntry { placement: "aboveEditor" | "belowEditor"; lines: string[] }
export interface ExtensionPresentationState { statuses: Record<string, string>; widgets: Record<string, ExtensionWidgetEntry> }
export function applyPresentationFrame(state: ExtensionPresentationState, frame: Record<string, unknown>): ExtensionPresentationState;
export function emptyPresentation(): ExtensionPresentationState;

// src/lib/openUrl.ts（新）
export interface OpenUrlInfo { url: string; launchUrl?: string; instructions?: string; copyTarget: string; canOpen: boolean }
export function parseOpenUrlFrame(frame: Record<string, unknown>): OpenUrlInfo | null;
```

- 不新增持久化设置、不新增 IPC 通道（P0）；不修改 `vendor/oh-my-pi`。

## 7. 文件影响清单

| 文件 | 变更 | 关键符号/位置 |
|---|---|---|
| `electron/omp/kernel.ts` | ready 后发送 `set_ask_dialog`（10s 超时 catch） | `OmpKernel.onFrame` ready 分支（`:270-277`） |
| `src/types.ts` | `ExtensionUiRequest` 补字段；`AutomationPendingUi.requestId` | `:1358-1382`、`:1504-1509` |
| `src/lib/uiRequest.ts` | 解析 `planFilePath/parentToolCallId/timeout` | `parseUiRequest` |
| `src/lib/htmlForm.ts` | 约束解析、校验函数、无名 card 跳过、label 回退 | `FormChoiceField/FormTextField`、`processControl`、`buildFormData`、新增 `validateField/validateForm` |
| `src/lib/extensionPresentation.ts`（新） | presentation 状态 reducer | `applyPresentationFrame`、`emptyPresentation` |
| `src/lib/openUrl.ts`（新） | open_url 解析/目标选择 | `parseOpenUrlFrame` |
| `src/bridge.ts` | 复用既有 `writeClipboard`，无需改动 | — |
| `src/components/HtmlFormDialog.tsx` | 行内校验、两段提交、焦点/键盘/ARIA、无字段表单、Escape | `touched`、`confirmSubmit`、字段渲染 |
| `src/components/ExtensionDialog.tsx` | select 标记动作行、键盘/焦点/Escape、审批提示、计划按钮、ask header/preview、form 分支放宽、role/aria | select/ask/form 分支、`parseQuestions`、`send` |
| `src/components/ExtensionPresentation.tsx`（新） | 状态行与上下 widget 渲染 | `ExtensionPresentation` |
| `src/App.tsx` | 处理 presentation、`set_editor_text`、open_url copy toast、渲染 presentation；清理时机 | `extension_ui_request` 分支（`:1872-1912`）、`cancelPendingUi`/会话切换/清除、ChatView children |
| `src/components/models-v2/ProviderPanels.tsx` | `LoginHelperOverlay` 订阅 open_url 并渲染内联链接框 | `LoginHelperOverlay`（`:996+`） |
| `src/styles/app.css` | `.dialog-title` pre-wrap、`.form-dock-error/.form-dock-warning`、`.extension-*`、notice/队列提示样式 | 现有样式段 |
| `src/styles/models-v2.css` | `.mdl-auth-link` 少量样式 | 模型设置样式 |
| `src/components/AutomationsView.tsx` | 多挂起计数提示；继续用首项 `pendingUi[0]` | `:194,294-295,659-672` |
| `electron/automations/runner.ts` | 挂起队列、按 id 取消、表现层忽略、回调 API | `:23-24,360-415,684` |
| `electron/automations/service.ts` | 多挂起存储、`requestId`、响应 id 校验、状态切换/清理 | `:65,126-128,391-411,631-648` |
| `electron/automations/schedule.ts` | `AutomationPendingUi.requestId` | `:81-86` |
| `src/locales/{zh-CN,zh-TW,en,ja,ko,ru,ar}.ts` | 新增文案 key（7 份一致） | i18n 字典 |
| `tests/html-form.test.cjs`、`tests/html-form-dialog.test.cjs`、`tests/automations.test.cjs` | 更新/新增测试 | 见 §9 |
| `tests/ui-request.test.cjs`、`tests/extension-dialog.test.cjs`、`tests/extension-presentation.test.cjs`、`tests/open-url.test.cjs`（新） | 新增测试 | 见 §9 |

**明确不改**：`vendor/oh-my-pi/**`、`electron/i18n.ts`（本轮无新主进程文案）、`src/bridge.ts`/`electron/preload.ts`（P0 无新 IPC）、`docs/` 其他文件（除本 PRD 外）。

## 8. 实施任务拆分（5 个有序任务）

| 任务 | 内容 | 依赖 | 可独立验证的验收 |
|---|---|---|---|
| **T1 协议接入与 ask 启用** | `uiRequest.ts`/`types.ts` 补字段；`kernel.ts` ready 后发送 `set_ask_dialog`；新增 `openUrl.ts`/`extensionPresentation.ts` 纯逻辑（若团队按模块拆也可放 T4/T3，但接口在 T1 冻结） | 无 | `npm run typecheck`；新增 `tests/ui-request.test.cjs`、`open-url.test.cjs`、`extension-presentation.test.cjs` 通过；dev 内核日志可见 `set_ask_dialog` 响应成功或无害失败；回退路径仍处理 select/editor |
| **T2 表单约束与校验交互** | `htmlForm.ts` 约束解析/校验/无名 card；`HtmlFormDialog.tsx` 行内错误、两段提交、焦点/ARIA/Escape、无字段表单；`app.css` | T1（类型） | 更新 `tests/html-form.test.cjs` 与 `html-form-dialog.test.cjs` 通过；手动/组件验证：错误提示、首次点击不提交、第二次「仍然提交」提交、纯文本/仅 hidden 表单可提交、无错误一次提交、Esc/键盘可达 |
| **T3 对话框交互与 presentation 渲染** | `ExtensionDialog.tsx` select 标记/键盘/审批/计划按钮、ask header/preview、form 分支放宽、dialog ARIA；`ExtensionPresentation.tsx` + `App.tsx` 状态/render/set_editor_text/清理；样式 | T1、T2（form 组件） | 新增 `tests/extension-dialog.test.cjs`、扩展 presentation 组件测试通过；dev 实测：多行审批标题换行、计划按钮打开/复制、键盘选择/Esc、状态/widget/编辑框写入与切换会话清理、`setTitle` 无变化 |
| **T4 open_url 复制与登录横幅** | `App.tsx` open_url toast copy + 自动打开保持；`ProviderPanels.tsx` LoginHelperOverlay 订阅并渲染 `.mdl-auth-link`；`models-v2.css` | T1（helper）、T3（App 修改顺序） | `open-url` 单测通过；dev/隔离 `OB_HOME`：登录触发 open_url 时浏览器打开、toast 有复制、overlay 内链接与说明可复制/打开、失败 toast、关闭后清理 |
| **T5 自动化挂起队列** | `runner.ts`/`service.ts`/`schedule.ts`/`types.ts`/`AutomationsView.tsx` 队列与 id 校验；更新既有自动化测试并新增多挂起/取消/表现层忽略用例 | T1（ask 启用注册）、T3（ExtensionDialog 复用） | `npm run build:debug && node --test tests/automations.test.cjs` 通过；dev 自动化等待确认：两个挂起按序显示、按 id 响应、cancel 只移除对应项、仍 waiting/running 状态正确、notify/status/widget/editor 不改变状态 |

> 主代理实施顺序：T1→T2→T3→T4→T5；完成后统一跑 `npm run typecheck`、`npm test`、`npm run build:debug`（UI/内核改动再 `npm run dev` 冒烟；`build:prod` 按仓库要求）。

## 9. 测试计划

### 9.1 单元测试（node:test）

- `tests/html-form.test.cjs`（扩展现有）：解析 `required/min/max/minlength/maxlength/pattern`（choice/select/textarea/input）；`validateForm` 全部错误码；空白必填；可选空值；number 非数字/min/max；pattern 锚定整串、非法 pattern 忽略；无名 card 被跳过；纯文本/仅 hidden 表单 `buildFormData` 输出；原有 radio/checkbox/select/booldeck 用例保持。
- `tests/ui-request.test.cjs`（新）：`planFilePath/parentToolCallId/timeout` 解析、缺失忽略、非法类型忽略。
- `tests/extension-presentation.test.cjs`（新）：`applyPresentationFrame` setStatus 设/清/空串、setWidget 增/替换/删除/放置位置切换、无关帧返回原引用或等值；非法类型忽略。
- `tests/open-url.test.cjs`（新）：`launchUrl` 优先、无 launchUrl、instructions、空 url 忽略、非 http(s) 标记 `canOpen=false`。
- `tests/i18n.test.cjs`：新增 key 后 7 语言 key/占位符一致性测试必须通过（已有检查）。

### 9.2 组件测试（转译 renderer TS + jsdom，沿用 `tests/html-form-dialog.test.cjs` 方式）

- `tests/html-form-dialog.test.cjs`（扩展）：
  - 必填/邮箱/pattern 错误在 touch 后显示；点击提交首次不调用 `onSubmit`，按钮变「仍然提交」并显示摘要；再次点击才提交当前数据；编辑后重置确认态；无错误一次提交。
  - 选择组 required、上一步/下一步触发 touch、分页首错误定位、Escape 调 `onCancel`、`busy` 禁用。
  - 无字段表单（文本/仅 hidden）渲染并可提交 hidden/`{}`；label/input 关联、`aria-invalid`/`aria-describedby` 断言。
- `tests/extension-dialog.test.cjs`（新）：
  - select：`markableCount` 后动作行无 checkbox 标记但点击发送 value；`checkedIndices` 权威；`initialIndex` 聚焦 + Arrow/Enter/Escape；`approval` 提示；多行 title 保留文本；`planFilePath` 按钮调用 `openPath`/复制并处理失败。
  - ask：header/preview/recommended 渲染；多选、单选+自由输入互斥；`answers` 顺序/id/label/customInput trim；`cancel` 行为；空 questions 安全。
  - form 分支：纯文本/仅 hidden 不再显示「不支持交互」；空 html 仍取消。
  - 对话框 `role/aria-modal` 与 Escape。
- `tests/extension-presentation.test.cjs`（可合并组件测试）：渲染 statuses/widgets 上下位置、空内容不渲染、纯文本不执行 HTML。

### 9.3 Electron 主进程 / 自动化测试

- `tests/automations.test.cjs`：更新 `promptRunContext` 与审批用例以匹配 `addPendingUi/removePendingUi/clearPendingUi` 或最终接口；新增：
  - 同 run 连续两条 `select` 均进入挂起队列，第一条响应后仍 waiting，第二条响应后完成；
  - `cancel {targetId}` 命中第一条时仅移除第一条，第二条仍可答；
  - 未知/过期 `response.id` 被拒绝，不转发内核；
  - 表现层帧（`notify/setStatus/setWidget/set_editor_text/open_url`）不改变 pending/状态；
  - `AutomationPendingUi` 快照含 `requestId`，顺序稳定；
  - 结束/中止清理全部挂起。
- `tests/core.test.cjs`：若实现改动涉及 kernel 纯逻辑（本轮仅 ready 分支发送命令，建议不改测试夹具；如加可测试 helper 则补单测）。无新 IPC。
- 既有 `tests/core.test.cjs`、`paths.test.cjs` 等应保持通过；`npm test` 构建 debug 后运行。

### 9.4 Dev 实测场景（`npm run dev`，隔离 `OB_HOME`）

1. **表单校验（ask 工具）**：用模型触发 `ask`（表单含 required/email/pattern/number/checkbox 组）→ 验证行内提示、首次点击出现「仍然提交」且未发送、二次提交后消息中出现结果；取消/Esc；纯文本/隐藏字段表单（用临时扩展或组件测试辅助）提交。
2. **select/审批/计划**：审批模式设为 `always-ask` 让 bash 调用触发审批 select → 标题换行、关闭=拒绝、键盘选择；`/plan` 进入 Ask 模式并让 `propose` 触发计划审批 → 显示预览、点击「查看计划文件」系统打开 `.md` 并可编辑、复制路径；批准后按最新文件执行（`rpc-plan.ts:316-322`）。
3. **presentation**：用不入库的临时 omp 扩展在会话事件中调用 `ui.setStatus/ui.setWidget/ui.setEditorText` 与 `ui.askDialog`（同时验证 `set_ask_dialog` 生效）→ 状态行/widget 上下位置/草稿写入；切换会话/新建任务后消失；`setTitle` 不改变会话标题；`ask` 渲染 header/preview/多选题并按协议回传。
4. **open_url**：对支持 OAuth 的 provider 点击登录 → 浏览器自动打开；toast 显示可复制；登录等待弹窗内持久显示链接与说明，复制/打开可用，失败路径有 toast。
5. **自动化队列**：创建 prompt 自动化（权限 `always-ask`），提示词让模型并行触发两个需要审批的工具调用/或临时扩展连续发两个对话框 → 自动化页第一个挂起显示、提示还有 1 个；按序响应后运行继续；取消其中一个不影响另一个；`notify/status` 不打断；30 分钟超时仍可中止。
6. **回归**：会话切换/工作区切换/新任务/CLI 切换不残留 status/widget/挂起框；7 种语言切换后新文案无 key 直出；窄屏 320–1440 下对话框/表单卡片/新样式不横向溢出。

## 10. 风险与回滚

| 风险 | 说明 | 缓解/回滚 |
|---|---|---|
| R-1 校验语义偏差 | rpc.md 声称无效 data 会使 ask 失败，19.8.16 实现不校验规则；若未来 vendor 改为强校验，两段确认后发送的数据会被服务端拒绝 | 本轮按实现裁决（提示 + 二次确认，不硬拦截）；保留 `validateForm` 作为唯一校验点，未来改硬拦截只需在提交分支前禁止发送；回滚即移除校验 UI（不影响协议） |
| R-2 `set_ask_dialog` 改变扩展交互路径 | 之前扩展 `ui.askDialog` 走 `select/editor`；启用后走 `ask`，若 ask UI 有遗漏（header/preview/多选/自定义输入）会退化 | ask UI 全字段实现 + 单测；保留 `select/editor` 处理；命令失败 catch 忽略；回滚删除 kernel 发送命令即可恢复旧路径 |
| R-3 计划文件打开 | `api.openPath` 允许任意 `.md` 由系统应用打开；审批期间用户可能编辑文件（omp 批准时读取最新内容，符合设计）；文件不存在/无默认编辑器会失败 | 仅显示 `planFilePath` 非空时按钮；失败 toast 且保留复制路径；安全扩展名校验沿用 `main.ts:223-236,2299-2316`；回滚移除按钮/解析字段即可 |
| R-4 presentation 状态残留/串会话 | 未清理会跨会话显示旧状态/widget；`set_editor_text` 误写后台工作区草稿 | 按工作区存储 + 会话切换/新任务/kernel exit 清理；`set_editor_text` 严格校验活动会话条件；不持久化；回滚移除 handler 无迁移 |
| R-5 自动化队列迭代与测试 | 修改 RunnerContext 回调与 `uiResponse` 语义可能影响既有自动化测试/UI 刷新；并发 respond/cancel 竞态 | 按 requestId 严格匹配，队列不覆盖；更新既有测试并补并发用例；删除/停止清理全部；保留旧 IPC 通道与 UI；回滚改回单 pending 会丢请求，须连同测试回退 |
| R-6 i18n / 可访问性回归 | 新 key 未同步 7 语言会使 `tests/i18n.test.cjs` 失败；新增 dialog role/焦点可能影响自动化 UI 测试 | 7 份字典同 PR 更新并跑 i18n 测试；复用现有 `.dialog-*`/`.form-dock-*` 样式，不改变既有 class 语义；回滚样式变更少 |
| R-7 open_url 登录订阅 | LoginHelperOverlay 与 App 同时监听帧，出现重复显示或帧早于 overlay 订阅 | overlay 只在自身生命周期内订阅、按 workspace+method 过滤，卸载清理；App 的 toast/自动打开仍兜底；回滚删除 overlay 订阅不影响自动打开 |

## 11. Out of scope（明确不做）

- `vendor/oh-my-pi/**` 任何修改（含 rpc.md 与实现不一致的文档修正）；协议 v1/v2 传输层改动。
- form 的 option notes、自由文本图片粘贴、`declinableFormDialog`/Decline、MCP elicitation、自动描述图片：RPC 响应类型与 context 不提供（`rpc-types.ts:1097-1108`；`rpc-mode.ts:1954-1982`；`rpc.md:1404`）。
- 表单 SVG/Mermaid/图片渲染、内联富文本样式、远程图片加载（需新依赖或安全清洗；保留 alt/pre 文本降级）。`booldeck` 卡片富内容保留结构列 P2。
- `setTitle`（终端窗口/标签标题语义；RPC 默认抑制，不开启 `PI_RPC_EMIT_TITLE`）、`setWorkingMessage`（RPC no-op）、自定义 footer/header/editor/component factory/raw terminal input/autocomplete/theme/tool expansion（`rpc.md:1554-1557`；`rpc-mode.ts:2071-2090`）。
- host tools（`set_host_tools/host_tool_call`）、host URI schemes、dictation/voice bridge：无产品需求与调用方，不接入。
- `select`/`confirm`/`input`/`ask`/`form` 的完整本地倒计时 UI（服务端计时并 `cancel`；仅 P2）。
- 自动化中的 presentation/notify/open_url（按既有约定忽略，不渲染状态/widget/编辑器）。
- 自动批准工具、放宽审批策略、修改审批模式语义。
- 同一表单同 name 多形状控件的完整 HTML 语义合并（沿用现有 last-wins + 服务端承接规则）。
- 计划审批内嵌预览 IPC、审批工具名绑定、自动化 waiting 通知节流（P1，本轮不排期）。

## 12. 待确认问题与一致性自检

**主理人审核修订记录（2026-01-01）**

- 已确认 PM 对 rpc.md 与 19.8.16 实现冲突的裁决：form 校验采用「行内错误 + 二次确认仍然提交」，不硬拦截，严格保证 `data` shape；保留 WorkBuddy 圆形提交按钮，二次确认时同步 `aria-label`/`title` 与警告文案。
- 复制统一走既有 `api.writeClipboard` IPC，不使用 `navigator.clipboard`，不新增桥接/IPC；`planFilePath` 打开继续使用既有 `api.openPath`（允许 `.md`）。
- `set_editor_text` 的活动会话判断使用真实 ref（`currentRef`/`activeWorkspaceRef`/`viewRef`/`sessionModeRef`/`isNewTaskViewRef`），并新增加载中保护。
- 会话交互弹窗按当前活跃会话作用域渲染：`ExtensionDialog` 覆盖层使用 `.extension-dialog-overlay` 避让标题栏与侧栏（布局变量 `--session-left-offset`，由侧栏可见性/宽度计算）；`activePendingUi` 仅匹配当前会话工作区。切换会话/新任务/CLI 只取消相关会话挂起请求，侧栏与其他视图始终可用。
- `ask` 空/非法问题列表只提供取消（禁用提交），避免发送空 answers；非空按原顺序/原 id 提交。
- 其余 P0 范围、任务拆分与验收标准通过；P1/P2/Out of scope 维持 PM 结论。

**已按代码事实做出的产品裁决（无需用户再答，如有异议请主理人修正）**

- Q-1（原候选 #1 矛盾）：`rpc.md:1497-1514` 说 host 必须让无效 data 失败，但 `rpc-mode.ts:1489-1494`、`ask.ts:694` 与 TUI `model.ts:769-780` 显示规则仅警告、提交仍发送。裁决：解析全部约束并显示行内错误，首次点击有错误转「仍然提交」二次确认，不硬拦截；同时严格保证 data 结构（字段名/类型/禁用项）。若主理人希望改为硬拦截，改 FR-01 提交状态机即可。
- Q-2：扩展 `ui.askDialog` 是否启用。裁决：启用（`set_ask_dialog`），保留 `select/editor` 回退，并补全 ask 渲染。

**仍存不确定性（低风险，已给默认方案）**

- U-1 `planFilePath` 在极少数情况下可能指向已被删除/移动的文件：默认 toast 错误并保留复制路径；P1 内嵌预览需新增受限 IPC（仅 `APP_PATHS.agentDir` 内 `.md`）。
- U-2 扩展审批的 `prompt.full` 标题来自 omp（英文、多行），本轮直接展示不翻译；如要求中文审批标题需另立需求（不改变回传的精确选项 label）。
- U-3 `LoginHelperOverlay` 订阅依赖帧中 `workspace` 与 props 的规范化比较；Windows 大小写/斜杠差异用一个共享规范化函数处理（已有路径比较逻辑可复用）。
- U-4 `ExtensionDialog` 的完整焦点陷阱未纳入（仅初始聚焦 + Escape + ARIA + 队列主对话框）；若无障碍审计要求严格 trap，可复用/抽取现有 `useDialogA11y`（`src/components/models-v2/a11y.ts`）作为后续小改。

**一致性自检**：本 PRD 与 `docs/prd-model-provider-v2.md`（open_url 复制/说明）、`docs/prd-automation.md`（按请求 id 响应、notify 忽略）口径一致；仅本文件新增/修改，未改动其他文档与代码。无冲突待确认项。