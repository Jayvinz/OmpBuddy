# OmpBuddy Brand Guide

v1.0 · 2026-12-31

OmpBuddy 是一个**基于 omp 的开源桌面 Coding Agent**：既能写代码，也能处理文档、资料与日常办公。本目录是它的正式品牌资产与使用规范。

![OmpBuddy brand board](board.png)

---

## 1. 命名与定位

| 项 | 正式值 |
|---|---|
| 项目名 / 展示名 | **OmpBuddy** |
| 含义 | `Omp` = omp 内核 / 血统；`Buddy` = 桌面伙伴 |
| 定位 | 开源、本地优先的 Windows 桌面 Coding Agent，兼容日常与办公使用 |
| GitHub 仓库 | `Jayvinz/OmpBuddy`（从 `Jayvinz/PiBuddy` 改名，旧地址自动跳转）；后续可迁到组织 `ompbuddy/ompbuddy` |
| 包名 | `ompbuddy`（`package.json`、npm、PyPI 均可用；截至 2026-12-31 查询未被占用） |
| Windows 程序名 | `OmpBuddy.exe`；`productName: "OmpBuddy"`；`appId: "com.ompbuddy.app"`；打包目录 `release/OmpBuddy-win32-x64/` |
| 主域名 | `ompbuddy.com`（.dev / .app 作为文档与下载站） |
| 上游 | [oh-my-pi / omp](https://github.com/can1357/oh-my-pi)（独立开源项目） |

**域名与命名空间（2026-12-31 查询，未购买/未注册，可随时变化）：**

- `ompbuddy.com` / `.dev` / `.app` / `.io` / `.ai` / `.sh` / `.org` / `.net` 均未注册；`.cn` 已被注册；`.co` 未查询。
- GitHub 用户/组织标识 `ompbuddy` 未被占用；`github.com/Jayvinz/OmpBuddy` 目前不存在（可直接改名）。
- npm / PyPI 的 `ompbuddy` 未被占用。

### 一句话定位

- **中文**：基于 omp 的开源桌面 Coding Agent，写代码，也处理日常与办公。
- **English**: An open-source desktop coding agent built on omp, for code and everyday work.
- **详细版（中文）**：OmpBuddy 是 omp coding agent 的开源桌面版：在你的 Windows 电脑上，把写代码、文档处理、资料整理与日常办公放进同一个本地工作台。应用数据、密钥与会话保存在本机；模型请求会发送到你配置的服务商。代码与品牌资产开放可查。
- **详细版（English）**: OmpBuddy is an open-source Windows desktop app that puts the omp coding agent to work on code, documents, and everyday office tasks — local-first, transparent, and yours.

### Tagline

- **品牌 tagline（EN）**：`Code & everyday work, with an open-source buddy.`
- **品牌 tagline（中文）**：`写代码，也搞定日常与办公。`
- **描述句（EN）**：`Open-source desktop coding agent built on omp.`
- **描述句（中文）**：`基于 omp 的开源桌面 Coding Agent`
- **GitHub About（EN，≤120 字符）**：`Open-source desktop coding agent built on omp — for code, documents, and everyday work.`
- **GitHub About（中文）**：`基于 omp 的开源桌面 Coding Agent：写代码，也处理日常与办公。`

### 写法规则

- 正文与标题：**OmpBuddy**（大写 O、大写 B，一个词，不加空格）。
- URL、仓库路径、包名、文件名：`ompbuddy`（全小写）。
- 上游项目写 `omp`（小写），如 “omp 内核”“omp coding agent”“built on omp”。
- 不要写：`OMPBuddy`、`Omp Buddy`、`Omp-Buddy`、`OmpBuddy app`（作为官方名时）。
- 中文不音译；首次出现可写 “OmpBuddy（基于 omp 的开源桌面 Coding Agent）”，之后直接用 OmpBuddy。
- 不使用 “WorkBuddy 风格”“PiBuddy” 作为对外身份；WorkBuddy 只作为界面参考，不进入品牌文案。

---

## 2. 标志与图标

### 图形含义

- **π**：来自 omp 的核心符号，保留技术血统；圆角化、加粗，变成可亲近的形状。
- **两只眼睛**：`Buddy` 的“在场感”，一个坐在你桌面上的伙伴，而不是冷冰冰的终端。
- **圆角方形 + 绿色渐变**：桌面应用的稳定感、开源绿、办公场景的友好度。
- **Omp 绿色 + Buddy 深墨**：`omp` 是开源引擎，`Buddy` 是安静可靠的桌面层。

### 借鉴与原创边界

**参考：**

- [oh-my-pi](https://github.com/can1357/oh-my-pi)：π 符号、开发者工具的克制感；[omp.sh](https://omp.sh) 的深底 π 图标。
- WorkBuddy（[workbuddy.cn](https://www.workbuddy.cn/) / [workbuddy.ai](https://www.workbuddy.ai/)）：圆角绿色应用图标、白色/暖白的“伙伴感”与双眼表情、带终端提示感的字标处理。

**原创，不复制：**

- 不复制 WorkBuddy 的鲸鱼轮廓、`WORKBUDD>_` 字标结构、`#0EC8A9 / #01C886` 官方配色。
- 不复制 omp 官方图标的笔画、橙色连接块与 `#f84fcc → #9362f4 → #00dbe4` 渐变。
- 本标志是**π + 双眼**的原创组合；字标为 Manrope 800 的 `OmpBuddy`；`OmpBuddy_` 下划线版是可选终端彩蛋，不是官方名的一部分。
- OmpBuddy 是独立开源项目，不代表 omp / Stencil Labs 或腾讯 WorkBuddy 官方，也不受其背书。

### 构造参数（SVG 可直接读数）

- 画板：`1024 × 1024`
- 圆角方形底：`x=64, y=64, w=896, h=896, rx=224`（圆角 21.9%，四周留白 6.25%）
- 底色渐变：`#0B7F68 → #129A62`，左上到右下
- π：横杠 `y=360, x=280..744`，左腿 `x=362`，右腿 `x=662`，末端 `y=720`，笔画 112，圆头
- 双眼：`76 × 120` 胶囊，`rx=38`，位置 `(430,454)` 与 `(518,454)`，与 π 同为 Cream `#F7F2E7`
- Favicon：满版 1024 圆角底，无外边距；π 笔画 140，双眼 `88 × 150`；16px 下可辨认 π

### 最小尺寸与留白

| 资产 | 最小尺寸 | 说明 |
|---|---|---|
| App 图标 / `icon.svg` | 16 × 16 px | 主要图标；16px 可辨认 π，双眼在 64px 以上清晰 |
| Favicon / `favicon.svg` | 16 × 16 px | 用满版简化版（由 `icon.svg` 简化，见 `favicon.svg`）；16px 以 π 轮廓为主 |
| 标记 `mark-*.svg` | 16 × 16 px | 不需要文字时使用 |
| 水平组合（不带 tagline）：`logo-horizontal.svg`、`logo-horizontal-dark.svg`、`logo-horizontal-terminal*.svg`、`logo-mono.svg` | 160 px 宽（屏幕） / 40 mm（印刷） | 更小时请改用 `icon.svg` 或 `mark-*.svg` |
| 带 tagline 的水平组合：`logo-horizontal-tagline*.svg`、`logo-horizontal-zh*.svg` | 420 px 宽 | 英文 tagline ≥ 12 px、中文 tagline ≥ 15 px；更小时请改用不带 tagline 的组合 |
| 垂直组合 `logo-stacked*.svg` | 96 px 宽 | 用于方形/居中版位 |

- 留白：组合标志四周至少保留图标高度的 25%；不要把文字或图形贴到圆角方形边缘。
- 不要拉伸、旋转、改色、加描边/阴影、改眼睛比例、单独移动眼睛；不要给字标加额外符号（`_` 只存在于 terminal 版本）。
- 背景：浅底用 `logo-horizontal.svg` / `logo-horizontal-tagline.svg` / `logo-horizontal-zh.svg`；深底用 `-dark` 版本或 `logo-mono.svg`；避免放在高饱和绿色、杂乱照片上。
- `icon.svg` 绿底在浅色与深色任务栏都可用；`mark-light.svg` 只用于浅底，`mark-dark.svg` 只用于深底，`mark-mono.svg` 用 `currentColor`。

### 文件清单

```
brand/
├─ board.png                      1600×1322 品牌总览
├─ icon.ico                       16/20/24/32/40/48/64/128/256 多尺寸 Windows 图标
├─ icon.icns                      16–1024 macOS 应用图标（由 png/icon-*.png 生成）
├─ favicon.ico                    16/32/48/256 网站图标
├─ README.md                      本指南
├─ svg/
│  ├─ icon.svg                    主应用图标（绿色圆角方形 + π 双眼）
│  ├─ favicon.svg                 网站/浏览器用满版简化图标
│  ├─ mark-light.svg              π 双眼标记（Buddy Green，浅底）
│  ├─ mark-dark.svg               π 双眼标记（Cream，深底）
│  ├─ mark-mono.svg               π 双眼标记（currentColor）
│  ├─ wordmark.svg                两色字标（浅底：Omp 绿 + Buddy 墨）
│  ├─ wordmark-dark.svg           两色字标（深底：Omp Mint + Buddy Cream）
│  ├─ wordmark-mono.svg           单色字标（currentColor）
│  ├─ logo-horizontal.svg         图标 + 字标（浅底）
│  ├─ logo-horizontal-dark.svg    图标 + 字标（深底）
│  ├─ logo-horizontal-terminal.svg      可选：OmpBuddy_ 下划线终端版（浅底）
│  ├─ logo-horizontal-terminal-dark.svg 可选：OmpBuddy_（深底）
│  ├─ logo-horizontal-tagline.svg       EN tagline 组合（浅底）
│  ├─ logo-horizontal-tagline-dark.svg  EN tagline 组合（深底）
│  ├─ logo-horizontal-zh.svg            中文 tagline 组合（浅底）
│  ├─ logo-horizontal-zh-dark.svg       中文 tagline 组合（深底）
│  ├─ logo-stacked.svg            垂直组合（浅底）
│  ├─ logo-stacked-dark.svg       垂直组合（深底）
│  ├─ logo-mono.svg               单色水平组合（currentColor）
│  └─ social-card.svg             1200×630 Open Graph / 社交卡
└─ png/
   ├─ icon-{16,20,24,32,40,48,64,128,256,512,1024}.png
   ├─ favicon-{16,32,48,256}.png
   ├─ logo-horizontal-{light,dark}.png
   ├─ logo-horizontal-tagline-{light,dark}.png
   ├─ logo-horizontal-zh-{light,dark}.png
   ├─ logo-horizontal-terminal-{light,dark}.png
   ├─ logo-stacked-{light,dark}.png
   ├─ logo-mono-ink.png
   ├─ mark-{light,dark}.png
   ├─ wordmark-{light,dark,mono-ink}.png
   └─ social-card.png
```

SVG 中的文字已转为轮廓（不依赖本机字体）；中文 tagline 轮廓来自 Noto Sans SC（SIL OFL 1.1），字标与英文 tagline 来自 Manrope（SIL OFL 1.1）。如果之后要改字标，请用原字体重新导出，不要用别的字体手打替代。

---

## 3. 色彩

| 名称 | Hex | 角色 |
|---|---|---|
| **Buddy Green** | `#0B7F68` | 主品牌绿；浅底图形/标题；图标渐变起点 |
| **Leaf** | `#129A62` | 渐变终点；图表/成功强调；图标渐变终点 |
| **Mint** | `#36E08B` | 深底字色（“Omp”深底字标）、在线/可用状态 |
| **Ink** | `#12211C` | 正文、深色表面、“Buddy”字标 |
| **Cream** | `#F7F2E7` | 图标前景、深底文字 |
| **Paper** | `#FBF8F1` | 页面底色、文档底色 |
| **Buddy Amber** | `#F2B84B` | 次级状态/提醒/插画点缀（少量，不用于正文） |
| **Slate** | `#5F6F66` | 次级文本、说明文字 |
| **Sage** | `#A9C4B6` | 深底英文 tagline、深底次级文字 |
| **Paper Deep** | `#F1EADC` | 社交卡背景渐变终点 |

**对比度（WCAG 计算值）：**

- Ink / Paper：15.7:1；Ink / Cream：14.9:1
- Cream / Ink：14.9:1；Mint / Ink：9.7:1
- Buddy Green / Paper：4.7:1；Slate / Paper：5.0:1
- Sage / Ink：8.9:1；Paper Deep / Ink：13.9:1
- 图标渐变 `#0B7F68 → #129A62`，Cream 在其上 4.4:1 → 3.2:1（非文本大图形 ≥ 3:1）
- Buddy Amber 只作状态/插画，不用于正文；浅底上如需琥珀色文字，请用更深的 `#7A5200` 一类并另行验对比度。

**用法：**

- 主视觉：Paper / Cream 底 + Ink 正文 + Buddy Green 强调；深色区：Ink 底 + Cream 正文 + Mint 点缀。
- 不使用 AI 工具常见的紫蓝渐变 + 闪光符号；图标渐变只用于圆角方形底。
- 图表/多系列配色可从品牌绿系扩展到辅助色，但品牌识别点始终是“π + 双眼 + 绿/墨/奶油纸”。

---

## 4. 字体

| 用途 | 字体 | 备注 |
|---|---|---|
| 字标 / 大标题 | **Manrope 800** | SIL OFL 1.1；字距 -0.03em；英文数字与界面标题也用 Manrope 700/600 |
| 中文标题 / 正文 | **Noto Sans SC** / 微软雅黑 / PingFang SC | 开源/跨平台首选 Noto Sans SC；Windows 回退 Segoe UI Variable + 微软雅黑 |
| 代码 / 终端 / 元信息 | **JetBrains Mono** / Cascadia Code / Consolas | 技术标签、代码、版本号；正文不要用等宽字体 |
| 图标 | 无字体 | 纯 SVG 几何 |

- 中文用字原则：中文用 Noto Sans SC Bold/Medium，英文用 Manrope；不要把中文粗体硬压进 Manrope。
- 字标是图形资产（`wordmark.svg`），不要在界面文字中再用其他字体手写 “OmpBuddy”。

---

## 5. 设计哲学

1. **π 是根（Pi is home）** —— 以 omp 的 π 符号为核心，圆角化并加一双眼睛。技术血统一眼可见，但不是冷冰冰的插件或工具条。
2. **一桌两用（Code & office）** —— 写代码与处理文档、表格、资料、邮件、日常办公共用一张桌子。保留终端能力，也保持办公软件的耐心与可读性；不把产品做成“只给工程师”的 IDE。
3. **开源、本地（Open & local）** —— 应用数据、密钥与会话保存在本机；模型请求会发送到你配置的服务商；代码与品牌资产随仓库开放可查；不做黑盒、不搞紫蓝渐变 + 闪光符号那套 AI 装饰。
4. **伙伴，不是吉祥物（Buddy, not mascot）** —— 两只眼睛只是“在场感”。可以温暖，但不卖萌、不幼稚；专业，但不摆架子。界面里不出现卡通角色、表情包或“它爱你”的文案。
5. **16px 也认得（Legible at 16px）** —— 图标与标记先过 16px 小尺寸关：16px 认出 π，双眼在大尺寸补全表情；再谈细节。一个图形、两个元素、三个主色，任何触点都清楚。

### 界面中的应用原则（给后续 UI）

- 应用标题栏/侧栏头像使用 `icon.svg` 或 `mark-*.svg`；不要在界面里另画 π 或眼睛。
- 主按钮用 Buddy Green / Ink 的清晰对比；Mint 只放在深底或状态点。
- 圆角与间距：图标圆角约 22%；卡片圆角 12–22px；4px 基准栅格。
- 动效：短（150–220ms）、缓、可关闭；双眼不做持续眨眼动画（除非用户主动开启），避免分散注意。
- 空状态/欢迎页可以讲“伙伴”故事，但工作流中保持克制。

---

## 6. 语气与文案

**人格：靠谱的桌面伙伴。** 温暖、直白、开源、具体；像一个坐在旁边的同事，而不是客服或吉祥物。

| 推荐 | 避免 |
|---|---|
| “写代码，也搞定日常与办公。” | “颠覆一切的最强 AI 生产力平台” |
| “本地优先：应用数据与密钥保存在本机，模型请求发往你选择的服务商。” | “无所不能 / 10x / 革命性 / 超级智能” |
| “开源可查、可改、可自己构建。” | “全自动，不用你操心” |
| “让它帮你把这份表格整理一下。” | “可爱的小伙伴正在努力思考哦～” |
| 具体任务 + 结果 + 边界 | 堆砌感叹号、绑架式营销、伪造紧迫感 |

**常用 copy：**

- 应用 About：`OmpBuddy 0.1.0 — 基于 omp 的开源桌面 Coding Agent，写代码，也搞定日常与办公。`
- GitHub 顶部：`OmpBuddy 是一个基于 omp 的开源桌面 Coding Agent：写代码、读文档、整理文件、处理日常办公。应用数据与密钥保存在本机，模型请求发往你配置的服务商。`
- 网站 hero 标题：`写代码，也搞定日常与办公。` / 副标题：`把 omp coding agent 装进你的 Windows 桌面；开源、本地优先。`
- 社交 bio：`Open-source desktop coding agent built on omp. Code & everyday work, with a buddy.`
- 新闻稿/公告：用 “OmpBuddy” 开头；首次出现后可以简称 “OmpBuddy”，不要简称 “OB”。

---

## 7. 开源品牌治理与许可

- **代码许可**：当前根目录尚无 `LICENSE`。上游 `vendor/oh-my-pi` 为 **MIT**（Copyright 2025 Mario Zechner；2025–2026 Can Bölük；2026 Stencil Labs, Inc.）。若要公开发布，建议在根目录补一个与上游兼容的许可证：
  - 想最大化采用：**MIT**；
  - 想防止闭源分发/网络服务白嫖：**AGPL-3.0**（需确认与内嵌依赖兼容）。
  - 选哪个是作者的法律决定；本文不代替法律意见。
- **品牌资产**：建议 `brand/` 采用 **CC BY 4.0**（署名即可复用，需注明 “OmpBuddy brand assets, CC BY 4.0”）；项目名、字标与图标不因代码许可证而自动授予商标权。商业/公开使用前请单独做商标检索；本文档只做了命名空间与域名查询，**未做商标库检索**。
- **独立关系**：OmpBuddy 是独立开源项目，与 Stencil Labs（omp）及腾讯（WorkBuddy）无隶属或背书关系。“omp” 与 “WorkBuddy” 是其各自权利人的名称；不在 OmpBuddy 的宣传中使用其官方 logo、鲸鱼图形或 `WORKBUDD>_` 字标。
- **字体许可**：Manrope 与 Noto Sans SC 均为 SIL OFL 1.1；本目录的 SVG 只包含轮廓，不附带字体文件。若后续分发字体文件，请附上对应 OFL 文本。
- **归属文案示例**：`OmpBuddy is an independent open-source project built on omp. Not affiliated with or endorsed by Stencil Labs or Tencent WorkBuddy.`

---

## 8. 参考研究记录

**为什么是 OmpBuddy（2026-12-31 检查）：**

| 候选 | 结论 | 事实 |
|---|---|---|
| **OmpBuddy** | **采用** | GitHub 标识 `ompbuddy` 未占用；`ompbuddy.com/.dev/.app/.io/.ai/.sh/.org/.net` 未注册；npm/PyPI `ompbuddy` 未占用；契合“桌面伙伴 + 办公”定位 |
| PiCode | 排除 | `getpicode.app` 是现成的开源 AI 代码编辑器，5.x，提供 Windows 安装包与移动端；GitHub `Tomas-Platero/PiCode`；`hieunc229/Pie` README 自称 PiCode；`picode` GitHub 标识 2014 年起被占；`picode.com/.dev/.app/.ai/.io/.sh/.cn/.xyz` 均已注册 |
| OmpCode | 排除 | GitHub `jchanghong023/OmpCode` 等已占用，且是同类 omp 桌面 GUI |
| PiBuddy | 排除 | Pi 生态已有 `pi-buddy` 官方包与多个同名项目；`pibuddy.cn` 已被注册；与 WorkBuddy 命名过于贴近 |
| OmpNest | 未采用 | 命名空间干净，但 “Nest” 与日常/办公定位及创始人偏好不合（2026-12-31 决策改为 OmpBuddy） |

**设计参考：**

- oh-my-pi：https://github.com/can1357/oh-my-pi （`assets/icon.svg`：白色 π + 橙色连接块；`assets/hero.png`）
- omp 官网：https://omp.sh （深底 `#0f0a14` + 品红/紫/青渐变 π）
- WorkBuddy：https://www.workbuddy.cn/ 、https://www.workbuddy.ai/ （官方 logo：绿色圆角方形 + 白色有机图形 + 双眼；社区整理的字标参考：`WORKBUDD>_`）
- 说明：WorkBuddy 的 community-supplied SVG 仅用于视觉研究，不作为 OmpBuddy 资产再分发；OmpBuddy 的图形与字标均为重新绘制。

---

## 9. 落地状态

品牌资产已应用到应用代码与仓库文档：

1. **代码身份**：`package.json` 为 `name: "ompbuddy"` / `productName: "OmpBuddy"` / `license: "MIT"`；`scripts/package.mjs` 输出 `release/OmpBuddy-<platform>-<arch>/`、`OmpBuddy.exe` / `OmpBuddy.app` / `OmpBuddy`，`appBundleId` / Windows AppUserModelId 为 `com.ompbuddy.app`；Windows/macOS 嵌入 `brand/icon.ico` / `brand/icon.icns`，Linux 使用 `brand/png/icon-512.png`。
2. **界面标志**：`src/components/Logo.tsx` 内联 `icon.svg` 的 π+双眼标记；侧栏品牌区、标题栏菜单标题、窗口标题、About、助手名称与 7 种语言 locale 已改为 OmpBuddy；默认浅色/深色 token 与窗口外壳采用 Buddy Green / Ink / Cream / Paper 色板，字体栈加入 Manrope / Noto Sans SC / JetBrains Mono。
3. **数据目录**：`electron/paths.ts` 使用 `%APPDATA%/OmpBuddy[-debug]`、`%LOCALAPPDATA%/OmpBuddy[-debug]/worktrees`、`~/OmpBuddy[-debug]/workspaces`；首次启动通过 `migrateLegacyUserDataDir()` 将旧 `%APPDATA%/PiBuddy[-debug]` profile 一次性重命名为新目录（不覆盖已有新目录），旧工作区/Worktree 绝对路径保持兼容；`tests/paths.test.cjs` 覆盖迁移与覆盖保护。
4. **许可证与文档**：根目录 `LICENSE` 采用 MIT；`README.md` 换用 OmpBuddy hero 与文案，`AGENTS.md`、`docs/configuration.md`、CI 产物名同步更新；`public/favicon.svg` / `public/favicon.ico` 复制自 `brand/`。
5. **GitHub 已完成**：仓库已改名为 `Jayvinz/OmpBuddy`，About 描述与 Topics（`omp`, `coding-agent`, `desktop-app`, `electron`, `open-source`, `windows`, `macos`, `linux`, `productivity`）已设置。临时官网为 `https://ompbuddy.atoken.tech`（`package.json` 的 `homepage` 与 README 已指向该地址）；**待手动操作**：在仓库 Settings 上传 `brand/png/social-card.png` 作为 Social preview；后续再决定是否注册 `ompbuddy.com` 及可选 `.dev` / `.app`。

**README hero 可直接用：**

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="brand/svg/logo-horizontal-tagline-dark.svg">
    <img src="brand/svg/logo-horizontal-tagline.svg" width="560" alt="OmpBuddy — Code & everyday work, with an open-source buddy.">
  </picture>
</p>
<h1 align="center">OmpBuddy</h1>
<p align="center">基于 omp 的开源桌面 Coding Agent — 写代码，也搞定日常与办公。</p>
```

---

*OmpBuddy Brand Guide · v1.0 · 2026-12-31 · 资产以 `brand/` 目录为准*
