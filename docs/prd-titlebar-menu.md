# OmpBuddy 左上角文字菜单收进菜单图标 需求方案

- 状态：已审核，已实施并实机验证
- 范围：标题栏左上角（`TitleBar`）的 4 个文字菜单（编辑/窗口/帮助/关于）收进一个菜单图标（汉堡图标）；参考 opencode 左上角：图标位于最左，点击弹出带品牌标题（OmpBuddy）与 4 个一级菜单项（带右箭头）的菜单面板，悬停/点击/键盘展开二级子菜单；保留现有左上角图标入口（侧边栏开关、搜索、筛选；侧边栏隐藏时的展开侧边栏、新建任务）与侧边栏品牌区不动
- 对齐：`src/components/TitleBar.tsx` 现有菜单定义/编辑命令/焦点捕获/快捷键语义；不改 Electron、IPC、omp 内核、Sidebar、设置、筛选弹层与全局搜索
- 关联代码：`src/components/TitleBar.tsx`、`src/styles/app.css`、`docs/prd-titlebar-menu.md`

## 1. 背景与目标

现状（实测截图 + 代码）：标题栏左上角依次为 3 个图标按钮（收起侧边栏 / 搜索 / 筛选），右侧是 4 个文字菜单按钮 `编辑(E) 窗口(W) 帮助(H) 关于(A)`（`TitleBar.tsx:586-664`，CSS `.titlebar-menus` `app.css:270-308`）。文字菜单占宽度、视觉噪点多；opencode 左上角用单个汉堡菜单图标承载所有菜单。

目标：

1. 标题栏最左新增菜单图标按钮（`Menu` 图标，样式同现有 `.titlebar-icon-btn`），点击弹出单列菜单面板：顶部品牌标题 `OmpBuddy`（对应 opencode 截图的 `OpenCode` 标题），下方 4 个一级菜单项（编辑 / 窗口 / 帮助 / 关于），每项右侧 `ChevronRight` 箭头。
2. 一级菜单项悬停/点击/键盘展开右侧子菜单，子菜单内容与现有 4 个菜单完全一致（编辑命令、关闭窗口、帮助项、关于/退出、分隔线、快捷键提示、Alt 助记符下划线）。
3. 保留现有左上角图标入口与全部行为：侧边栏开关、搜索（Ctrl+K）、筛选弹层（状态/时间/重置）；侧边栏隐藏时的展开侧边栏与新建任务。
4. 保留现有键盘与焦点语义：Alt+E/W/H/A 打开对应子菜单、F10 聚焦菜单按钮、子菜单内上下/Home/End/Enter/Space/字母助记符/Escape、点击外部关闭、编辑命令前捕获焦点并在执行前恢复（保持输入框选区/undo 等行为）。

非目标：

- 不新增菜单项（不加 opencode 的文件/视图/转到），不改任何菜单项动作与快捷键。
- 不改 Sidebar、App 状态、IPC、omp 内核、筛选弹层、全局搜索。
- 不做二级子菜单再嵌套、不做鼠标移出自动关闭（保持现有点击外部/Escape/执行项关闭）。
- 不引入新依赖（`lucide-react` 已有 `Menu`、`ChevronRight`）。

## 2. 现状与代码证据

| 元素 | 位置 | 说明 |
|---|---|---|
| 标题栏左侧图标组 | `TitleBar.tsx:465-584` | `sidebarVisible`：PanelLeft（收起侧边栏）、Search（搜索）、Filter（筛选弹层）；隐藏时：PanelLeftOpen（展开侧边栏）、SquarePen（新建任务） |
| 文字菜单栏 | `TitleBar.tsx:586-664` | `.titlebar-menus[role=menubar]` 渲染 4 个 `.titlebar-menu-btn`，每个展开 `.titlebar-dropdown`（role=menu） |
| 菜单数据 | `TitleBar.tsx:187-264` | `MenuId = "edit" \| "window" \| "help" \| "about"`；items 含 `accelerator`/`editCommand`/`action`/`divider` |
| 焦点捕获/恢复 | `TitleBar.tsx:126-175` | 打开菜单前记录输入框/可编辑区选区；编辑命令执行前恢复 |
| 全局快捷键 | `TitleBar.tsx:286-321` | Alt+字母打开对应菜单；F10 聚焦第一个菜单按钮；Alt 显示助记符下划线 |
| 菜单键盘导航 | `TitleBar.tsx:330-455` | 菜单按钮左右循环、子菜单上下/Home/End/Enter/Space/Escape/左右循环/字母助记符 |
| 样式 | `app.css:109-396`、`app.css:4302-4305` | `.titlebar-left` / `.titlebar-menus` / `.titlebar-menu` / `.titlebar-menu-btn` / `.titlebar-dropdown*` |

## 3. 方案

### 3.1 结构与布局

- `.titlebar-left` 最左新增 `.titlebar-menu-wrap`（`position: relative; height: 100%; display: flex; align-items: center`），内含：
  - 菜单按钮 `.titlebar-icon-btn`（`Menu size={16}`，`title="菜单"`、`aria-label="菜单"`、`aria-haspopup="menu"`、`aria-expanded={menuOpen}`，打开时 `is-active`）。
  - 面板 `.titlebar-menu-panel`（`role="menu"`、`tabIndex={-1}`，绝对定位在按钮下方 `top: 27px; left: 0`，宽 200px）：
    - 标题 `.titlebar-menu-heading`：`OmpBuddy`（只读，样式同 opencode 的 `OpenCode` 灰字）。
    - 4 个一级项 `.titlebar-menu-row`（`role="menuitem"`、`aria-haspopup="menu"`、`aria-expanded`，左侧 `formatMenuLabel(menu.label)`，右侧 `ChevronRight size={14}`）。
    - 当前展开的一级项下方渲染 `.titlebar-dropdown`（复用现有子菜单样式与 `titlebar-dropdown-item` 等类名；相对面板定位到右侧：`top: -1px; left: calc(100% + 6px)`）。
- 菜单按钮之后保留现有图标入口不变（顺序：菜单、侧边栏开关、搜索、筛选；侧边栏隐藏时：菜单、展开侧边栏、新建任务）。
- 删除 `.titlebar-menus` 文字菜单栏及其样式（`.titlebar-menus`、`.titlebar-menu`、`.titlebar-menu-btn`、`.titlebar-menus.mnemonics-visible ...` 与皮肤覆盖行）。

### 3.2 交互

- 点击菜单按钮：切换面板；打开时聚焦面板容器，`menuFocusIndex=0`；关闭（再次点击）恢复捕获焦点。
- 悬停一级项：展开该项子菜单（与 opencode/VS Code 行为一致）；点击一级项：展开并聚焦子菜单。
- 子菜单项点击：编辑命令走现有 `api.editCommand` + 恢复焦点；其余走现有 `action`；随后关闭整个面板。
- 点击面板/子菜单外部或全局 Escape：关闭面板、子菜单、筛选弹层并清空焦点捕获（现有逻辑）。
- 编辑命令执行前恢复捕获焦点（现有 `handleItemActivate` 逻辑保留）。

### 3.3 键盘

| 位置 | 按键 | 行为 |
|---|---|---|
| 菜单按钮 | Enter / Space / ArrowDown | 打开面板（无子菜单，聚焦面板） |
| 菜单按钮 | Escape | 关闭并恢复焦点 |
| 全局 | Alt+E / Alt+W / Alt+H / Alt+A | 打开面板并直接展开对应子菜单、聚焦子菜单（保留原语义） |
| 全局 | F10 | 聚焦菜单按钮 |
| 面板 | ArrowDown / ArrowUp / Home / End | 在 4 个一级项间移动焦点（循环） |
| 面板 | Enter / Space / ArrowRight | 展开当前一级项子菜单并聚焦 |
| 面板 | Escape | 关闭面板并恢复焦点 |
| 子菜单 | ArrowDown / ArrowUp / Home / End / Enter / Space / 字母助记符 | 与现有一致 |
| 子菜单 | ArrowLeft | 收起子菜单，焦点回到面板对应一级项 |
| 子菜单 | ArrowRight | 切换到下一个一级项子菜单（循环） |
| 子菜单 | Escape | 关闭面板并恢复焦点 |

### 3.4 状态与实现要点

- `TitleBar` 内部状态：`menuOpen: boolean`（面板）、`openSubmenu: MenuId | null`（子菜单）、`menuFocusIndex: number`（一级项焦点）、`focusedIndex: number`（子菜单项焦点）；移除 `menuButtonRefs` 与 `cycleMenuButton`，改为单 `menuButtonRef` + `cycleSubmenu`。
- 打开面板/切换子菜单的 effect：子菜单非空时聚焦子菜单并定位首个可用项；否则聚焦面板。
- 面板与子菜单的 keydown 处理器都判断 `event.target === event.currentTarget`，避免子菜单事件冒泡被面板重复处理。
- 菜单数据、`formatMenuLabel`、`mnemonicOf`、焦点捕获/恢复、`MENU_MNEMONICS`、筛选弹层均不变。
- 样式：新增 `.titlebar-menu-wrap`、`.titlebar-menu-panel`、`.titlebar-menu-heading`、`.titlebar-menu-row`（含 hover/focused/open）、`.titlebar-menu-panel .titlebar-dropdown` 定位覆盖；助记符下划线规则改为 `.titlebar-menu-panel.mnemonics-visible .titlebar-menu-row .titlebar-mnemonic`。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| 侧边栏隐藏 | 菜单图标仍在最左；展开侧边栏/新建任务入口不变；筛选弹层已关闭（现有 effect） |
| 编辑命令无可用输入框 | 现有 `api.editCommand` 返回 `ok:false` 时 error toast（不变） |
| 面板打开时点击筛选 | 关闭面板后打开筛选弹层（互斥，沿用现有 `setFilterOpen(false)` 语义） |
| 面板/子菜单打开时点击菜单按钮 | 关闭并恢复捕获焦点 |
| 子菜单为空/全部禁用 | 现有导航容错（`enabledIndices.length === 0` 直接返回） |
| 字母助记符大小写 | `mnemonicOf` 转小写匹配（不变） |

## 5. 验收标准

1. 标题栏左上角最左为菜单图标按钮；原 4 个文字菜单按钮消失；原图标入口（侧边栏/搜索/筛选；隐藏时展开侧边栏/新建任务）位置与行为不变。
2. 点击菜单图标弹出面板：标题 `OmpBuddy` + 编辑/窗口/帮助/关于 4 行，每行右侧有箭头；悬停或点击任一行在右侧展开对应子菜单，内容与改造前一致（含快捷键提示与分隔线）。
3. 编辑子菜单项触发原动作（如复制/粘贴/撤销经 `api.editCommand`，关闭窗口/打开日志/设置/关于/退出等）；点击后菜单关闭。
4. 键盘：Alt+E 直接展开编辑子菜单；F10 聚焦菜单按钮；面板/子菜单方向键、Enter、Escape、ArrowLeft/ArrowRight、字母助记符行为符合 §3.3；编辑命令前焦点与选区恢复。
5. 点击外部/Escape 关闭面板与子菜单；筛选弹层与菜单互斥；无控制台错误。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 `OB_HOME` 启动 `out/debug` 实测并截图确认布局（面板、子菜单、悬停切换、图标入口保留）。

## 6. 测试与实测计划

- 静态：`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`。
- 实机（隔离 `OB_HOME` + `--remote-debugging-port` + CDP）：
  1. 初始截图确认最左菜单图标 + 原图标入口；
  2. 点击菜单图标 → 面板出现（OmpBuddy + 4 行 + 箭头）；
  3. 悬停/点击「编辑」→ 子菜单出现（撤销/重做/剪切/复制/粘贴/全选 + 快捷键）；点击「复制」无错误；
  4. 切换「帮助」「关于」子菜单；点击「设置」打开设置弹窗（或「诊断工具」打开对话框）后关闭；
  5. 键盘：Alt+E 展开编辑子菜单、Escape 关闭；F10 聚焦菜单按钮、Enter 打开面板、ArrowDown/ArrowRight/ArrowLeft/Enter 导航；Alt 显示助记符下划线；
  6. 点击外部关闭；打开筛选弹层互斥；收起侧边栏后菜单图标仍在且展开侧边栏/新建任务入口不变；
  7. 截图确认视觉。

## 7. 风险

- 子菜单绝对定位依赖 `.titlebar-menu-entry` 不设 `position: relative`（否则子菜单相对行定位）；实现时保持 entry 静态定位，由面板作为包含块。
- 面板/子菜单 keydown 冒泡：必须用 `event.target === event.currentTarget` 防止重复处理。
- 焦点恢复/编辑命令依赖捕获逻辑，重构时不得改动 `captureEditableFocus` / `restoreCapturedFocus` / `handleItemActivate` 的编辑命令分支。
- 视觉回归：删除 `.titlebar-menu-btn` 样式后确认无残留引用（`formatMenuLabel` 仍被面板行与子菜单项使用）。

## 8. 审核修订

| 项 | 审核结论 | 修订 |
|---|---|---|
| 「左上角图片入口」理解 | 现状左上角无图片元素；保留对象为现有图标入口（侧边栏/搜索/筛选等）与侧边栏品牌区 | 方案明确不动 Sidebar 与图标入口 |
| 菜单位置 | opencode 为最左菜单图标 + 侧边栏图标 | 菜单图标置于 `.titlebar-left` 最左，原图标入口顺序不变 |
| 一级菜单展示 | opencode 一级项带右箭头子菜单；OmpBuddy 现有 4 组菜单含多项，适合子菜单结构 | 一级行显示 `编辑(E)` 等现有标签 + `ChevronRight`，右侧展开子菜单 |
| 键盘可达性 | 现有 Alt/F10/方向键/助记符行为需保留 | §3.3 补齐面板/子菜单两级按键表；`MENU_MNEMONICS`、`mnemonicOf` 保留 |
| 样式复用 | 现有 `.titlebar-dropdown*` 项样式可复用 | 子菜单继续用 `.titlebar-dropdown` 及子项类，仅改定位；删除 `.titlebar-menus` 系列 |
| 范围控制 | 不改 App/Sidebar/IPC/omp | 仅改 `TitleBar.tsx`、`app.css`、PRD |

## 9. 实施与验证记录

- 实施：`src/components/TitleBar.tsx`（单菜单面板 + 子菜单两级键盘导航 + 焦点捕获/恢复保留）、`src/styles/app.css`（新增面板/一级项样式，复用 `.titlebar-dropdown*` 子菜单样式并改为面板右侧定位，删除 `.titlebar-menus` 系列）。
- 实测（隔离 `OB_HOME` + `--remote-debugging-port=9224` + CDP 真实鼠标/键盘事件，29 项断言全部通过）：
  1. 初始左上角：菜单图标在最左，原图标入口（收起侧边栏/搜索/筛选）不变，原 4 个文字菜单按钮已移除；
  2. 点击菜单图标：面板出现（标题 `OmpBuddy` + 编辑/窗口/帮助/关于 4 行 + 右箭头），鼠标打开时不预高亮首行；
  3. 悬停/点击一级项：右侧子菜单展开并随悬停切换（编辑 6 项含快捷键、帮助 6 项、关于 2 项、窗口 1 项）；点击「设置」打开设置弹窗且面板关闭；
  4. 键盘：Alt+E 直接展开编辑子菜单；F10 聚焦菜单图标；Enter 打开面板、ArrowDown/ArrowUp 移动、ArrowRight/Enter 展开子菜单、ArrowLeft 回到面板、Escape 关闭；字母助记符与 Alt 下划线规则保留；
  5. 点击外部关闭；筛选弹层与菜单互斥；收起侧边栏后菜单图标仍在且展开侧边栏/新建任务入口不变；点击菜单图标再次切换关闭；
  6. 编辑命令（复制）点击后关闭面板并恢复输入框焦点（`.nt-textarea`），无错误 toast；
  7. 截图确认面板、子菜单、隐藏侧边栏三种状态视觉正常。
- 检查：`npm run typecheck`、`npm test`（139 项，138 pass / 1 skipped）、`npm run build:debug`、`npm run build:prod` 均通过。
- 说明：未改动 `App.tsx`、`Sidebar.tsx`、IPC 与 omp 内核；未新增依赖与单测（本次为纯 UI 结构/交互调整，由上述 CDP 实机断言覆盖）。
