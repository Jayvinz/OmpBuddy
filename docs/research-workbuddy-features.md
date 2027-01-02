# WorkBuddy 5.14.3 功能调研与 OmpBuddy 复刻建议

> 调研日期：2027-01-02
> 对象：本机 WorkBuddy Desktop 5.14.3（`D:\Program Files\WorkBuddy\versions\5.14.3\resources\app.asar`，包名 `@genie/workbuddy-desktop`）
> 方法：静态解包 `app.asar`，读取 renderer/main 代码引用、内置资源（17 个内置扩展、23 个内置 skill、11 个内置插件包）与 14,580 条简体中文 UI 文案（`renderer/assets/zh-cn-*.js`），与 OmpBuddy 当前工作树逐项对照
> 性质：只读调研；未启动 WorkBuddy 实机点验；临时解包目录已清理

## 0. 结论摘要

- WorkBuddy 文案量最大的部分（`collab` 1615、`colleagues` 574、`office` 396、`settings` 885 等）是云端协作/企业/办公套件能力，**不属于 OmpBuddy 的本地命令行 agent 定位，不复刻**。
- 对本地 coding agent 真正有复刻价值的是 **安全与数据保护**（工作区授信、编辑前备份+文件版本）、**文件/产物体验**（编辑保存重命名、多格式预览、变更来源过滤）、**桌面完成度**（快捷键、托盘/后台运行/自启/防休眠/通知、字号/简洁模式）、**会话与个性化**（归档、消息级回退、个性化/记忆映射、发送模式）。
- 其中工作区授信、编辑前备份/版本恢复、会话归档、应用内文件编辑是 P0；可直接复用 omp 原生能力（`--untrusted-project`、`tool_call` pre-hook、`navigate_tree`、`personality`/`PERSONALITY.md`、`APPEND_SYSTEM.md`、`bash.enabled` 等），不需要改 vendored omp 或只做极小桥接。
- 注意：WorkBuddy 5.14.3 的 `userMessageActions.revertToThisVersion` / `resend` **只有多语言文案**，在 renderer 业务 chunk 中未检索到引用，不能视作已上线功能；`fileVersion`、`workspaceTrust`、`shortcut-registry`、`securityCenter.fileBackup/safeDelete`、`askFollowup`、`tts` 均有实际代码引用。

## 1. WorkBuddy 5.14.3 功能盘点（与 OmpBuddy 有差距的部分）

### 1.1 安全与数据保护

- **工作区授信 / 受限模式**：`workspaceTrust.*`（实时 chunk `use-workspace-trust`、`confirm-automation-workspace`）。打开文件夹时选择「正常打开 / 受限」；受限模式 = 不加载项目级配置（AGENTS.md 以外的项目 settings/prompts/skills/extensions/tools/MCP）、禁用 Bash、显示受限徽标，可随时解除。另有「保持受限」「关闭受限模式」等对话框动作。
- **编辑前自动备份**：`settings.securityCenter.detail.fileBackup*`（主进程 `config.js`/`common3.js` 引用）。每轮改文件前备份到会话专属目录；设置项含单文件大小上限、单会话总量上限、排除规则、打开备份目录、清空备份，恢复链基于修改前读取文件内容。
- **文件版本管理**：`fileVersion.title/empty/detailEmpty/refresh` 等，renderer `src-Do8_h9XN.js` 引用。产物/文件可查看历史版本列表、查看某版本明细、恢复（revert/reset）与当前版本标记。
- **安全中心**（`settings.securityCenter.*`）：沙箱（默认/严格，启用时禁止关闭，关闭会提示风险）、文件/命令/网络优先级规则（允许/询问/禁止 + 生效时机 新一轮/本次会话/始终生效/仅本次）、敏感信息脱敏（内置 15+ 敏感词 + 自定义代理词）、删除保护与回收站（文件删除走回收站、批量删除确认、删除保护阈值）、自动备份、审计日志（工具/文件/命令/网络授权记录 + 导出）、工具管控（文件/命令/网络/风险审查/待办/自定义）、AI 审批（内建信任策略/推荐策略/自定义，compositionMode 叠加规则，回退策略）、运行环境选择（沙箱/本机）。
- **会话级安全开关**：`conversation.auto.securityMode.*`（沙箱/工作目录/自动审批）。

### 1.2 文件与产物

- **应用内文件编辑/保存/重命名**：`editor.original/modified/untitled/startEditing`（原始/修改 双栏切换）；`mediaPreview.renameSaveFirst/renameTargetExists/renameStillPending/saveFailed`（未保存先保存再重命名、重名提示、保存失败）。
- **多格式预览**：Markdown/HTML/PDF/音频/视频（`mediaPreview.*`、`conversation.*`），带失败兜底。
- **产物、概览、进程面板**：`detailPanel.*`（滑动核验/审查清单/模型行为/后台任务/引用/产物槽位）、`artifactSlot.*`、`taskOverview.*`、`taskArtifacts.*`、`taskHoverCard.*`。
- **变更来源过滤**：`changes.source.lastTurn/session/uncommitted/unstaged/staged`（上一轮变更/全部变更/未提交/未暂存/已暂存）、`changes.quote.locate` 定位原代码。
- **文件右键菜单**：`contextMenu.saveAs/openInFolder/showInFinder/openBackupDir/showSource/shareFile`；`moveToSpace.createSpace` 移动到分组。
- **独立窗口**：`independentWindow.*`、`conversation.windowTaskRunning.*`（关闭窗口后任务继续在后台运行）。

### 1.3 会话与消息

- **归档/取消归档**：`archive.*`（归档任务、运行中无法归档、已归档任务页、取消归档、恢复成功/失败）。
- **发送队列默认模式**：`settings.conversationFlow.queueSendMode`（立即插话 vs 排队）；`modes.settings.queue` 说明「继续处理任务过程中，消息默认插话或排队后发送」。
- **工具流展示**：`settings.conversation.toolDisplay`（简洁：只展示正在执行的工具，其余收起可展开；详细：展示某阶段全部工具调用）；`settings.conversation.showThinking`（思考过程折叠）。
- **跟进问题生成**：`tool.askFollowup.*`（生成中/取消/跳过/失败），`slot-JChJw0Nh.js` 引用。
- **首页/后续/技能推荐开关**：`settings.personalization.homeTaskRecommend`、`followUpRecommend`（对话后续推荐）、`settings.skillRecommend`（专家与技能推荐）。
- **从仓库开始任务**：`taskStarter.*`（GitHub/工蜂/CNB 授权仓库创建任务分组）。

### 1.4 个性化与记忆

- **回复风格**：`settings.personalization.style.*` 8 档（默认/专业严谨/亲和友善/直言不讳/天马行空/高效务实/毒舌吐槽/启发引导），渲染进系统提示词 `personality` 块（omp 原生支持）。
- **自定义指令**：`settings.personalization.customPrompt`（全局生效、字符上限）。
- **本地长期记忆文件**：`settings.personalization.localMemory.*`（称呼与身份、USER/IDENTITY/SOUL/MEMORY.md 等 4 个本地文件，用户级+工作区级，可编辑、自动更新）；本地/云端记忆开关、生成对话记忆、管理/新增/删除记忆（自然语言建议）、AI 记忆导入。
- **其他个性化**：欢迎语 `loadingTips`、显示文件修改过程 `fileChanges`、内容字号 6 档（5/6 仅对话区）、简洁模式 `compactMode`。

### 1.5 桌面与系统

- **快捷键**：`shortcut-registry-Ba-lOktw.js`（实时）。约 25 个应用动作（发送消息 `Enter`/`Mod+Enter`、换行、打开设置、语音、对话内搜索、全局搜索 `Ctrl+K`、新建对话、停止生成 `Esc`、上下任务、切换侧栏 `Ctrl+B`、切换右栏 `Ctrl+Shift+B`、全屏、唤起/隐藏主窗口 `Shift+Alt+W`、截图 `Ctrl+Alt+Q`、字号增减/重置、标签页 `Ctrl+T/W` 等），支持改键、冲突检测、恢复默认；全局热键带 `global` scope。
- **托盘与后台**：`conversation.windowTaskRunning.message`（关闭窗口后任务继续运行，可仅关闭窗口或保持后台）；`settings.preventSleep`（允许锁屏运行）、`settings.preventSystemSleepWhileRunning`（运行时防休眠）。
- **开机自启**：`settings.autoLaunch`（`app.setLoginItemSettings` 语义，失败/需系统批准提示）。
- **通知**：`settings.notification.*`（桌面通知、客户端通知后台转桌面、9 种提示音、定时任务产物通知、待确认任务桌面弹窗）。
- **存储清理**：`settings.storage.*`（过期日志、诊断数据、安装残留、运行时缓存、临时文件，按项清理 + 占用统计）。
- **系统自检/网络**：`networkCheck.*`、`selfCheck.*`、本地数据诊断；代理设置与连接测试（OmpBuddy 已有代理探测 helper，但没有设置 UI）。
- **数据导入**：`settings.dataImport.*`（132 条文案）：从 ChatGPT/Claude/Cursor 等导入记忆、技能、连接器、会话/项目，自动同步、冲突/覆盖/忽略、失败通知。
- **默认打开方式**：`settings.defaultOpenWith.*`。

### 1.6 能力与模型

- **技能管理**（`skills.*`）：本地安装/上传、AI 创建（提示词模板）、市场、自动更新、置顶/启停、云上传、权限声明（网络/Shell/文件）、异常扫描与安全检测、hook 阻塞告警。
- **专家中心/专家团**（`expertCenter.*`、`expertTeam.*`）：我的专家、专家、专家团（协调专家+成员专家）、导入/导出分享包（`.zip`）、覆盖确认、专家依赖技能/MCP、评分/热度/精选。
- **MCP 服务器**：添加自定义（stdio/sse/http/streamable）、禁用/删除、搜索、工具预览、健康检查、在对话中输入 `@` 引用、工具权限按优先级规则管控。
- **模型**：自定义 `models.json`（模型 ID/展示名/接口/上下文/工具调用/推理/视觉/价格），provider 分组；**辅助任务模型**（lite 模型用于摘要/记忆筛选/小任务，默认跟随主模型）。
- **安全/审批**：与 §1.1 安全中心对应。

### 1.7 自动化

- `automation.*`（约 180 条）：本地/项目/云来源、从对话/模板新建、计划（once/interval/cron 时区）、数据源（webhook/连接器）、运行记录/产物/用量、暂停恢复、批量管理、通知。OmpBuddy 已有本地版 Automation（P14），差异主要是模板/数据源/云端协作，不在本轮范围。

### 1.8 云端 / 企业 / 其他（不纳入 OmpBuddy 范围）

`collab`（1615 条，项目协作）、`colleagues`（574，云助理/同事）、企业 Buddy、腾讯文档/ima/乐享/企微 `wecom`、资料库/知识库、Genie 应用与云服务、云仓库/云沙箱/云电脑、远程桌面/手机端、Claw IM 渠道、专家市场/排行榜、分享/赚积分/订阅支付、设计（Ardot/Miora）、电脑操控/浏览器扩展控制、桌面 Buddy/皮肤、办公套件（docx/pptx/xlsx/xmind/smartsheet，依赖自研 editor_sdk / 腾讯文档云）。

## 2. OmpBuddy 已覆盖（不算缺口）

- 会话分组/置顶/拖拽/批量/全局搜索/对话内搜索；Worktree 新建/切换/清理/分支删除；侧栏状态过滤与菜单。
- 流式消息、工具卡、过程折叠、上下文用量、队列 chip（移除/提升/运行中排队）、Goal/Loop、TTSR、Review 卡片、HTML form/ask、审批模式。
- 右侧面板五入口（文件/变更/终端/浏览器/临时对话）、@ 文件补全、slash 补全、magic keywords、内部 URL。
- 会话分叉/导出 HTML/分享/复制摘要；技能/专家/MCP 能力中心 + 插槽市场；Automation once/interval/cron + 模板；Memory 中心；模型服务商 v2/角色/Advisor；omp 设置编辑器；主题/7 语言/Onboarding/Loading Tips/诊断/资源占用/更新。
- README 已声明不做：协作/云助理/企业 Buddy/腾讯文档/ima/乐享/企微/资料库/Genie/云仓库/云沙箱/云电脑/远程桌面/手机/Claw IM/电脑操控/浏览器扩展控制/设计/付费订阅/办公套件。

## 3. 建议复刻清单

### P0 — 强烈建议

1. **工作区授信 / 受限模式**
   - WorkBuddy 证据：`workspaceTrust.*`（`use-workspace-trust` chunk）。
   - OmpBuddy 现状：无。
   - omp 原生依据：`vendor/oh-my-pi/packages/utils/src/project-trust.ts`（`isProjectTrusted()`，环境变量 `OMP_UNTRUSTED_PROJECT=1`，`distrustProject()`）；CLI `--untrusted-project`（`cli/startup-cwd.ts:55`）使项目级 settings/prompts/extensions/tools/MCP/LSP 全部按不存在处理。Bash 禁用需 OmpBuddy 在受信任模式为受限时关闭 bash（如 `bash.enabled=false` 或有等价设置）。
   - 必要性：coding agent 会加载项目级配置/扩展/AGENTS.md；打开未知仓库前必须先降权，这是本地安全基线。

2. **编辑前自动备份 + 文件版本恢复**
   - WorkBuddy 证据：`settings.securityCenter.detail.fileBackup*`、`fileVersion.*`（`src-Do8_h9XN.js` 引用）。
   - OmpBuddy 现状：无；只有 Git 变更 discard/restore 和 `ast_edit` 接受/拒绝；非 Git 仓库、新文件、bash 改写无保护。
   - omp 原生依据：extension/hook 的 `tool_call` pre-execution 事件（`docs/hooks.md:193`，可返回 `{block, reason, input}`）；`toolResult` 事件；RPC/session 中记录每轮备份。
   - 必要性：防 agent 改坏文件后不可恢复。最小切口：每轮回合开始前或写工具调用前备份目标文件到会话专属目录，提供「恢复到此轮之前/恢复此文件」列表；diff 复用现有 DiffView。

3. **会话归档 / 取消归档**
   - WorkBuddy 证据：`archive.*`（归档/已归档页/取消归档，运行中禁止归档）。
   - OmpBuddy 现状：无；且 `src/lib/loadingTips.ts:225` 已写「暂时不用的任务可以归档，随时还能找回来」，属于空头承诺。
   - 必要性：任务多了需要减负，顺手堵上文案漏洞。实现小（会话元数据/侧栏列表过滤/系统设置已归档页）。

4. **应用内文件编辑 / 保存 / 重命名**
   - WorkBuddy 证据：`editor.startEditing`、`mediaPreview.rename*`、`contextMenu.saveAs/showSource`。
   - OmpBuddy 现状：文件预览只读（文本高亮 + 图片），文件树只读。
   - 必要性：coding 场景高频小改文件/改文件名，不用切外部编辑器。实现中小：现有高亮视图切编辑、保存 IPC（mtime 冲突提示）、重命名（未保存先拦截）。

### P1 — 建议做

5. **消息级回退 / 重放**
   - WorkBuddy 证据：`userMessageActions.revertToThisVersion/resend`（仅文案，未检索到渲染层引用，按未上线对待）。
   - omp 原生依据：RPC `fork`、`branch`、`navigate_tree`（`wire/commands.ts:353-382`；`navigate_tree` 支持 `entryId` + 可选 `summarize`，会话忙碌时拒绝）；`get_branch_messages`。
   - 建议：按「从某条用户消息回退/重新生成」实现，与 #2 备份联动可恢复文件。OmpBuddy 当前只用了 `fork`。

6. **个性化中心**
   - WorkBuddy 证据：`settings.personalization.*`（8 档回复风格、自定义指令、USER/IDENTITY/SOUL/MEMORY.md 本地记忆文件、欢迎语/文件修改过程/后续推荐开关）。
   - omp 原生依据：`personality` 设置（`packages/coding-agent/src/config/settings.ts`、system prompt personality block；`settings docs` 里 Personality 相关项）、`PERSONALITY.md`、`APPEND_SYSTEM.md`、`AGENTS.md`。
   - 建议：不造并行记忆格式；风格预设写进 `PERSONALITY.md` 或 omp `personality` 设置，自定义指令写 `APPEND_SYSTEM.md`，长期记忆文件直接映射 omp 原生文件；补欢迎语/后续推荐等开关（若已有类似开关则复用）。

7. **快捷键设置 + 全局快捷键**
   - WorkBuddy 证据：`shortcut-registry-Ba-lOktw.js`（可改键、冲突检测、恢复默认；全局热键唤起/隐藏主窗口、截图）。
   - OmpBuddy 现状：硬编码 `Ctrl+K/B/W`（`src/App.tsx:4037-4048`），无设置页、无全局热键、无托盘隐藏。

8. **桌面常驻**
   - WorkBuddy 证据：`conversation.windowTaskRunning.*`（关闭窗口后任务继续后台运行）、`settings.autoLaunch`（开机自启）、`settings.preventSleep`/`preventSystemSleepWhileRunning`、`settings.notification.*`。
   - OmpBuddy 现状：无 Tray/autoLaunch/powerSaveBlocker，关闭窗口即退出（macOS 除外）；通知只接 Automation；`conversation.window-task-runing` 无处理。

9. **预览格式补齐**
   - WorkBuddy 证据：Markdown/HTML/PDF/音频/视频预览与失败兜底。
   - OmpBuddy 现状：只支持文本高亮 + 图片；binary 只显示大小。Chromium 原生支持 PDF/音频/视频/HTML；Markdown 有现成渲染组件可复用。

10. **字号 + 简洁模式**
    - WorkBuddy 证据：`settings.fontSize`（6 档，5/6 仅对话区）、`settings.compactMode`（隐藏部分装饰元素）。
    - OmpBuddy 现状：无字号/密度设置。建议通过 CSS 变量缩放 + compact class 实现。

11. **发送模式设置**
    - WorkBuddy 证据：`settings.conversationFlow.queueSendMode`（默认立即插话 vs 排队）。
    - OmpBuddy 现状：运行中只能 `follow_up` 再提升，无默认 steer 选项；omp RPC `steer` 与 `follow_up` 均可用。

### P2 — 可选加分

| 功能 | 证据/现状 | 说明 |
|---|---|---|
| 存储清理 | `settings.storage.*` | 过期日志/诊断数据/安装残留/运行时缓存清理；诊断目前只显示大小 |
| 产物/概览/任务进程 + 按轮变更 | `detailPanel`/`artifactSlot`/`changes.source.*` | 右栏缺产物总览和「上轮/本会话」diff 过滤 |
| 跟进推荐 `askFollowup` | `tool.askFollowup.*`（slot chunk 引用） | 回复后生成后续任务建议；需额外模型调用，注意成本 |
| 闲置能力清理 | `idleCapability.*` | 按上次使用时间批量停用不用的 skill/MCP/agent；需给能力使用打时间戳 |
| 数据导入 | `settings.dataImport.*`（132 条） | 从 ChatGPT/Claude/Cursor 等导入记忆/技能/MCP/会话；建议先做 skills+MCP+记忆 |
| 语音输入 / 朗读 | `voice.*`/`tts.*`（hooks chunk 引用） | WorkBuddy ASR/TTS 走云端；OmpBuddy README 已注明 STT 占位。TTS 可先用本地 `speechSynthesis`；STT 需可插拔 provider |
| MCP 工具级开关 + 工具数预警 | 工具管控页 | omp 有逐工具 `.enabled`；OmpBuddy 能力中心只有服务器级启停 |
| 安全中心简化版 | `settings.securityCenter.*` | 只做 omp 已有能力的 GUI：审批模式、`tools.approval.<tool>`、`tools.restrictedFolders`、approval-cache 管理；不搬文件/命令/网络优先级规则、审计日志、AI 审批 |
| Git URL 克隆新建任务 | `taskStarter.*` | OmpBuddy 目前只选已有工作区/分支，无 clone |
| AI 创建技能/专家提示 | `skills.*`/`expertCenter.*` | 能力中心加示例 prompt 模板 |

## 4. 不建议复刻

- 云端/企业：collab 项目协作、云助理/同事、企业 Buddy、腾讯文档/ima/乐享/企微/WeCom、资料库/知识库、Genie 应用与云服务、云仓库/云沙箱/云电脑、远程桌面/手机端、Claw IM、专家市场/排行榜/分享赚积分、订阅/支付/邀请。
- 电脑操控 / 浏览器扩展控制 / 远程桌面（README 已知限制已声明不做）。
- 办公套件（docx/pptx/xlsx/xmind/smartsheet）：依赖自研 editor_sdk / 腾讯文档云。
- 桌面 Buddy、付费主题皮肤、签到/积分、默认打开方式注册、MCP Apps 渲染（omp 线协议无对应能力）。

## 5. 建议推进顺序

1. 工作区授信 / 受限模式
2. 编辑前自动备份 + 一键恢复（再补版本列表与 diff）
3. 会话归档 + 应用内文件编辑/保存/重命名 + 预览格式
4. 快捷键自定义/全局热键 + 托盘/后台运行/自启/防休眠/通知 + 字号/简洁模式
5. 个性化中心映射 omp；消息级回退接 `navigate_tree`；发送模式
6. P2 按需：存储清理、按轮变更、跟进推荐、闲置能力、数据导入、语音/TTS、MCP 工具级开关、安全中心简化版、Git clone、AI 创建技能提示

## 6. 风险与待确认

- 少数 WorkBuddy 文案存在但当前版本未启用（无代码引用），实施前需再次确认能力是否上线。
- 工作区授信需要确认 omp `--untrusted-project` / `OMP_UNTRUSTED_PROJECT=1` 在 `--mode rpc-ui` 内核路径上的实际行为（项目级 settings/prompts/extensions/tools/MCP 是否全部被忽略、Bash 禁用方式）。
- 编辑前备份需确认 omp extension/hook 事件与 RPC 内核的接入方式（OmpBuddy 是否已有扩展加载注入点、能否用项目外配置目录的 extension 实现，或改主进程监听工具事件）。
- 桌面常驻（Tray/autoLaunch/powerSaveBlocker/Notification）为 Electron 主进程能力，需确认打包与单实例锁、关闭到托盘的平台差异。
- 全局快捷键需确认 Electron `globalShortcut` 与设置持久化/冲突检测策略。
- 快捷键设置页涉及与现有硬编码快捷键（App.tsx）统一，避免双重触发。
- 数据导入/语音需第三方本地数据格式或外部服务，建议后置。
