# OmpBuddy 外观主题（深浅色模式 + 内置皮肤）需求方案

- 状态：方案待评审
- 日期：2026-12-31
- 参考：WorkBuddy 5.14.1 外观设置截图、[WorkBuddy 官方系统设置文档](https://www.workbuddy.cn/docs/workbuddy/From-Beginner-to-Expert-Guide/Function-Description/Setting)、[WorkBuddy 更新日志](https://www.workbuddy.cn/docs/workbuddy/Changelog)、[36氪：WorkBuddy 越来越像 QQ 了](https://36kr.com/p/3978437628492804)、[WorkBuddy Theme Manager](https://github.com/comeonzhj/WorkBuddy-theme-skill)
- 关联代码：`src/styles/tokens.css`、`src/styles/app.css`、`src/styles/right-panel.css`、`src/styles/global-search.css`、`src/components/SettingsModal.tsx`、`src/App.tsx`、`electron/store.ts`、`electron/main.ts`、`src/lib/terminalTheme.ts`

## 1. 调研：WorkBuddy 的外观设置

### 1.1 入口与页面结构

- 设置以独立窗口打开，左侧「设置」分组第一项即「外观」；头像菜单也有「外观」快捷入口（有新主题时显示「外观上新」）。
- 页面分两块：上方「效果预览」实时展示当前主题，下方「全部主题」以卡片网格展示。
- 卡片顺序：浅色、深色、跟随系统 → 个性主题（截图中含庄周辅蝶、经典 QQ、达特茅斯之夏、美图设计室·放晴、异人之下游戏·传承、你好 Ada、同心圆等）→ 不可点击的「敬请期待」占位卡。
- 选中卡片有深色描边；主题切换即时生效、自动保存、无需重启。

### 1.2 行为规则

| 主题类型 | 行为 |
|---|---|
| 浅色 / 深色 | 固定明暗；浅色、深色、跟随系统不受套餐限制 |
| 跟随系统 | 实时跟随 OS 亮/暗切换，无需重启；重启后仍保持；预览显示当前生效的明暗；再选其它主题即退出跟随 |
| 个性主题 | 带插画背景与独立配色；右上角标注所需套餐（标准/高级/旗舰）或「永久有效 / 有效期至 …」 |
| 套餐不足 | 可点击临时预览，但不保存；离开外观页恢复原主题并提示升级 |
| 限时主题到期 | 提示「限时主题已到期」，自动切回浅色 |
| 平台差异 | 外观页仅个人版账号可见；企业版/网页版头像菜单只有浅色、深色，无「跟随系统」 |

### 1.3 借鉴与取舍

| WorkBuddy 做法 | OmpBuddy 决策 |
|---|---|
| 单一主题枚举 + 卡片选择，即时生效自动保存 | 采用，和 OmpBuddy 设置弹层的「草稿 + 保存」不同，外观页单独走自动保存 |
| 浅色/深色/跟随系统排在最前 | 采用 |
| 插画/IP 联名个性皮肤 | 改用 4 套原创内置皮肤，不使用第三方 IP、不在线下载 |
| 套餐徽标、限时有效期、临时预览、升级引导 | 不采用：OmpBuddy 无账号/订阅体系，所有主题永久免费可用 |
| 「敬请期待」占位卡 | 不采用：无明确档期的占位只会造成假功能 |
| 独立设置窗口 | 沿用 OmpBuddy 现有设置弹层，不为此改窗口架构 |
| 社区主题管理器（`theme.json + theme.css`、本地素材校验、运行期注入 CSS） | 本版不做导入/市场；但 token 分层为未来本地主题包留出结构 |

调研结论：WorkBuddy 的主题系统本质是「一个主题 = 一套完整 token 配色 + 可选装饰素材 + 预览缩略图」，浅色/深色/跟随系统也是同一选择模型下的三个特殊项。OmpBuddy 应复用这一模型，而不是把「明暗模式」和「皮肤」做成两组互相组合的设置。

## 2. 目标与非目标

### 目标

1. 全应用支持浅色、深色、跟随系统；跟随系统在运行中实时响应 OS 切换。
2. 提供 4 套原创内置皮肤，每套有独立配色与克制的装饰，不依赖网络或外部素材。
3. 设置 → 外观卡片选择即时生效、自动保存、重启保留；启动与切换无明显白闪。
4. 所有主要界面（含设置弹层、Markdown/代码块、右侧面板、终端、原生标题栏按钮）完整适配，不出现「深色里一块白」。
5. 实现成本可控：不新增依赖，主题定义集中在 token 文件与一份主题清单中。

### 非目标（本版不做）

- 自定义主题编辑器、ZIP 导入、社区市场、在线主题下载、运行期注入外部 CSS。
- 套餐/有效期/限时主题/临时预览/升级引导。
- 每工作区独立主题、按时间自动换肤、自定义强调色、字体大小/密度/圆角调节。
- 主题化内嵌浏览器 `webview` 的网页内容（第三方页面不受控）；只主题化浏览器外壳。
- 修改 omp 内核设置或 `omp:appearance` 页的含义。

## 3. 产品方案

### 3.1 设置入口与导航

- `SettingsModal` 的 OmpBuddy 原生分组顶部新增「外观」（`appearance`），排在「通用」之前，图标使用 `Palette`，与截图一致。
- 现有 omp 分组里的 `omp:appearance` 标签从「外观」改为「omp 外观」，避免两个同名入口；其内容和保存机制保持不变。
- 不新增标题栏/头像快捷入口（OmpBuddy 无头像菜单）；设置弹层本身就是入口。

### 3.2 外观页布局

```
外观                                      [x]
────────────────────────────────────────────
效果预览
┌──────────────────────────────────────────┐
│  迷你应用界面（侧栏 / 标题栏 / 消息 / 输入框） │
│  当前：跟随系统 · 浅色                     │
└──────────────────────────────────────────┘

全部主题
[浅色] [深色] [跟随系统] [竹青晨雾]
[暖纸书桌] [海盐晴空] [深海夜航]

主题更改会立即生效并自动保存。
```

- 页面打开时固定显示以上结构，不展示套餐/有效期/「敬请期待」。
- 网格默认 4 列（设置弹层内容区约 680px），窄屏用 `minmax(140px, 1fr)` 自适应；卡片缩略图 16:10，标签在缩略图下方居中。
- 卡片用同一套 token 渲染迷你线框界面（侧栏 + 两条气泡 + 输入框 + 一条强调色按钮），缩略图颜色直接来自对应主题变量，避免「缩略图与实际主题两张皮」。
- 选中态：`2px solid var(--wb-text-strong)` 外框 + 轻微外发光/勾选角标，与截图黑框一致；hover 显示边框；键盘聚焦有 `:focus-visible` 环。
- 卡片是原生 `<button role="radio" aria-checked>`，容器 `role="radiogroup"`；Tab 可达，Enter/Space 选择。
- 外观页底部不显示「取消 / 保存」按钮，改为提示文案「主题更改会立即生效并自动保存。」；关闭按钮仍只是关闭弹层。

### 3.3 主题模型

采用与 WorkBuddy 相同的**单一枚举**：`light | dark | system | <skin-id>`。

| 选项 | ID | 明暗 | 定位 |
|---|---|---|---|
| 浅色 | `light` | 固定浅色 | OmpBuddy 当前外观，作为默认值，升级不改变现有视觉 |
| 深色 | `dark` | 固定深色 | 中性深色：石墨底 + 提亮后的品牌绿，不追求纯黑 |
| 跟随系统 | `system` | 随 OS | 亮色用 `light`，暗色用 `dark`；实时切换 |
| 竹青晨雾 | `bamboo-mist` | 固定浅色 | 竹青/雾白，深玉绿强调色，延续 OmpBuddy 绿色基因；侧栏与空状态加极淡竹叶纹理 |
| 暖纸书桌 | `warm-paper` | 固定浅色 | 米纸底 + 墨褐文字 + 陶土橙强调；像纸面工作台，侧栏暖色渐变 |
| 海盐晴空 | `sea-salt` | 固定浅色 | 淡海蓝底 + 钴蓝强调；侧栏云层渐变，空状态有轻量天空装饰 |
| 深海夜航 | `deep-sea` | 固定深色 | 深海军蓝底 + 青蓝强调 + 少量暖金点缀；空状态星点/极光渐变 |

规则：

- 皮肤固定明暗，不做「皮肤 × 深浅」组合矩阵；`system` 只解析为基础浅色/深色。
- 装饰只允许出现在侧栏底部、新任务空状态、预览卡头部等非长文本区域；不允许铺在聊天正文、设置表单、代码块、弹层内容后面。
- 装饰使用仓库内 CSS 渐变或内联 SVG，不请求远程资源，不引入位图大图；缺失装饰时自动退化为纯配色皮肤。
- 皮肤是原创命名与视觉，不复刻 WorkBuddy 的 IP 角色或截图素材。

### 3.4 交互规则

1. 点击卡片：立即应用并乐观更新选中态，调用 `api.saveSettings({ theme })` 只提交主题字段；不触碰用户在其它设置页未保存的草稿，也不触发内核重启逻辑。
2. 保存成功：`settings.theme` 更新，关闭弹层/重启应用后保持。
3. 保存失败：回滚到上一次已保存的主题并 toast「保存外观失败：…」；不留半应用状态。
4. 快速连点：以最后一次点击为准；只有最新一次保存失败才回滚。
5. 选择「跟随系统」：OS 明暗变化时立即重解析并刷新界面与预览，不重载页面；切到其它主题后 OS 变化不再影响界面。
6. 外观页打开期间，OS 切换时「效果预览」实时更新，当前文案显示「当前：跟随系统 · 深色/浅色」。
7. 默认值：`theme` 缺失（旧版 `settings.json`）或值非法时归一化为 `light`，无需迁移或提升设置版本号。

## 4. 数据与 CSS 契约

### 4.1 持久化

写入现有 `<userData>/settings.json`，字段与现有 `Settings` 同级：

```json
{
  "version": 1,
  "theme": "system",
  "workspaces": [],
  "approvalMode": "write"
}
```

- 两侧类型同步：`src/types.ts` 的 `Settings` 与 `electron/store.ts` 的 `OmpBuddySettings` 都加 `theme?: ThemeId`（归一化后必有值）。
- `normalizeSettings` 白名单校验 7 个 ID：`light/dark/system/bamboo-mist/warm-paper/sea-salt/deep-sea`；非法/缺失 → `light`。
- 不新增 IPC 通道，复用 `ompbuddy:save_settings` 的部分字段合并能力。仅窗口外壳同步新增一条低风险 IPC（见 4.4）。

### 4.2 DOM 契约

根元素同时带两个属性，CSS 只依赖它们：

```html
<html data-theme="system|light|dark|bamboo-mist|..." data-mode="light|dark">
```

- `data-theme` = 用户选择；`data-mode` = 解析后的实际明暗。
- 基础 token：`:root`（浅色）与 `[data-mode="dark"]`（深色）。
- 皮肤 token：`[data-theme="<skin-id>"]` 覆盖基础 token。
- `color-scheme: light | dark` 随 `data-mode` 设置，保证原生下拉、滚动条、表单控件同步。

解析纯函数放在 `src/lib/themes.ts`：

```ts
resolveTheme(theme: ThemeId, prefersDark: boolean): { mode: "light" | "dark"; skin: SkinId | null }
```

### 4.3 Token 分层

在现有 `--wb-*` 命名上补齐语义 token；组件 CSS 只能引用 token，不直接写颜色字面量（token 文件、主题装饰 SVG、`transparent`/`currentColor` 除外）。

| 分组 | 需要的 token |
|---|---|
| 表面 | `--wb-bg-app`、`--wb-bg-sidebar`、`--wb-bg-main`、`--wb-bg-elevated`（弹层/菜单/设置）、`--wb-bg-subtle`、`--wb-bg-hover`、`--wb-bg-active`、`--wb-bg-selected`、`--wb-bg-input`、`--wb-bg-bubble`、`--wb-bg-code`、`--wb-bg-inline-code`、`--wb-bg-overlay` |
| 文字 | `--wb-text-strong/primary/secondary/tertiary/placeholder/inverse`、`--wb-on-brand` |
| 边框 | `--wb-border-subtle/default/strong/focus`、`--wb-border-code` |
| 品牌/状态 | `--wb-brand/hover/pressed/soft/soft-strong`、`--wb-danger(-soft)`、`--wb-warning(-soft)`、`--wb-success(-soft)`、`--wb-info(-soft)` |
| 代码/差异 | 语法高亮各色（comment/keyword/string/number/title/attr/name）、`--wb-diff-add-bg/text`、`--wb-diff-del-bg/text` |
| 阴影/滚动条 | `--wb-shadow-sm/md/lg/xl`、`--wb-scrollbar-thumb(-hover)` |
| 终端 | 已有 `--wb-terminal-bg/fg/cursor/selection`；主题只需覆盖这 4 个 token，ANSI 16 色沿用 `terminalTheme.ts` 内置的亮/暗两套调色板 |
| 皮肤装饰 | `--wb-skin-sidebar-art`、`--wb-skin-empty-art`（仅皮肤定义，基础主题为空） |

现状审计（实现前必须处理）：

- 合并 P15 后 `src/styles/tokens.css` 已有 `--wb-terminal-*` 四个终端 token；`app.css` 中 P15 新增的 CLI 样式引用了 `--wb-menu-bg`、`--wb-hover-bg`，两者尚未定义，本次必须补齐。
- 颜色字面量分布在约 1140 行 / 1600 条声明中：`app.css` 1001 行（521 个不同色值）、`right-panel.css` 70 行、`global-search.css` 6 行、`tokens.css` 36 行，另有 `Logo.tsx`、`PlusMenu.tsx` 等组件内联色。只换根变量会导致大量白色/浅绿孤岛，**token 迁移是深色模式的主体工作**。
- `app.css` 中 highlight.js 语法色、设置弹层 `#f3f8f4/#dcecdf`、滚动条 `rgba(20,50,30,…)`、Markdown 渐变遮罩、P15 自动化/CLI 样式等均为硬编码，需全部改为 token。
- 521 个原始色值中大量是同一语义的近似色（浅绿底、灰绿文字、灰边框）。本次把近似色收敛到统一语义 token：浅色主题保持整体观感与对比度，不要求逐值像素一致；深色与皮肤按 token 重新定义。

### 4.4 运行时与 Electron 外壳

- 渲染进程：
  - `App.tsx` 从 `settings.theme` 派生 `data-theme`/`data-mode`，用 `matchMedia("(prefers-color-scheme: dark)")` 监听 OS 变化，仅 `system` 时影响 `data-mode`。
  - 新增 `AppearancePanel` 只接收 `{ theme, effectiveMode, onSelectTheme }`，不直接碰 IPC。
  - `onSaveTheme` 在 `App.tsx` 实现乐观应用 + 部分保存 + 失败回滚，复用现有 `pushToast`；`SettingsModal` 的草稿初始化需识别「仅 theme 变化」，保留其它页未保存草稿。
- 主进程 / 外壳：
  - `createWindow` 的 `backgroundColor`、`titleBarOverlay` 已改为按当前主题解析；`ompbuddy:modal-open` 关闭弹层时恢复当前 overlay。
  - 启动时主进程在创建窗口前读取 `store.get().theme`，按 `electron/theme.ts` 设置 `nativeTheme.themeSource`（皮肤按固定明暗；`system` 用 `"system"`）和窗口底色/overlay，避免深色/深色皮肤启动白闪；preload 通过同步 IPC 读取初始主题，`src/main.tsx` 在首次 React 渲染前写入 `data-theme`/`data-mode`，首屏即使用已保存主题（`tokens.css` 的 `prefers-color-scheme` 兜底只覆盖脚本执行前的空白页面）。
  - 新增 `ompbuddy:appearance:set`（preload + bridge 暴露 `setAppearance(theme)`）：渲染层应用 `data-theme`/`data-mode` 后只发送 `{ theme }`；主进程校验 `theme` 在 7 个 ID 内，由 `electron/theme.ts` 解析外壳色并更新 `setBackgroundColor` 与 `titleBarOverlay`，同时把 `nativeTheme.themeSource` 恢复为 `"system"`，保证渲染层 `matchMedia` 始终反映真实 OS 明暗。主进程记住当前 overlay，`modal-open` 关闭时恢复当前颜色；`system` 下监听 `nativeTheme.updated` 同步窗口外壳。
  - 校验失败走 `IpcResult` 错误，不崩溃、不影响页面主题。

### 4.5 终端与其它特例

- 合并后的 `src/lib/terminalTheme.ts` 已有 `buildTerminalThemeFromVars`（读 `--wb-terminal-*` 并自动选择亮/暗 ANSI 调色板）与 `observeTerminalTheme`；`CliSessionView` 已监听主题变化并更新 `term.options.theme`。
- 已在 `TerminalTab` 增加同样的 `observeTerminalTheme` 订阅，并在 `tokens.css`/`themes.css` 提供 `--wb-terminal-*` 的亮/暗/皮肤取值（保持会话与滚动缓冲，不重建终端）。
- 已通过 token 为 `Logo.tsx` 外圈增加 1px 浅色描边/底托，保持品牌图形不变。
- 内嵌浏览器 `webview` 内容不改；浏览器外壳（Tab 栏、地址栏、按钮）随主题。
- 现有全局搜索遮罩、所有弹窗（Group/ModeSwitch/BranchSwitch/Extension/WorktreeCleanup/Toast/菜单）与右侧面板必须纳入 token 覆盖清单。

## 5. 文件改动清单

| 文件 | 改动 |
|---|---|
| `src/types.ts`、`electron/store.ts` | 增加 `ThemeId` 与 `theme` 字段、默认值、白名单归一化；两侧同步 |
| `src/lib/themes.ts`（新） | 主题清单（顺序、名称、类型、固定明暗、卡片色板）、`resolveTheme`、`isThemeId` |
| `src/components/AppearancePanel.tsx`（新） | 效果预览 + 全部主题网格 + 自动保存提示 |
| `src/components/SettingsModal.tsx` | 新增 `appearance` 分区与导航项；`omp:appearance` 改名；外观页隐藏保存/取消底栏 |
| `src/App.tsx` | 应用主题到 DOM、监听系统明暗、乐观保存/回滚、同步窗口外壳、传入 `AppearancePanel` |
| `src/styles/tokens.css` | 扩展语义 token、浅/深基础色板 |
| `src/styles/themes.css`（新） | 4 套皮肤覆盖与装饰；`src/main.tsx` 引入 |
| `src/styles/app.css`、`right-panel.css`、`global-search.css` | 颜色字面量迁移为 token（保留阴影、数据可视化与文件类型图标等少量例外） |
| `src/styles/appearance.css`（新） | 外观页效果预览、主题卡片网格与选中/聚焦样式 |
| `electron/theme.ts`（新） | 主进程主题白名单、固定明暗、窗口外壳色表 |
| `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts` | 启动主题解析、动态 titleBarOverlay/backgroundColor、`ompbuddy:appearance:set` |
| `src/components/right-panel/TerminalTab.tsx` | 复用 `observeTerminalTheme` 实现主题切换热更新（`CliSessionView` 已具备） |
| `src/components/Logo.tsx` | 深色底可辨识处理 |
| `tests/theme.test.cjs`（新）、`tests/core.test.cjs` | 主题解析、非法值回退、settings 归一化用例 |

## 6. 边界与错误处理

| 场景 | 行为 |
|---|---|
| 旧 settings.json 无 `theme` | 按 `light` 启动，不重写其它字段 |
| `theme` 为未知皮肤 ID | 归一化为 `light`；渲染层不读取未知 ID 的 CSS |
| 保存失败/磁盘只读 | 回滚 UI 与窗口外壳到上一已保存主题，toast 错误 |
| 快速连点多个主题 | 以最后选择为准；旧请求不覆盖新选择 |
| 系统明暗切换但当前非 `system` | 忽略，不改变界面 |
| 皮肤模式下 OS 明暗切换 | 忽略（皮肤固定明暗） |
| 弹层打开时切换主题 | 弹层本身即时换色；关闭时标题栏 overlay 恢复为新主题色 |
| 主题切换时终端已打开 | 更新 xterm 配色，不重建会话、不清屏 |
| 装饰 SVG 缺失/加载失败 | 退化为纯配色皮肤，不出现破图/布局偏移 |
| 启动即为深色或深色皮肤 | 窗口底色与 `themeSource` 预先置暗，无白色闪屏 |
| 窗口最小化/最大化按钮 | 符号色随 `data-mode` 与皮肤侧栏色更新，保持可辨识 |

## 7. 验收标准

### 功能

1. 设置弹层左侧出现「外观」且排第一；原 `omp:appearance` 显示为「omp 外观」，在 omp 设置下仍可正常读写。
2. 外观页显示「效果预览」与 7 张主题卡（浅色、深色、跟随系统、竹青晨雾、暖纸书桌、海盐晴空、深海夜航）；无套餐/有效期/「敬请期待」元素。
3. 点击任一张卡：整个应用即时切换，弹层保持打开，无需点保存；`settings.json` 的 `theme` 立即更新；重启后恢复同一主题；其它页未保存草稿不被提交。
4. 「跟随系统」：OS 亮/暗与应用一致；应用运行中切换 OS 明暗，界面与预览立即同步且无需重启；切换到固定主题后 OS 切换不再影响界面。
5. 写入主题失败时回滚到上一主题并提示错误；非法/缺失 `theme` 回退 `light`。
6. 选中卡片有明确描边与 `aria-checked`，键盘可聚焦并选择。

### 视觉与覆盖

7. 7 个主题分别检查：应用框架、标题栏、侧栏、新任务页、聊天消息/工具卡/Markdown/代码块/差异、输入框与菜单、右侧面板、终端、全局搜索、设置弹层全部页签、各类对话框、Toast、滚动条、原生表单控件；不存在浅色孤岛或不可读文字。
8. 对比度：正文/按钮/状态文字 ≥ 4.5:1，大号文字与图标 ≥ 3:1，焦点环与选中态清晰可见；OmpBuddy Logo 在深色与深海夜航下可辨识（装饰性分隔边框沿用现有轻量风格，不强制 3:1）。
9. 除 `tokens.css`、`themes.css`、装饰 SVG、`box-shadow`/`text-shadow` 的黑色 alpha 阴影、数据可视化色（`.context-usage-*` 分段、自动化图表）与文件类型图标色外，`src/styles` 与组件样式无颜色字面量（`transparent`/`currentColor` 除外）。
10. 深色与深海夜航：启动无白闪；原生标题栏最小化/最大化/关闭符号、窗口底色、弹层关闭后的 overlay 颜色正确。
11. 已打开右侧终端/CLI 终端切换主题后配色立即变化，会话内容与滚动位置不丢失；内嵌浏览器网页内容不受影响。
12. 浅色主题与当前版本逐屏对比无肉眼可见的配色回归。

### 验证命令与实机冒烟

- `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`。
- 新增测试覆盖：`resolveTheme` 对 7 个 ID × OS 亮/暗的解析；主/渲染主题表同步；`normalizeSettings` 对缺失/合法/非法 `theme` 的处理；外观页主题顺序与色板格式；`SettingsStore` 持久化。
- 实机冒烟（隔离 `OB_HOME`、`npm run dev`）：
  - 7 个主题逐一点选 → 截图 → 重启回显；
  - 「跟随系统」下切换 Windows 应用/系统明暗，观察即时变化与预览；
  - 深色 + 打开终端 + 打开设置弹层 → 切换皮肤 → 关闭弹层，检查终端与标题栏；
  - 关闭写权限或模拟保存失败，确认回滚与 toast；
  - 分别在浅色/深色皮肤下检查长时间聊天、设置长表单、全局搜索、文件预览与代码块。

## 8. 实施顺序与风险

1. **M1 Token 基础**：扩展 `tokens.css`、新增深色色板；迁移 `app.css` / `right-panel.css` / `global-search.css` 颜色字面量，浅色视觉不回归。
2. **M2 深浅色 + 设置页**：主题字段/解析/持久化；外观页（预览 + 3 个基础卡）；系统跟随；乐观保存/回滚；主进程外壳与启动无闪。
3. **M3 皮肤**：4 套皮肤 token、装饰、缩略图；检查对比度与内容区可读性。
4. **M4 收口**：终端热更新、Logo、所有弹层/菜单/边角覆盖检查、测试与实机冒烟。

主要风险：

- **颜色迁移量大**：合并后 app.css 约 1001 行 / 521 个色值、right-panel.css 70 行、global-search.css 6 行；已用属性+色相/明度分类的 codemod 一次性映射，再人工修正语义误判并收敛近似色。
- **启动闪白 / 标题栏不同步**：主进程初始化时机、`ompbuddy:modal-open` 恢复逻辑、`nativeTheme.themeSource` 三处都要按主题处理，不能只靠渲染层 CSS。
- **浅色回归**：当前浅色就是基线，迁移时近似色收敛到统一语义 token，允许轻微色差但不改布局/信息层级。
- **皮肤范围蔓延**：固定明暗、无外部导入、无深浅组合；若后续要「皮肤支持深浅双版」或「导入主题包」，另立需求并补安全校验（本地资源、路径穿越、CSS 作用域）。
