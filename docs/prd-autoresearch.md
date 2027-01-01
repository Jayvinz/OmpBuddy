# OmpBuddy Autoresearch 指标面板 接入需求文档（P9）

- 状态：已审核，已合并（`cb3a3c2`，见 `docs/feat-plan.md` P9）
- 范围：聊天输入区新增 Autoresearch 实验面板：读取当前项目结果库（SQLite）展示目标/分支/baseline/best/最近运行指标折线与运行记录；提供刷新、停止（`/autoresearch off`）、继续（`/autoresearch`）、清空（`/autoresearch clear --keep-tree`，带确认）；不修改实验工具、不实现运行/记录实验（由模型在会话中调用 `run_experiment`/`log_experiment`），不实现分支隔离/自动提交逻辑
- 对齐：vendored omp 19.8.16
- 关联代码：新增 `electron/omp/autoresearch.ts`、`electron/omp/autoresearch-helper.ts`、`src/components/AutoresearchPanel.tsx`；修改 `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/App.tsx`、`src/styles/app.css`；新增 `tests/autoresearch.test.cjs`
- omp 依据：
  - `docs/autoresearch.md`：内置扩展 `createAutoresearchExtension`；`/autoresearch <goal>` 进入、`/autoresearch off` 离开、`/autoresearch clear [--keep-tree|--reset-tree]` 清空；结果库 SQLite（`AutoresearchStorage`）含 `sessions` 与 `runs` 表，`~/.omp/autoresearch/<encoded-project>.db`（或 `OMP_AUTORESEARCH_DB_DIR`）；`METRIC <name>=<value>` 解析；baseline/best 计算排除 flagged；`clear` 默认重置 worktree（`--keep-tree` 保留）
  - `packages/coding-agent/src/autoresearch/storage.ts`：`openAutoresearchStorageIfExists(cwd)`、`getActiveSession()`、`getSessionById()`、`listRuns()`；`SessionRow`/`RunRow` 字段
  - `packages/coding-agent/src/autoresearch/index.ts`：`/autoresearch` 为 extension command（RPC `prompt` 可执行；通过 `ctx.ui.notify` 反馈 → RPC `extension_ui_request` notify → OmpBuddy toast）；`autoresearch-control` session entry 记录 mode（on/off/clear）
  - `packages/coding-agent/src/autoresearch/storage.ts` 使用 `bun:sqlite`；Electron main 不能直接 import bun:sqlite，故通过内嵌 bun 运行 helper（同 capabilities-helper 模式）读取

## 1. 数据桥接

### 1.1 Helper（`electron/omp/autoresearch-helper.ts`，内嵌 bun 运行）

- 输入（stdin JSON）：`{ cwd: string; sessionFile?: string }`；参数 argv[2] 为 omp cli.ts 路径（用于定位 vendor 源码）。
- 动态 import `autoresearch/storage.ts` 的 `openAutoresearchStorageIfExists(cwd)`：
  - 不存在 DB → 返回 `{ dbPath: null, controlMode, session: null, runs: [] }`（不创建 DB）；
  - 存在 DB → 取 `getActiveSession()`；若无 active，则用 `bun:sqlite` 只读查询最新 session id，再 `getSessionById`；取 `listRuns(session.id)`；
  - `controlMode`：若提供 `sessionFile`，读取 JSONL 中 `customType === "autoresearch-control"` 的 `data.mode`（on/off/clear），取最后一条；否则 null；
  - 返回 `{ dbPath, controlMode, session, runs }`（SessionRow/RunRow camelCase JSON）；错误返回 `{ error }`。
- 输出格式：`__OB_OMP_AUTORESEARCH__` + JSON 单行（同 capabilities-helper）。
- 环境：`buildKernelEnv({ ompRoot, agentDir, env })` 保证与内核同一隔离目录/`OMP_AUTORESEARCH_DB_DIR`；cwd 用 `ompSettingsOptions(workspace)`。

### 1.2 Electron main / IPC

- `electron/omp/autoresearch.ts`：`getAutoresearchSnapshot(options, sessionFile?)` 启动 `bun [helper, cliPath]`，写入 stdin JSON，解析 marker；超时 30s，错误抛 Error。
- IPC `ompbuddy:autoresearch:snapshot`（workspace?: string, sessionFile?: string）→ `ok(await getAutoresearchSnapshot(ompSettingsOptions(workspace), sessionFile))`。
- preload `autoresearchSnapshot(workspace?, sessionFile?)`；bridge `api.autoresearchSnapshot` 返回 `IpcResult<AutoresearchSnapshot>`。
- 类型 `src/types.ts`：`AutoresearchSession`、`AutoresearchRun`、`AutoresearchSnapshot`（camelCase 字段）。

### 1.3 命令执行（复用 command_output / RPC prompt）

- App 新增 `runAutoresearchCommand(command)`：检查内核就绪，发送 `{type:"prompt", message: command}`；扩展命令的 `ctx.ui.notify` 通过现有 `extension_ui_request` notify → toast 显示；返回捕获的 `command_output` 文本（可能为空）。
- 命令后刷新 snapshot；`running` 结束/会话切换/手动刷新也会重新拉取。

## 2. 纯逻辑（`electron/omp/autoresearch.ts` 可导出辅助，供单测）

- `parseAutoresearchHelperOutput(stdout)`：取最后一行 marker JSON；缺失/非法抛错。
- 指标计算放在 renderer 组件或 `src/lib/autoresearch.ts`（纯函数，测试）：
  - `loggedAutoresearchRuns(runs)`：`metric !== null && status !== null && !flagged`，按 id 升序；
  - `autoresearchBaseline(runs)`：第一条 logged run 的 metric；
  - `autoresearchBest(runs, direction)`：`lower` 取最小、`higher` 取最大；无返回 null；
  - `formatAutoresearchMetric(value, unit?)`：空/NaN → "—"；最多 4 位小数去尾零 + unit。
- 单测 `tests/autoresearch.test.cjs`：helper 输出解析（正常/缺 marker/非法 JSON）、指标计算（方向/flag/空/格式化）。

## 3. GUI 设计（`AutoresearchPanel`，聊天输入区）

- 位置：ChatView `chat-composer-area` 中、GoalLoopBar 之前；始终显示紧凑头部（空状态明确）。
- 头部：标题「Autoresearch」+ 状态徽标：
  - `controlMode === "on"` → 「运行中」；`session?.closedAt` 或 `controlMode === "clear"` → 「已关闭」；`controlMode === "off"` → 「已停止」；无 session → 「无实验」；
  - 刷新按钮（重新拉 snapshot）；展开/收起按钮。
- 无 session 空状态：
  - 文案「暂无实验：在输入框发送 `/autoresearch <目标>` 开始（需要干净的 Git 工作区）」+「插入命令」按钮（向 composer 插入 `/autoresearch `）；
  - 若 `controlMode === "on"` 追加「当前模式已开启，等待 init_experiment」。
- 有 session：
  - 目标（goal，缺省 name/「未设置」）；
  - 元信息：主指标 + 单位、方向（lower/higher）、分支、baseline commit 前 8 位、当前段、max_iterations（如有）、DB 路径（title 提示）；
  - 指标卡：Baseline / Best / 最新 / 已记录次数（无 logged run 显示 "—"）；
  - 折线图：最近 20 条 logged run 的 metric，内联 SVG（polyline + 圆点 + baseline 虚线），空时显示「暂无已记录运行」；
  - 运行记录：最近 5 条 runs（含 pending/未记录）：`#id`、状态徽标（keep/discard/crash/checks_failed/待记录/已放弃/flagged）、metric 或 parsedPrimary、描述、耗时（ms→s）；
  - 操作按钮：
    - 「停止」→ `/autoresearch off`（仅模式开启时可用）；
    - 「继续」→ `/autoresearch`（模式关闭时可用）；
    - 「清空」→ `window.confirm` 确认后 `/autoresearch clear --keep-tree`（保留工作区改动，不执行 git reset；说明中注明会关闭实验并删除 autoresearch 文件）；
    - 内核未就绪/执行中禁用；成功/失败 toast；执行后刷新 snapshot。
- 错误/加载：loading 且无 snapshot 显示「正在读取实验数据…」；error 显示错误文案与重试按钮；不阻塞聊天。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| 无 DB/无实验 | 返回空 snapshot，面板显示空状态，不创建 DB |
| DB 存在但无 active session | 读取最新 session 展示历史（closedAt 标记已关闭） |
| 无 sessionFile/无 control entry | controlMode null；状态由 session.closedAt 推导 |
| helper 超时/解析失败 | error 状态 + 重试；toast 提示 |
| `/autoresearch` 命令失败（git dirty 等） | `ctx.ui.notify` error → toast；snapshot 不变 |
| clear 误操作 | window.confirm 二次确认；取消不发命令；使用 `--keep-tree` 避免工作区 hard reset |
| 内核未就绪 | 操作按钮禁用并提示；仍可展示历史 snapshot |
| 指标为 0/负数 | 折线图正常缩放（min=max 时居中）；格式化保留 0 |
| flagged run | 不计入 baseline/best/折线；运行记录显示 flagged 徽标 |

## 5. 验收标准

1. 存在实验 DB 时会话输入区显示 Autoresearch 面板：目标、指标、分支、baseline/best、折线图与最近运行记录正确。
2. 无实验/无 DB 时显示明确空状态且不创建 DB；可插入 `/autoresearch ` 命令。
3. 点击停止 → `/autoresearch off` 生效（controlMode 变 off、状态徽标变化、toast）；继续 → `/autoresearch` 生效；清空 → 确认后 `clear --keep-tree` 关闭实验（closedAt 设置/状态已关闭）。
4. helper 解析与指标计算单测通过；错误路径有提示。
5. 现有聊天/GoalLoopBar/Composer/子代理不回归。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 OB_HOME 实机验证并截图。

## 6. 实测计划

- 单测：`tests/autoresearch.test.cjs`。
- 实机：隔离 OB_HOME + 非 git workspace + 用 bun 脚本通过 `openAutoresearchStorage` 写入 active session 与多条 logged runs（含 keep/discard、flag、不同 metric）+ 会话文件含 `autoresearch-control` on：
  - 打开会话：面板显示目标、baseline/best、折线图、运行记录；
  - 点击停止：controlMode off、状态「已停止」；点击继续：controlMode on（mock 模型回复）；点击清空取消/确认：session closedAt 设置、状态「已关闭」；
  - 无实验 workspace：空状态；截图确认视觉。
