# OmpBuddy 审查与提交 接入需求文档（P11）

- 状态：已审核，已合并（`96497ca`，见 `docs/feat-plan.md` P11）
- 范围：
  1. 结构化 Review 结果卡片：解析 omp reviewer 子代理产出的 `yield` 结果（P0–P3 优先级、置信度、文件/行号、标题/正文、总结/verdict），在 `task` 工具卡内渲染为可折叠卡片；非结构化输出保持原文（降级为文本）。
  2. 提交建议面板：在右侧 Git 变更页提供只读「生成提交建议」按钮，调用 `omp commit --dry-run --no-changelog`（运行前后备份/恢复真实 git index，避免 native VCS 自动 stage 改动真实暂存区），解析并展示单提交消息或拆分提交计划（顺序、消息、文件）；不自动提交，不执行任何写操作。
- 对齐：vendored omp 19.8.16
- omp 依据：
  - `/review`（`packages/coding-agent/src/extensibility/custom-commands/bundled/review/`）：要求 reviewer 子代理使用增量 `yield` 上报 `findings`（`title/body/priority 0-3/confidence/file_path/line_start/line_end`）与 verdict 字段 `overall_correctness`（correct|incorrect）、`explanation`、`confidence`；结果位于 `task` 工具详情的 `results[].extractedToolData.yield`（或结构化输出/文本 JSON）
  - `/annotate`：TUI 交互式批注（`ctx.ui` overlay / pasteToEditor），RPC 无 overlay 能力；本 Plan 不伪造批注 UI，保持命令降级为文本（输入 `/annotate` 时由内核返回提示/toast），不修改 vendored
  - `omp commit`（`packages/coding-agent/src/commands/commit.ts`、`commit/agentic/index.ts`）：`--dry-run --no-changelog` 输出 `Generated commit message:\n<msg>` 或 `Split commit plan (dry run):\nCommit N:\n<msg>\nChanges: ...`；若暂存区为空会 `stageFiles([])`，故运行前后备份/恢复真实 index 隔离
- 关联代码：新增 `electron/omp/commit.ts`、`src/lib/reviewCommit.ts`、`src/components/ReviewFindingsCard.tsx`、`tests/review-commit.test.cjs`；修改 `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/ToolCard.tsx`、`src/components/right-panel/ChangesTab.tsx`、`src/styles/app.css`

## 1. Review 结果解析（纯函数 `src/lib/reviewCommit.ts`）

- 类型：
  - `ReviewPriority = "P0" | "P1" | "P2" | "P3"`
  - `ReviewFinding { title, body, priority, confidence, filePath, lineStart, lineEnd }`
  - `ReviewVerdict { overallCorrectness: "correct" | "incorrect", explanation, confidence, findings: ReviewFinding[] }`
- `parseReviewVerdict(details, outputText?)`：
  - 从 `details.results[]` 收集 `extractedToolData.yield`（数组/单对象）、`structuredOutput`、结果对象本身；
  - `yield` 记录按 `type` 标签（string 或 string[]）处理：`findings` 累加（数组或单 finding；忽略 aborted）；`overall_correctness`/`explanation`/`confidence` 覆盖标量；也支持无标签的 legacy 对象（含 `overall_correctness`/`findings`）；
  - priority 兼容数字 0–3 与 `"P0".."P3"`；confidence 限定 0–1；file 兼容 `file_path`/`filePath`/`path`；缺失/非法 finding 跳过；
  - 多个 result 合并：findings 拼接、任一 incorrect 则 incorrect、explanation 去重拼接、confidence 取均值；
  - `outputText` 仅在能解析出 JSON verdict 时采用，否则返回 null（保持原始文本展示）。
- `parseCommitSuggestionOutput(raw)`：
  - 类型 `CommitSuggestion { mode: "single" | "split" | "none" | "unknown", commits: { index, message, changes: string[] }[], warnings: string[], raw }`；
  - `Split commit plan (dry run):` 后按 `Commit N:` 分块，`Changes:` 行拆 `, ` 为 changes；消息保留多行；
  - `Generated commit message:` 后取消息；
  - 无 marker 且包含 `No changes to commit` → `mode: "none"`；其它无 marker → `mode: "unknown"`（UI 原文展示）；
  - 收集 `Warning:`/`⚠` 行到 warnings。
- 单测 `tests/review-commit.test.cjs`：结构化 details（增量 findings + verdict）、数字/字符串 priority、非法项跳过、多 result 合并、legacy 对象、JSON 文本回退、split/single/none/unknown 输出解析。

## 2. Review 卡片（`ReviewFindingsCard`，嵌入 `ToolCard`）

- 仅当 `call.name === "task"` 且 `parseReviewVerdict(details, output)` 返回结果时渲染在工具卡头部下方（不要求展开工具卡）。
- 头部：`Review 结果` + verdict 徽标（correct→「通过」，incorrect→「需修改」）+ 置信度百分比 + findings 数量 + 折叠按钮。
- 总结：explanation 文本（保留纯文本）。
- Findings：按优先级（P0→P3）、同优先级按置信度降序排列；每条显示：
  - 优先级徽标（P0 红 / P1 橙 / P2 黄 / P3 灰）；
  - 标题、文件:行号（`file_path:line_start-line_end`）、置信度百分比；
  - 正文：用 `Markdown` 渲染；正文 > 260 字符或多行时默认折叠（`.review-finding-body.is-collapsed` max-height + 渐隐），提供「展开全文/收起」按钮；
  - 无 findings 且 correct 时显示「未发现问题」。
- 解析失败/非结构化：不渲染卡片，沿用工具卡原文输出（降级为文本）。

## 3. 提交建议面板（ChangesTab）

- Electron `electron/omp/commit.ts`：`runCommitSuggestion(options)`：
  - 用 `git rev-parse --git-path index` 定位真实 index，复制到临时文件；
  - 实测 native VCS 忽略 `GIT_INDEX_FILE`，改为运行前把真实 index 备份到临时文件，启动 `bun <cli> commit --dry-run --no-changelog`（`buildKernelEnv` 隔离目录，超时 120s，杀进程树），结束/超时/错误时恢复真实 index 并清理备份/lock，返回 `{ raw, stderr, exitCode }`；
  - 真实工作区 index 不被修改；不创建 commit；非 git/启动失败抛错。
- IPC `ompbuddy:commit:suggestion`（workspace?）→ `ok(runCommitSuggestion(ompSettingsOptions(workspace)))`；preload/bridge/types 增加 `commitSuggestion`。
- ChangesTab（Git 变更页）：
  - 在提交栏上方增加「生成提交建议」按钮（有变更时可用；点击才执行；loading 态）；
  - 结果区域（只读，关闭按钮）：
    - `single`：显示提交消息 + 可复制；
    - `split`：按顺序显示 `Commit 1..N`、消息、文件列表；可复制全部建议；
    - `none`：显示「没有可提交的变更」；
    - `unknown`：显示原始输出文本（降级）；
    - 错误：显示错误文本；
  - 明确文案「只读建议，不会自动提交」；不提供执行提交按钮，不修改提交输入框/暂存区（index 恢复见 shortcut 注释）。
- 生成期间不阻塞文件列表/其它 Git 操作；面板切换/刷新不自动重跑（仅用户点击触发）。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| task 结果无 yield/非 JSON | 不渲染 Review 卡片；工具卡原文输出不变 |
| yield 部分字段缺失/aborted | 跳过非法 finding；aborted 记录忽略 |
| findings 为空 verdict correct | 显示「未发现问题」 |
| 正文超长 | 默认折叠，可展开/收起 |
| workspace 非 Git | IPC 返回错误，面板显示错误文本 |
| 无变更/暂存区为空 | `omp commit --dry-run` 可能自动 stage；运行后恢复备份 index，真实暂存区不变；输出 No changes 时 mode none |
| `omp commit` 退出码 1（fallback）但有 stdout | 仍返回 raw 供解析；不视为 IPC 失败 |
| 命令超时/启动失败 | 杀进程树并恢复 index/清理备份；IPC fail → 面板错误文本 |
| 原始输出不可解析 | mode unknown → 原样文本展示 |
| 防止误提交 | 无自动执行；仅只读展示与复制；真实 index 恢复（生成期间并发 git 暂存可能被覆盖，已注释 shortcut） |

## 5. 验收标准

1. task 工具结果含 reviewer yield 时，工具卡内显示结构化 Review 卡片：verdict、置信度、P0–P3、文件行号、标题/正文；长正文可折叠/展开。
2. 非结构化 task 输出仍按原文显示；不影响现有工具卡（P4 冲突卡、AST 卡等）。
3. Git 变更页点击「生成提交建议」：展示单提交消息或拆分计划（顺序/消息/文件）；不自动提交、不修改真实暂存区；无变更/未知输出有降级文本。
4. 单测通过；`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 OB_HOME 实机验证并截图。

## 6. 实测计划

- 单测 `tests/review-commit.test.cjs`。
- 实机：隔离 OB_HOME + git 仓库夹具：
  - 构造会话（task 工具调用 + toolResult details 含 reviewer yield findings/verdict，含 P0/P1、长正文、多文件行号）：打开会话展开/查看工具卡，验证 Review 卡片、排序、折叠/展开；
  - 非结构化 task 输出会话：确认无卡片、原文展示；
  - git 仓库含 whitespace-only 改动（触发 trivial 提交，避免模型调用）：打开右侧变更页，点击「生成提交建议」，验证面板展示 `Generated commit message` 解析结果、真实 `git diff --cached` 未改变、无新 commit；
  - 另用单元测试覆盖 split 计划解析；截图确认视觉。实测发现 native VCS 忽略 `GIT_INDEX_FILE`，已改为备份/恢复 index 并复测暂存区不变。
