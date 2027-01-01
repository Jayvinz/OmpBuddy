# OmpBuddy 交互弹窗验收文档

- 验收日期：2027-01-01
- 交互改动提交：`205f6c2 feat: close omp interaction UI gaps`
- 背景模糊收口提交：`408fef0d45`（移除交互弹窗模糊，仅保留设置/全局搜索）→ `5b1aaba496 fix: remove remaining modal backdrop blur`（设置与全局搜索也移除模糊，全应用零 `backdrop-filter`）
- 采集时 main：`64f2692`（首次采集）；A-01~A-09、A-13、A-16 基于 `408fef0d45` 复采；A-18 基于 `5b1aaba496` 复采
- 环境：Windows 10 x64 / Electron 37.10.3（`out/debug`，Vite dev）/ zh-CN / 窗口视口 1445×803
- 范围：`docs/prd-interaction-gaps.md` P0 全部交互弹窗与关联交互面（FR-01 ~ FR-07）
- 截图目录：`docs/acceptance/interaction-ui/`（全部为真实运行中 OmpBuddy 窗口的原始截图，非设计稿）

## 1. 验收方法

1. 在 debug 隔离配置（`%APPDATA%/OmpBuddy-debug`）中临时放置不入库的 omp 扩展 `ui-accept.ts`，通过真实 omp 内核触发 `select` / `confirm` / `input` / `editor` / `ask` / `form` 请求。
2. 对扩展公开 API 不直接提供的场景，按协议注入真实 `extension_ui_request` 帧：
   - `planFilePath` 审批帧（对应 `rpc-plan.ts` 计划审批输出）。
   - `open_url` 帧（对应 OAuth `login` 的 `onAuth` 输出）。
3. 登录授权链接持久横幅通过真实路径打开：设置 → 模型与密钥 → OpenAI Codex → 改用登录，再由临时扩展延迟发送 `open_url` 帧。
4. 自动化挂起队列通过 `window.ompbuddy.saveAutomation` / `runAutomationNow` 创建并立即运行一条临时自动化；临时扩展在 `before_agent_start` 中同时发出两个 `select`，验证队列排序与「还有 N 个待处理请求」提示。验证后已取消运行并删除临时自动化。
5. 通过 CDP `Page.captureScreenshot` 逐张截取当前窗口；同时用 DOM 读取关键状态并测量弹窗几何边界。验收结束后已删除临时扩展并停止临时服务。

## 2. 验收结论汇总

| 编号 | 弹窗 / 交互面 | 覆盖要求 | 结论 | 截图 |
| --- | --- | --- | --- | --- |
| A-01 | select：审批标题、多行标题、checkbox 标记、动作行、首次焦点 | FR-02、FR-07 | 通过 | [01-select-approval.png](acceptance/interaction-ui/01-select-approval.png) |
| A-02 | select：空选项空态 | FR-02 | 通过 | [02-select-empty.png](acceptance/interaction-ui/02-select-empty.png) |
| A-03 | select：计划审批（`planFilePath` 文件名、查看/复制计划路径按钮） | FR-02 | 通过 | [03-select-plan.png](acceptance/interaction-ui/03-select-plan.png) |
| A-04 | confirm：标题、说明、取消/确认 | 基础交互弹窗 | 通过 | [04-confirm.png](acceptance/interaction-ui/04-confirm.png) |
| A-05 | input：占位提示、取消/确定 | 基础交互弹窗 | 通过 | [05-input.png](acceptance/interaction-ui/05-input.png) |
| A-06 | input：`secret` 密码遮罩 | 基础交互弹窗 | 通过 | [06-input-secret.png](acceptance/interaction-ui/06-input-secret.png) |
| A-07 | editor：多行标题、预填多行内容 | 基础交互弹窗 | 通过 | [07-editor.png](acceptance/interaction-ui/07-editor.png) |
| A-08 | ask：header、推荐标记、option description、单选/多选、自由输入 | FR-03 | 通过 | [08-ask.png](acceptance/interaction-ui/08-ask.png) |
| A-09 | ask：选项 `preview` `<details>` 展开 | FR-03 | 通过 | [09-ask-preview.png](acceptance/interaction-ui/09-ask-preview.png) |
| A-10 | form：多页表单初始态（第 1/2 页） | FR-01 | 通过 | [10-form-initial.png](acceptance/interaction-ui/10-form-initial.png) |
| A-11 | form：首轮校验错误、跨页警告、按钮变「仍然提交」 | FR-01 | 通过 | [11-form-validation.png](acceptance/interaction-ui/11-form-validation.png) |
| A-12 | form：切换到第 2/2 页，checkbox 必填错误保持 | FR-01 | 通过 | [12-form-page2.png](acceptance/interaction-ui/12-form-page2.png) |
| A-13 | form：空 HTML 回退「不支持的交互请求」 | FR-01 | 通过 | [13-form-unsupported.png](acceptance/interaction-ui/13-form-unsupported.png) |
| A-14 | presentation：status 行、above/below widget、`set_editor_text` 草稿（关联交互面） | FR-04 | 通过 | [14-presentation.png](acceptance/interaction-ui/14-presentation.png) |
| A-15 | open_url：授权链接 toast + 复制链接 action（关联交互面） | FR-05 | 通过 | [15-open-url-toast.png](acceptance/interaction-ui/15-open-url-toast.png) |
| A-16 | 自动化挂起请求队列：审批弹窗 +「还有 1 个待处理请求」 | FR-06 | 通过 | [16-automation-pending.png](acceptance/interaction-ui/16-automation-pending.png) |
| A-17 | 登录服务商弹窗：持久授权链接横幅 + 说明 + 复制链接 + toast | FR-05 | 通过 | [17-login-helper.png](acceptance/interaction-ui/17-login-helper.png) |
| A-18 | 背景模糊审计：所有弹窗/遮罩仅变暗，设置与全局搜索也无 `backdrop-filter` | 视觉规范 | 通过 | [18-settings-overlay.png](acceptance/interaction-ui/18-settings-overlay.png) |

## 3. 实测断言记录

### 3.1 select / 审批 / 计划

- A-01 DOM：`role="dialog"`、`aria-modal="true"`；标题保留换行：
  `Approve tool call\nReview command details before continuing`。
- 仅前 2 项渲染 `dialog-option-mark`（Allow once、Allow for this session）；第 3 项 Deny 为 `dialog-option-action`，无标记但可点击回传。
- 初始焦点落在 `initialIndex=1` 的 `Allow for this session`；第 1 项处于 `is-selected`（`checkedIndices=[0]`）；提示为
  `已选择 1 项，点击底部操作项完成选择。`；审批提示为 `选择任意非批准项或关闭均视为拒绝`。
- A-02 空选项显示 `没有可选项` 与取消按钮。
- A-03 计划审批显示多行标题、`interaction-dialogs.md`、`查看计划文件`、`复制计划路径` 两个按钮、审批提示与取消；计划路径来自 `planFilePath` 帧字段。

### 3.2 ask

- A-08/A-09 渲染 2 个问题：`发布评审`（单选，`推荐` 徽标、description、`preview`）与 `交付范围`（多选）。
- 实际点击后：选中 `会话内审批卡`、`表单校验`、`会话弹窗作用域`；第二个问题自由输入为 `验收截图已归档`；`preview` 展开后 `open === true`，显示 4 行计划预览。
- 底部提供 `取消` / `提交`；Escape 取消沿用弹窗通用处理。

### 3.3 form

- A-10 表单为 2 页：`发布验收表单`（text/email/number/pattern）与 `确认项与备注`（checkbox/textarea），隐藏字段 `source=acceptance`。
- 首次点击提交后：
  - 第 1 页 4 条行内错误：`此项必填`、`此项必填`、`不能大于 10`、`需匹配 ^\d+\.\d+\.\d+$`。
  - 跨页汇总警告：`仍有 5 项未通过校验，点击「仍然提交」继续`。
  - 提交按钮 `aria-label` 变为 `仍然提交`；表单仍打开，未直接提交（与服务端校验语义一致的两段式确认）。
- 切换到第 2/2 页后页面标题为 `确认项与备注`，checkbox 必填行内错误 `此项必填` 显示，警告仍为 5 项。
- A-13 空 HTML 显示 `不支持的交互请求` 与 `取消请求`。

### 3.4 presentation（非弹窗关联项）

- `setStatus` 写入 `验收状态：会话弹窗已就绪`；`setWidget` 上方显示 `上方 Widget：当前会话作用域`，下方显示 `下方 Widget：纯文本 <b>不解析 HTML</b>`（按纯文本显示）；`set_editor_text` 写入 composer 草稿 `草稿由扩展写入：交互弹窗截图验收`。

### 3.5 open_url / 登录横幅

- A-15 toast 显示标题 `授权链接`、授权说明与 `复制链接` action。
- A-17 真实登录弹窗标题 `登录服务商 · openai-codex`，授权链接区域显示：
  - 标题 `授权链接`
  - 说明 `请在浏览器中完成授权，然后将回调地址粘贴到登录窗口；也可先复制授权链接。`
  - 链接 `oauth-acceptance://callback?code=demo`
  - 按钮 `复制链接`
- 为不触发本机浏览器，验收链接使用非 `http(s)` 的 `oauth-acceptance://` scheme；因此自动 `openExternal` 与仅对 `http(s)` 显示的 `打开` 按钮未在本截图中出现，相关解析/打开失败路径由 `tests/open-url.test.cjs` 覆盖。

### 3.6 自动化挂起队列

- 在自动化视图触发一条 prompt 自动化，临时扩展并发发出两个 select 请求。
- `listAutomations().pendingUi.length === 2`，运行状态为 `waiting`。
- A-16 显示第一个挂起审批弹窗（`自动化审批请求\n请选择处理方式`），上方提示 `还有 1 个待处理请求`；侧栏仍可点击，未遮挡。验收后已取消运行并删除该临时自动化。

### 3.7 会话作用域几何校验

| 场景 | 弹窗/停靠区域左边界 | 顶部 | 侧栏右边界 | 标题栏底边 | 侧栏被遮罩 |
| --- | --- | --- | --- | --- | --- |
| select 审批（A-01） | 196px | 30px | 196px | 30px | 否 |
| 计划审批（A-03） | 196px | 30px | 196px | 30px | 否 |
| ask（A-08） | 196px | 30px | 196px | 30px | 否 |
| form 停靠卡（A-10） | `.form-dock` 196px，card 429px | — | 196px | — | 否 |
| 自动化挂起弹窗（A-16） | 196px | — | 196px | — | 否 |

截图均可见左侧栏与标题栏保持原亮度；此前同环境实测在弹窗打开时点击左侧栏另一会话可成功切换，弹窗随会话切换取消/隐藏，不再遮挡其他会话。

### 3.8 背景模糊（backdrop-filter）使用边界

- 审计发现：原共享规则 `.modal-overlay, .dialog-overlay` 直接设置 `backdrop-filter: blur(2px)`，导致所有 `.dialog-overlay`（`ExtensionDialog` 5 个分支、自动化弹窗、分支切换、分组、模式切换、权限确认、侧栏确认、工作树清理、设置保存确认）以及 `.modal-overlay` 下的小型确认框（能力中心 confirmDelete/pendingTest/conflict、更新弹窗等）全部叠加模糊背景，属于滥用。
- 最终收口：所有 `backdrop-filter` 声明已移除，`.modal-overlay, .dialog-overlay` 只用半透明变暗背景；删除 `.modal-overlay.is-blurred`，设置弹窗（`SettingsModal`）与全局搜索（`GlobalSearch`）也不再带 `is-blurred`；`.cli-state-overlay` 的 `blur(1px)` 已移除；`.mdl-overlay` 与 `.form-dock` 维持原有无模糊/变暗方式。仓库内已无 `backdrop-filter` 用法。
- 运行实测（Computed Style，`5b1aaba496`）：`.extension-dialog-overlay`、`.settings-modal` 的 `.modal-overlay`、`.global-search-overlay` 均为 `backdropFilter: "none"`、背景 `rgba(14, 35, 23, 0.34)`；扩展弹窗左/上边界仍为 `196px/30px`。
- 复采截图 A-01~A-09、A-13、A-16 的会话交互弹窗已无模糊；A-18 已替换为无模糊的设置弹窗截图 `18-settings-overlay.png`。

## 4. 截图验收

### A-01 select 审批弹窗（多行标题、可标记项、动作行、初始焦点）

![select approval](acceptance/interaction-ui/01-select-approval.png)

### A-02 select 空选项

![select empty](acceptance/interaction-ui/02-select-empty.png)

### A-03 计划审批（planFilePath 文件名与查看/复制按钮）

![select plan](acceptance/interaction-ui/03-select-plan.png)

### A-04 confirm 确认弹窗

![confirm](acceptance/interaction-ui/04-confirm.png)

### A-05 input 输入弹窗

![input](acceptance/interaction-ui/05-input.png)

### A-06 input secret 密码输入

![secret input](acceptance/interaction-ui/06-input-secret.png)

### A-07 editor 多行编辑弹窗

![editor](acceptance/interaction-ui/07-editor.png)

### A-08 ask 结构化问答弹窗

![ask](acceptance/interaction-ui/08-ask.png)

### A-09 ask 选项预览展开

![ask preview](acceptance/interaction-ui/09-ask-preview.png)

### A-10 form 多页表单初始态

![form initial](acceptance/interaction-ui/10-form-initial.png)

### A-11 form 行内校验错误与二次确认

![form validation](acceptance/interaction-ui/11-form-validation.png)

### A-12 form 第 2 页校验错误

![form page 2](acceptance/interaction-ui/12-form-page2.png)

### A-13 不支持的空 HTML 表单

![form unsupported](acceptance/interaction-ui/13-form-unsupported.png)

### A-14 presentation 关联呈现（状态行 / 上下 widget / 草稿写入）

![presentation](acceptance/interaction-ui/14-presentation.png)

### A-15 open_url toast

![open_url toast](acceptance/interaction-ui/15-open-url-toast.png)

### A-16 自动化挂起请求队列

![automation pending](acceptance/interaction-ui/16-automation-pending.png)

### A-17 登录服务商持久授权链接横幅

![login helper](acceptance/interaction-ui/17-login-helper.png)

### A-18 设置弹窗（全窗口遮罩仅变暗，无背景模糊）

![settings overlay](acceptance/interaction-ui/18-settings-overlay.png)

## 5. 自动化检查与已知边界

- 交互改动提交（`205f6c2`）自动检查通过：`npm run typecheck`、`npm test`（286/286）、`npm run build:debug`、`npm run build:prod`；背景模糊收口提交（`408fef0d45`、`5b1aaba496`）复测通过：`npm run typecheck`、`npm test`（305/305）、`npm run build:debug`、`npm run build:prod`。
- 本验收文档与截图通过真实 debug 运行窗口采集；模糊收口复采使用隔离 `OB_HOME` 配置；临时扩展与自动化配置均未入库。
- 表单校验遵循 omp 19.8.16 实际语义：首次点击仅提示并切换「仍然提交」，二次点击才提交当前数据（不硬拦截）。
- `open_url` 截图使用非 `http(s)` 测试链接避免拉起本机浏览器；`http(s)` 自动打开与打开失败 toast 由单测覆盖，未做本机浏览器实际打开操作。
- `planFilePath` 与 `open_url` 帧通过测试扩展按 RPC 协议直接输出（公开扩展 API 不暴露这两个场景），`LoginHelperOverlay` 通过真实设置登录弹窗接收该帧；其余 select/confirm/input/editor/ask/form 均由真实扩展 API 调用触发。
- 未在本验收文档范围：PRD 中的 P1/P2/Out of scope（计划内嵌预览、审批工具名绑定、waiting 通知节流、form 富图形、MCP elicitation、Decline 等）。
