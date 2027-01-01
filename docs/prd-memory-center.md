# OmpBuddy Memory 记忆中心 接入需求文档（P6）

- 状态：已审核，已合并（`0d0e75e`，见 `docs/feat-plan.md` P6）
- 范围：设置「记忆」（`omp:memory`）页升级为记忆中心：后端选择（`memory.backend`）、状态/统计/摘要/队列查看、立即整理、清空（带确认）；保留 `memories.*` 等高级设置项
- 对齐：vendored omp 19.8.16
- 关联代码：新增 `src/components/MemoryCenter.tsx`；`src/components/SettingsModal.tsx`、`src/components/OmpSettingsPanel.tsx`、`src/App.tsx`、`src/styles/app.css`
- omp 依据：
  - `docs/memory.md`：5 种后端 `off/local/hindsight/mnemopi/sharpshooter`；`memory://root`（注入摘要）、`memory://root/MEMORY.md`、`learned.md`、`skills/...`；`/memory view|stats|queue|sync|clear` 语义
  - `packages/coding-agent/src/memory-backend/settings.ts`：`memory.backend` enum 默认 `off`，options 含 5 项
  - `packages/coding-agent/src/slash-commands/builtin-lifecycle.ts:410-453`：`/memory` 为内置命令，通过 `runtime.output` 输出文本（RPC 模式下发 `command_output` frame），不产生模型轮次
  - `packages/coding-agent/src/memory-backend/local-backend.ts`：local 支持 `view`（注入 payload：summary + learned lessons）、`clear`（清 SQLite 状态与 memory root）、`enqueue/sync`（标记整理）；`stats/queue` 可能返回“不支持”提示

## 1. 现状与缺口

- 设置「记忆」页只是通用 `OmpSettingsPanel` 渲染 `memory.backend` 与 `memories.*` 表单；没有后端说明、状态、内容查看或维护操作。
- 用户无法在 GUI 中看到 `memory://` 注入内容（`/memory view`）、统计/队列，也无法触发整理/清空。
- RPC 模式可通过 `prompt` 发送 `/memory <verb>` 并从 `command_output` frame 捕获输出（P3 `/share` 已验证该通道）。

## 2. 设计

### 2.1 后端选择卡

- 数据源：`snapshot.entries` 中 `memory.backend`。
- 卡片标题「记忆中心」，说明记忆会在会话启动时注入摘要/经验，属于启发式上下文。
- 下拉选择 5 种后端（中文标签 + 简短说明）：
  - `off` 关闭：不运行记忆子系统
  - `local` 本地摘要：从历史会话提取并整合到 `MEMORY.md` / `memory_summary.md` / `learned.md`
  - `hindsight` Hindsight 远程记忆：需要外部服务与 `hindsight.*` 配置
  - `mnemopi` Mnemopi：本地 SQLite recall/retain
  - `sharpshooter` Sharpshooter：项目决策文件（architecture/product/style）
- 草稿写入 `changes["memory.backend"]`，随设置弹层「保存」写入 `config.yml`（`onSaveOmp`）；选回原值清除 pending；显示「待保存」徽标；项目覆盖/环境变量来源提示；保存后热重载（提示用户保存后生效）。
- 若 `memory.backend` entry 不存在：显示未找到提示，仍可操作。

### 2.2 状态与内容（`/memory` 命令桥接）

- 通过 `App.runMemoryCommand(command)`：向当前内核发送 `{type:"prompt", message:"/memory <verb>"}`，复用 `commandCaptureRef` 捕获 `command_output` 文本；内核未就绪时抛出「请先打开一个会话后再操作记忆」。
- 操作按钮：
  - 「查看记忆内容」→ `/memory view`：展示当前注入 payload（local 即 `memory://root` 的 summary + learned 内容；其它后端显示其注入/说明）；
  - 「刷新统计」→ `/memory stats`：展示后端统计或“不支持”提示；
  - 「查看队列」→ `/memory queue`：展示待整理队列或提示；
  - 「立即整理」→ `/memory sync`：触发整理/同步（后端不支持时显示返回提示）；
  - 「清空记忆」→ 先 `window.confirm` 确认，再 `/memory clear`（local 删除 memory root 与 DB 状态）；取消不发命令。
- 输出显示在可滚动 `<pre>` 卡片（保留换行/宽字符），标题显示命令名与时间；执行期间按钮禁用并显示「执行中…」；失败 toast 错误并保留上一次输出/显示错误文本。
- 页面顶部/操作区提示：操作使用当前已保存的后端；修改后端后需先保存；未打开会话时按钮禁用并提示「打开一个会话后可查看与维护记忆」。
- 不自动执行 `/memory` 命令（避免在打开设置时触发后端网络/IO）；用户点击后执行。

### 2.3 高级记忆设置

- 在记忆中心下方保留通用 `OmpSettingsPanel` 渲染 `memory` tab 的其它项（排除已由卡片渲染的 `memory.backend`），如 `memories.maxRolloutAgeDays`、`minRolloutIdleHours`、`summaryInjectionTokenLimit` 等；保存/搜索/重置行为不变。

## 3. 错误与边界

| 场景 | 行为 |
|---|---|
| 无会话/内核未就绪 | 维护按钮禁用，显示提示；不发送 prompt |
| 后端为 off | `/memory view` 返回空 payload 提示；按钮可用（允许清空/查看） |
| 后端 stats/queue 不支持 | 显示 omp 返回的 “not available” 文本，不报错 |
| 命令失败/超时 | 捕获错误，toast 提示并在输出区显示错误文本 |
| 清空误操作 | `window.confirm` 二次确认；取消不执行 |
| 修改后端未保存 | 卡片显示待保存；命令按已保存后端执行，提示保存后生效 |
| 输出很长 | `<pre>` 最大高度滚动，不撑破弹层 |
| `memory.backend` 项目覆盖/环境变量 | 显示来源提示，保存写全局 config.yml |

## 4. 验收标准

1. 设置 → 记忆：显示后端下拉与说明；切换 `memory.backend` 后出现待保存，保存后 `config.yml` 写入 `memory.backend`，重新打开回显正确。
2. 打开会话且后端 local：点击「查看记忆内容」显示 `memory_summary.md`/`learned.md` 内容（`memory://root` 等价 payload）；「立即整理」返回成功/后端提示；「清空记忆」确认后删除 memory 文件与状态，取消不删除。
3. stats/queue 不支持时显示明确文本；内核未就绪时按钮禁用/提示；命令失败有错误反馈。
4. `memories.*` 高级设置仍可搜索/编辑/保存，不与 `memory.backend` 重复。
5. 现有设置页其它 tab、模型角色/Advisor/Prewalk 不回归。

## 5. 测试与实测计划

- 实机：隔离 OB_HOME + mock 模型 + 预置 `config.yml`（`memory.backend: local`）和测试 memory 文件（`memories/<encoded cwd>/memory_summary.md`、`learned.md`）：
  - 设置 → 记忆查看后端回显；切换后端（如 off）保存检查 config.yml，再切回 local；
  - 打开会话后点查看内容/统计/队列/立即整理，确认输出区文本；
  - 点清空先取消（文件仍在），再确认（文件删除、DB 状态清理），输出「Memory cleared.」；
  - 截图确认视觉与滚动。
- `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`。
