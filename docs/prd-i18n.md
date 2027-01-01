# OmpBuddy 多语言（i18n）支持需求文档（含阿拉伯语 RTL）

- 状态：已实施，待审核
- 范围：界面 7 语言（简体中文 / 繁體中文 / English / 日本語 / 한국어 / Русский / العربية）：渲染层全部 UI 文案、Electron 主进程用户可见文案（原生对话框标题与错误消息）、日期/数字/相对时间格式、界面语言设置与系统语言检测、阿拉伯语 RTL 布局；不翻译 omp 内核输出、用户内容、模型/供应商名、日志文件与仓库文档
- 对齐：不新增依赖；沿用 `OmpBuddySettings` + `IpcResult` + `node:test` 纯函数测试约定；沿用 `src/lib/*` 纯逻辑与 `src/components/*` 展示组件分层
- 关联代码：`electron/store.ts`、`electron/main.ts`、`electron/screenshot/service.ts`、`electron/i18n.ts`（新）、`electron/locales/*`（新）、`src/App.tsx`、`src/types.ts`、`src/components/SettingsModal.tsx`、`src/components/TitleBar.tsx`、`src/lib/i18n.ts`（新）、`src/lib/locale.ts`（新）、`src/locales/*`（新）、`tests/i18n.test.cjs`（新）、`src/styles/*`、`index.html`

## 1. 背景与目标

现状（代码证据见 §3）：OmpBuddy 全部界面文案为硬编码简体中文，无 i18n 模块、无语言设置、无系统语言检测；96 个源文件含中文字符（约 2.1 万汉字，含注释）。按 TypeScript AST 统计：渲染层（`src/`）含中文的字符串/模板/JSX 文本去重后约 1740 条，Electron 侧约 380 条（含日志）。英文用户与日/韩/俄/阿用户无法使用；繁体用户看到简中。

目标：

1. 界面支持 7 种语言：`zh-CN`（简体中文，源语言）、`zh-TW`（繁體中文）、`en`（English）、`ja`（日本語）、`ko`（한국어）、`ru`（Русский）、`ar`（العربية，RTL）。
2. 设置 → 通用新增「界面语言」选择；保存后整个界面切换（渲染层整页重载一次，语言缓存于 localStorage 供模块级 `t()` 常量重新求值），不重启应用、不重启 omp 内核。
3. 首次启动按系统语言匹配（`navigator.language` / `app.getLocale()`），未匹配回退 `en`；升级用户保持 `zh-CN` 不跳变。
4. 语言选择持久化到 `settings.json` 的 `language` 字段。
5. 非简中界面下，除用户内容、模型/供应商名、omp 内核输出、系统异常原文、品牌名 OmpBuddy 外，无中文残留。
6. 阿拉伯语下 `dir="rtl"`，主界面（标题栏、侧栏、设置、聊天区、右面板、对话框、菜单、toast）可用、不截断、方向正确。

## 2. 语言矩阵与选型

| 代码 | 语言 | 名称（自身语言） | 方向 | 来源 |
|---|---|---|---|---|
| `zh-CN` | 简体中文 | 简体中文 | LTR | 源语言，全部 key 的基准 |
| `zh-TW` | 繁體中文 | 繁體中文 | LTR | 人工翻译，台湾术语（非机械字形转换） |
| `en` | English | English | LTR | 人工翻译，未匹配系统语言的回退 |
| `ja` | 日本語 | 日本語 | LTR | 热门语言 ①（英语熟练度低、开发者规模大） |
| `ko` | 한국어 | 한국어 | LTR | 热门语言 ②（英语熟练度中低、开发者规模大） |
| `ru` | Русский | Русский | LTR | 热门语言 ③（英语熟练度低、开发者规模大） |
| `ar` | العربية | العربية | **RTL** | 热门语言 ④（英语熟练度低、中东/北非用户规模大；需 RTL 布局） |

选型依据：非英语母语、英语熟练度低/中低、开发者与 AI 工具用户规模大、Windows 桌面语言。排除：西班牙语/葡萄牙语（英语熟练度中等，列为 P2 候选）；法语/德语（英语普及率高）。

系统语言映射（`detectLanguage`，BCP-47 前缀匹配，大小写不敏感）：

| 系统标签 | 结果 |
|---|---|
| `zh-Hant*`、`zh-TW`、`zh-HK`、`zh-MO` | `zh-TW` |
| `zh-Hans*`、`zh-CN`、`zh-SG`、其他 `zh*` | `zh-CN` |
| `en*` | `en` |
| `ja*` | `ja` |
| `ko*` | `ko` |
| `ru*` | `ru` |
| `ar*` | `ar` |
| 其他/空 | `en` |

## 3. 现状与代码证据

| 现状 | 位置 | 说明 |
|---|---|---|
| 设置结构 | `electron/store.ts:81-94` | `OmpBuddySettings` 无 `language` 字段；`normalizeSettings`（`store.ts:218`）手写白名单校验 |
| 设置加载/迁移 | `electron/store.ts:558-585` | `read()`：`parseFile` 返回 `{ settings, hasLanguageKey }`；无 `language` 键的旧文件迁移为 `zh-CN`，键存在但非法则保持 `undefined`（回退系统语言）；无文件走 `normalizeSettings({})`（新装） |
| IPC 校验 | `electron/store.ts:312`、`electron/main.ts:833-841` | `validateSettingsInput` 校验保存输入；错误消息会到渲染层 toast |
| 设置保存/重启条件 | `src/App.tsx:3245-3253` | `saveSettings` 仅在 `approvalMode`/`providers`/`env` 变化时重启内核；语言不得进入该条件 |
| 通用设置区 | `src/components/SettingsModal.tsx:384` | 「默认工作区」「默认思考强度」两行；语言选择放该组第一行 |
| 标题栏菜单 | `src/components/TitleBar.tsx:194-251` | 菜单/子菜单标签硬编码中文，带 `&&X` 助记符；`MENU_MNEMONICS`（54-59）固定 e/w/h/a；`formatMenuLabel`（77-88）、`mnemonicOf`（89-92）解析 `&&`；`STATUS_OPTIONS`/`DATE_OPTIONS`（61-75）为模块级常量，语言切换依赖整页重载重算 |
| 原生对话框标题 | `electron/main.ts:1221,1235,1335,1339,1502` | 5 处硬编码中文 `title` |
| 主进程错误消息 | `electron/main.ts:186-189`、各 `electron/**/*.ts` | `fail(err)` 把 `Error.message` 原样返回渲染层；约 180 处 `new Error("中文")` |
| 窗口标题/通知 | `electron/main.ts:2092,2189`、`electron/automations/service.ts:598-647` | 窗口标题 `OmpBuddy`（品牌，不译）；自动化通知 title/body 由主进程拼装后经 `ompbuddy:notify` 发送，归 `electron/i18n.ts` 词典覆盖 |
| HTML 语言 | `index.html:2` | `lang="zh-CN"` 固定 |
| 硬编码日期格式 | `src/components/WorktreeCleanupDialog.tsx:33`、`src/lib/goalLoop.ts:69` | `toLocaleString("zh-CN")` / `toLocaleTimeString("zh-CN")` |
| 相对时间中文 | `src/lib/messages.ts:106-112`、`src/lib/globalSearch.ts:90-95`、`src/lib/automations.ts:72` | 「刚刚 / N 分钟前 / N 小时前 / N 天前 / 即将运行」 |
| 内部日期解析 | `electron/automations/schedule.ts:204,232` | `en-US` 仅用于 cron 时区计算，非展示，保持不变 |
| 字体栈 | `src/styles/tokens.css:3-5` | `"PingFang SC", "Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", system-ui…`，无显式日/韩/阿拉伯字体 |
| 物理方向 CSS | `src/styles/*.css`、`src/screenshot-editor/editor.css` | `left/right/margin-left/margin-right/padding-left/padding-right/border-left/border-right/text-align` 共约 186 处 |
| 测试加载方式 | `tests/*.cjs` | `ts.transpileModule` + `new Function`，`src/lib/*` 被加载时其 `require` 为抛错桩（`tests/core.test.cjs:31-40` 无 require 参数）→ 新增 `./i18n` import 需同步给测试桩补 `t` 直通 |
| 无 i18n 基建 | `src/`、`electron/` | 无 locale/翻译表/语言状态；`magicKeywords.ts` 关键词为协议词不译，仅 `description` 译 |
| 截图编辑器独立窗口 | `electron/screenshot/service.ts:429` | `screenshot-editor.html?display=<id>`；预加载仅暴露 `ompbuddyScreenshot`，需通过查询参数传语言 |

## 4. 方案

### 4.1 语言设置、检测与迁移

- `OmpBuddySettings` 新增 `language?: AppLanguage`（`electron/store.ts` 定义并导出 `APP_LANGUAGES` 常量；`src/types.ts` 同步 `AppLanguage` 与 `Settings.language`）。
- `normalizeSettings`：仅接受 7 个合法值，其他丢弃为 `undefined`。`validateSettingsInput`：非法 `language` 报错（沿用现有校验风格）。
- 解析顺序（`resolveLanguage(stored, systemTag)` 纯函数）：
  1. `stored` 为合法 `AppLanguage` → 使用；
  2. 否则 `detectLanguage(systemTag)`（表见 §2）。
- 迁移（`SettingsStore.read()`）：**已存在的** `settings.json`（含 `.bak` 恢复）**缺少 `language` 键** → 置为 `"zh-CN"`（升级用户不跳变）；**键存在但值非法** → 保持 `undefined`，按系统语言解析；**不存在**的设置文件（全新安装）保持 `undefined`，由 `main.ts` 启动时解析系统语言并立即 `store.save({ language })` 落盘（避免首次保存后下次启动被误迁移为 `zh-CN`）。
- 设置 UI（`SettingsModal.tsx` 通用页第一行）：标签「界面语言」，原生 `<select class="settings-select">`，7 个选项值用 `AppLanguage`，显示名用 §2「名称」列（各语言自身写法，不随界面语言变化）。草稿值 = `draft.language ?? resolveLanguage(undefined, navigator.language)`。
- 生效：保存设置 → `saveSettings` 落盘 → 若解析语言与当前语言不同：`setLanguage(target)`（写 `localStorage["ompbuddy.language"]` + 更新 `<html lang/dir>`）→ `window.location.reload()` 整页重载；`willRestart` 判断不含 `language`，不重启内核。整页重载使模块级 `t()` 常量（`STATUS_OPTIONS`、`OMP_TAB_LABELS`、`newTaskData` 模板等 40 处）按新语言重新求值，避免逐个改惰性 getter。
- 初始渲染：`i18n.ts` 模块初始化时从 `localStorage` 读取缓存语言（默认 `zh-CN`）并立即同步 `<html lang/dir>`；`App` 加载设置后若 `resolveLanguage(settings.language, navigator.language)` 与当前语言不同，`setLanguage` 后重载一次（升级用户已是 `zh-CN` 无闪烁；全新非中文系统仅首帧闪一次）。
- 主进程：`electron/i18n.ts` 持有 `currentLanguage`（`main.ts` 启动与每次 `ompbuddy:settings:save` 成功后调 `setMainLanguage(resolveLanguage(...))`），`t()` 读取当前值，不读盘、不缓存词典外状态。

### 4.2 渲染层 i18n 模块

不引入依赖、不引入 React Context。**以中文源文为 key（gettext 式）**：`t("取消")`、`t("已删除 {count} 项任务", { count })`。理由：约 2100 条存量中文文案需机械迁移，源码中文直接作 key 可用 AST codemod 一次性替换、避免手工造 2100 个 key 与翻译错位；`zh-CN` 词典为 key 清单（值 = key），其余 6 语词典按 `Record<MessageKey, ...>` 受类型约束。

**`src/lib/locale.ts`（纯逻辑，无 import，可单测）**

- `APP_LANGUAGES = ["zh-CN","zh-TW","en","ja","ko","ru","ar"] as const`；`type AppLanguage`；`RTL_LANGUAGES = ["ar"]`；`isRtl(lang)`。
- `detectLanguage(tag?: string): AppLanguage`；`resolveLanguage(stored: unknown, systemTag?: string): AppLanguage`。
- `formatMessage(template: string, params?: Record<string, string | number>): string`：替换 `{name}`；缺失参数保留占位符（测试兜底）。
- `selectPlural(lang: AppLanguage, count: number, forms: Partial<Record<Intl.LDMLPluralRule, string>> & { other: string }): string`：`Intl.PluralRules(lang).select(count)` → `forms[form] ?? forms.other`。
- `formatDateTime(value, lang, options)` / `formatNumber(value, lang)`：封装 `Intl.DateTimeFormat` / `Intl.NumberFormat`。

**`src/lib/i18n.ts`（状态 + 取词）**

- 模块级 `current: AppLanguage` 从 `localStorage["ompbuddy.language"]` 初始化（默认 `zh-CN`）并立即应用 `document.documentElement.lang/dir`；`setLanguage(lang)` 更新 `current`、写 localStorage、同步 `<html lang/dir>`；`getLanguage()`。无 React 依赖（便于测试桩替换）。
- `t(key: MessageKey, params?: Record<string, string | number>): string`：
  1. 取 `DICTIONARIES[current][key]`；`current === "zh-CN"` 直接取 `key`（源文，仍需插值）；
  2. 值为 `string` → `formatMessage`；值为复数对象 `{ zero?, one?, two?, few?, many?, other }` → 用 `params.count`（或任一数值参数）经 `selectPlural` 选形式再 `formatMessage`；
  3. 未知 key（动态拼接误用）→ `formatMessage(key, params)`，不抛错。
- 重渲染：`t()` 为普通函数调用（无 hook），组件无需订阅；语言切换由 `App` 整页重载完成（§4.1），`React.memo` 组件无需单独处理。
- 词典注册：`const DICTIONARIES: Record<AppLanguage, Record<MessageKey, MessageValue>>`。

**`src/locales/{zh-CN,zh-TW,en,ja,ko,ru,ar}.ts`**

- `zh-CN.ts`：`const zhCN = { "取消": "取消", ... } as const; export type MessageKey = keyof typeof zhCN; export type MessageValue = string | PluralForms; export type Messages = Record<MessageKey, MessageValue>; export default zhCN;`（由 codemod 生成 key 清单）。
- 其余 6 个：`import type { Messages } from "./zh-CN"; const messages: Messages = { ... }; export default messages;`
- 缺 key / 拼错 key 由 `npm run typecheck` 编译失败；多余 key 由对象字面量 excess property 检查失败。

### 4.3 词典规范：key、插值、复数

- key = 中文源文（含占位符），原样保留中文标点（全角/半角）与空格。翻译值按目标语言标点习惯重写（如中文 `：` → 英文 `: `）。
- 插值：`{name}`；单个数字占位统一命名为 `{count}`（如 `已删除 {count} 项任务`、`{count}分钟前`）；多占位用原表达式标识符或 `{value}`、`{value2}`。参数名在 7 词典中保持一致。
- 复数：含 `{count}` 的 key，`en`/`ru`/`ar` 的词典值为复数对象：
  - `en`：`one` / `other`
  - `ru`：`one` / `few` / `many` / `other`
  - `ar`：`zero` / `one` / `two` / `few` / `many` / `other`（`zero` 可省略，缺省回退 `other`）
  - `zh-CN`/`zh-TW`/`ja`/`ko`：普通字符串（`Intl.PluralRules` 恒 `other`）
- 不做句子拼接翻译：同一句被 JSX 元素切碎时，各片段独立成 key，翻译按片段语义处理；明显不通顺的高频句（标题栏、设置、侧栏、新建任务、错误提示）人工合并为整句 key。
- 禁止把变量拼进 key。

### 4.4 源码迁移（一次性 AST codemod）

新增临时脚本 `scripts/i18n-codemod.mjs`（TypeScript Compiler API，跑完删除），对 `src/**/*.{ts,tsx}` 与 `electron/**/*.ts`：

1. 识别含中文（`[\u4e00-\u9fff]` 或全角标点 `[\u3000-\u303f\uff01-\uff60]`）的：字符串字面量、无插值模板、模板表达式、JSX 文本、JSX 字符串属性。
2. 跳过：`console.*` 实参、注释、`import`/`export` 路径、正则字面量、对象字面量属性名（中文键名）、`src/locales/*`、`src/lib/i18n.ts`、`electron/i18n.ts`、`electron/locales/*`、`tests/*`、`vendor/*`。
3. 替换：
   - 字符串 → `t("原文")`（JSX 属性 → `attr={t("原文")}`；JSX 文本 → `{t("原文")}`，空白折叠为单空格并 trim）。
   - 模板表达式 → 生成带 `{占位}` 的 key，调用 `t("…{count}…", { count: 表达式 })`；单数字占位统一 `{count}`，其余用标识符/属性末段或 `{value}`/`{value2}`。
   - 文件顶部插入 `import { t } from "<相对路径>/lib/i18n";`（`electron` 侧 `import { t } from "<相对路径>/i18n";`）。
4. 产出 `src/locales/zh-CN.ts`（key 清单）与 `electron/locales/zh-CN.ts`（electron 侧 key 清单）；重复 key 去重。
5. 完成后人工复核 diff：确认无逻辑值（`=== "中文"` 等，已 grep 为 0）、无模板 key 错位、无 `t` 嵌套自身。

`tests/*.cjs` 的模块加载器同步给 `./i18n` 提供直通桩 `{ t: (k) => k, getLanguage: () => "zh-CN", useLanguage: () => 0 }`，现有断言（中文输出）不变。

### 4.5 Electron 主进程

- 新增 `electron/i18n.ts`：`setMainLanguage(lang)`、`t(key, params?)`（逻辑与渲染层一致，词典来自 `electron/locales/*`）；`detectLanguage` 内联约 15 行副本（`tsconfig.electron.json` 的 `rootDir: "electron"` 不能 import `src/`，不为此改构建配置）。
- 范围：`electron/**/*.ts` 中除 `console.*` 外的全部中文文案（对话框标题、`new Error` 消息、`fail(...)` 消息、`store.ts` 的恢复警告、`automations/service.ts` 的完成/失败/等待确认通知等）→ `t("原文")`；`electron/locales/*` 7 份词典（key = 中文源文）。
- 主进程初始化：`main.ts` 创建 `store` 后调 `setMainLanguage(resolveLanguage(store.get().language, app.getLocale()))`，全新安装（无 `language`）立即 `store.save({ language: startupLanguage })`；`ompbuddy:settings:save` 成功 `store.save()` 后同步 `setMainLanguage`。
- 逻辑值修复：`electron/git.ts` 用 `GitNotFoundError` 类型判断替代 `err.message.startsWith("未检测到 Git")`（文案本地化后不能再按消息文本判断）。
- 窗口标题 `OmpBuddy` 为品牌名，不译；渲染层负责的 toast 标题/正文由渲染层 `t()` 生成。

### 4.6 日期、数字与相对时间

- 替换硬编码 `"zh-CN"`：`WorktreeCleanupDialog.tsx:33`、`goalLoop.ts:69` 改用 `formatDateTime(value, getLanguage(), ...)`。
- 相对时间改 `t()`：`messages.ts:106-112`、`globalSearch.ts:90-95`、`automations.ts:72` 用 `t("{count}分钟前", { count })` 等，按 §4.3 复数。
- 数字：`ChatView.tsx:1029`、`TopbarDialogs.tsx:164` 改 `formatNumber(value, getLanguage())`。
- 不改：`electron/automations/schedule.ts:204,232`（内部 cron 计算）。

### 4.7 标题栏菜单与助记符

- 菜单/子菜单标签从 `t()` 取，字符串内保留 `&&<字母>` 约定：`en` 为 `Edit(&&E)` / `Window(&&W)` / `Help(&&H)` / `About(&&A)`；`zh-TW`/`ja`/`ko`/`ru`/`ar` 同样用拉丁助记字母，`MENU_MNEMONICS` 与 `formatMenuLabel`/`mnemonicOf` 逻辑不改，Alt+E/W/H/A 在 7 语言一致。
- `filter` 状态/时间选项（`TitleBar.tsx:61-75`）改 `t()`。
- 快捷键显示（`Ctrl+Z` 等）不译。

### 4.8 翻译范围清单

**翻译**：渲染层全部可见文本与无障碍文本（JSX 文本、`placeholder`、`title`、`aria-label`、`alt`）、toast、确认框、空状态、错误提示、工具卡标签、设置页、标题栏菜单、右面板标签页、自动化/自研究/记忆中心/模型角色/能力/扩展/审阅/搜索/CLI 视图、截图编辑器文案、`newTaskData.ts` 示例提示词与标签、`magicKeywords.ts` 的 `description`；Electron 侧 §4.5 范围。

**不翻译**：用户输入与工作区/会话/分组名、模型/供应商/扩展/工具名与 ID、omp 内核输出与工具结果、助手消息、文件路径与日志、`magicKeywords` 关键词本身、`models.yml`/`config.yml` 内容、README/`docs/`、品牌名 OmpBuddy、快捷键与 URL、`console.*` 日志。

### 4.9 布局、字体与 RTL（阿拉伯语）

- 字体栈（`tokens.css:3-5`）补 `"Yu Gothic UI"`、`"Malgun Gothic"`、`"Tahoma"`（日/韩/阿拉伯显式回退）；代码字体栈不变。
- 布局审计：俄语/阿拉伯语比中文长 30–50%，标题栏菜单面板（`app.css` 中 `width: 200px`）改 `min-width: 200px; width: max-content; max-width: 320px`；按钮/标签容器允许换行或 `min-width: 0`，禁止固定宽度截断 7 语言文本。
- RTL：`setLanguage` 设置 `<html dir="rtl" lang="ar">`；flex/grid 行方向随 `dir` 自动镜像。新增 `src/styles/rtl.css`（在 `src/main.tsx` 与 `src/screenshot-editor/main.tsx` 引入）集中放 `[dir="rtl"]` 覆盖：
  - 全部 CSS 中 `text-align: left/right` 机械替换为 `text-align: start/end`（LTR 语义不变，RTL 自动翻转）；`margin/padding/border` 物理属性只在 `rtl.css` 对主界面类按需对调。
  - 标题栏：Windows 原生窗口按钮固定物理右上角，`[dir="rtl"] .titlebar { padding-right: 140px }` 预留其宽度，避免 `.titlebar-left` 镜像到右侧后与按钮重叠。
  - 绝对定位元素：`.titlebar-menu-panel { left: auto; right: 0 }`、`.titlebar-dropdown { left: auto; right: calc(100% + 6px) }`、`.titlebar-filter-popover`、`.titlebar-menu-row svg { transform: scaleX(-1) }`、`.titlebar-filter-dot`、`.sidebar-resizer::after`、`.toast-stack`、`.settings-nav` 边框、`.mdl-hero-side`、`.rp-panel` 边框、`.new-task-topbar`、`.nt-*-menu/.nt-*-popup` 等。
  - 右键菜单/下拉弹层依赖 `placeMenu`/`placeSubmenu` 的物理坐标，LTR 逻辑仍可用（弹层出现在锚点下方并按视口夹紧），不强制翻转。
  - 代码块、路径、快捷键、终端保持 LTR：`[dir="rtl"] code, pre, .mono, .titlebar-dropdown-keybinding, .xterm { direction: ltr; text-align: left; unicode-bidi: isolate }`。
  - 不逐条改写 186 处物理 CSS 为逻辑属性（风险大、收益低），以 `rtl.css` 覆盖 + 主界面人工冒烟为准。
- 截图编辑器：`electron/screenshot/service.ts:426-434` 在 URL 追加 `&lang=<当前语言>`；`src/screenshot-editor/main.tsx` 读取 `lang` 参数调 `setLanguage(resolveLanguage(undefined, param ?? navigator.language))`，复用同一 `i18n.ts`、词典与 `rtl.css`。

### 4.10 术语表（翻译前锁定，7 语言）

| 中文 | 繁體中文 | English | 日本語 | 한국어 | Русский | العربية |
|---|---|---|---|---|---|---|
| 工作区 | 工作區 | workspace | ワークスペース | 작업 공간 | Рабочая область | مساحة العمل |
| 会话 | 工作階段 | session | セッション | 세션 | Сессия | جلسة |
| 任务 | 工作 | task | タスク | 작업 | Задача | مهمة |
| 设置 | 設定 | settings | 設定 | 설정 | Настройки | الإعدادات |
| 模型 | 模型 | model | モデル | 모델 | Модель | نموذج |
| 供应商 | 供應商 | provider | プロバイダー | 공급자 | Провайдер | المزوّد |
| 思考强度 | 思考強度 | thinking level | 思考レベル | 사고 수준 | Уровень мышления | مستوى التفكير |
| 审批模式 | 審批模式 | approval mode | 承認モード | 승인 모드 | Режим подтверждения | وضع الموافقة |
| 扩展 | 擴充功能 | extension | 拡張機能 | 확장 | Расширение | إضافة |
| 插件 | 外掛程式 | plugin | プラグイン | 플러그인 | Плагин | مكوّن إضافي |
| 记忆 | 記憶 | memory | メモリ | 메모리 | Память | الذاكرة |
| 自动化 | 自動化 | automation | 自動化 | 자동화 | Автоматизация | الأتمتة |
| 右面板 | 右側面板 | right panel | 右パネル | 오른쪽 패널 | Правая панель | اللوحة الجانبية |
| 新建任务 | 新增工作 | new task | 新しいタスク | 새 작업 | Новая задача | مهمة جديدة |

## 5. 错误与边界

- `settings.json` 中 `language` 非法（`"fr"`、数字、空串）→ `normalizeSettings` 丢弃为 `undefined`（按系统语言解析）；`validateSettingsInput` 在保存入口报错拒绝。已迁移用户文件已有合法值，不受影响。
- 词典缺 key → 编译失败（`typecheck`）；运行时 `t()` 遇到未知 key（动态拼接误用）返回 `formatMessage(key, params)`（源文 + 插值），便于发现。
- 插值缺参数 → 保留 `{name}` 原样，不抛错。
- 复数：`Intl.PluralRules` 对 `zh-CN`/`zh-TW`/`ja`/`ko` 恒返回 `other`；`en` 返回 `one`/`other`；`ru` 返回 `one`/`few`/`many`/`other`；`ar` 返回 `zero`/`one`/`two`/`few`/`many`/`other`。未提供对应形式回退 `other`。
- 系统语言检测失败/为空 → `en`。
- 语言切换时正在打开的设置弹窗：草稿保留，保存后关闭并生效；取消不改变当前语言。
- 保存失败保持原语言并 toast 报错（沿用现有 `saveSettings` 错误处理）；主进程语言仅在 `store.save()` 成功后更新。
- 截图编辑器无设置上下文：只读 URL `lang` 参数，缺失时回退 `navigator.language` 检测。
- 内核输出/工具结果/用户会话标题保持原文，不做机器翻译。
- 阿拉伯语混排：数字/英文/路径/代码保持 LTR 隔离（§4.9 `unicode-bidi: isolate`）；`Intl.NumberFormat("ar")` 默认使用阿拉伯-印度数字（٠١٢٣），改用 `numberingSystem: "latn"` 保持与代码/端口/版本号一致的可读性。

## 6. 验收标准

1. 设置 → 通用第一行出现「界面语言」下拉，7 个选项；保存后标题栏菜单、侧栏、设置页、新建任务、聊天区、右面板、对话框、toast、截图编辑器全部切换（渲染层整页重载一次），不重启应用、不重启 omp 内核。
2. 重启后保持所选语言；`settings.json` 写入合法 `language`；全新安装首次启动即把解析出的语言落盘；手动写入非法值被丢弃且界面回退系统语言解析，保存入口校验报错。
3. 升级用户（旧 `settings.json` 无 `language`）首次启动保持 `zh-CN`；删除设置文件的全新安装按系统语言匹配（`zh-Hant-*` → `zh-TW`、`ar-*` → `ar`），未匹配 → `en`。
4. 在 `en`/`ja`/`ko`/`ru`/`ar` 界面遍历全部设置页、标题栏菜单、侧栏、新建任务、右面板、各对话框与 toast，除 §4.8 不翻译清单外无中文残留（含 `placeholder`/`title`/`aria-label` 与 Electron 原生对话框标题）。
5. `zh-TW` 使用台湾术语（設定/檔案/資料夾/工作區/程式碼/預設），非机械字形转换。
6. 俄语复数 `1 / 2 / 5` 形式正确；阿拉伯语 `0 / 1 / 2 / 3 / 11` 复数形式正确（`zero`/`one`/`two`/`few`/`many`）；无 `{param}` 占位符残留；标题栏菜单可见文本无 `&&` 残留，Alt+E/W/H/A 在 7 语言均打开对应菜单。
7. 7 语言下 §4.9 列出的关键界面无溢出、截断、重叠（俄语/阿拉伯语最长文案完整可见）。
8. 阿拉伯语下 `document.documentElement.dir === "rtl"`，主界面方向正确（侧栏在右、标题栏左起元素镜像、菜单/子菜单/对话框不越界、代码块与路径 LTR）。
9. 日期、数字、相对时间随语言格式化，`src/` 内不再有硬编码 `"zh-CN"` 日期格式；阿拉伯语数字使用拉丁数字。
10. `document.documentElement.lang` 随切换更新。
11. `npm run typecheck`（7 词典 key 完整一致）、`npm test`（含新增 `tests/i18n.test.cjs`）、`npm run build:debug`、`npm run build:prod` 通过；7 语言手动冒烟通过。

## 7. 测试与实测计划

- 新增 `tests/i18n.test.cjs`（沿用 `ts.transpileModule` 加载）：
  - `detectLanguage`/`resolveLanguage`：`zh-Hant-TW`、`zh-HK`、`zh-CN`、`zh-SG`、`en-US`、`ja-JP`、`ko-KR`、`ru-RU`、`ar-SA`、`ar-EG`、`fr-FR`、空串；合法 stored 优先于系统语言；`isRtl`。
  - `formatMessage`：多参数、缺参数保留占位符。
  - `selectPlural`：`ru` 的 1/2/5/21、`en` 的 1/2、`ar` 的 0/1/2/3/11/100、`zh-CN` 恒 `other`；缺形式回退 `other`。
  - 词典一致性：转译 7 个 `src/locales/*.ts`（`import type` 被擦除）比较 key 集合完全一致；含 `{x}` 的 key 参数集合一致；`{count}` key 在 `en`/`ru`/`ar` 为含 `other` 的复数对象，在 `zh-CN`/`zh-TW`/`ja`/`ko` 为字符串；所有非 `zh-CN` 词典值不含中文字符（`\u4e00-\u9fff`）；`electron/locales/*` 同样校验。
  - `normalizeSettings`/`validateSettingsInput`：接受 7 语言、丢弃/拒绝非法 `language`；旧 settings.json 加载迁移为 `zh-CN`（在 `tests/core.test.cjs` 补用例）。
- 手动冒烟：`npm run dev`，依次切 7 语言，检查 §6.4/§6.7/§6.8 界面；重启验证持久化；临时移走 `settings.json` 验证全新安装检测。

## 8. 非目标

- 不引入 i18n 第三方库（react-i18next / i18next 等），不引入 React Context 或状态库。
- 不翻译 omp 内核、工具输出、模型回复、日志、README/`docs/`、`models.yml`。
- 不做除阿拉伯语外的 RTL 语言；不逐条把全量 CSS 物理属性重写为逻辑属性（`rtl.css` 覆盖 + 主界面验收）。
- 不做按工作区/会话独立语言、不做云端翻译、不做自动语言检测以外的语言推荐。
- 不改 `magicKeywords` 关键词、模型/供应商/工具标识与任何协议字段。
- 不改 omp 内核提示词与模型输出语言（模型回复语言由用户输入决定）。

## 9. 实施顺序

1. 基建：`locale.ts`、`i18n.ts`、`zh-CN.ts` 占位、`electron/i18n.ts`、设置字段/迁移/校验、`tests/i18n.test.cjs`、测试加载器 `./i18n` 桩。
2. Codemod：`scripts/i18n-codemod.mjs` 迁移 `src/` 与 `electron/`，生成 `zh-CN.ts` key 清单；人工复核 diff 并修正模板/JSX 碎片。
3. 翻译：按语言分 6 个子代理并行产出 `zh-TW`/`en`/`ja`/`ko`/`ru`/`ar` 词典（`src/locales` + `electron/locales`），脚本校验 key/占位符/复数/无中文残留。
4. RTL 与布局：`rtl.css`、字体栈、菜单面板宽度、截图编辑器 `lang` 参数、阿拉伯数字 `latn`。
5. 验证：`typecheck`、`npm test`、`build:debug`、`build:prod`、7 语言冒烟。
