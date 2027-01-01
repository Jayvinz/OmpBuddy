# OmpBuddy CLI 会话面板优化需求文档（复刻 Orca 终端面板，P14）

- 状态：Gate 2 审核修订完成，实施中（implementing）；审核修订见 §12
- 范围：优化 `CliSessionView`（会话面板的 CLI 模式，内嵌 omp TUI）的终端渲染、中文输入法、快捷键、粘贴/复制、搜索、链接、右键菜单、终端能力应答、**深/浅色主题跟随**、回放一致性与退出体验；不改 `vendor/oh-my-pi`，不改 RPC 协议，不引入多窗格/远程/守护进程
- 对齐：vendored omp 19.8.16；Orca `main` @ `6888c72d9d672c9e717dab08701dce3982169c7c`（2026-12-30）；项目规划的深/浅色模式（终端主题契约见 §5.8.1）
- 关联代码：`src/components/CliSessionView.tsx`、`src/components/CliTerminalSearch.tsx`（新）、`src/components/CliTerminalContextMenu.tsx`（新）、`src/components/ModeToggle.tsx`、`src/components/right-panel/TerminalTab.tsx`、`src/App.tsx`、`src/lib/terminalTheme.ts`、`src/lib/cliTerminal.ts`（新）、`electron/omp/cli.ts`、`electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/styles/tokens.css`、`src/styles/app.css`、`package.json`、`tests/cli-terminal.test.cjs`（新）、`tests/core.test.cjs`
- 新增依赖：`@xterm/addon-search@^0.16.0`、`@xterm/addon-unicode11@^0.9.0`、`@xterm/addon-web-links@^0.12.0`（与 `@xterm/xterm@6.0.0` 同代；`@xterm/addon-fit` 已装）；不引入 `@xterm/addon-webgl`、`@xterm/addon-serialize`（P1 评估）

---

## 1. 背景与目标

OmpBuddy 的会话面板有「对话 / CLI」两种展示模式（`ModeToggle`）。CLI 模式用 xterm.js 内嵌 omp TUI（`OmpCli` + node-pty），但当前只有最小实现：xterm 默认选项 + `FitAddon` + 两个手写快捷键（`src/components/CliSessionView.tsx:41-121`）。

Orca 的会话面板终端（`src/renderer/src/components/terminal-pane/` + `src/renderer/src/lib/pane-manager/`，1,000+ 文件）是目前最完整的 AI agent 终端实现之一：默认选项、addon 装配、中文 IME、终端能力应答、回放/背压、搜索、链接、右键菜单、退出/恢复都有成熟做法。目标：**按 Orca 的实现复刻其中适用于 OmpBuddy 单会话内嵌 CLI 的部分，使 CLI 模式达到同等的可用性与稳定性**，而不是照搬整个多窗格终端系统。

## 2. Orca 调研结论（代码依据）

| Orca 文件 | 结论（复刻依据） |
|---|---|
| `src/renderer/src/lib/pane-manager/pane-terminal-options.ts` | 默认 xterm 选项基线：`allowProposedApi`、`logLevel:'error'`、cursor block/outline、`scrollback:5000`、`scrollSensitivity:1.15`、`fastScrollSensitivity:5`、`scrollOnUserInput`、`drawBoldTextInBrightColors`、`minimumContrastRatio`、`macOptionIsMeta:false`、`macOptionClickForcesSelection`、`windowOptions.getWinSizePixels/getCellSizePixels`、`vtExtensions.kittyKeyboard`（fork 专属） |
| `.../lib/pane-manager/pane-lifecycle.ts`、`pane-dom-creation.ts` | 装配顺序：`open()` → Fit/Unicode11/WebLinks → 链接与 tooltip → Unicode v11 激活 → IME 候选锚点 → WebGL（可关）→ ResizeObserver → rAF 首次 `safeFit`；Search/Serialize addon 懒加载 |
| `.../components/terminal-pane/terminal-xterm-overrides.css` | xterm CSS 修正：`.xterm-viewport` 隐藏旧滚动条、浅色透明背景、`.xterm-rows { text-spacing-trim: space-all }`（全角标点）、`.xterm-helpers { left: 0 }`（IME 候选偏移）、helper textarea 光标透明、滚动条圆角 |
| `.../components/terminal-pane/appearance/terminal-appearance.ts`、`useTerminalFontZoom.ts` | 主题/字体值相等才写 `options.theme`（避免冲掉 TUI 的 OSC 4/10/11 改色）；字体缩放 8–32、步进 1、重置回全局字号；缩放后 `safeFit` |
| `.../emulation/terminal-capability-replies.ts`、`terminal-mode-2031-replies.ts`、`src/shared/terminal/protocol/queries/*` | 应答 TUI 查询：DA1（`\x1b[?1;2c`）、XTVERSION（`\x1bP>\|xterm.js(<ver>)\x1b\\`）、`CSI 14t/16t` 像素/单元格尺寸（`\x1b[4;h;wt` / `\x1b[6;h;wt`）、OSC 10/11/12 颜色（`rgb:rrrr/gggg/bbbb`）、DECRQM 2031（`\x1b[?2031;1$y` 已设 / `;2$y` 未设）、mode 2031 订阅（`?2031h/l`）与主题翻转通知（`\x1b[?997;1n` 暗 / `;2n` 亮）；回放字节中的查询不应答 |
| `.../search/TerminalSearch.tsx`、`terminal-search-options.ts` | 搜索条：匹配计数 `n/m`（超上限 `n+`）、大小写/正则切换、上下一个、Esc 关闭、非法正则提示、关闭时 `clearDecorations()`、高亮 decoration 颜色、Ctrl+F 再按聚焦并全选 |
| `.../context-menu/TerminalContextMenu.tsx`、`use-terminal-pane-context-menu.ts`、`input/terminal-input-mode-reset.ts`、`src/shared/terminal/protocol/input-modes/terminal-mode-reset-profiles.ts` | 右键菜单：复制/全选/粘贴/清除屏幕/重置终端/复制 ID 等；Esc 关闭并回焦终端且不把 Esc 传给 TUI；点菜单项后回焦；重置终端只清输入模式不重启 shell（`\x1b[<99u\x1b[=0u`、`\x1b[>4m`、鼠标/焦点/括号粘贴关闭序列） |
| `.../links/terminal-pane-pane-links.ts`、`links/TerminalLinkTooltip.tsx` | 链接：HTTP(S) provider + OSC 8 + 文件路径；hover 显示 URL tooltip；点击打开系统浏览器/文件；回放与写入时失效 hover 缓存 |
| `.../input/keyboard/terminal-shortcut-policy.ts`、`src/shared/terminal/protocol/input-modes/terminal-modified-enter-encoding.ts`、`src/shared/agent-launch/catalog/tui-agent-config.ts` | 快捷键优先级（先绑定动作，再编辑键，再交给 xterm）；修改键编码：Shift+Enter `\x1b[13;2u`、Alt+Enter `\x1b[13;3u`、Ctrl+Enter `\x1b[13;5u`、Ctrl+Backspace `\x17`；**omp 专属：`windowsShiftEnterEncoding: 'csi-u'`（注释：OMP embeds Pi's CSI-u reader）**；默认绑定：复制 `Ctrl+Shift+C`/`Ctrl+C`、全选 `Ctrl+Shift+A`、粘贴 `Ctrl+V`/`Ctrl+Shift+V`/`Shift+Insert`、搜索 `Ctrl+F` |
| `.../input/paste/terminal-paste-model.ts`、`terminal-paste-executor.ts`、`terminal-paste-limits.ts`、`terminal-bracketed-paste.ts` | 粘贴计划：直写 ≤64 KiB、分块 ≤16 KiB/块、上限 16 MiB、超时 30 s；`term.paste` 走括号粘贴；Ctrl+C 可能打断括号粘贴模式需恢复；粘贴写入串行化并让出事件循环 |
| `.../input/ime/*` | 组合输入会话计数（`compositionstart/end`）、候选窗锚点（把 xterm helper textarea 定位到当前光标单元格）、组合期间的 Enter/自定义输入延迟到 `compositionend`（200 ms 兜底） |
| `.../input/file-drop/*`、`clipboard/*` | 文件拖放粘贴路径、选区复制、OSC 52（默认允许 + 提示） |
| `.../pty-connection/serialization/*`、`snapshots/*`、`src/main/pty/scrollback/*`、`src/shared/terminal/replay/terminal-scrollback-policy.ts` | 回放对账：输出块带 `seq`，快照带 `seq`；scrollback 默认 5000 行（1k–50k 可调）、输出 backlog 上限 `max(2 MiB, rows × 120 字符)`；回放期间禁止应答查询；快照存盘按 tab/leaf hash 命名 |
| `.../lib/pane-manager/terminal-output/*` | 输出管道：写队列、最多 2 个在途 `terminal.write`、写回调守卫、前台/后台分时、ACK 流控、卡死监测 |
| `.../process-exit/*`、`session-restore/*`、`notifications/*` | 退出卡（底部居中，Close/Restart）、恢复占位与 `--- session restored ---` 横幅、通知（BEL/OSC 9/99/777）与未读 |
| `docs/site/content/docs/terminal.mdx`、`agents/native-chat.mdx`、`model/session-restore.mdx` | 产品行为：搜索、链接、右键、Reset Terminal、拖放、主题、OSC 52、会话恢复 |

### 2.1 与 omp TUI 的对接证据（vendored `vendor/oh-my-pi`）

- omp TUI 启动探针（`packages/tui/src/driver/process/terminal-input.ts`）：
  - `:1035` 发 `CSI ?2026$p ?2048$p ?2031$p ?2004$p ?1010$p ?1011$p ?1007$p`（DECRQM）；
  - `:1040` 发 `\x1b[>0q`（XTVERSION）+ `\x1b[16t`（单元格像素尺寸）；
  - `:723`、`:1274` 发 `\x1b]11;?\x07`（背景色查询）；
  - `:180` 发 `\x1b[c`（DA1）；
  - `:1471-1475`：只有 DECRQM 2031 回“已设”才发 `\x1b[?2031h` 订阅；`:1373-1375` 收到 `CSI ?997;1|2n` 后重查 OSC 11；`:1370` 用 OSC 11 回复决定 dark/light（默认 `dark=true`）。
- omp 键位：`tui.input.newLine` 默认 `shift+enter`、`ctrl+j`（`packages/coding-agent/src/config/keybindings/tui-keybindings.ts:80`）；CSI-u 解析在 `packages/tui/src/driver/input/tokenizer.ts:688` 与 `keys.ts`（接受 `\x1b[13;2u` 等）；`KITTY_ENTER` 在 `tokenizer.ts:64`。
- omp 通知：终端 profile 为 `bell` 时发 BEL（`packages/tui/src/driver/notify.ts`）。
- OmpBuddy 现有环境 `TERM=xterm-256color`、`COLORTERM=truecolor`（`electron/omp/kernel.ts:80-82`）已满足真彩检测。

## 3. 现状（OmpBuddy）与差距

| 能力 | OmpBuddy 现状（代码证据） | 差距 |
|---|---|---|
| xterm 基线 | 仅 `cursorBlink/fontFamily/fontSize:13/lineHeight:1.25/scrollback:5000/theme`（`CliSessionView.tsx:41-48`） | 无 Unicode11（CJK/emoji 宽度错位）、无 WebLinks、无 Search、无 `windowOptions`、无滚动灵敏度/光标/粗体色/对比度配置 |
| 主题 | `readTerminalTheme()` 读 `--wb-panel-bg`（未定义，实际回落 `#ffffff`）与 `--wb-text-primary`（`src/lib/terminalTheme.ts`），挂载时读一次；ANSI 16 色硬编码浅色 | 变量名错误；**不支持项目规划中的深/浅色模式**（无主题 token 契约、无暗色 ANSI 色板、无主题变更监听）；无 OSC 10/11/12 应答 → omp 认为背景是暗色且永不跟随 OmpBuddy 主题 |
| 终端能力应答 | xterm 6.0.0 自动回 DA1；`CSI ?2031$p` 回 `?2031;0$y`（未识别）；无 XTVERSION、无 16t（`windowOptions` 默认关）、无 OSC 11 回复 | omp 探针超时降级：无单元格尺寸、dark=true、无 2031 订阅 |
| 中文 IME | 无任何处理；自定义快捷键不检查 `isComposing` | 候选窗偏移、组合中 Enter/快捷键误触风险 |
| 快捷键 | 仅 Ctrl+C（有选区复制/否则 `\x03`）与 Ctrl+V（IPC 读剪贴板后 `term.paste`）（`CliSessionView.tsx:73-93`） | 无 Ctrl+Shift+C/V、全选、搜索、字体缩放；**Shift+Enter 被 xterm 发成 `\r`，在 omp 中变成提交而不是换行** |
| 粘贴 | 一次性 `api.readClipboard()` → `term.paste()` | 无分块、无上限/超时、无错误提示；`onData` 写入不串行 |
| 搜索 | 无 | 无滚动区查找 |
| 链接 | 无 | URL/OSC 8 不可点击 |
| 右键菜单 | 无（Electron 默认无菜单） | 无复制/粘贴/全选/清除/重置入口 |
| 回放一致性 | 先 `onCliData` 订阅，再 `api.cliBuffer()` 写回（`CliSessionView.tsx:109-119`）；主进程 256 KiB 环形缓冲（`electron/omp/cli.ts:55-56,152`），无序号 | **竞态**：订阅后、buffer 返回前到达的实时块会先写，随后 buffer 又包含同一段 → 重复/乱序；256 KiB 对 5000 行 CJK/ANSI 偏小 |
| 输出/输入管道 | 每个 `data` 事件直接 `term.write`；每个 `onData` 直接 `api.cliWrite` | 无写队列（大输出压垮 xterm 解析）、输入不串行（大粘贴与键入可能乱序） |
| 退出/重启 | 退出浮层 + 重新启动 + 错误态（`CliSessionView.tsx:200-240`、`App.tsx:2033-2050`） | 基本满足；P0 补退出态禁用输入与退出码文案区分，重启期间保持旧画面为 P1 |
| 字体缩放 | 无 | 无 Ctrl+=/-/0 |
| 滚动回放/恢复 | 切换模式/重启应用后依赖 omp 从 session 文件重绘；无 scrollback 快照 | P1 |

### 3.1 三个必须先修的根因

1. **回放竞态**（`CliSessionView.tsx:109-119`）：`onCliData` 先注册，`cliBuffer` 异步返回后才写；主进程没有序号，渲染层无法判断哪些实时块已包含在 buffer 中。修复见 §5.9（`seq` + 回放屏障）。
2. **Shift+Enter / Ctrl+Enter 变成提交**：xterm 6.0.0 不协商 Kitty 键盘协议，Enter 一律发 `\r`。omp 需要 `\x1b[13;2u` 才识别为换行（Orca 对 omp 显式配置 `windowsShiftEnterEncoding: 'csi-u'`）。修复见 §5.3。
3. **omp 主题/能力探测得不到应答**：`CSI ?2031$p` 被 xterm 回成 `0`（未识别）、OSC 11 无回复、16t 无回复 → omp 固定暗色主题、无单元格尺寸。修复见 §5.8。

## 4. 范围与优先级

### P0（本计划必须实现）

| 编号 | 项 | 摘要 |
|---|---|---|
| P0-1 | 终端基线与渲染 | xterm 选项对齐 Orca（去掉 fork 专属项）、Unicode11、字体就绪 fit、xterm CSS 修正、rAF 合并 fit |
| P0-2 | 中文 IME | 组合态快捷键守卫、Enter/自定义输入延迟、候选窗锚点 |
| P0-3 | 键盘策略与修改键编码 | 快捷键表、Shift/Ctrl+Enter CSI-u、字体缩放、输入写入串行化 |
| P0-4 | 粘贴与复制 | 括号粘贴、分块/上限/超时、错误提示、Ctrl+Shift+C/V、全选 |
| P0-5 | 搜索 | SearchAddon + 搜索条（计数/大小写/正则/上下一个/Esc） |
| P0-6 | 链接 | HTTP(S) + OSC 8 点击打开、hover URL tooltip |
| P0-7 | 右键菜单与重置终端 | 复制/粘贴/全选/搜索/清除屏幕/重置终端/复制会话 ID/重启 |
| P0-8 | 主题与终端能力应答 | OSC 10/11/12 回复、DECRQM 2031、997 通知、XTVERSION、16t、深/浅色主题 token 契约与变更跟随 |
| P0-9 | 回放一致性与管道 | 输出/缓冲 `seq`、回放屏障、2 MiB 缓冲、输出/输入队列、清除缓冲 IPC |
| P0-10 | 退出与重启细节 | 退出态输入禁用、退出码文案、重启/切回对话焦点与提示保持 |

### P1（本轮不做，留档）

- 终端设置项（字号/行高/字体/光标样式/scrollback 行数/选中即复制/右键粘贴/OSC 52 开关）进 `SettingsModal`。
- WebGL 渲染器（`@xterm/addon-webgl` + 自动策略 + 上下文丢失回退 DOM）。
- 滚动快照持久化（`@xterm/addon-serialize` + 主进程按会话存盘 + 重进 CLI 回放 + `--- session restored ---` 横幅）。
- OSC 52 剪贴板写入（默认允许 + toast/首次提示）。
- 通知：`onBell`/OSC 9/99/777 → 会话状态（completed/working）、侧栏未读、失焦系统通知。
- 文件拖放 / 图片粘贴 → 写入路径；文件路径链接 → 打开右侧面板；跨行硬换行 URL。
- 复制上下文（有界转录）、Copy Session ID 快捷键、右键粘贴设置、中键粘贴。
- 终端标题（OSC 0/2）与 cwd（OSC 7）跟踪。
- 切换 CLI/Chat 保留滚动画面。

### 非目标（明确不做）

- 多窗格/分栏/拖拽/标签页布局、pane 标题重命名、展开/折叠、窗口 popout。
- SSH/远程/WSL 路由、PTY 守护进程与退出应用后进程保活、移动端/配对客户端。
- Orca native chat / terminal-backed chat 投影、Resume in Chat、Fork。
- Quick Commands、账号重启、provider 通知、预测输入、shell history、主题导入（Ghostty/Warp）、inline images（Kitty/Sixel/iTerm）、ligatures addon。
- **不引入 Orca 的 xterm fork**：`vtExtensions.kittyKeyboard`、`vtExtensions.colorSchemeQuery`、`showCursorImmediately`、`scrollbar:{width}`、`scrollable-element` 私有类名等 fork 专属能力不复制；用 xterm 6.0.0 公开 API + parser handler 实现等价（见 §5.8/§5.10）。

## 5. 逐项方案（P0）

### 5.1 终端基线与渲染（P0-1）

新文件 `src/lib/cliTerminal.ts`（纯函数，无运行时 import，供单测直接 `ts.transpileModule` 加载）：

- `CLI_TERMINAL_FONT_SIZE = 13`、`CLI_TERMINAL_FONT_SIZE_MIN = 8`、`CLI_TERMINAL_FONT_SIZE_MAX = 32`、`CLI_TERMINAL_SCROLLBACK = 5000`。
- `buildCliTerminalOptions(input: { theme: ITheme; fontFamily: string }): ITerminalOptions`，取值（对齐 Orca `pane-terminal-options.ts`，标 * 为 OmpBuddy 决定）：
  - `allowProposedApi: true`、`logLevel: "error"`、`cursorBlink: true`、`cursorStyle: "block"`、`cursorInactiveStyle: "outline"`；
  - `fontSize: 13`*、`lineHeight: 1.25`*（沿用现有，仅缩放）、`fontFamily`（`terminalFontFamily()` 兜底 `Consolas, monospace`）、`fontWeight: 400`*、`fontWeightBold: 700`*（Windows 无 300 字重，避免合成细体发虚；Orca 用 300/500）；
  - `scrollback: 5000`、`scrollSensitivity: 1.15`、`fastScrollSensitivity: 5`、`scrollOnUserInput: true`、`allowTransparency: false`；
  - `minimumContrastRatio`：按背景亮度门控（Orca `terminal-contrast-correction.ts`）：浅色背景 `4.5`（`LIGHT_BG_MIN_CONTRAST`）、深色背景 `3`（`DARK_BG_MIN_CONTRAST`）；主题变化时随 `term.options.theme` 一起更新；
  - `drawBoldTextInBrightColors: true`、`macOptionIsMeta: false`、`macOptionClickForcesSelection: true`；
  - `windowOptions: { getWinSizePixels: true, getCellSizePixels: true }`（让 xterm 应答 `CSI 14t/16t`，omp 探针需要）；
  - `convertEol: false`（沿用）。
- Addon 装配（`CliTerminal` 内）：
  1. `term.open(container)`；
  2. `loadAddon(FitAddon)`；
  3. `loadAddon(Unicode11Addon)` 后 `term.unicode.activeVersion = "11"`（在首次 `write` 之前；否则 CJK/emoji/ZWJ 宽度按 v6 错位）；
  4. `loadAddon(WebLinksAddon)`（见 §5.6）；
  5. `SearchAddon` 首次打开搜索条时再 `new` + `loadAddon`（懒加载）；
  6. `linkHandler`（OSC 8，见 §5.6）。
- Fit 纪律：
  - 首次 fit：`requestAnimationFrame` + `document.fonts.ready.then(...)` 各触发一次（字体未就绪时 `fit` 的单元格尺寸会偏），只 `safeFit`（try/catch 已有）；
  - `ResizeObserver` 回调里用 rAF 合并多次触发，避免拖拽窗口时每帧 fit + IPC；
  - 容器隐藏/零尺寸时不 fit（`container.clientWidth === 0 || clientHeight === 0` 直接返回）；
  - `term.onResize` 已经只在 cols/rows 变化时触发 → 继续 `api.cliResize`；
  - 容器尺寸变化时若用户已向上滚动，保持视口锚点（记录 `buffer.active.viewportY` 与 `baseY`，fit 后若 xterm 未保持则恢复；实测决定是否需要）。
- CSS（`src/styles/app.css`，作用域 `.cli-terminal-host`，按 xterm 6.0.0 实际 DOM 选择器）：
  - `.cli-terminal-host .xterm { height: 100%; width: 100%; }`；
  - `.cli-terminal-host .xterm .xterm-viewport { overflow-y: hidden; scrollbar-width: none; }` + `::-webkit-scrollbar { display: none }`（xterm 6 用 `.xterm-scrollable-element` 滚动条，避免双滚动条）；
  - `.cli-terminal-host .xterm:not(.allow-transparency) .xterm-viewport { background-color: transparent; }`；
  - `.cli-terminal-host .xterm .xterm-rows { text-spacing-trim: space-all; }`（中文全角标点对齐）；
  - `.cli-terminal-host .xterm .xterm-helpers { left: 0; }`（IME 候选窗偏移修正）；
  - `.cli-terminal-host .xterm .xterm-helper-textarea { caret-color: transparent; }`；
  - `.cli-terminal-host .xterm .xterm-screen { forced-color-adjust: none; }`；
  - 滚动条滑块圆角 4px（用 xterm 6 的 `.xterm-scrollable-element > .scrollbar` 选择器，不照搬 Orca fork 的 `.xterm-slider`）。

### 5.2 中文输入法（P0-2）

1. **组合态守卫**：所有自定义键盘处理开头检查 `event.isComposing || event.keyCode === 229` → 直接返回 `true`（交给 xterm/IME）。纯函数 `isImeComposing(event)` 放 `cliTerminal.ts`。
2. **组合会话计数**：在 `.cli-terminal-host` 上监听 `compositionstart`/`compositionend`，维护活跃会话数（`hasPendingComposition()`）。**仅自定义发送**（Shift/Ctrl+Enter 的 CSI-u、`pasteFromClipboard` 的 `term.paste`）在组合中先排队，等 `compositionend` 后发送；最多等 200 ms 兜底（Orca `terminal-ime-deferred-newline.ts` 的 `TERMINAL_IME_DEFERRED_NEWLINE_FALLBACK_MS = 200`）。xterm 的 `onData`（键入/IME 提交）不延迟、不拦截；普通 Enter 由 xterm 处理组合。
3. **候选窗锚点**：`compositionstart`/`compositionupdate` 时把 `terminal.textarea`（xterm 用于 IME 定位的隐藏 textarea）的 `top/left` 定位到当前缓冲区光标所在单元格（用 `.xterm-screen` 的 `getBoundingClientRect()` / `cols` / `rows` 算单元格尺寸；`left` 需限制在 `cols*cellWidth - textareaWidth` 内）；`.composition-view` 同步 `top/left/height/lineHeight`。参考 Orca `lib/pane-manager/terminal-input/terminal-ime-candidate-anchor.ts`。
4. **验收**：Windows 微软拼音下：候选窗跟随光标；空格/回车确认上屏；候选态回车不提交 prompt；退格只改组合串；Esc 取消；无重复字符；emoji 宽度正确。

### 5.3 键盘策略与修改键编码（P0-3）

`src/lib/cliTerminal.ts` 导出纯函数 `resolveCliKeyAction(event: { key; code; ctrlKey; metaKey; altKey; shiftKey; repeat; isComposing; keyCode }, state: { hasSelection: boolean }): { type: "copy" | "paste" | "selectAll" | "search" | "zoom" | "send"; data?: string; zoom?: "in" | "out" | "reset" } | null`（可单测）。`CliTerminal` 用 `term.attachCustomKeyEventHandler` 在 `keydown` 调用：命中则 `event.preventDefault()` 并返回 `false`；组合态一律返回 `true`。

| 按键（Windows） | 动作 | 说明 |
|---|---|---|
| `Ctrl+C` | 有选区 → 复制（`api.writeClipboard(term.getSelection())`，保留选区）；无选区 → 返回 `true` 交给 xterm 发 `\x03` | 保留现有语义 |
| `Ctrl+Shift+C` | 复制选区（无选区不动作） | 新 |
| `Ctrl+V` / `Ctrl+Shift+V` / `Shift+Insert` | `pasteFromClipboard()`（§5.4） | 新；阻止默认，避免 xterm 再处理一次 |
| `Ctrl+Shift+A` | `term.selectAll()` | 新 |
| `Ctrl+F` | 打开搜索条并聚焦/全选输入框；已打开则重新聚焦 | 新；搜索条自身处理 Esc/Enter |
| `Shift+Enter` | 发送 `\x1b[13;2u`（Kitty CSI-u Shift+Enter） | 新；omp 解析为换行（Orca omp `windowsShiftEnterEncoding: 'csi-u'`） |
| `Ctrl+Enter` | 发送 `\x1b[13;2u`（与 Shift+Enter 同编码） | 新；omp 仅绑定 `shift+enter`/`ctrl+j` 为换行，`\x1b[13;5u` 会被 omp 当作提交（实机验证），故映射为换行序列以保证不提交 |
| `Alt+Enter` | 不拦截（xterm 默认发 `\x1b\r`，omp 可解析） | — |
| `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | 字体 +1 / -1 / 重置 13（8–32 夹紧），随后 `safeFit` + `cliResize`；重复按键允许 | 新；缩放值只存组件 state（不持久化，P1 入设置） |
| `Ctrl+Backspace` | 发送 `\x17`（readline backward-kill-word） | 新；xterm 默认发 `\x7f` 只删一字；对齐 Orca `terminal-modified-enter-encoding.ts` |
| 其他 | 返回 `true`，全部交给 xterm/TUI | 不劫持 Ctrl+K 等 TUI 键位 |

- 快捷键只在 CLI 终端获得焦点（`document.activeElement` 在 `.cli-terminal-host` 内）时生效；搜索条输入框聚焦时不触发终端快捷键（Ctrl+F 仍聚焦搜索框）。
- **输入写入串行化**：`onData` 与自定义发送都进同一个 per-runtime 队列：`chain = chain.then(() => api.cliWrite(id, chunk))`；`runtimeId` 变化/卸载后丢弃新写入（`disposed` 标志）；IPC 失败吞掉（与现有 `.catch(() => undefined)` 一致）。
- 不协商 Kitty 键盘协议（xterm 6 不支持）：omp 以 legacy 模式运行，仅 Enter 类修改键靠上表显式 CSI-u 兜底。

### 5.4 粘贴与复制（P0-4）

- `pasteFromClipboard()`：
  1. `api.readClipboard()`；失败或空 → 失败 toast「读取剪贴板失败」（空不提示）；
  2. UTF-8 字节数（`new TextEncoder().encode(text).byteLength`）> 16 MiB → toast「粘贴内容过大（上限 16 MB）」，不发送；
  3. `term.paste(text)`（xterm 在 omp 开启 DEC 2004 时自动包 `\x1b[200~…\x1b[201~`，未开启时原样）；
  4. 写入走 §5.3 的串行队列：单个 payload > 64 KiB 时按 ≤16 KiB 分块，每块之间 `await new Promise(r => setTimeout(r, 0))` 让出事件循环；整体 30 s 超时后中止剩余块并 toast「粘贴超时」；runtime 变化立即中止（对齐 Orca `terminal-paste-limits.ts`：direct 64 KiB / chunk 16 KiB / max 16 MiB / 30 s）。
- 复制：`copySelection()` = `term.getSelection()` 非空才写 `api.writeClipboard`，不清选区、不弹 toast。
- 右键菜单粘贴、Ctrl+V、Ctrl+Shift+V、Shift+Insert 共用 `pasteFromClipboard()`。
- 不处理 OSC 52（P1）。

### 5.5 搜索（P0-5）

- 新组件 `src/components/CliTerminalSearch.tsx`，由 `CliTerminal` 在 `.cli-terminal-wrap` 内绝对定位渲染（右上角，宽度约 372px，`max-width: 100%`，样式用现有 `--wb-*` token；不占布局）。
- 状态：`query`、`caseSensitive`、`regex`、`results { resultIndex, resultCount }`（关闭后保留，切换会话组件卸载即重置）。
- 行为：
  - 打开：`Ctrl+F` 或右键菜单「搜索…」→ 聚焦并 `select()` 输入框；搜索框为普通 `<input>`（中文 IME 正常）。
  - 输入/选项变化：`regex` 且 `new RegExp(query)` 抛错 → 状态显示「正则无效」，不调用 addon；空 query → `searchAddon.clearDecorations()`；否则 `findNext(query, { caseSensitive, regex, incremental: true, decorations })`。
  - decorations 颜色（Orca）：`matchBackground '#5c4a00'`、`matchBorder '#5c4a00'`、`matchOverviewRuler '#ffcc00'`、`activeMatchBackground '#c4580e'`、`activeMatchBorder '#ffcf6b'`、`activeMatchColorOverviewRuler '#ff9900'`。
  - 状态文案：`resultCount === 0` →「无结果」；`resultIndex === -1`（超过高亮上限）→ `${resultCount}+`；否则 `${resultIndex + 1}/${resultCount}`。
  - `Enter` → `findNext`；`Shift+Enter` → `findPrevious`；`Esc` → 关闭并 `term.focus()`；关闭按钮同 Esc。
  - 关闭/卸载：`searchAddon.clearDecorations()`（npm 版 addon-search 无 `onBeforeSearch`、`hasMoreResults`，不要照搬 Orca fork 用法）；订阅 `onDidChangeResults` 更新计数。
  - 所有 `findNext/findPrevious` 包 try/catch（`safeFind`）。
  - 搜索条内键盘事件 `stopPropagation`，不触发终端快捷键。
- 依赖：`@xterm/addon-search@^0.16.0`。

### 5.6 链接（P0-6）

- HTTP(S)：`WebLinksAddon(activate, { hover, leave, urlRegex })`（`@xterm/addon-web-links@^0.12.0`）：
  - `activate(event, uri)`：只允许 `http:`/`https:`；`event.preventDefault()`；`api.openExternal(uri)`（主进程已有协议白名单）；失败 toast。
  - `hover(event, text, location)` / `leave`：在鼠标附近显示 URL tooltip（单个 DOM 元素，`.cli-link-tooltip`，`pointer-events: none`，位于 `.cli-terminal-wrap` 内，超出视口时上/左翻转）；输出写入、滚动、鼠标离开时隐藏（Orca `installTerminalLinkifierHoverResetOnWrite`）。
- OSC 8：`new Terminal({ linkHandler: { activate: (_, uri) => openHttpOrFile(uri), hover, leave } })`，同样只允许 http/https。
- 限制（P1）：跨行硬换行 URL 合并、文件路径链接、`terminal://` 等句柄链接不做。
- 当 omp TUI 开启鼠标上报时，链接点击遵循 xterm linkifier 默认（需要修饰键），不额外处理。
- tooltip 文本用 `white-space: pre-wrap; word-break: break-all` 并限制最大宽度（`min(40rem, 100vw - 1rem)`，对齐 Orca）。

### 5.7 右键菜单与重置终端（P0-7）

- 新组件 `src/components/CliTerminalContextMenu.tsx`（React portal，`position: fixed` 跟随鼠标，视口边缘夹紧；无新依赖）。
- 触发：`.cli-terminal-wrap` 的 `contextmenu` 事件 `preventDefault()`，记录坐标并打开；菜单打开时终端不因焦点移动关闭。
- 菜单项（顺序）：
  1. 复制（`Ctrl+Shift+C`）— 无选区禁用
  2. 粘贴（`Ctrl+V`）
  3. 全选（`Ctrl+Shift+A`）
  4. — 分隔线 —
  5. 搜索…（`Ctrl+F`）
  6. 清除屏幕 — `term.clear()` + 新增 IPC `ompbuddy:cli:clear-buffer` 清主进程缓冲（否则重进 CLI 时旧输出会被回放回来）
  7. 重置终端 — 向 xterm 解析器写入重置序列（Orca `terminal-mode-reset-profiles.ts` 子集）：`\x1b[<99u\x1b[=0u`（Kitty 键盘）、`\x1b[>4m`（modifyOtherKeys）、`\x1b[?9l\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1016l`（鼠标）、`\x1b[?1004l`（焦点上报）、`\x1b[?2004l`（括号粘贴）、`\x1b[0 q`（光标样式）、`\x1b[0m`、`\x1b[?25h`、`\x1b[?7h`；不重启进程、不清屏
  8. — 分隔线 —
  9. 复制会话 ID — `api.writeClipboard(sessionMeta.id)`
  10. — 分隔线 —
  11. 重启 CLI 会话 — 同退出浮层「重新启动」（`onRetry`）
- 焦点/Esc（对齐 Orca）：`Esc` 关闭并 `term.focus()`，且 `stopPropagation` 防止 Esc 同时发给 TUI；点菜单项执行后 `term.focus()`；点外部关闭不抢焦点（xterm 自己处理点击聚焦）；`window` 失焦/滚动关闭菜单。
- 菜单禁用态：复制无选区禁用；重启在 `modeBusy` 时禁用（复用现有 props）。

### 5.8 主题与终端能力应答（P0-8）

纯函数放 `src/lib/cliTerminal.ts`：

- `cssColorToOscRgb(color: string): string | null`：`#rgb`/`#rrggbb`/`rgb()` → `rgb:rrrr/gggg/bbbb`（每通道 4 位十六进制，Orca `terminal-osc-color-reply.ts`）。
- `parseOscColorQuerySlots(slot: 10 | 11 | 12, body: string): (10 | 11 | 12)[] | null`：`?` → `[slot]`；`10;?;?` 的 body `?;?` → `[10, 11]`；其他 → `null`（交给 xterm 设色）。
- `buildOscColorReplies(slots: readonly (10 | 11 | 12)[], theme: ITheme): string[]`：用 `theme.foreground`/`background`/`cursor` 生成 `\x1b]10;rgb:…\x07` 等（与查询同一终止符）。
- `mode2031Reply(subscribed: boolean): string`：`\x1b[?2031;1$y`（已订阅/已设）或 `;2$y`（未设）；`mode2031SequenceFor(mode)`：`\x1b[?997;1n`（暗）/`\x1b[?997;2n`（亮）。

在 `CliTerminal` 挂载时安装（全部返回 dispose，卸载清理）：
1. **OSC 10/11/12 查询**：`term.parser.registerOscHandler(10/11/12, body => { const slots = parseOscColorQuerySlots(slot, body); if (!slots) return false; if (!replaying) for (const reply of buildOscColorReplies(slots, theme)) send(reply); return true; })`（`?` → 当前 slot；`10;?;?` → 10+11；非查询的设色序列返回 `false` 交给 xterm）。回放期间只吞掉不应答。
2. **DECRQM 2031**：`term.parser.registerCsiHandler({ prefix: "?", intermediates: "$", final: "p" }, params => { if (params[0] !== 2031) return false; if (!replaying) send(mode2031Reply(subscribed)); return true; })`（xterm 对 2031 默认回 `;0$y`；后注册的 handler 先被尝试，返回 `true` 即拦截）。
3. **2031 订阅跟踪**：`registerCsiHandler({ prefix: "?", final: "h" / "l" })` 中识别 2031 置/清 `subscribed`；`registerCsiHandler({ intermediates: "!", final: "p" })`（DECSTR）与 `registerEscHandler({ final: "c" })`（RIS）复位订阅（与 Orca `installMode2031QueryResponder` 一致，不额外扫描原始数据）。
4. **XTVERSION**：`registerCsiHandler({ prefix: ">", final: "q" })` → 回复 `\x1bP>|xterm.js(${xtermVersion})\x1b\\`（与 Orca 一致；版本取 `@xterm/xterm/package.json` 或常量 `"6.0.0"`）。
5. **16t/14t**：`windowOptions` 已在 §5.1 打开，由 xterm 自己回复（验证：发送 `\x1b[16t` 收到 `\x1b[6;h;wt`）。
6. **DA1**：由 xterm 自己回复（不加 Sixel，不需要覆盖）。
7. **主题同步**：按 §5.8.1 的终端主题契约读取当前主题并跟随深/浅色切换（`observeTerminalTheme`）；仅当 ITheme 各字段值相对“上次写入的应用主题”有变化才写 `term.options.theme`（Orca 值相等门控，避免冲掉 TUI 的 OSC 4/10/11 改色）；同时更新 `minimumContrastRatio`；主题翻转且 2031 已订阅时 `send(mode2031SequenceFor(isDark))`。
8. 所有回复走 §5.3 的输入串行队列，且 `replaying` 标志为真时（回放 buffer 的 `term.write` 未完成前）不应答。

#### 5.8.1 深/浅色主题契约（对齐项目规划的深/浅色模式）

- **token 契约**（`src/styles/tokens.css` 新增，浅色为默认值；未来深色主题块（如 `[data-theme="dark"]` / `.dark` / `@media (prefers-color-scheme: dark)` 下的同名变量）只需覆盖这些 token，终端自动跟随）：
  - `--wb-terminal-bg`（默认 `#ffffff`，与 `.cli-main` 一致）、`--wb-terminal-fg`（默认 `var(--wb-text-primary)`）、`--wb-terminal-cursor`（默认同 fg）、`--wb-terminal-selection`（默认 `var(--wb-brand-soft-strong)`）。
  - 解析兜底链：bg = `--wb-terminal-bg` → `--wb-panel-bg` → `--wb-bg` → `#ffffff`；fg = `--wb-terminal-fg` → `--wb-text-primary` →（按明暗）`#e6e6e6` / `#1f1f1f`；cursor = `--wb-terminal-cursor` → fg；selection = `--wb-terminal-selection` → `--wb-brand-soft-strong` →（按明暗）`#264f78` / `#c9f2ea`。
- **明暗判定**：不依赖属性名/系统偏好，而是解析最终背景色亮度（Rec.709 加权 `(0.2126r + 0.7152g + 0.0722b)/255 < 0.5` → 深色），与 omp 的 `isDarkBackground`（`packages/tui/src/driver/caps/color.ts`）一致；无法解析按浅色处理。当前应用始终是浅色时不会误判为深色。
- **ANSI 16 色**：按明暗选择两套内置色板（浅色沿用现有 `readTerminalTheme()` 的 16 色；深色用 VS Code Dark+ 终端色板：black `#000000`、red `#cd3131`、green `#0dbc79`、yellow `#e5e510`、blue `#2472c8`、magenta `#bc3fbc`、cyan `#11a8cd`、white `#e5e5e5`，bright 对应 `#666666/#f14c4c/#23d18b/#f5f543/#3b8eea/#d670d6/#29b8db/#e5e5e5`）。`extendedAnsi` 不设置。
- **主题变更观察**：`MutationObserver` 同时观察 `document.documentElement` 与 `document.body` 的 `class`/`style`/`data-theme`/`data-mode`/`data-color-scheme` 属性，并监听 `matchMedia('(prefers-color-scheme: dark)')` 的 `change`（覆盖未来主题系统的任意切换方式）；回调重新读 token，值有变化才通知。
- **联动**：
  - `term.options.theme` 值变化才写；`minimumContrastRatio` = 4.5（浅）/ 3（深）；
  - OSC 10/11/12 应答始终用当前主题的 fg/bg/cursor；
  - `isDark` 决定 `mode2031SequenceFor(isDark)`（`?997;1n` 暗 / `?997;2n` 亮）与 DECRQM 2031 回复（与订阅态无关的明暗通知只在订阅后发）；
  - 应用切主题 → 更新 xterm 主题 →（若 omp 已订阅 2031）推 997 → omp 重查 OSC 11 → omp TUI 切换明暗主题，形成闭环。
- **DOM 背景**：`.cli-main`、`.cli-terminal-wrap` 背景改为 `var(--wb-terminal-bg, #ffffff)`，避免终端主题与容器底色在深色下不一致；搜索条/菜单/tooltip 用现有 `--wb-*` token 并在缺失处给浅色兜底，深色主题落地后随 token 自动切换。
- **Windows ConPTY 限制与 `COLORFGBG` 兜底（Gate 4 实测）**：node-pty 1.1 在 win32 仅提供 ConPTY 后端，ConPTY 作为终端模拟器会在子进程输出侧截获并自行处理 DA1 / DECRQM / OSC 10-12 查询（实测 omp 输出到 xterm 的字节流中无 `\x1b[?2031$p`、无 `\x1b]11;?\x07`、无 `\x1b[c`；`\x1b[>0q` 与 `\x1b[16t` 透传，我们的 XTVERSION/16t 应答经 Win32 input mode 到达 omp）。因此 ConPTY 下 omp 永远收不到 OSC 11 回复，启动时按 `COLORFGBG`（或默认 dark）决定初始主题，且 2031/997 链路不可达。兜底：`CliStartRequest.theme`（渲染层用 `readTerminalTheme().isDark` 传入）→ `ompbuddy:cli:start` 在 `settings.env.COLORFGBG` 未显式设置时注入 `0;15`（浅）/`15;0`（深），omp `darkFromColorFgBg` 据此以与 OmpBuddy 一致的浅/深主题启动（实测浅色启动 omp 文本 `rgb(0,0,0)`/气泡 `rgb(241,241,241)`，深色启动 `rgb(229,229,231)`/`rgb(15,18,22)`）。OSC/DECRQM/XTVERSION/16t 应答处理器仍完整保留（单测 + probe 实测通过），在非 ConPTY 或未来透传环境下生效；OmpBuddy 侧 xterm 主题/色板/容器背景仍随 token 实时切换。

### 5.9 回放一致性与输出/输入管道（P0-9）

**主进程 `electron/omp/cli.ts`**
- 新增 `private seq = 0`；`flushPending()` 每次 emit 改为 `emit("data", { data: chunk, seq: ++this.seq })`。
- `getBuffer(): { data: string; seq: number }`：`{ data: this.buffer, seq: this.seq }`。
- `BUFFER_LIMIT` 262144 → `2 * 1024 * 1024`（对齐 Orca backlog 下限 `max(2 MiB, scrollbackRows × 120)`；5000 行 × 120 字符 = 600 KB < 2 MiB）。
- 新增 `clearBuffer(): void`（`this.buffer = ""`；`seq` 不回退）。
- 缓冲切片按 UTF-16 `slice(-limit)` 可能截断开头转义序列/代理对；xterm 解析器会自行恢复（可接受，PRD 记录）。

**IPC/类型**
- `ompbuddy:cli:data` payload `{ id, data, seq }`（`CliDataEvent` 加 `seq: number`）。
- `ompbuddy:cli:buffer` 返回 `{ data, seq }`（`CliBufferResult`）。
- 新增 `ompbuddy:cli:clear-buffer`（`(id) => ok(null)`，仅当前 runtime）。
- `src/types.ts`、`electron/preload.ts`、`src/bridge.ts` 同步。

**渲染层 `CliTerminal`**
- 回放屏障：`let replaying = true; const pending: {data, seq}[] = []`。
  - 先订阅 `onCliData`：`if (replaying) pending.push(evt); else enqueueWrite(evt.data)`；
  - `api.cliBuffer(id)` 成功后：`term.write(buffer.data, () => { replaying = false; for (const e of pending) if (e.seq > buffer.seq) enqueueWrite(e.data); pending.length = 0; })`；
  - buffer 失败：`replaying = false`，按到达顺序写出 pending；
  - `disposed` 后丢弃所有回调。
- 输出写队列：`writeQueue: string[]`；`writing` 时最多保留 1 个在途 `term.write(data, cb)`（回调触发下一块；Orca 判 `terminal.write.length >= 2` 防止积压）；单块过大时按 64 KiB 切分；卸载时清空队列并忽略回调。
- 输入队列见 §5.3。
- 清除屏幕菜单调用 `term.clear()` + `api.cliClearBuffer(runtimeId)`。
- 卸载/切换会话：`runtimeId` 变化时 `CliTerminal` 以 `key={runtime.id}` 重挂载（现有），清理所有 listener、disposable、队列与 rAF。

### 5.10 退出与重启细节（P0-10）

- 现有退出浮层/启动浮层/错误态保留（`CliSessionView.tsx:200-240`）。
- 退出后：`term.options.disableStdin = true`（xterm 支持）并让 `onData` 短路，不再向已退出 PTY 写入；重启/切换模式后恢复。
- 退出码文案：`exitCode === 0` →「CLI 会话已结束」；非 0 →「CLI 会话已结束（退出码 N）」；`exitCode === null` 且带 signal →「CLI 会话已终止（信号 N）」。App 的 `onCliExit` toast 仅在非 0 时提示（现有行为保留）。
- 重启（`restartCliSession`）：先 `stopCli`（已有），新 runtime 到达后旧 `CliTerminal` 卸载、新组件从新 buffer 回放；重启期间保留退出浮层可见（不闪空白）。
- 退出浮层/错误态按钮可键盘聚焦（现有 button）；重启后 `term.focus()`（现有 rAF 内 `term.focus()`）。

## 6. 类型 / IPC / 数据流变更汇总

| 位置 | 变更 |
|---|---|
| `src/lib/cliTerminal.ts`（新） | 纯函数：`buildCliTerminalOptions`、`isImeComposing`、`resolveCliKeyAction`、`cssColorToOscRgb`、`parseOscColorQuerySlots`、`buildOscColorReplies`、`mode2031Reply`、`mode2031SequenceFor`、`isValidRegex`、`formatSearchStatus`、`chunkPasteText`、`utf8ByteLength`、`CLI_TERMINAL_*` 常量 |
| `src/lib/terminalTheme.ts` | 重写：`TerminalThemeSnapshot { theme, isDark }`、`isDarkBackground()`、`buildTerminalThemeFromVars(getVar)`（token 契约 + 浅/深 ANSI 色板）、`terminalThemesEqual()`、`minimumContrastRatioForTheme()`、`readTerminalTheme(): TerminalThemeSnapshot`、`observeTerminalTheme(cb)`；`terminalFontFamily()` 保留 |
| `src/styles/tokens.css` | 新增 `--wb-terminal-bg/fg/cursor/selection` 浅色默认值（深色主题块覆盖同名 token） |
| `src/components/right-panel/TerminalTab.tsx` | 适配 `readTerminalTheme().theme`（仅类型编译修复） |
| `src/components/CliSessionView.tsx` | `CliTerminal` 重写：选项/addons、回放屏障、写队列、键盘策略、IME、能力应答、主题同步、搜索/菜单/tooltip 挂载；props 增加 `sessionId`（已有 `sessionMeta.id`） |
| `src/components/CliTerminalSearch.tsx`（新） | 搜索条 |
| `src/components/CliTerminalContextMenu.tsx`（新） | 右键菜单 |
| `electron/omp/cli.ts` | `seq`、`getBuffer` 返回 `{data, seq}`、`BUFFER_LIMIT` 2 MiB、`clearBuffer()` |
| `electron/main.ts` | `cli:data` 加 `seq`、`cli:buffer` 返回对象、新增 `ompbuddy:cli:clear-buffer`；`cli:start` 按 `theme` 注入 `COLORFGBG`（未显式设置时） |
| `src/types.ts` | `CliDataEvent.seq`、`CliBufferResult`、`CliStartRequest.theme?: "light" \| "dark"` |
| `electron/preload.ts`、`src/bridge.ts`、`src/types.ts` | 同步类型/通道（`CliDataEvent.seq`、`CliBufferResult`、`cliClearBuffer`） |
| `src/styles/app.css` | xterm 修正、搜索条、右键菜单、链接 tooltip 样式 |
| `package.json` | 新增 3 个 `@xterm/addon-*` 依赖 |
| `tests/cli-terminal.test.cjs`（新） | 纯函数单测（见 §8） |
| `tests/core.test.cjs` | `OmpCli` buffer `seq`/`clearBuffer` 用例更新与新增 |

## 7. 错误与边界

| 场景 | 行为 |
|---|---|
| 剪贴板读取失败 | toast「读取剪贴板失败」，不发送 |
| 粘贴 > 16 MiB | toast「粘贴内容过大（上限 16 MB）」，不发送 |
| 粘贴超时（30 s） | 中止剩余块，toast「粘贴超时」 |
| 粘贴/CSI-u 发送期间切换会话/重启 | 队列丢弃（runtimeId 不匹配或 disposed），不写入新 runtime |
| IME 组合中按 Ctrl+C/V/F/Enter | 全部交给 IME/xterm；自定义 CSI-u/粘贴等 `compositionend`（200 ms 兜底） |
| 搜索正则非法 | 输入框 aria-invalid，状态「正则无效」，不调用 addon |
| 搜索无结果 / 超上限 | 「无结果」/`N+`；关闭时清 decorations |
| 链接协议非 http(s) | 不打开，忽略（`file:` 等 P1） |
| `openExternal` 失败 | toast 错误 |
| 回放中 buffer 请求失败 | 放弃屏障，按序写出已到达的实时块 |
| `cli:data` 早于 buffer 返回 | 进入 pending，buffer 写完后仅补写 `seq > buffer.seq` 的块 |
| 清除屏幕后重进 CLI | 主进程缓冲已清空，不再回放旧输出 |
| 退出后继续输入 | `disableStdin = true` + `onData` 短路，不调用 `cliWrite` |
| 容器隐藏/零尺寸 | 不 fit、不发 `cliResize`；重新可见后 rAF fit |
| 主题变化（深/浅切换） | 重新读 token → 值变化才写 `term.options.theme` 与 `minimumContrastRatio`；2031 已订阅才发 997 通知；无变化不写（不冲掉 TUI OSC 4/10/11 改色） |
| 深色主题 token 缺失/非法色值 | 按背景亮度回退内置浅/深色板；非法色值按浅色处理 |
| 回放字节中的查询 | 不应答（`replaying` 标志） |
| `xterm.write` 回调未触发/异常 | 写队列靠回调推进；回调内 try/finally 保证 `writing` 复位（防卡死） |
| Windows ConPTY 截获 DECRQM/OSC 11 查询 | xterm 收不到查询 → 应答处理器不触发（平台限制）；启动主题由 `COLORFGBG`（来自 `CliStartRequest.theme`）保证与 OmpBuddy 一致；OmpBuddy xterm 主题仍实时跟随 token |

## 8. 验收标准

1. 启动 CLI 会话：`Shift+Enter` 在 omp 输入框插入换行而非提交；`Ctrl+Enter` 同样不提交（omp 仅绑定 `shift+enter`/`ctrl+j` 为换行，`\x1b[13;5u` 会被 omp 当作提交，故映射为 `\x1b[13;2u`）；普通 Enter 正常提交。
2. 中文（微软拼音）：输入中文候选窗跟随光标，回车确认上屏不提交，退格/Esc 正常，无重复字符。
3. `Ctrl+F` 打开搜索条：输入文本显示 `n/m`，Enter/Shift+Enter 跳转并高亮，大小写/正则切换生效，非法正则提示「正则无效」，Esc 关闭并回到终端。
4. 终端输出 URL：hover 显示 URL tooltip，点击用系统浏览器打开；OSC 8 链接同样可打开。
5. 右键终端弹出菜单：复制（无选区禁用）/粘贴/全选/搜索/清除屏幕/重置终端/复制会话 ID/重启 CLI 均生效；Esc 关闭不向 TUI 发送 Esc。
6. `Ctrl+V` 粘贴多行文本：omp 输入框完整收到（括号粘贴不提前提交），>64 KiB 分块不卡死，>16 MiB 提示过大。
7. omp 启动后（xterm 解析器收到的查询，probe 实测）：`CSI ?2031$p` 得到 `?2031;2$y`（未订阅）/`1$y`（已订阅）；订阅后主题变化收到 `?997;1n|2n`；`OSC 11;?` 得到与 OmpBuddy 背景一致的 `rgb:ffff/ffff/ffff`；`CSI 16t` 得到 `6;h;wt`；`CSI >0q` 得到 XTVERSION 回复。Windows ConPTY 下这些查询被 ConPTY 截获，omp 收不到 OSC 11/DECRQM（见 §5.8.1），XTVERSION/16t 透传且应答到达 omp。
8. omp TUI 配色跟随 OmpBuddy 当前主题：浅色启动 omp 为浅色主题、深色启动 omp 为深色主题（`COLORFGBG` 兜底，实测通过）；OmpBuddy token 变化时 xterm 主题、ANSI 色板、`minimumContrastRatio`（4.5↔3）与 `.cli-main` 背景实时切换（实测通过）；2031/997 联动在非 ConPTY 透传环境下生效，Windows ConPTY 下受平台限制不触发（已记录）。
9. 切换模式/重启 CLI 后回放无重复、无乱序（实机切换对话↔CLI 与退出重启后 buffer 均为新 runtime 输出，无重复行；主进程 `seq` 单调递增、`clearBuffer` 不回退、2 MiB 截断由 `tests/core.test.cjs` 覆盖）。
10. 字体缩放 `Ctrl+=`/`Ctrl+-`/`Ctrl+0` 生效且 fit/PTY 尺寸同步（8–32 夹紧）。
11. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；`tests/cli-terminal.test.cjs` 全绿。

## 9. 测试与实测计划

- 单测 `tests/cli-terminal.test.cjs`（`ts.transpileModule` 加载 `src/lib/cliTerminal.ts`）：
  - `resolveCliKeyAction`：Ctrl+C 有/无选区；Ctrl+Shift+C；Ctrl+V/Ctrl+Shift+V/Shift+Insert；Ctrl+Shift+A；Ctrl+F；Shift+Enter → `\x1b[13;2u`；Ctrl+Enter → `\x1b[13;2u`（omp 换行序列）；Ctrl+Backspace → `\x17`；Alt+Enter 不拦截；Ctrl+=/-/0 缩放；`isComposing`/keyCode 229 全部返回 null/不拦截；repeat 行为；其他键不拦截。
  - `cssColorToOscRgb` / `parseOscColorQuerySlots` / `buildOscColorReplies`：`#fff`、`#ffffff`、`rgb(255,255,255)`、非法值；`?`、`?;?`、`[10, 11]` 双回复；回复颜色随传入主题变化（深/浅）。
  - `mode2031Reply`、`mode2031SequenceFor`：已订阅/未订阅回复、暗/亮通知序列。
  - `isValidRegex`、`formatSearchStatus`（0/`-1`/正常）、`chunkPasteText`（≤64 KiB 单块、>64 KiB 16 KiB 分块、UTF-8 不切代理对）。
- 单测 `tests/cli-terminal.test.cjs` 同文件加载 `src/lib/terminalTheme.ts`（仅 `import type`，可 `ts.transpileModule`）：
  - `isDarkBackground`：`#ffffff`/`#000000`/`#1f1f1f`/`rgb(30,30,30)`/非法值；
  - `buildTerminalThemeFromVars`：浅色默认（token 缺失 → 浅色板 + `#ffffff`）、深色 token（`--wb-terminal-bg=#1e1e1e` → 深色板 + isDark）、兜底链（`--wb-panel-bg`、`--wb-bg`）、selection/cursor 回退、`extendedAnsi` 未设；
  - `terminalThemesEqual`：相同/字段差异/`extendedAnsi` 差异；
  - `minimumContrastRatioForTheme`：浅 4.5 / 深 3。
- `tests/core.test.cjs`：`OmpCli` `getBuffer` 返回 `{data, seq}`、`seq` 递增、`clearBuffer` 清空但 seq 不回退、2 MiB 截断；`cli:data`/`cli:buffer` 形状。
- 实机（隔离 `OB_HOME` + mock 模型 + 真实 omp TUI）：
  - 启动 CLI：Shift+Enter/Ctrl+Enter 换行、中文 IME 组合、搜索、链接、右键菜单、粘贴大文本、清除屏幕、重置终端、字体缩放；
  - 抓取 omp TUI 探针回复（用 PTY 日志或 omp 调试输出确认 2031/OSC11/16t/XTVERSION 应答被收到、omp 使用浅色主题）；
  - 切换对话↔CLI 多次，确认回放无重复/乱序、无残留监听；
  - 截图确认搜索条/菜单/tooltip 样式与现有 WorkBuddy 风格一致。

## 10. 风险与兼容

- **xterm 6.0.0 vs Orca fork**：Orca 的 `vtExtensions.kittyKeyboard`、`colorSchemeQuery`、`showCursorImmediately`、`scrollbar:{width}`、`scrollable-element` 私有类名不可用；本方案全部用公开 API/parser handler 实现；`CSI ?2031$p` 的拦截依赖 xterm 的“后注册优先”语义（需实测确认注册顺序，必要时改为在 `write` 前扫描数据并自己回复，同时返回 true 阻止 xterm 默认回复）。
- **OSC 10/11/12 查询拦截**：`registerOscHandler` 返回 `true` 会吞掉该 OSC；只对 `?` 查询返回 true，其余返回 false 保留 xterm 的设色能力。
- **`seq` 与 2 MiB 缓冲**：主进程按 UTF-16 切片可能截断开头转义序列；xterm 会自行恢复。2 MiB 常驻内存可接受（单会话）。
- **IME**：Windows 中文 IME 在 Electron 37 + xterm 6 下需实机验证；若组合串重复/丢失，再按 Orca `terminal-ime-composition-route.ts` 引入组合会话跟踪（P1 备选）。
- **Windows ConPTY 截获终端查询（Gate 4 实测确认）**：ConPTY 截获子进程输出的 DA1/DECRQM/OSC 10-12 查询，omp 的 OSC 11/DECRQM 2031 无法到达 xterm，因此 omp 启动主题依赖 `COLORFGBG`（已实现），运行中 OmpBuddy 切主题时 omp TUI 不会实时跟随（OmpBuddy xterm/容器背景/色板仍实时跟随）。若未来需要 omp 实时跟随，需更换 PTY 后端或补 ConPTY 透传（非本 Plan 范围）。
- **不新增设置项**：P0 所有行为固定默认值；缩放不持久化。若审核要求持久化/可配置，转 P1。
- **omp 版本**：探针序列以 vendored 19.8.16 为准；omp 升级后需复核 `terminal-input.ts` 探针是否变化。

## 11. 待审核问题

- 审核已确认（用户指令：必须考虑项目规划中的深/浅色模式）：接受 3 个 `@xterm/addon-*` 依赖；字号/行高保持 13 / 1.25 并支持缩放；字体缩放纳入 P0；回放缓冲提升 2 MiB；`Shift+Enter`/`Ctrl+Enter` 用显式 CSI-u；深/浅色主题按 §5.8.1 token 契约实现并跟随变更。

## 12. 审核修订记录（Gate 2）

| 问题 | 修订 |
|---|---|
| 深/浅色模式未覆盖（项目已在规划） | 新增 §5.8.1 终端主题契约：`--wb-terminal-*` token、按背景亮度判定明暗、浅/深两套 ANSI 色板、`MutationObserver` + `matchMedia` 跟随、`minimumContrastRatio` 4.5/3、2031/OSC 应答联动；tokens.css 新增终端 token；验收与单测补齐 |
| `minimumContrastRatio: 1` 与 Orca 不一致 | 改为按背景亮度门控：浅 4.5 / 深 3（Orca `terminal-contrast-correction.ts`） |
| IME 延迟范围含糊（可能误延迟 xterm `onData`） | 明确仅自定义发送（CSI-u、粘贴）在组合期延迟；`onData` 不延迟 |
| 链接 tooltip 未定义换行/宽度 | 补充 `pre-wrap`/`break-all`/最大宽度，对齐 Orca |
| 退出重启期间浮层消失（`startCliSession` 先清空 runtime） | 重启已退出 runtime 时保留旧 `CliTerminal` 与退出浮层直到新 runtime 到达（`startCliSession` 仅对未退出 runtime 清空；失败保留浮层可重试） |
| `readTerminalTheme()` 返回值变更影响右栏终端 | `TerminalTab` 适配 `readTerminalTheme().theme`，纳入关联代码 |

## 13. 实施与实测记录（Gate 3–5）

- 提交：`9511854d9f`（分支 `Jayvinz/cli-panel-opt`）。
- 单测：`npm run typecheck` 通过；`npm test` 158 项（158 pass / 0 fail，含新增 `tests/cli-terminal.test.cjs` 15 项与 `tests/core.test.cjs` OmpCli `seq`/`clearBuffer`/2 MiB 用例）；`npm run build:debug`、`npm run build:prod` 通过。
- 实机（隔离 `OB_HOME` + mock OpenAI SSE 模型 + 真实 omp 19.8.16 TUI，Electron 37）：
  - Shift+Enter 换行不提交、普通 Enter 提交并收到 mock 回复；`\x1b[13;5u` 实测会被 omp 提交；改为 `\x1b[13;2u` 后在最终 debug 构建复测 Ctrl+Enter：不提交、换行插入（CE1/CE2 分两行）。
  - 搜索：`Ctrl+F` 打开并聚焦，输入 `Mock` 显示 `1/5`，Enter 跳转 `2/5`，切正则 + 非法 `(` 显示「正则无效」且 `aria-invalid=true`，Esc 关闭并回焦终端。
  - 字体缩放：`Ctrl+=` 13→14（cols 168→156 / rows 39→33），`Ctrl+-` 两次 12，`Ctrl+0` 回 13，`onResize` 触发 `cliResize`。
  - 右键菜单：8 项顺序正确；无选区复制禁用；Esc 关闭并回焦终端且不向 TUI 发送 Esc；全选/复制/复制会话 ID（与 runtime.sessionId 一致）/清除屏幕（主进程 buffer 清空、seq 不回退）/重置终端（不清 buffer）均生效；菜单视口夹紧。
  - 粘贴：Ctrl+V / Ctrl+Shift+V / Shift+Insert 均到达 omp；70–100 KiB 走 16 KiB 分块到达（omp 折叠为 paste 标记）；>16 MiB 提示「粘贴内容过大（上限 16 MB）」。
  - IME：组合期间 Shift+Enter 延迟，`compositionend` 后换行生效；无 `compositionend` 时 200 ms 兜底生效；`isComposing` keydown 不被自定义处理器拦截。
  - 链接：WebLinksAddon 与 OSC 8 `linkHandler` hover 均显示 URL tooltip（`pre-wrap`/`break-all`），移开/离开隐藏。
  - 主题：浅色启动 omp 浅色（`COLORFGBG=0;15`，最终 debug 构建复测 Tip 色 `rgb(121,82,189)`）、深色启动 omp 深色（`15;0`，文本 `rgb(229,229,231)`/气泡 `rgb(15,18,22)`）；token 覆盖 `--wb-terminal-bg:#1e1e1e` 后 xterm 主题/ANSI/`minimumContrastRatio=3`/`.cli-main` 背景实时切换，恢复后回浅色（`4.5`）。
  - 退出/重启：Ctrl+C 退出后退出浮层显示「CLI 会话已结束」+ 按钮，`disableStdin=true`；点「重新启动 CLI」后新 runtime 挂载、旧 buffer 不重放、无重复行；对话↔CLI 切换后回放无重复。
  - probe CLI（`OB_OMP_CLI`）验证 xterm 应答：DECRQM 2031 → `\x1b[?2031;2$y`/`;1$y`，XTVERSION → `\x1bP>|xterm.js(6.0.0)\x1b\\`，16t → `\x1b[6;18;7t`，OSC 10/11/12 查询 → `rgb:…`（ConPTY 下 OSC 回复被 ConPTY 截获，probe 侧仅收到 Win32 input mode 事件）。
- 未覆盖/限制：微软拼音真实候选窗交互（仅验证组合事件路径与延迟逻辑）；`openExternal` 实际拉起浏览器未点击验证（仅校验协议过滤与 tooltip）；ConPTY 下 omp 运行中主题实时切换不可达（见 §10）。
- 复审修复（`bb34ff376d`）：重复的一次性快捷键动作返回 `{ type: "none" }` 并由组件吞掉（不再把重复 Ctrl+C/Ctrl+V/Ctrl+F 变成 `\x03`/`\x16`/`\x06` 发给 omp）；`readTerminalTheme` 改读 `body`（继承 `:root`，兼容 body 级主题覆盖）；链接 tooltip 用 ref 测量后夹紧在 `.cli-terminal-wrap` 内、上方放不下翻到光标下方、`term.onScroll` 隐藏；`cliTerminal` 复用 `terminalTheme.parseColor`（删重复 33 行），测试 loader 支持相对 `.ts` 导入；回放过滤提取 `pendingAfterSeq` 并补单测；回放结束后到达的 `seq <= lastBufferSeq` 实时块丢弃。实机复测：col 0 长 URL tooltip 在窗格内（左 204 ≥ 窗格 196、右 844 ≤ 1445）且翻到光标下方；中间行 tooltip 在光标上方；滚动后隐藏；typecheck / test(159 pass) / build debug+prod 通过。
