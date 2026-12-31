<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — Code & everyday work, with an open-source buddy.">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">基于 omp 的开源桌面 Coding Agent — 写代码，也搞定日常与办公。</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a></p>

OmpBuddy 是 [oh-my-pi](https://github.com/can1357/oh-my-pi)（omp）coding agent 的开源桌面版：把 omp 的源码直接包进 Electron 应用里作为执行内核，不调用本机安装的 `omp`，也不读写 `~/.omp` 状态。支持 Windows / macOS / Linux，本地优先：应用数据、密钥与会话保存在本机，模型请求发往你配置的服务商。

界面面向桌面工作流设计：保留终端能力，也兼顾文档与日常办公操作；品牌资产与使用规范见 [`brand/README.md`](brand/README.md)。

## 快速开始

需要 Node.js >= 22.12（`@electron/packager` 要求）；支持 Windows / macOS / Linux 桌面端（x64 / arm64）。Git LFS 可选：缺失时 `vendor:install` 会按当前平台从 npm 下载 Bun 运行时与 `pi_natives` 原生模块（Windows 的 Bun 下载到 `vendor/runtime/bun/downloads/`，不会改动 LFS 跟踪文件）。

```bash
git lfs install && git lfs pull   # 可选：拉取 win32-x64 的 bun.exe 与原生 addon
npm install                       # Linux 首次安装需 python3/make/g++ 以构建 node-pty
npm run vendor:install            # 补齐当前平台运行时并安装内嵌 omp 依赖
npm run dev                       # Vite + Electron 开发（debug 变体）
npm run build:debug               # 构建 debug 变体到 out/debug
npm run build:prod                # 构建 prod 变体到 out/prod
npm start                         # 运行 out/debug（debug profile）
npm test                          # 构建 debug electron + 运行单元测试
npm run package                   # 构建并打包 prod 到 release/OmpBuddy-<platform>-<arch>/
```

### 数据目录与三个隔离域

| 域 | 目录 | 说明 |
|---|---|---|
| host omp | `~/.omp` | 永不读写 |
| OmpBuddy debug | Windows：`%APPDATA%/OmpBuddy-debug`、`%LOCALAPPDATA%/OmpBuddy-debug/worktrees`；macOS：`~/Library/Application Support/OmpBuddy-debug`；Linux：`~/.config/OmpBuddy-debug` | dev 与 debug 构建（`PB_HOME` 仅在未打包构建可覆盖全部目录） |
| OmpBuddy prod | Windows：`%APPDATA%/OmpBuddy`、`%LOCALAPPDATA%/OmpBuddy/worktrees`；macOS：`~/Library/Application Support/OmpBuddy`；Linux：`~/.config/OmpBuddy` | prod 构建与打包应用；非 Windows 平台 worktrees 位于用户数据目录下 |

- 每个 profile 内：`settings.json`、`omp/`（`PI_CONFIG_ROOT`）、`omp/agent/`（`PI_CODING_AGENT_DIR`）、`logs/`。
- 默认工作区与新建分组根目录：`~/OmpBuddy/workspaces`（prod）/ `~/OmpBuddy-debug/workspaces`（debug）。
- 升级兼容：首次启动若存在旧 `%APPDATA%/PiBuddy[-debug]` profile 且新目录不存在，会一次性重命名为 `%APPDATA%/OmpBuddy[-debug]`，保留设置、密钥与历史会话；旧工作区与 Worktree 路径保持原样，已有会话仍可打开。
- 应用自身环境变量统一 `PB_*`（`PB_HOME`、`PB_DEFAULT_CWD`、`PB_BUN`、`PB_OMP_CLI`、`PB_DEV_URL`），仅未打包构建生效（`PB_DEV_URL` 还需 `PB_DEV=1` 且为本机 dev server）。`PB_*` 与宿主 `PI_*`/`OMP_*` 都不会泄漏进内核进程。
- 内核始终强制 `PI_CONFIG_ROOT=<profile>/omp`、`PI_CODING_AGENT_DIR=<profile>/omp/agent`、`PI_NO_PTY=1`；`settings.json` 的环境变量不能覆盖这些保留键。
- `npm run start:prod` 必须先将 `PB_HOME` 设为绝对临时目录，避免未打包 prod 构建写入正式 prod profile。

## 架构

```
OmpBuddy (Electron 37 + React 18 + TypeScript + Vite)
├─ electron/main.ts           窗口、IPC、内核管理
├─ electron/paths.ts          变体/profile/目录解析（debug 与 prod、worktree、工作区）
├─ electron/omp/kernel.ts     启动内嵌 omp（RPC UI 模式）+ v2 分帧重组
├─ electron/sessions.ts       扫描 JSONL 会话，恢复侧栏/全部会话
├─ electron/capabilities.ts   能力中心：技能/专家/连接器扫描、事务安装、导入/编辑/开关与监听
├─ electron/omp/capabilities-helper.ts  Bun 辅助进程：调用 omp 发现/校验/MCP 探活
├─ electron/store.ts          settings.json → models.yml / 环境变量
├─ src/                       桌面工作台界面（侧栏、聊天、工具卡、输入框、设置、弹窗）
└─ vendor/
   ├─ oh-my-pi/               源码内嵌的 omp 19.8.16（commit a29b43a，MIT）
   └─ runtime/bun/bun.exe     Bun 1.5.0（运行内嵌 omp 的独立运行时）
```

**内核调用链**：渲染层 IPC → 主进程 `OmpKernel` → 子进程
`bun.exe vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui --model … --approval-mode …`
→ omp JSONL RPC（协议 v2，`rpc_chunk` 重组）→ 事件回推渲染层。

**数据隔离**：每个内核子进程强制注入

- `PI_CONFIG_ROOT=<userData>/omp`
- `PI_CODING_AGENT_DIR=<userData>/omp/agent`

并在用户环境变量之后再次覆盖，保证不会落到 `~/.omp`。这是对 vendored omp 的唯一源码级轻改造：`packages/utils/src/dirs.ts` 的 `getBaseConfigRoot()` 支持 `PI_CONFIG_ROOT` 绝对路径。

## 已实现功能

| 模块 | 实现 |
|---|---|
| 新建任务 | 桌面工作台主页：7 个分类药丸 + 换一批建议、输入卡（`+` 六项菜单及添加文件/模式/专家/技能/连接器子菜单、截图提问、本地文件/图片附件、模型选择）、底栏分组/分支选择器（搜索、本地/远程分支、拉取更新、切换分支、本次使用 Worktree 独立工作区；存在未提交改动时弹出切换面板：提交所选文件 / 暂存含未跟踪 / 二次确认丢弃；Worktree 菜单支持批量清理，按天数或全部清理，预览可勾选项并自动跳过使用中、未提交、未推送、已锁定或状态未知的 Worktree）与权限控件（默认权限 / 允许完全访问二次确认） |
| 会话 | 新建/打开/恢复历史（`open_session` + `get_messages`）、标题写入（`set_session_name`）、侧栏最近/分组（分组悬停新建任务与菜单、重命名/移除分组、分组内多会话折叠、会话重命名/永久删除、Worktree fork 标识与分支 Badge）、置顶区（置顶任务与分组、拖拽排序）、分组排序（更新时间排序 / 手动排序并支持拖拽调整分组顺序）、任务跨分组移动（菜单选择或拖拽到分组/「最近」移出分组）、批量操作（进入批量模式勾选任务、全选/取消、批量置顶/移动分组/永久删除，运行中任务不可勾选）、全部会话页；会话页紧凑输入框（`+` 六项菜单：添加文件/截图提问/模式/专家/技能/连接器、本地文件与图片附件）、模型/权限切换、上下文用量环形指示（悬停显示百分比与 tokens；点击弹窗展示系统提示词/工具及子智能体/对话消息/连接器及MCP/技能分类占比与用量条）；思考过程（深度思考折叠 + 流式渐显，完成后自动收起）与工具调用（过程消息折叠摘要、单工具行悬停展开、参数/输出面板）对齐 WorkBuddy MetaFold |
| 对话 | 流式文本/思考过程、Markdown + 代码高亮、图片附件（选择/粘贴）、消息分组渲染 |
| 工具 | `tool_execution_*` 实时状态 + 历史 `toolResult` 合并渲染；read/write/edit/bash/grep/glob/todo/web/task/ask 等工具卡片与可展开输出 |
| 内核交互 | `extension_ui_request`：select / confirm / input / editor / ask / notify；审批弹窗随权限模式触发 |
| 模型 | `get_model_picker` 搜索选择、思考强度切换（`set_thinking_level`）、自定义模型服务写 `models.yml`、环境变量注入、默认模型 |
| 权限 | 映射 omp `--approval-mode`：允许完全访问(`yolo`) / 默认权限(`write`) / 写入与执行前询问(`always-ask`) / 记住授权的确认(`always-ask-cached`) |
| 界面 | 自定义标题栏菜单、可折叠侧栏、会话搜索、会话信息面板、设置弹窗（通用/模型与密钥/权限/数据目录/关于 + omp 设置 11 个分类，覆盖 omp 全部 730 项设置）、Toast、斜杠指令菜单、空状态建议 |
| 能力中心 | 技能 / 专家（子代理）/ 连接器（MCP）三 tab 管理：搜索、详情、启用/停用、仅手动调用（技能）、删除确认；本地文件夹 / ZIP 导入（技能目录、WorkBuddy 专家包、连接器插件包或裸 `mcp.json`），重叠冲突二次确认并备份覆盖；新建/编辑技能与专家定义（保存前由 omp 解析校验）、自定义连接器表单（stdio/http/sse + env/headers，编辑保留 mcp.json 中未知字段）、连接器真实探活与工具列表（stdio 首次测试前显示命令行并需确认）；导入包资产保留并在专家提示词中重写为安装目录绝对路径；文件监听 + 外部变更刷新；技能/专家变更通过 `/reload` 热重载，连接器变更重启空闲内核并在运行中任务结束后自动执行 |
| 辅助页 | 能力中心（技能/专家/连接器）、全部会话 |

## 配置

- **配置文件**：`<profile>/settings.json`（设置 → 数据与目录可查看完整路径）；构建变体由 `out/<variant>/variant.json` 决定，打包后固定为 prod。
- **自定义模型服务**：设置 → 模型与密钥 → 添加服务（`id` / Base URL / API 类型 / API Key / 模型列表）。保存后写入 `<agentDir>/models.yml` 并重启内核。
- **内置服务商**：在同一页“环境变量”里填 `KEY=VALUE`（如 `DEEPSEEK_API_KEY=...`），注入内核进程。`PI_CONFIG_ROOT`/`PI_CODING_AGENT_DIR`/`PI_CONFIG_DIR`/`PI_PROFILE`/`OMP_PROFILE`/`PI_NO_PTY` 为保留键，会被拒绝保存。
- **默认模型**：`provider/model`，保存后内核以 `--model` 重启。
- **omp 设置**：设置弹窗的“omp 设置”分组（外观/模型/交互/上下文/记忆/文件/终端/工具/任务/服务商/高级键）直接读写 `<agentDir>/config.yml`，覆盖 `omp config list/get/set/reset` 支持的全部键，支持搜索、重置与校验；保存后内核会即时重载。审批模式与 `tools.approvalMode` 自动双向同步。
- **MCP / 能力中心**：侧栏「能力中心」可视化查看/管理/安装技能、专家与连接器。数据写入 `<agentDir>/skills/`、`<agentDir>/agents/`、`<agentDir>/mcp.json`，展示元数据在 `<profile>/capabilities.json`；连接器可通过表单或导入 `mcp.json`/连接器插件包管理，保存后重启内核生效；技能/专家通过 omp `/reload` 热重载。导入的连接器默认停用，需确认后启用；env/headers 以明文保存在 `mcp.json`。

## 验证记录

- 开发态端到端：启动内嵌 omp → 模型回复 → 读取 `package.json` 工具调用渲染 → 新建任务（分类/建议填充/模型切换/+ 菜单子菜单/分组弹窗/权限开关与二次确认/发送建会话与聊天页）→ 重新打开历史会话 → 模型选择器 → 设置弹窗。
- 打包态：`release/OmpBuddy-win32-x64/OmpBuddy.exe` 独立启动，资源目录自带 `bun.exe` + `oh-my-pi`，空状态正确显示模型 `deepseek-v4.1-flash-1214`（说明内核与 `models.yml` 生效）。
- 侧栏与 Git 高级流程（mock IPC + 真实 Git 夹具）：置顶/取消置顶、置顶拖拽排序、分组更新时间/手动排序与拖拽、任务菜单与拖拽跨分组移动/移出、批量置顶/移动/删除、脏工作区切换分支的 commit/stash/discard（含身份缺失与残留变更拦截）、Worktree 清理预览与执行（含使用中/未提交/未推送/锁定/缺失/未达天数跳过）。
- `npm run typecheck` 与 `npm run build` 通过。
- omp 设置面板：730 项设置按 11 个分类渲染；搜索、开关保存、单键重置、非法值校验（返回 `键: 错误` 并保留草稿）与 `tools.approvalMode` 双向同步在开发态窗口实测通过。
- 能力中心：`tests/capabilities.test.cjs` 覆盖 frontmatter 校验、ZIP 路径穿越/符号链接/体积上限、目录/压缩包安装、冲突覆盖、技能/专家/连接器增删改查与开关、编辑保留连接器未知字段、专家包 id 冲突拒绝与覆盖迁移、连接器覆盖清理过期 owned 技能、事务 journal 启动恢复、专家资产路径重写与 owned 技能清理、WorkBuddy 专家包（拒绝专家团/多专家）与连接器包（相对命令解析、服务端授权标记、附带技能）、真实 Bun helper 的 list/validate/mcp-test（含真实 `modern-mcp.ts` 成功探活与工具列表）；开发态窗口实测新建技能 → `/reload` 生效、自定义连接器保存 → 探活失败反馈 → 启停触发内核重启恢复会话、未知字段保留、stdio 测试确认弹窗、内置专家详情描述。

## 已知边界

- 侧栏置顶与分组顺序保存到 `<userData>/settings.json`；任务跨分组仅修改 `<userData>/sessions-meta.json` 的 `groupCwd` 映射（不改写会话 JSONL 的启动目录），移出分组后任务只在「最近」出现。Worktree 批量清理只做安全清理：自动跳过使用中、存在未提交变更、存在未推送提交、已锁定、目录缺失、状态无法确认或未达到所选天数的条目，不提供强制删除；按天数清理以 Worktree 目录修改时间计算。
- omp 的 `form`（HTML 表单）交互暂未渲染，收到时提示并取消；`ask` 已支持。
- 语音输入（STT）未接入，输入框不提供入口；后续如需要可接 RPC 的 `dictation_*` / `live_*`。
- WorkBuddy 的腾讯系云功能（技能/专家/连接器市场、云同步与分享、专家团、上架审核、云端安全检测、服务端连接器授权、云定时/云任务、企业微信/飞书等 IM 连接器、computer-use 插件）未复刻；OmpBuddy 聚焦 omp 自身能力与本地资产管理。能力中心支持本地文件夹/ZIP 导入与自定义创建，不做远程市场；不支持本地 OAuth 授权（可用 headers/env 填写 Token，或导入连接器包后手动补充凭据）；导入专家包仅支持单 agent 包（`members` 专家团明确拒绝），包内 hooks/bin 保留但不执行；“仅问答 Ask”映射为新会话发送 `/plan on`。
- 技能/专家开关分别写入 omp `config.yml` 的 `disabledExtensions`（`skill:<name>`）/ `enabledExtensions` 与 `task.disabledAgents`；技能“仅手动调用”写入 `skills.manualSkills`。只读来源（项目/扩展/内置/宿主其他代理目录）在能力中心展示但只允许启停，不支持编辑/删除。
- 连接器探活通过独立 Bun 辅助进程按当前配置连接并列出工具，结果仅代表最近一次测试（非内核实时连接状态）；连接器配置变更后需重启内核生效，运行中任务会在结束后自动重启。
- 导入的专家包原始文件保存在 `<agentDir>/experts/<id>/`，物化 agent 写入 `<agentDir>/agents/<name>.md` 并重写包内相对资产引用；删除专家会清理其随包安装且未被其他资产引用的技能。导入的连接器插件包保存在 `<profile>/capability-packages/`（相对命令解析到该目录），`${PLUGIN_DATA}` 映射到 `<profile>/capability-data/`。
- 打包产物是宿主平台的免安装目录（`@electron/packager`）：Windows `OmpBuddy-win32-x64/OmpBuddy.exe`、macOS `OmpBuddy-darwin-<arch>/OmpBuddy.app`（临时签名）、Linux `OmpBuddy-linux-<arch>/OmpBuddy`；Windows/macOS 嵌入 `brand/icon.ico` / `brand/icon.icns` 应用图标，Linux 窗口图标使用 `brand/png/icon-512.png`；未生成 NSIS / dmg / deb 安装包，macOS 未公证。
- Linux 打包依赖 `node-pty/build/Release/pty.node`（`npm ci` 时由 node-gyp 编译，需要 python3/make/g++）；macOS/Linux 的截图依赖系统屏幕录制权限与桌面会话（Wayland 下可能回退到 Electron `desktopCapturer`）。
- 旧位置 `<profile>/worktrees` 的 Worktree 不自动迁移（移动会破坏 `.git/worktrees` 记录）；旧会话仍可打开，但不会出现在新根目录的批量清理列表，诊断页会给出警告。
- 原生 addon `pi_natives.win32-x64.node` 采用 npm 预编译包 `@oh-my-pi/pi-natives-win32-x64@19.8.16`（本机 Rust 全量构建未完成）；需要改 Rust 部分时请用 Bun 1.5.0 运行 `bun --cwd=packages/natives run build`。

## 许可与声明

- 项目代码采用 MIT 许可（见根目录 `LICENSE`）；内嵌 omp 源码遵循其 MIT 许可（见 `vendor/oh-my-pi/LICENSE`），改动记录见 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`。
- 品牌名称、标志、配色与文案规范见 [`brand/README.md`](brand/README.md)；品牌资产建议按 CC BY 4.0 署名复用。
- OmpBuddy 是独立开源项目，基于 omp 构建，与 Stencil Labs 或腾讯 WorkBuddy 无隶属或背书关系。WorkBuddy 仅作为界面交互研究参考，本项目不包含其代码或资源文件。
