# OmpBuddy omp 能力包装 feat-plan 与自闭环实施循环

- 状态：P1–P12 全部 merged（`main` 同步至 `04c57f5`）；P13 精简方案已实施并实机验证（待合并）
- 创建：2026-12-31
- 分支：`Jayvinz/feat` → 每轮完成后 fast-forward 合入 `main` 并推送
- 已完成基线：模型角色矩阵 + Advisor 开关（`1a5bba6`，已合入 `main` 的 `7369638`）
- 本文件是**唯一进度真相源**：每完成一个 gate 立即更新 §2 进度表与 §6 进度日志；会话中断后按 §7 恢复。

## 1. 目标与原则

把 vendored omp 已有、但 OmpBuddy GUI 尚未露出或尚未包装的能力，按 Plan 逐个做成用户可感知的桌面体验。

约束：

- 优先复用 omp 原生 RPC / 事件 / 配置，不复制 omp 内部逻辑；需要补 RPC 时优先改 OmpBuddy 侧桥接，必须改 `vendor/oh-my-pi` 时记录到 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`。
- 每个 Plan 一轮闭环：调研 → PRD 审核落盘 → 实施到可交付 → 启动真实界面实测 → 代码审查修复 → 提交并合入 `main`。
- 一个 Plan 未达到验收标准，不进入下一个 Plan。
- 每轮改动尽量小、可独立回滚；不顺手做 Plan 外功能。
- 保持现有架构：`IpcResult<T>`、`window.ompbuddy`、每 workspace 一个 `OmpKernel`、`App.tsx` 状态机、`mdl-*`/现有组件约定。

## 2. Plan 总览与进度

状态值：`pending` → `researching` → `prd-review` → `implementing` → `live-test` → `review` → `merged`（`blocked` 仅在记录阻塞证据后使用）。

| ID | Plan | 优先级 | 状态 | PRD | 提交 | 备注 |
|---|---|---|---|---|---|---|
| P1 | Goal + Loop 自动任务面板 | P0 | merged | `docs/prd-goal-loop.md` | `dcacc53` | RPC `goal` + `/loop` + `goal_updated`/`loop_updated`；实机验证与复审修复完成 |
| P2 | TTSR 规则拦截事件卡 | P0 | merged | `docs/prd-ttsr.md` | `7c1d26b` | `ttsr_triggered` 事件已在 RPC；实机验证与复审完成 |
| P3 | 会话分叉 / 导出 / 分享 | P0 | merged | `docs/prd-session-ops.md` | `2ae5df5` | 会话信息弹层四分叉/导出/分享/摘要；实机验证与 key 残留修复完成 |
| P4 | 可审阅编辑：`ast_edit` + `conflict://` | P1 | merged | `docs/prd-reviewable-edits.md` | `5094e26` | `ast_edit` 待接受/接受拒绝 + 冲突卡；vendored `resolve_pending` RPC；实机验证完成 |
| P5 | Prewalk + 回退链可视化 | P1 | merged | `docs/prd-prewalk-fallback.md` | `87e259a` | 角色行备用链编辑 + Prewalk 省钱模式卡片；实机验证与未知键保留完成 |
| P6 | Memory 记忆中心 | P1 | merged | `docs/prd-memory-center.md` | `0d0e75e` | 记忆中心后端选择 + /memory 查看/统计/队列/整理/清空；实机验证完成 |
| P7 | 扩展 / Marketplace 中心 | P1 | merged | `docs/prd-extensions-marketplace.md` | `2708a16` | 能力中心扩展 tab：已安装启停/卸载、市场添加/更新/移除、可用插件搜索/安装；实机验证完成 |
| P8 | Vibe 模式（常驻 worker 团队） | P2 | merged（只读降级） | `docs/prd-vibe.md` | `ccc5aad` | `/vibe` RPC 不可达；解析 lifecycle + worker transcript 只读展示 tier/状态/输出，控制禁用并提示 |
| P9 | Autoresearch 指标面板 | P2 | merged | `docs/prd-autoresearch.md` | `cb3a3c2` | 结果库 bun helper + 聊天面板：目标/baseline/best/折线/最近运行，停止/继续/清空（确认） |
| P10 | 输入与消息增强（magic keywords + 内部 URL） | P1 | merged | `docs/prd-composer-polish.md` | `75c5713` | composer 5 关键词 chip（光标插入/可撤销）+ 7 类内部 URL 芯片（复制/打开面板） |
| P11 | 审查与提交（`/review` + `/annotate` + `omp commit`） | P1 | merged | `docs/prd-review-commit.md` | `96497ca` | Review 结构化卡片（P0–P3/置信度/文件/折叠）+ Git 页只读提交建议（dry-run 隔离/拆分展示） |
| P12 | 上下文 / 队列小控制 | P1 | merged | `docs/prd-context-queue.md` | `e1111c6` | 队列 chip（移除/提升/运行中排队）+ 压缩 + Fast/Slow/长上下文/自动压缩状态切换 |
| P13 | Chat 面板精简 | P1 | review | `docs/prd-chat-panel-simplify.md` | `29c52bdec6` | 移除常驻 Autoresearch 空态 / Goal-Loop 入口 / 模式压缩行 / 关键词行 / PiMascot / 免责声明；动作改斜杠命令、偏好复用 omp 设置、仅活动状态显示卡片、魔法词移入 `+` 菜单 |
| P14 | 自动化（定时任务） | P1 | review | `docs/prd-automation.md` | `ed4df62c3e` | 主进程自建调度器 + 每次运行独立 `OmpKernel`；once/interval/cron（时区）+ prompt/shell 动作 + 预检/有效期/宽限/审批等待/通知/运行记录 |
| P15 | CLI 会话面板优化（复刻 Orca 终端面板） | P1 | review | `docs/prd-cli-panel.md`（文档内编号 P14） | `bb34ff376d` | 终端基线/Unicode11、中文 IME、Shift/Ctrl+Enter 换行、Ctrl+Backspace、粘贴分块、搜索、链接、右键菜单、OSC 10/11/12 + DECRQM 2031 + XTVERSION 能力应答、深/浅色主题跟随（`--wb-terminal-*` token + COLORFGBG 兜底）、seq 回放屏障与 2 MiB 缓冲；typecheck/test(159 pass)/build 通过；隔离 OB_HOME + mock 模型 + 真实 omp TUI 实机验证通过；不含多窗格/远程/守护进程/xterm fork |

> 全部 P1–P12 已完成并合入 `main`（最新同步提交 `04c57f5`）。

> 状态更新规则：进入一轮先改本表状态并写 §6 日志起始时间；每个 gate 完成即更新对应字段（PRD 路径、提交 hash），不等到整轮结束。

## 3. 每轮自闭环流程（Round Protocol）

每轮只处理总览表中下一个 `pending` Plan（按 ID 顺序；`blocked` 跳过并记录原因，继续下一个）。

### Gate 1：调研与需求文档产出

1. 阅读 `vendor/oh-my-pi/README.md`、`docs/`、相关 `packages/coding-agent/src/modes/rpc/*`、`wire/*` 与 OmpBuddy 对应代码（`src/App.tsx`、`src/components/*`、`src/lib/*`、`electron/*`、`src/types.ts`）。
2. 写 `docs/prd-<slug>.md`：背景与目标、现状与代码证据、omp 原生契约（RPC/事件/配置）、GUI 设计、范围/非目标、类型与数据流、错误与边界、验收标准、测试与实测计划、风险。
3. 在 `docs/feat-plan.md` 将状态改为 `prd-review`，记录 PRD 路径。

### Gate 2：需求文档审核落盘

1. 复审 PRD：对照 omp 源码逐条确认字段名、命令/事件形状、默认值、限制条件；检查是否与现有设置/模型/会话状态冲突；补充「审核修订」表。
2. 修正 PRD 后状态改为 `implementing`，在 §6 日志记录审核结论（一行）。

### Gate 3：自主实施到可交付

1. 按 PRD 实现，必要时先写纯逻辑/单测；所有改动保持最小。
2. 补必要测试（`tests/*.test.cjs` 或新增 `tests/<slug>.test.cjs`），覆盖新增分支/解析/错误路径。
3. 自查：类型、未知键保留、错误处理、空状态、内核未就绪回退、性能（避免重复 RPC/CLI 启动）。
4. 最后一次编辑后运行：`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`。
5. 状态改为 `live-test`。

### Gate 4：自主启动界面实测

1. 使用隔离 `OB_HOME`（临时目录）启动 `out/debug` Electron，避免污染用户真实配置；必要时启动本地 mock OpenAI 兼容服务提供流式回复/工具调用。
2. 通过 CDP 或 accessibility tree 驱动真实 UI，覆盖 PRD 验收标准：主流程、空状态、失败/禁用状态、内核未启动状态；截图确认视觉布局。
3. 记录实测命令、关键观察、发现的问题；发现 bug 回到 Gate 3 修复，直到验收通过。状态改为 `review`。

### Gate 5：代码审查、修复、提交并合入主分支

1. 自审（可用 `reviewer`/`security-reviewer` 或人工逐文件审查）：bug、数据丢失、安全、重复加载、可访问性、多余代码；对照 PRD 验收逐条核对。
2. 修复审查发现，重新运行 Gate 3 检查与必要的 Gate 4 回归。
3. 提交到当前分支（仅提交本 Plan 相关文件与进度文档），`git merge --ff-only` 合入 `main` 并推送 `origin main`；若 `main` 前进则先合并 `main` 到 feat 解决冲突再验证。
4. 更新本文件状态为 `merged`、记录提交 hash 与实测摘要；清理临时目录/mock 进程。
5. 进入下一个 Plan；全部 `merged` 后停止循环。

## 4. 每个 Plan 的详细定义

### P1 Goal + Loop 自动任务面板

- **omp 依据**：RPC `goal`（`get|create|resume|pause|drop`，返回 `{goal,state}`）、`get_state.goal`/`loop`、事件 `goal_updated`、`loop_updated`、`notice(source:"loop")`；`/loop` 通过 prompt 驱动；`goal.enabled` 默认 `true`，`goal.continuationModes` 默认 `["interactive"]`，RPC 自动续跑必须包含 `"rpc"`；`abort` 会暂停 goal/loop。
- **GUI 包装**：会话内「目标」状态条：目标文案、状态、token 预算/用量、用时、暂停/继续/放弃；创建入口（输入目标 + 可选预算）；Loop 状态条：次数/时长/条件、暂停/结束；`goal_updated`/`loop_updated` 实时刷新；配置未开启 `rpc` 续跑时给出可操作提示。
- **范围**：仅目标/循环状态与生命周期控制；不做 `/guided-goal` 访谈 UI；不做定时任务。
- **验收**：创建目标后显示 active 与预算；暂停/继续/放弃同步到 `get_state.goal` 与 `config`；`goal.continuationModes` 缺失时能一键补齐并提示；`/loop 3 echo hi` 显示 loop 状态并随 `loop_updated` 更新；中止后显示 paused；错误（goal 已存在、plan 模式、内核未就绪）有中文提示。
- **风险**：自动续跑可能消耗大量 token，默认预算提示/上限需清晰；abort 与 goal 交互。

### P2 TTSR 规则拦截事件卡

- **omp 依据**：`ttsr_triggered` 事件 `{ rules: [{name,path,content}] }`（`wire/events.ts:175`），无对应 RPC 命令。
- **GUI 包装**：聊天流插入系统事件卡，显示命中规则名/路径与注入内容（折叠），说明「已拦截并原地重试」；设置里可看规则列表/开关（若规则来自可读配置）；不把规则内容当用户消息。
- **验收**：mock/触发 TTSR 规则后事件卡出现在正确时间点；多条规则合并显示；折叠/展开正常；刷新/重开会话不产生重复卡片；无规则事件时无渲染变化。
- **风险**：规则内容可能很长，需截断/折叠；事件与 assistant 消息排序。

### P3 会话分叉 / 导出 / 分享

- **omp 依据**：RPC `fork {entryId?}`（返回 `CancellationResult`）、`export_html {outputPath?}`（返回 path）、`get_state.dumpTools/systemPrompt`；`/collab` 文档（`docs/collab.md`）提供只读/协作链接与二维码，端到端加密。
- **GUI 包装**：会话菜单/信息弹层加「分叉会话」「导出 HTML」「复制摘要」；导出后用现有 openPath 安全扩展名打开；分享入口（若 RPC/命令桥可用）显示只读/协作选项与链接。
- **验收**：分叉后新会话出现在列表且原会话不变；导出生成 HTML 文件并可打开；取消/失败有提示；分享入口在不可用时明确禁用说明。
- **风险**：fork 可能带活跃任务；导出路径安全与文件覆盖。

### P4 可审阅编辑：`ast_edit` + `conflict://`

- **omp 依据**：README §18/§19：`ast_edit` 返回 proposed 卡，`resolve` 后才落盘；`conflict://N` 支持 `@ours/@theirs/@base` 一行解决冲突；`edit` 使用 hashline 锚点。
- **GUI 包装**：`ast_edit` 工具卡显示「待接受」状态与 Accept/Reject 按钮（通过 resolve 工具/命令）；`conflict://` 在工具输出/markdown 中渲染为冲突解决卡或可点击链接；复用现有 diff 视图。
- **验收**：proposed 卡可接受/拒绝并反馈结果；冲突链接可打开/解决；普通 edit 卡不回归。
- **风险**：resolve 的调用通道与工具可用性需核实；避免误触发落盘。

### P5 Prewalk + 回退链可视化

- **omp 依据**：`docs/prewalk.md`（`prewalk.from` 默认 `@default`、`prewalk.into` 默认 `@smol`、auto-prewalk）；`retry.fallbackChains`（按角色/模型/通配配置失败链）。
- **GUI 包装**：模型角色矩阵行展开「备用模型链」编辑（有序列表、添加/删除/上移下移）；「省钱模式」卡片：Prewalk 开关 + from/into 角色选择 + auto 模式说明。
- **验收**：回退链读写正确、清空恢复默认、未知键保留；Prewalk 开关/角色写入 `config.yml` 并热重载；已有角色矩阵不回归。
- **风险**：`retry.fallbackChains` 结构复杂（通配/作用域），需按 omp schema 校验；避免误写。

### P6 Memory 记忆中心

- **omp 依据**：`docs/memory.md`（5 种后端、`retain/recall/reflect/learn`、`memory://`、`/memory view/stats/queue/sync/clear`）；设置键 `memory.backend` 等。
- **GUI 包装**：设置「记忆」页升级为记忆中心：后端选择、状态/统计、最近学习/记忆条目、立即整理/同步/清空（带确认）；展示 memory:// 内容。
- **验收**：切换后端保存并热重载；读取统计/条目；清空需确认且失败可恢复提示；后端不可用时明确错误。
- **风险**：部分后端依赖外部服务；`/memory` 命令桥接与输出解析需核实。

### P7 扩展 / Marketplace 中心

- **omp 依据**：`docs/extensions.md`、`docs/marketplace.md`；CLI marketplace/plugin 子命令；`ExtensionDialog` 已处理扩展 UI 请求。
- **GUI 包装**：能力中心新增「扩展」tab：已安装列表、启用/禁用、市场搜索/安装/卸载、扩展命令提示；复用现有能力中心布局与卡片。
- **验收**：列表与安装/卸载结果正确；错误提示；不阻塞现有 skills/experts/MCP tab。
- **风险**：CLI 输出格式、网络失败、权限/安全提示。

### P8 Vibe 模式（常驻 worker 团队）

- **omp 依据**：`docs/vibe-mode.md`（director 模式、`fast`/`good` worker、`vibe_spawn/send/wait/kill/list`）；文档标注 `/vibe` 为交互式 TUI 命令，需先核实 RPC 可达性。
- **GUI 包装**：扩展 `SubagentDock/Panel`：director 状态、常驻 worker 分栏、tier 标签、发送消息/终止；显示 worker 输出摘要。
- **验收**：启动 vibe 后 worker 出现并持续存活；发送/等待/终止可用；退出清理；若 RPC 不可达则记录阻塞证据并降级为只读展示（需在 PRD 明确）。
- **风险**：可能需要 vendor RPC 桥接；持久 worker 资源占用。

### P9 Autoresearch 指标面板

- **omp 依据**：`docs/autoresearch.md`（内置扩展、`/autoresearch`、实验工具、停止条件、结果库、分支隔离）。
- **GUI 包装**：实验面板：目标、baseline/best、最近运行指标折线、停止/继续/清空；结果库读取桥接。
- **验收**：能展示结果与指标；停止/继续生效；空状态明确。
- **风险**：命令/结果库存储格式与 RPC 可达性需核实；可能需要扩展事件桥。

### P10 输入与消息增强（magic keywords + 内部 URL）

- **omp 依据**：`docs/magic-keywords.md`（`ultrathink/chillax/orchestrate/workflowz`）；README §17 内部 URL（`pr://`、`issue://`、`agent://`、`skill://`、`memory://`、`conflict://`、`ssh://`）。
- **GUI 包装**：composer 快捷 chip 插入关键词；消息/工具卡中的内部 URL 渲染为可点击芯片（可复制/打开对应面板），不破坏纯文本。
- **验收**：chip 插入正确位置且可撤销；内部 URL 芯片点击行为正确、外部链接仍按原逻辑；无 URL 文本不受影响。
- **风险**：URL 解析误伤普通文本；安全打开限制。

### P11 审查与提交（`/review` + `/annotate` + `omp commit`）

- **omp 依据**：`/review` P0–P3 裁决、`/annotate` 行内批注；`omp commit` 原子拆分提交。
- **GUI 包装**：review 结果结构化卡片（优先级/置信度/文件）；提交建议面板展示拆分与顺序；只读展示优先，执行动作需明确确认。
- **验收**：结构化卡片渲染正确、长文本可折叠；提交建议不自动提交；命令不可用时降级为文本。
- **风险**：命令输出格式不稳定，需容错解析；避免误提交。

### P12 上下文 / 队列小控制

- **omp 依据**：`get_state.queuedMessages`、`queue_update`、`remove_queued_message`、`promote_queued_message`、`compact`、`set_auto_compaction`、`fastModeSupported`、`extendedContextEnabled`、`slowModeSupported` 等（`docs/rpc.md`）。
- **GUI 包装**：输入区队列 chip（可移除/提升）；手动压缩按钮；Fast/Slow/长上下文状态提示与可切换项；自动压缩开关。
- **验收**：队列快照与移除/提升同步；压缩触发与状态；不支持的模型显示禁用原因。
- **风险**：队列文本需与 `remove_queued_message` 完全一致；fast/slow 支持因模型而异。

## 5. 每轮交付物与命名

- PRD：`docs/prd-<slug>.md`（每个 Plan 一个）
- 代码：最小改动 + 测试
- 进度：更新本文件 §2 表格与 §6 日志
- 提交信息：`feat(<slug>): <中文/英文摘要>`，正文列验证结果
- 合入：`git merge --ff-only` 到 `main` 后推送；feat 分支同步推送

## 6. 进度日志（append-only）

| 时间 | Plan | Gate | 结果/摘要 | 提交 |
|---|---|---|---|---|
| 2026-12-31 | setup | — | 创建 feat-plan 与循环协议；基线 `7369638` | — |
| 2026-12-31 | P1 | Gate 1-2 | PRD 已产出并审核落盘（`docs/prd-goal-loop.md`）；确认 goal/loop RPC 与事件契约，开始实施 | — |
| 2026-12-31 | P1 | Gate 3 | 实现 GoalLoopBar + `lib/goalLoop.ts` + App 事件/回调 + 样式 + 5 组单测；typecheck/test/build 通过 | — |
| 2026-12-31 | P1 | Gate 4 | 隔离 OB_HOME + mock 模型实机验证：目标创建（带预算）、自动补齐 `goal.continuationModes`、暂停/继续/放弃、`goal.enabled=false` 拒绝、规划模式禁用、Loop 状态/暂停/结束、`/loop ` 插入；修复配置 watcher 竞态（写后等待 1s） | — |
| 2026-12-31 | P1 | Gate 5 | 代码复审发现 3 项 must-fix + 6 项 should-fix，已全部修复并补测；最终 typecheck/test/build 通过；实机复测（显式空 continuationModes、焦点/幂等、折叠、创建/放弃）通过；提交 `dcacc53` 合入 main（merge `5c18dd5`） | `dcacc53` |
| 2026-12-31 | P2 | Gate 1-2 | PRD 已产出并审核（`docs/prd-ttsr.md`）；确认 `ttsr_triggered` 规则字段与发现路径，开始实施 | — |
| 2026-12-31 | P2 | Gate 3 | 实现 `lib/ttsr.ts`、`TtsrEventCard`、App 事件合并/会话过滤、ChatView 时间线插入、样式、2 组单测；typecheck/test/build 通过 | — |
| 2026-12-31 | P2 | Gate 4 | 隔离 OB_HOME + mock + 两条规则实测：事件卡显示规则数/名称/路径、展开内容、规则设置跳转 `omp:context`、会话切换过滤；截图确认视觉 | — |
| 2026-12-31 | P2 | Gate 5 | 自审通过（事件不持久化、1.5s 合并、20 条上限、解析容错、无新增依赖）；提交 `7c1d26b` + 样式补提交合入 main | `7c1d26b` |
| 2026-12-31 | P3 | Gate 1-2 | PRD 已产出并审核（`docs/prd-session-ops.md`）；确认 fork/export_html/`/share` + `command_output` 契约，开始实施 | — |
| 2026-12-31 | P3 | Gate 3 | 实现 `sessionOps` 纯逻辑 + 单测；App 接入 fork/export/share/copySummary，`command_output` 收集，ChatView 会话信息弹层操作与结果框；修复 `GoalLoopBar` 与 `Composer` 重复兄弟 key | — |
| 2026-12-31 | P3 | Gate 4 | 隔离 OB_HOME + mock 模型 + mock share server 实测：导出 HTML 文件生成且结果框显示路径、分叉新增会话并切换、分享链接捕获/剪贴板、复制摘要内容、运行中按钮禁用；截图确认按钮置顶与单 GoalLoopBar | — |
| 2026-12-31 | P3 | Gate 5 | 自审通过（busy 中文提示、结果框切换清空、无新依赖）；typecheck/116 tests/build debug+prod 通过；提交 `2ae5df5` 合入 main | `2ae5df5` |
| 2026-12-31 | P4 | Gate 1-2 | PRD 已产出并审核（`docs/prd-reviewable-edits.md`）；确认 `ast_edit` pending/resolve 契约与 `conflict://` 格式；需 vendored 最小 `resolve_pending` RPC | — |
| 2026-12-31 | P4 | Gate 3 | 实现 `editReview` 纯逻辑与单测；ToolCard 审阅条/冲突卡；ChatView 解析自动 resolve（含 bash toolCommands）；vendored `resolve_pending` RPC + wire 生成 | — |
| 2026-12-31 | P4 | Gate 4 | 隔离 OB_HOME + 脚本化 mock 实测：待接受卡、手动接受落盘/拒绝不变、模型 auto-resolve（bash 命令）映射并历史重载保持、冲突读取卡 ours/theirs + URI 复制、write 后已解决；截图确认视觉 | — |
| 2026-12-31 | P4 | Gate 5 | 自审通过（busy/错误保持待接受、无 pending 报错、子代理只读）；typecheck/120 tests/build debug+prod、vendor generated test/类型检查通过；提交 `5094e26` 合入 main | `5094e26` |
| 2026-12-31 | P5 | Gate 1-2 | PRD 已产出并审核（`docs/prd-prewalk-fallback.md`）；确认 `retry.fallbackChains` 与 `prewalk.*` 设置契约及默认值，开始实施 | — |
| 2026-12-31 | P5 | Gate 3 | 实现 fallback chain 纯逻辑与单测；ModelRolesPanel 角色行展开编辑（增删/上下移/清空）与 Prewalk 卡片（开关/from/into/auto）；App 保存后刷新 | — |
| 2026-12-31 | P5 | Gate 4 | 隔离 OB_HOME + 双模型 mock 实测：备用链添加/排序/保存、清空删除键且 `mockprov/*` 保留；Prewalk 开关/from/into/auto 写入 config.yml，恢复默认后 prewalk 键清除；截图确认视觉 | — |
| 2026-12-31 | P5 | Gate 5 | 自审通过（未知/通配键保留、空链删除键、项目覆盖提示、默认 reset）；typecheck/121 tests/build debug+prod 通过；提交 `87e259a` 合入 main | `87e259a` |
| 2026-12-31 | P6 | Gate 1-2 | PRD 已产出并审核（`docs/prd-memory-center.md`）；确认 `memory.backend` 枚举与 `/memory view/stats/queue/sync/clear` 经 `command_output` 桥接，开始实施 | — |
| 2026-12-31 | P6 | Gate 3 | 实现 MemoryCenter 组件（后端选择、状态/内容/队列、整理、确认清空）与 App.runMemoryCommand 捕获 command_output；OmpSettingsPanel 支持排除已渲染键 | — |
| 2026-12-31 | P6 | Gate 4 | 隔离 OB_HOME + local memory 实测：后端 off/local 保存写 config.yml；/memory view 显示 learned/Memory Guidance，stats/queue 返回不支持提示，sync 返回成功；清空取消不删、确认删除 memory root 并提示；截图确认视觉 | — |
| 2026-12-31 | P6 | Gate 5 | 自审通过（无会话禁用、命令失败反馈、输出滚动、后端待保存提示、高级设置无重复键）；typecheck/121 tests/build debug+prod 通过；提交 `0d0e75e` 合入 main | `0d0e75e` |
| 2026-12-31 | P7 | Gate 1-2 | PRD 已产出并审核（`docs/prd-extensions-marketplace.md`）；实测 `omp plugin list --json`/marketplace/discover/install/enable/disable/uninstall 输出格式与本地市场 fixture，开始实施 | — |
| 2026-12-31 | P7 | Gate 3 | 实现 electron/omp/plugins.ts（CLI 桥接 + 解析/校验）、IPC/preload/bridge/types、CapabilitiesView 扩展 tab 与 ExtensionsPanel（已安装/市场/可用/命令提示）、4 组解析单测 | — |
| 2026-12-31 | P7 | Gate 4 | 隔离 OB_HOME + 本地市场实测：添加市场→发现 2 插件→user 安装/禁用/启用（CLI 确认 enabled=false/true）→project 安装→卸载取消/确认→更新市场→无效来源错误提示→移除市场；搜索过滤与技能 tab 正常；截图确认视觉 | — |
| 2026-12-31 | P7 | Gate 5 | 自审通过（参数以 - 拒绝、scope 校验、CLI 超时杀树、discover 失败不阻塞、卸载/移除确认、重启内核提示）；typecheck/125 tests/build debug+prod 通过；提交 `2708a16` 合入 main | `2708a16` |
| 2026-12-31 | P8 | Gate 1-2 | 核实 `/vibe` 仅 TUI handler（acp-builtins 无 handle 返回 false）、RPC 状态/命令/事件无 vibe、工具仅模式激活时安装；按计划降级只读并记录阻塞证据（`docs/prd-vibe.md`） | — |
| 2026-12-31 | P8 | Gate 3 | 实现 `parseVibeLifecycleEvents`、readSessionSubagents 关联/合成 vibe transcript、vibeTierOf/vibeStateText 与 SubagentDock/Panel 只读 UI（tier 徽标、只读横幅、禁用发送/终止） | — |
| 2026-12-31 | P8 | Gate 4 | 隔离 OB_HOME + 构造父会话 lifecycle/child transcript 实测：Dock 显示 3 worker（fast 待命/good 运行中/fast 已停止）与只读说明；点击 worker 面板显示横幅、禁用按钮（title 说明）与输出；截图确认视觉 | — |
| 2026-12-31 | P8 | Gate 5 | 自审通过（malformed 忽略、无 child 合成、普通 task 不误判、无 RPC 可点击控制）；typecheck/128 tests/build debug+prod 通过；提交 `ccc5aad` 合入 main | `ccc5aad` |
| 2026-12-31 | P9 | Gate 1-2 | PRD 已产出并审核（`docs/prd-autoresearch.md`）；确认 `/autoresearch` extension command 可经 RPC prompt 执行、结果库为 bun:sqlite（`sessions`/`runs`）、control mode 在会话 `autoresearch-control` entry，采用 bun helper 读取，开始实施 | — |
| 2026-12-31 | P9 | Gate 3 | 实现 `autoresearch-helper.ts`（`openAutoresearchStorageIfExists`、最新 session 回退、`autoresearch-control` mode）、`autoresearch.ts`（helper spawn/解析）、IPC/preload/bridge/types、`lib/autoresearch.ts` 指标纯函数、`AutoresearchPanel`（空状态/目标/统计/内联 SVG 折线/最近 5 条/停止继续清空）及 App 状态与命令桥接；新增 3 组单测 | — |
| 2026-12-31 | P9 | Gate 4 | 隔离 OB_HOME + 预置 DB（4 logged + flagged + pending）实测：面板显示运行中/目标/120→80ms/baseline-best/折线/运行记录；停止→controlMode off+toast；继续→on+mock 回复；清空取消不发命令、确认→closedAt 设置/已关闭；无 DB 空状态+插入 `/autoresearch `；修正 SVG 全宽折线；截图确认 | — |
| 2026-12-31 | P9 | Gate 5 | 自审通过（closed 时 modeOn 修正、flagged/pending 排除、--keep-tree 确认防误重置）；typecheck/131 tests/build debug+prod 通过；提交 `cb3a3c2` 合入 main | `cb3a3c2` |
| 2026-12-31 | P10 | Gate 1-2 | PRD 已产出并审核（`docs/prd-composer-polish.md`）；确认 omp magic keywords 5 词（ultrathink/chillax/orchestrate/workflowz/jevify）仅需 GUI 插入；内部 URL 7 scheme 渲染点：用户纯文本、Markdown 文本/行内代码/链接、ToolCard 参数输出；采用纯函数 + chip 组件 + App 面板回调，开始实施 | — |
| 2026-12-31 | P10 | Gate 3 | 实现 `magicKeywords.ts`（插入纯函数 + 5 词表）、`internalUrls.ts`（解析/边界/尾部标点）、`InternalUrl.tsx`（chip + 文本）、Composer 关键词行（execCommand insertText 保留原生 undo）、Markdown remark 插件 + `a`/`code` 芯片、ToolCard 参数/输出芯片、用户消息芯片、App `openInternalUrl`（skill/memory/agent）；新增 2 组单测 | — |
| 2026-12-31 | P10 | Gate 4 | 隔离 OB_HOME + 构造会话实测：用户/assistant 普通文本/行内代码/工具卡参数输出 7 类 URL 渲染 chip（修正中文标点截断）；点击 pr 复制 toast、skill 打开能力中心、memory 打开设置记忆中心、agent 无子代理仅复制；外部链接保持 `<a href>`；Composer 词中插入/空输入/选区替换正确且 Ctrl+Z 撤销；截图确认 | — |
| 2026-12-31 | P10 | Gate 5 | 自审通过（无 URL 文本原样、外部链接走 openExternal、CJK 标点边界、选区/undo）；typecheck/133 tests/build debug+prod 通过；提交 `75c5713` 合入 main | `75c5713` |
| 2026-12-31 | P11 | Gate 1-2 | PRD 已产出并审核（`docs/prd-review-commit.md`）；确认 reviewer 产出在 task details `extractedToolData.yield`（findings/overall_correctness/explanation/confidence），`/annotate` 依赖 TUI overlay 无法在 RPC 伪造；`omp commit --dry-run --no-changelog` 输出单/拆分计划且可能 stage 空暂存区，采用临时 `GIT_INDEX_FILE` 隔离；开始实施 | — |
| 2026-12-31 | P11 | Gate 3 | 实现 `reviewCommit.ts`（review yield 解析/多 result 合并/JSON 回退、commit dry-run 单/拆分解析）、`ReviewFindingsCard`（verdict/P0-P3/置信度/文件行号/Markdown 正文/长文折叠）、ToolCard 接入 task 结果、`electron/omp/commit.ts` + IPC/preload/bridge/types、ChangesTab 只读提交建议面板；新增 3 组单测 | — |
| 2026-12-31 | P11 | Gate 4 | 隔离 OB_HOME + git 夹具实测：task details yield 渲染 Review 卡片（需修改/87%/P0+P2/文件行号/长文折叠展开）、无结构 task 原文显示；ChangesTab 生成提交建议显示 `style: formatted code` 且无新提交；发现 native VCS 忽略 `GIT_INDEX_FILE` 导致真实 index 被暂存，改为运行前后备份/恢复 index 并复测真实暂存区不变；截图确认 | — |
| 2026-12-31 | P11 | Gate 5 | 自审通过（解析容错/长文折叠/非结构化降级/只读不提交/index 恢复与 shortcut 注释/workspace 切换清空建议）；typecheck/136 tests/build debug+prod 通过；提交 `96497ca` 合入 main | `96497ca` |
| 2026-12-31 | P12 | Gate 1-2 | PRD 已产出并审核（`docs/prd-context-queue.md`）；确认 RPC `queue_update`/`remove_queued_message`/`promote_queued_message`/`compact`/`set_auto_compaction`/`set_fast_mode`/`set_slow_mode` 与 `/extended-context on|off`（session override）；队列文本需严格原样匹配；采用输入区队列 chip + 模式控制行 + 运行中 followUp 排队；开始实施 | — |
| 2026-12-31 | P12 | Gate 3 | 实现 `contextQueue.ts`（队列快照/精确匹配/禁用原因/压缩结束文案）、`ContextQueueControls`（队列 chip 移除/提升、Fast/Slow/长上下文/自动压缩/压缩按钮）、Composer 运行中「排队」按钮、App 队列/压缩/模式回调与 `queue_update`/`manual_compaction_*`/`auto_compaction_end` 事件处理、`KernelState` 字段；新增 3 组单测 | — |
| 2026-12-31 | P12 | Gate 4 | 隔离 OB_HOME + 慢 mock（20s）实测：`Fast（不支持）`/`Slow（不支持）` 禁用及 title 原因；长上下文/自动压缩切换后 `get_state` 字段变化；手动压缩触发 start/end toast（无重复错误）；运行中排队出现 followUp chip、提升为 steering、移除后队列清空且内核仍 streaming/running；发现 `streamingBehavior` 排队被移除会触发 `prompt_result` 误结束当前回合，改用 `follow_up` RPC 并复测通过；截图确认 | — |
| 2026-12-31 | P12 | Gate 5 | 自审通过（队列文本原样、禁用原因可见、运行中不误 finishTurn、压缩 toast 去重、状态刷新）；typecheck/139 tests/build debug+prod 通过；提交 `e1111c6` 合入 main | `e1111c6` |
| 2026-12-31 | P13 | Gate 1 | PRD 已产出（`docs/prd-chat-panel-simplify.md`）：调研 4 组常驻 UI 与斜杠/设置替代入口，发现 `/goal` continuationModes 与 `command_output` 反馈缺口；待审核 | — |
| 2026-12-31 | P13 | Gate 2 | 用户确认：保留活动状态卡、移除 PiMascot/免责声明、魔法词移入 `+` 菜单；对照 omp 源码复核 `/goal` 解析/续跑与 `command_output` 输出路径，PRD 已修订落盘；开始实施 | — |
| 2026-12-31 | P13 | Gate 3 | 实现 App/组件/纯函数/样式清理与测试更新；删除 PiMascot；`+` 菜单「魔法词」子菜单；`/goal` 发送前补齐 `goal.continuationModes`；`command_output` 无 capture toast；typecheck/test（140 pass）/build debug+prod 通过 | — |
| 2026-12-31 | P13 | Gate 4 | 隔离 OB_HOME + mock 模型 + 预置 autoresearch DB 实测：无 Mascot/免责声明/常驻块；魔法词插入+撤销；斜杠命令与 toast；`/goal ship it` 自动写 rpc 续跑并显示/放弃卡片；`/loop 20 ping` 卡片出现/结束消失；活动 Autoresearch 面板出现/清空后隐藏；截图确认 | — |
| 2026-12-31 | P13 | Gate 5 | 自审通过（无新增依赖、死代码/样式清理完整、`/goal` 解析对齐 omp、`command_output` capture 路径保留）；修复魔法词行对齐 CSS 优先级；typecheck/test 140 pass/build debug+prod 通过；提交 `29c52bdec6`（分支 `Jayvinz/chat-ui-less`，待合并） | `29c52bdec6` |
| 2026-12-31 | P13 | 复审修复 | 修复 ponytail-review 3 项：Autoresearch 读取失败保留错误面板+重试（无活动也显示）；`/compact` 仅 aborted 保留事件 toast（消除重复）；PRD 表格管道转义；typecheck/test 140 pass/build debug+prod 通过；隔离 OB_HOME 实机验证错误面板与 `/compact` toast 数；提交 `d920c140d4` | `d920c140d4` |
| 2026-12-31 | P13 | 布局修复 | `.chat-composer-area` 增加 `--composer-max-width` 与 `> *` 统一列宽约束，`.autoresearch-panel` 显式对齐 784px 居中；实机宽/窄视口验证 Autoresearch 面板、Goal 卡片、Composer 边界一致；typecheck/test 140 pass/build debug+prod 通过；提交 `8987f8c542` | `8987f8c542` |
| 2026-12-31 | P14 | Gate 1-2 | PRD 产出并修订为完备版（`docs/prd-automation.md` v2：动作含 shell、预检、有效期、时区、复用会话、token 用量、运行记录页、通知、模板、重复运行）；调研 WorkBuddy/OpenCode/Orca；确认 omp `/schedule` 仅 TUI 不可复用 → 主进程自建调度；开始实施 | — |
| 2026-12-31 | P14 | Gate 3 | 实现 `electron/automations/{schedule,store,runner,service,index}.ts`、main/preload/bridge/types 接线（`buildKernel` 共用、7 个 IPC、通知、生命周期）、`src/lib/{automations,uiRequest}.ts`、`AutomationsView`/`AutomationDialog`、Sidebar/App/CSS、`tests/automations.test.cjs`（17 组）；typecheck 通过 | — |
| 2026-12-31 | P14 | Gate 4 | 隔离 OB_HOME + mock SSE（18081）实测：空态/模板/新建/编辑/删除（确认）/暂停恢复/立即运行（含暂停下运行）；prompt 运行生成会话（标题/输出/token 用量）并「打开会话」继续；shell 成功/退出码 2 失败/预检定时跳过+立即运行绕过；审批（`write` 模式 mock 返回 bash 调用 → 等待确认弹窗 → Approve 执行输出 `approved-ok` / Deny 不崩溃；切走页面仍保留请求，侧边栏徽标 + toast）；复用会话两次运行同 sessionId；时区 `America/New_York` 09:00 → nextRunAt 14:00Z；有效期过期置 done 且编辑清除后恢复 active；非法输入（空名称/坏 cron）错误展示；运行记录页筛选/搜索/再次运行；补跑（10 分钟内）与超宽限 skipped、预检 scheduled skipped、启动收敛中断 run 为 failed；停止 prompt 运行（内核进程退出）、运行中删除 shell 自动化（进程树被杀）；损坏 automations.json 备份 `.corrupt-*` + 警告条 + 空态 | — |
| 2026-12-31 | P14 | Gate 5 | 自审清理：`index.ts` 仅导出服务、`tick` 处理 paused 过期、对话框开关 aria-label、上次运行相对时间修复；typecheck / 161 tests / build debug+prod 通过；PRD 状态更新；提交 `ed4df62c3e`（分支 `Jayvinz/automate`） | `ed4df62c3e` |
| 2026-12-31 | P14 | 复审修复 | 修复 ponytail-review 10 项：过期自动化可编辑（对话框丢弃过期值 + 主进程允许保留原过期值）；写盘失败向 IPC 抛错并回滚内存状态；prompt 内核在 `prompt_result` 后退出不再等 30 分钟；reconcile/stop 同步自动化 lastOutcome；暂停改调度重算 nextRunAt；`runNow` 校验过期；删除主进程死代码 `formatScheduleLabel`（-66 行）；新增 prompt runner 假内核测试（完成/审批/settle 退出/中止）与服务测试（过期/写盘失败/收敛）；过期下次运行显示「即将运行」；`uiResponse` 先转发再清 pendingUi；typecheck / 167 tests / build debug+prod 通过；提交 `7f85d35ccf` | `7f85d35ccf` |
| 2026-12-31 | P15 | Gate 1 | PRD 已产出（`docs/prd-cli-panel.md`，文档内编号 P14）：调研 Orca `main@6888c72` terminal-pane 实现与 vendored omp 探针（DECRQM 2031/OSC 11/16t/XTVERSION、Shift+Enter CSI-u）；确认 OmpBuddy CLI 现状 3 个根因（回放竞态、Shift+Enter 变提交、能力探测无应答）；待审核 | — |
| 2026-12-31 | P15 | Gate 2 | 审核修订落盘（§12）：补深/浅色主题契约（`--wb-terminal-*` token、背景亮度判明暗、浅/深 ANSI 色板、MutationObserver+matchMedia、minimumContrastRatio 4.5/3、2031/OSC 联动）；明确 IME 仅延迟自定义发送；退出重启保留旧浮层；`TerminalTab` 适配新返回类型；确认依赖/字号/缩放/2MiB/CSI-u；开始实施 | — |
| 2026-12-31 | P15 | Gate 3 | 实施：新增 `src/lib/cliTerminal.ts`、`CliTerminalSearch`、`CliTerminalContextMenu`；重写 `terminalTheme.ts`（浅/深主题快照+观察器）与 `CliSessionView.tsx`（xterm 基线/Unicode11/WebLinks/OSC8、回放屏障、写/输入队列、键盘策略、IME、能力应答、右键菜单/搜索/缩放）；`OmpCli` seq/2MiB/clearBuffer + IPC/类型/桥接；tokens/app.css；`tests/cli-terminal.test.cjs`(15) + core.test 更新；typecheck/test(158 pass)/build debug+prod 通过 | — |
| 2026-12-31 | P15 | Gate 4 | 隔离 OB_HOME + mock OpenAI SSE 模型 + 真实 omp 19.8.16 TUI 实机验证：Shift+Enter/Ctrl+Enter 换行不提交、普通 Enter 提交、搜索/非法正则、缩放 8–32+fit、右键菜单 8 项与剪贴板/清屏/重置、粘贴分块与 >16MiB 拦截、IME 延迟+200ms 兜底、WebLinks+OSC8 tooltip、退出浮层+重启不重放、对话↔CLI 切换；发现 omp 仅绑定 shift+enter/ctrl+j 为换行（`\x1b[13;5u` 会提交）→ Ctrl+Enter 改映射 `\x1b[13;2u`；发现 Windows ConPTY 截获 DA1/DECRQM/OSC 查询 → 新增 `CliStartRequest.theme` → `COLORFGBG` 注入，浅/深启动 omp 主题与 OmpBuddy 一致；probe CLI 验证 DECRQM 2031/XTVERSION/16t/OSC 应答；最终构建复测通过 | — |
| 2026-12-31 | P15 | Gate 5 | 自审与文档更新：PRD 补 §5.8.1 ConPTY 限制与 COLORFGBG 兜底、§13 实测记录；feat-plan 状态改 review；最终 typecheck/test(158)/build debug+prod 通过；提交当前分支 | `9511854d9f` |
| 2026-12-31 | P15 | Gate 5 复审修复 | 修复 ponytail-review 7 项：重复一次性快捷键吞掉、body 级主题变量读取、tooltip 夹紧/上翻/滚动隐藏、parseColor 去重、回放过滤提取 pendingAfterSeq+单测、回放后实时块 seq 守卫；实机复测 tooltip；typecheck/test(159 pass)/build debug+prod 通过 | `bb34ff376d` |

## 7. 中断恢复说明

会话意外停止后按以下顺序恢复：

1. 读本文件 §2 总览表，找第一个非 `merged` 的 Plan（或当前 `in_progress` Plan）。
2. 读 §6 最后一行日志，确认停在哪一个 Gate。
3. 读对应 `docs/prd-<slug>.md`（若已存在）与 `git status` / `git log -3`，不要重做已完成 gate。
4. 从该 Gate 继续；若 Gate 3/4 有未提交改动，先检查 diff 是否符合 PRD，再补齐验证。
5. 每完成一个 gate 立即更新 §2 状态与 §6 日志，再进入下一步。

## 8. 实测基座（可复用）

- 隔离运行：`OB_HOME=<temp> ./node_modules/electron/dist/electron.exe --remote-debugging-port=9223 out/debug`
- mock 模型：本地 `http://127.0.0.1:18080/v1` OpenAI 兼容服务（SSE 流式），配置到临时 `settings.json` 的 provider（`api: "openai-completions"`）。
- 驱动 UI：CDP `/json/list` + `Runtime.evaluate`；关键交互用真实 DOM 点击/输入，截图确认布局。
- 收尾：停掉测试 Electron 与 mock 进程，删除临时目录与截图。
