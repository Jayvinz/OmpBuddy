# OmpBuddy 会话分叉 / 导出 / 分享 接入需求文档（P3）

- 状态：已审核，已合并（`2ae5df5`，见 `docs/feat-plan.md` P3）
- 范围：会话信息弹层新增「分叉会话」「导出 HTML」「分享链接」「复制摘要」；不实现会话树可视化、完整 `/dump` 浏览器、自定义 share handler
- 对齐：vendored omp 19.8.16
- 关联代码：`src/App.tsx`、`src/components/ChatView.tsx`、`src/lib/sessionOps.ts`（新）、`src/types.ts`、`src/styles/app.css`、`tests/session-ops.test.cjs`（新）
- omp 原生依据：
  - `packages/coding-agent/src/modes/rpc/wire/commands.ts:334-339`：`export_html { outputPath? }` → `{ path }`
  - `packages/coding-agent/src/modes/rpc/wire/commands.ts:353-357`：`fork { entryId? }` → `CancellationResult`
  - `packages/coding-agent/src/modes/rpc/rpc-mode.ts:1013-1019,2680-2705`：RPC fork 要求 idle，返回 `{ cancelled }`；成功后当前会话切换到新会话文件
  - `packages/coding-agent/src/modes/rpc/wire/frames.ts:145`：`command_output { text }`（内置斜杠命令输出，`/share` 通过它返回链接）
  - `docs/session-operations-export-share-fork-resume.md`：`/fork` 创建新会话文件并切换；`/export` 生成 HTML；`/share` 生成端到端加密链接（默认 `https://my.omp.sh/s`，可配 `share.serverUrl`/`share.store`，默认脱敏 `share.redactSecrets`）
  - `packages/coding-agent/src/commands/settings.ts:9-47`：`share.serverUrl`、`share.store`、`share.redactSecrets`

## 1. 现状与缺口

- 会话信息弹层（`SessionInfoPopover`）只展示分组/工作区/模型/上下文/会话 ID/文件。
- 侧栏右键菜单只有重命名/删除/分组/打开目录等，没有分叉、导出、分享、复制摘要。
- `command_output` 帧目前被 App 忽略，无法展示 `/share` 返回的链接。

## 2. 功能设计

入口：聊天头部「会话信息」弹层顶部新增 `.session-actions` 区域（CSS order 置顶，避免被长路径挤出可视区），四个按钮：

| 操作 | RPC/实现 | 行为 |
|---|---|---|
| 分叉会话 | `fork {}` | 成功（`cancelled !== true`）后 `loadSessionHistory` + `refreshSessions`，toast「已分叉为新会话」；`cancelled===true` 或 RPC 报 busy 时提示无法分叉 |
| 导出 HTML | `export_html {}` | 返回 `path` 后显示导出结果框（路径 + 「打开文件」按钮，`api.openPath`），toast「已导出 HTML」；失败 toast 错误 |
| 分享链接 | `prompt "/share"` | 先 `window.confirm` 提示会上传脱敏加密快照；设置 `shareCaptureRef` 收集 `command_output` 文本；从输出提取首个 `http(s)://` 链接；显示结果框（链接 + 复制/打开按钮），并尝试写入剪贴板；无链接/失败 toast 错误 |
| 复制摘要 | 本地生成 | 读取当前 `kernelState`/`messagesRef`，生成摘要（标题、工作区、模型、会话 ID、会话文件、消息数、最后助手回复截断 600 字），写入剪贴板并 toast |

- 按钮禁用条件：分叉/导出/分享在 `kernelStatus !== "ready"`、`running`、`sessionActionBusy !== null` 时禁用；复制摘要仅在 `sessionActionBusy !== null` 时禁用（本地读取当前消息，不需要内核空闲）。
- `sessionActionBusy` 状态 `"fork" | "export" | "share"`，执行期间四个按钮均禁用。
- 分享/导出结果保存在 App 状态 `sessionShare` / `sessionExport`，通过 props 传给 ChatView，在会话信息弹层中展示；切换会话（`current.id` 变化）时清空。
- 所有回调捕获进入时的 `switchSeqRef.current`，await 后校验，避免切换会话/工作区后把结果写到新会话。
- `command_output` frame 仅在 `shareCaptureRef.current` 非空时收集，其余忽略，不改变现有行为。

## 3. 纯逻辑（`src/lib/sessionOps.ts`）

- `extractShareUrl(text: string): string | null`：匹配 `https?://[^\s<>"']+`，优先含 `#` 的链接（分享链接密钥在 fragment），否则首个链接；去掉尾部标点。
- `buildSessionSummary(input): string`：
  ```ts
  interface SessionSummaryInput {
    title?: string;
    workspace?: string;
    model?: string;
    sessionId?: string;
    sessionFile?: string;
    messages: UiMessage[];
  }
  ```
  - 统计 `messages.length`；最后一条含文本的 assistant 消息取 text blocks 拼接，超过 600 字符截断并加 `…`。
  - 输出固定中文标签行，空字段用 `—`。
- 单测 `tests/session-ops.test.cjs`：URL 提取（分享行、多 URL、无 URL、尾部标点）、摘要字段与截断、空消息。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| 会话运行中 | 分叉/导出/分享按钮禁用，复制摘要可用；RPC 仍可能返回 busy，toast 显示原句 |
| 分叉被取消/忙碌 | 不刷新会话；取消时 toast「会话当前忙碌或被取消，无法分叉」，RPC busy 时 toast「会话正忙，请等待当前轮次结束后再分叉」 |
| 导出返回空路径 | toast「导出失败：omp 未返回文件路径」 |
| 导出路径打开失败 | 结果框仍显示路径；点击打开时 toast 错误 |
| `/share` 无输出/无 URL | toast 错误，显示原始输出（若有） |
| 分享上传网络失败 | toast「分享失败：…」，结果框不显示 |
| 剪贴板写入失败 | 分享链接仍显示在结果框；toast 提示复制失败但不影响链接展示 |
| 会话切换 | 旧会话的导出/分享结果不显示；动作结果不写入新会话 |
| 内核未就绪 | 分叉/导出/分享禁用；复制摘要可用 |

## 5. 验收标准

1. 会话信息弹层出现四个操作按钮；内核未就绪/运行中时分叉/导出/分享禁用，复制摘要仍可用。
2. 点击分叉：生成新会话并切换到新会话（侧栏新增会话行），原会话保留。
3. 点击导出 HTML：生成 HTML 文件；弹层显示路径；点击「打开文件」可打开；失败有错误提示。
4. 点击分享：确认后调用 `/share`，捕获 `command_output` 中的链接；弹层显示链接与复制/打开按钮；剪贴板写入成功时 toast；无网络/失败有错误提示。
5. 点击复制摘要：剪贴板内容包含标题/工作区/会话 ID/最后回复；成功 toast。
6. 切换会话后旧导出/分享结果不显示；现有会话信息字段不回归。

## 6. 测试与实测计划

- 单测 `tests/session-ops.test.cjs`：`extractShareUrl`、`buildSessionSummary`。
- 修复既有 P1 回归：`GoalLoopBar` 与 `Composer` 同用 `current.file/id/workspace` 作为兄弟 key 导致 React 切换会话后旧 GoalLoopBar DOM 残留；给 GoalLoopBar key 加 `goal-` 前缀。
- 实机：隔离 `PB_HOME` + mock 模型 + mock share server（`share.serverUrl: http://127.0.0.1:18082/s`，返回 `{"id":"sharemock12345"}`）：
  - 创建会话 → 打开会话信息 → 导出 HTML 断言文件存在、弹层显示路径；
  - 分叉会话断言侧栏新增会话且当前标题/ID 变化；
  - 分享断言弹层显示 `http://127.0.0.1:18082/s/sharemock12345#...` 且剪贴板有链接；
  - 复制摘要断言剪贴板内容；
  - 运行中/未就绪禁用状态检查。
  - 切换会话/分叉后确认 `GoalLoopBar` DOM 数量为 1（无旧节点残留）。
