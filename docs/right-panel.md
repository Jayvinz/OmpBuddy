# 右侧面板复刻方案（修订版）

目标：在 OmpBuddy 中复刻 WorkBuddy 右侧标签工作台，新标签页的 5 个一级入口全部是真实功能：
打开浏览器、查看文件夹、查看变更、打开终端、新建临时对话。

## 调研结论（WorkBuddy 5.14.2）

- 右侧面板是独立的标签工作台（`renderer/assets/artifacts-workbench-panel-*.js`），不是聊天页的一部分。
- Tab resource：`file`、`view`（`fileTree` / `changes` / `terminal` / `btw` 等）、`url`（浏览器）、`artifactPreview`。
- 新标签页入口：浏览器（`onAddBrowserTab`）、文件夹（`view/fileTree`）、变更（`view/changes`，需 Git 仓库或会话有变更）、终端（`onTerminalCreate` → `view/terminal`）、临时对话（`openBtw`）。
- 工作空间：懒加载文件树，点击文件打开 `file` tab；文本/图片/二进制/超大文件分别处理。
- 文件变更：Git status/diff，文件树与搜索，unified/split，stage/unstage/discard/restore/delete（回收站），commit/push，复制路径，过大/二进制显示“暂无详情”。
- 终端：`node-pty@1.1.0`（win32-x64 N-API 预编译）+ xterm，多会话、重命名、退出态。
- 浏览器：`<webview>`（`webviewTag: true`，`sandbox: true`）+ 独立 partition；工具栏、后退前进、刷新、外部打开、缩放、页内查找、清除数据、截图。WorkBuddy 的 CSP 显式配置了 `frame-src`。
- 临时对话：侧会话继承主会话历史，关闭 tab 删除；WorkBuddy 后端使用 `session/fork` + `sideConversation` 做完整侧会话。

## OmpBuddy 实现决策

- 面板壳：`RightPanel` 挂在 `.app-body` 右侧，`view === "chat"` 时可见；收起/切视图/切工作区时保持挂载（CSS 隐藏），终端与 webview 不因切换而销毁；只在关闭 tab 或退出应用时释放资源。
- 持久化：`ompbuddy:rightPanel:v1:<normalizedWorkspace>` 保存 `{ open, width, activeTabId, tabs }`；终端不恢复；临时对话仅同 session 且 `get_btw_history` 可查到记录时恢复。
- 文件树：主进程 `workspace-fs-core.ts`（纯 Node，可测试）+ `workspace-fs.ts`（IPC/shell）；只忽略 `.git`、`node_modules`（最小忽略列表），显示 dotfile 与 `dist/build/out`；文本 2 MiB、图片 5 MiB 上限；二进制/超大明确提示；文本优先 UTF-8，失败尝试 GB18030。
- 变更：扩展 `electron/git.ts`（保持无 electron 依赖，回收站操作放 main handler）；`git status -z` + 工作区/暂存区 `numstat -z`；所有 pathspec 使用 `--literal-pathspecs`；支持 stage/unstage/discard/restore/delete/commit/push；无 diff/二进制/超大显示“暂无详情”+复制路径；未跟踪文件可查看合成新增 diff。
- 终端：`PtyManager`（node-pty）在 main；xterm + FitAddon 在渲染层；优先 `pwsh.exe` → `powershell.exe` → `ComSpec`；多终端、重命名、退出重启、关闭即 kill；终端粘贴用主进程 `clipboard:read`。
- 浏览器：启用 `webviewTag`；CSP 增加 `frame-src 'self' http: https: blob:;`；`<webview>` 带 `allowpopups` 与 `partition="persist:ompbuddy-browser"`；`will-attach-webview` 强制删除 preload、关闭 nodeIntegration、固定 partition、校验 src；`did-attach-webview` 设置 guest 导航/弹窗/权限拦截；工具栏含后退前进刷新、地址栏/搜索、外部打开、缩放、页内查找、清除数据、截图；新窗口转新 tab；下载策略：拒绝并提示（首版不做下载管理）。
- 临时对话：采用 omp 原生 `btw` / `btw_cancel` / `get_btw_history` + `btw_delta` / `btw_record` 帧。真实实现：继承当前会话上下文、流式回答、追问、停止、不写入主对话、不污染主 transcript。明确边界：omp btw 为只读侧问（read/grep/glob/find/ast_grep/lsp/web_search），同一会话同时只运行一个；关闭 tab 从 UI 移除，omp sidecar 保留历史。若需要可写完整侧会话，需第二内核 + 会话 fork，另行设计。
- 安全：新增 IPC 校验 `event.sender` 为主窗口；浏览器 webContents 校验 partition；所有 fs/git 路径校验在 workspace 内；webview 无 preload/无 Node/仅 http(s)。
- 打包：`node-pty` 为 N-API 预编译，无需重编译；`scripts/package.mjs` 复制 `node_modules/node-pty`（含 `prebuilds/win32-x64`）到 `resources/app/node_modules/`；`@xterm/*` 由 Vite 打入 renderer。

## 文件清单

- `electron/workspace-fs-core.ts` / `electron/workspace-fs.ts`
- `electron/terminal.ts`
- `electron/browser.ts`
- `electron/git.ts` 扩展
- `electron/main.ts`（IPC、webview 加固、clipboard read、sender 校验）
- `electron/preload.ts`、`src/bridge.ts`、`src/types.ts`
- `src/components/RightPanel.tsx`
- `src/components/right-panel/*`（NewTabPage、WorkspaceFilesTab、FilePreviewTab、ChangesTab、DiffView、TerminalTab、BrowserTab、TempChatTab）
- `src/lib/rightPanel.ts`、`src/lib/diff.ts`
- `src/styles/right-panel.css`
- `src/App.tsx`、`src/components/ChatView.tsx`、`src/components/NewTaskView.tsx`
- `tests/right-panel.test.cjs`
- `scripts/package.mjs`

## 实施顺序

1. 验证：webview + CSP + sandbox + allowpopups；node-pty 在 dev/打包环境；btw 帧时序与并发限制。
2. 主进程：workspace-fs、git、terminal、browser、IPC/preload/types。
3. 渲染层：RightPanel 壳 + 文件树/预览 + 变更 + 终端 + 浏览器 + 临时对话。
4. 接入 App/ChatView/NewTaskView、样式。
5. 测试、typecheck、build、打包验证、手工冒烟。

## 验收

- 面板：打开/收起/缩放/最大化、多 tab、关闭、持久化、切视图/切工作区不丢终端与浏览器状态。
- 查看文件夹：树懒加载、文件预览、复制路径、资源管理器定位、外部修改自动刷新、路径穿越被拒。
- 查看变更：修改/暂存/未跟踪/删除/重命名/二进制/超大；diff 展示；复制路径；stage/unstage/discard/restore/delete/commit/push；错误提示。
- 打开终端：真实 shell 交互、Ctrl+C、resize、多终端、重命名、退出重启、关闭后进程消失。
- 打开浏览器：真实访问 http(s)、地址搜索、前进后退刷新、新窗口转 tab、外部打开、缩放、页内查找、清除数据、截图；guest 无 Node，file:// 被拦。
- 新建临时对话：继承上下文提问、流式回答、追问、停止、不写入主对话；切会话关闭；无模型/并发错误提示。
- `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`、`npm run package` 通过，打包产物终端/浏览器/面板可用。
