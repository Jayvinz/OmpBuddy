# OmpBuddy 可审阅编辑（ast_edit / conflict://）接入需求文档（P4）

- 状态：已审核，已合并（`5094e26`，见 `docs/feat-plan.md` P4）
- 范围：`ast_edit` 工具卡「待接受 / 已应用 / 已拒绝」状态与接受/拒绝操作；`conflict://` 读取结果渲染冲突解决卡（ours/base/theirs + 复制 URI + 已解决状态）；不实现完整 diff 编辑器、不直接改写冲突文件（仍由 omp `write` 工具落盘）
- 对齐：vendored omp 19.8.16
- 关联代码：`src/lib/editReview.ts`（新）、`src/components/ToolCard.tsx`、`src/components/ChatView.tsx`、`src/lib/messages.ts`、`src/App.tsx`、`src/types.ts`、`src/styles/app.css`、`tests/edit-review.test.cjs`（新）、`vendor/oh-my-pi` 最小 RPC 补丁

## 1. omp 原生契约（已核实）

- `ast_edit`（`docs/tools/ast-edit.md`）：始终先预览（`dryRun: true`），结果文本以 `Staged as a proposal — files NOT modified yet...` 开头，`details` 含 `totalReplacements`、`filesTouched`、`applied: false`、`files`、`fileReplacements`、`displayContent`；同时通过 `queueResolveHandler` 注册 pending action。
- 应用/放弃通过 `resolve "<reason>"` / `reject "<reason>"`（工具命令或顶层工具）触发；应用后返回单独 resolve 结果 `Applied N replacements in M files.`，其 `details` 含 `action: "apply" | "discard"`、`sourceToolName: "ast_edit"`、`sourceResultDetails`。预览结果本身不会变成 applied。
- RPC 无现成 resolve 通道；模型通常在下一 step 自动调用 `resolve`/`reject`，但用户无法在 GUI 直接接受/拒绝。
- `conflict://`（`docs/tools/read.md`、`write.md`、`conflict-detect.ts`）：`read <file>` 遇到冲突标记时返回 `⚠ N unresolved conflict(s) detected` 与 `──── #N  Lx-Ly ────` + `<<< ours` / `=== base` / `>>> theirs` 块；`<file>:conflicts` 返回 `#N  Lx-Ly` 摘要；`write({path:"conflict://N", content:"@ours"})` 或 `conflict://*` 解决并返回 `Resolved conflict #N ...` / `Resolved N conflicts across ...`。

## 2. 最小 vendored 补丁

`vendor/oh-my-pi` 新增 RPC 命令 `resolve_pending`（记录到 `OMPBUDDY_VENDOR.md`）：

- `tools/resolve.ts` 导出 `resolvePendingAction(session, action, reason)`。
- `rpc-types.ts` 增加请求 `{type:"resolve_pending", action:"apply"|"discard", reason?}` 与响应 `{text, isError}`。
- `rpc-mode.ts` 处理该命令：校验 action；`session.isBusyForSnapshot` 时返回 `session_busy`；调用 `resolvePendingAction` 并返回结果文本；异常返回 RPC error。
- `wire/commands.ts` 增加命令描述并运行 `bun run gen:rpc` 同步 generated/schema/SDK wire 文件。

## 3. GUI 设计

### 3.1 ast_edit 工具卡

- 解析工具结果（`src/lib/editReview.ts` `parseAstEditResult`）：
  - 文本以 `Staged as a proposal` 或 `details.applied === false && totalReplacements > 0` → `pending`「待接受」
  - `Applied ...` / `details.applied === true` → `applied`「已应用」
  - `Discarded:` / `Nothing to reject` → `discarded`「已拒绝」
  - `No replacements made` → `noop`「无变更」
  - `isError` → `error`「失败」
- 解析后续 resolve/reject 结果（`collectEditResolutions`）：扫描 assistant `ast_edit` toolCall 栈，遇到 `toolResult.details.sourceToolName === "ast_edit"` 且 `action` 为 apply/discard 时按 LIFO 映射到对应 ast_edit callId；模型自动 resolve 后卡片自动显示「已应用/已拒绝」。
- 待接受卡片：
  - 不折叠（`AssistantTurnBlocks` 对 pending ast_edit 段保持展开）。
  - 头部显示 `待接受` 徽标；下方 `.edit-review-bar` 显示「N 处替换 · M 个文件」+「接受」「拒绝」按钮。
  - 点击调用 RPC `resolve_pending`；成功 toast 结果文本并本地记录 callId 状态（同时 `setFsRevision` 刷新文件面板）；失败 toast 错误并保持待接受（omp 在 apply 失败时保留 pending）。
  - 模型自动 resolve 时通常通过 `bash` 工具命令 `resolve "<reason>"` 执行；`collectEditResolutions` 同时解析直接 `resolve`/`reject` 结果与 `bash` 结果的 `details.toolCommands[].inner`（`sourceToolName: "ast_edit"`），历史重载后仍能显示最终状态。
  - 会话未就绪/运行中/正在处理时按钮禁用。
- 已解决卡片：徽标显示最终状态；无按钮；普通 edit/write 卡片不回归。

### 3.2 conflict:// 冲突卡

- `parseConflictBlocks` 解析 omp 冲突块格式（`──── #N L... ────` + `<<< ours` / `=== base` / `>>> theirs`）和标准 merge markers（`<<<<<<<` / `|||||||` / `=======` / `>>>>>>>`）。
- `parseConflictSummary` 解析 `<file>:conflicts` 摘要 `#N L...`。
- `ToolCard` 在 `read` 结果包含冲突块或摘要时渲染 `.conflict-card`：
  - 标题「冲突解决 · N 处」；
  - 每块显示 `#N · L...`、`conflict://N` 复制按钮（点击写入剪贴板并 toast）、`ours`/`base`/`theirs` 三栏代码；
  - 摘要行显示 `#N · L...` + 复制按钮；
  - `collectResolvedConflictIds` 从后续 `write` 调用参数（`conflict://N` 或 `conflict://*` 的 `N: @side` 指令）与成功结果文本（`Resolved conflict #N` / `Resolved ...`）计算已解决 id；已解决块显示「已解决」徽标并隐藏复制按钮。
  - 冲突卡不直接改文件（避免绕过 omp 的冲突注册/校验）；解决动作仍由模型 `write conflict://N` 完成，卡片展示 ours/base/theirs 与解决状态。
- `write` 工具调用目标为 `conflict://...` 时标签为「解决冲突」，成功结果头部显示「已解决」徽标。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| 无 pending action 时点击接受 | RPC 返回错误文本，toast 显示，不修改本地状态 |
| 会话忙碌 | 按钮禁用；RPC 仍校验 `session_busy` |
| apply 失败（stale preview / 写失败） | toast 错误；保持待接受，可重试或拒绝 |
| 模型自动 resolve | 卡片按 transcript 映射显示最终状态，不重复显示按钮 |
| 冲突块内容含空行/空侧 | 显示 `(空)`；不丢行 |
| 冲突摘要/块被截断 | 仅渲染已解析内容，不猜测缺失 id |
| 普通 read/write/edit 卡片 | 不渲染冲突卡/审阅条，保持原样 |
| 子代理面板 | `AssistantTurnBlocks` 不传 `onResolveEdit`，只显示状态徽标/冲突卡，不提供操作 |

## 5. 验收标准

1. `ast_edit` 预览卡显示「待接受」、替换数/文件数及接受/拒绝按钮；点击接受后文件落盘、toast 反馈、卡片变为「已应用」；点击拒绝后文件不变、卡片变为「已拒绝」。
2. 模型自行调用 resolve/reject 时，ast_edit 卡自动显示已应用/已拒绝，不出现可点击按钮。
3. 读取含冲突标记的文件时渲染冲突卡，显示 ours/base/theirs；`conflict://N` 按钮可复制 URI；后续 `write conflict://N` 成功后对应块显示「已解决」。
4. 普通 edit/write/read 卡片不回归；子代理/历史会话不崩溃。
5. 单测覆盖 `parseAstEditResult`、`collectEditResolutions`、`parseConflictBlocks`、`parseConflictSummary`、`collectResolvedConflictIds`。

## 6. 测试与实测计划

- 单测 `tests/edit-review.test.cjs`。
- 实机：隔离 PB_HOME + mock 模型（脚本化返回 `ast_edit` 预览后停止 / 返回 resolve / 拒绝；读取冲突文件；写 `conflict://N`）验证：
  - 预览卡待接受 + 按钮；点击接受/拒绝后的文件与 UI 状态；omp 软要求重试失败后仍可点击接受/拒绝；
  - 模型自动 resolve 后状态徽标；
  - 冲突读取卡三栏与 URI 复制；write 解决后已解决徽标；重载历史后 auto-resolve 状态保持；
  - 运行中按钮禁用；无回归。
