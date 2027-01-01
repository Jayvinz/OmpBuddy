# OmpBuddy · 模型与服务商 v2 · 高保真交互原型（设计稿）

对应需求：`docs/prd-model-provider-v2.md`（v1.0） · 交互说明：`docs/uiux-prototype-model-provider-v2.md`（v1.0）
范围：**P0 全量界面（H-01 … H-16）+ 关键状态变体**，浅色 / 深色，1040×700 / 920×640 / 760 窄屏。
本目录只包含设计稿，不改动 `src/`、`electron/`、PRD 或 UX 文档。

---

## 1. 如何打开

- 直接双击 `index.html`（或 `file:///…/docs/assets/uiux-v2/index.html`）。无构建、无外链、无网络依赖；图标全部内联 SVG。
- 顶部墨色工具条是**设计稿外壳（非产品 UI）**：
  - **屏幕**：H-01 … H-16；**状态**：当前屏幕的变体（如「测试失败卡」「空白覆盖」）。
  - **主题**：浅色 / 深色（全局 `[data-mode="dark"]`）；**窗口**：1040×700（默认）/ 920×640 / 760 窄屏。
  - **显示设计标注**：在模拟窗口右侧显示当前屏幕的尺寸 / 状态色 / 键盘标注（不遮挡界面；内容与 §5、§6 对应）。
- 可用 URL 参数直达（便于评审、截图、回归）：
  `index.html?h=H-06&v=env-missing&mode=dark&w=920&notes=1`
  - `h`=H-01…H-16，`v`=变体 id（见 §3），`mode`=dark，`w`=1040|920|760，`notes`=1。
  - `scroll=bottom` 或 `scroll=480` 为自检辅助参数（把内容区滚到指定位置），正常预览不需要。

---

## 2. 文件清单

| 文件 | 说明 |
|---|---|
| `index.html` | 原型入口；仅引用本地 `styles.css` 与 `app.js`（图标内联在 `app.js`）。 |
| `styles.css` | 全部样式。`:root` 变量复制自 `src/styles/tokens.css`（同名 `--wb-*`），`[data-mode="dark"]` 取自同一文件的深色值；不新增与品牌不一致的配色。组件沿用 `.mdl-*` / `.settings-*` / `.mp-*` 语气并新增 `det-*` / `dlg-*` / `drawer` 等价类。 |
| `app.js` | 数据（内置目录示例、模型、发现结果、环境变量候选）+ 状态机 + 渲染 + 事件委托（约 3500 行，无依赖，IIFE）。 |
| `README.md` | 本文件：屏幕索引、交互说明、设计标注、AC 对照、已知限制。 |

---

## 3. 屏幕索引（H-01 … H-16 ↔ S-xx ↔ 状态变体）

> 工具栏「状态」下拉可切换每个变体；多数变体还支持在界面内继续真实操作（见 §4）。

| H 屏 | 对应 S | 变体（工具栏可切） | 主要 FR / AC |
|---|---|---|---|
| **H-01** 服务商 · 主从 | S-01 + S-02 | `empty` 空配置引导 · `normal` 已配置多家 · `search`（deepseek）· `search-empty`（xyz）· `catalog-warn`（2 条告警）· `catalog-error`（目录不可用 + 降级横幅）· `loading`（左列骨架）· `expanded`（全部类别展开） | FR-11/12/42；AC-P0-01/03 |
| **H-02** 快捷接入 | S-03 | `empty` 空输入（保存禁用）· `valid` · `invalid` 格式错误 · `testing` · `test-ok` · `test-fail`（失败卡 + 列表「未配置 · 测试失败」红点）· `env-override`（同名系统变量覆盖提示）· `multi-env`（Google Gemini 两个变量）· `login-only`（OpenAI Codex，仅登录） | FR-14/15；AC-P0-02 |
| **H-03** 内置详情 | S-04 | `logged-in`（2 个账号）· `no-models`（已登录 · 未发现模型）· `env`（未登录有 env）· `disabled`（已停用）· `test-fail`（测试失败徽标 + 结果卡）· `kernel-off`（账号区降级） | FR-16/17/18/39；AC-P0-07/16 |
| **H-04** OAuth 登录 | S-05 | `waiting`（授权链接 + 复制 / 取消）· `risk`（风险全文 + 输入 `yes` 才可继续）· `input`（粘贴授权码）· `restricted`（受限说明）· `timeout` · `kernel`（内核不可用） | FR-16…19；AC-P0-05/06 |
| **H-05** 退出确认 | S-06 | `plain`（无引用）· `referenced`（默认模型 + 角色引用列表） | FR-18；AC-P0-07 |
| **H-06** 自定义服务商 | S-07 | `new`（草稿 · 聚焦 ID · `api: openai-completions`）· `saved`（可用 + 结果卡）· `api-missing`（有手动模型无 api → 规则黄条）· `env-missing`（未定义变量 + 立即创建变量）· `command`（`!command`）· `none`（`auth: none`）· `advanced`（headers KV + compat + 原生字段）· `delete`（删除确认，含引用） | FR-21…24/26/27；AC-P0-08/21 |
| **H-07** 覆盖内置 | S-08 | `blank`（空白覆盖提示）· `filled`（baseUrl + modelOverrides + 测试结果）· `remove`（移除覆盖确认）· `tag`（S-04 的「覆盖自 anthropic」标签 + 查看 / 移除） | FR-04/25；AC-P0-10 |
| **H-08** 本地引擎 | S-09 | `available`（Ollama · 3 个模型表）· `stopped`（未运行三步引导 + 重试检测）· `undetectable`（无法检测） | FR-13；AC-P0-23 |
| **H-09** 模型抽屉 | S-10 | `new`（ID 空 · 应用禁用）· `edit`（继承占位 + 已设置标记 + 恢复继承）· `cost`（四字段 · 未填按 0 写入提示）· `thinking-error`（未选 efforts 报错、应用禁用）· `kind`（下拉展开，不含 search）· `advanced`（P1 占位）· `narrow`（配合 760 看全屏） | FR-30/31；AC-P0-09/13/14 |
| **H-10** 发现导入 | S-11 | `default`（18 个模型 · 已选 3 · 混合全选态）· `search`（qwen）· `expanded`（将写入 / 不写入）· `existing`（已存在禁用 + 展开）· `all`（全选 15 个可导入）· `builtin`（内置 provider 提示条） | FR-32/33；AC-P0-14 |
| **H-11** 模型目录 | S-12 | `loading`（骨架）· `warn`（2 条告警，第一条展开脱敏原文）· `ok`（无告警）· `empty`（无模型空态）· `no-results`（筛选无结果）· `refreshing`（刷新中） | FR-42；AC-P0-18 |
| **H-12** 环境变量 | S-14 | `default`（掩码 + 同名系统提示 + 系统只读行）· `revealed`（明文 + 「10 秒后自动隐藏」）· `adding`（新增行 + 候选下拉）· `invalid`（非法名）· `reserved`（保留键）· `delete-ref`（删除被引用确认）· `system`（额外系统变量） | FR-44…46；AC-P0-19/21 |
| **H-13** 诊断与备份 | S-15 | `normal` · `pass`（校验通过）· `fail`（诊断列表）· `draft`（草稿预览 · 尚未保存）· `plain`（显示明文）· `empty`（空文件提示）· `validating`（校验中） | FR-43；AC-P0-18 |
| **H-14** 全局组件 | S-17 | `overview` · `errors`（可定位 / 不可定位 / 展开原文）· `results`（成功 / 失败 / 过期 / 跳过 / 未测）· `confirm-danger` · `confirm-normal` · `toasts`（四级别）· `yaml`（YAML 浮层） | FR-39/40/41/43/49；AC-P0-15/16/17 |
| **H-15** 模板菜单 | S-18 | `menu`（模板菜单展开）· `override`（覆盖内置入口 → 二级内置列表） | FR-21；AC-P0-08 |
| **H-16** 模型选择器 | S-16 | `p0-empty`（还没有可用模型 + 配置模型服务）· `p0-error`（可读错误 + 重试）· `p1`（P1 目标态：搜索 / 最近 / 分组 / 徽标）· `p1-search`（claude）· `closed`（收起态） | FR-51/52；AC-P0-20 |

> 页内标签「角色与预设」（S-13）不单列 H 屏：在 H-01/H-03 等任意设置屏点击该标签即可查看（角色矩阵 + Advisor 与备用链卡）；「模型目录 / 环境变量 / 诊断与备份」同理可在任一设置屏通过标签进入。

---

## 4. 交互说明（均已在原型内实测）

**全局**
- 工具栏切换屏幕 / 变体 / 浅深色 / 窗口宽度 / 标注面板；`Esc` 逐层关闭浮层（确认 → 登录弹窗 → YAML → 导入 → 抽屉 → 模板菜单 → 添加模型菜单 → 候选下拉 → 新增行 → 选择器 → 弹窗内页签）。
- Toast 自动消失（约 4.8s），可点动作或关闭；错误 Toast 与顶部错误条并存。

**服务商（H-01/H-02/H-03/H-06/H-07/H-15）**
- 左列搜索（名称 / ID / 环境变量名 / 关键词如 `深度`），清除按钮；无结果空态；分组头展开 / 折叠（已配置 / 本地引擎 / 常用 / 订阅与登录 / 其他 API Key / 网关与云平台 / 其他）。
- 点击任意服务商切换右侧详情；内置走快捷接入 / 内置详情，自定义 / 覆盖走对应编辑器，本地引擎走 S-09。
- **快捷接入**：Key 输入实时校验（去首尾空白 + 可见 ASCII，不允许空格）→ 控制「测试」「保存并启用」启用态；眼睛（显示 10s 后自动隐藏）；「测试」loading → 成功行 / 失败卡（失败时列表行出现红点与「测试失败」）；测试失败点保存会先弹「测试未通过，仍要保存？」；保存 loading → 详情原地切到「内置详情（已接入）」，Toast 带「设为默认」。
- **内置详情**：测试连接 loading → 结果卡；退出登录 → 确认弹窗（自动判断是否有引用）；停用 / 重新启用（被默认模型 / 角色引用时阻止并 Toast 提示）；覆盖默认配置… → 覆盖模式。
- **自定义**：ID 实时校验（必填 / 格式 / 重复 / 与内置同名 → 「作为覆盖项继续」或「改名」）；Base URL 校验（非法红字、非回环 http 黄字）+「探测端点」loading → 结果行；Base URL 接口路径预览；各协议说明随选择更新；`type` 与 `discovery.type` 冲突红条；`discovery.type` 选择后自动补隐含 `type`。
- **凭据四模式**：切换保留各自草稿（非当前模式已填写的分段按钮带小圆点）；引用环境变量未定义 → 黄条 +「立即创建变量」（内联值输入 → 保存后变绿并写入世界环境变量）；命令型非 `!` 开头报错；`auth: none` 说明条。
- **模型区**：搜索、「添加模型 ▾」（手动添加 / 从发现结果选择 / 粘贴 YAML/JSON 单条）；行内「编辑」开抽屉、删除弹确认（被角色引用时列出引用）、设为默认、复制 selector。
- **高级区**：折叠 / 展开；headers 增删行（敏感值为密码框，仅读预览）、compat / 原生字段 JSON 即时语法校验；YAML 片段预览折叠 + 全屏查看。
- **模板菜单**：添加服务商 → 选择模板 → 新建草稿并聚焦 ID（OpenAI 兼容 / Anthropic / Gemini / Azure / 本地引擎（auth: none + discovery.ollama）/ 空白 / 覆盖内置 → 二级列表选内置服务商）。
- **删除 / 移除覆盖**：确认弹窗列出引用；未勾选「同时清空引用」时确认会被阻止并提示；勾选后完成删除并 Toast。移除覆盖后恢复内置状态（有 env 时为可用）。

**抽屉（H-09）**
- 常用 / 能力 / 高级（P1 占位）切换；「恢复继承」清除显式值；令牌 chips 一键填值（再点取消）；三态（继承 / 开 / 关）；`kind` 自定义下拉（9 项，不含 `search`，底部说明）；`thinking` 开关 → mode / defaultLevel / efforts chips / 两个开关，未选 efforts 报错并禁用「应用」；`cost` 任一填写 → 提示未填按 0 写入，全部留空 = 不写入；应用后关闭抽屉、表格行高亮、Toast 说明只更新草稿。

**发现导入（H-10）**
- 搜索（ID / 名称）、筛选 chips（全部 / 可导入）、全选 / 取消全选（只作用于当前筛选结果，部分选中显示 mixed 态）、逐项勾选与副标题 / 底部按钮计数联动；展开行显示只读字段与「将写入 / 不写入」；已存在行勾选禁用；导入 → 关闭弹窗、Toast「已导入 N 个模型到手动列表」，表格行数与数据更新；通过「添加模型 → 从发现结果选择」或空态按钮均可打开同一弹窗。

**其它标签页**
- 模型目录（H-11）：告警展开 / 收起原文、复制、转到服务商（自动切回服务商页并选中）；搜索 + 服务商 / 类型筛选；清除筛选；刷新（顶部与工具栏按钮，加载态 + Toast）；加载骨架；「设为默认」「复制 selector」。
- 角色与预设：选择角色模型立即写草稿 + Toast（`default` 与顶部栏同步）；Advisor 开关；备用链只读展示。
- 环境变量（H-12）：眼睛显示明文并 10s 后自动隐藏；复制值（Toast 不回显）；编辑 / 删除；新增行：输入变量名出现候选（已存在的变量不再作为候选），点击候选填入并聚焦值，保存按钮随合法性 / 非空启用；非法名、保留键、重复名即时红字；删除 → 确认（列出引用方与 401 后果）→ 删除并更新引用；系统行只读。
- 诊断与备份（H-13）：重新校验（loading → 通过 / 失败诊断列表）；显示明文 / 隐藏明文（10s 自动恢复遮罩，附 warning 提示）；复制 YAML；全屏查看（720×600 浮层，可切换明文，10s 自动恢复）；打开路径 / 打开文件为 Toast 示意；P1 备份、导入导出为灰置占位。

**全局组件（H-14）**：错误条展开 / 收起原文、复制原文、定位（Toast 示意）；结果卡 5 态静态展示；确认弹窗危险 / 普通可打开并操作；Toast 静态 4 级别 + 触发实时 Toast；YAML 浮层（含明文）。
**模型选择器（H-16）**：P0 空态「配置模型服务」→ 回到 H-01 空配置；错误态重试 → loading → 列表；P1 搜索（本地过滤）、分组 / 最近、徽标（`@role` / 思考档位 / `超上下文`）、当前项对勾；选中行 → 写回 composer 模型按钮并关闭 + Toast；点击按钮或外部区域 / `Esc` 开关。

**可访问性（已实现部分）**：所有图标按钮 `aria-label` + `title`；页内标签 / 抽屉标签 `role="tab"` + `aria-selected`；分段控件 `role="radiogroup"/"radio"`；开关使用原生 checkbox（键盘可达）；危险确认 `role="alertdialog"`；错误条 `role="alert" aria-live="assertive"`；结果卡 / 登录条 / Toast `role="status"` / `aria-live="polite"`；`:focus-visible` 2px 品牌环；抽屉 / 弹窗 / 浮层 `Esc` 关闭；焦点在重渲染后归还触发输入框（保留光标位置）。

---

## 5. 设计标注（与 `styles.css` / 原型「显示设计标注」一致）

### 5.1 尺寸与栅格
| 项 | 值 |
|---|---|
| 模拟窗口（设置弹窗） | 1040×700（默认）/ 920×640 / 760×640；标题栏 30px（模拟系统窗口） |
| 设置左侧导航 | 196px；项高 32px / 圆角 8px；激活 `--wb-bg-active-accent`；760 隐藏 |
| 页头 / 页脚 | 48px / 最小 50px；页脚提示文案过长省略（760 换行） |
| 顶部栏 S-01 | 圆角 12px，padding 9/12/14；默认模型下拉 312px×34px；辅助行 11px |
| 页内标签 | 高 28px，容器 padding 3px，圆角 10px；激活项白底 + 轻阴影；计数胶囊 16px 高 |
| 服务商主从 | 左列 204px（920 时 196px）+ gap 12px；行高 38px；详情卡圆角 14px / padding 13/15px |
| 表单 | 两列栅格，行 10px 列 12px；输入 / 下拉高 34px、圆角 8px、字号 13px；等宽 12.5px |
| 模型表 | 行高 42px；表头 11px；自定义列 `1.3fr / 1fr / 62px / 98px` |
| 模型抽屉 | 宽 440px（760 全屏）；圆角 0/16；头 15px/600；底部 48px |
| 导入弹窗 | 640×560（760 全屏）；行高 40px；底部固定说明 + 计数按钮 |
| 确认弹窗 | 448px；标题 16px/600；危险按钮 `--wb-danger-solid` 白字 |
| 登录弹窗 | 460px；风险全文 12.5px / 行高 1.65，最大高 168px 滚动 |
| YAML 浮层 | 720×600（760 全屏）；代码 12px / 行高 1.68 / 行号 11px |
| Toast | 宽 322px；圆角 12px；图标按级别着色 |
| 模板菜单 | 宽 356px；圆角 12px；项：28px 图标底 + 名称 12.5px + 说明 11px + 预填芯片 10px 等宽 |

### 5.2 圆角 / 阴影 / 字号
- 圆角：徽标 999px · 输入/按钮 8px（小按钮 26px 高，圆角 7px）· 卡片 / 详情 14px · 弹窗 / 抽屉 16px · 浮层 12px · 代码块 10px。
- 阴影：卡片 `0 1px 2px rgba(24,48,33,.03)`；弹窗 `0 24px 70px rgba(4,12,9,.32)`；模拟窗口 `0 30px 80px rgba(10,22,17,.26)`。
- 字号阶梯：10.5（辅助徽标）· 11（胶囊 / 分组标题）· 11.5（说明）· 12（提示 / 表格）· 12.5（按钮 / 输入等宽）· 13（正文 / 输入）· 14（卡片标题）· 15–16（详情标题 / 弹窗标题）。
- 动效：hover 120–150ms ease-out；抽屉 180ms；弹窗 160ms；超出 `prefers-reduced-motion` 全部降级为即时切换。

### 5.3 状态 → 视觉映射（只用语义变量，不大面积红/黄底）
| 语义 | 变量 | 用在哪 |
|---|---|---|
| 可用 / 通过 | `--wb-success-soft` + `--wb-text-success` | 主状态「可用」、「连接正常」、结果卡左色条 |
| 已配置 · 未发现模型 / 覆盖中 / 结果已过期 / 未保存 | `--wb-warning-soft` + `--wb-text-warning` | 状态胶囊、规则黄条、`草稿预览` 标签、引用影响框 |
| 测试失败 / 环境变量未设置 / 校验失败 | `--wb-danger-soft` + `--wb-text-danger` 或 `--wb-danger-solid`（仅危险按钮） | 失败徽标、错误卡、错误条、诊断项、确认危险按钮 |
| 自定义 / 链接 / 选中 | `--wb-brand-soft` + `--wb-text-accent`；实心主按钮 `--wb-brand-strong` | 「自定义」胶囊、主按钮、选中行左侧 2px 竖条 |
| 已停用 / 未配置 / 未验证 / 系统只读 | `--wb-bg-subtle` + `--wb-text-tertiary` | 中性胶囊、只读行、骨架、占位 |
| 覆盖中 / 自定义图标区分 | 同强调色系：`layers`（覆盖）/ `cube`（自定义） | 胶囊图标 + 左列「覆盖中 / 自定义」副行 |

- 左列状态点 7px：绿 `--wb-success`、黄 `--wb-warning`、红 `--wb-danger`、品牌 `--wb-brand`、灰 `--wb-bg-disabled`；与两行文本（`cfg.badge` / `自定义 · 可用` / `未配置 · 测试失败`）同时出现，不只靠颜色。
- 继承 vs 显式：显式字段左侧 2px 品牌竖线 + 标签旁 `已设置` 文本；未填字段 placeholder 明确写「继承…」；「恢复继承」仅显式时出现。
- 供应商头像：首字母品牌色 tile（`color-mix` 与 `--wb-bg-main` 调和，深色模式自动降饱和）；自定义 / 覆盖用 `cube` 图标 + 品牌软底。

### 5.4 键盘与焦点
- `Esc`：逐层关闭浮层；弹窗输入框 `Enter` 提交（`yes` 确认 / 授权码 / 新增变量 / 创建变量）。
- 焦点环 `:focus-visible` 2px `--wb-focus-ring`；重渲染后焦点归还 `data-focus` 输入框并恢复光标位置。
- 原型未做完整焦点陷阱（Tab 循环）与列表 roving tabindex —— 见 §7 取舍。

### 5.5 响应式（760 窄屏，自动生效）
- 隐藏设置左导航与顶部辅助行；页脚按钮右对齐、说明换行。
- 服务商页退化为「列表页 → 详情页」：详情页左上出现 `‹ 服务商` 返回；详情类屏幕（H-02…H-08）在 760 直接落到详情。
- 模型表 / 目录表 / 环境变量表改为两行卡片式行；角色行纵向堆叠；高级区单列。
- 抽屉、导入 / 确认 / 登录 / YAML 弹窗全屏（圆角 0）。
- 选择器贴满宽度、模板子菜单覆盖主菜单显示。

---

## 6. 与 PRD 验收项（AC-P0-*）的对应

| AC | 在原型中的位置 |
|---|---|
| AC-P0-01 | H-01 `empty`（已配置空态引导 + 全部服务商分组）、`search`/`search-empty`、`catalog-error`（降级横幅 + 重试）、`expanded`；内置 `/deepseek`、`DEEPSEEK_API_KEY`、`深度` 关键词均可命中（见 `provSearchText`） |
| AC-P0-02 | H-02 `valid` → 测试（loading → 成功行）→ 保存并启用 → Toast「设为默认」→ 详情切已接入；`env-override` 为覆盖提示；`test-fail` 为保存前确认 |
| AC-P0-03 | H-01 `normal`：OpenAI 行「系统环境变量」副行 + 绿点；H-12 `default` / `system`：系统只读行（不显示值） |
| AC-P0-04 | H-06 `env-missing`（黄条 + 立即创建变量）；创建后变量已定义并写入环境变量页；保存 / 测试校验 `ENV_MISSING` |
| AC-P0-05 | H-04 `waiting`（链接可复制）→ `risk`（必须输入 `yes`）→ `input`（粘贴授权码）→ 成功：账号列表出现、状态变「可用」 |
| AC-P0-06 | H-04 `restricted` 黄条 + 两条替代方案；整份原型界面已检索确认不含被禁用的终端登录引导字样 |
| AC-P0-07 | H-05 `plain` / `referenced`；确认后账号移除，无剩余凭据且无 env 时回退为未配置 |
| AC-P0-08 | H-15 模板（OpenAI 兼容 / Anthropic / Gemini / Azure / 本地引擎 / 空白 / 覆盖内置）；H-06 `new`（模板预填 `api`，焦点 ID）、`advanced`、`none`、`command`；`api-missing` 展示规则黄条与保存错误条 |
| AC-P0-09 | H-09 `edit`（只保留显式字段，其余继承）；H-13 YAML 预览中 `models` 只输出显式字段 |
| AC-P0-10 | H-07 `blank` / `filled` / `remove`：无 `api`/`type` 下拉、无「添加模型」；YAML 片段只含 `baseUrl` 与 `modelOverrides`；`tag` 展示「覆盖自 anthropic」 |
| AC-P0-11 | H-06 `advanced`（headers KV、compat、原生字段含 authHeader / disableStrictTools）；H-09 `cost`；H-13 YAML 含 `thinking` 等完整字段样例 |
| AC-P0-12 | H-09 `edit`：旧默认值显示为「已设置」并可逐字段「恢复继承」 |
| AC-P0-13 | H-09 `cost` / `thinking-error` / `kind`（无 search）/ 非法数字与 `maxContextWindow < contextWindow` 校验；H-06 `api-missing`；H-14 `errors` 与保存失败错误条（`定位`） |
| AC-P0-14 | H-10 `default` / `search` / `expanded` / `existing` / `all` / `builtin`；导入后手动模型行更新 + Toast；展开行明示「将写入 / 不写入」 |
| AC-P0-15 | H-14 `errors`（可定位 2 项 + 展开脱敏原文 + 复制；不可定位条目仅原文）；H-06 `api-missing` 点保存 → 顶部错误条 + 可展开原文 + 定位按钮 |
| AC-P0-16 | H-03 `test-fail`（徽标 + 持久结果卡 + 列表红点）；H-14 `results` 中「结果已过期（配置已更改）」保留原错误码；重测成功清除失败徽标 |
| AC-P0-17 | H-14 `results`：401（AUTH_FAILED）、404（NOT_FOUND）、跳过（COMMAND_SKIPPED，命令未执行仅校验语法）、未测；H-02 失败卡（401 + 建议）；H-06 `command` 说明；文案不含 Key |
| AC-P0-18 | H-11 `warn`（告警展开原文 / 复制 / 转到服务商、按服务商与类型过滤、思考档位与定价列）；H-13 `normal` / `plain` / `fail`（重新校验、明文 10s 自动恢复、打开文件） |
| AC-P0-19 | H-12 `default`（掩码、引用、复制不回显）、`revealed`（明文 + 10 秒自动隐藏标注）、`adding`（候选下拉）、`delete-ref`（确认列出引用方与后果） |
| AC-P0-20 | H-16 `p0-empty`：文案「还没有可用模型」+ 主按钮「配置模型服务」；`p0-error`：可读错误 + 重试 |
| AC-P0-21 | H-06 `delete`（引用阻止 → 勾选「同时清空引用」后可删）、H-05、H-07 `remove`、H-12 `delete-ref`、H-03 停用被引用时阻止提示 |
| AC-P0-22 | 页内「角色与预设」标签：与顶部栏共用 default（改一处两处同步）、Advisor 开关、备用链只读；不重复挂载 |
| AC-P0-23 | H-08 `available`（Ollama · 3 个模型表）/ `stopped`（三步引导 + 重试检测）/ `undetectable`；「自定义地址」进入预填 `auth: none` + `discovery.type` 的自定义草稿 |
| AC-P0-24 | 界面可访问性部分：`aria-label` / `role` / `aria-live` / `:focus-visible` / `Esc`；其余（i18n 7 语言、单测、fixture、typecheck）属工程交付，不在原型范围 |

---

## 7. 已知限制与取舍

1. **纯前端原型**：数据为真实感示例（DeepSeek、OpenAI、Anthropic、Google Gemini、OpenRouter、Groq、Mistral、xAI、Ollama、LM Studio、llama.cpp、自定义 `corp-gw` / `gw-local` 等；模型 `gpt-5`、`claude-opus-4-5`、`deepseek-v4.1-flash`、`qwen3-coder` 等），不调用真实 IPC / 内核；刷新页面重置为所选初始状态。
2. **计时模拟**：测试 1.2–1.3s、保存 0.7s、校验 1.1s、探测 0.9s、刷新 1.0–1.3s 用 `setTimeout` 模拟 loading；显示明文 / Key 的 10 秒自动隐藏只在「交互切换」时启动计时，预设静态帧保持明文以便评审截图。
3. **剪贴板**：优先 `navigator.clipboard`，失败时回退 `execCommand("copy")`；`file://` 下个别浏览器可能拦截，此时仍会给出 Toast（按真实应用行为表述）。
4. **H-14 / H-16 为独立场景窗口**：全局组件是设计标注板、选择器带轻量工作区背景（composer + 侧栏示意），不复用设置弹窗外壳。
5. **角色与预设**：为现有 `ModelRolesPanel` 的示意性重绘（角色矩阵 + Advisor 与备用链），保留「default 与顶部栏共用一个值、只写一次」的定案；不逐像素复刻旧组件。
6. **仅「模型与密钥」分区可交互**：设置左导航其它项为占位 Toast；`omp settings` 分组仅作导航语境。
7. **未做**：完整焦点陷阱（Tab 循环）、列表 roving tabindex / 方向键导航、RTL 镜像检查图、H-01 RTL 版本；动效未逐一录制对比。这些不阻塞 P0 界面评审。
8. **P1 内容**：备份 / 导入导出 / 高级字段 / 模型级 chat probe 仅以灰置占位或说明呈现（不伪造可用的 P1 功能）。
9. **字体**：离线不加载外部字体；按 `tokens.css` 字体栈回退（Windows 上中文为微软雅黑 UI / Segoe UI，等宽为 Cascadia Code / Consolas；未安装 Manrope / JetBrains Mono 时使用回退字体，行宽略有差异）。
10. **文案口径**：全部使用 §8 术语（服务商 / 模型 / 凭据 / 环境变量 / 内置服务商 / 覆盖 / 自动发现 / 已停用 / 默认模型 / 角色）；全文不出现终端登录引导；测试错误与 Toast 不含 Key 明文。

---

## 8. 自检记录（2026-01-01）

- `node --check app.js` 通过；`index.html` 无外链资源（仅 `styles.css`、`app.js` 两个本地引用，图标全部内联 SVG）。
- **全量扫屏**：16 屏全部变体 × 1040/920 + 7 个关键屏 × 760（共 235 个组合）逐一渲染，无运行时异常、无页面级横向溢出、无内容越出模拟窗口（脚本检查 `.settings-body` / 抽屉 / 弹窗 / 内容区 `scrollWidth` 与越界元素）。
- **交互冒烟**（CDP 驱动，71 条断言全部通过）：快捷接入全流程、5 个页签切换、搜索 / 清空、选服务商、发现导入（勾选 / 全选 / 展开 / 导入计数）、抽屉（继承 / 恢复继承 / thinking 校验 / 应用）、测试连接 loading → 结果卡、删除引用阻止 → 清空引用后删除、YAML 浮层开合与明文切换、深浅色、宽度切换、选择器选中 / 重开 / Esc、模板菜单 → 自定义草稿 → 探测端点、测试失败仍要保存确认、OAuth 风险确认 → 授权码 → 登录成功、环境变量新增 / 重复名校验 / 删除被引用、移除覆盖、保存校验失败错误条与展开原文、角色变更。
- **人工抽检截图**：H-01 normal / empty、H-02 test-fail、H-03 test-fail、H-04 risk / restricted、H-06 new / saved / env-missing / advanced / delete、H-07 filled / remove、H-08 stopped、H-09 edit / thinking-error / kind、H-10 default / expanded / builtin、H-11 warn、H-12 default / adding、H-13 fail / normal / draft、H-14 overview / yaml、H-15 menu / override、H-16 p1 / p0-empty、深色（H-01 / H-06 / H-13 / H-16）、920（H-01 / H-06 / H-12）、760（H-01 / H-06 / H-09 / H-10 / H-11 / H-12 / H-16）。
- 全文检索确认界面不含被禁用的终端登录引导字样；无占位假文；无占位英文。
