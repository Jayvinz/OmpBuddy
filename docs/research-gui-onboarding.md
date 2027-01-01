# OmpBuddy GUI 首次初始化（Onboarding）需求调研

> 调研日期：2027-01-01
> 范围：原生 `omp` CLI 的首次初始化机制、OmpBuddy 现有启动/内核链路、GUI 是否需要及如何设计等价初始化流程
> 性质：需求调研与方案建议（不含代码实现；落地前需对本文 §6 开放问题拍板）

---

## 0. 结论摘要

**结论：需要，但不能照搬 CLI 的终端向导。建议做「GUI 首启轻量设置向导」，P0 只解决真正的首启阻塞点——接入服务商并验证默认模型；终端专属步骤（字形、输入框形态）、主题预览与自动更新策略不进向导。**

四条核心依据：

1. **CLI 的初始化确实存在且是版本化增量向导**，但它只在交互 TTY 启动路径 (`runInteractiveMode`) 中执行；OmpBuddy 以内嵌内核 `--mode rpc-ui` 启动，走协议模式，**完全绕过了这套流程**。
2. **数据隔离加剧了缺口**：GUI 内核使用独立 `PI_CONFIG_ROOT=<userData>/omp`，天然没有 native CLI 的 `setupVersion`，也没有共享任何首次配置状态；GUI 主进程自身同样没有首启标记或引导状态机。
3. **首启体验存在明确断层**：全新安装后 `settings.json` 只有默认工作区与默认审批模式，`models.yml` 不生成、默认模型为空、无任何凭据；用户进入新任务页后直到首次发消息或主动打开「设置 › 模型与密钥」才会撞上「未配置模型 / 无凭据」。
4. **复用成本很低**：模型服务商 v2 已落地 `ProviderQuickSetup`、`LoginHelperOverlay`、测试连接、`omp-auth:*`、终端登录与保存前校验/回滚管线；GUI 向导可以只做「编排 + 状态机 + 首启判定」，不新增配置写入通道。

推荐形态：**3 步以内、可跳过、幂等、可手动重开的卡片式向导**，与现有设置页共用组件与保存管线；版本化标记决定何时出现，客观可用信号决定是否需要出现。

---

## 1. 原生 OMP CLI 的首次初始化机制（源码事实）

### 1.1 触发路径与门禁

`vendor/oh-my-pi/packages/coding-agent/src/main.ts`：

- `isInteractive`（1891 行）定义为 `!parsedArgs.print && !autoPrint && parsedArgs.mode === undefined`。
- 只有 `isInteractive === true` 才会进入 `runInteractiveMode`（2706–2726 行）；`runInteractiveMode` 内部（764–837 行）才做 onboarding 判定并运行向导。
- `--mode rpc` / `--mode rpc-ui` / `acp` 属于协议模式（981 行注释：`Protocol modes (rpc, rpc-ui, acp) own stdin and stdout, so they never ask`），**不会进入**交互式 onboarding。
- 显式命令 `omp setup` 通过 `runOnboardingSetup()`（`commands/setup.ts:22-31`）以 `forceSetupWizard: true` 调用 `runRootCommand(parseArgs([]), [], { forceSetupWizard: true })`，要求 stdin/stdout 均为 TTY。

### 1.2 版本化增量场景

- 版本常量：`config/setup-version.ts` → `CURRENT_SETUP_VERSION = 3`；对应设置 `setupVersion`（`modes/settings.ts:34`，默认 `0`）。
- 门禁（`modes/view-model/setup/wizard.ts`）：
  - `defaultChangePromptsAllowed`：必须 TTY（或 native shell）；除非 `force`，否则受 `OMP_SKIP_SETUP` 与 `startup.setupWizard`（默认 `true`，`modes/settings.ts:1810`）控制。
  - `setupWizardAllowed`：在上者基础上，恢复会话（`resuming`）时不播放 onboarding（但默认变更提示仍可出现）。
- 场景筛选（`modes/setup.ts:174-187`）：仅挑选 `scene.minVersion > storedSetupVersion`，并通过 `SCENE_APPLIES` 判断场景是否适用于当前安装（`glyph-mode` 仅在终端不支持 Glyph Protocol 时出现；`auto-update` 仅在可自更新时出现）。
- 幂等处理（`main.ts:789-791`）：如果所有新场景都被跳过，仍写入 `setupVersion`，避免每次启动都加载重场景模块再跳过。
- 冷启动门：`setupWizard` barrel 通过动态 `import("./modes/setup")` 按需加载，常规启动零成本。

### 1.3 场景清单

`ui/setup/wizard.tsx:43-50` 定义 `ALL_SCENES`，顺序如下：

| 场景 id | 步骤名 | 标题 | minVersion | 说明 |
|---|---|---|---|---|
| `providers` | Sign in | Sign in to your providers | 1 | OAuth/登录接入一个或多个服务商，可跳过；提供登录结果反馈 |
| `model` | Model | Choose your default model | 1 | 从已配置模型中搜索并保存新会话默认模型 |
| `glyph-mode` | Symbols | Choose glyph mode | 1 | 选择终端符号集（nerd/unicode/ascii）；仅非 Glyph 终端适用 |
| `composer-shape` | Composer | Choose composer shape | 2 | 选择终端输入框/状态栏布局 |
| `theme` | Theme | Pick a theme | 1 | 移动即实时预览，Enter 保存；明暗终端分别落盘 |
| `auto-update` | Updates | Keep omp up to date | 3 | 选择新版本到达方式；仅可自更新安装适用 |

另有两类伴随机制：

- **Changed-default prompts**（`modes/default-changes.ts`、`ui/setup/scenes/changed-default.tsx`）：升级后若某项全局设置的现行值与新默认值不同且未在 `seen-defaults.json` 中确认过，弹出「用新默认 / 保留原值」提示；与 `setupVersion` 解耦，按 setting 粒度追踪。
- **Startup splash / outro**（`ui/setup/splash.tsx`、`ui/setup/wizard.tsx:52-55`）：品牌开场（可按键/点击跳过）与收尾动画；`tui.motion` 为 reduced/none 时关闭动画。

### 1.4 宿主契约与状态落点

`ui/setup/types.ts` 定义 `SetupHost`：场景只通过它读写偏好、预览/应用主题、读取与刷新模型、登录刷新、选择默认模型。`modes/setup.ts:82-165` 将宿主绑定到 `Settings`、主题服务、`ModelRegistry` 与会话。所有持久化最终落在 `<PI_CONFIG_ROOT>/agent/config.yml`、`settings.json` 与 `seen-defaults.json`，向导本身不引入独立配置体系。

### 1.5 命令行 companion

`omp setup` 无子参数 → 强制重跑 onboarding；`omp setup python|speech` → 可选依赖探测与安装（`--check` / `--json` 输出机器可读状态），其中 Python 安装助手已移除，仅保留探测；speech 负责本地 STT/TTS 模型下载与角色选择。

---

## 2. OmpBuddy 现状：为什么初始化从未发生

### 2.1 内核进程链路（关键断点）

`electron/omp/kernel.ts:175-199`：

```ts
const args = [paths.cli, "--mode", "rpc-ui"];
child = spawn(paths.bun, args, { cwd: workspace, env: buildKernelEnv(config), ... });
```

`buildKernelEnv` 注入 `PI_CONFIG_ROOT=<userData>/omp` 与 `PI_CODING_AGENT_DIR=<userData>/omp/agent`，并清理宿主 `OB_*` / `PI_*` / `OMP_*` 环境。因此：

- 该子进程不是交互 TTY，`--mode rpc-ui` 又显式关闭了交互模式 → `runInteractiveMode` 永不被调用 → `selectSetupScenes` / `runSetupWizard` / `markSetupWizardComplete` **永不执行**。
- native CLI 在 `~/.omp` 下做过的 onboarding 与 GUI 的 `<userData>/omp` 完全隔离，无法复用其完成状态。

### 2.2 主进程启动链路

`electron/main.ts:2590-2663`（`app.whenReady()`）依次完成：

1. 创建 `SettingsStore` 与 `ModelHealthStore`；
2. 解析并落盘 `language`（全新安装首次启动即写入，这是**唯一**带首启语义的逻辑）；
3. 应用窗口主题、写 `models.yml`（无自定义配置时不生成文件）；
4. `migrateLegacyDefaultModel()`、`syncNativeApprovalMode()`；
5. 创建日志/worktrees/默认工作区目录、状态与自动化服务、注册 IPC、`createWindow()`。

没有任何「首次启动标记」「欢迎/引导状态」「初始化完成版本」。

### 2.3 渲染层启动链路

`src/App.tsx:2381-2441` 的 bootstrap effect 并行获取 `appInfo`、`getSettings`、`listSessions`、`getDefaultModel`，随后：

- `getDefaultModel()` 经 `readNativeModelRoles()` → `listOmpSettings()` 读取 `config.yml`，返回 `null`（全新安装）；
- 因为 `defaultRes.defaultModel` 为空，**此时甚至不会 `ensureKernel(ws)`**；
- 直接进入新任务页，等待用户操作。

`OmpBuddySettings`（`electron/store.ts:171-192`）与 `withDefaults`（962–971）只保证默认工作区、默认审批模式 `write`、`loadingTips: true`、`providers: []`、`env: {}`，没有初始化进度字段。

### 2.4 用户首启实际体验与痛点

| 阶段 | 用户所见 | 问题 |
|---|---|---|
| 启动 | 直接是主界面/新任务页，无任何欢迎或配置提示 | 不知道第一步该做什么；与 CLI 首次运行有明显落差 |
| 首次提问 | 无默认模型 / 凭据缺失导致失败或选择器空态 | 报错与「去设置」之间缺少一条可执行的引导路径 |
| 配置 | 需自行打开 设置 › 模型与密钥 › 服务商，找服务商、填 Key 或登录、测试、再设默认模型 | 新用户不知道环境变量名，也不知道「接入 → 默认模型」的因果关系 |
| 之后 | 审批模式、工作区等均按默认值静默生效 | 升级后默认值变化也无确认机制 |

这与 `docs/prd-model-provider-v2.md` 的场景 S1（「新用户把 DeepSeek Key 接入并在 30 秒内选为默认模型」）、画像「新用户 · 小林」的目标一致，但当前 PRD 假设用户**已经打开了设置页**，缺少从「首次启动」到「设置页」的入口和产品化编排。

### 2.5 已具备的可复用能力

| 能力 | 位置 | 可供向导复用点 |
|---|---|---|
| 服务商目录 / 快捷接入 | `src/components/models-v2/ModelsSettingsPanelV2.tsx`、`ProviderPanels.tsx:101` `ProviderQuickSetup` | API Key 输入、环境变量写入、测试连接、OAuth 入口 |
| OAuth 登录 / 账号 | `ompbuddy:omp-auth:login-providers` / `login` / `logout*`（`electron/main.ts:1210-1245`） | 登录状态探测与 GUI 内闭环 |
| 隔离终端登录 | `ompbuddy:omp-auth:terminal-login`（1069 行）、`electron/omp/terminal-login.ts` | 受限 provider 的诚实回退路径 |
| 保存与回滚 | `ompbuddy:settings:save`、`ompbuddy:omp-settings:validate`、`last-good.json` 快照 | 向导每一步复用既有保存管线，失败可重试 |
| 默认模型角色 | `setOmpModelRole`、`ompbuddy:omp-settings:*`、`ModelPicker` | 接入后选定并验证默认模型 |
| 诊断 / 健康检查 | `electron/main.ts:702-713` 诊断项、`ModelDiagnostic` | 判断「是否真的已初始化」 |
| i18n / 主题 | `src/lib/i18n.ts`、`electron/i18n.ts`、`AppearancePanel` | 7 语言文案、深浅色适配 |

---

## 3. 需求判断：要不要做、做到什么程度

### 3.1 总体判断

**需要做，但定位为「首次使用配置引导」，不是「复刻 CLI 向导」。** 理由：

- CLI 向导中真正解决通用首启阻塞的只有两步：**接入服务商（providers）** 与 **选择默认模型（model）**；其余四步里有两步是纯终端概念，两步属于偏好设置且 GUI 已有成熟设置页。
- GUI 的优势是可以在首启时用图形化卡片、目录搜索、即时测试连接把 CLI 的「选择服务商 → 填 Key/登录 → 选默认模型」压缩到更少交互，直接对齐 PRD v2 的 M-01（≤3 次交互）。
- 不做完整全屏模态向导：GUI 是多工作区、多会话、常驻窗口，用户可能只是想先打开某个已有工作区或先看界面；强阻塞的 splash/outro 反而制造摩擦。

### 3.2 CLI 场景逐一映射

| CLI onboarding 场景 | GUI 是否纳入 | 理由与替代 |
|---|---|---|
| `providers` 服务商登录/接入 | **P0 必须** | 首启唯一硬阻塞；复用 `ProviderQuickSetup` + `omp-auth:*` + 终端登录 |
| `model` 选默认模型 | **P0 必须** | 与接入紧耦合；接入成功后立即引导选定并做一次连通验证 |
| `glyph-mode` | **不纳入** | 终端符号渲染概念，GUI 无等价物；CLI 自身也在 native shell 跳过 |
| `composer-shape` | **不纳入** | 终端输入框布局，GUI 已有固定 composer |
| `theme` | **不纳入向导** | `AppearancePanel` 已有完整主题设置与实时预览；首启跟随系统即可 |
| `auto-update` | **不纳入向导** | GUI 已有独立 `UpdateDialog` 与更新机制，与 CLI 自更新不同 |
| Startup splash / outro | **可选轻量欢迎卡** | 品牌感有价值但不应阻塞；建议做成首启卡片的一部分，不做动画流程 |
| Changed-default prompts | **P1 等价实现** | 升级后默认变更需显式确认，避免静默影响用户配置；独立于 `setupVersion` |
| `omp setup python|speech` | **P2 按需** | 可选依赖检测（Ollama / Python / 语音模型），放诊断或本地引擎面板而非首启主线 |

### 3.3 方案对比

| 方案 | 内容 | 优点 | 缺点 | 建议 |
|---|---|---|---|---|
| A. 照搬 CLI 全屏向导 | 完整 6 场景 + splash/outro，在 GUI 内复刻 TUI 流程 | 与 CLI 体验一致 | 含大量终端专属步骤，阻塞主界面，重复建设设置页能力 | 不推荐 |
| B. 轻量首启设置向导 + 版本化增量 | 2–3 步（接入服务商 → 验证并选默认模型 → 可选偏好），可跳过/重开，按版本增量 | 精准解决首启阻塞，复用 v2 组件，可演进 | 需设计完成判定与幂等状态 | **推荐** |
| C. 仅强化空态引导 | 不做向导，只在模型选择器/新任务页给出「去配置」入口 | 成本最低，零打扰 | 新用户仍需自己找入口并理解多个设置概念；体感缺口仍在 | 可作为 P0 保底或 B 的降级路径 |

**推荐 B，并以 C 作为「跳过引导」后的常驻兜底空态。**

---

## 4. 推荐需求规格（方案 B）

### 4.1 触发、幂等与跳过

- **状态字段**：在 `<userData>/settings.json` 增加 `setup: { completedVersion: number; skippedVersion?: number }`（或独立 `setup-state.json`，避免污染既有设置模型；二者须明确二选一）；版本常量 `CURRENT_GUI_SETUP_VERSION = 1`，后续新增首启步骤时递增。
- **判定「需要引导」**（满足任一）：
  1. `completedVersion < CURRENT_GUI_SETUP_VERSION` 且未被显式跳过该版本；
  2. 全新 profile：无自定义 provider、无非空 `settings.env`、无已登录账号、`modelRoles.default` 为空；
  3. 既有 profile 但客观不可用：默认模型为空且无任何可用凭据（通过既有诊断/目录接口判定，避免只依赖标记位误判已在设置页配完的用户）。
- **不打断老用户**：升级用户若已有可用默认模型/凭据，只按版本增量触发新增步骤，不重放第一步。
- **跳过语义**：`跳过本次` 仅关闭当前会话；`暂不设置` 写入 `skippedVersion` 并关闭，之后仍可从设置/顶栏手动重开；**跳过绝不写入假配置**。
- **手动重开**：设置页与顶栏菜单增加「重新运行初始化 / 设置向导」入口（等价 `omp setup`），支持重复执行且不覆盖已有配置。
- **自动化/测试豁免**：支持 `OB_SKIP_SETUP=1`（unpackaged 与测试 profile），保证 `npm test`、CI 与脚本化启动不被弹窗阻塞。
- **时机**：App bootstrap 完成、`getSettings` + `getDefaultModel` + `loginProviders` 状态就绪后展示；**不阻塞窗口创建与内核按需启动**。若引导中点击已有会话，应允许随时关闭。

### 4.2 推荐流程（3 步，≤3 次交互接上模型）

1. **欢迎与接入方式选择**（一屏卡片）
   - 文案：一句话说明「先接一个模型服务商即可开始」，列出常用内置服务商（DeepSeek / OpenAI / Anthropic / Google / OpenRouter 等，取自 catalog）、「OAuth 登录」、「本地引擎（Ollama）」、「自定义网关」、「稍后再说」。
   - 支持搜索；继承 v2 目录与静态回退（目录失败时显示降级横幅 + 重试）。
2. **凭据接入与连通验证**
   - API Key 路径：复用 `ProviderQuickSetup`，输入 Key → 测试连接 → 保存到 `settings.env`（不提示用户手工写环境变量名）。
   - OAuth 路径：复用 `omp-auth:login`，失败且需终端交互时走 `omp-auth:terminal-login` 或给出诚实说明，不说「在终端运行 `omp login`」这类无效引导（对齐 PRD v2 FR-19）。
   - 本地引擎：检测 Ollama 运行状态，未运行时给三步引导 + 重试检测。
   - 任一步失败保留草稿，允许修改重测，不中途写半配置。
3. **选定默认模型并完成**
   - 从可用模型中选定默认模型（复用 `setOmpModelRole` / `ModelPicker` 语义），展示「已接入 + 默认模型 = X」的完成状态。
   - 点击「开始使用」→ 写入 `setup.completedVersion`，关闭向导并进入新任务页。

### 4.3 数据与 IPC 约束

- 所有配置写入必须走既有管线：`ompbuddy:settings:save`（含 `validateSettingsInput` / `omp-settings:validate` / 备份 / 回滚）、`ompbuddy:omp-settings:*`（`modelRoles.default`）、`ompbuddy:omp-auth:*`；**不新增独立的配置写入通道**。
- 凭据展示遵循既有脱敏规则；向导内任何位置不显示 Key 明文，错误 Toast 不回显 Key。
- 7 语言全部走 `src/lib/i18n.ts` 的 `t()`，不在组件内写死中文文案；布局适配深色/浅色主题与窄窗口。
- 新增/修改 IPC 时同步 `electron/preload.ts`、`src/bridge.ts`、`src/types.ts` 与 electron 侧类型（遵循 AGENTS.md 契约）。

### 4.4 降级与异常

| 异常 | 处理 |
|---|---|
| 服务商目录 helper 失败 | 用静态回退目录 + 「目录读取失败」横幅 + 重试；不阻塞向导 |
| 内核未就绪 / 启动失败 | 保持在第 1–2 步并提示「无法启动对话内核」，允许重试或跳过；不提供无效终端引导 |
| 保存被原生校验拦住 | 在对应字段附近展示结构化诊断，保留草稿 |
| 用户已有部分配置 | 自动识别已接入项并标记「已配置」，只补齐缺失环节 |
| 离线 / 网络不可达 | 允许保存配置并稍后测试；明确标注「未验证」 |

### 4.5 验收标准（建议）

| ID | Given | When | Then |
|---|---|---|---|
| AC-01 | 全新 profile，无 `settings.json`、无 `models.yml`、`OB_SKIP_SETUP` 未设 | 启动应用 | bootstrap 后出现首启引导，主界面仍可交互，无内核被强制拉起 |
| AC-02 | 全新 profile | 选择 DeepSeek → 填 Key → 测试连接 → 选默认模型 → 完成 | ≤3 次主要交互后默认模型生效；`settings.json`/`models.yml`/`config.yml` 与设置页手工配置结果一致 |
| AC-03 | 全新 profile | 点击「暂不设置」 | 向导关闭、`completedVersion` 不推进、无假配置写入；下次启动不重复弹出；设置页可手动重开 |
| AC-04 | 已有可用默认模型与凭据的老 profile | 升级到带新 `CURRENT_GUI_SETUP_VERSION` 的版本 | 不重放接入步骤，仅展示增量内容（若有）；若无增量则完全不出现 |
| AC-05 | 用户已在设置页手工配置完成，从未走过向导 | 下次启动 | 客观可用信号判定为已初始化，不弹出接入向导 |
| AC-06 | 自动化/CI profile | 设置 `OB_SKIP_SETUP=1` 启动 | 不出现引导，现有测试全部通过 |
| AC-07 | 向导中任一保存失败 | 触发校验错误或磁盘写入失败 | 草稿保留、错误可定位、既有回滚机制生效，向导不崩溃 |
| AC-08 | 任意向导步骤 | 切换界面语言 / 深浅色主题 | 文案与配色即时正确，无硬编码残留 |

---

## 5. 风险

1. **打扰回归**：首启弹窗若做成强模态，会激怒「只想打开已有会话」的用户 → 用可跳过 + 客观信号 + `OB_SKIP_SETUP` 缓解。
2. **重复引导 / 状态不一致**：标记位与真实配置可能不同步 → 采用「版本标记 + 可用信号」双判据，且手动重开永不覆盖已有配置。
3. **与保存管线耦合**：向导若直接改文件或绕过 `validate`，会破坏 v2 的备份/回滚不变量 → 强制复用既有 IPC。
4. **内核竞态**：OAuth `login` 会触发 `currentKernel(workspace)` 启动内核，而 bootstrap 可能同时在读默认模型 → 需要明确串行/取消策略，避免两个内核请求交叉。
5. **密钥安全**：向导更容易诱导用户把 Key 明文留在草稿或日志中 → 遵循脱敏与不回显规则；长期方案见 `docs/settings-optimization-plan.md` 的 `safeStorage` 待办。
6. **测试污染**：单测/CI 使用真实 userData 时会弹窗 → 提供 `OB_SKIP_SETUP` 并在测试 harness 默认注入。

---

## 6. 开放问题（需产品/负责人拍板）

1. **形态**：首启引导采用「非模态欢迎卡片（可一边看界面一边配置）」还是「模态三步向导」？推荐非模态卡片 + 明显入口。
2. **范围**：是否把「选择默认工作区」「审批模式（write / yolo）」「外观主题」并入首启步骤？建议 P0 全部不纳入，P1 仅评估审批模式。
3. **升级机制**：是否为 GUI 引入 `seen-defaults.json` 式的「默认变更确认」？若做，需定何时提示与如何与现有设置页共存。
4. **状态存储位置**：`settings.json` 内新增 `setup` 字段，还是独立 `setup-state.json`？前者改动小、与备份恢复一致；后者避免污染设置模型。
5. **手动重开入口位置**：设置页「通用/数据」、顶栏菜单，还是两者都有？
6. **是否纳入依赖探测**：Ollama / Python / 语音模型的检测是否放在首启最后一步的可选区，还是仅留在诊断页？

---

## 附录：关键源码索引

| 主题 | 文件 |
|---|---|
| CLI onboarding 门禁与场景选择 | `vendor/oh-my-pi/packages/coding-agent/src/main.ts:764-837`、`modes/setup.ts`、`modes/view-model/setup/wizard.ts` |
| CLI 场景定义与宿主契约 | `vendor/oh-my-pi/packages/coding-agent/src/ui/setup/wizard.tsx`、`ui/setup/types.ts`、`ui/setup/scenes/*` |
| 版本号与跳过开关 | `vendor/oh-my-pi/packages/coding-agent/src/config/setup-version.ts`、`modes/settings.ts:34,1810` |
| `omp setup` 命令 | `vendor/oh-my-pi/packages/coding-agent/src/commands/setup.ts`、`cli/setup-cli.ts` |
| GUI 内核启动与隔离 | `electron/omp/kernel.ts:175-199`、`electron/paths.ts` |
| GUI 主进程启动 | `electron/main.ts:2590-2663` |
| GUI 渲染层 bootstrap | `src/App.tsx:2381-2441` |
| 设置默认与校验 | `electron/store.ts:171-192,438-549,962-971,1082-1087` |
| 可复用 v2 能力与登录 | `src/components/models-v2/ProviderPanels.tsx:101,996`、`electron/main.ts:1069-1110,1210-1245` |
| 相关既有 PRD | `docs/prd-model-provider-v2.md`、`docs/settings-optimization-plan.md` |
