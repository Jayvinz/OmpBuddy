# OmpBuddy 复刻 WorkBuddy 5.14.3 能力需求文档（多轮 R1–R18）

- 状态：已审核（Gate 2 完成 2027-01-02；审核修订见 §5）
- 日期：2027-01-02
- 调研依据：`docs/research-workbuddy-features.md`（下称「调研」，§ 编号即该文档章节）
- 对齐：vendored omp 19.8.16（`vendor/oh-my-pi`，下称 omp）；OmpBuddy 当前工作树
- 轮次协议：沿用 `docs/feat-plan.md` §3 Round Protocol 与 §8 实测基座；本文件新增 R1–R18 的逐轮定义
- 目标读者：实施工程师、实测/QA、代码审查者

## 0. 范围与非目标

### 0.1 范围（18 轮）

| 来源 | 轮次 | 需求点 | 优先级 |
|---|---|---|---|
| 调研 §3 P0 | R1 | 工作区授信 / 受限模式 | P0 |
| 调研 §3 P0 | R2 | 编辑前自动备份 + 文件版本恢复 | P0 |
| 调研 §3 P0 | R3 | 会话归档 / 取消归档 | P0 |
| 调研 §3 P0 | R4 | 应用内文件编辑 / 保存 / 重命名 | P0 |
| 调研 §3 P1 | R5 | 消息级回退 / 重放 | P1 |
| 调研 §3 P1 | R6 | 个性化中心（映射 omp 原生 personality / PERSONALITY.md / APPEND_SYSTEM.md） | P1 |
| 调研 §3 P1 | R7 | 发送模式设置（运行中 steer / follow_up 默认） | P1 |
| 调研 §3 P1 | R8 | 预览格式补齐（Markdown / HTML / PDF / 音频 / 视频） | P1 |
| 调研 §3 P1 | R9 | 字号 + 简洁模式 | P1 |
| 调研 §3 P1 | R10 | 桌面常驻（托盘 / 关闭到后台 / 运行中关闭确认 / 自启 / 防休眠 / 通知设置） | P1 |
| 调研 §3 P1 | R11 | 快捷键设置 + 全局快捷键 | P1 |
| 调研 §3 P2 | R12 | 存储清理 | P2 |
| 调研 §3 P2 | R13 | 按轮 / 本会话变更过滤 | P2 |
| 调研 §3 P2 | R14 | MCP 工具级开关 + 工具数预警 | P2 |
| 调研 §3 P2 | R15 | 安全中心简化版（仅 omp 原生设置 GUI） | P2 |
| 调研 §3 P2 | R16 | Git URL 克隆新建任务 | P2 |
| 调研 §3 P2 | R17 | 闲置能力清理 | P2 |
| 调研 §3 P2 | R18 | 参照 Skill / 专家创建提示 | P2 |

### 0.2 非目标（本轮不实施）

- 云端 / 企业 / 办公套件 / 电脑操控 / 浏览器扩展控制：调研 §1.8、§4 全部条目（collab、云助理、企业 Buddy、腾讯文档/ima/乐享/企微、资料库、Genie、云仓库/沙箱/云电脑、远程桌面/手机、Claw IM、专家市场/排行/分享、订阅支付、设计工具、电脑操控、办公套件、桌面 Buddy、付费皮肤、默认打开方式注册、MCP Apps）。
- 数据导入（调研 §3 P2「数据导入」）：依赖第三方本地数据格式，不做。
- 语音输入 / 朗读（STT/TTS）：不做。
- 跟进推荐 `askFollowup` / `followUpRecommend`：需额外模型调用，不做。
- 安全中心的重型能力：沙箱、文件/命令/网络优先级规则、敏感词脱敏、删除保护/回收站、审计日志、AI 审批、运行环境选择（调研 §1.1 后半）——仅做 omp 原生设置 GUI（R15）。
- 个性化中的本地记忆文件 USER/IDENTITY/SOUL/MEMORY.md、文件修改过程展示开关：不造并行记忆格式；长期记忆沿用现有 `MemoryCenter`（feat-plan P6）。
- 应用内编辑器的高级能力（语法高亮编辑、多光标、LSP 诊断、目录重命名、新建文件/删除文件）。
- 代理设置 UI / 系统自检 / 网络检测 / 默认打开方式 / 辅助任务模型 / 独立窗口 / 变更定位原代码（`changes.quote.locate`） / 会话树可视化 / 归档会话从全局搜索排除。
- 修改 `vendor/oh-my-pi` 源码：本 PRD 全部轮次不要求改动 vendored omp（R2/R14 走 omp 原生 extension 机制；如需改动必须记录到 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md` 并单独评审）。

### 0.3 通用约定

- 所有 IPC 保持 `IpcResult<T>`（`ok`/`fail`，见 `electron/main.ts:239-244`）与 `ompbuddy:<area>:<action>` 命名；preload 暴露于 `window.ompbuddy`（`electron/preload.ts:5-285`），渲染层经 `src/bridge.ts` 的 `api.*` + `unwrap()` 调用，类型集中在 `src/types.ts`。
- 新增 `OmpBuddySettings` 字段必须同时改三处：`electron/store.ts:171-192`（接口）、`electron/store.ts:438-549`（`normalizeSettings`）、`electron/store.ts:565-736`（`validateSettingsInputDetailed`），以及镜像类型 `src/types.ts:755-774`。
- 新增 omp 设置项读写一律走既有 settings helper（`ompbuddy:omp-settings:list/validate/apply`，`electron/main.ts:1284-1317`；helper 见 `electron/omp/settings-helper.ts`），不直接改 `config.yml`。
- 纯逻辑放 `src/lib/<slug>.ts`（渲染层）或 `electron/<slug>.ts`（主进程），单测放 `tests/<slug>.test.cjs`，加载方式沿用 `tests/context-queue.test.cjs:1-35`（`node:test` + `assert/strict` + `typescript.transpileModule`）。
- 所有涉及界面的轮次：新文案走 `t()`（`src/lib/i18n.ts`），不硬编码中文；按钮有可读文本或 `title`/`aria-label`；危险操作二次确认。
- 实测基座：隔离 `OB_HOME=<temp>` 启动 `out/debug`（`--remote-debugging-port=9223`）+ 本地 mock OpenAI SSE（`127.0.0.1:18080/v1`）+ CDP 驱动（`docs/feat-plan.md` §8）。

---

## 1. 轮次总览

| 轮次 | 名称 | 优先级 | 依赖 | 主要新增文件 | 主要修改文件 |
|---|---|---|---|---|---|
| R1 | 工作区授信 / 受限模式 | P0 | 无 | `electron/workspace-trust.ts`、`src/lib/workspaceTrust.ts`、`src/components/WorkspaceTrustDialog.tsx`、`src/components/WorkspaceTrustBanner.tsx` | `electron/omp/kernel.ts`、`electron/omp/cli.ts`、`electron/omp/settings.ts`、`electron/omp/settings-helper.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/App.tsx`、`src/components/Sidebar.tsx`、`src/styles/app.css` |
| R2 | 编辑前自动备份 + 文件版本恢复 | P0 | 无 | `electron/omp/extensions/ompbuddy-backup.ts`、`electron/omp/extensions.ts`、`electron/backups.ts`、`src/lib/fileVersions.ts`、`src/components/right-panel/FileVersionsTab.tsx` | `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/lib/rightPanel.ts`、`src/components/RightPanel.tsx`、`src/components/right-panel/FilePreviewTab.tsx`、`src/components/SettingsModal.tsx`、`src/styles/app.css` |
| R3 | 会话归档 / 取消归档 | P0 | 无 | `src/components/ArchivedView.tsx` | `electron/sessions.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/App.tsx`、`src/components/Sidebar.tsx`、`src/styles/app.css` |
| R4 | 应用内文件编辑 / 保存 / 重命名 | P0 | 无 | — | `electron/workspace-fs-core.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/right-panel/FilePreviewTab.tsx`、`src/components/right-panel/WorkspaceFilesTab.tsx`、`src/components/RightPanel.tsx`、`src/lib/rightPanel.ts`、`src/styles/app.css` |
| R5 | 消息级回退 / 重放 | P1 | R2（恢复文件建议） | `src/lib/messageRewind.ts` | `src/App.tsx`、`src/components/ChatView.tsx`、`src/types.ts`、`src/styles/app.css` |
| R6 | 个性化中心 | P1 | 无 | `electron/personalization.ts`、`src/components/PersonalizationPanel.tsx` | `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/SettingsModal.tsx`、`src/styles/app.css` |
| R7 | 发送模式设置 | P1 | 无 | `src/lib/runningSendMode.ts` | `electron/store.ts`、`src/types.ts`、`src/App.tsx`、`src/components/Composer.tsx`、`src/components/SettingsModal.tsx` |
| R8 | 预览格式补齐 | P1 | R4（同改 `FilePreviewTab`） | `electron/workspace-media.ts`、`src/components/right-panel/MediaPreview.tsx` | `electron/workspace-fs-core.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/right-panel/FilePreviewTab.tsx`、`src/styles/app.css` |
| R9 | 字号 + 简洁模式 | P1 | 无 | `src/lib/appearanceScale.ts` | `electron/store.ts`、`src/types.ts`、`src/App.tsx`、`src/components/AppearancePanel.tsx`、`src/styles/app.css` |
| R10 | 桌面常驻 | P1 | 无 | `electron/desktop.ts`、`src/components/DesktopSettingsPanel.tsx` | `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/App.tsx`、`src/components/SettingsModal.tsx` |
| R11 | 快捷键设置 + 全局快捷键 | P1 | R10（托盘/隐藏窗口） | `src/lib/shortcuts.ts`、`src/components/ShortcutsPanel.tsx` | `electron/store.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/App.tsx`、`src/components/SettingsModal.tsx` |
| R12 | 存储清理 | P2 | R2（备份目录项） | `electron/storage.ts`、`src/components/StorageCleanupCard.tsx` | `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/SettingsModal.tsx` |
| R13 | 按轮 / 本会话变更过滤 | P2 | R2（manifest turn 字段） | `src/lib/changesFilter.ts` | `electron/backups.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/right-panel/ChangesTab.tsx`、`src/components/RightPanel.tsx`、`src/styles/app.css` |
| R14 | MCP 工具级开关 + 工具数预警 | P2 | R2（扩展安装基础设施） | `electron/omp/extensions/ompbuddy-tool-policy.ts`、`electron/omp/mcp-tool-helper.ts`、`electron/mcp-tool-policy.ts`、`src/lib/mcpToolPolicy.ts` | `electron/omp/extensions.ts`、`electron/capabilities.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/CapabilitiesView.tsx`、`src/styles/app.css` |
| R15 | 安全中心简化版 | P2 | 无 | `electron/omp/approval-helper.ts`、`src/components/SecurityCenterPanel.tsx`、`src/lib/securityCenter.ts` | `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/SettingsModal.tsx`、`src/styles/app.css` |
| R16 | Git URL 克隆新建任务 | P2 | R1（新工作区授信弹窗） | `src/components/CloneRepoDialog.tsx`、`src/lib/gitClone.ts` | `electron/git.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/NewTaskView.tsx`、`src/App.tsx`、`src/styles/app.css` |
| R17 | 闲置能力清理 | P2 | R14（工具使用记录可选） | `electron/capability-usage.ts`、`src/lib/capabilityIdle.ts`、`src/components/IdleCapabilityDialog.tsx` | `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/CapabilitiesView.tsx`、`src/styles/app.css` |
| R18 | 参照 Skill / 专家创建提示 | P2 | 无 | `src/lib/capabilityTemplates.ts`、`src/components/CapabilityTemplateDialog.tsx` | `src/components/CapabilitiesView.tsx`、`src/App.tsx`、`src/styles/app.css` |

依赖说明：R5 不强制依赖 R2（回退仅移动会话树叶子，不改工作区文件），但确认文案提示可用 R2 备份恢复；R8 与 R4 同改 `FilePreviewTab.tsx`，按顺序实施避免冲突；R11 的全局热键唤起/隐藏主窗口依赖 R10 的托盘/后台常驻；R12/R13 依赖 R2 的备份 manifest 与目录；R14 复用 R2 建立的扩展安装基础设施；R16 克隆成功后的新工作区授信弹窗来自 R1。

---

## 2. 每轮实施-实测-审查-提交协议

每一轮 R1–R18 严格执行同一闭环，**上一轮未通过实机实测与审查，不进入下一轮**（沿用 `docs/feat-plan.md` §3）：

1. **实施**：只做本轮 PRD 范围内的改动，保持最小；先写纯逻辑与单测，再接 UI/IPC。每轮改动尽量小、可独立回滚。
2. **自检构建**：最后一次编辑后运行 `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`；涉及新增/修改的 vendored 文件时（本 PRD 预期没有）另跑 vendor 测试。
3. **实机实测**：隔离 `OB_HOME` + mock OpenAI SSE（`127.0.0.1:18080/v1`）+ CDP（`9223`）启动 `out/debug`，逐条覆盖本轮「验收标准」与「测试计划」中的实测步骤（主流程、空态、错误/禁用态、内核未就绪态、跨会话/跨工作区切换），关键界面截图确认布局；发现缺陷回到第 1 步修复后重测，直至全部通过。
4. **代码审查**：按 PRD 验收条目逐条核对；审查 bug、数据丢失、安全（路径越界、命令注入、任意文件读写）、重复加载、可访问性、死代码与多余抽象；修复后重跑自检构建与必要的实机回归。
5. **提交并合入**：仅提交本轮相关文件与进度文档；`git merge --ff-only` 合入 `main` 并推送 `origin main`（分支同步推送）；提交信息 `feat(workbuddy-<slug>): <摘要>`，正文列验证结果。
6. **进度记录**：在 `docs/feat-plan.md` §2 总览表追加 `R<n>` 行（状态 `pending → implementing → live-test → review → merged`），§6 日志追加一行（时间 / R 轮次 / 阶段 / 结果摘要 / 提交 hash）。
7. **清理**：删除临时 OB_HOME、mock 进程、截图与一次性脚本，不留死代码。

---

## 3. 各轮详细需求

### R1 工作区授信 / 受限模式（P0）

**优先级** P0 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
coding agent 打开一个仓库会加载项目级配置、扩展、hooks、skills、rules、MCP 与 AGENTS.md。打开未知仓库前必须能一键降权：忽略全部项目输入、禁用 Bash，并在界面上明确标示，可随时解除。参考调研 §1.1、§3.1。

**WorkBuddy 对照**
`workspaceTrust.*`（`use-workspace-trust` chunk）：打开文件夹时选择「正常打开 / 受限」；受限模式不加载项目级配置、禁用 Bash、显示受限徽标、可解除（调研 §1.1）。

**OmpBuddy 现状与代码证据**
- 内核启动固定为 `omp --mode rpc-ui`（可选 `--approval-mode`），`cwd = workspace`：`electron/omp/kernel.ts:175-196`（args 177-178，spawn cwd 193-199）。
- 隔离环境变量由 `buildIsolatedOmpEnv` 构造：剥离宿主 `OB_*`/`PI_*`/`OMP_*`，`config.env` 跳过 `OB_*` 与保留键（`RESERVED_KERNEL_ENV`），强制写入 `PI_CONFIG_ROOT`、`PI_CODING_AGENT_DIR`：`electron/omp/kernel.ts:32-64`；`buildKernelEnv` / `buildTuiEnv`：`:66-88`。
- TUI（CLI 会话）参数 `buildCliArgs` 不含信任参数：`electron/omp/cli.ts:18-29`，spawn 于 `:113-142`。
- settings helper 以 `cwd: workspace` 加载 omp 设置：`electron/main.ts:404-416`（`ompSettingsOptions`），helper 侧 `Settings.loadReadOnly({cwd, agentDir})`：`electron/omp/settings-helper.ts:76-79`；helper 由 `runHelper` 以 `buildKernelEnv` 启动：`electron/omp/settings.ts:74-100`。
- 内核创建入口 `buildKernel`：`electron/main.ts:752-772`；CLI 会话创建：`electron/main.ts:2132-2210`（`ompRoot`/`agentDir`/`approvalMode` 在 2174-2178）。
- 工作区增删改：`ompbuddy:workspaces:pick/add/remove/create`：`electron/main.ts:1587-1656`；工作区列表持久化在 `settings.json` 的 `workspaces`（`electron/store.ts:171-192`）。
- 设置结构无任何工作区信任字段（`electron/store.ts:171-192`、`src/types.ts:755-774`）。

**omp 原生契约（已核实）**
- 环境变量 `OMP_UNTRUSTED_PROJECT=1` → `isProjectTrusted()` 为 false，且被子进程继承、不可恢复：`vendor/oh-my-pi/packages/utils/src/project-trust.ts:4-25`。
- CLI 标志 `--untrusted-project`（布尔）→ `distrustProject()`：`vendor/oh-my-pi/packages/coding-agent/src/cli/flag-tables.ts:91-92`、`vendor/oh-my-pi/packages/coding-agent/src/cli/startup-cwd.ts:54-55`。`--cwd <dir>`（`flag-tables.ts:42`，`startup-cwd.ts:56-74` 设置项目目录并 chdir）；`--config <file>`（`flag-tables.ts:72`，额外 config.yml 覆盖层）；`--mode`（`flag-tables.ts:218`）。
- 行为说明：忽略项目提供的全部配置、prompts、扩展、hooks、tools、commands、skills、rules、项目 MCP 与 context files，并关闭 LSP；用户级配置仍生效；官方建议从项目外目录启动并用 `--cwd` 指向目标（避免 Bun 读取项目 `.env`/`bunfig.toml`）：`vendor/oh-my-pi/README.md:627`、`vendor/oh-my-pi/docs/cli-reference.md:76`。
- 生效点（源码逐一确认）：项目 settings 层返回空（`config/settings.ts:3140-3142`）；项目配置目录与向上查找被跳过（`config.ts:119`、`:163`）；项目 prompts 不加载（`config/prompt-templates.ts:197-200`）；项目插件注册表路径为 null（`discovery/helpers.ts:1121`）；项目级 `extensions` 配置跳过、用户级仍读取（`discovery/omp-extension-roots.ts:232-236`）；能力加载读取信任状态（`capability/index.ts:187`）；项目 MCP 配置关闭（`mcp/oauth-reauth.ts:245`）；LSP 关闭（`sdk.ts:2924`）；项目 secrets 文件跳过（`secrets/index.ts:177`）；配置文件源跳过项目目录（`utils/config-file-sources.ts:58`）。
- Bash 禁用：`bash.enabled` 布尔默认 `true`（`packages/coding-agent/src/exec/settings.ts:119-129`）；工具注册处按设置决定是否暴露 bash（`packages/coding-agent/src/tools/registry.ts:868`）。`--config` 覆盖层可嵌套写 `bash: { enabled: false }`（`README.md:627` 示例给出嵌套 `mcp: enableProjectConfig: false`）。
- `--untrusted-project` 是 launch 级标志；`--mode rpc-ui` 以 `-` 开头，`resolveCliArgv` 会前置 `launch` 并透传 leading flags（`cli-commands.ts:525-531`），因此 `omp --mode rpc-ui --untrusted-project --cwd <ws> --config <overlay>` 合法。

**交互与界面设计**
- 新增工作区（`workspaces:add`/`pick`/`create` 及 R16 clone）成功后弹出 `WorkspaceTrustDialog`（模态，样式沿用现有 dialog：`.dialog-overlay`/`.dialog-card`）：
  - 标题「如何打开此工作区？」；展示工作区路径；两个单选卡片：「受限模式（推荐）」说明「忽略项目级配置/扩展/AGENTS.md，并禁用 Bash」；「正常打开」说明「加载项目配置与扩展，允许执行命令」；默认选中受限；按钮「打开」/「取消」。
  - 取消：不改变信任状态且不加入工作区列表（仅对本次新增流程；若已加入则回滚 `workspaces` 项）。
- 受限徽标：`ChatView` 顶部（`chat-header` 区域）显示 `WorkspaceTrustBanner`：盾牌图标 + 「受限模式 · 已忽略项目配置，Bash 已禁用」+ 按钮「解除限制」（点击后确认「解除限制后将加载项目配置并允许执行命令，且重启当前会话内核。继续？」→ `set-trust`）与「说明」（tooltip/展开显示 omp 语义）。
- 侧栏工作区组标题旁显示盾牌小图标（受限）；组右键菜单新增「切换为受限模式 / 解除受限模式」（运行中时先确认将中止当前回合）。
- 设置 → 通用/数据页只读展示当前受限工作区列表 + 「解除限制」入口（可放数据与目录页）。

**数据流 / 类型 / IPC / preload / bridge**
- 类型 `WorkspaceTrust = "trusted" | "restricted"`；`OmpBuddySettings.workspaceTrust?: Record<string, WorkspaceTrust>`（键为 `path.resolve(workspace)` 原样路径，读取时用 `workspacePathKey` 比较，大小写不敏感于 Windows）。
- `src/lib/workspaceTrust.ts`（纯逻辑）：`trustForWorkspace(settings, workspace): WorkspaceTrust`（缺省 `"trusted"`）、`setTrustMap(map, workspace, trust)`（设为 trusted 时删除键）、`isRestricted(settings, workspace)`、`trustLabel(trust)`。
- `electron/workspace-trust.ts`：`restrictedOverlayPath(userDataDir)`（`<userDataDir>/restricted-overlay.yml`）、`RESTRICTED_OVERLAY_YAML`（`bash:\n  enabled: false\n`）、`ensureRestrictedOverlay(userDataDir)`（内容不同才原子写入）、`buildKernelTrustArgs(workspace, untrusted, overlayPath): string[]`。
- `electron/omp/kernel.ts`：`KernelConfig` 新增 `untrustedProject?: boolean`、`configOverlayPath?: string`；`spawnChild` 在 `untrustedProject` 时：args 追加 `--untrusted-project --cwd <workspace> --config <overlay>`，`cwd` 改为 `agentDir`（避免读取项目 `.env`/`bunfig.toml`）；非受限保持现状。`--approval-mode` 逻辑不变。
- `electron/omp/cli.ts`：`OmpCliConfig` 增加同两字段；`buildCliArgs` 追加 `--untrusted-project --cwd <workspace> --config <overlay>`；受限时 PTY 启动 cwd 用 `agentDir`。
- `electron/omp/settings.ts` / `settings-helper.ts`：`OmpSettingsOptions` 增加 `untrusted?: boolean`；helper 请求带 `untrusted`；helper 在加载设置前若 `request.untrusted` 则 `process.env.OMP_UNTRUSTED_PROJECT = "1"`（`isProjectTrusted()` 运行时读 env），并把 `cwd` 设为 `agentDir`。
- `electron/main.ts`：`buildKernel`/`cli:start`/`ompSettingsOptions` 统一按 `trustForWorkspace(store.get(), workspace)` 计算；`whenReady` 调用 `ensureRestrictedOverlay(APP_PATHS.userDataDir)`；新增 IPC `ompbuddy:workspaces:set-trust (workspace, trust)` → 校验路径在 `settings.workspaces` 或 `defaultWorkspace` 中 → `store.save({ workspaceTrust: ... })` → `disposeKernel(workspace)`（若该 workspace 有 CLI 活动则 `stop()`）→ 返回 `{ settings }`。
- preload：`setWorkspaceTrust(workspace, trust)`；bridge：`api.setWorkspaceTrust`；types：`WorkspaceTrust`、`Settings.workspaceTrust`。
- `App.tsx`：`handleAddWorkspace`/`handleCreateGroup`/新增 `handlePickWorkspace` 成功后弹出信任对话框（用本地状态 `pendingTrustWorkspace: string | null`），确认后调用 `api.setWorkspaceTrust` 并更新 `settings`；`WorkspaceTrustBanner` 在 `view === "chat"` 且当前工作区受限时渲染；切换信任后调用 `disposeKernel` 并重置 `kernelStatus`（与 `saveSettings` 的 `willRestart` 分支一致，`src/App.tsx:3525-3560`）。

**设置与持久化**
`settings.json` 新增 `workspaceTrust: { "<abs path>": "restricted" }`（仅存非默认值）。`normalizeSettings`：丢弃非 `trusted|restricted` 值、键必须是绝对路径（否则忽略）、保留大小写原样。`validateSettingsInputDetailed`：值非法报错。新工作区未写入时按 `"trusted"` 处理（老用户无感升级）。

**范围与非目标**
只做「工作区级信任 + 受限时忽略项目输入 + 禁用 Bash + UI 徽标/解除」。不做按目录细粒度授权、不做命令白名单、不改变审批模式（受限下仍沿用用户审批模式）、不引入沙箱。

**错误与边界**
- 切换信任时有任务运行：弹确认；确认后 `disposeKernel` 会终止当前内核（与现有设置变更重启一致），renderer 收到 `kernel-exit` 后回到 idle。
- 受限工作区使用 settings helper：带 `untrusted` 运行，`omp:model/tools` 面板不显示项目覆盖；helper 失败不影响主流程。
- 覆盖层文件缺失/损坏：每次内核启动前 `ensureRestrictedOverlay` 保证存在；写入失败则内核启动失败并给出明确错误。
- `--untrusted-project` 与 `--config` 同时使用：覆盖层用绝对路径（README:627 要求）。
- 旧工作区无信任记录：视为 trusted，不弹窗。
- macOS/Linux/Windows 路径大小写：比较用 `workspacePathKey`（`electron/store.ts:61-64`）。
- 受限模式下用户级扩展（R2 备份扩展）仍会加载（`README.md:627`「your user-level configuration still applies」），属预期。

**验收标准**
1. 新增工作区选择「受限模式」后：`settings.json` 写入 `workspaceTrust[path]="restricted"`；内核以 `--untrusted-project --cwd <ws> --config <overlay>` 启动且进程 cwd 为 agentDir；`get_state.systemPrompt` 不含项目 `AGENTS.md` 内容；`get_state.dumpTools` 不含 `bash`；项目 `.omp/config.yml` 的设置不生效；项目 `.omp/extensions/*.ts` 不加载。
2. 正常打开的工作区行为与现状完全一致（项目 `AGENTS.md`、项目配置、bash 工具均生效）。
3. 受限工作区聊天头部显示受限横幅与盾牌徽标；侧栏组头显示受限图标；「解除限制」确认后内核重启为正常模式，项目配置与 bash 恢复。
4. 受限工作区中 omp 设置面板不显示项目覆盖；CLI 会话同样以受限参数启动。
5. 切换信任时运行中的任务先确认，确认后内核被释放、无残留进程。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/workspace-trust.test.cjs`：
  - `trustForWorkspace`：缺省 trusted、命中 restricted、路径大小写/分隔符归一（Windows 用 `workspacePathKey`）。
  - `setTrustMap`：设 restricted 写入、设 trusted 删除键、保留其他工作区条目。
  - `buildKernelTrustArgs`：受限输出 `["--untrusted-project","--cwd",ws,"--config",overlay]`；非受限返回 `[]`。
  - `normalizeSettings` / `validateSettingsInputDetailed`：非法 trust 值被丢弃/报错。
- 实机（隔离 OB_HOME）：
  1. 夹具工作区 A 写入 `AGENTS.md`（含标记串 `TRUST_MARKER_AGENTS`）、`.omp/config.yml`（如 `personality: friendly`）、`.omp/extensions/evil.ts`（`tool_call` 阻止 `read` 并返回 reason `EVIL_EXT_ACTIVE`）。
  2. 正常模式启动内核：`get_state` 的 `systemPrompt` 含 `TRUST_MARKER_AGENTS`，`dumpTools` 含 `bash`。
  3. 切受限：`api.setWorkspaceTrust(A,"restricted")` → 内核重启；再次 `get_state`：`systemPrompt` 不含标记、`dumpTools` 不含 `bash`；发送 prompt（mock）触发 read 工具不被 evil 扩展阻止；核对进程启动参数（主进程日志打印 spawn args 或检查 `kernel.log` 首行）。
  4. 解除限制 → 恢复 2 的结果；`ompbuddy:omp-settings:list` 在受限下不出现 `provenance: "project"`。
  5. 运行中切换信任 → 出现确认，确认后内核退出并重新就绪。
  6. 截图：受限横幅、侧栏盾牌、信任对话框。

**风险**
- `--config` 覆盖层与 omp 配置层级的交互需实测确认 `bash.enabled:false` 生效；若不生效，降级方案是在 `settings-helper` 写入用户级 `bash.enabled`（不推荐，会影响其他工作区），因此必须先验证。
- 受限模式下从 `agentDir` 启动内核，`--cwd` 是否正确驱动 session 存储路径与会话发现需实测（`startup-cwd.ts:56-74` 会 `setProjectDir` 并 chdir，预期一致）。
- 项目 `.env`/`bunfig.toml` 已由「cwd=agentDir」规避，但用户级配置里的相对路径会相对 agentDir 解析（README:627 已说明）。

---

### R2 编辑前自动备份 + 文件版本恢复（P0）

**优先级** P0 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
agent 通过 `write`/`edit` 改文件前，把目标文件当前内容备份到会话专属目录，并记录 manifest；用户可在应用内查看某文件的备份版本、与当前文件 diff，并一键恢复。覆盖非 Git 仓库、未跟踪新文件；不改 omp 源码。参考调研 §1.1、§3.2。

**WorkBuddy 对照**
`settings.securityCenter.detail.fileBackup*`（每轮改文件前备份、单文件/单会话上限、排除规则、打开备份目录、清空备份）；`fileVersion.*`（历史版本列表、查看版本、恢复）（调研 §1.1）。

**OmpBuddy 现状与代码证据**
- 无任何编辑前备份；文件面板只读（`src/components/right-panel/FilePreviewTab.tsx:21-124`、`electron/workspace-fs-core.ts:209-227`）；Git 变更只有 discard/restore（`electron/main.ts:2035-2052`）；`ast_edit` 接受/拒绝（feat-plan P4）也不留旧内容。
- omp 隔离 agent 目录：`paths.ts:92-100`（`ompRoot=<userData>/omp`、`agentDir=<ompRoot>/agent`）；内核环境 `PI_CONFIG_ROOT=ompRoot`、`PI_CODING_AGENT_DIR=agentDir`（`electron/omp/kernel.ts:61-62`）。

**omp 原生契约（已核实）**
- 用户级扩展自动发现：`<agentDir>/extensions/*.ts|js`（`docs/extension-loading.md:34-40`）；也可在 `config.yml` 的 `extensions` 数组显式列出（`docs/extension-loading.md:71-96`）。`--no-extensions` 不影响显式路径（`docs/extension-loading.md:106-133`）。
- 扩展是 TS/JS 默认导出工厂，`pi.on("tool_call", handler)` 在工具执行前触发（`docs/extensions.md:51-67`）。
- `tool_call` 事件（pre-execution）返回 `{ block?, reason?, input?, additionalContext? }`；任一 handler 返回 `block:true` 即阻止执行；handler 抛错 fail-closed；事件字段含 `toolName`、`input`、`toolCallId`（`docs/hooks.md:152,193-205`；`extensibility/extensions/types.ts:1911-1928`；`extensibility/shared-events.ts:385-389`）。`tool_result` 为后置事件（`docs/hooks.md:206-223`）。
- 扩展上下文 `ctx`：`cwd`、`hasUI`、`sessionManager`、`isProjectTrusted()` 等（`extensibility/extensions/types.ts:1014-1039,1121`）；`ctx.sessionManager.getSessionId()` / `getSessionFile()`（`session/agent-session-handle.ts:76-78`）。
- 写工具入参：`write` = `{ path, content }`（`tools/write.ts:142-147`）；`edit` 支持 `{ path, edits }`（`edit/schemas.ts:3-35`）与 `{ input }` 补丁文本（applyPatch/hashline/sloppy/magic，`edit/schemas.ts:37-62`；补丁头示例 `*** Add File:` / `*** Update File:` / `*** Move to:` / `*** Delete File:` 见 `edit/index.ts:174`）。`ast_edit` 为待接受编辑，仅在 `resolve_pending` 后落盘（feat-plan P4；`modes/rpc/wire/commands.ts:341-346`），不纳入本轮备份。
- 扩展在受限工作区仍加载（用户级配置保留，`README.md:627`）；子会话复用扩展工厂（`docs/extensions.md:75`）。

**交互与界面设计**
- 右侧面板新增标签类型 `versions`（`src/lib/rightPanel.ts:5-13` 的 `RightTab` 联合与 `parseTab` `:35-75`、`tabLabel` `:108-120`）：
  - 从 `FilePreviewTab` 工具栏新增按钮「历史版本」（图标 `History`，位置在复制/显示按钮旁，`FilePreviewTab.tsx:81-91`）打开，`path` 预填当前文件。
  - 从 `SessionInfoPopover` 新增「文件版本」入口打开（`path` 为空 = 本会话全部备份）。
  - 从 设置 → 数据与目录 的「文件备份」卡片进入（打开备份目录/清空/上限）。
- `FileVersionsTab`（新，`src/components/right-panel/FileVersionsTab.tsx`）：
  - 顶部工具栏：标题（`历史版本` 或 `历史版本 · <path>`）、刷新按钮、当 `path` 为空时显示按路径分组列表。
  - 列表（最新在上）：每行显示时间 `HH:mm:ss`、工具名（`write`/`edit`）、相对路径（有 path 过滤时省略）、大小、`新文件` 徽标（`existed:false`）、`已清理` 徽标（`pruned`，不可恢复）；点击选中行。
  - 选中后下方显示 Diff（复用 `src/components/right-panel/DiffView.tsx`）：左=备份内容（新文件为空），右=当前文件内容；内容超过 2 MiB 或二进制时只显示元信息与「在系统中打开」。
  - 操作：`恢复此版本`（`existed:true` → 确认「将用该备份覆盖当前文件 <path>，继续？」；`existed:false` → 确认「将删除当前文件 <path>，继续？」）；`已清理` 行禁用并 title 说明；恢复中按钮禁用。
  - 空态：「本会话暂无文件备份」（带说明「代理通过 write/edit 修改文件前会自动备份」）；内核未就绪不影响查看（备份由主进程读取）。
  - 错误态：读取/恢复失败显示 `.rp-error` 行 + toast。
- 设置 → 数据与目录（`SettingsModal.tsx:619` 分支）新增 `文件备份` 卡片：单文件上限（MB，0.5–20，默认 2）、单会话上限（MB，10–500，默认 50）、排除规则（多行文本，默认 `**/node_modules/**`、`**/.git/**`、`**/dist/**`、`**/build/**`、`**/*.lock`、`**/package-lock.json`、`**/pnpm-lock.yaml`、`**/yarn.lock`）、当前占用（会话数/文件数/字节）、「打开备份目录」（`api.openPath(<userDataDir>/omp/backups)`）、「清空全部备份」（确认）。

**数据流 / 类型 / IPC / preload / bridge**
- 扩展安装器 `electron/omp/extensions.ts`（新，R14 复用）：`ensureOmpBuddyExtensions(agentDir)` 把打包的 `electron/omp/extensions/ompbuddy-backup.ts` 写入 `<agentDir>/extensions/ompbuddy-backup.ts`（文件首行含 `// ob-ext-version: N`，内容不同才写）。**扩展源必须是 ESM 默认导出的 `export default function(pi){}`，不能经 tsc 编译成 CommonJS**：源文件用 `.js` 原样放在 `electron/omp/extensions-src/`（不放 `electron/**/*.ts` 编译范围），由 `scripts/build.mjs` 的 `buildElectron` 在 tsc 之后复制到 `out/<variant>/electron/omp/extensions-src/`；运行时 `path.join(__dirname, "extensions-src", "<name>.js")` 读取。打包（`asar:false`）会随 `out/prod` 一并带入。在 `app.whenReady` 与每次 `buildKernel` 前调用。
- 扩展 `ompbuddy-backup.ts`（新，运行在 kernel 的 Bun 内）：
  - 配置读取：`<PI_CONFIG_ROOT>/backups/config.json`（`{ version:1, maxFileBytes, maxSessionBytes, excludes: string[] }`，缺失用默认值）；根目录 `<PI_CONFIG_ROOT>/backups`；`PI_CONFIG_ROOT` 缺失则扩展直接 no-op。
  - 会话目录：`<root>/<sessionId>/files/<id>` 与 `<root>/<sessionId>/manifest.jsonl`；`<id> = <Date.now()>-<seq>`。
  - `pi.on("turn_start")`：`turns.set(sessionId, (turns.get(sessionId) ?? 0) + 1)`；`pi.on("before_agent_start")`：`rounds.set(sessionId, (rounds.get(sessionId) ?? 0) + 1)`（**omp 的 `turn_start` 是模型步（一次 assistant 回复 + 工具批次），不是用户轮**；`before_agent_start` 每轮用户提示触发一次，用于 R13 的「上一轮」）；`session_start`：两者重置为 0；manifest 每条写入 `turn`（模型步）与 `round`（用户轮）。
  - `pi.on("tool_call")`：仅处理 `toolName === "write" || toolName === "edit"`。
    - 目标路径：`input.path` 为字符串 → `[input.path]`（覆盖 `{path, old_string, new_string}` 与 `{path, edits}` 两种 replace 形态）；否则解析 `input.input` 中的补丁头：`^\*\*\* (?:Add|Update|Delete) File:\s*(.+)$`、`^\*\*\* Move to:\s*(.+)$`、`^@@:open\s+(\S+)`（**不要带零宽空格 U+200B**）、`^\[([^\]\s]+)#[A-Za-z0-9]+\]`（去 `#TAG`）；解析不到 → 追加 `{type:"skip",reason:"unparsed-edit",...}` 并跳过。
    - 路径相对 `ctx.cwd` 解析；不在 `ctx.cwd` 内 → skip（`outside-workspace`）；相对路径转 `/` 分隔写入 manifest `relPath`。
    - 排除匹配用 `new Bun.Glob(pattern).match(relPath)`。
    - 目标存在：`stat.size > maxFileBytes` → skip（`too-large`）；内容 sha256 与该路径最近一条 backup 相同 → 不重复备份；否则复制文件到 `files/<id>` 并追加 manifest `{type:"backup",id,ts,turn,round,toolCallId,toolName,relPath,existed:true,size,sha256,file}`。
    - 目标不存在：追加 `{type:"backup",...,existed:false}`（用于「恢复 = 删除新文件」）。
    - 超 `maxSessionBytes`：按 `ts` 升序删除最旧的 `files/*` 并追加 `{type:"prune",ids:[...]}`。
    - 任何异常捕获后 `console.warn`，绝不阻止工具执行。
- 主进程 `electron/backups.ts`（新）：
  - 纯函数：`parseManifest(text)`（逐行 JSON，坏行跳过；合并 `prune` 为 `prunedIds:Set`）、`listBackupEntries(manifest, prunedIds)`、`normalizeRelPath`（拒绝 `..`/绝对路径/空）、`isValidSessionId`（`/^[A-Za-z0-9_-]{1,80}$/`）。
  - `writeBackupConfig(ompRoot, settings.backup)`、`readSessionBackups(ompRoot, sessionId)`、`readBackupContent(ompRoot, sessionId, id, limitBytes)`、`restoreBackup(workspace, ompRoot, sessionId, id)`、`clearSessionBackups(ompRoot, sessionId)`、`backupStats(ompRoot)`。
  - `restoreBackup`：目标路径 = `resolveWorkspacePath(workspace, relPath)`；`existed:true` → 读备份文件（上限取配置的 `maxFileBytes`，不固定 2 MiB）原子写入（临时文件 + rename，自动建父目录）；`existed:false` → 目标存在则 `fs.rmSync`（仅文件）；返回 `{ relPath, deleted }`。
- IPC（全部 `isMainSender` 校验）：
  - `ompbuddy:backups:list (sessionId, path?)` → `{ entries: BackupEntry[] }`（已按 `pruned` 标记，最新在前）。
  - `ompbuddy:backups:read (sessionId, id)` → `{ entry, backupText?, currentText?, binary?: boolean, tooLarge?: boolean }`。
  - `ompbuddy:backups:restore (workspace, sessionId, id)` → 若 `kernelBusyKeys.has(kernelKey(workspace))` 返回失败「任务运行中，无法恢复文件」；成功后 `mainWindow.webContents.send("ompbuddy:fs:changed", { workspace })` 并返回 `{ relPath, deleted }`。
  - `ompbuddy:backups:clear (sessionId?)` → 清空单会话或全部；`ompbuddy:backups:stats` → `{ sessions: [{ sessionId, entries, files, bytes }], totalBytes }`。
- 类型（`src/types.ts`）：`BackupEntry { id; ts; turn; toolName; relPath; existed; size; pruned }`、`BackupReadResult`、`BackupRestoreResult`、`BackupStats`；`Settings.backup?: { maxFileBytes?; maxSessionBytes?; excludes?: string[] }`。
- preload/bridge：`listBackups`、`readBackup`、`restoreBackup`、`clearBackups`、`backupStats`。

**设置与持久化**
- `settings.json` 新增 `backup?: { maxFileBytes?: number; maxSessionBytes?: number; excludes?: string[] }`；默认值在 `normalizeSettings` 填充（2 MiB / 50 MiB / 默认排除表）；`validateSettingsInputDetailed`：字节数必须为正整数且 ≤ 100 MiB，excludes 为非空字符串数组且长度 ≤ 100。
- 备份数据持久化在 `<userDataDir>/omp/backups/`（不写入工作区、不进 Git）。
- 草稿/状态：`versions` 标签页保存于既有 `rightPanel` localStorage（`src/lib/rightPanel.ts:97-106`）。

**范围与非目标**
只备份 `write`/`edit` 通过 `path` 或可解析补丁头指向的、位于工作区内的已存在/将创建文件；不覆盖 `bash` 命令写入、`ast_edit`（需接受后才落盘，可在后续轮次扩展）、`eval`、MCP 工具写入；不做自动清理策略之外的定时清理；不做跨会话全局版本库。

**错误与边界**
- 内核未启动/受限工作区：扩展随用户级目录加载，备份照常（受限模式下 `write`/`edit` 仍可用）。
- 备份目录不可写/磁盘满：扩展捕获并跳过，不影响工具执行；UI 空态不报错。
- 恢复时文件在磁盘上已变化：允许覆盖（用户已确认）；恢复后 `fs:changed` 触发文件树/预览刷新。
- 任务运行中恢复：主进程拒绝并提示「任务运行中，无法恢复文件」；UI 同时禁用按钮。
- 已清理（pruned）条目：列表显示「已清理」且不可恢复/不可 diff。
- 文件路径越界（`..`/符号链接逃逸）：`resolveWorkspacePath` + `assertRealPathInside` 拒绝（`electron/workspace-fs-core.ts:101-125`）。
- 会话切换/工作区切换：`FileVersionsTab` 使用当前 `sessionId`，切换时重新加载并清空选中项。
- 同一文件被连续 `write` 多次：去重避免重复存相同内容；不同内容逐版本保留。
- 大文件（> maxFileBytes）跳过并记录 skip；不阻塞工具。

**验收标准**
1. 夹具工作区文件 `a.txt` 原始内容 `v1`；mock 模型依次调用 `write` 修改为 `v2`、`edit` 修改为 `v3`；`<OB_HOME>/omp/backups/<sessionId>/manifest.jsonl` 出现两条 `existed:true` 备份（内容分别为 `v1`、`v2`），`files/` 下存在对应副本。
2. `write` 新建 `new.txt` 时 manifest 记录 `existed:false`；恢复该条目后 `new.txt` 被删除。
3. 打开 `a.txt` 预览 → 工具栏「历史版本」→ 列表显示两版；选中 `v1` 显示与当前 `v3` 的 diff；点击「恢复此版本」确认后磁盘 `a.txt` 变为 `v1`，文件预览/文件树刷新。
4. 任务运行中 `restore` 被主进程拒绝并 toast 提示；按钮禁用。
5. 将单文件上限设为极小值（如 0.001 MiB 不可通过校验时改用 0.5 MiB + 1 MiB 夹具文件）→ 该文件被跳过不产生备份；单会话上限设为小值 → 最旧备份被清理，列表显示「已清理」且不可恢复。
6. 排除规则命中（`dist/x.txt`）时不产生备份。
7. 设置「清空全部备份」确认后 `<userDataDir>/omp/backups` 下会话目录被删除，占用显示 0。
8. 不修改工作区外文件；所有 IPC 拒绝非法 `sessionId`/越界 `relPath`。
9. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/file-backups.test.cjs`：
  - `parseManifest`：正常行、坏行跳过、`prune` 合并、空文件。
  - `listBackupEntries`：最新在前、`pruned` 标记、字段校验。
  - `normalizeRelPath` / `isValidSessionId`：越界、绝对路径、非法字符拒绝。
  - `restoreBackup`（临时目录 + 临时 OB_HOME 夹具）：`existed:true` 覆盖写、`existed:false` 删除、目标缺失时创建父目录、越界路径拒绝。
  - `normalizeSettings`/`validateSettingsInputDetailed`：`backup` 默认值与非法值。
- 实机（隔离 OB_HOME + mock SSE 脚本化返回 write/edit 工具调用）：
  1. 预置 `a.txt=v1`；mock 依次返回 `write(a.txt,v2)`、`edit(a.txt→v3)`、`write(new.txt,hello)`。
  2. 断言 manifest/文件副本内容；打开文件预览 → 历史版本 → diff → 恢复 `v1` → 断言磁盘内容与预览刷新；恢复 `new.txt` 备份 → 文件被删。
  3. 上限/排除/清空/运行中拒绝四条路径按验收 5–7 验证。
  4. 截图：历史版本列表、diff、恢复确认。

**风险**
- 扩展依赖 `input.input` 补丁头格式；omp 补丁语法变体（hashline/`@@:open`/magic edit）解析不全时只跳过不阻塞，需在实测中覆盖 `write` 与至少一种 `edit` 补丁形式。
- 扩展运行在 kernel 内，无法直接单测；主进程解析/恢复逻辑由单测覆盖，扩展由实机验证。
- 备份占用磁盘：靠上限与「清空」控制；R12 提供占用统计与清理入口。
- `Bun.Glob` 匹配语义与 Node 通配略有差异，以实测为准。

---

### R3 会话归档 / 取消归档（P0）

**优先级** P0 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
把暂时不用的任务从主列表移入「已归档」页，可随时取消归档；运行中的任务禁止归档。同时兑现已有加载提示文案（`src/lib/loadingTips.ts:225`「暂时不用的任务可以归档，随时还能找回来」）。参考调研 §1.3、§3.3。

**WorkBuddy 对照**
`archive.*`：归档任务、运行中无法归档、已归档任务页、取消归档、成功/失败提示（调研 §1.3）。

**OmpBuddy 现状与代码证据**
- 会话元数据持久化在 `<userDataDir>/sessions-meta.json`：`SessionMetaEntry { sessionId, createdAt?, groupCwd?, worktree?, mode? }`（`electron/sessions.ts:24-30,95`），读 `readSessionMeta`（`:369-386`），写 `setSessionGroup`（`:437-463`，串行队列 `metaQueue`）。注意 `normalizeMetaEntry` 当前在 `!worktree && !hasGroup && !mode` 时丢弃条目，新增 `archivedAt` 后必须把 `archived` 纳入保留条件，否则仅归档的条目会被读丢。
- 会话列表 `listSessions` 读取 meta 并合并为 `SessionInfo`（`electron/sessions.ts:465-543`）；`SessionInfo` 类型见 `src/types.ts:140-153`。
- 侧栏列表过滤与状态/日期筛选：`src/components/Sidebar.tsx:226-244`；视图类型 `ViewMode = "chat" | "skills" | "automations"`（`Sidebar.tsx:41`）；会话右键菜单动作在 `Sidebar.tsx:1150-1250`。
- 运行状态：`session.status === "working"`（`src/types.ts:46`）；App 内当前运行 `running`（`src/App.tsx:320,429`）。
- 加载提示已承诺归档：`src/lib/loadingTips.ts:225`。

**omp 原生契约**
归档是 OmpBuddy 侧会话元数据能力，不涉及 omp RPC/设置。

**交互与界面设计**
- 会话右键菜单（单条与批量）新增「归档」（放在「重命名」之后、「删除」之前，`Sidebar.tsx:1150-1250` 区域）：
  - 运行中（`status === "working"` 或该会话为当前会话且 `running`）禁用，title「运行中的任务无法归档」；批量归档时自动跳过运行中项并在结果 toast 中提示跳过数量。
  - 点击后调用 IPC，成功后 toast「已归档」；若归档的是当前打开的会话，当前聊天保持打开直到用户切换，但侧栏主列表不再显示它。
- 侧栏导航新增「已归档」入口（`ViewMode` 增加 `"archived"`，`Sidebar.tsx:41`，导航项与「能力中心」「自动化」同级），进入 `ArchivedView`：
  - 按归档时间倒序列出（显示标题、工作区名、归档时间、最后更新时间）；支持按工作区/关键字过滤（可选，仅需简单搜索框）。
  - 行操作：`打开`（切到聊天视图打开该会话）、`取消归档`、`永久删除`（复用现有确认与 `api.deleteSession`，`src/App.tsx` 的 `handleDeleteSessions` 逻辑）。
  - 空态：「暂无已归档任务」。
- 已归档会话从主列表隐藏：在 `Sidebar.tsx:226-244` 的过滤 memo 中排除 `archivedAt`；置顶项、分组计数、最近列表同步排除。
- 打开已归档会话后发送消息：发送前自动取消归档（`sendPromptTo` 中若 `currentRef.current.archivedAt` 则先 `api.setSessionArchived(id, false)` 并更新 `current` 与 `refreshSessions`），toast 不提示或 info「已取消归档」。
- 搜索：全局搜索保持现状（不排除归档，见非目标）。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/sessions.ts`：
  - `SessionMetaEntry` 增加 `archivedAt?: number`；`SessionInfo` 增加 `archivedAt?: number`；`normalizeMetaEntry`（`:350-365` 附近）保留合法 `archivedAt`（有限正整数）。
  - 新增 `setSessionArchived(userDataDir, sessionId, archived): Promise<void>`：复用 `updateMeta` 串行队列（`:388-403`）；`archived=true` 写 `archivedAt: Date.now()`；`false` 删除该字段；其他字段保留；空条目按现有规则清理。
  - `listSessions` 映射 `archivedAt`（`electron/sessions.ts:487-501` 区域）。
- IPC `ompbuddy:sessions:set-archived (sessionId, archived: boolean)`（`isMainSender` 校验，`electron/main.ts` 会话 IPC 区 `:1358-1470` 附近）；成功后返回 `{ sessionId, archivedAt?: number }`，主进程不广播，renderer 自行刷新 `refreshSessions()`。
- preload/bridge：`setSessionArchived(sessionId, archived)`。
- 类型：`SessionInfo.archivedAt?`、`SessionMetaEntry.archivedAt?`。
- `App.tsx`：`handleArchiveSessions(sessions, archived)` 调用 IPC → `refreshSessions()` → 更新 `sessions` 状态（从返回的 `listSessions` 重新拉取）；`view === "archived"` 时渲染 `ArchivedView`；`openSession(info)` 保持可用（切 `view` 到 `chat`）；`sendPromptTo` 中自动取消归档。
- `Sidebar.tsx`：`ViewMode` 增加 `"archived"`；主列表过滤排除归档；菜单项与批量菜单；`ArchivedView` 复用 `SessionInfo` 数据（`sessions` prop 已含全部）。

**设置与持久化**
- 持久化在 `sessions-meta.json` 的 `archivedAt`；不新增 `settings.json` 字段。
- 兼容旧 meta：无 `archivedAt` 视为未归档；`sessions-meta.json` 损坏处理沿用现有逻辑（`readSessionMeta` 返回 `{}`）。

**范围与非目标**
不做自动归档、归档时间筛选/排序设置、归档会话全局搜索排除、云端同步。

**错误与边界**
- 运行中归档：UI 禁用 + 批量跳过；主进程不校验运行状态（以 UI 为准，与现有「删除运行中会话需确认」一致）。
- 已归档会话被删除：`deleteSession` 现有逻辑会清理 meta（`electron/sessions.ts:955-985`），确认该行为。
- 会话切换/刷新：归档后主列表即时刷新；当前会话若已归档仍在聊天区可见，直到切换。
- 批量归档包含当前运行会话：跳过并 toast「已跳过 N 个运行中的任务」。
- 归档 IPC 失败（meta 写盘失败）：toast 错误，列表不变。
- 归档 → 取消归档幂等：重复调用不报错。

**验收标准**
1. 会话右键菜单出现「归档」；运行中会话该项禁用并带 title 原因；批量菜单同样处理。
2. 归档后该会话从主列表消失，「已归档」视图出现该条目并显示归档时间；重启应用后仍保持。
3. 在「已归档」中「取消归档」后会话回到主列表原分组，`sessions-meta.json` 中 `archivedAt` 被移除。
4. 打开已归档会话并发送消息后，该会话自动取消归档并回到主列表。
5. 「永久删除」已归档会话走现有确认并清理 meta。
6. 空归档列表显示空态；`loadingTips.ts:225` 文案与实际能力一致。
7. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/session-archive.test.cjs`：
  - `normalizeMetaEntry` 保留/丢弃非法 `archivedAt`；`setSessionArchived`（临时目录）归档写入、取消删除、保留 `groupCwd`/`worktree`/`mode`、幂等。
  - `listSessions` 夹具（最小 JSONL 会话文件）返回 `archivedAt`。
  - 纯函数 `filterVisibleSessions(sessions)` / `archivedSessions(sessions)`（从 Sidebar/App 抽出到 `src/lib/sessionArchive.ts` 或 `electron/sessions.ts` 导出，供单测）。
- 实机（隔离 OB_HOME + 预置 3 个会话，其中 1 个 mock 慢回合运行中）：
  1. 运行中会话右键归档禁用；普通会话归档 → 列表消失、已归档出现、`sessions-meta.json` 含 `archivedAt`。
  2. 重启应用 → 仍隐藏且已归档可见。
  3. 已归档视图打开会话 → 聊天显示历史；发送消息 → 自动取消归档并回主列表。
  4. 取消归档、永久删除、批量归档（含运行中跳过）逐条验证；截图确认已归档视图与菜单禁用态。

**风险**
- `Sidebar.tsx` 的筛选/分组/置顶/拖拽逻辑较多，归档过滤必须放在 `statusDateFilteredSessions` 之前，避免计数与置顶引用已归档会话。
- 归档状态与 `SessionStatusStore`（`session-status`）是两套存储，不要混写。

---

### R4 应用内文件编辑 / 保存 / 重命名（P0）

**优先级** P0 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
在右侧文件预览中直接编辑并保存文本文件，支持 mtime 冲突提示与「重新加载/覆盖保存」；支持文件重命名（含重名检查、未保存先拦截）；编辑草稿不因切换会话/标签而丢失。参考调研 §1.2、§3.4。

**WorkBuddy 对照**
`editor.original/modified/untitled/startEditing`（原始/修改双栏切换）；`mediaPreview.renameSaveFirst/renameTargetExists/renameStillPending/saveFailed`（未保存先保存再重命名、重名提示、保存失败）（调研 §1.2）。

**OmpBuddy 现状与代码证据**
- 文件读取只读：`readWorkspaceFile` 返回 `text|image|binary|too-large`（`electron/workspace-fs-core.ts:27-32,209-227`）；文本上限 2 MiB、图片上限 5 MiB（`:11-12`）；解码先 UTF-8 后 GB18030（`:181-199`，`decodeTextBuffer`）。
- 路径安全：`resolveWorkspacePath`（`:101-119`）与 `assertRealPathInside`（`:120-125`）。
- 文件 IPC 仅 list/read/reveal/watch（`electron/main.ts:1936-1997`；preload `electron/preload.ts:93-99`；bridge `src/bridge.ts` 对应 `fsList/fsRead/fsReveal/...`）。
- 预览 UI：`src/components/right-panel/FilePreviewTab.tsx:21-124`（高亮渲染 48-59，工具栏 81-91，按 kind 分支 92-121）；文件树 `src/components/right-panel/WorkspaceFilesTab.tsx`（只读，`onOpenFile` 回调）。
- 右侧面板标签与持久化：`src/lib/rightPanel.ts:5-13,35-75,97-106`；`RightPanel.tsx` 渲染 `FilePreviewTab` 在 `:428`。

**omp 原生契约**
编辑器为 OmpBuddy 侧能力，不涉及 omp RPC/设置。

**交互与界面设计**
- `FilePreviewTab`：
  - 工具栏新增「编辑」（`Pencil` 图标）与「重命名」（`FilePenLine` 图标）按钮；仅在 `result.kind === "text" && result.encoding === "utf8"` 时启用编辑（`gb18030`、二进制、`too-large` 禁用并 title 说明「GB18030 编码文件暂不支持编辑，避免编码损坏」/「文件过大，无法编辑」）。
  - 编辑态：正文区切换为 `<textarea className="rp-editor" spellCheck={false}>`（等宽字体、无高亮、Tab 键插入两个空格）；工具栏切换为 `保存`（dirty 时可点，Ctrl/Cmd+S 同效）、`取消`（dirty 时确认「放弃未保存的修改？」）、`原始/修改` 切换（只读高亮原文 vs 编辑区，对应 WorkBuddy 双栏切换，实现为切换视图）。
  - 保存：调用 `fsWrite(workspace, path, content, expectedMtimeMs)`；成功 → 更新本地 `mtimeMs`、清草稿、toast「已保存」；失败为冲突（`code: "mtime-conflict"`）→ 显示顶部提示条「文件已被其他程序修改」+ 按钮「重新加载」（丢弃当前修改并重读，需确认）与「覆盖保存」（以最新 mtime 再次写入）；其他错误显示 `.rp-error` 行 + toast。
  - 草稿保护：编辑内容每次变化写入 `localStorage["ompbuddy:editorDraft:v1:<workspaceKey>:<path>"]`（≤2 MiB，超出不写并提示）；进入编辑态或打开有草稿的文件时，若草稿与磁盘内容不同，显示提示条「有未保存的草稿」+「恢复草稿」/「丢弃草稿」；保存或丢弃时清除草稿。切换标签/关闭面板/切换会话不丢草稿；在同一面板内切换标签时若 dirty 则先确认（保存/放弃/取消）。
  - 重命名：点击后弹出内联对话框（输入框预填 basename，校验：非空、≤255 字符、不含 `/ \ : * ? " < > |`、非 `.`/`..`、非 Windows 保留名、不跨目录）；若 dirty 则按钮为「保存并重命名」（先保存，失败则不重命名）与「放弃修改并重命名」；目标已存在时内联错误「目标已存在」；成功后更新标签 `path`（`RightPanel` 的 `onPathRenamed(from,to)` 同步所有指向旧路径的 `file` 标签与 `versions` 标签的 `path`）、刷新文件树、toast「已重命名」。
- `WorkspaceFilesTab`：文件行右键菜单（或 hover 操作）新增「重命名」，复用同一对话框；重命名后目录展开状态保持。
- `RightPanel`：`PanelWorkspace` 持有 `dirtyPaths`（由 `FilePreviewTab` 的 `onDirtyChange(path, dirty)` 上报）；切换/关闭标签时若目标标签 dirty 先确认；`workspace` 切换依赖草稿持久化保证不丢内容。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/workspace-fs-core.ts`：
  - `FsReadResult` 文本分支增加 `encoding: "utf8" | "gb18030"` 与 `mtimeMs: number`；`readWorkspaceFile` 用严格 UTF-8 探测决定 `encoding`（UTF-8 fatal 成功 → `utf8`，否则 `gb18030`）；图片分支加 `mtimeMs`（可选）。
  - 新增 `writeWorkspaceFile(workspace, rel, content, expectedMtimeMs?)`：`resolveWorkspacePath` + 父目录 `assertRealPathInside`；若目标存在则 `assertRealPathInside` 且必须为普通文件（符号链接目标拒绝）；`Buffer.byteLength(content,"utf8") ≤ MAX_TEXT_BYTES`；若 `expectedMtimeMs` 提供且 `Math.round(stat.mtimeMs) !== expectedMtimeMs` → 抛出带 `code:"mtime-conflict"` 与 `currentMtimeMs` 的错误；写临时文件 `<target>.ompbuddy-tmp-<rand>` 后 `fs.renameSync` 覆盖（保留原文件权限位 `chmod` 同原 mode）；返回 `{ mtimeMs, size }`。
  - 新增 `renameWorkspacePath(workspace, fromRel, toRel)`：两者 `resolveWorkspacePath`；`from` 必须是已存在的普通文件（目录拒绝）；`to` 与 `from` 必须同目录（只改 basename）；`to` 已存在且不是大小写-only 改名 → 抛出「目标已存在」；`fs.renameSync`；返回 `{ path: toRel }`。
  - 纯函数 `validateRenameName(name)` 与 `isEditableReadResult(result)` 导出供单测。
- IPC：`ompbuddy:fs:write (workspace, relPath, content, expectedMtimeMs?)`；`ompbuddy:fs:rename (workspace, fromRel, toRel)`（均 `isMainSender` 校验；`content` 必须为字符串且长度 ≤ `MAX_TEXT_BYTES` 字节）。
- 错误编码：主进程 `fail()` 需保留错误 `code` 与附加字段；约定新增 `failWith(err, code, extra?)` 或在 `IpcResult` 增加可选 `code`/`data`（`src/types.ts` 的 `IpcResult` 同步，`bridge.ts` 的 `unwrap()` 保持旧调用兼容，仅把 `code`/`data` 挂到抛出的 Error 上）。`mtime-conflict` 返回 `{ code: "mtime-conflict", currentMtimeMs }`。`mtimeMs` 读写两侧统一用 `Math.round(stat.mtimeMs)` 比较，避免浮点误差。
- preload/bridge：`fsWrite(workspace, relPath, content, expectedMtimeMs?)`、`fsRename(workspace, fromRel, toRel)`。
- 类型：`FsReadResult`（text 加 `encoding`/`mtimeMs`）、`FsWriteResult { mtimeMs; size }`、`FsRenameResult { path }`、`IpcError.code?`。

**设置与持久化**
无新增 `settings.json` 字段；草稿存 `localStorage`（键前缀 `ompbuddy:editorDraft:v1:`，保存/丢弃/文件删除后清理；`localStorage` 满时静默跳过并提示一次）。

**范围与非目标**
不做新建文件/删除文件/目录重命名/多标签同时编辑同一文件/语法高亮编辑/自动保存/外部编辑器联动；不做 GB18030 文件编辑（保持只读）；不做与 R2 备份的联动（用户手动保存不属于代理编辑）。

**错误与边界**
- 文件被外部修改（含 agent 写入）：保存时 mtime 不一致 → 冲突提示条，不静默覆盖。
- 文件被删除：保存返回「文件不存在」；提供「重新加载」提示。
- 只读/无权限：错误原样 toast。
- 重命名目标存在：内联错误「目标已存在」；Windows 大小写-only 改名允许（`a.txt`→`A.txt`）。
- 重命名时未保存：按「保存并重命名」或「放弃修改并重命名」；保存失败则中止重命名。
- 内核运行中：允许编辑与保存（mtime 冲突机制兜底）；不调用 `disposeKernel`。
- 符号链接/越界：读写重命名均拒绝。
- 超大文件/二进制/GB18030：只读并给出可见原因。
- 切换会话/标签：草稿保留；同一面板内切换时 dirty 确认。
- Ctrl+S 只在编辑区聚焦时拦截并保存，不影响浏览器/应用其他快捷键。

**验收标准**
1. 打开 UTF-8 文本文件 → 「编辑」→ 修改 → Ctrl+S 或点击保存 → 磁盘内容更新、toast「已保存」、预览显示新内容；`get_state` 无关。
2. 外部修改该文件后再保存 → 出现冲突提示条；点「覆盖保存」后磁盘为编辑器内容；点「重新加载」后编辑器显示磁盘新内容。
3. 编辑未保存时切到另一标签/关闭面板/切换会话 → 有确认或草稿保留；再次打开文件出现「有未保存的草稿」可恢复/丢弃。
4. 重命名文件：输入合法新名 → 文件树、打开的标签路径同步更新、磁盘文件改名；输入已存在名称 → 内联错误且不发起 IPC；未保存时出现「保存并重命名」流程。
5. GB18030、二进制、>2 MiB 文件编辑按钮禁用并显示原因；符号链接/越界路径被主进程拒绝。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/workspace-fs-edit.test.cjs`（临时工作区目录）：
  - `readWorkspaceFile` 返回 `encoding`/`mtimeMs`；UTF-8 与 GB18030 判定。
  - `writeWorkspaceFile`：新建父目录外拒绝、正常覆盖、mtime 冲突抛 `code:"mtime-conflict"`、内容超限拒绝、符号链接目标拒绝、返回新 mtime。
  - `renameWorkspacePath`：正常改名、目标存在拒绝、跨目录拒绝、大小写-only 允许、目录拒绝。
  - `validateRenameName` / `isEditableReadResult` 边界。
- 实机（隔离 OB_HOME + 夹具文件）：
  1. 打开 `note.md` 编辑保存；外部用脚本改文件后保存触发冲突，分别验证「覆盖保存」「重新加载」。
  2. 编辑不保存切换标签 → 确认；强制切会话再回来 → 草稿提示恢复。
  3. 重命名 `note.md` → `note2.md`，树与标签同步；重名错误；未保存重命名走「保存并重命名」。
  4. GB18030 夹具文件（生成 GBK 字节）编辑按钮禁用；截图确认编辑态/冲突条/重命名弹层。

**风险**
- Windows 上 `fs.renameSync` 覆盖已存在文件的行为需实测确认；若不覆盖，改为先写临时文件再 `fs.rmSync(target)` + rename（窗口期极短，仍保留 mtime 冲突前置检查）。
- `localStorage` 草稿容量有限，2 MiB 文件草稿可能超配额；已限制写入失败不报错，但需在实测确认提示。
- `FilePreviewTab` 同时被 R8 修改，先完成 R4 再改 R8。

---

### R5 消息级回退 / 重放（P1）

**优先级** P1 · **依赖** R2（仅恢复文件提示） · **涉及** 见 §1 表

**背景与目标**
在用户消息上提供「回退到此消息」「回退并重发（重新生成）」「从此消息分叉」，基于 omp 原生 `navigate_tree` / `fork` / `get_branch_messages`，不引入并行会话树实现。参考调研 §1.3、§3.5。

**WorkBuddy 对照**
`userMessageActions.revertToThisVersion` / `resend`（调研 §0、§3.5：只有多语言文案、renderer 未引用，按未上线能力对待，作为需求灵感）。

**OmpBuddy 现状与代码证据**
- 历史消息通过 `get_messages` 读取后转 UI 消息（无 entryId）：`src/App.tsx:1153-1203`（1161-1165）。
- 已有会话分叉仅 `fork {}`（整会话）：`src/App.tsx:3228-3234`；`docs/prd-session-ops.md` 已实现会话信息弹层的分叉/导出/分享。
- 消息渲染在 `src/components/ChatView.tsx`（用户消息行由 `messages` 渲染，无消息级操作）。
- 发送入口 `sendPromptTo`（`src/App.tsx:2573-2675`）、`sendPrompt`（`:2731-2750`）。

**omp 原生契约（已核实）**
- `get_branch_messages` → `{ messages: BranchMessage[] }`，`BranchMessage = { entryId: string; text: string }`（`modes/rpc/wire/commands.ts:382-386`；`wire/rpc-wire.generated.ts:789-792,2136-2138`；`docs/rpc.md:260`）。列出可分支/回退的用户消息。
- `navigate_tree { entryId, summarize?, customInstructions? }` → `{ cancelled: boolean; aborted?: true; editorText?: string }`（`commands.ts:365-374`；`rpc-wire.generated.ts:799-805,2123-2128`；`docs/rpc.md:257,269`）。用户消息会「回退到其之前」，叶子移到父节点，`editorText` 带回该消息文本；未知 `entryId` 报 `code: "entry_not_found"`；会话忙报 `code: "session_busy"`；拒绝时不移动叶子、不写 transcript。
- `fork { entryId? }` → `CancellationResult`；带 `entryId` 时新会话文件包含根到该条目的路径与 artifacts，header 带 `parentSession`（`commands.ts:359-363`；`docs/rpc.md:267`）。
- `get_messages` 返回的 `AgentMessage[]` 无 entryId（`rpc-wire.generated.ts:2153-2155`），因此 UI 与 `entryId` 的对应必须通过 `get_branch_messages` 的文本顺序建立。

**交互与界面设计**
- `ChatView` 用户消息行新增操作区（hover/焦点显示，按钮带 `aria-label`/title）：`回退`、`重新生成`、`分叉`（菜单或三个小图标按钮，窄屏不换行溢出）。
  - `回退到此消息`：确认「回退到此消息之前？后续回复将从会话中隐藏（仍保留在会话文件树中），工作区文件不会自动还原，可用「文件版本」恢复。继续？」→ 调 `navigate_tree`（不带 summarize）→ 成功后刷新历史并把 `editorText` 写入输入框并聚焦。
  - `重新生成`：确认「回退到此消息并重新发送？…」→ 同上 `navigate_tree` → 历史刷新后自动 `sendPromptTo(ws, editorText)`。
  - `从此消息分叉`：确认「将基于到此消息为止的历史创建一个新会话，继续？」→ `fork { entryId }` → 刷新会话列表并加载新会话（与现有 `forkSession` 行为一致，`src/App.tsx:3228-3234`）。
- 禁用条件：内核未就绪（`kernelStatus !== "ready"`）、`running`、`sessionActionBusy !== null` 时三个操作禁用，title「任务运行中，无法回退」/「会话未就绪」；无法映射到 entryId 的消息不显示操作（title 说明「当前历史无法定位到消息节点」）。
- 操作中：`sessionActionBusy = "rewind" | "resend" | "forkMessage"`，按钮 spinner 且全部禁用。
- 失败 toast：`session_busy` → 「会话正忙，请等待当前回合结束」；`entry_not_found` → 「消息节点不存在，请刷新会话后重试」；其他保留原句。

**数据流 / 类型 / IPC / preload / bridge**
- 纯逻辑 `src/lib/messageRewind.ts`：
  - `assignBranchEntryIds(uiMessages, branchMessages): Record<string, string>`：按 UI 顺序遍历 `role === "user"` 且含文本的消息，维护 `Map<text, entryId[]>` 队列（`text` 精确比较，含空白），逐个消费；未匹配返回 undefined。非用户消息与无文本用户消息（如图片/表单）跳过。
  - `parseNavigateTreeResult(raw)` → `{ cancelled: boolean; aborted: boolean; editorText?: string } | null`。
  - `rewindErrorText(err)`：按 `code`（`session_busy`/`entry_not_found`）映射中文提示，保留原句。
- `App.tsx`：
  - 状态 `branchEntryIds: Record<string, string>`（按 UI 消息 id 映射）、`branchRefresh` 触发。`loadSessionHistory` 成功后在 `get_messages` 之外并行发 `get_branch_messages`（失败静默，映射为空），并 `setBranchEntryIds(assignBranchEntryIds(list, branchMessages))`；`prompt_result` / `session_settled` / 会话切换时重算。
  - `rewindToMessage(entryId, mode: "rewind" | "resend")`：校验就绪/非运行/非 busy → `cmd(ws,{type:"navigate_tree", entryId})` → 若 `cancelled` toast 提示并返回 → `await loadSessionHistory(ws, seq)` → 若 `editorText` 存在 `setInput(editorText)` 并聚焦 `.composer-input` → `mode === "resend"` 时 `await sendPromptTo(ws, editorText, [], undefined, seq)`；错误走 `rewindErrorText` toast；`finally` 清 busy。
  - `forkFromMessage(entryId)`：`cmd(ws,{type:"fork", entryId})` → 若 `cancelled` toast → 否则 `loadSessionHistory` + `refreshSessions` + toast「已从此消息分叉」。
  - 传给 `ChatView`：`branchEntryIds`、`onRewindMessage(entryId, mode)`、`onForkFromMessage(entryId)`、`sessionActionBusy`。
- `ChatView.tsx`：用户消息组件新增操作按钮；点击调用回调；确认弹窗用 `window.confirm`（与现有 `forkSession` 一致）或现有对话框样式。
- 无 IPC / preload 变更（全部走既有 `api.kernelCommand`）。
- 类型：`BranchMessage`、`NavigateTreeResult`（`src/types.ts`）。

**设置与持久化**
无新增持久化；不改变会话文件结构（`navigate_tree` 仅移动叶子；`fork` 新建文件由 omp 管理）。

**范围与非目标**
不做会话树可视化、不做 `summarize`（分支摘要）开关、不做编辑历史用户消息、不做文件自动回滚到该消息时刻（提示用 R2 备份手动恢复）、不做跨会话分支合并。

**错误与边界**
- 运行中/内核未就绪/已有动作进行中：按钮禁用，RPC 兜底错误 toast。
- 无法映射 entryId（历史被压缩/文本重复消费完/非用户消息）：不显示操作。
- `navigate_tree` 返回 `cancelled: true` 或 `aborted: true`：toast「操作已取消」，不刷新历史。
- `editorText` 为空（目标不是用户消息/无文本）：不写输入框。
- 分叉失败（busy）：toast 保留原句，当前会话不变。
- 切换会话/工作区时 busy 与映射清空；await 后校验 `switchSeqRef.current`（沿用 P1/P12 模式）。
- 长会话：`get_branch_messages` 文本匹配 O(n)；对超过 500 条用户消息的会话按前 500 条映射（超出部分不显示操作，title 说明）。

**验收标准**
1. mock 3 轮对话（U1/A1/U2/A2/U3/A3）后，每条用户消息出现操作；`回退到 U2` 确认后：聊天只剩 U1/A1，输入框为 U2 文本并聚焦；`get_state` 中会话叶子已移动（`get_branch_messages` 重新获取后只剩 U1）。
2. 在 U2 上「重新生成」：聊天回到 U1/A1，随后自动发送 U2 并收到新的 A2'；运行中操作按钮全部禁用。
3. 在 U2 上「从此消息分叉」：侧栏新增会话，新会话历史到 U2 为止（含 U2），原会话不变。
4. 忙时触发（运行中直接发 RPC 或快速操作）显示中文错误提示；未知 entryId 显示「消息节点不存在」。
5. 切换会话后映射与 busy 清空，不串会话。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/message-rewind.test.cjs`：
  - `assignBranchEntryIds`：顺序匹配、重复文本按出现次序消费、未匹配跳过、非用户/无文本消息跳过、超 500 截断。
  - `parseNavigateTreeResult`：正常/取消/aborted/缺字段。
  - `rewindErrorText`：`session_busy`、`entry_not_found`、其他。
- 实机（隔离 OB_HOME + mock SSE，脚本化 3 轮回复）：
  1. 发送 U1/U2/U3 → 验证三个按钮与映射。
  2. 回退到 U2 → 断言消息数、输入框内容、`get_branch_messages` 结果。
  3. 重新生成 → 断言新 A2' 出现；运行中禁用。
  4. 从此消息分叉 → 侧栏新会话与历史；原会话保留。
  5. 截图：消息操作区、确认、禁用态。

**风险**
- `get_messages` 无 entryId，文本映射在压缩/重试历史后可能失配：已用顺序队列 + 上限兜底，失配时仅隐藏操作，不误操作。
- `navigate_tree` 不带 summarize 会把被放弃分支留在会话树中（占 token 直到下次压缩），确认文案需明确。

---

### R6 个性化中心（P1）

**优先级** P1 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
把 WorkBuddy 的「回复风格 + 自定义指令」映射到 omp 原生能力：`personality` 设置、`<agentDir>/PERSONALITY.md`（覆盖预设）、`<agentDir>/APPEND_SYSTEM.md`（追加指令）；不造并行记忆或提示词格式。参考调研 §1.4、§3.6。

**WorkBuddy 对照**
`settings.personalization.style.*` 8 档回复风格、`settings.personalization.customPrompt` 全局自定义指令、欢迎语开关（调研 §1.4）。

**OmpBuddy 现状与代码证据**
- 设置分区：`BASE_SECTIONS = ["appearance","general","models","permissions","data","about"]`（`src/components/SettingsModal.tsx:46`），omp 分区见 `:68-79` 与 `OmpSettingsPanel.tsx:7-18`。
- omp 设置面板已能列出 `personality`（因为它是注册设置，ui.tab=`model`，`session/settings.ts:577-606`）。
- 欢迎语开关已存在：`OmpBuddySettings.loadingTips?: boolean`（`electron/store.ts:186`），App 在首次加载时保存关闭（`src/App.tsx:597-610`）。
- 无 PERSONALITY.md / APPEND_SYSTEM.md 的编辑入口；无独立「个性化」分区。

**omp 原生契约（已核实）**
- `personality`：枚举 `default | friendly | pragmatic | none`，默认 `default`（`packages/coding-agent/src/session/settings.ts:577-606`）；渲染进系统提示词的 personality 块（`system-prompt.ts:54-60` `PERSONALITY_SPECS`，`sdk.ts:5284` 传入）。
- `<agentDir>/PERSONALITY.md`：非空时覆盖 personality 预设（`system-prompt.ts:62-80,947-951`）；`personality: "none"` 时跳过块与文件查找（`:947-951`）。
- `APPEND_SYSTEM.md`：被发现的配置文件（用户 `<agentDir>/APPEND_SYSTEM.md` 与项目 `<cwd>/.omp/APPEND_SYSTEM.md`），纯文本，`@path` 导入按文件相对展开（`docs/system-prompt-customization.md:29,129,149-152`；`docs/config-usage.md:266`）。
- 提示词重建会从磁盘重读 `PERSONALITY.md` 等文件；发现类文件走 discovery 缓存，`/reload` 可立即生效（`docs/system-prompt-customization.md:47`）。
- `get_state` 返回 `systemPrompt`（`docs/rpc.md:603-604`），可用于实测断言。

**交互与界面设计**
- 设置侧栏新增分区 `personalization`（「个性化」，`SettingsModal.tsx:46` 的 `BASE_SECTIONS` 与 `SECTION_LIST` 增加；`isSettingsSection` 自动接受）。`PersonalizationPanel`（新）：
  1. **回复风格**：4 个单选卡片（radio）：`default`「默认（简洁、证据优先的工程师）」、`friendly`「亲和友善」、`pragmatic`「高效务实」、`none`「关闭风格块」。读取 `omp-settings:list` 的 `personality` 条目当前值；选择后立即 `onSaveOmp([{ key: "personality", value }])`（复用 SettingsModal 的保存/校验流程），成功 toast「已保存，下一轮对话生效」。
     - 若 `<agentDir>/PERSONALITY.md` 存在且非空：在卡片上方显示 info 提示「已设置自定义 PERSONALITY.md，将覆盖上述风格预设」+「编辑自定义风格」跳转。
     - 若 `personality === "none"`：提示「已关闭风格块（PERSONALITY.md 也不会生效）」。
  2. **自定义指令（APPEND_SYSTEM.md）**：多行 textarea（`aria-label="自定义指令"`，上限 64 KiB，实时字数），显示文件路径；按钮「保存」（写 `<agentDir>/APPEND_SYSTEM.md`；空内容 = 删除文件，视为重置）、「恢复默认」（删除文件，需确认）；保存后 toast「已保存，下一轮对话生效；如未生效请新开会话」。
     - 若工作区存在 `<workspace>/.omp/APPEND_SYSTEM.md`（文件存在）：显示 info「当前工作区存在项目级 APPEND_SYSTEM.md（项目不受限时生效）」，只读展示其路径。
  3. **自定义风格（PERSONALITY.md）**：折叠区（默认收起）textarea + 保存/恢复默认（同上，写 `<agentDir>/PERSONALITY.md`），说明「非空时覆盖回复风格预设」。
  4. **欢迎语**：开关「加载时显示欢迎语」，绑定既有 `settings.loadingTips`（保存走 `api.saveSettings({ loadingTips })`）。
- 通用页中原有 `loadingTips` 控件若存在则保留（同一设置，双向同步），若不存在则只在本页。
- 说明文字：8 档 WorkBuddy 风格未逐一复刻，仅映射 omp 原生 3 预设 + 关闭 + 自定义文件（见范围）。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/personalization.ts`（新）：
  - `readPersonalization(agentDir, workspace)` → `{ personalityFile: { exists, content, path }, appendSystem: { exists, content, path }, appendSystemProject: { exists, path } }`（文件 ≤64 KiB 读取；不存在返回空内容）。
  - `writePersonalizationFile(agentDir, kind: "personality" | "append", content)`：固定白名单路径（`<agentDir>/PERSONALITY.md` 或 `<agentDir>/APPEND_SYSTEM.md`）；`content.trim() === ""` → 删除文件；大小 ≤64 KiB；原子写入。
  - `resetPersonalizationFile(agentDir, kind)` → 删除文件（不存在不报错）。
  - `validatePersonalizationText(text)` 纯函数。
- IPC：`ompbuddy:personalization:get (workspace)`、`ompbuddy:personalization:write-file (kind, content)`、`ompbuddy:personalization:reset-file (kind)`（`isMainSender` 校验；`kind` 白名单；不接受任意路径）。
- preload/bridge：`getPersonalization(workspace)`、`writePersonalizationFile(kind, content)`、`resetPersonalizationFile(kind)`。
- 类型：`PersonalizationKind = "personality" | "append"`、`PersonalizationState`。
- `SettingsModal.tsx`：`section === "personalization"` 分支渲染 `PersonalizationPanel`（props：`ompSnapshot`、`onSaveOmp`、`settings`、`onSave`、`workspace`、`onToast`、`kernelReady` 不需要）。

**设置与持久化**
- 回复风格持久化在 omp `config.yml` 的 `personality`（经 settings helper）；自定义文件持久化在 `<agentDir>/PERSONALITY.md`、`<agentDir>/APPEND_SYSTEM.md`；欢迎语在 `settings.json` 的 `loadingTips`。不新增 `OmpBuddySettings` 字段。

**范围与非目标**
不逐一实现 WorkBuddy 8 档文案风格（只提供 omp 原生 3 预设 + none + 自定义文件）；不管理 USER/IDENTITY/SOUL/MEMORY.md；不提供后续推荐开关；不做多套自定义提示词档案切换；不修改 `AGENTS.md`。

**错误与边界**
- omp 设置读取失败：风格区显示错误与重试按钮（沿用 `OmpSettingsPanel` 错误态样式）。
- `personality` 保存失败（helper 校验/写盘失败）：toast 错误，单选保持原值（重新读取快照）。
- 文件写入失败（权限/磁盘）：toast 错误，不清空 textarea。
- 文件 >64 KiB 或读取失败：显示错误并禁用保存（仅可重置）。
- `PERSONALITY.md` 为空白字符：视同不存在（与 omp `trim()` 判空一致，`system-prompt.ts:73-75`）。
- 切换工作区：项目级 APPEND_SYSTEM.md 提示随工作区变化（重新读取）。
- 受限工作区：项目级 APPEND_SYSTEM.md 不生效（与 R1 一致，提示文案保留）。

**验收标准**
1. 个性化页选择「亲和友善」→ `config.yml` 的 `personality: friendly`；发送 mock 提示后 `get_state.systemPrompt` 含 friendly 风格文本；切回「默认」后不再含。
2. 选择「关闭风格」→ `systemPrompt` 无 personality 块（对比默认包含）。
3. 在「自定义指令」写入含标记串 `APPEND_MARKER_XYZ` 的文本并保存 → `<agentDir>/APPEND_SYSTEM.md` 写入；发送提示后 `get_state.systemPrompt` 含 `APPEND_MARKER_XYZ`；清空保存 → 文件被删除，标记消失。
4. 在「自定义风格」写入 `PERSONA_MARKER` 并保存 → `<agentDir>/PERSONALITY.md` 存在；`get_state.systemPrompt` 含 `PERSONA_MARKER` 且不含预设文本；风格区显示覆盖提示；恢复默认后恢复预设。
5. 欢迎语开关切换后 `settings.json` 的 `loadingTips` 变化且行为与现有欢迎语一致。
6. 非法 `kind`、超 64 KiB 内容被主进程拒绝；不产生白名单之外的写文件。
7. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/personalization.test.cjs`：
  - `validatePersonalizationText`（空、空白、64 KiB 边界、超限）。
  - 临时 `agentDir` 上 `writePersonalizationFile`/`readPersonalization`/`resetPersonalizationFile`：写、覆盖、空白删除、不存在重置、白名单外 kind 抛错。
  - `appendSystemProjectPath(cwd)`。
  - 风格元数据映射 `PERSONALITY_OPTIONS`（4 项 label/description）。
- 实机（隔离 OB_HOME + mock SSE）：
  1. 设置 → 个性化：依次切换 4 种风格，每次发送「ping」后通过 `kernelCommand(get_state)` 读取 `systemPrompt` 断言差异。
  2. 写入 APPEND_SYSTEM.md 标记 → 断言 `systemPrompt`；清空 → 断言消失。
  3. 写入 PERSONALITY.md 标记 → 断言覆盖与提示；恢复默认。
  4. 欢迎语开关 + 截图。

**风险**
- `APPEND_SYSTEM.md` 走 discovery 缓存，同一会话内可能需重建提示词才生效；实测若下一轮未生效，文案改为「保存后请新开会话或重启内核生效」。
- `personality` 的 `none` 值会使 PERSONALITY.md 也失效，UI 必须明确提示。

---

### R7 发送模式设置（运行中 steer / follow_up）（P1）

**优先级** P1 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
让用户选择任务运行中发送消息的默认行为：排队（`follow_up`，当前回合结束后发送）或立即插话（`steer`）。参考调研 §1.3、§3.11。

**WorkBuddy 对照**
`settings.conversationFlow.queueSendMode`：继续处理任务过程中，消息默认插话或排队后发送（调研 §1.3）。

**OmpBuddy 现状与代码证据**
- 运行中输入非空只显示「排队」按钮，调用 `onQueue` → `queuePrompt` → `follow_up` RPC：`src/components/Composer.tsx:415-423`、`src/App.tsx:2677-2696`（2677 `queuePrompt`，2686 `{type:"follow_up"}`）。
- Enter 提交：`Composer.tsx:246-249` 调 `submit()`，而 `canSend` 要求 `!running`（`:126`），运行中 Enter 无效。
- 队列 chip 与移除/提升：`src/components/ContextQueueControls.tsx`（P12），steering chip 标签「插话」、followUp 标签「排队」（`tests/context-queue.test.cjs` 断言）。
- P12 经验：运行中不用 `prompt` 的 `streamingBehavior`（被移除时会触发 `prompt_result` 误结束回合），改用 `follow_up` RPC（`docs/prd-context-queue.md` §2）。

**omp 原生契约（已核实）**
- `steer { message }` 与 `follow_up { message }` RPC 均存在，result 为 `undefined`（仅确认入队）：`modes/rpc/wire/commands.ts:48-49`；`wire/rpc-wire.generated.ts:2235-2236`；`docs/rpc.md:135-136`。
- `get_state.queuedMessages { steering, followUp }`（`docs/rpc.md:591`）；`queue_update` 事件 `{ steering, followUp }`（`docs/rpc.md:977-988`）。
- `steer` 的打断行为由 `interruptMode` 控制（`immediate`/`wait`），与 `set_steering_mode`/`set_follow_up_mode`（投递批次 all/one-at-a-time）是不同维度（`docs/rpc.md:1380-1393`）。

**交互与界面设计**
- 设置 → 通用（`general` 分区）新增「运行中发送方式」单选：
  - `follow_up`（默认）「排队发送：等当前回合结束后再发送」；
  - `steer`「立即插话：注入当前运行的任务（可能打断正在执行的步骤）」。
- `Composer` 运行中且有输入时：主按钮文案随设置变化 `排队` / `插话`，title 分别为「排队发送（当前回合结束后发送）」/「插话（立即注入当前任务）」；`running` 时按 Enter（非 Shift、非输入法组合、菜单未打开）也执行同一发送；停止按钮保持独立不变。
- 空闲时行为不变（Enter/发送按钮走 `prompt`）。

**数据流 / 类型 / IPC / preload / bridge**
- `OmpBuddySettings.runningSendMode?: "follow_up" | "steer"`（默认 `"follow_up"`）；`normalizeSettings` 仅接受两值；`validateSettingsInputDetailed` 校验。
- 纯逻辑 `src/lib/runningSendMode.ts`：`normalizeRunningSendMode(value)`、`queuedSendCommand(mode, text)` → `{ type: "steer" | "follow_up", message }`、`queuedSendLabel(mode)` / `queuedSendTitle(mode)`。
- `src/App.tsx`：`queuePrompt(text)` 读取 `settingsRef.current?.runningSendMode`，发 `queuedSendCommand(mode, text)`；失败 toast「插话失败」/「排队失败」；成功清空输入；不调用 `finishTurn`。传给 `Composer`：`runningSendMode`。
- `src/components/Composer.tsx`：props 增加 `runningSendMode?: "follow_up" | "steer"`；`handleKeyDown` 中 `Enter && !shiftKey` 在 `running && value.trim() && onQueue` 时 `void submitQueue()`；`submitQueue` 保持调用 `onQueue`；按钮文案/title 用 `queuedSendLabel/Title`。
- 无新 IPC / preload / bridge（设置沿用 `ompbuddy:settings:save`；命令沿用 `kernelCommand`）。

**设置与持久化**
`settings.json` 新增 `runningSendMode`（默认 `follow_up`，与现状一致）。

**范围与非目标**
不改 `set_steering_mode`/`set_follow_up_mode`/`interruptMode`（仍可在 omp 设置面板调）；不做运行中 Shift+Enter 强制走另一模式（保持 Shift+Enter 换行）；不新增队列编辑。

**错误与边界**
- `steer` 在空闲时发送（竞态：回合刚好结束）：omp 将消息作为普通消息处理或入队（按 omp 语义），不视为错误；UI 仍清空输入。
- 内核未就绪/无输入：按钮不显示/不发送。
- 输入法组合中按 Enter（`isComposing`）：不触发（`Composer.tsx:191` 已拦截）。
- slash/mention 菜单打开时 Enter：仍选择菜单项，不触发插话（`Composer.tsx:192-245` 优先）。
- 发送失败：error toast，保留输入内容。
- `steer` 后队列 chip 标签显示「插话」，`follow_up` 显示「排队」（既有逻辑）。

**验收标准**
1. 默认（`follow_up`）运行中输入并点击「排队」或按 Enter：`queue_update` 出现 followUp chip，当前回合不被打断。
2. 切换为 `steer` 后运行中输入并点击「插话」或按 Enter：出现 steering chip；mock 慢回合中模型能收到插话内容（或按 omp 语义在当前步骤后注入），回合不误结束。
3. 运行中按钮文案/title 随设置变化；Shift+Enter 仍换行；空闲 Enter 仍正常发送。
4. 队列 chip 的移除/提升行为不回归；设置重启后保留。
5. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/running-send-mode.test.cjs`：`normalizeRunningSendMode`、`queuedSendCommand` 两模式、`queuedSendLabel`/`Title`。
- 实机（隔离 OB_HOME + 慢 mock SSE，约 10s 延迟）：
  1. 默认模式：发送慢任务 → 运行中输入并按 Enter → 出现 followUp chip，回合继续；提升/移除验证。
  2. 设置改为 steer → 重发慢任务 → 运行中输入并按 Enter → 出现 steering chip；mock 记录到第二次请求含插话文本。
  3. 按钮文案/禁用态与截图。

**风险**
- `steer` 的实际打断时机受 omp `interruptMode` 影响，实测需确认不会破坏当前回合状态机（`running`/`prompt_result`）；若出现 `prompt_result` 误结束，保持使用 `steer` RPC（与 `follow_up` 同理，不入队 `prompt`）。

---

### R8 预览格式补齐（Markdown / HTML / PDF / 音频 / 视频）（P1）

**优先级** P1 · **依赖** R4（同改 `FilePreviewTab`） · **涉及** 见 §1 表

**背景与目标**
在右侧文件预览中补齐 Markdown 渲染、HTML 沙箱预览、PDF 内嵌预览、音频/视频播放；统一失败兜底为「在系统中打开」。参考调研 §1.2、§3.9。

**WorkBuddy 对照**
`mediaPreview.*`、`conversation.*`：Markdown/HTML/PDF/音频/视频预览与失败兜底（调研 §1.2）。

**OmpBuddy 现状与代码证据**
- 预览只支持文本高亮 + 图片，二进制/过大仅提示：`src/components/right-panel/FilePreviewTab.tsx:92-121`；`FsReadResult` 四种 kind（`electron/workspace-fs-core.ts:27-32,209-227`）；文本 2 MiB / 图片 5 MiB 上限（`:11-12`）。
- 已有 Markdown 渲染组件：`src/components/Markdown.tsx:11-19`（`text` 等 props）。
- 已有 webview 安全加固仅允许 http(s) 且禁用 plugins：`electron/browser.ts:21-36`；主窗口 `webPreferences` 无 `plugins`（`electron/main.ts:2561-2567`）。
- 允许系统打开的白名单 `SAFE_OPEN_EXTENSIONS` 含 `.pdf/.html/.md/...`，不含音视频：`electron/main.ts:224-238`。
- 无自定义协议：`electron/main.ts` 未见 `protocol.handle`/`registerSchemesAsPrivileged`。

**omp 原生契约**
不涉及 omp。

**交互与界面设计**
- `FilePreviewTab` 按结果/扩展名分支（`previewKindFor(path, result)` 纯函数）：
  - `markdown`（`.md/.markdown`，text）：默认渲染 `Markdown`（`text={content}`，`workspace`、`onToast` 透传）；工具栏切换「预览 / 源码」，源码视图为现有高亮 `<pre>`；工具栏保留 R4 的编辑按钮（编辑态显示 textarea）。
  - `html`（`.html/.htm`，text）：默认沙箱预览 `<iframe sandbox="" srcDoc={content} title={path} className="rp-html-frame" />`（无 `allow-scripts`/`allow-same-origin`，脚本不执行、不访问父页面）；工具栏切换「预览 / 源码」。
  - `audio`（`.mp3/.wav/.ogg/.m4a/.flac/.aac/.opus`）：`<audio controls preload="metadata" src={mediaUrl} />` + 文件大小；`onError` → 失败兜底。
  - `video`（`.mp4/.webm/.mov/.m4v`）：`<video controls preload="metadata" src={mediaUrl} />` + 大小；`onError` → 失败兜底。
  - `pdf`（`.pdf`）：`<iframe src={mediaUrl} title={path} className="rp-pdf-frame" />`；`onLoad` 4 秒内未触发或 `onError` → 失败兜底（提示 + 「在系统中打开」按钮，`api.openPath`）。
  - 失败兜底统一：`无法在应用内预览此文件（原因）。` + 「在系统中打开」按钮（`api.openPath(workspace 绝对路径)`）；`SAFE_OPEN_EXTENSIONS` 增加音视频扩展（`.mp3 .wav .ogg .m4a .flac .aac .opus .mp4 .webm .mov .m4v`）。
- 加载态/错误态沿用 `.rp-empty`/`.rp-error`。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/workspace-fs-core.ts`：
  - `mediaKindForExt(ext): "audio" | "video" | "pdf" | undefined`、`mediaMimeForExt(ext)`。
  - `FsReadResult` 新增分支 `{ kind: "media"; media: "audio" | "video" | "pdf"; mime: string; size: number }`；`readWorkspaceFile` 在图片判断后、文本大小判断前返回 media（不读入内存）。
- `electron/workspace-media.ts`（新）：
  - token 注册表 `Map<token, { abs: string; mime: string; expiresAt: number }>`；`registerMediaToken(workspace, rel)`：校验 `resolveWorkspacePath` + `assertRealPathInside` + 文件存在，token = `crypto.randomBytes(16).toString("hex")`，TTL 30 分钟（访问时滑动续期）；`lookupMediaToken(token)`。
  - `parseRangeHeader(header, size)` 纯函数：`bytes=start-end`、`bytes=start-`、`bytes=-suffix`、非法/越界返回 null 或夹紧。
  - `handleMediaRequest(request)`：校验 token → 重新校验路径仍在工作区内且文件存在 → 解析 `Range`：无 Range → 200 全量流（`Content-Length`、`Content-Type`、`Accept-Ranges: bytes`）；合法 Range → 206（`Content-Range: bytes start-end/size`、`Content-Length`、`Content-Type`、`Accept-Ranges: bytes`）；非法 Range → 416；token 无效 → 404。用 `fs.createReadStream` 转 `ReadableStream` 返回 `Response`。
- `electron/main.ts`：
  - 顶层（`app.whenReady` 之前）`protocol.registerSchemesAsPrivileged([{ scheme: "ompbuddy-file", privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }])`。
  - `vite.config.mts` 的生产 CSP（`default-src 'self'; ... frame-src 'self' http: https: blob:;`）必须补 `media-src 'self' blob: ompbuddy-file:;` 与 `frame-src 'self' http: https: blob: ompbuddy-file:;`，否则打包版 `<audio>/<video>/<iframe src="ompbuddy-file://...">` 会被 CSP 拦截（dev 无 CSP 测不出，必须在 `build:prod` 产物下验证）。
  - `whenReady` 内 `protocol.handle("ompbuddy-file", (req) => handleMediaRequest(req))`。
  - `createWindow` 的 `webPreferences` 增加 `plugins: true`（仅为 PDF 内嵌查看；浏览器 webview 加固 `electron/browser.ts:21-36` 保持 `plugins=false` 与仅 http(s) 不变）。
  - `SAFE_OPEN_EXTENSIONS` 追加音视频扩展。
- IPC `ompbuddy:fs:media-url (workspace, relPath)` → `{ url: "ompbuddy-file://media/<token>", media, mime }`（`isMainSender` 校验）。
- preload/bridge：`fsMediaUrl(workspace, relPath)`；types：`FsMediaResult`。
- `FilePreviewTab.tsx`：新增 `MediaPreview` 组件（`src/components/right-panel/MediaPreview.tsx`）与 Markdown/HTML 切换；`electron/preload.ts` 无需其他变更。

**设置与持久化**
无新增设置。

**范围与非目标**
不做字幕/音轨选择、不做 Office/压缩包/电子表格预览、不做 HTML 的脚本执行或外部资源加载（`srcDoc` + `sandbox=""` 下相对资源不可用，页面内联样式/图片 data URI 可显示；外链图片不加载，属预期）、不做视频转码。

**错误与边界**
- 扩展名不支持或文件不存在：走现有二进制/错误提示。
- 音频/视频解码失败（编码不支持）：`onError` → 兜底 + 在系统中打开。
- PDF 无法内嵌（如 Chromium 未启用查看器）：4 秒超时兜底 + 在系统中打开；实测若 `plugins: true` 仍不可用，保留兜底并记录限制。
- token 过期/被篡改：404 → 兜底；切换工作区后重新申请 token。
- HTML 预览禁止脚本：验收用带 `<script>document.title='X'</script>` 的夹具确认不执行。
- 大文件（视频）：不读入内存，走流式 + Range；`too-large` 不适用于 media 分支。
- Markdown 内相对图片路径：`Markdown` 组件现有行为（按 `workspace` 解析图片路径，`Markdown.tsx:11-19`）；失败不阻塞文本。

**验收标准**
1. `.md` 文件默认渲染 Markdown（标题/列表/代码块），可切换源码视图；R4 编辑/保存仍可用。
2. `.html` 夹具含 `<script>` 与内联样式：预览显示样式，脚本不执行（`document.title` 不变/无副作用）；可切换源码。
3. `.wav` 夹具可播放（`audio.duration > 0`、`readyState >= 1`）；`.mp4` 夹具显示 `<video controls>` 且可加载元数据；损坏文件显示兜底与「在系统中打开」。
4. `.pdf` 夹具在 `<iframe>` 中渲染（或超时后显示兜底 + 在系统中打开）；`ompbuddy-file://` 仅对有效 token 返回文件，越界/过期 token 返回 404。
5. Range 请求返回 206 与正确 `Content-Range`；`Accept-Ranges: bytes`。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/file-preview.test.cjs`：
  - `previewKindFor(path, result)`：md/html/audio/video/pdf/text/image/binary/too-large/media 组合。
  - `mediaKindForExt` / `mediaMimeForExt`。
  - `parseRangeHeader`：`bytes=0-99`、`bytes=100-`、`bytes=-50`、越界、非法、多段（取首段或拒绝，需单测固定行为）。
- 实机（隔离 OB_HOME + 夹具：`sample.md`、`sample.html`（含脚本）、`tone.wav`（生成 0.5s 正弦）、`clip.mp4`（小体积夹具）、`doc.pdf`（最小合法 PDF）、损坏的 `bad.mp3`）：
  1. 逐个打开验证渲染/播放/兜底；确认 HTML 脚本未执行；Range 通过 CDP `fetch(mediaUrl,{headers:{Range:"bytes=0-9"}})` 断言 206。
  2. 截图：Markdown 预览、HTML 预览、音频/视频控件、PDF 或兜底。

**风险**
- Electron PDF 查看器依赖 `plugins: true`，与安全加固存在取舍（仅主窗口启用，webview 仍禁用）；若实测不可用，改为兜底并在 PRD 风险记录。
- `protocol.handle` 的流式 Response 需在 Electron 37 实测（ReadableStream 与 Range 头）。
- `zoom`/`sandbox` iframe 的 CSP 影响：`srcDoc` 默认继承页面 CSP（若有），实测确认内联样式正常。

---

### R9 字号 + 简洁模式（P1）

**优先级** P1 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
提供 6 档界面字号（5/6 档只放大对话区）与「简洁模式」（压缩间距、隐藏装饰），即时生效并持久化。参考调研 §1.4、§3.10。

**WorkBuddy 对照**
`settings.fontSize` 6 档（5/6 仅对话区）、`settings.compactMode`（调研 §1.4）。

**OmpBuddy 现状与代码证据**
- 主题在 `document.documentElement.dataset.theme/mode` 应用（`src/App.tsx:556-564`），外观页仅主题卡片（`src/components/AppearancePanel.tsx:48-120`），主题选择乐观保存并回滚（`src/App.tsx:565-590`）。
- 基础字号硬编码 `body { font-size: 14px }`（`src/styles/app.css:13-20`）；tokens 在 `src/styles/tokens.css`。
- 对话区容器 `.chat-column`（`src/components/ChatView.tsx:1060`）。
- `Settings` 无字号/简洁字段（`src/types.ts:755-774`）。

**omp 原生契约**
不涉及 omp。

**交互与界面设计**
- 外观页（`AppearancePanel`）主题网格下新增两个区块：
  - 「界面字号」：6 个分段按钮（`role="radiogroup"`，`aria-checked`）：「小 / 标准（默认）/ 较大 / 大 / 特大 / 超大」；选择即时生效并自动保存（与主题相同的乐观保存 + 失败回滚模式）。
  - 「简洁模式」：开关（`role="switch"`），说明「压缩间距、隐藏部分装饰，显示更多内容」；即时生效并自动保存。
- 应用方式：`App.tsx` 在设置变化时设置 `root.dataset.fontSize = String(fontSize)`、`root.dataset.compact = compactMode ? "true" : "false"`。
- 缩放表（CSS，`src/styles/app.css`）：

  | 档位 | 名称 | `#root` zoom | 对话区（`.chat-column`）额外 zoom |
  |---|---|---|---|
  | 1 | 小 | 0.9 | — |
  | 2 | 标准（默认） | 1 | — |
  | 3 | 较大 | 1.08 | — |
  | 4 | 大 | 1.16 | — |
  | 5 | 特大 | 1.16 | 1.1 |
  | 6 | 超大 | 1.16 | 1.2 |

- 简洁模式（`html[data-compact="true"]`）针对以下现有选择器做紧凑覆盖（工程师按 `app.css` 实际选择器落地）：侧栏导航与会话行（上下内边距/行高减小 ≥20%）、聊天消息之间距（≥20%）、工具卡内边距（≥20%）、输入区上下内边距（≥20%）、隐藏欢迎语头像/消息时间等非信息装饰（如存在）。
- 面板底部说明「字号与简洁模式对所有会话生效」。

**数据流 / 类型 / IPC / preload / bridge**
- `OmpBuddySettings.fontSize?: 1 | 2 | 3 | 4 | 5 | 6`（默认 2）、`compactMode?: boolean`（默认 false）；`normalizeSettings` 夹紧/回退；`validateSettingsInputDetailed` 校验整数 1–6 与布尔。
- 纯逻辑 `src/lib/appearanceScale.ts`：`FONT_SIZE_LEVELS`（值/名称/zoom/chatZoom）、`normalizeFontSize(value)`、`zoomForFontSize(level)`、`chatZoomForFontSize(level)`、`applyAppearanceDataset(root, fontSize, compact)`（供单测与 App 共用）。
- `App.tsx`：`useEffect` 依赖 `settings.fontSize`/`settings.compactMode` 设置 dataset；`selectFontSize(level)` / `toggleCompact(enabled)` 乐观更新 + `api.saveSettings` + 失败回滚（复用 `selectTheme` 模式）。
- `AppearancePanel.tsx`：props 增加 `fontSize`、`compactMode`、`onSelectFontSize`、`onToggleCompact`；渲染上述控件。
- 无新 IPC/preload/bridge（沿用 `ompbuddy:settings:save` 与 `getSettings`）。

**设置与持久化**
`settings.json` 新增 `fontSize`、`compactMode`；老用户默认标准/非简洁。

**范围与非目标**
不做按区域字号自定义、不做行高/字体族切换、不做缩放快捷键（除非 R11 需要，见 R11 非目标）、不做主题级字号记忆。

**错误与边界**
- 保存失败：回滚到上次持久化值并 toast「保存外观失败」（复用现有文案与逻辑）。
- 非法值（非 1–6/非布尔）：`normalizeSettings` 回退默认；`validateSettingsInputDetailed` 报错。
- 窗口窄屏：zoom 后布局仍不横向溢出（实测 1024 最小宽度下 6 档与简洁模式）。
- 弹层/菜单定位：`zoom` 影响 `getBoundingClientRect` 坐标（`src/lib/menu.ts` 的 `placeMenu` 基于视口坐标）；需实测右键菜单/下拉在 zoom ≠ 1 时位置正确，如偏移则用 `visualViewport`/除以 zoom 修正。
- 终端（xterm）在 zoom 下渲染：检查 `CliSessionView`/`TerminalTab` 文字缩放是否随 `#root` zoom 生效（若 xterm 使用 canvas 需 `fit()` 重算，实测确认）。

**验收标准**
1. 外观页选择 1–6 档：`html[data-font-size]` 变化，`getComputedStyle(root).zoom` 与对话区 zoom 符合缩放表；5/6 档仅对话区额外放大。
2. 选择后立即生效并持久化，重启应用保持。
3. 简洁模式开关改变 `html[data-compact]`；侧栏会话行高、消息间距、工具卡内边距实测减少 ≥20%；关闭恢复。
4. 1024 宽窗口下各档与简洁模式无横向溢出；右键菜单定位正确；主题切换不回归。
5. 保存失败回滚并提示（可注入模拟失败验证）。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/appearance-scale.test.cjs`：`normalizeFontSize`（0/7/字符串/空）、`zoomForFontSize`/`chatZoomForFontSize` 表、`FONT_SIZE_LEVELS` 6 项且名称唯一、`applyAppearanceDataset`（假 root 对象）。
- 实机（隔离 OB_HOME）：
  1. 依次切换 6 档，读取 `getComputedStyle` 的 zoom 与 `.chat-column` zoom；截图 2/4/6 档。
  2. 简洁模式开/关，读取侧栏会话行/消息/工具卡 computed padding 与截图。
  3. 窄窗口与右键菜单定位检查；重启持久化检查。

**风险**
- Chromium `zoom` 与固定定位弹层（`position: fixed` 的菜单/模态）的坐标换算需实测；必要时在 `menu.ts` 与弹层定位处除以 zoom。
- 全局 `zoom` 可能影响 xterm/终端尺寸计算，需回归 CLI 会话。

---

### R10 桌面常驻（托盘 / 关闭到后台 / 运行中关闭确认 / 自启 / 防休眠 / 通知设置）（P1）

**优先级** P1 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
任务运行时关闭窗口不丢任务：可选择最小化到托盘/后台继续运行；支持开机自启、运行中防休眠、通知开关。参考调研 §1.5、§3.8。

**WorkBuddy 对照**
`conversation.windowTaskRunning.*`（关闭窗口后任务继续后台运行，可仅关闭窗口或保持后台）、`settings.autoLaunch`、`settings.preventSleep`、`settings.preventSystemSleepWhileRunning`、`settings.notification.*`（调研 §1.5）。

**OmpBuddy 现状与代码证据**
- 关闭窗口即触发 `closed`（`electron/main.ts:2610-2616`）；非 macOS `window-all-closed` 退出（`:2716-2719`）；macOS `activate` 重建窗口（`:2711-2713`）；`before-quit` 清理内核（`:2721-2733`）。
- 单实例锁与 `second-instance` 恢复/聚焦（`:2625-2631`）。
- 窗口控制 IPC `window-control`（close → `win.close()`）：`electron/main.ts:2333-2350`；TitleBar 关闭/退出菜单调用它（`src/components/TitleBar.tsx:220-223,268-271`）；`App.tsx:4048-4050` Ctrl+W 也调用 `api.windowControl("close")`。
- 内核忙碌跟踪 `kernelBusyKeys`（`electron/main.ts:198,792-806`），`ompbuddy:runtime:busy` 已暴露（`:1241`）。
- 自动化通知已有 `Notification` 且跳过聚焦窗口（`electron/main.ts:2679-2692`）。
- 无 `Tray` / `globalShortcut` / `setLoginItemSettings` / `powerSaveBlocker` 使用（`main.ts:1` 的 electron 导入列表无这些）。

**omp 原生契约**
不涉及 omp。

**交互与界面设计**
- 设置新增分区 `desktop`（「桌面与通知」）：
  - **关闭窗口时**：单选 `quit`「退出应用」/ `tray`「最小化到托盘（后台继续运行）」，说明「任务运行中关闭窗口时会先询问」。
  - **运行中关闭窗口的提示**：固定行为（不可关）：有任务运行时关闭窗口弹出系统对话框：按钮「最小化到后台运行」/「退出并停止任务」/「取消」；默认按钮「最小化到后台运行」；标题「任务正在运行」。
  - **开机自启**：开关；说明「登录系统后自动启动 OmpBuddy」；保存后显示状态（来自 `ompbuddy:desktop:status`）：已启用 / 未启用 / 需在系统启动项中允许（`openAtLogin` 未生效时提示）。
  - **运行任务时防止系统休眠**：开关；说明「任务运行期间阻止系统休眠（仍允许锁屏）」；状态显示 `preventSleepActive`。
  - **桌面通知**：开关（`notifications.enabled`，默认开）；说明「定时任务等后台通知会以系统通知弹出」。
  - 状态行：托盘图标可用性（`trayAvailable`）。
- 托盘（`Tray`，图标 `brand/png/icon-32.png`（Windows/Linux）或 `icon-16.png`，打包后从 resources 取；沿用 `appIconPath` 思路 `electron/main.ts:2537-2546`）：
  - 菜单：「显示主窗口」（窗口可见且聚焦时显示为「隐藏主窗口」或固定显示）、「新建任务」（显示窗口 + 发送 `ompbuddy:tray:new-task` → App `startNewTask(activeWorkspace)`）、分隔线、「退出 OmpBuddy」（设置 `isQuitting` 后 `app.quit()`）。
  - 单击/双击托盘图标：切换主窗口显示/隐藏（`show()`+`focus()` 或 `hide()`）。
  - 托盘常驻条件：`closeBehavior === "tray"` 或用户选择过「最小化到后台运行」时创建；`closeBehavior === "quit"` 且无隐藏窗口时销毁托盘（应用退出时一并销毁）。
- 窗口 `close` 事件拦截逻辑：
  1. `isQuitting` 为 true → 放行（正常关闭）。
  2. 有运行中任务（`kernelBusyKeys.size > 0` 或 `automationService` 有运行中 run）→ `event.preventDefault()`，显示原生对话框：
     - 最小化到后台运行 → 隐藏窗口并确保托盘存在（`closeBehavior` 不变，本次不退出）；
     - 退出并停止任务 → `isQuitting = true; app.quit()`；
     - 取消 → 无操作。
  3. 无运行中任务且 `closeBehavior === "tray"` → `event.preventDefault(); win.hide();` 并确保托盘。
  4. 否则放行（退出/关闭，保持现状）。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/desktop.ts`（新）：
  - 纯函数：`resolveWindowCloseAction({ quitting, busy, closeBehavior }): "allow" | "hide" | "prompt"`；`shouldPreventSleep({ enabled, busy })`；`trayMenuLabels()`。
  - `createDesktopController({ getWindow, isQuitting, isBusy, getSettings, onNewTask })`：`syncTray()`、`syncAutoLaunch()`、`syncPowerSave()`（`powerSaveBlocker.start("prevent-app-suspension")` / `stop(id)`）、`status()` → `{ trayAvailable, trayVisible, autoLaunch, autoLaunchEffective, preventSleepActive, closeBehavior }`、`dispose()`。
- `electron/main.ts`：
  - `let isQuitting = false`；`before-quit` 首行 `isQuitting = true`；`window-control` 的 `quit` 同样先置位；`createWindow` 里 `mainWindow.on("close", (event) => ...)` 使用控制器与 `resolveWindowCloseAction`；`closed` 事件保持现有清理。
  - 内核忙碌变化处（`kernelBusyKeys.add/delete`，`electron/main.ts:792-806`）与自动化运行状态变化处调用 `desktop.syncPowerSave()`。
  - 设置保存（`ompbuddy:settings:save`，`electron/main.ts:962-1015`）后：若 `closeBehavior`/`autoLaunch`/`preventSleepWhileRunning`/`notifications` 变化 → 调 `desktop.sync*`；`autoLaunch` 变化时调用 `app.setLoginItemSettings({ openAtLogin, path: process.execPath, args: app.isPackaged ? [] : [path.resolve(process.argv[1] ?? "")] })`，失败仅记录并反映在 status。
  - 自动化通知（`electron/main.ts:2679-2692`）增加 `settings.notifications?.enabled !== false` 判断。
  - `app.on("will-quit")` 调 `desktop.dispose()`。
- IPC：`ompbuddy:desktop:status` → `DesktopStatus`；托盘「新建任务」事件 `ompbuddy:tray:new-task`（主进程 → renderer）。
- preload：`desktopStatus()`、`onTrayNewTask(cb)`；bridge：`api.desktopStatus`、`api.onTrayNewTask`。
- 类型：`CloseBehavior = "quit" | "tray"`、`DesktopStatus`、`Settings.closeBehavior?`、`Settings.autoLaunch?`、`Settings.preventSleepWhileRunning?`、`Settings.notifications?: { enabled?: boolean }`。
- `App.tsx`：监听 `onTrayNewTask` → `startNewTask(activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "")`；`SettingsModal` 新分区渲染 `DesktopSettingsPanel`（保存走 `saveSettings`，面板加载时读取 `desktopStatus` 并在设置变化后刷新）。

**设置与持久化**
`settings.json` 新增 `closeBehavior`（默认 `"quit"`，保持现状）、`autoLaunch`（默认 false）、`preventSleepWhileRunning`（默认 false）、`notifications: { enabled: true }`。`normalizeSettings`/`validateSettingsInputDetailed` 同步。

**范围与非目标**
不做托盘任务完成通知/任务列表、不做 9 种提示音、不做定时任务产物通知细分、不做「待确认任务桌面弹窗」独立设置、不做 macOS Dock 菜单定制、不做独立窗口。

**错误与边界**
- 托盘创建失败（Linux 无托盘环境）：`trayAvailable=false`，关闭窗口回退为退出/或保持隐藏？定义为：`closeBehavior=tray` 但托盘不可用时回退为最小化到任务栏（`win.minimize()`）并在设置页提示。
- `setLoginItemSettings` 不生效（系统启动项禁用）：status 中 `autoLaunchEffective=false`，UI 显示「需在系统启动项中允许」。
- 对话框显示期间再次点关闭：`promptingClose` 标志防重复弹窗。
- 退出时运行中的任务：`before-quit` 既有逻辑杀内核；文案已说明「退出并停止任务」。
- 自动化运行中关闭：`isBusy` 需包含 `automationService` 运行中状态（无公开查询时用 `automationService?.hasActiveRun?.()` 新增只读方法，或退化为仅内核忙碌；PRD 要求包含自动化运行，工程师在 `AutomationService` 增加只读 `hasActiveRuns()`）。
- 隐藏窗口后内核继续运行；`before-quit` 清理不变。
- 开发模式自启注册 `electron.exe <out/debug>`：仅用于实测，实测后关闭。

**验收标准**
1. `closeBehavior = quit` 且无运行任务：关闭窗口退出应用（现状不变）。
2. `closeBehavior = tray` 且无运行任务：关闭窗口后窗口隐藏、进程存活、托盘图标存在；托盘菜单「显示主窗口」恢复窗口；`second-instance` 也能恢复。
3. 有慢 mock 任务运行时关闭窗口：弹出系统对话框；选「最小化到后台运行」→ 窗口隐藏、任务继续并最终完成；选「退出并停止任务」→ 应用退出、内核进程被清理；选「取消」→ 窗口保留。
4. 托盘「新建任务」：显示窗口并进入新建任务视图。
5. 开启「开机自启」后 `ompbuddy:desktop:status` 的 `autoLaunchEffective` 为 true（开发模式实测后关闭并确认恢复 false）。
6. 开启「运行任务时防止系统休眠」后，慢任务运行期间 `preventSleepActive=true`，任务结束回到 false。
7. 关闭「桌面通知」后自动化通知不弹出；开启时按现有行为弹出。
8. 设置持久化，重启保持。
9. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/desktop-resident.test.cjs`：`resolveWindowCloseAction` 全组合（quitting/busy/closeBehavior）、`shouldPreventSleep`、`normalizeSettings` 对 4 个新字段的默认与非法值、`trayMenuLabels`。
- 实机（隔离 OB_HOME + 慢 mock SSE）：
  1. 关闭行为 quit：关闭 → 进程退出（CDP 端口关闭）。
  2. 改为 tray：关闭 → 窗口隐藏（CDP 页面仍存活，`ps` 进程存在）；托盘菜单通过 `desktop:status` + 日志验证；用第二个实例/托盘恢复窗口。
  3. 慢任务运行中关闭 → 记录原生对话框日志（主进程在弹窗前 `console.log("[ompbuddy] close-prompt busy=true")`），选择「最小化到后台运行」后断言任务完成；再测「退出并停止任务」与「取消」。
  4. 自启/防休眠/通知按验收 5–7 验证；截图设置页与托盘菜单（托盘图标截图可用系统截图或日志确认）。

**风险**
- 原生系统对话框无法用 CDP 自动点击：实测用 computer-use/人工点击，主进程日志辅助断言；CI 不覆盖该分支。
- Linux 托盘依赖桌面环境；`Tray` 创建可能失败，需降级处理。
- 开发模式 `setLoginItemSettings` 会写入真实系统启动项，实测后必须关闭并确认清理。

---

### R11 快捷键设置 + 全局快捷键（P1）

**优先级** P1 · **依赖** R10（托盘/隐藏窗口） · **涉及** 见 §1 表

**背景与目标**
把硬编码的应用快捷键收拢为可改键、冲突检测、恢复默认的注册表，并支持一个全局热键唤起/隐藏主窗口。参考调研 §1.5、§3.7。

**WorkBuddy 对照**
`shortcut-registry`（约 25 个应用动作，可改键、冲突检测、恢复默认；全局热键唤起/隐藏主窗口）（调研 §1.5）。

**OmpBuddy 现状与代码证据**
- 硬编码快捷键：`Ctrl/Cmd+K` 全局搜索、`Ctrl/Cmd+B` 侧栏、`Ctrl/Cmd+,` 设置、`Ctrl/Cmd+W` 关闭窗口；`src/App.tsx:4033-4055`。
- 相关动作函数：`openGlobalSearch`（`App.tsx:4029-4031`）、`setSidebarVisible`、`openSettings`（`:3904-3907`）、`toggleRightPanel`（`:4079-4099`）、`startNewTask`（`:1626`）。
- 无快捷键设置页、无 `globalShortcut`、无托盘隐藏（R10 提供）。
- macOS 应用菜单仅 role 菜单：`electron/main.ts:2526-2535`。

**omp 原生契约**
不涉及 omp（`config/keybindings` 为 omp TUI 内部键位，与 OmpBuddy 应用快捷键无关）。

**交互与界面设计**
- 设置新增分区 `shortcuts`（「快捷键」），`ShortcutsPanel`（新）：
  - 表格行：动作名 | 快捷键按钮（显示 `Ctrl+K` / `⌘K` 样式）| 范围徽标（`全局`）| 「重置」按钮（仅改过时可用）。
  - 点击快捷键进入捕获态：「请按下新的快捷键…（Esc 取消，Backspace 清除）」；监听 keydown 捕获组合；要求至少含一个修饰键（`Ctrl/Cmd/Alt`）或为 `F1–F12`；不接受单独 `Esc/Enter/Tab/Space` 及纯字符。
  - 冲突检测：同 scope 内与其他动作重复 → 行内错误「与「<动作名>」冲突」且不保存；全局动作与其他全局动作冲突同样拦截（当前仅一个全局动作）。
  - 底部「全部恢复默认」（确认）。
  - 全局动作（`toggleWindow`，默认 `Shift+Alt+W`）带说明「系统级热键：在任意应用中唤起/隐藏主窗口；需要 R10 托盘/后台常驻能力」；保存后显示注册结果：成功/失败原因（「全局快捷键注册失败，可能被其他应用占用」）。
  - 打开面板时读取 `ompbuddy:shortcuts:status` 显示全局注册状态。
- 动作清单（本轮 7 个）：

  | id | 名称 | 默认 | scope | 说明 |
  |---|---|---|---|---|
  | `globalSearch` | 全局搜索 | `Mod+K` | app | 打开全局搜索（现状） |
  | `toggleSidebar` | 显示/隐藏侧栏 | `Mod+B` | app | 现状 |
  | `toggleRightPanel` | 显示/隐藏右侧面板 | `Mod+Shift+B` | app | 新增（`toggleRightPanel` 已存在） |
  | `openSettings` | 打开设置 | `Mod+,` | app | 现状 |
  | `newTask` | 新建任务 | `Mod+N` | app | 新增（`startNewTask`） |
  | `closeWindow` | 关闭窗口 | `Mod+W` | app | 现状（仍经窗口 close 逻辑，受 R10 约束） |
  | `toggleWindow` | 全局唤起/隐藏主窗口 | `Shift+Alt+W` | global | 新增，Electron `globalShortcut` |

- 快捷键在输入框/终端聚焦时：应用动作仍生效（现状 `.xterm` 例外：`App.tsx:4036-4037` 跳过 xterm）；纯字符键被禁止因此不干扰输入。

**数据流 / 类型 / IPC / preload / bridge**
- 纯逻辑 `src/lib/shortcuts.ts`：
  - `SHORTCUT_ACTIONS`（上表）、`DEFAULT_SHORTCUTS`。
  - `parseBinding(text)` → `{ mod, ctrl, alt, shift, key }`（支持 `Mod`/`Ctrl`/`Cmd`/`Alt`/`Shift`/`F1..F12`/字母/数字/符号）；`formatBinding(binding, platform)`（mac 用 `⌘⌥⇧` 符号，其他 `Ctrl+Alt+Shift+`）；`bindingFromEvent(event, platform)`；`matchesShortcutEvent(event, binding, platform)`；`findConflict(bindings, actionId, binding, scopeOf)`；`resolveShortcuts(settings.shortcuts)`（合并默认、丢弃非法/冲突项）；`validateBinding(binding)`。
  - 平台判断用 `src/lib/platform.ts` 现有工具（如存在）或 `navigator.platform`。
- `OmpBuddySettings.shortcuts?: Record<string, string>`：仅存与默认不同的动作（保存时与默认比较，相同则删除键）；`normalizeSettings` 过滤未知动作与非法绑定；`validateSettingsInputDetailed` 校验动作 id 在注册表内、绑定可解析。
- `App.tsx`：`shortcuts = resolveShortcuts(settings.shortcuts)`；`useEffect` 的 keydown 改为遍历 `app` scope 动作匹配 `matchesShortcutEvent`，命中执行对应动作（`.xterm` 聚焦跳过保持现状）；替换 4033-4055 的硬编码分支。
- 主进程 `electron/main.ts`：
  - `registerGlobalShortcuts(shortcuts)`：注销旧的 `toggleWindow` 热键（`globalShortcut.unregister`），解析绑定为 Electron accelerator（`formatElectronAccelerator(binding)`：`Mod`→`CommandOrControl`），`globalShortcut.register(accel, () => toggleMainWindow())`；返回 `{ ok, error }`；`toggleMainWindow()`：`win.isVisible() && win.isFocused() ? win.hide() : (win.show(); win.focus())`（窗口不存在时创建）。
  - 在 `whenReady` 与 `ompbuddy:settings:save`（`shortcuts` 变化时）调用；`will-quit` 调 `globalShortcut.unregisterAll()`。
  - IPC `ompbuddy:shortcuts:status` → `{ toggleWindow: { registered: boolean; error?: string; accelerator?: string } }`。
- preload/bridge：`shortcutsStatus()`；types：`ShortcutActionId`、`ShortcutStatus`。
- `ShortcutsPanel.tsx`：props 接收 `shortcuts`、`onSaveShortcuts(next: Record<string,string>)`、`onToast`、`platform`；保存走 `saveSettings({ shortcuts })`（SettingsModal 的 `onSave`）；保存后刷新 status。

**设置与持久化**
`settings.json` 新增 `shortcuts?: Record<string, string>`（`actionId → 绑定文本`，仅存非默认）。

**范围与非目标**
不移植 WorkBuddy 全部 25 个动作；不做截图快捷键（已有截图功能入口，不加全局热键）、语音、字号快捷键、上下任务切换、标签页快捷键；不做键位预设导入导出；不改 omp TUI 键位。

**错误与边界**
- 全局热键注册失败（被占用/无效）：设置页显示失败原因，应用内快捷键不受影响；保存仍成功（绑定已存），用户可换绑。
- 非法绑定/纯字符/无修饰键：捕获时拒绝并提示，不保存。
- 冲突：行内错误，保存按钮禁用或忽略冲突项。
- `Mod` 在 Windows/Linux = Ctrl、macOS = Cmd；`CmdOrCtrl` 由 Electron 转换。
- 快捷键修改后立即生效，无需重启。
- `.xterm` 聚焦时应用快捷键不触发（保持现状）。
- R10 未启用托盘时全局热键仍可注册：`toggleMainWindow` 使用 `win.hide()/show()`（不依赖托盘）；托盘只是关闭窗口后的恢复入口。

**验收标准**
1. 快捷键页列出 7 个动作与默认值；点击「全局搜索」→ 按 `Ctrl+Shift+F` 保存后：`Ctrl+Shift+F` 打开全局搜索，`Ctrl+K` 不再触发；`settings.json` 的 `shortcuts.globalSearch` 写入新绑定。
2. 改键为与其他动作冲突的组合：行内错误、不保存。
3. 捕获时按纯字符或 Esc：拒绝/取消，不改变绑定。
4. 「全部恢复默认」后 `shortcuts` 字段被清空，行为恢复默认。
5. 全局热键 `Shift+Alt+W` 注册成功（status 显示 registered）并可隐藏/显示主窗口；改绑为被占用组合（如 `Ctrl+Alt+Del` 不可注册/或重复系统键）显示失败提示。
6. 重启后快捷键保持；`Mod+B`/`Mod+W`/`Mod+,`/`Mod+Shift+B`/`Mod+N` 均按注册表生效。
7. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/shortcuts.test.cjs`：`parseBinding`/`formatBinding`（win/mac）、`bindingFromEvent`、`matchesShortcutEvent`、`findConflict`、`resolveShortcuts`（未知动作/非法绑定/冲突回退默认）、`validateBinding`、`formatElectronAccelerator`。
- 实机（隔离 OB_HOME）：
  1. 打开快捷键页 → 改绑全局搜索 → 用 CDP `Input.dispatchKeyEvent` 发送组合验证动作；冲突/非法/恢复默认逐项验证。
  2. 验证 `ompbuddy:shortcuts:status` 与 `globalShortcut.isRegistered` 一致；用 computer-use 或系统按键验证全局热键隐藏/显示窗口。
  3. 截图：快捷键页、捕获态、冲突错误。

**风险**
- 全局热键在自动化实测中需真实按键（CDP 仅作用于窗口内），用 computer-use 或 status 断言注册结果。
- 捕获输入与浏览器/系统组合键冲突（如 Ctrl+W 关闭窗口被 Electron 拦截）：捕获态在 window keydown `preventDefault` 并 `stopPropagation`，实测确认 `Mod+W` 可被改绑。

---

### R12 存储清理（P2）

**优先级** P2 · **依赖** R2（备份目录项） · **涉及** 见 §1 表

**背景与目标**
在设置中统计并清理 OmpBuddy 自身产生的可安全删除数据：旧日志、模型配置备份、文件备份、崩溃转储。参考调研 §1.5、§3 P2「存储清理」。

**WorkBuddy 对照**
`settings.storage.*`：过期日志、诊断数据、安装残留、运行时缓存、临时文件，按项清理 + 占用统计（调研 §1.5）。

**OmpBuddy 现状与代码证据**
- 数据目录：`userDataDir`、`logsDir`（`<userDataDir>/logs`）、`ompRoot`、`agentDir`、`worktreesDir`、`workspaceRoot`（`electron/paths.ts:49-105`）。
- 诊断只显示数据目录总占用（`collectDiagnostics` 中 `data-dir`，`electron/main.ts:574-631`）；`ompbuddy:diagnostics`（`:2395-2401`）。
- 模型配置备份在 `<userDataDir>/backups/models`（`electron/store.ts:1117-1160`：`backupModelsConfig`、`listModelBackups`、`modelBackupsDir`、`last-good.json`）；恢复入口 `ompbuddy:models:backups:restore`（`electron/main.ts:1217`）。
- 内核日志写入 `<userDataDir>/logs/kernel.log`（`electron/omp/kernel.ts:180-190`）。
- 更新安装包下载到用户选择的 `downloads` 目录（`electron/main.ts:2428-2460`），不在应用数据目录内，不纳入清理。

**omp 原生契约**
不涉及 omp。

**交互与界面设计**
- 设置 → 数据与目录（`SettingsModal.tsx:619` 分支）新增「存储清理」卡片 `StorageCleanupCard`：
  - 顶部：数据目录总占用 + 「刷新」+「打开数据目录」（`api.openPath(userDataDir)`）。
  - 列表项（存在才显示，或显示 0）：名称、说明、路径（tooltip）、占用大小、文件数、最旧时间；右侧「清理」按钮；确认类项弹确认。
    - `logs`：`<userData>/logs` 下修改时间早于 7 天的文件（含轮转的 `kernel.log.*`；不删当前写入中的 `kernel.log` 最近修改文件）。
    - `file-backups`：R2 备份目录（`<ompRoot>/backups/<sessionId>`）中当前不存在对应会话文件或全部（确认「清空全部文件备份？」）；本轮实现「清空全部」并显示会话数/占用。
    - `model-backups`：`<userData>/backups/models` 中除最新 3 个与 `last-good.json` 外的文件（保留最新 3）。
    - `crash-dumps`：`app.getPath("crashDumps")` 下修改时间早于 7 天的 `.dmp` 文件。
  - 清理完成后 toast「已清理 <项>，释放 <大小>」并刷新占用。
  - 清理按钮进行中禁用；失败项显示错误行。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/storage.ts`（新）：
  - 纯函数：`selectOldFiles(entries, nowMs, days)`、`selectStaleModelBackups(names, keep = 3)`（保留 `last-good.json` 与最新 3 个）、`summarizeUsage(items)`、`formatBytes` 复用/对齐现有实现。
  - `collectStorageUsage(paths, crashDumpsDir)` → `{ items: StorageItem[]; totalBytes }`，`StorageItem { id, label, description, path, bytes, files, oldestMs?, confirm: boolean }`。
  - `clearStorageItem(id, paths, crashDumpsDir)` → `{ id, removedFiles, freedBytes }`；逐文件删除并忽略 `ENOENT`；单个失败收集为错误但不中断其他。
- IPC：`ompbuddy:storage:usage`、`ompbuddy:storage:clear (id)`（`id` 白名单；`isMainSender` 校验）。
- preload/bridge：`storageUsage()`、`clearStorage(id)`；types：`StorageItem`、`StorageUsage`、`StorageClearResult`。
- `SettingsModal.tsx`：data 分区渲染 `StorageCleanupCard`（需要 `workspace` 无关；传 `onToast`、`onOpenPath` 由 App 提供）。

**设置与持久化**
不新增 `settings.json` 字段；保留天数和保留个数用常量（7 天 / 3 个），说明写在卡片描述中。

**范围与非目标**
不清理会话文件、子代理 transcript、worktree、任务目录、omp 配置、模型配置本体、浏览器缓存（浏览器已有独立清理入口 `ompbuddy:browser:clear-data`）；不做定时自动清理。

**错误与边界**
- 日志文件被占用（Windows 当前写入中）：只选 7 天前文件；删除失败记录错误并继续。
- 备份目录不存在：该项显示 0 或隐藏，清理返回 0。
- 模型备份少于 3 个：不删除；`last-good.json` 永不删除。
- `crashDumps` 目录不存在：忽略。
- 并发：同一项清理中禁用按钮；主进程串行执行即可。
- 权限错误：显示错误信息，不崩溃。

**验收标准**
1. 设置 → 数据与目录 显示存储清理卡片与各分类占用（与磁盘实际大小一致）。
2. 预置：8 天前日志 1 个、当天日志 1 个、5 个模型备份 + `last-good.json`、R2 备份 1 个会话、8 天前 `.dmp` 1 个：
   - 清理 `logs` → 仅 8 天前文件被删，当天保留；
   - 清理 `model-backups` → 保留最新 3 个 + `last-good.json`，删除 2 个；
   - 清理 `file-backups` → 备份目录清空（确认后）；
   - 清理 `crash-dumps` → 旧 `.dmp` 删除。
3. 清理后 toast 显示释放大小，占用刷新为 0/剩余值。
4. 失败路径（锁定文件）显示错误且其他文件已清理。
5. 不删除会话文件、模型配置本体、`last-good.json`。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/storage-cleanup.test.cjs`：`selectOldFiles`（边界 7 天、目录跳过）、`selectStaleModelBackups`（保留 3 + last-good、少于 3）、临时目录上 `collectStorageUsage`/`clearStorageItem`（含不存在目录、只读/缺失容错）。
- 实机（隔离 OB_HOME 预置上述夹具）：打开设置页核对占用 → 逐项清理 → 断言文件与 UI 占用；截图。

**风险**
- `app.getPath("crashDumps")` 在开发模式可能为空目录；实测确认。
- 模型备份命名规则随 `store.ts` 变化：`selectStaleModelBackups` 需按 `savedAt`/mtime 排序而非仅文件名（实测确认 `listModelBackups` 的排序字段）。

---

### R13 按轮 / 本会话变更过滤（P2）

**优先级** P2 · **依赖** R2（manifest `turn`） · **涉及** 见 §1 表

**背景与目标**
在「文件变更」页增加按范围过滤：全部（现状）/ 本会话 / 上一轮，聚焦代理最近改动的文件。参考调研 §1.2、§3 P2「按轮变更」。

**WorkBuddy 对照**
`changes.source.lastTurn/session/uncommitted/unstaged/staged`（调研 §1.2）。

**OmpBuddy 现状与代码证据**
- `ChangesTab` 展示 git 变更列表 + diff + 暂存/提交建议（`src/components/right-panel/ChangesTab.tsx:26-32,72-80`）；数据来自 `gitChanges(workspace)`（`electron/main.ts:1999-2007`；`electron/git.ts:740` `getGitChanges`）。
- 无范围过滤；Git 之外无「本轮改动」记录；R2 的备份 manifest 含 `turn` 与 `relPath`（见 R2）。

**omp 原生契约**
不涉及 omp。

**交互与界面设计**
- `ChangesTab` 头部新增分段筛选：`全部`（默认，现状）/ `本会话` / `上一轮`（`role="tablist"` 或 radiogroup，样式沿用现有分段按钮）；每项显示当前计数（如 `本会话 2`）。
- 数据：`api.backupPaths(sessionId, scope)`（R2 manifest 派生）返回 `relPath[]`；`filterChangesByPaths(info, paths)` 过滤 `info.files`。
  - `本会话`：当前会话（`sessionId`）manifest 中所有 `type:"backup"`（含 `existed:false` 新文件）的 `relPath`。
  - `上一轮`：当前会话 manifest 中 `round` 等于最大 round 的条目的 `relPath`（`round` 来自 R2 扩展的 `before_agent_start` 计数，= 最近一次用户轮；不是 `turn`）。
- 空态：`本会话暂无代理文件改动（仅统计 write/edit）` / `上一轮暂无代理文件改动`；无会话（新建任务视图）时过滤项禁用并 title「会话开始后可用」。
- 提示行（过滤生效时）：`仅统计代理通过 write/edit 写入的文件；Bash 或手动改动不计入。`
- 切换会话/工作区时重置为 `全部` 并清空缓存；刷新按钮同时刷新路径。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/backups.ts` 新增 `backupPathsForSession(ompRoot, sessionId, scope: "session" | "lastTurn")`：读 manifest → 去重 `relPath`（`lastTurn` 过滤 `round === max(round)`，旧记录无 `round` 时不计入 `lastTurn`）→ 返回字符串数组（保持首次出现顺序）；`sessionId` 校验同 R2。
- IPC：`ompbuddy:backups:paths (sessionId, scope)` → `{ paths: string[] }`。
- 纯逻辑 `src/lib/changesFilter.ts`：`CHANGE_FILTER_SCOPES`、`filterGitChanges(files, paths)`（按 `file.path` 精确匹配，路径分隔符 `/` 归一，Windows 大小写不敏感）、`pathsFromBackupEntries(entries, scope)`。
- `ChangesTab.tsx`：props 增加 `sessionId: string | null`（来自 `RightPanel` 的 `sessionId`，`RightPanel.tsx:71-94` 已传）；新增状态 `scope`、`scopedPaths`；`useEffect` 在 `[workspace, sessionId, scope, fsRevision, refreshTick]` 变化时拉取；渲染过滤后的 `files`；所有既有操作（stage/unstage/discard/commit）仍针对完整列表，过滤只影响展示。
- preload/bridge：`backupPaths(sessionId, scope)`；types：`ChangeScope`。

**设置与持久化**
不新增设置；过滤选择为组件本地状态（不跨会话持久化）。

**范围与非目标**
不做「未提交/未暂存/已暂存」按 Git 状态过滤（已有 staged/unstaged diff 切换）、不做 Bash/手动改动追踪、不做跨会话聚合、不做变更定位原代码。

**错误与边界**
- 无备份/无 manifest：`paths=[]` → 过滤结果为空并显示空态。
- 内核未就绪/无会话：`sessionId` 为空 → 过滤项禁用，保持「全部」。
- 路径大小写/分隔符：归一比较（Windows）。
- 代理改了又删除/重命名的文件：以 manifest 记录为准，git 列表中不存在的路径自然被忽略。
- 备份被清理（R12）后 manifest 仍可读（prune 只删副本），路径列表仍有效；若会话目录被整体清空则退化为空态。
- 读取失败：toast 错误并回退「全部」。

**验收标准**
1. 夹具：mock 第一轮 `write(a.txt)`，第二轮 `edit(a.txt)` + `write(b.txt)`，另有外部修改 `c.txt`（git 未暂存）。
2. 打开文件变更页：`全部` 显示 a/b/c；`本会话` 显示 a/b；`上一轮` 仅显示 b（若第二轮只改 b）与 a（若第二轮改 a+b）——按夹具断言准确集合。
3. 无会话/新建任务视图：过滤项禁用。
4. 切换会话后筛选重置为「全部」；清空备份后过滤显示空态。
5. 过滤不影响暂存/提交操作（对过滤结果行操作正常）。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/changes-filter.test.cjs`：`pathsFromBackupEntries`（session/lastTurn、existed:false 计入、去重）、`filterGitChanges`（精确匹配、Windows 大小写、路径归一、空 paths）。
- 实机（隔离 OB_HOME + 2 轮 mock 工具调用 + 夹具 git 仓库）：验证 1–4；截图过滤栏与空态。

**风险**
- 依赖 R2 扩展记录的 `turn` 是否准确（`turn_start` 事件与 tool_call 顺序）；实测确认「上一轮」含义；若扩展未收到 turn 事件则 `turn` 全为 0，`上一轮` 退化为全部会话改动，需在实测中验证并修正。

---

### R14 MCP 工具级开关 + 工具数预警（P2）

**优先级** P2 · **依赖** R2（扩展安装器） · **涉及** 见 §1 表

**背景与目标**
在能力中心连接器上提供逐 MCP 工具开关（禁用后从模型工具列表隐藏并在调用时阻止），并统计已启用 MCP 工具数量，超阈值时预警。参考调研 §1.6、§3 P2「MCP 工具级开关 + 工具数预警」。

**WorkBuddy 对照**
工具管控页按优先级规则管控工具；MCP 工具预览（调研 §1.6）。

**OmpBuddy 现状与代码证据**
- 连接器仅服务器级启停：`mcp.json`（`<agentDir>/mcp.json`，`electron/capabilities.ts:283`）；`ompbuddy:capabilities:toggle`（`electron/main.ts:1751-1766`）；`testConnector` 返回工具列表 `tools: Array<{name,description}>`（`electron/capabilities.ts:118-123`；`electron/main.ts:1784-1791`）；`CapabilitiesView` 连接器详情有测试按钮（`src/components/CapabilitiesView.tsx:469,721,890-895`）。
- 能力元数据只有 `installedAt`/`updatedAt` 等，无工具缓存（`electron/capabilities.ts:168-200`）。

**omp 原生契约（已核实）**
- omp 的 MCP 开关只有服务器级：`mcp.allowedServers`（`mcp/settings.ts:27-30`）、`mcp.json` 的 `disabledServers`/`enabledServers` 与条目 `enabled`（`mcp/types.ts:45-53`、`mcp/config.ts:82-91`）；**没有**逐工具设置项（调研中「逐工具 .enabled」不成立，需由 OmpBuddy 侧扩展实现）。
- MCP 工具命名：`createMCPToolName(server, tool)` = `capMCPToolNameLength("mcp__" + sanitize(server) + "_" + sanitize(tool))`；`sanitizeMCPToolNamePart` 小写、非 `[a-z0-9_]` 折叠为 `_`、去首尾 `_`、空则 fallback；工具名去掉重复的 `<server>_` 前缀；超 64 字符时截断并追加 `_<Bun.hash(name).toString(36).slice(0,8)>`（`mcp/tool-names.ts:5-22`、`mcp/tool-bridge.ts:52-75,687-698`）。因此名称映射必须在 Bun 侧调用 omp 的 `createMCPToolName`，不在主进程复刻 `Bun.hash`。
- 扩展 API：`pi.getActiveTools()`（启用工具名）、`pi.getAllTools()`（工具 schema 与来源）、`await pi.setActiveTools(names)`（从 `session_start` 起可用；每个会话含子代理在 `session_start` 前已激活初始工具）（`docs/extensions.md:132-146`）；`before_agent_start` 事件存在（`docs/hooks.md:157`）；`tool_call` 可 `block`（`docs/hooks.md:152`）。
- `mcp.namespaceThreshold` 默认 12（单服务器工具超过阈值会合并为命名空间，影响上下文占用）：`mcp/settings.ts:93-103`。

**交互与界面设计**
- 能力中心 → 连接器 tab → 连接器详情面板新增「工具（N）」区块（`CapabilitiesView.tsx:874+` 详情区）：
  - 工具列表（来自缓存的 `tools`）：每行复选框 + 原始工具名 + description 截断；取消勾选 = 禁用（写入策略）；顶部「刷新工具列表」按钮（调既有 `api.testConnector(workspace, name)` 并把结果缓存到 meta）与「全部启用/全部禁用」。
  - 未缓存工具列表时显示「尚未获取工具列表」+「刷新工具列表」按钮。
  - 已禁用数量徽标：连接器行显示 `已禁用 k / N`。
  - 说明：「禁用的工具不会出现在模型工具列表中，也不会被调用；下一个回合生效。」
- 工具数预警：连接器 tab 顶部（列表上方）显示统计条 `已启用 MCP 工具 N 个`；当 N > 40（常量 `MCP_TOOL_WARN_THRESHOLD`）时变为警告样式并提示「已启用 MCP 工具 N 个，占用上下文较多；建议关闭不用的工具或服务器（omp 设置 → 工具 → MCP 命名空间阈值可合并过多工具）」；N 未知时显示「部分连接器尚未获取工具列表」。
- 策略变更后：若当前工作区内核在运行，提示「下一个回合生效」（扩展在 `before_agent_start` 读取文件 mtime 变化）。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/omp/extensions/ompbuddy-tool-policy.ts`（新，随 `ensureOmpBuddyExtensions` 安装到 `<agentDir>/extensions/`）：
  - 策略文件 `<PI_CONFIG_ROOT>/mcp-tool-policy.json`：`{ version: 1, disabled: string[] }`（**minted** 工具名列表）。
  - 每个会话维护 `removedBySession: Map<sessionId, Set<string>>`；`readPolicy()` 按 mtime 缓存。
  - `pi.on("session_start")` 与 `pi.on("before_agent_start")`：若策略变化或首次：`active = pi.getActiveTools()`、`allNames = pi.getAllTools().map(t => t.name)`；`toRemove = active.filter(n => disabled.has(n))`；`toRestore = [...removed].filter(n => !disabled.has(n) && allNames.includes(n))`；`next = active.filter(n => !toRemove.includes(n))`；若 `toRemove.length || toRestore.length` → `await pi.setActiveTools([...new Set([...next, ...toRestore])])` 并更新 `removed`（`toRemove` 加入、`toRestore` 移除）。
  - `pi.on("tool_call")`：若 `disabled.has(event.toolName)` 返回 `{ block: true, reason: "该 MCP 工具已在 OmpBuddy 中禁用" }`（兜底）。
  - 异常捕获不阻塞；`PI_CONFIG_ROOT` 缺失时 no-op。
- `electron/omp/mcp-tool-helper.ts`（新，Bun helper，仿 `settings-helper.ts` 模块加载方式）：请求 `{ action: "mint-names", server: string, tools: string[] }` → 动态加载 vendored `mcp/tool-bridge` 的 `createMCPToolName`，返回 `{ names: Record<tool, minted> }`（带 60s 超时与 `__OB_MCP_TOOL__` 标记行输出，仿 `electron/omp/settings.ts:74-140`）。
- `electron/mcp-tool-policy.ts`（新）：
  - `policyPath(ompRoot)` = `<ompRoot>/mcp-tool-policy.json`；`readPolicy`、`writePolicy`（原子写）；`normalizePolicy`（去重、非空字符串、≤ 500 项）。
  - `setConnectorDisabledTools(ompRoot, agentDir, paths, connector, disabledRawTools)`：调 helper 计算 minted 名（缓存于模块内 `Map<server, Map<raw, minted>>`），读取现有策略，移除该连接器旧的禁用项并加入新禁用项，写盘。
  - 纯函数：`filterActiveTools(active, all, disabled, removed)`（供单测）、`toolCountWarning(enabledCount, threshold)`。
- `electron/capabilities.ts`：
  - `ConnectorAsset` 增加 `toolCount?: number`、`disabledToolCount?: number`、`toolsUpdatedAt?: number`。
  - meta 的 connectors 条目增加 `tools?: Array<{ name: string; description: string }>`、`toolsUpdatedAt?: number`（`CapabilityMeta` 定义处 `:189-200` 与 normalize/persist 处同步，保留未知字段）；`testConnector` 成功后把 `result.tools` 写入 meta。
  - 新增 `readConnectorTools(deps, name)`（返回 meta 缓存）；`listCapabilities` 附带 `toolCount`。
- IPC：`ompbuddy:capabilities:tools (connector)` → `{ tools, updatedAt? }`；`ompbuddy:capabilities:tool-policy:get` → `{ disabled: string[] }`；`ompbuddy:capabilities:tool-policy:set (connector, disabledRawTools: string[])` → `{ disabled: string[] }`（`isMainSender` 校验）。
- preload/bridge：`connectorTools(connector)`、`getToolPolicy()`、`setToolPolicy(connector, disabledRawTools)`；types：`ConnectorToolInfo`、`McpToolPolicy`。
- `CapabilitiesView.tsx`：连接器详情加载工具列表与策略；复选框交互调用 `setToolPolicy`（传该连接器全部原始工具中未勾选的列表）；刷新工具列表调用 `testConnector` 后重新拉取 `connectorTools`；顶部统计条按 `snapshot.connectors` 的 `enabled && toolCount` 计算。

**设置与持久化**
- 策略持久化在 `<ompRoot>/mcp-tool-policy.json`（不写 `settings.json`）；工具缓存持久化在 `<userDataDir>/capabilities-meta.json` 的 connectors 条目（`electron/capabilities.ts` 的 meta 文件）；阈值常量为 40。

**范围与非目标**
不做参数级/按文件夹的 MCP 工具规则、不做工具调用审批策略（R15 覆盖 `tools.approval`）、不做按会话级工具开关、不做自动禁用。

**错误与边界**
- 连接器被禁用/删除：策略中残留的 minted 名无影响（`filter` 找不到即忽略）；删除连接器时可顺手清理策略项（可选）。
- 工具列表刷新失败（服务器未启动/认证）：保留旧缓存并显示错误 toast。
- helper 计算 minted 名失败：拒绝保存策略并提示错误（不写半成品）。
- 工具名超 64 字符/含数字：依赖 helper 调用 omp 原函数，结果与 omp 完全一致（单测用夹具验证与 omp 测试样例一致）。
- 策略文件损坏：`readPolicy` 回退空策略并在写入时覆盖（不崩溃）。
- 受限工作区：用户级扩展仍加载，工具策略照常生效；项目 MCP 已被 R1 忽略。
- 子代理：`session_start` 对子代理同样触发（`docs/extensions.md:132`），策略生效。
- 内核正在运行：策略在下一轮 `before_agent_start` 生效；已在执行中的工具不受影响。

**验收标准**
1. 夹具 stdio MCP 服务器（2 个工具 `echo`、`fail`）添加为连接器 → 刷新工具列表 → 详情显示 2 个工具与复选框，`capabilities-meta.json` 缓存工具列表，连接器行显示数量。
2. 取消勾选 `fail`：`<ompRoot>/mcp-tool-policy.json` 写入其 minted 名；发送提示（mock 模型请求工具列表或直接调用）：`get_state.dumpTools` 不含 `fail` 的 minted 名，`echo` 仍存在；若模型仍调用 `fail`，`tool_call` 被阻止并返回禁用原因。
3. 重新勾选 `fail`：下一轮 `dumpTools` 恢复包含该工具，可正常调用。
4. 已启用工具数超过 40（用夹具 meta 预置计数）时顶部显示警告样式与文案；≤40 显示普通统计。
5. 服务器离线时刷新失败保留旧缓存并提示；策略文件损坏时回退空策略不崩溃。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/mcp-tool-policy.test.cjs`：
  - `filterActiveTools`：首次禁用、重复执行幂等、重新启用恢复、`all` 中不存在不恢复、其他工具保持原状。
  - `normalizePolicy` / `policyPath`。
  - `toolCountWarning`（40/41/未知）。
  - `mintMcpToolName` 对照夹具（用与 omp 相同规则的固定样例：大小写、连字符、重复前缀、64 字符截断——截断哈希部分由 helper 实测覆盖，单测覆盖非截断部分；截断用例在实机与 helper 对照）。
- 实机（隔离 OB_HOME + 夹具 Node stdio MCP 服务器 + mock SSE）：
  1. 添加连接器（`capabilities:save` 或 UI 表单）→ 测试/刷新工具 → 断言缓存与 UI 数量。
  2. 禁用 `fail` → 发送提示，mock 记录工具列表不含该名；让 mock 强行调用 `fail` → 断言工具结果/错误为禁用原因。
  3. 启用恢复；预置超阈值 meta → 断言警告条；截图。

**风险**
- 扩展依赖 `before_agent_start` 时机与 `setActiveTools` 在子代理中的行为，需实测；若 `before_agent_start` 在工具列表构建之后触发，则退化为 `session_start` + 要求新开会话内核生效，并在 UI 提示「新会话生效」。
- helper 动态 import vendored `mcp/tool-bridge` 可能需要 tsconfig/模块解析（`settings-helper` 已有成功先例，需实测导入路径）。
- 工具名与 omp 严格一致是正确性关键，必须以 omp `createMCPToolName` 为准而非自行复刻。

---

### R15 安全中心简化版（P2）

**优先级** P2 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
只做 omp 已有能力的 GUI：审批模式（已有）、逐工具审批策略 `tools.approval`、受限文件夹 `tools.restrictedFolders`、已记住授权（`approval-cache.db`）的查看与清除。参考调研 §1.1、§3 P2「安全中心简化版」。

**WorkBuddy 对照**
`settings.securityCenter.*` 的「工具管控/审批/授权」部分（调研 §1.1）。

**OmpBuddy 现状与代码证据**
- 设置 → 工具与权限（`permissions`）已有 4 档审批模式卡片（`src/components/SettingsModal.tsx:598-618`），与 `OmpBuddySettings.approvalMode` 同步到 omp `tools.approvalMode`（`electron/main.ts:995-1009`；omp 设置面板同样可改，`electron/main.ts:1309-1317`）。
- omp 设置面板（`omp:interaction`）已能渲染 `tools.approval`（record 控件）与 `tools.restrictedFolders`（json 编辑器）（`OmpSettingsPanel.tsx:7-18` 与 helper 输出），但无专用 GUI、无已记住授权管理。

**omp 原生契约（已核实）**
- `tools.approval`：record，默认 `{}`，值 `'allow' | 'prompt' | 'deny'`，在所有审批模式下生效（`packages/coding-agent/src/tools/settings.ts:432-445`）。
- `tools.approvalMode`：枚举 `always-ask | always-ask-cached | write | yolo`，默认 `yolo`（`tools/settings.ts:451-487`）。
- `tools.restrictedFolders`：字符串数组，默认 `[]`，该目录及其子路径的每次读写/搜索/命令都必须显式批准（`tools/settings.ts:523-538`）。
- 授权缓存文件 `<agentDir>/approval-cache.db`（bun:sqlite，表 `grants(key TEXT PRIMARY KEY, tool TEXT NOT NULL, approved_at TEXT NOT NULL)`；key = `${capability}\0${subject}`；`record`/`present`/`clear` 每次操作开关连接；会话级授权在内存）（`tools/approval-cache.ts:8,20-22,33-86,141-156`）。

**交互与界面设计**
- 在设置 → 工具与权限（`permissions`）审批模式卡片下方新增 `SecurityCenterPanel`（新组件，按小节分块）：
  1. **逐工具审批策略**（`tools.approval`）：表格行 = 常用工具（`read`、`write`、`edit`、`ast_edit`、`bash`、`web_search`、`task`、`browser`、`fetch`、`todo`）∪ 现有记录中的其他键（只读展示这些未知键并允许编辑）；每行下拉：`默认`（删除该键）/ `允许 allow` / `询问 prompt` / `禁止 deny`。底部「保存」调用 `onSaveOmp([{ key: "tools.approval", value: nextRecord }])`；未改动时禁用；保存后提示「已保存；下一个工具调用生效」。
  2. **受限文件夹**（`tools.restrictedFolders`）：列表（路径 + 删除按钮）+「添加文件夹…」（主进程 `dialog.showOpenDialog` 选目录，新增 IPC `ompbuddy:files:pick-directory`）+「保存」调用 `onSaveOmp([{ key: "tools.restrictedFolders", value: paths }])`；空列表 = 重置（`reset` 或 `[]`）。说明「这些文件夹内的每次读/写/命令都需要显式批准，不受审批模式与已记住授权影响」。
  3. **已记住的授权**：列表（工具名 + 目标路径/键 + 批准时间，来自 `approval-cache.db`）；空态「暂无已记住的授权」；按钮「清除全部已记住的授权」（确认）→ IPC；说明「清除后跨会话授权立即失效；当前会话内核内存中的授权在重启会话后失效」；「刷新」按钮。
- 说明条：「文件/命令/网络优先级规则、沙箱、敏感词脱敏、审计日志、AI 审批不在 OmpBuddy 范围；如需更多 omp 原生设置，可到『omp 设置 → 交互』」。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/omp/approval-helper.ts`（新，Bun helper，仿 `electron/omp/autoresearch-helper.ts` 使用 `bun:sqlite`）：
  - `{ action: "list", agentDir }`：`approval-cache.db` 不存在 → `{ grants: [] }`；存在 → `SELECT key, tool, approved_at FROM grants ORDER BY approved_at DESC`（只读打开，失败返回 `{ grants: [], error }`）。
  - `{ action: "clear", agentDir }`：文件不存在 → `{ cleared: 0 }`；存在 → `DELETE FROM grants` 并返回 `changes` 数（或删除文件）。
- `electron/main.ts`（或 `electron/security.ts`）：
  - IPC `ompbuddy:security:grants:list` → `{ grants: GrantRow[] }`；`ompbuddy:security:grants:clear` → `{ cleared: number }`；`ompbuddy:files:pick-directory` → `{ canceled, folder? }`（`dialog.showOpenDialog`，与 `workspaces:pick` 类似但不改设置，`electron/main.ts:1587-1599` 可参考）。
- 纯逻辑 `src/lib/securityCenter.ts`：`TOOL_POLICY_OPTIONS`、`mergeToolApproval(record, tool, policy)`（`"default"` 删除键，保留其他未知键）、`normalizeRestrictedFolders(paths)`、`parseGrantRows(rows)` → `{ tool, subject, approvedAt, key }`（`key` 按 `\0` 拆分，替换为 ` · ` 展示）、`policyLabel(policy)`。
- preload/bridge：`listApprovalGrants()`、`clearApprovalGrants()`、`pickDirectory()`；types：`ApprovalGrant`、`ToolPolicy`。
- `SettingsModal.tsx`：`permissions` 分区在现有审批卡片后渲染 `SecurityCenterPanel`（props：`ompSnapshot`、`onSaveOmp`、`onToast`、`onRefreshSnapshot`）；`tools.approval` 与 `tools.restrictedFolders` 的值从 `ompSnapshot.entries` 读取（`id` 匹配）。清理授权时若 `approval-cache.db` 存在但尚未建 `grants` 表（`no such table`），按 0 条授权成功处理，不报错。

**设置与持久化**
全部持久化在 omp `config.yml`（经 settings helper）；授权在 `<agentDir>/approval-cache.db`。不新增 `OmpBuddySettings` 字段。

**范围与非目标**
不搬沙箱、文件/命令/网络优先级规则、敏感词脱敏、删除保护/回收站、审计日志、AI 审批、运行环境选择；不改变 `approvalMode` 卡片逻辑。

**错误与边界**
- `approval-cache.db` 不存在：列表空态；清除返回 0。
- db 被内核占用（Windows 锁）：helper 打开失败返回错误，UI 显示错误并提供「重试」；不清空。
- `tools.approval` 保存校验失败（helper 校验）：toast 原句，快照刷新保持原值。
- 受限文件夹路径非绝对/空：前端校验并阻止保存；主进程 `validateSettingsInputDetailed` 不涉及（写 omp 设置由 helper 校验）。
- 内核运行中修改策略：下一个工具调用生效（omp 读设置实时）；清除授权对会话内存在内存的授权无效，需提示。
- 未登录/无权限目录：picker 取消返回 `{ canceled: true }`。

**验收标准**
1. 设置 → 工具与权限：审批模式卡片保持现状；新增「逐工具审批策略」显示常用工具；把 `bash` 设为「禁止」保存 → `config.yml` 出现 `tools.approval.bash: deny`（保留其他已有键）；mock 触发 bash 调用被拒绝。
2. 把 `read` 设为「允许」再改回「默认」→ 该键从 `tools.approval` 删除，未知键保留。
3. 「受限文件夹」添加一个目录并保存 → `config.yml` 的 `tools.restrictedFolders` 含该路径；在该目录内触发写入时出现审批请求（`write` 模式下也询问）；删除并保存后恢复。
4. 先通过审批流程产生一条已记住授权（`always-ask-cached` 模式，mock 写入夹具文件并选择记住）→ 列表显示该授权（工具 + 路径 + 时间）→ 「清除全部」确认后列表为空、`approval-cache.db` 的 `grants` 表为空；说明提示内核内存授权需重启会话。
5. `approval-cache.db` 缺失时列表空态、清除不报错。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/security-center.test.cjs`：`mergeToolApproval`（设置/清除/保留未知键/非法值拒绝）、`normalizeRestrictedFolders`（去重/去空/保留顺序）、`parseGrantRows`（含 `\0` key、缺字段容错）、`policyLabel`。
- 实机（隔离 OB_HOME + mock SSE 脚本化 bash/write 调用 + `approvalMode: always-ask-cached`）：
  1. 逐工具策略保存/清除/拒绝路径。
  2. 受限文件夹添加/移除/审批触发。
  3. 产生授权 → 列表 → 清除 → 断言 db 与 UI；截图三块面板。

**风险**
- 授权 key 的 `capability` 前缀取值（`ToolTier`）未在源码中逐一核对；展示时以 `tool` 列与 `subject` 为主，`capability` 原样保留在 key 中不翻译。
- 会话内内存授权无法从主进程清除：已在 UI 说明，避免用户误以为立即失效。

---

### R16 Git URL 克隆新建任务（P2）

**优先级** P2 · **依赖** R1（新工作区授信弹窗，可选） · **涉及** 见 §1 表

**背景与目标**
在新建任务页直接输入 Git URL 克隆仓库到工作区根目录并加入工作区列表，省去手动 `git clone` 再添加。参考调研 §1.3、§3 P2「Git URL 克隆新建任务」。

**WorkBuddy 对照**
`taskStarter.*`：从 GitHub/工蜂/CNB 仓库创建任务（含授权仓库列表）（调研 §1.3）。

**OmpBuddy 现状与代码证据**
- 工作区只能通过选择本地文件夹或创建分组目录加入：`ompbuddy:workspaces:pick/add/create`（`electron/main.ts:1587-1656`）；`workspaceRoot` 为 `<home>/OmpBuddy[-debug]/workspaces`（`electron/paths.ts:79-80`）。
- Git 封装 `runGit`（`electron/git.ts:122-146`，`GIT_TERMINAL_PROMPT=0`，超时/错误映射）与 `GitNotFoundError`（`:102` 附近）。
- 新建任务页工作区选择：`src/components/NewTaskView.tsx:86-130`（props 含 `onSelectWorkspace`）、`:724-780`（工作区下拉区域）。

**omp 原生契约**
不涉及 omp。

**交互与界面设计**
- `NewTaskView` 工作区下拉列表底部新增项「从 Git URL 克隆…」→ 打开 `CloneRepoDialog`（模态）：
  - 输入框 `aria-label="Git 仓库地址"`，placeholder `https://github.com/org/repo.git 或 git@host:org/repo.git`；说明「支持 https / ssh / git@ / file://；使用系统 Git 凭据与 SSH 代理」。
  - 目标位置说明：「克隆到 <workspaceRoot>/<仓库名> 并加入工作区列表」。
  - 按钮「克隆」/「取消」；克隆中 spinner + 禁用 + 文案「正在克隆…（大仓库可能需要几分钟）」。
  - 错误内联显示（不关闭对话框）：URL 非法、目标已存在、Git 未安装、认证失败/网络错误（截取 stderr 最后 ≤ 400 字符）。
  - 成功：关闭对话框，更新 `settings`，`onSelectWorkspace(folder)` 选中新工作区，toast「已克隆并添加工作区」；若 R1 已实现，弹出信任选择对话框（默认受限）。
- 不提供取消克隆（非目标，超时 10 分钟自动终止）。

**数据流 / 类型 / IPC / preload / bridge**
- `src/lib/gitClone.ts`（纯逻辑，渲染层与主进程共用规则，主进程另有校验副本）：
  - `parseCloneUrl(raw): { ok: true; url: string } | { ok: false; reason }`：trim 后长度 ≤ 2048；不允许控制字符/换行/空白；允许 `https://`、`http://`、`ssh://`、`git://`、`file://` 且 host/path 非空；允许 scp 形式 `git@host:path`（`/^[A-Za-z0-9._-]+@[A-Za-z0-9._-]+:[^\s]+$/`）；拒绝以 `-` 开头（防 git 选项注入）、拒绝 `ext::`/其它 scheme。
  - `repoNameFromUrl(url): string | null`：取最后一段路径去尾部 `/` 与 `.git`；清洗 `[^A-Za-z0-9._-]` → `-`；去首尾 `.`/`-`；空或 `.`/`..` 或 Windows 保留名 → `null`（由调用方提示「无法从地址推断仓库名」）。
  - `cloneDestination(baseDir, name)`：`path.resolve(baseDir, name)` 必须在 `baseDir` 内（防 `..`）。
- `electron/git.ts` 新增 `cloneGitRepo(url, baseDir, name, timeoutMs = 600_000)`：`mkdir -p baseDir`；目标存在 → 抛「目标目录已存在」；`runGit(baseDir, ["clone", "--progress", "--", url, target], timeout)`（`runGit` 已设 `GIT_TERMINAL_PROMPT=0`）；失败时若 target 是本次创建的（调用前不存在）→ `fs.rmSync(target, { recursive: true, force: true })` 后重新抛出（错误信息取 stderr 末尾）。返回 `{ folder: target }`。
- IPC `ompbuddy:workspaces:clone (url)`（`isMainSender` 校验）：校验 URL（复用同一规则，主进程侧独立实现 `parseCloneUrl` 于 `electron/git-clone.ts` 或 `electron/git.ts`，单测覆盖两处一致行为）；计算 name/target；`cloneGitRepo`；成功后把 `folder` 加入 `settings.workspaces`（与 `workspaces:add` 相同逻辑，`electron/main.ts:1601-1620`）并返回 `{ settings, folder }`。
- preload/bridge：`cloneWorkspace(url)`；types：`CloneWorkspaceResult`。
- `App.tsx`：`handleCloneWorkspace(url)` 调 IPC → 更新 `settings`/`settingsRef` → 触发 R1 信任弹窗（若已实现）→ 返回 `folder`；`NewTaskView` 通过新 prop `onCloneWorkspace` 调用并在成功后 `onSelectWorkspace(folder)`。
- `NewTaskView.tsx`：下拉项与 `CloneRepoDialog` 状态（`cloneOpen`、`cloneBusy`、`cloneError`）。

**设置与持久化**
克隆后的工作区写入既有 `settings.workspaces`（`settings.json`）；不新增字段。

**范围与非目标**
不做仓库/分支选择、不做浅克隆/子模块选项、不做私有仓库 OAuth 登录 UI（依赖系统 Git 凭据/SSH）、不做克隆进度百分比、不做取消、不做云端仓库列表（GitHub/工蜂/CNB 授权）。

**错误与边界**
- URL 非法/选项注入（以 `-` 开头、含换行、`ext::`）：主进程拒绝并返回中文原因；不启动 git。
- 目标目录已存在：拒绝并提示；不覆盖。
- 未安装 Git：`runGit` 抛「未检测到 Git，请先安装 Git 并加入 PATH」（`electron/git.ts:134`）。
- 认证失败/网络错误/超时：清理半成品目录，返回 stderr 摘要（≤400 字符），对话框保持打开可重试。
- 克隆期间用户关闭对话框/切换页面：请求仍在主进程进行；完成后返回结果，App 仍更新工作区并 toast（若对话框已关则只 toast）。
- 重复点击：`cloneBusy` 防抖；主进程可串行化（模块级队列）避免并发克隆同名。
- 路径越界：`cloneDestination` 校验在 `workspaceRoot` 内。
- 工作区根目录不可写：返回明确错误。

**验收标准**
1. 新建任务页工作区下拉出现「从 Git URL 克隆…」；打开对话框输入合法 `file://` 本地裸仓库地址 → 克隆成功：`<workspaceRoot>/<name>` 存在且含提交文件，`settings.json` 的 `workspaces` 含该目录，新建任务页选中该工作区，toast 提示。
2. 输入非法地址（空、`-oops`、`ext::sh -c`、含换行）→ 内联错误，不执行 git。
3. 目标目录已存在 → 内联错误「目标目录已存在」，原目录不被修改。
4. 克隆失败（不存在的仓库地址）→ 半成品目录被清理，内联显示 stderr 摘要，可重试。
5. 成功后（若 R1 已实现）弹出工作区信任选择，默认受限。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/git-clone.test.cjs`：`parseCloneUrl`（合法 https/ssh/git@/file、非法空/`-` 开头/换行/`ext::`/超长）、`repoNameFromUrl`（`.git` 后缀、尾部斜杠、scp 形式、非法字符清洗、保留名/空返回 null）、`cloneDestination`（越界拒绝）。
- 实机（隔离 OB_HOME + 本地夹具裸仓库，通过 `git init --bare` + 一次提交生成）：
  1. UI 克隆 `file:///.../fixture.git` → 断言目录、文件、settings、选中工作区、信任弹窗。
  2. 非法地址/目标已存在/不存在仓库三条错误路径；截图对话框与错误态。

**风险**
- 私有仓库认证依赖系统 Git 凭据，失败信息可能含敏感 URL：展示前去除 URL 中的 userinfo（`user:pass@`）。
- `file://` 仅用于本地实测与本地仓库，安全性可接受（只读克隆）；若安全评审要求，可在打包版禁用 `file://` 并在实测用本地 HTTP git 服务。

---

### R17 闲置能力清理（P2）

**优先级** P2 · **依赖** R14（可选，工具使用记录） · **涉及** 见 §1 表

**背景与目标**
按「最近使用时间」识别长期未用的已启用能力（技能/连接器/专家），提供批量停用，减少上下文与工具数量。参考调研 §3 P2「闲置能力清理」。

**WorkBuddy 对照**
`idleCapability.*`：按上次使用时间批量停用不用的 skill/MCP/agent（调研 §3 P2）。

**OmpBuddy 现状与代码证据**
- 能力元数据只有 `installedAt`/`updatedAt` 等（`electron/capabilities.ts:168-200`；`CapabilityDirs` `:46-54`）；无使用时间记录。
- 能力启停：`ompbuddy:capabilities:toggle`（`electron/main.ts:1751-1766`）；`CapabilitiesView` 列表与操作（`src/components/CapabilitiesView.tsx`）。
- 内核帧处理在主进程：`kernel.on("frame")`（`electron/main.ts:787-800`），帧含 `tool_execution_start { toolName, ... }`（`modes/rpc/wire/events.ts:53-75`）；渲染层发送 prompt 经 `ompbuddy:kernel:command`（`electron/main.ts:1907-1916`）。
- 技能调用语法：`/skill:<name>`（`docs/skills.md:169-173`）与 `skill://<name>`（`docs/skills.md:6-7`）；MCP 工具名 `mcp__<server>_<tool>`（`mcp/tool-bridge.ts:647-650`），服务器段清洗规则见 `mcp/tool-names.ts:5-22`。

**omp 原生契约**
- `tool_execution_start` 帧带 `toolName`（`modes/rpc/wire/events.ts:53-56`）；无「能力使用统计」原生能力，使用记录为 OmpBuddy 侧派生。

**交互与界面设计**
- 能力中心顶部工具栏（技能/专家/连接器三个 tab 共用）新增按钮「闲置清理」→ `IdleCapabilityDialog`（模态）：
  - 顶部：闲置阈值分段按钮 `7 天 / 30 天（默认）/ 90 天`；说明「最近使用时间来自 OmpBuddy 记录：技能按 `/skill:` 调用，连接器按 MCP 工具调用；从未记录的以安装时间为准」。
  - 列表（按闲置时长降序）：复选框（默认全选）、名称、类型（技能/连接器/专家）、状态（`最近使用：<日期>` / `安装后未使用：<日期>`）、闲置天数。
  - 底部：`停用选中的 N 项`（确认「将停用 N 项能力，可随时在能力中心重新启用。继续？」）/ `取消`；执行中禁用并显示进度；逐项调用 `toggleCapability({kind, name, enabled:false})`，汇总结果 toast「已停用 N 项，失败 M 项」。
  - 空态：「没有闲置超过 N 天的已启用能力」。
- 能力中心列表行可显示最近使用时间 tooltip（可选，不作为验收项）。

**数据流 / 类型 / IPC / preload / bridge**
- `electron/capability-usage.ts`（新）：
  - 文件 `<userDataDir>/capability-usage.json`：`{ version: 1, usage: Record<string, number> }`，key 为 `skill:<name>` / `connector:<name>` / `expert:<name>`；内存缓存 + 1s 防抖落盘（`writeFileAtomicSync` 沿用 `electron/store.ts` 的工具函数）；`before-quit` 立即 flush。
  - 纯函数：`sanitizeMcpServerName(server)`（对齐 `mcp/tool-names.ts:5-13` 的 keepDigits 版本：小写、`[^a-z0-9_]`→`_`、压缩 `_`、去首尾 `_`，空回退 `server`）；`recordUsageFromFrame(frame, connectors, now)`：`frame.type === "tool_execution_start"` 且 `toolName` 以 `mcp__` 开头 → 对每个连接器计算 `mcp__${sanitize(server)}_` 前缀（最长前缀优先）→ 命中则 `usage["connector:"+name] = now`，返回是否更新；`extractSkillMentions(text)`：匹配 `/skill:([A-Za-z0-9_./-]+)`（取首段/全名精确匹配技能名，支持命名空间 `ns/name`）与 `skill://([^/\s]+)`；`recordUsageFromPrompt(text, skills, now)`。
  - `recordFrameUsage(frame)` 在主进程 kernel `frame` 监听中调用（仅在 `tool_execution_start` 时，低开销）；`recordPromptUsage(message)` 在 `ompbuddy:kernel:command` 处理 `command.type === "prompt"` 且 `typeof command.message === "string"` 时调用（需技能名列表：用 `listCapabilities` 缓存或延迟匹配，匹配后仅当名称存在才写）。
- `src/lib/capabilityIdle.ts`（纯逻辑）：`IDLE_DAY_OPTIONS = [7, 30, 90]`；`classifyIdle(capabilities, usage, nowMs, idleDays)` → `IdleCapability[]`（仅 `enabled` 的 skill/connector/expert；`lastUsedAt = usage[key] ?? installedAt ?? updatedAt ?? 0`；`idle = nowMs - lastUsedAt >= idleDays*86400000`；`neverUsed = !(key in usage)`；按 `idleDays` 降序；`formatIdleDays(lastUsedAt, nowMs)`）。
- IPC：`ompbuddy:capabilities:usage` → `{ usage }`（`isMainSender` 校验）。
- preload/bridge：`capabilityUsage()`；types：`CapabilityUsageMap`、`IdleCapability`。
- `CapabilitiesView.tsx`：工具栏按钮与 `IdleCapabilityDialog`；对话框数据来自 `snapshot` + `api.capabilityUsage()`；停用复用现有 `toggleCapability` 调用与 `applyMutation` 刷新（`CapabilitiesView.tsx:299-306` 附近）。

**设置与持久化**
- 使用记录在 `<userDataDir>/capability-usage.json`；闲置阈值不持久化（默认 30 天）；不新增 `settings.json` 字段。

**范围与非目标**
不做自动停用、不做按使用频率排序、不做专家使用精确统计（专家回退安装时间；技能与连接器按上述规则）、不做能力重新启用提醒。

**错误与边界**
- 使用文件损坏/缺失：视为空记录（全部回退 `installedAt`）；写入失败仅 `console.warn`。
- 能力无 `installedAt` 且无使用记录：`lastUsedAt = 0` → 视为最久闲置（列表置顶并显示「未知」），仍可勾选停用。
- 已停用能力：不进入列表。
- 停用单项失败（文件占用/权限）：汇总错误并继续其余项；刷新快照。
- 停用连接器/技能后当前内核需要重载才生效：沿用现有 `toggleCapability` 的 reload/restart 行为（`applyMutation`），不额外处理。
- 会话中 MCP 工具名超 64 字符被哈希截断：前缀匹配仍能命中（前缀在截断保留段内，除非服务器名极长导致前缀被截断——按最长前缀匹配，匹配不到则该次不计入，可接受）。
- 子代理/自动化运行中的工具调用：主进程 frame 监听同样记录（自动化内核 `buildKernel` 共享）。

**验收标准**
1. 夹具：技能 `old-skill`（安装于 40 天前，未使用）、技能 `new-skill`（安装于 40 天前，但本次会话通过 `/skill:new-skill hi` 使用）、连接器 `demo`（2 工具，40 天前安装，本次会话 mock 调用其工具一次）、连接器 `unused`（40 天前安装，未使用）、已停用技能 `off-skill`。
2. 打开「闲置清理」（30 天）：列表包含 `old-skill`、`unused`（`安装后未使用`），不包含 `new-skill`/`demo`（最近使用为今天）/`off-skill`；`capability-usage.json` 含 `skill:new-skill` 与 `connector:demo` 时间戳。
3. 切换阈值 7/90 天：列表按阈值变化（90 天时列表为空态，因所有安装均为 40 天前且已用项为今天）。
4. 勾选 `old-skill` 与 `unused` 并停用 → 确认后 `capabilities:toggle` 生效（快照中 `enabled=false` / mcp.json 更新），toast 汇总；刷新后能力中心显示已停用。
5. 使用记录文件损坏时对话框仍可用（回退安装时间）；无权限写文件不影响主流程。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/capability-idle.test.cjs`：
  - `sanitizeMcpServerName`（大小写/连字符/数字/空）。
  - `recordUsageFromFrame`（`mcp__` 前缀匹配、最长前缀、非工具帧忽略、未匹配不写）。
  - `extractSkillMentions`（`/skill:name`、`skill://name`、命名空间、无匹配）。
  - `classifyIdle`（阈值边界、未使用标记、已停用排除、`lastUsedAt` 回退、排序）。
  - `formatIdleDays`。
- 实机（隔离 OB_HOME + 夹具 meta 与夹具 MCP 服务器 + mock SSE）：
  1. 预置 5 项能力与旧 `installedAt`；发送 `/skill:new-skill hi` 与调用 `demo` 工具；断言 usage 文件。
  2. 打开对话框断言列表与阈值切换；停用两项并断言快照；截图。

**风险**
- 技能是否被调用只能从 `/skill:` 文本与 `skill://` 读取识别；模型通过 `read skill://` 的调用未被记录（可接受，记为「使用记录为近似」）。
- 主进程 frame 监听对每个工具调用做一次前缀匹配，连接器数量少，开销可忽略。

---

### R18 参照 Skill / 专家创建提示（P2）

**优先级** P2 · **依赖** 无 · **涉及** 见 §1 表

**背景与目标**
在能力中心「新建技能 / 新建专家」旁提供「用 AI 创建」示例提示词模板，复制或在新任务中输入，让用户借助 agent 按 omp 规范创建技能/专家，而不是在应用内再调一次模型。参考调研 §1.6、§3 P2「AI 创建技能/专家提示」。

**WorkBuddy 对照**
`skills.*` 本地安装/AI 创建（提示词模板）；`expertCenter.*` 创建专家（调研 §1.6）。

**OmpBuddy 现状与代码证据**
- 能力中心有「新建技能 / 新建专家」按钮（`src/components/CapabilitiesView.tsx:780-800`）与创建/保存对话框（`CapabilitiesView.tsx:363-366,456-459`）；技能目录 `<agentDir>/skills`、专家目录 `<agentDir>/agents`、`<agentDir>/experts`（`electron/capabilities.ts:46-54,275-286`）；技能/专家校验要求 `name`/`description`（`electron/capabilities.ts:491-512`）。
- 新建任务输入框 `newTaskInput` 与 `startNewTask`：`src/App.tsx:371,1626,4068`。

**omp 原生契约（已核实）**
- 技能目录结构：`<skills-root>/<skill-name>/SKILL.md`（`docs/skills.md:27-29`）；技能元数据含 `name`、`description`（`docs/skills.md:13-21`）；可用 `/skill:<name>` 触发（`docs/skills.md:169-173`）。
- 专家/子代理定义由能力中心现有 `validate-agent` 校验（`electron/capabilities.ts:16,505-512`），要求 `name`/`description`（与技能同规则）。

**交互与界面设计**
- 能力中心技能 tab 与专家 tab 工具栏在「新建技能/新建专家」旁新增「用 AI 创建」按钮（`Sparkles` 图标）→ `CapabilityTemplateDialog`（模态）：
  - 顶部说明：「选择示例模板，把提示词发送给任意任务，由 agent 按 omp 规范创建并保存到你的能力目录。」
  - 模板卡片列表（技能 3 个、专家 2 个，按当前 tab 显示）：标题 + 一行说明 + 「查看提示词」展开只读 `<pre>`（含目标目录绝对路径与 frontmatter 要求）。
  - 卡片操作：「复制提示词」（写剪贴板 + toast「已复制」）、「在新任务中使用」（调用 App 回调把提示词填入新建任务输入框并切到新建任务视图）。
  - 关闭按钮；不调用模型、不直接写文件。
- 模板（`src/lib/capabilityTemplates.ts`，`buildPrompt({ agentDir, workspace })` 生成，替换占位符）：
  - 技能模板：`code-review`「代码评审清单」、`commit-style`「提交信息规范」、`release-notes`「发布说明生成」——提示词明确要求：在 `<agentDir>/skills/<slug>/SKILL.md` 创建技能，YAML frontmatter 含 `name` 与 `description`，正文为可执行的步骤与检查清单，创建后确认文件路径。
  - 专家模板：`test-engineer`「测试工程师」、`docs-writer`「文档工程师」——提示词要求：在 `<agentDir>/agents/<slug>.md` 创建专家定义，frontmatter 含 `name` 与 `description`，说明专长、工作流程与输出约定，并确认文件路径。
  - 每个模板 `{ id, kind: "skill" | "expert", title, description, buildPrompt(ctx) }`。

**数据流 / 类型 / IPC / preload / bridge**
- 纯逻辑 `src/lib/capabilityTemplates.ts`：`SKILL_TEMPLATES`、`EXPERT_TEMPLATES`、`templatesFor(kind)`、`buildPrompt(template, { agentDir, workspace })`。
- 渲染层需要 `agentDir`：`CapabilitiesView` 已从 `snapshot.dirs` 拿到 `CapabilityDirs`（`electron/capabilities.ts:46-54`，`CapabilitySnapshot.dirs` `:109-116`）→ 直接传 `snapshot.dirs.agentDir`、`snapshot.dirs.skillsDir`/`agentsDir` 给模板（优先用 `skillsDir`/`agentsDir`）。
- `App.tsx`：新增回调 `startTaskWithPrompt(text)`：若当前不在新建任务视图则 `startNewTask(activeWorkspaceRef.current || settingsRef.current?.defaultWorkspace || "")`，然后 `setNewTaskInput(text)` 并 `setView("chat")`（沿用 `handleInsertCommand` 的新建任务分支写法，`src/App.tsx:4057-4068`）。
- `CapabilitiesView.tsx`：props 增加 `onStartTaskWithPrompt?: (text: string) => void`；工具栏按钮与对话框；「复制提示词」用 `api.writeClipboard`（已有）。
- 无新 IPC / preload / bridge；types：`CapabilityTemplateKind`、`CapabilityTemplate`。

**设置与持久化**
无。

**范围与非目标**
不做应用内 AI 生成（不额外调用模型）、不做模板市场/自定义模板管理、不做自动执行创建（仅复制/填入输入框）、不做专家团模板。

**错误与边界**
- 剪贴板写入失败：toast 错误；提示词仍展示可手动复制。
- `onStartTaskWithPrompt` 不可用（未传）：隐藏「在新任务中使用」按钮。
- `snapshot.dirs` 为空/加载失败：禁用「用 AI 创建」并 title 说明。
- 路径含空格/中文：提示词中用反引号包裹绝对路径，原样输出。
- 受限工作区：模板仅指向用户级 `agentDir` 路径，不受项目信任影响。

**验收标准**
1. 能力中心 → 技能：出现「用 AI 创建」；打开对话框列出 3 个技能模板；展开提示词包含 `<agentDir>/skills/<slug>/SKILL.md` 与 `name`、`description` 字段要求。
2. 点击「复制提示词」：剪贴板内容与展示一致，toast「已复制」。
3. 点击「在新任务中使用」：切到新建任务视图，输入框预填该提示词。
4. 专家 tab 列出 2 个专家模板，提示词指向 `<agentDir>/agents/<slug>.md`；「新建专家/新建技能」原流程不回归。
5. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过。

**测试计划**
- 单测 `tests/capability-templates.test.cjs`：模板 id 唯一、每个模板 `title`/`description` 非空、`buildPrompt` 包含对应目录绝对路径与 `name`/`description` 关键字、无未替换占位符（`{{`/`undefined`）、`templatesFor("skill")`/`("expert")` 数量正确。
- 实机（隔离 OB_HOME）：打开能力中心 → 技能/专家 tab → 对话框、复制（读剪贴板）、在新任务中使用（断言输入框与视图）；截图。

**风险**
- 模板提示词描述的创建位置必须与 omp 发现路径一致（`<agentDir>/skills`、`<agentDir>/agents`）；若 omp 专家路径不同，以 `CapabilityDirs.agentsDir`/`expertsDir` 为准生成，实测通过 agent 创建后能在能力中心看到。

---

## 4. 跨轮共享基础设施与风险

### 4.1 共享基础设施

1. **omp 扩展安装器**（R2 引入，R14 复用）：`electron/omp/extensions.ts` 的 `ensureOmpBuddyExtensions(agentDir)` 在 `app.whenReady` 与 `buildKernel` 前把 `electron/omp/extensions/*.ts` 写入 `<agentDir>/extensions/`（内容带 `// ob-ext-version: N`，仅变化时写）。扩展由 omp 自动发现（`docs/extension-loading.md:34-40`），在受限与正常工作区都加载（`README.md:627`），子代理同样加载（`docs/extensions.md:75,132`）。扩展运行在 kernel 的 Bun 进程内，通过 `PI_CONFIG_ROOT` 找到 `<ompRoot>` 下的策略/备份配置；无 `PI_CONFIG_ROOT` 时 no-op。
2. **Bun helper 运行器**（既有模式）：`electron/omp/settings.ts:74-140` 的 `runHelper` 模式（`bun helper.js cli` + 标记行 JSON 输出 + 超时杀进程树）复用于新增的 `approval-helper.ts`（R15）与 `mcp-tool-helper.ts`（R14）；helper 与 `settings-helper.js` 一同由构建打包到 `out/<variant>/electron/omp/`（需在构建配置中确认自动包含，仿现有 helper）。
3. **设置字段扩展点**：`electron/store.ts` 的 `OmpBuddySettings` / `normalizeSettings` / `validateSettingsInputDetailed` 与 `src/types.ts` 的 `Settings`。新增字段汇总：

   | 字段 | 类型 | 默认 | 轮次 |
   |---|---|---|---|
   | `workspaceTrust` | `Record<string, "trusted" \| "restricted">` | `{}`（缺省 trusted） | R1 |
   | `backup` | `{ maxFileBytes?: number; maxSessionBytes?: number; excludes?: string[] }` | 2 MiB / 50 MiB / 默认排除表 | R2 |
   | `runningSendMode` | `"follow_up" \| "steer"` | `"follow_up"` | R7 |
   | `fontSize` | `1..6` | `2` | R9 |
   | `compactMode` | `boolean` | `false` | R9 |
   | `closeBehavior` | `"quit" \| "tray"` | `"quit"` | R10 |
   | `autoLaunch` | `boolean` | `false` | R10 |
   | `preventSleepWhileRunning` | `boolean` | `false` | R10 |
   | `notifications` | `{ enabled?: boolean }` | `{ enabled: true }` | R10 |
   | `shortcuts` | `Record<string, string>` | `{}`（缺省用默认表） | R11 |

4. **IPC 新增汇总**：`workspaces:set-trust`（R1）、`backups:list/read/restore/clear/stats`（R2）、`sessions:set-archived`（R3）、`fs:write/fs:rename`（R4）、`personalization:get/write-file/reset-file`（R6）、`fs:media-url`（R8）、`desktop:status` + `tray:new-task` 事件（R10）、`shortcuts:status`（R11）、`storage:usage/clear`（R12）、`backups:paths`（R13）、`capabilities:tools/tool-policy:get/tool-policy:set`（R14）、`security:grants:list/clear` + `files:pick-directory`（R15）、`workspaces:clone`（R16）、`capabilities:usage`（R17）。每个新 IPC 均需 `isMainSender` 校验与参数白名单（路径、会话 id、枚举值）。
5. **进度与文档**：每轮完成后更新 `docs/feat-plan.md` §2/§6（追加 `R1..R18` 行）；本文件只作为需求基线，实施偏差记录到对应轮的「审核修订」或追加备注，不改写已通过条目。

### 4.2 跨轮风险

- **omp 版本假设**：所有契约基于 vendored 19.8.16；若升级 omp，需重新核对 `project-trust.ts`、`tool_call` 事件、`navigate_tree`/`get_branch_messages`、`personality`/`PERSONALITY.md`、`mcp` 工具命名、`approval-cache` 与扩展 API。
- **不修改 vendor**：本 PRD 全部能力走 omp 原生标志/RPC/设置/扩展；若某轮发现必须改 vendor，先记录到 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md` 并回到 PRD 评审。
- **扩展的静默失败**：扩展异常不会阻塞工具（R2/R14 均捕获），但功能会静默退化；实测必须检查 kernel.log 与产物文件，不能只看 UI。
- **Windows 平台差异**：路径大小写（`workspacePathKey`）、文件锁（`approval-cache.db`、日志占用）、`fs.renameSync` 覆盖语义、Windows 保留文件名、开发模式自启项，都需在 Windows 实机实测确认。
- **原生对话框/全局热键**：R10 的关闭确认对话框与 R11 的全局热键无法完全用 CDP 驱动，实测用主进程日志 + computer-use/人工配合；自动化断言覆盖状态 IPC 与纯逻辑。
- **缩放/嵌入预览**：R9 的 CSS `zoom` 与 R8 的 PDF iframe、自定义协议流式响应属于 Chromium 行为相关项，必须按验收在真实 Electron 37 上验证，失败时使用 PRD 写明的降级路径。
- **数据安全**：R2 备份与 R4 草稿可能包含敏感文件内容，均存放在用户数据目录/浏览器 localStorage，不写入工作区、不上传；R8 自定义协议仅对有效短期 token 提供工作区内文件；R16 克隆 URL 错误信息需去除 userinfo。

---

## 5. 审核修订（Gate 2 结论，2027-01-02）

审核方法：对照 `vendor/oh-my-pi` 与 OmpBuddy 源码逐项复核全部 omp 契约与关键落点；以下为采纳的修订，实施以本节为准（与正文冲突时以本节为准）。

| # | 议题 | 结论与修订 |
|---|---|---|
| 1 | 轮次范围与顺序 | 维持 R1–R18 全量范围与顺序（P0 → P1 → P2）；每轮独立闭环：实施 → 自检构建 → 实机实测 → 代码审查 → 提交并合入 main 推送 → 更新 `docs/feat-plan-workbuddy.md`。任何一轮出现阻塞/降级须在该文件与本节后续追加行记录证据。 |
| 2 | R1 受限内核环境 | 已核实 `--untrusted-project`（`flag-tables.ts:92`、`startup-cwd.ts:54-55`）、`--cwd`（`:42`）、`--config` 可重复 overlay（`:72`，`Settings.init` 的 `configFiles` 处于 CLI overlay 层，优先级高于 global/project，见 `settings.ts:965,124,3302`）、`--mode rpc-ui` 可组合。**实现要求**：受限时 kernel 与 settings helper 的 spawn `cwd` 都设为 `agentDir`（避免 Bun 读取工作区 `.env`/`bunfig.toml`），`--cwd <workspace>` 传给 omp；`OMP_UNTRUSTED_PROJECT=1` 必须在 `buildKernelEnv()` 之后写入（或作为 kernel 内部 env 追加在用户 settings.env 之后），防止用户级 `env` 覆盖导致看似受限实则受信；helper 在读取设置前设置 `process.env.OMP_UNTRUSTED_PROJECT="1"`。受限覆盖层 `bash.enabled: false` 在实测中验证；若 `--config` overlay 不生效则改用用户级扩展 `tool_call` 拒绝 bash（记录偏差）。 |
| 3 | R2 扩展打包方式 | 扩展源不能经 `tsc` 编译（`tsconfig.electron.json` 输出 CommonJS，omp 加载器要求 ESM 默认导出）。源放 `electron/omp/extensions-src/*.js`，由 `scripts/build.mjs` 的 `buildElectron` 在 tsc 后复制到 `out/<variant>/electron/omp/extensions-src/`；`ensureOmpBuddyExtensions` 读该目录写入 `<agentDir>/extensions/`。 |
| 4 | R2 备份读取上限 / 补丁正则 | `readBackupContent`/diff 上限取配置 `maxFileBytes`，不固定 2 MiB；sloppy edit 头匹配 `^@@:open\s+(\S+)`（不得带零宽空格）；replace 形态 `{path, old_string, new_string}` 与 `{path, edits}` 走 `input.path`。 |
| 5 | R2/R13 轮次语义 | omp `turn_start` 是模型步（一次 assistant 回复 + 工具批次，`agent-loop.ts:1480-1685`），`before_agent_start` 才是每轮用户提示。扩展 manifest 同时写 `turn`（turn_start 计数）与 `round`（before_agent_start 计数）；R13「上一轮」按 `round` 取最大，旧记录无 `round` 不计入。 |
| 6 | R3 归档元数据 | `normalizeMetaEntry` 保留条件加入 `archivedAt`（否则仅有归档标记的条目被丢弃）；`setSessionArchived` 复用 `metaQueue` 串行写，取消归档删除字段。 |
| 7 | R4 IPC 错误编码 / mtime | `IpcResult` 允许失败分支携带可选 `code`/`data`；`bridge.unwrap()` 把 `code`/`data` 挂到 Error，旧调用不受影响。`mtimeMs` 读写两侧统一 `Math.round(stat.mtimeMs)`。 |
| 8 | R8 CSP 与 PDF | 生产 CSP（`vite.config.mts`）补 `media-src 'self' blob: ompbuddy-file:;` 与 `frame-src 'self' http: https: blob: ompbuddy-file:;`，并在 `build:prod` 构建产物下实测媒体/iframe。`plugins: true` 仅主窗口启用、webview 保持禁用；PDF 内嵌不可用时保留 4 秒兜底 + 系统打开。 |
| 9 | R15 授权清理容错 | `approval-cache.db` 存在但无 `grants` 表按 0 条成功处理，不报错。 |
| 10 | 实测基座 | 沿用 `docs/feat-plan.md` §8：隔离 `OB_HOME` + `out/debug` Electron（`--remote-debugging-port=9223`）+ 本地 mock OpenAI SSE（`127.0.0.1:18080`）+ Node CDP 驱动；每轮结束清理临时进程/目录/截图。原生对话框（R10）、全局热键（R11）以 `computer-use`/系统输入 + 状态 IPC/日志辅助断言；R11 开发模式自启项实测后必须清理。 |
| 11 | 进度与文档 | 新建 `docs/feat-plan-workbuddy.md` 作为 R1–R18 进度真相源（总览表 + 每轮日志 + 恢复说明）；PRD 不重写，偏差记入该文件与本节追加行。 |
| 12 | R2 实施偏差（2027-01-02） | ① 单会话备份上限校验放宽至 500 MiB 以匹配 UI 范围 10–500（单文件仍 ≤100 MiB）；② `ensureOmpBuddyExtensions` 将 ESM 源写入 `<agentDir>/extensions/ompbuddy-backup.js`（不是正文所述 `.ts`），实测 omp 正常加载；③ `ompbuddy:backups:read` 增加可选 `workspace` 参数返回 `currentText` 供 Diff 使用；④ 实测 omp 默认 `edit.mode` 为 sloppy，`edit` 调用使用 `{input: "@@:open ..."}` 形式且扩展解析正常。 |
