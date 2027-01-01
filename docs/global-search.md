# 全局搜索（复刻 WorkBuddy 左上角搜索）

状态：已按本方案实施（P0 + P1）。

## 目标

参考 WorkBuddy 5.14.2 左上角搜索的交互与检索逻辑，在 OmpBuddy 内提供 `Ctrl/Cmd+K` 全局搜索：

- 单窗口 Modal（复刻 WorkBuddy 的 `GlobalSearchModal` 路径，不新开 BrowserWindow）。
- 分类：全部 / 会话 / 分组 / 文件 / 能力；`全部` 每组最多 3 条，单分类最多 50 条。
- 会话支持标题 + 会话正文（JSONL 中 user/assistant 文本）检索，命中给出摘要与高亮。
- 最近访问（空关键词时展示）、键盘导航、IME 守卫、唯一精确匹配 `bestMatch`。
- 打开结果：会话 → 打开会话并用 `ChatSearch` 定位关键词；分组 → 选中并展开；文件 → 右侧面板打开；能力 → 能力视图打开详情。

## 对初始方案的修正

1. **文件与能力分类限定当前工作区**：OmpBuddy 的右侧面板与能力视图按当前工作区组织，跨工作区打开文件需要切换会话/工作区，交互复杂且扫描成本高；文件/能力搜索只针对 `currentWorkspace`（会话工作区 / 当前分组工作区）。
2. **文件搜索只匹配文件名/相对路径**，不做文件内容检索；遍历复用 `IGNORED_DIR_NAMES` 并额外跳过常见构建/缓存目录，单工作区最多 2000 项。
3. **分组搜索排除默认工作区**（与侧边栏一致：默认工作区任务平铺，不渲染为分组）；分组结果点击只负责选中并展开分组，不自动新建任务。
4. **最近访问存储在主进程** `<userData>/search-recent.json`，最多 20 条，原子写；任务结果打开前写入，空关键词时读取。
5. **正文检索不引入 SQLite/ripgrep 依赖**：主进程 Node 流式扫描最近 200 个会话，3s 截止，结果缓存 5s；历史规模变大后再考虑持久化索引。
6. **移除侧边栏内联 `.sidebar-search`**：左上角按钮与 `Ctrl/Cmd+K` 统一打开全局搜索 Modal；状态/时间筛选弹层保留。

## WorkBuddy 实现要点（分析结论）

- 入口：会话列表顶栏搜索按钮（`SidebarTopbarActions`）+ 快捷键 `open-global-search`（Win `Ctrl+K` / Mac `Cmd+K`，可编辑，旧 ID `open-search` 映射）。
- 窗口：`windows.open({ appId: "global-search" })`，`utility` preset，`800×640`（最小同尺寸），单实例；主窗口通过 `wb:global-search:seed` 投递 `{keyword, tab, conversationId, nonce}`；非窗口环境退化为同尺寸 `GlobalSearchModal`。
- 结果回传：搜索窗口 emit `wb.search.openAnchor` / `openUrl` / `openSpaceNewTask`，聚焦主窗口并关闭自己；主窗口监听事件导航。
- 面板：`GlobalSearchProvider` + `GlobalSearchPanel`；搜索框、分类 Tabs、分组结果、`bestMatch`、最近访问、底部快捷键提示；150ms 防抖、IME 守卫、请求序号丢弃过期响应、键盘导航（↑↓/Enter/Ctrl+Tab/Esc）。
- 后端：`DesktopSearchRepo` + `SearchProviderRegistry` 并发 `TaskSearcher` / `ArtifactSearcher` / `CollabSearcher`；匹配等级 `EXACT 1 / PREFIX 2 / PHRASE 3 / PARTIAL 4 / METADATA 5 / CONTENT 6`；排序 `matchLevel` 升序 → `score` 降序；全局唯一 `EXACT` 作为 `bestMatch`。
- TaskSearcher：SQLite 标题 `LIKE`（limit 200）+ ripgrep 扫 JSONL 正文（fixed-strings、ignore-case、max-count 50、3s early-stop、5s 缓存）；回读匹配记录、清理 system 标签、二次校验、40/160 窗口摘要；权重 title .35 / content .25 / recency .15 / ownership .10 / frequency .10 / status .05。
- 最近访问：`recent-visits.json` 最多 30 条，置顶去重、原子写、pin 优先 + 类别多样化；UI 取前 10。

## OmpBuddy 实现

### 主进程 `electron/search.ts`

- 类型：`SearchCategory = "task" | "group" | "file" | "capability"`，`SearchRequest` / `SearchResult` / `SearchGroup` / `SearchResponse` / `SearchVisit`。
- `SearchService`：
  - `query(request)`：关键词 `trim` 后为空直接返回空 groups；并发运行分类 searcher（失败隔离）；组装 groups（all 每组 3 条、单分类 50 条、`total`/`hasMore`/`displayTotalFloor`）；唯一 `EXACT` 作为 `bestMatch`。
  - `recent()`：读取最近访问，过滤已删除会话/已移除分组，用当前会话刷新标题/状态/更新时间。
  - `trackVisit(visit)`：置顶去重、`visitCount` 累加、原子写。
  - `invalidate()`：会话重命名/删除/改分组/状态变更后清空会话缓存与正文缓存。
- 会话元数据：`listSessions()` 2s TTL 缓存。
- TaskSearcher：
  - 标题：`classifyTitleLevel`（相等/前缀/包含/全 token 或单 CJK 字符）。
  - 正文：最近 200 个会话、按 `updatedAt` 倒序、并发 4、逐行读 JSONL；仅 `type:"message"` 且 role 为 `user`/`assistant` 的 text block；清理 `<system-reminder>`、`<image_local_path>`，`<user_query>` 取内部文本；单行上限 512KiB；3s 截止；单会话最多 3 条命中；结果缓存 5s。
  - 摘要：`buildSummary` 取首个命中前 40 / 后 160 字符窗口并调整高亮 ranges。
  - 评分：title .35 / content .25 / recency .15 / ownership .10 / frequency .10 / status .05；片段权重 user 1 / assistant .6；单 CJK ×.5；状态映射 `working 1 / completed .7 / pending|planning .5 / failed .3`。
  - 结果 `anchor` 带 `sessionId/sessionFile/cwd/groupCwd/messageId/matchKeyword`；`matchKeyword` 只在正文命中时携带。
- GroupSearcher：`workspaces` 排除默认工作区；匹配分组名（`workspaceNames` 或 basename）与路径；`meta.taskCount`、`meta.updatedAt`；评分 title .6 + recency .2 + pinned .1 + taskCount .1。
- FileSearcher（当前工作区）：文件名/相对路径匹配；跳过 `.git`、`node_modules`、`dist`、`build`、`out`、`target`、`vendor`、`venv`、`.next`、`coverage`、`tmp`、`temp`、`logs`；最多 2000 项 / 50 条结果。
- CapabilitySearcher（当前工作区）：复用 `listCapabilities()` 快照；匹配 skill/expert/connector 名称与描述；`anchor { capabilityKind, name }`。
- RecentVisitsStore：`<userDataDir>/search-recent.json`，最多 20 条，临时文件 + rename 原子写，损坏回退空数组。
- 校验：关键词最大 200 字符；category 白名单；limit 夹取 1..50。

### IPC / 桥接

- `ompbuddy:search:query` (`SearchRequest` → `SearchResponse`)
- `ompbuddy:search:recent` (→ `SearchVisit[]`)
- `ompbuddy:search:track-visit` (`SearchVisitInput` → `null`)
- 统一 `IpcResult<T>`；`electron/preload.ts`、`src/bridge.ts`、`src/types.ts` 同步类型。

### 渲染进程

- `src/components/GlobalSearch.tsx`：
  - `modal-overlay` 遮罩 + `800×640`（`min(800px, calc(100vw - 48px))` × `min(640px, calc(100vh - 96px))`）面板。
  - 顶部搜索框（自动聚焦、清空按钮）+ Tabs（全部/会话/分组/文件/能力）+ 底部快捷键提示。
  - 空关键词：最近访问（最多 10 条）或引导态；有关键词：loading / bestMatch + 分组 / 空态 / 错误重试。
  - 结果行：分类图标、标题/摘要 `<mark>` 高亮、状态/时间/工作区元信息；hover/选中态。
  - 键盘：↑↓ 循环、Enter 打开、Ctrl+Tab 切分类、Esc 关闭；IME composition 守卫；选中项滚动到可视区。
  - 打开前 `searchTrackVisit`；打开后关闭 Modal。
- `src/lib/globalSearch.ts`：`normalizeGroups`、`buildFlatItems`、`flatItemKey`、`cycleTab` 等纯函数。
- `src/App.tsx`：
  - `globalSearchOpen` 状态；`TitleBar` 搜索按钮与 `Ctrl/Cmd+K` 打开 Modal。
  - 移除 `sidebarSearch` / `openSearch` 侧边栏展开逻辑及 `Sidebar` 的 `searchOpen/onCloseSearch` props。
  - 结果处理：
    - `task`：`openSession`；有 `anchor.matchKeyword` 时设置 `chatSearchSeed`。
    - `group`：显示侧边栏、选中工作区、展开分组（`Sidebar` 增加 `expandWorkspaceToken`）。
    - `file`：设置右侧面板打开请求（`RightPanel` 增加 `openFileRequest`），打开右侧面板。
    - `capability`：切到 `skills` 视图、聚焦对应 tab、传入详情请求（`CapabilitiesView` 增加 `focusRequest`）。
- `src/components/ChatView.tsx` / `ChatSearch.tsx`：新增 `seed?: { keyword: string; nonce: number }`，打开搜索条并跳到首个命中；会话切换时清理。
- `src/styles/global-search.css`：复用 `--wb-*` token。

## 实施顺序

1. `docs/global-search.md`（本文档）。
2. `electron/search.ts` + `tests/search.test.cjs`。
3. `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`。
4. `src/lib/globalSearch.ts`、`src/components/GlobalSearch.tsx`、`src/styles/global-search.css`、`src/main.tsx`。
5. `src/App.tsx`、`TitleBar.tsx`、`Sidebar.tsx`、`ChatView.tsx`、`ChatSearch.tsx`、`RightPanel.tsx`、`CapabilitiesView.tsx`、`app.css`。
6. 验证：`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`，`npm run dev` 手动冒烟。

## 验收

- `Ctrl/Cmd+K` 或左上角搜索按钮打开 Modal，输入框自动聚焦；IME 组合输入期间不触发查询；150ms 防抖。
- 空关键词展示最近访问；无记录展示引导；最近访问跨重启保留，已删除会话/分组被过滤。
- 标题 exact/prefix/phrase/partial 与会话正文命中均返回结果；摘要与高亮正确；system-reminder 等标签不参与匹配。
- `全部` 每组最多 3 条并显示“查看全部”；单分类最多 50 条；唯一精确匹配显示 bestMatch。
- ↑↓/Enter/Ctrl+Tab/Esc 键盘操作正常；选中项自动滚动；Esc 关闭后焦点回到触发按钮。
- 打开会话会加载会话并用 `ChatSearch` 定位关键词；分组结果展开并选中；文件结果在右侧面板打开；能力结果切到能力视图并打开详情。
- `tests/search.test.cjs` 覆盖匹配等级、正文提取/清理、摘要高亮、评分/排序、bestMatch、分组组装、最近访问存储与请求校验。

## 已知取舍

- 不新开独立窗口：应用失焦时无系统级全局热键；OmpBuddy 单窗口形态下可接受。
- 正文检索为有界流式扫描（200 会话 / 3s / 5s 缓存），历史规模很大时应升级为持久化索引。
- JSONL 格式归 omp 所有，解析防御式处理；只索引 user/assistant 文本。
- 文件搜索只覆盖当前工作区文件名/路径；不做全工作区、不做内容检索。
