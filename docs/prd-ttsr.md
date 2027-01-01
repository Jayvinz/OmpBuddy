# OmpBuddy TTSR 规则拦截事件卡 接入需求文档（P2）

- 状态：已审核并实施合入（提交 `7c1d26b`；见 `docs/feat-plan.md` P2）
- 范围：消费 RPC `ttsr_triggered` 事件，在聊天流按时间插入琥珀色「规则拦截」事件卡（规则名/路径/注入内容，可折叠）；卡片提供「规则设置」跳转 `omp:context`；不做规则编辑器
- 对齐：vendored omp 19.8.16
- 关联代码：`src/App.tsx`、`src/types.ts`、`src/lib/ttsr.ts`（新）、`src/components/TtsrEventCard.tsx`（新）、`src/components/ChatView.tsx`、`src/styles/app.css`、`tests/ttsr.test.cjs`（新）
- omp 原生依据：
  - `packages/coding-agent/src/modes/rpc/wire/events.ts:175`：`ttsr_triggered { rules: Record<string, unknown>[] }`，每条至少 `name`、`path`、`content`
  - `packages/coding-agent/src/modes/rpc/wire/rpc-wire.generated.ts:1213-1216`：事件类型
  - `packages/coding-agent/src/session/transcript/ttsr-notification.ts:2-6`：`NotificationRule { name, description?, content? }`
  - `packages/coding-agent/src/capability/rule.ts:51-80`：`Rule` 结构（name/path/content/description/condition/scope 等）
  - `packages/coding-agent/src/session/ttsr-coordinator.ts:583`：触发时 emit `ttsr_triggered`
  - `docs/ttsr-injection-lifecycle.md`：规则发现（`.omp/rules`、agentDir/rules、RULES.md）、默认 `ttsr.enabled=true`、`repeatMode=once`、`interruptMode=always`
  - `packages/coding-agent/src/export/ttsr-settings.ts`：`ttsr.*` 设置（OmpBuddy 已通过 omp 设置面板「上下文」暴露）

## 1. 现状与目标

- OmpBuddy `src/App.tsx` frame handler 当前忽略 `ttsr_triggered`，用户看不到规则拦截/重试发生。
- omp 在输出流命中 TTSR 规则时中断当前生成、注入规则提醒并重试；事件不持久化到会话 transcript（仅实时事件）。
- 目标：在聊天流中实时展示琥珀色事件卡，说明「规则拦截并重试」，列出命中规则并可展开注入内容；同一轮连续触发合并，避免卡片堆积；切换会话后不串会话。

## 2. 事件契约与解析

```ts
interface TtsrRule { name: string; path?: string; description?: string; content?: string; }
interface TtsrEvent { id: string; sessionId?: string; timestamp: number; rules: TtsrRule[]; }
```

- `parseTtsrTriggeredFrame(frame)`：读取 `frame.rules` 数组；跳过非对象/空 name；保留 name/path/description/content 字符串；按 `name + "\u0000" + path` 去重；无有效规则返回 `null`。
- `mergeTtsrRules(existing, incoming)`：按同一键去重，保留首次顺序；若已有规则缺少 content 而新规则有则补全。
- 事件不写入消息历史；App 在 `ttsr_triggered` 到达时追加到 `ttsrEvents`：
  - 同一 sessionId 下，距上一条事件 `< 1500ms` 视为同一轮连续触发，合并规则并刷新 timestamp；
  - 最多保留最近 20 条事件；
  - 事件带 `sessionId = currentRef.current.id || ""`；渲染时只显示当前 session 的事件。
- 切换会话/工作区时通过 sessionId 过滤，不共享事件。

## 3. GUI 设计

### 3.1 事件卡 `TtsrEventCard`

- 位置：聊天流中按事件 timestamp 与 `renderItems`（用户/助手分组）时间戳交错插入；无法比较时间时放末尾。保证重试后的新 assistant 消息出现在卡片之后。
- 样式：琥珀色边框/浅底（与 advisor catchup 警告色一致），`role="note"`。
- 头部：`ShieldAlert` 图标 + 「规则拦截」+ 规则数徽章（`N 条规则`）+ 「已中断并重试」+ 右侧「规则设置」按钮（`onOpenSettings("omp:context")`）。
- 说明文案：「输出命中 TTSR 规则，已中断当前流并注入规则提醒后重试。」
- 规则列表：每条 `<details>`，summary 显示规则名 + 路径（monospace，截断，title 完整路径）；展开显示 `content` `<pre>`（保留换行，最大高度滚动）。
- 多条规则合并到同一卡片；卡片 key 使用 event.id。

### 3.2 ChatView 集成

- 新增 `ttsrEvents?: TtsrEvent[]` prop；`timelineItems` useMemo 把事件与 `renderItems` 按 timestamp 交错。
- 滚动到底部的 effect 依赖补充 `ttsrEvents?.length`。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| 事件 rules 为空/格式错误 | 忽略，不渲染空卡片 |
| 规则缺少 path/content | 只显示可用字段；无 content 不显示展开区 |
| 超长规则内容 | `<pre>` 限高滚动，不撑破聊天区 |
| 连续多次触发 | 1.5s 内合并；超过则新卡片，最多 20 条 |
| 切换会话 | 旧 session 事件不显示；不写回历史 |
| 内核未就绪 | 不会收到事件；现有状态不变 |

## 5. 验收标准

1. 命中 TTSR 规则后，聊天流出现琥珀色「规则拦截」卡，显示规则名、路径、规则数，说明已中断并重试。
2. 展开规则可看到注入内容；长内容在卡片内滚动，不撑破布局。
3. 同一轮连续多条规则合并为一个卡片；1.5s 后新触发为新卡片。
4. 点击「规则设置」打开设置弹窗 `omp:context`（上下文 / TTSR 设置）。
5. 切换会话后旧事件卡不显示；无 `ttsr_triggered` 时聊天流无变化。
6. 普通消息、工具卡、Todo、Subagent 等现有渲染不回归。

## 6. 测试与实测计划

- 单测 `tests/ttsr.test.cjs`：解析合法/混合/空事件、去重、合并规则补全 content。
- 实机：隔离 `OB_HOME` + mock 模型（回复固定短语）+ 在 `<OB_HOME>/omp/agent/rules/ttsr-test.md` 写规则（frontmatter `condition: "Mock goal reply"`，`scope: text`），启动 `out/debug`，发消息触发 TTSR；断言 `.ttsr-card` 出现、规则名/路径/内容正确、`规则设置` 打开 `omp:context`；截图确认视觉。

## 7. 实测与复审（Gate 4-5）

- 隔离 `OB_HOME` + mock 模型（回复固定短语）+ `<OB_HOME>/omp/agent/rules/ttsr-test.md`、`ttsr-test2.md`（`condition: "Mock goal reply"`）实测：
  - `ttsr_triggered` 帧包含两条完整规则；聊天流出现 1 张 `.ttsr-card`，显示「2 条规则 / 已中断并重试」、规则名/描述/路径；
  - 展开 `<details>` 显示规则 content；
  - 点击「规则设置」打开设置弹窗并定位到「上下文」；
  - 切换会话后旧会话事件卡不显示，切回后恢复；无事件会话无卡片；
  - 截图确认琥珀色卡片布局与长路径截断正常。
- 自审：事件只实时存在（不写历史）；`sessionId` 过滤避免跨会话；连续事件 1.5s 合并并限制 20 条；解析器跳过格式错误规则；无新增依赖。

## 8. 审核修订（Gate 2）

| 议题 | 结论 |
|---|---|
| 事件不持久化 | 仅实时展示；切换会话用 sessionId 过滤，不追求刷新后恢复历史卡片 |
| 时间点插入 | `renderItems` 分组按首条时间戳比较；事件时间戳在重试新消息之前时正确插到新消息前 |
| 连续触发合并 | 参考 TUI `mergeRules` 行为，1.5s 窗口合并，限制 20 条防止无限增长 |
| 设置入口 | 不新增规则编辑器；复用现有 omp 设置 `omp:context` 的 TTSR 分组 |
