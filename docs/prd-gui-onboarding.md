# OmpBuddy 首启初始化向导 PRD

| 字段 | 值 |
|---|---|
| 文档版本 | v1.0（定稿） |
| 日期 | 2027-01-01 |
| 角色 | 产品经理 |
| 上游调研 | `docs/research-gui-onboarding.md` |
| 关联文档 | `docs/uiux-prototype-gui-onboarding.md`、`docs/prd-model-provider-v2.md`、`docs/settings-optimization-plan.md` |
| 状态 | 已自验收，可进入设计稿与实施 |

---

## 0. 产品决策记录（对调研 §6 开放问题的拍板）

| ID | 决策点 | 决定 | 理由 |
|---|---|---|---|
| D1 | 呈现形态 | **非模态悬浮卡片**（主内容区居中，可随时关闭/跳过，不拦截侧栏与顶栏；打开设置弹窗时自动隐藏） | 不阻塞窗口创建、内核按需启动与老会话访问；避免全屏向导的强打断 |
| D2 | 状态存储 | **独立 `<userData>/setup-state.json`**，专用 `ompbuddy:setup:*` IPC；不写入 `settings.json` | 与模型配置保存/备份/回滚解耦，避免首启跳过污染设置模型；便于 `OB_HOME` 测试隔离 |
| D3 | 版本机制 | `CURRENT_GUI_SETUP_VERSION = 1`，`completedVersion` / `skippedVersion` 按版本幂等；`forced` 表示用户主动重开 | 与 CLI `setupVersion` 思路对齐，后续新增首启步骤只需递增版本并追加步骤 |
| D4 | P0 范围 | **仅「接入服务商」+「选定默认模型」**；不含工作区、审批模式、外观、依赖探测、默认变更提示 | 只解决真实首启硬阻塞；偏好项已有成熟设置页 |
| D5 | 手动重开 | 设置弹窗「数据」区按钮 + 标题栏「设置」菜单 ›「设置向导…」 + `ompbuddy:setup:reset`（设置 `forced=true`） | 等价 `omp setup`，跨平台可用且能被测试与自动化调用；不依赖 Electron 原生应用菜单（非 macOS 为空） |
| D6 | 触发判据 | **版本标记 + 客观可用信号双判据**；已配置用户自适应跳过已完成步骤，全部就绪则静默标记完成 | 防止「已在设置页配好却仍弹窗」与「标记完成但实际不可用」两类失真 |
| D7 | 多语言 | 新增文案覆盖全部 7 语言（zh-CN / zh-TW / en / ja / ko / ru / ar），全部走 `t()` | 与 `docs/prd-i18n.md` 一致 |
| D8 | 复用边界 | 100% 复用模型服务商 v2 组件、`ompbuddy:omp-auth:*`、`ompbuddy:settings:save`、`ompbuddy:omp-settings:*`、`ompbuddy:omp-models:run`；**不新增配置写入通道**；受限登录仅提供应用内隔离 PTY 回退，绝不出现「在终端运行 `omp login`」 | 保证备份/回滚/校验不变量；对齐 PRD v2 FR-19 |

---

## 1. 背景与问题陈述

### 1.1 背景

原生 `omp` CLI 在首次交互启动时提供版本化 setup wizard（`setupVersion` → `CURRENT_SETUP_VERSION = 3`，含 `providers`、`model`、`glyph-mode`、`composer-shape`、`theme`、`auto-update` 等场景）。OmpBuddy 以 `bun.exe <cli.ts> --mode rpc-ui` 启动内嵌内核，属于协议模式，永不进入 `runInteractiveMode`；内核配置根目录被隔离到 `<userData>/omp`，与本机 `~/.omp` 的完成状态不共享。GUI 主进程与渲染层均无首启引导逻辑。

### 1.2 问题清单

| ID | 问题 | 影响 |
|---|---|---|
| P-01 | 全新安装无欢迎/引导，用户不知道第一步做什么 | 首启认知断层，激活率低 |
| P-02 | 无默认模型、无凭据，首次提问直接失败或模型选择器空态 | 首次使用即撞墙，且错误与配置页之间缺少可执行路径 |
| P-03 | 用户需自行理解「服务商 → 环境变量/凭据 → 测试连接 → 默认模型」链路 | 新用户不懂环境变量名，接入成本高（PRD v2 M-01 目标 ≤3 次交互） |
| P-04 | 升级后默认值变化无确认机制，老用户可能被动受影响 | 信任与可预测性下降（本迭代不做，列 P1） |

### 1.3 为什么现在做

`docs/prd-model-provider-v2.md` 的 P0 已交付 `ProviderQuickSetup`、目录、OAuth、测试连接、保存校验与回滚，具备把「设置页里的能力」编排成「首启即可用流程」的全部积木；此时补上入口编排的边际成本最低、收益最大。

---

## 2. 目标、成功指标与非目标

### 2.1 产品目标

| ID | 目标 | 对应用户故事 |
|---|---|---|
| G1 | 新用户首次启动即知道「先接一个服务商」，并在 3 次主要交互内完成接入与默认模型设定 | US-01、US-02 |
| G2 | 引导全程不锁死应用：可随时跳过、关闭、切到设置或打开已有会话 | US-03 |
| G3 | 幂等且不打扰：老用户与已在设置页配好的用户不被重复引导 | US-04、US-05 |
| G4 | 失败可定位、可重试，且不留下半配置或明文密钥 | US-06 |

### 2.2 成功指标

| ID | 指标 | 目标 | 测量方式 |
|---|---|---|---|
| M-01 | 新用户完成「内置 API Key 接入 + 设默认模型」主要交互次数（口径：3 个步骤各一次主决策，测试连接与输入框填写不计入） | ≤ 3 次 | 可用性走查（5 名用户） |
| M-02 | 首启卡片到「已接入 + 默认模型生效」的完成耗时 | ≤ 60 秒 | 手工计时 / 可用性走查 |
| M-03 | 升级/已配置用户误弹窗率 | 0% | 自动化用例 AC-04 / AC-05 |
| M-04 | 回归 | `npm run typecheck`、`npm test`、`npm run build:debug` 通过；模型 v2 既有验收无回归 | CI / 本地验证 |

### 2.3 非目标（本迭代明确不做）

- 不实现 CLI 的 `glyph-mode` / `composer-shape` / `theme` / `auto-update` 场景。
- 不实现工作区选择、审批模式选择、外观主题选择。
- 不实现 `seen-defaults.json` 式默认变更确认（P1）。
- 不实现 Ollama / Python / 语音模型下载与依赖安装（P2，放诊断页）。
- 不修改 `vendor/oh-my-pi`；不读写 `agent.db` / `models.db`；不实现 OAuth 协议本身。
- 不对已安装的本机全局 `omp` 生效；状态仅作用于 `<userData>`。

---

## 3. 用户画像与核心场景

| 画像 | 特征 | 诉求 | 场景 |
|---|---|---|---|
| 新用户 · 小林 | 刚装 OmpBuddy，有一个 DeepSeek / OpenAI Key，不懂环境变量 | 三步接上、知道是否成功 | S1 |
| 订阅用户 · 阿哲 | 用 Claude / ChatGPT / Copilot 订阅 | 直接登录，失败有诚实说明 | S2 |
| 本地/网关用户 · 老王 | 用 Ollama 或公司 OpenAI 兼容网关 | 检测本地引擎或跳到自定义网关配置 | S3 |
| 老用户 · 小周 | 已有工作区与模型配置，升级版本 | 不被重复打扰；需要时能手动重开 | S4、S5 |
| 排障用户 · 小陈 | 首启时目录不可用 / 测试失败 / 保存报错 | 能降级、能重试、错误能定位 | S6 |

| ID | 场景 | 对应流程 |
|---|---|---|
| S1 | 全新安装 → 选 DeepSeek → 填 Key → 测试通过 → 设为默认模型 → 开始使用 | FLOW-1 |
| S2 | 全新安装 → 选 OAuth 服务商 → 应用内授权 → 失败时走应用内 PTY 或诚实说明 | FLOW-2 |
| S3 | 全新安装 → 选「本地引擎」→ 检测 Ollama → 可用则导入模型并设默认 / 未运行给三步引导 | FLOW-3 |
| S4 | 老用户升级 → 客观信号就绪 → 静默标记完成，不弹窗 | FLOW-4 |
| S5 | 已在设置页手工配置完但未走过向导 → 启动不弹窗；在设置页点「设置向导」可重开 | FLOW-5 |
| S6 | 目录 helper 失败 / 网络不可达 / 保存校验失败 → 降级横幅 + 草稿保留 + 重试 | FLOW-6 |

---

## 4. 范围拆分

### 4.1 P0（本迭代，全部纳入实施）

1. 首启状态持久化、版本机制、`OB_SKIP_SETUP` 豁免与专用 IPC（FR-01…FR-03、FR-22）。
2. 非模态首启卡片与 3 步自适应向导（FR-04…FR-06、FR-12…FR-17）。
3. 接入方式：内置 API Key 快捷接入、OAuth 登录（含应用内 PTY 回退）、本地引擎检测、自定义网关跳转（FR-07…FR-10）。
4. 默认模型选定与验证（FR-11）。
5. 跳过/稍后/手动重开（FR-13、FR-14）。
6. 降级、校验、保存回滚、无障碍、7 语言、主题与窄屏（FR-15…FR-21、NFR）。

### 4.2 P1（后续迭代）

- 默认变更确认（等价 CLI `seen-defaults.json`）；审批模式/工作区轻量引导；ModelPicker P1 能力接入向导。

### 4.3 P2（按反馈排期）

- 本地依赖探测（Ollama / Python / 语音模型）与一键安装；首启完成率匿名统计（若后续引入遥测）。

---

## 5. 用户故事

- **US-01**：作为新用户，我希望启动后直接看到「先接一个服务商」，这样我不需要猜第一步做什么。
- **US-02**：作为有 API Key 的新用户，我希望选服务商、贴 Key、测试、设默认模型一气呵成，不用知道环境变量名。
- **US-03**：作为只想先看看界面的用户，我希望一键关闭引导且界面其他部分始终可用。
- **US-04**：作为订阅用户，我希望在应用内完成 OAuth 登录；受限时得到明确原因和可行替代，而不是无效的终端命令提示。
- **US-05**：作为升级用户，我希望已经配置好的环境不要反复弹引导；需要时能手动重开。
- **US-06**：作为网络不稳定或填错 Key 的用户，我希望错误定位到具体项、草稿不丢、可重试，且密钥不明文出现在提示里。

---

## 6. 功能需求

> 每条 FR 包含优先级、行为描述与验收索引；「复用」列指明既有组件/IPC，禁止另起炉灶。

| ID | 优先级 | 功能描述 | 复用 / 落点 | AC |
|---|---|---|---|---|
| **FR-01** | P0 | 首启状态存于 `<userData>/setup-state.json`：`{ version: 1, completedVersion: number, skippedVersion?: number, forced?: boolean, updatedAt?: string }`；原子写入，损坏时按默认状态 `{ version: 1, completedVersion: 0 }` 恢复并保留 `.corrupt-*` 文件，记录告警 | 新增 `electron/setup-state.ts`，沿用 `writeFileAtomicSync` 风格 | AC-01/06/09 |
| **FR-02** | P0 | `OB_SKIP_SETUP=1`（或 `true`/`yes`，与 CLI `OMP_SKIP_SETUP` 同语义）时 `getState()` 返回 `suppressed: true`，**自动展示**被抑制；显式手动重开（`setup:reset` 设 `forced: true`）不受抑制，供验收与主动配置 | `electron/setup-state.ts` | AC-06/12 |
| **FR-03** | P0 | 双判据自动触发：① `!suppressed && !forced && completedVersion < CURRENT && skippedVersion < CURRENT`；② 客观可用信号 =（存在已配置 provider 或非空 `settings.env` 或存在已登录账号）且 `defaultModel` 非空。版本落后且信号就绪时**静默写入 `completedVersion = CURRENT` 且不展示**；否则展示，并按客观信号自适应跳过已完成步骤 | `getSettings`、`getDefaultModel`、`ompAuthLoginProviders`、`ompProvidersCatalog` | AC-01/04/05 |
| **FR-04** | P0 | 非模态悬浮卡片：位于主内容区，不覆盖侧栏/顶栏，无遮罩；`Escape` 或「稍后设置」/「关闭」可关闭；打开设置弹窗时隐藏，关闭设置后若仍未完成且未被跳过则恢复；`role="dialog"` + `aria-modal="false"` | 新增 `src/components/OnboardingWizard.tsx`、`src/styles/onboarding.css` | AC-01/03/07 |
| **FR-05** | P0 | 步骤自适应：若已存在可用凭据，步骤 1/2 默认折叠为「已接入服务商（可更换）」；若仅缺默认模型，直接进入步骤 3；步骤条始终展示 3 步与当前进度，支持「上一步」返回 | 向导内部状态机 | AC-05 |
| **FR-06** | P0 | 步骤 1「选择接入方式」：搜索框 + 常用内置服务商列表（DeepSeek / OpenAI / Anthropic / Google / OpenRouter 等，来自 catalog）、OAuth 登录入口、本地引擎（Ollama）、自定义网关、「稍后再说」；目录不可用时用静态回退目录并显示降级横幅 + 重试 | `api.ompProvidersCatalog`、`deriveProviderStatus`、`ProviderCatalog` | AC-02/08 |
| **FR-07** | P0 | 步骤 2「API Key 接入」：选中内置服务商后展示 `ProviderQuickSetup`，输入 Key → 「测试连接」→ 展示成功/失败结果 → 「保存并继续」写 `settings.env`（不要求用户知道环境变量名）；系统同名变量覆盖时给出提示 | `ProviderQuickSetup`、`api.runOmpModels({ mode: "test" })`、`api.saveSettings` | AC-02/07/09 |
| **FR-08** | P0 | 步骤 2「OAuth 登录」：对支持 `oauth-code`/`device-code` 的服务商展示应用内登录；复用 `LoginHelperOverlay` 与 `omp-auth:*`；当返回需终端交互或受限时，提供应用内隔离 PTY 登录（`ompAuthTerminalLogin`）或诚实说明，**禁止出现「在终端运行 `omp login`」类无效引导** | `LoginHelperOverlay`、`api.ompAuthLoginProviders`、`api.ompAuthLogin`、`api.ompAuthTerminalLogin` | AC-02/07/10 |
| **FR-09** | P0 | 步骤 2「本地引擎」：检测 Ollama 状态；可用时列出模型并允许导入/设为默认；未运行时展示安装与启动三步引导 +「重试检测」；无法检测时展示降级说明 | `ProviderBuiltinDetail` 本地引擎区、`deriveProviderStatus` | AC-08 |
| **FR-10** | P0 | 步骤 2「自定义网关」：提供简短说明与「前往自定义服务商设置」按钮，跳转设置弹窗「模型与密钥 › 服务商」并预置空白自定义草稿；不复制自定义服务商表单 | `SettingsModal` 既有流程 | AC-07 |
| **FR-11** | P0 | 步骤 3「选定默认模型」：复用 App 侧 `queryModels`（内核 `get_model_picker`）列出接入后可用模型（支持搜索、展示服务商与能力徽标），调用 `api.setDefaultModel(workspace, selector)` 写入 `modelRoles.default`；展示「已接入 + 默认模型 = X」完成态，点击「开始使用」写 `completedVersion` 并关闭卡片 | 既有 `queryModels`、`api.setDefaultModel`，无新增 IPC | AC-02/11 |
| **FR-12** | P0 | 完成语义：仅写 `setup-state.json` 的 `completedVersion`；不得覆写用户已有 provider/env/默认模型；完成态可在设置页重开 | `api.setupMarkComplete` | AC-02/05/11 |
| **FR-13** | P0 | 跳过语义：「稍后设置」关闭本次但不写标记（下次启动仍提示）；「暂不设置，不再提示」写 `skippedVersion = CURRENT`，之后可从重开入口手动进入；**跳过绝不写假配置** | `api.setupMarkSkipped` | AC-03 |
| **FR-14** | P0 | 手动重开：设置弹窗「数据」区「重新运行设置向导」按钮、标题栏「设置」菜单 ›「设置向导…」；调用 `ompbuddy:setup:reset` 清除 `skippedVersion` 并置 `forced=true`，强制打开卡片，不修改任何已有配置 | `SettingsModal`、`TitleBar`、`ompbuddy:setup:reset` | AC-05/12 |
| **FR-15** | P0 | 降级：目录 helper 失败、内核不可用、网络不可达时分别显示降级横幅/提示与重试；不阻塞其他步骤，不进入死循环 | `catalogError`、`kernelState` | AC-08/09 |
| **FR-16** | P0 | 保存/校验失败：沿用 `validateSettingsInput`、`omp-settings:validate`、备份与 `last-good.json` 回滚；错误定位到具体字段，草稿保留可重试，不显示 Key 明文 | 既有保存管线 | AC-09 |
| **FR-17** | P0 | 步骤导航：展示 3 步步骤条、当前步骤标题与副标题、「上一步 / 下一步 / 完成」；仅当前步骤满足条件时主按钮可用 | 向导内部状态机 | AC-02/07 |
| **FR-18** | P0 | 无障碍：正确 `aria-label` / `aria-current` / `role`；`Escape` 关闭；Tab 顺序合理；焦点在卡片打开时进入标题或首个输入框，关闭后回到触发前焦点 | 组件原生语义 | AC-07 |
| **FR-19** | P0 | 7 语言 i18n：所有文案使用 `t()`，新增键在 7 个 locale 文件严格对齐；占位符用 `{name}` 形式 | `src/lib/i18n.ts`、`src/locales/*` | AC-07 |
| **FR-20** | P0 | 主题与响应式：跟随 `tokens.css` 的浅色/深色变量；760px 窄窗口下卡片可滚动、不溢出；RTL（ar）布局正确 | `src/styles/onboarding.css`、`rtl.css` | AC-07 |
| **FR-21** | P0 | 错误可跳转：步骤 2/3 的失败结果提供「打开设置排查」按钮，直达模型设置对应标签 | `SettingsModal` section 切换 | AC-09 |
| **FR-22** | P0 | IPC 契约：`ompbuddy:setup:get-state` → `SetupState`；`ompbuddy:setup:mark-complete`（写 `completedVersion`，清 `forced`）；`ompbuddy:setup:mark-skipped(skipAll: boolean)`（`true` 写 `skippedVersion` 并清 `forced`；`false` 仅关闭本次）；`ompbuddy:setup:reset`（清 `skippedVersion`、置 `forced=true`）；全部返回 `IpcResult<T>`，同步更新 `preload.ts` / `bridge.ts` / `types.ts` | 新增 4 个 handler | AC-06/12 |
| **FR-23** | P0 | 内核协同：展示与判定**不强制拉起内核**；OAuth `login` 与 `get_login_providers` 通过既有 `currentKernel(workspace)` 按需启动；引导中切换工作区时同步 `workspace` 并重查登录状态 | `electron/main.ts` 现有内核管理 | AC-01/10 |
| **FR-24** | P0 | 可测试性：触发判定抽为纯函数（如 `lib/setupState.ts`）可单测；`OB_HOME` + `OB_SKIP_SETUP` 支持集成与 UI 验收 | `tests/setup-state.test.cjs` 等 | AC-06 |

---

## 7. 业务规则与数据流

### 7.1 状态机

```
[App bootstrap 完成]
        │
        ▼
getSetupState()
        │
        ├─ forced === true（setup:reset 主动重开）──────────────────► [展示非模态首启卡片]
        ├─ suppressed === true（OB_SKIP_SETUP）────────────────────► [不展示]
        ├─ completedVersion >= 1 或 skippedVersion >= 1 ───────────► [不展示]
        │
        └─ 版本落后 ──► 读取客观信号 (providers/env/loginProviders/defaultModel)
                          │
                          ├─ 全部就绪 ──► 静默 markComplete(1) ──► [不展示]
                          └─ 存在缺口 ──► [展示非模态首启卡片]
                                              │
                      ┌───────────────────────┼───────────────────────┐
                      ▼                       ▼                       ▼
              [步骤1 接入方式]         [稍后设置：关闭]          [不再提示：skipAll]
                      │                       │                       │
                      ▼                       ▼                       ▼
              [步骤2 凭据/登录]      [本次不展示，下次再提示]   [写 skippedVersion=1]
                      │                                        [关闭，不写假配置]
                      ▼
              [步骤3 默认模型]
                      │
                      ├─ 开始使用 ──► markComplete(1) ──► [关闭卡片]
                      └─ 打开设置 ──► [隐藏卡片，设置页操作]
                                      └─ 关闭设置 ──► 若仍未完成且未 skipAll ──► [恢复卡片]
```

### 7.2 触发判定表

| `forced` | `completedVersion` | `skippedVersion` | `OB_SKIP_SETUP` | 客观信号就绪 | 行为 |
|---|---|---|---|---|---|
| `true` | 任意 | 任意 | 任意 | 任意 | 展示卡片（手动重开优先于抑制与完成标记），不自动写完成 |
| `false` | 任意 | 任意 | 已设 | 任意 | 不展示 |
| `false` | ≥ 1 | 任意 | 未设 | 任意 | 不展示 |
| `false` | 0 | ≥ 1 | 未设 | 任意 | 不展示（可手动重开） |
| `false` | 0 | 0 | 未设 | 是 | 静默 `markComplete(1)`，不展示 |
| `false` | 0 | 0 | 未设 | 否 | 展示卡片，按缺口自适应起始步骤 |

> 「客观信号就绪」定义：`(settings.providers.length > 0 || Object.keys(settings.env).length > 0 || loginProviders.some(p => p.loggedIn)) && Boolean(defaultModel)`。目录 helper 失败时 `loginProviders` 取空数组，但其余信号仍参与判定，不因目录异常反复弹窗。

### 7.3 IPC 契约

| Channel | 请求 | 返回 | 说明 |
|---|---|---|---|
| `ompbuddy:setup:get-state` | 无 | `IpcResult<SetupState>` | `SetupState = { version: 1; completedVersion: number; skippedVersion?: number; forced: boolean; suppressed: boolean; updatedAt?: string }` |
| `ompbuddy:setup:mark-complete` | 无 | `IpcResult<SetupState>` | 写 `completedVersion = CURRENT`，清 `forced`；幂等 |
| `ompbuddy:setup:mark-skipped` | `skipAll: boolean` | `IpcResult<SetupState>` | `true` 写 `skippedVersion = CURRENT` 并清 `forced`；`false` 不改盘 |
| `ompbuddy:setup:reset` | 无 | `IpcResult<SetupState>` | 清 `skippedVersion`、置 `forced = true`；不改 `settings.json` / `models.yml` / `config.yml` |

> 所有状态写入原子化；损坏文件保留为 `setup-state.json.corrupt-*` 并回退默认状态；`OB_SKIP_SETUP` 仅在 `getState()` 暴露 `suppressed`，不写盘。

### 7.4 与既有配置管线的边界

```
[首启卡片] ──► ProviderQuickSetup / LoginHelperOverlay / 模型选择
                    │
                    ▼
       既有 ompbuddy:settings:save / omp-models:run / omp-auth:* / setDefaultModel
                    │
                    ▼
       settings.json + models.yml + config.yml（含 validate / .bak / last-good 回滚）
                    │
                    ▼
       [首启卡片] ──► ompbuddy:setup:mark-complete（仅写 setup-state.json）
```

向导**不直接**写任何配置文件，也不绕过内核重启语义。

---

## 8. 异常与降级策略

| 异常 | 用户可见表现 | 系统行为 |
|---|---|---|
| 服务商目录 helper 失败 | 「服务商目录读取失败」横幅 + 「重试」；常用服务商用静态回退列表 | 不阻塞步骤 1；不写盘 |
| 内核启动失败 / 未就绪 | 「无法启动对话内核，请重试或稍后设置」 | 允许跳过；不提供无效终端命令 |
| OAuth 需终端交互或受限 | 应用内隔离 PTY 登录入口，或诚实说明「当前服务商需要额外交互才能登录」 | 绝不提示运行本机 `omp login` |
| API Key 测试失败 / 网络不可达 | 失败卡定位到具体 provider，保留输入，支持「重新测试」「打开设置排查」 | 不写入 `settings.env`；不显示 Key 明文 |
| 保存被原生校验拦住 / 写盘失败 | 结构化诊断 + 「重试」；沿用既有回滚与 Toast | 草稿保留；`setup-state.json` 不推进版本 |
| `setup-state.json` 损坏 | 不弹错误弹窗，`appInfo` 记录恢复告警 | 保留 `.corrupt-*`，按 `completedVersion=0` 处理并结合客观信号判定 |
| 目录返回空 / 无可用模型 | 步骤 3 空态「暂无可用模型，返回接入服务商」 | 主按钮禁用，可回退步骤 1 |

---

## 9. 非功能需求

| ID | 类别 | 要求 |
|---|---|---|
| NFR-01 | 一致性 | 术语严格沿用 `docs/assets/uiux-v2/README.md` §8：服务商 / 模型 / 凭据 / 环境变量 / 内置服务商 / 覆盖 / 自动发现 / 已停用 / 默认模型 / 角色 |
| NFR-02 | 安全 | 凭据输入默认掩码；错误、Toast、日志、诊断原文不回显 Key 明文；跳过不写假配置 |
| NFR-03 | i18n | 7 语言全量对齐，占位符与复数形式与 `src/lib/i18n.ts` 一致；无硬编码中文 |
| NFR-04 | 可访问性 | `role="dialog"` + `aria-modal="false"`、步骤条 `aria-current="step"`、键盘 `Escape` 关闭、焦点管理、足够对比度 |
| NFR-05 | 性能 | 卡片展示不强制拉起内核；目录与模型查询复用既有缓存与防抖；首屏无额外阻塞请求 |
| NFR-06 | 兼容性 | Windows / macOS / Linux；浅色/深色/跟随系统；760px 窄屏与 RTL 布局不溢出 |
| NFR-07 | 可维护性 | 不新增状态库/CSS 框架/组件库；沿用 React hooks + plain CSS + `mdl-*` 语言；IPC 两侧类型同步 |
| NFR-08 | 可测试性 | 纯判定函数 + setup-state 读写单测；`OB_HOME` / `OB_SKIP_SETUP` 便于集成验收 |

---

## 10. 验收标准（Given / When / Then）

| ID | Given | When | Then |
|---|---|---|---|
| **AC-01** | 全新 profile（无 `settings.json` / `models.yml` / `setup-state.json`），未设 `OB_SKIP_SETUP` | 启动应用 | bootstrap 后出现非模态首启卡片；侧栏/顶栏仍可点击；未强制拉起内核 |
| **AC-02** | 全新 profile，目录可用 | 选 DeepSeek → 填 Key → 测试连接 → 选默认模型 → 「开始使用」 | ≤3 次主要交互后默认模型生效；`settings.env` / `config.yml` 与设置页手工配置一致；`setup-state.json.completedVersion=1`；卡片关闭 |
| **AC-03** | 全新 profile | 点击「稍后设置」 / 「暂不设置，不再提示」 | 前者关闭但不写标记、下次启动再提示；后者写 `skippedVersion=1` 且**不写任何 provider/env/模型配置** |
| **AC-04** | 已有可用默认模型与凭据的老 profile | 升级到本版本首次启动 | 静默 `completedVersion=1`，不出现首启卡片；不重放接入步骤 |
| **AC-05** | 用户已在设置页手工配置完成但从未走过向导 | 下次启动；随后在设置页点「重新运行设置向导」 | 启动时不弹窗；手动重开后卡片展示且自适应到「已接入 / 选默认模型」，不覆写已有配置 |
| **AC-06** | 任意 profile | 设置 `OB_SKIP_SETUP=1` 启动；运行 `npm test` | 不出现引导；全部测试通过 |
| **AC-07** | 首启卡片显示中 | 切换 7 种语言、浅/深色、760px 窄窗、按 `Escape`、Tab 导航 | 文案与配色正确、无溢出、关闭与焦点语义正确；无硬编码中文 |
| **AC-08** | 目录 helper 失败或 Ollama 未运行 | 进入步骤 1 / 步骤 2 本地引擎 | 显示静态回退目录 + 降级横幅 + 重试 / 三步引导；不阻塞其他步骤 |
| **AC-09** | 步骤 2 输入错误 Key 或触发保存校验失败 | 点测试/保存 | 错误定位具体项、草稿保留、可重试；`setup-state.json` 不推进；无 Key 明文 |
| **AC-10** | OAuth 服务商受限（需终端交互） | 在步骤 2 点登录 | 提供应用内隔离 PTY 或诚实说明；页面任何位置不出现「在终端运行 `omp login`」 |
| **AC-11** | 步骤 3 选定默认模型 | 点「开始使用」 | `modelRoles.default` 生效，完成态展示「已接入 + 默认模型」，关闭卡片后新会话可用该模型 |
| **AC-12** | 已完成或已跳过的 profile | 通过标题栏「设置」菜单 ›「设置向导…」或 `ompbuddy:setup:reset` 重开 | 卡片展示且不修改任何既有配置；再次完成时版本幂等 |

---

## 11. 风险与缓解

| 风险 | 等级 | 缓解 |
|---|---|---|
| 首启弹窗打扰老用户 | 中 | 双判据 + `OB_SKIP_SETUP` + 非模态可关闭 |
| 状态标记与真实配置失真 | 中 | 客观就绪信号参与判定；自适应跳过已完成步骤；手动重开无副作用 |
| OAuth 登录触发内核与 bootstrap 并发 | 中 | 仅在用户主动登录时经 `currentKernel(workspace)` 按需启动；切换工作区同步状态 |
| 与设置页保存管线冲突 | 高 | 100% 复用既有 IPC 与保存/回滚语义，不新增配置写入通道 |
| 密钥明文泄露到草稿/日志 | 高 | 掩码输入、脱敏展示、错误不回显；长期 `safeStorage` 见 `settings-optimization-plan.md` |
| 多语言与 RTL 遗漏 | 低 | 7 语言 key 对齐脚本/单测检查；`rtl.css` 复用 |

---

## 12. 术语表与索引

- **首启卡片 / OnboardingCard**：本需求引入的非模态引导容器。
- **客观可用信号**：由 `settings.providers`、`settings.env`、`loginProviders`、`defaultModel` 派生的「用户是否已能正常对话」判据。
- **接入方式**：API Key 快捷接入、OAuth 登录、本地引擎、自定义网关四类。

上游与关联文档：`docs/research-gui-onboarding.md`、`docs/uiux-prototype-gui-onboarding.md`、`docs/prd-model-provider-v2.md`、`docs/prd-i18n.md`、`docs/settings-optimization-plan.md`、`docs/assets/uiux-v2/README.md`。
