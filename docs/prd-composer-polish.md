# OmpBuddy 输入与消息增强 接入需求文档（P10）

- 状态：已审核，已合并（`75c5713`，见 `docs/feat-plan.md` P10）
- 范围：Composer 增加 magic keyword 快捷 chip（`ultrathink`/`chillax`/`orchestrate`/`workflowz`/`jevify`），在光标/选区处插入并可原生撤销；消息（用户纯文本、assistant Markdown 文本与行内代码）及工具卡参数/输出中的内部 URL 渲染为可点击芯片（点击复制 URL；`skill://`/`memory://`/`agent://` 可打开对应面板），外部链接保持原逻辑，无 URL 文本不变
- 对齐：vendored omp 19.8.16
- omp 依据：
  - `vendor/oh-my-pi/docs/magic-keywords.md`：关键词必须独立小写词；`ultrathink`、`chillax`、`orchestrate`、`workflowz`、`jevify`；隐藏 notice 注入由内核完成，GUI 只负责插入可见关键词
  - `vendor/oh-my-pi/README.md` §17：内部 URL scheme；本 Plan 覆盖 `pr://`、`issue://`、`agent://`、`skill://`、`memory://`、`conflict://`、`ssh://`
  - 现有渲染：`Markdown.tsx` 用 `ReactMarkdown` + 自定义 `a`/`code`/`img`，外部链接走 `api.openExternal`；用户消息为纯文本 `msg-user-text`；`ToolCard.tsx` 参数/输出为 `<pre>` 纯文本
- 关联代码：新增 `src/lib/magicKeywords.ts`、`src/lib/internalUrls.ts`、`src/components/InternalUrl.tsx`、`tests/composer-polish.test.cjs`；修改 `src/components/Composer.tsx`、`src/components/Markdown.tsx`、`src/components/ToolCard.tsx`、`src/components/ChatView.tsx`、`src/App.tsx`、`src/styles/app.css`

## 1. Magic keywords

- `MAGIC_KEYWORDS`：5 个词（word、说明）；Composer 在输入框上方显示 `.composer-keywords` 行，每个词一个 `.magic-keyword-chip` 按钮（title 说明效果）。
- 插入逻辑（纯函数 `insertMagicKeyword(value, start, end, word)`）：
  - 在 `selectionStart`/`selectionEnd` 处替换选区；
  - 左侧紧邻非空白字符时补一个空格；右侧紧邻非空白字符时补一个空格；位于末尾时补尾随空格；
  - 返回 `{ value, caret }`（caret 在插入内容末尾）。
- Composer 使用 `textareaRef` + `document.execCommand("insertText")` 执行插入以保留浏览器原生撤销栈；失败时回退到 `onChange(result.value)` 并恢复选区；插入后聚焦输入框。
- 验收：空输入、词中、行首/行尾、已有空格、选区替换均正确；Ctrl+Z 可撤销。

## 2. 内部 URL 芯片

- 纯函数 `parseInternalUrls(text)`：识别独立边界（前面不是字母/数字/下划线）的 `scheme://...`（scheme 仅 `pr|issue|agent|skill|memory|conflict|ssh`），遇到空白/`<>"'` 结束；去掉尾部常见标点 `.,;:!?)]}` 并保留在文本段；返回 text/url 段；`isInternalUrl(text)` 判断整串是否为单个内部 URL。
- `InternalUrlChip`：
  - 按钮显示完整 URL；点击复制到剪贴板（`navigator.clipboard.writeText`）；
  - 调用 `onOpenInternalUrl(url)`；返回 `true` 时 toast「已打开面板并复制 …」，否则「已复制 …」；复制失败 toast error；
  - 无回调时仍可复制。
- `InternalUrlText`：按 `parseInternalUrls` 渲染纯文本 + chip；无 URL 时直接返回原文（保持纯文本）。
- 接入点：
  1. 用户消息 `msg-user-text` 用 `InternalUrlText`；
  2. `Markdown`：
     - `markdownUrlTransform` 允许内部 URL 通过；
     - remark 插件把普通文本节点中的内部 URL 转为 `link` 节点（跳过 code/inlineCode/link/html）；
     - 自定义 `a`：内部 URL 渲染 `InternalUrlChip`，外部链接保持 `api.openExternal`；
     - 自定义 `code`：非块级且内容为内部 URL 时渲染 `InternalUrlChip`；
  3. `ToolCard` 参数/输出 `<pre>` 内用 `InternalUrlText` 渲染 chip。
- App `openInternalUrl(url)`：
  - `skill://` → 切到能力中心 skills tab 并刷新；
  - `memory://` → 打开设置 `omp:memory`（记忆中心）；
  - `agent://<id>` → 若当前子代理存在则选中并打开其面板；
  - 其余（`pr://`/`issue://`/`conflict://`/`ssh://`）仅复制，返回 false。
- 通过 `ChatView` props `onOpenInternalUrl` 向下传递至 Markdown、ToolCard、用户消息；`onToast` 已有。

## 3. 错误与边界

| 场景 | 行为 |
|---|---|
| 文本无内部 URL | `InternalUrlText` 原样输出文本；Markdown 不产生额外节点 |
| URL 后紧跟中文标点/逗号/右括号 | URL 正确截断，标点留在文本中 |
| URL 在 Markdown 行内代码/代码块 | 行内代码渲染 chip；代码块不处理（避免破坏代码） |
| URL 在 Markdown 普通文本 | remark 插件转 link 后由 `a` 渲染 chip |
| 外部 http(s) 链接 | 仍调用 `api.openExternal`，不渲染内部 chip |
| 剪贴板失败 | 仍尝试打开面板（若支持），toast 提示复制失败 |
| agent:// 不存在于当前子代理 | 仅复制，toast「已复制 …」 |
| Composer 未聚焦/无选区 | 使用 textarea 当前选区或末尾；插入后聚焦并定位 caret |
| 撤销 | 使用 execCommand insertText 保留原生 undo；测试 Ctrl+Z 恢复 |

## 4. 验收标准

1. Composer 显示 5 个关键词 chip；点击在光标处插入，自动补空格、替换选区；Ctrl+Z 可撤销。
2. 用户消息、assistant 普通文本/行内代码、工具卡参数/输出中的 7 类内部 URL 渲染为 chip；点击复制并 toast；skill/memory/agent 打开对应面板。
3. 外部链接仍走 `api.openExternal`；无 URL 文本渲染不变。
4. 纯函数单测覆盖插入逻辑与 URL 解析边界；`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 PB_HOME 实机验证并截图。

## 5. 实测计划

- 单测 `tests/composer-polish.test.cjs`。
- 实机：隔离 PB_HOME + mock 会话（含用户消息中的 `pr://owner/repo/12`、assistant Markdown 普通文本 `agent://worker-1` 与行内代码 `memory://root/MEMORY.md`、工具卡输出 `conflict://2`/`skill://demo`）：
  - 点击 Composer chip 插入关键词，Ctrl+Z 撤销；选中间文本点击 chip 替换并补空格；
  - 点击内部 URL chip 复制并 toast；点击 `skill://` chip 打开能力中心 skills；点击 `memory://` 打开设置记忆中心；`agent://` 无子代理时仅复制；
  - 点击外部 `https://example.com` 链接仍走 openExternal（可用外部浏览器/日志确认）；
  - 截图确认视觉。
