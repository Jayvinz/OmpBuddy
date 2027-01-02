<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy —— 开源伙伴，助力代码与日常工作。">
  </picture>
</p>

<h1 align="center">OmpBuddy</h1>

<p align="center">基于 omp 构建的开源桌面编程智能体 —— 适用于代码、日常工作与办公任务。</p>

<p align="center"><a href="https://ompbuddy.atoken.tech">ompbuddy.atoken.tech</a> · <a href="https://github.com/Jayvinz/OmpBuddy/releases">Releases</a></p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong> · <a href="README.zh-TW.md">繁體中文</a> · <a href="README.ja.md">日本語</a> · <a href="README.ko.md">한국어</a> · <a href="README.ru.md">Русский</a> · <a href="README.ar.md">العربية</a></p>

英文版是本文档的默认及权威版本。各翻译版本可能滞后于英文版。

OmpBuddy 是 [oh-my-pi](https://github.com/can1357/oh-my-pi)（`omp`）编程智能体的开源桌面版本。它将 omp 源码直接嵌入 Electron 应用作为执行内核，因此 OmpBuddy 从不调用本地安装的 `omp`，也从不读写 `~/.omp`。它可在 Windows、macOS 和 Linux 上运行，并秉持本地优先：应用数据、凭据与会话均保留在你的机器上，模型请求只会发往你配置的提供商。

界面专为桌面工作流而打造。它保留了终端级智能体能力，并新增了用于文档、文件、Git 和日常任务的工作台。界面提供七种语言：英语、简体中文、繁体中文、日语、韩语、俄语和阿拉伯语（RTL）。

<p align="center">
  <img src="docs/assets/ompbuddy-main-window.png" alt="OmpBuddy 主窗口" width="860">
</p>

## 功能特性

- **会话与工作区** —— 创建、恢复、重命名、固定和删除会话；将其整理为工作区分组；通过拖放重新排列分组和固定项；在分组间移动任务；执行批量操作；搜索所有会话并快速跳转。
- **对话与工具** —— 流式响应与思考过程，支持语法高亮的 Markdown，图片与文件附件，截图提问，模型与思考等级选择器，上下文用量明细，审批提示，实时工具卡片，目标/循环状态，以及内嵌 omp TUI 的紧凑 CLI 终端模式。
- **右侧工作台** —— 工作区文件树与预览、Git 更改（统一/并排差异视图，暂存/取消暂存/丢弃/恢复/删除，提交，推送）、多个终端、内嵌浏览器，以及临时侧边对话。
- **Git 与工作树** —— 分支搜索、本地/远程分支、拉取、带未提交更改保护的分支切换，以及带安全批量清理预览的任务隔离工作树。
- **能力中心** —— 从侧边栏管理技能、专家（子智能体）和 MCP 连接器。创建或编辑定义，导入本地文件夹、ZIP、专家包、连接器插件包或普通 `mcp.json`；保存前校验，使用真实配置测试连接器，覆盖时保留备份，监视外部更改，并通过 omp 重新加载技能/专家。
- **自动化与工作流** —— 一次性、间隔和 cron 自动化，可运行提示词（新建或复用会话）或 shell 命令，并支持运行历史、通知、超时和错过运行恢复；此外还有目标/循环控制、记忆中心、模型角色和顾问模型。
- **模型与权限** —— 自定义模型提供商会渲染为 `models.yml`，环境变量注入，默认模型与模型角色，映射到 omp 的四种审批模式，以及带校验和重新加载的完整 omp 设置编辑器。
- **本地与隔离** —— 每个工作区一个 omp 内核，独立的配置/档案目录，带备份的原子设置写入，且无法访问宿主的 `~/.omp` 档案。
- **外观与语言** —— 浅色、深色、跟随系统和命名主题；七种界面语言，含从右到左的阿拉伯语。

## 远程控制

OmpBuddy 支持通过端到端加密中继从 Android 手机远程控制桌面端。桌面端实现与协议规范位于本仓库（`electron/remote/`、`docs/prd-remote-control.md`）；中继服务端与 Android 客户端分别维护在独立仓库：

- [OmpBuddy-Relay](https://github.com/Jayvinz/OmpBuddy-Relay) —— Go WebSocket 中继服务端
- [OmpBuddy-Android](https://github.com/Jayvinz/OmpBuddy-Android) —— Kotlin Multiplatform + Jetpack Compose Android 客户端

## 快速开始

环境要求：

- Node.js `>= 22.12` 和 npm。
- Linux：首次 `npm install` 时构建 `node-pty` 需要 `python3`、`make` 和 `g++`。
- Git LFS 为可选项：当缺少 LFS 运行时产物时，`npm run vendor:install` 会从 npm 下载当前平台的 Bun 和 `pi_natives` 原生插件。在 Windows 上，下载的 Bun 会放入 `vendor/runtime/bun/downloads/`，因此不会改动由 LFS 跟踪的文件。

```bash
git lfs install && git lfs pull   # optional: fetch win32-x64 bun.exe and the native addon
npm install                       # first Linux install needs python3/make/g++ for node-pty
npm run vendor:install            # fetch the host runtime and install embedded omp dependencies
npm run dev                       # Vite + Electron development (debug variant)
npm run build:debug               # build debug variant into out/debug
npm run build:prod                # build production variant into out/prod
npm start                         # run out/debug (debug profile)
npm test                          # build debug electron and run unit tests
npm run package                   # build and package prod for the host platform into release/
```

`npm run package` 会在 `release/OmpBuddy-<platform>-<arch>/` 下生成宿主平台的可移植目录（Windows 为 `OmpBuddy.exe`，macOS 为 `OmpBuddy.app`，Linux 为 `OmpBuddy`），并封装原生安装包（Windows NSIS `.exe`、macOS `.dmg`、Linux `.deb`）。CI 还会发布 Windows、Linux 和 macOS 的归档与安装包（Windows NSIS `.exe` 与 macOS arm64 + x64 `.dmg` 均在 Linux runner 上交叉构建）；详见 [Releases](https://github.com/Jayvinz/OmpBuddy/releases)。

## 数据与隔离

| 领域 | 位置 | 说明 |
| --- | --- | --- |
| 宿主 omp | `~/.omp` | 从不读写 |
| OmpBuddy 调试版 | Windows：`%APPDATA%\OmpBuddy-debug` 与 `%LOCALAPPDATA%\OmpBuddy-debug\worktrees`；macOS：`~/Library/Application Support/OmpBuddy-debug`；Linux：`~/.config/OmpBuddy-debug` | `npm run dev`、`out/debug`、`npm start`；`OB_HOME` 仅对未打包构建生效 |
| OmpBuddy 生产版 | Windows：`%APPDATA%\OmpBuddy` 与 `%LOCALAPPDATA%\OmpBuddy\worktrees`；macOS：`~/Library/Application Support/OmpBuddy`；Linux：`~/.config/OmpBuddy` | `out/prod` 及打包构建（始终为生产版） |

- 每个档案包含 `settings.json`、`omp/`（`PI_CONFIG_ROOT`）、`omp/agent/`（`PI_CODING_AGENT_DIR`）和 `logs/`。
- 默认工作区位于 `~/OmpBuddy/workspaces`（生产版）和 `~/OmpBuddy-debug/workspaces`（调试版）。
- 内核始终接收 `PI_CONFIG_ROOT=<profile>/omp`、`PI_CODING_AGENT_DIR=<profile>/omp/agent` 和 `PI_NO_PTY=1`。宿主的 `OB_*`、`PI_*` 和 `OMP_*` 变量会被剥离，且 `settings.json` 无法覆盖保留键。
- `OB_*` 变量（`OB_HOME`、`OB_DEFAULT_CWD`、`OB_BUN`、`OB_OMP_CLI`、`OB_DEV_URL`）仅对未打包构建生效。`npm run start:prod` 要求 `OB_HOME` 为绝对路径，以免触碰到真正的生产档案。

## 架构

```text
OmpBuddy (Electron 37 + React 18 + TypeScript + Vite 6)
├─ electron/main.ts            window, IPC surface, kernel registry
├─ electron/paths.ts           variant/profile/directory resolution
├─ electron/omp/kernel.ts      embedded omp process (RPC UI mode) and JSONL framing
├─ electron/sessions.ts        JSONL session scanner
├─ electron/capabilities.ts    skill/expert/connector discovery, transactional installs, watching
├─ electron/store.ts           settings.json → models.yml and kernel environment
├─ src/                        desktop renderer (sidebar, chat, CLI, right panel, settings)
└─ vendor/
   ├─ oh-my-pi/                embedded omp 19.8.16 source (MIT)
   └─ runtime/bun/bun.exe      Bun 1.5.0 runtime for the embedded omp kernel
```

内核链路为：渲染进程 → preload IPC → `OmpKernel` → `bun vendor/oh-my-pi/packages/coding-agent/src/cli.ts --mode rpc-ui` → omp JSONL RPC v2（分块重组）→ 事件推送回渲染进程。

唯一一处对内置 omp 源码的修改，是让 `vendor/oh-my-pi/packages/utils/src/dirs.ts` 中的 `getBaseConfigRoot()` 遵循绝对路径的 `PI_CONFIG_ROOT`，从而确保每个内核都落在 OmpBuddy 档案内部。

## 配置与文档

- [配置参考](docs/configuration.zh-CN.md) —— 目录布局、环境变量、`settings.json` 架构、内嵌 omp 配置（`models.yml`、`config.yml`、`mcp.json`、技能/智能体）、工作区与工作树、构建/打包设置，以及运行时安全常量。
- 翻译版本：[简体中文](docs/configuration.zh-CN.md) · [繁體中文](docs/configuration.zh-TW.md) · [日本語](docs/configuration.ja.md) · [한국어](docs/configuration.ko.md) · [Русский](docs/configuration.ru.md) · [العربية](docs/configuration.ar.md)

快速参考：

- **设置** —— `<profile>/settings.json` 存储工作区、语言、主题、提供商、环境变量、审批模式以及固定/分组状态。设置与生成文件均以原子写入方式保存，并在适用时保留备份。
- **自定义提供商** —— 在“设置 → 模型与密钥”中配置并渲染至 `<agentDir>/models.yml`；保存前会通过 `omp models --json` 执行校验。环境变量（例如 `DEEPSEEK_API_KEY=...`）会被注入内核进程。
- **omp 设置** —— 对话框中的 omp 设置区域通过 omp 自身的注册表读写 `<agentDir>/config.yml`，覆盖完整的 `omp config list/get/set/reset` 能力，并支持搜索、校验、重置与隐藏值处理。`approvalMode` 与 `tools.approvalMode` 保持同步。
- **能力** —— 技能、智能体和 MCP 服务器分别位于 `<agentDir>/skills/`、`<agentDir>/agents/` 和 `<agentDir>/mcp.json`；展示元数据位于 `<profile>/capabilities.json`。导入的连接器初始为禁用状态；连接器的 `env`/`headers` 以明文存储在 `mcp.json` 中。
- **数据安全** —— 应用从不读取 `~/.omp`，使内核进程始终运行在隔离路径上，限制导航与 `openPath` 白名单，并在构建时注入生产环境 CSP。

## 已知限制

- 打包产物是使用 `@electron/packager` 为宿主平台构建的可移植目录，并封装为原生安装包（Windows 当前用户的 NSIS `.exe`、macOS `.dmg`、Linux `.deb`）。macOS 构建为临时签名（ad-hoc），未经公证。
- Linux 打包依赖 `npm ci` 期间构建的 `node-pty/build/Release/pty.node`；macOS/Linux 截图依赖系统屏幕录制权限与桌面会话（Wayland 可能回退到 Electron `desktopCapturer`）。
- omp 的 `form` 提示目前尚未渲染；`ask` 已支持。语音输入（STT）尚未接入。
- WorkBuddy 云端功能（技能/专家/连接器市场、云同步与分享、专家团队、发布审核、云端安全扫描、服务端连接器授权、云端计划任务、企业微信/飞书连接器、计算机使用插件）未予复刻。能力中心支持本地文件夹/ZIP 导入和自定义定义，而非远程市场；不提供本地 OAuth 流程（请使用 headers/env 令牌，或在导入连接器包后手动补全凭据）；专家导入仅支持单智能体包（`members` 团队会被拒绝），包内的 hooks/bin 会被保留但不执行，而“仅询问”在新会话中映射为 `/plan on`。
- 连接器健康检查在独立的 Bun 辅助进程中运行，报告的是最近一次测试结果，而非实时内核状态。连接器变更需要重启内核；正在运行的任务会在结束后重启内核。技能/专家通过 `/reload` 重新加载。
- 只读的技能/专家来源（项目、扩展、内置、其他智能体目录）可以启用或禁用，但不能编辑或删除。技能/专家开关会写入 omp 配置键（`disabledExtensions`/`enabledExtensions`、`task.disabledAgents`、`skills.manualSkills`）。
- 位于旧位置 `<profile>/worktrees` 的工作树不会自动迁移；旧会话仍可按绝对路径打开，但会被排除在批量清理之外，诊断页面会显示警告。
- Windows 原生插件使用预构建的 npm 包 `@oh-my-pi/pi-natives-win32-x64@19.8.16`。重新构建 Rust 部分需要 Bun 1.5.0（`bun --cwd=packages/natives run build`）。

## 许可证与声明

- 项目代码以 MIT 许可发布（见 [`LICENSE`](LICENSE)）；内嵌的 omp 源码同样以 MIT 许可发布（见 `vendor/oh-my-pi/LICENSE`），修改记录见 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md`。
- 品牌名称、徽标、颜色与文案指南位于 [`brand/README.md`](brand/README.md)；在复用品牌素材时，最好附上 CC BY 4.0 署名。
- OmpBuddy 是基于 omp 构建的独立开源项目，与 Stencil Labs 或腾讯 WorkBuddy 不存在关联，也未获得其认可。WorkBuddy 仅作为界面交互参考，本项目不包含任何 WorkBuddy 代码或素材。