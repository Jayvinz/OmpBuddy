# OmpBuddy Prewalk + 回退链可视化 接入需求文档（P5）

- 状态：已审核，已合并（`87e259a`，见 `docs/feat-plan.md` P5）
- 范围：模型角色行展开「备用模型链」编辑（`retry.fallbackChains`）；新增「省钱模式 · Prewalk」卡片（`prewalk.enabled` / `prewalk.from` / `prewalk.into` / `prewalk.auto`）；不实现 `prewalk.autoTarget` / `prewalk.escalateTimeoutMs` 编辑、不实现复杂通配/模型选择器可视化解析
- 对齐：vendored omp 19.8.16
- 关联代码：`src/components/ModelRolesPanel.tsx`、`src/lib/modelRoles.ts`、`src/App.tsx`、`src/styles/app.css`、`tests/model-roles.test.cjs`
- omp 依据：
  - `packages/coding-agent/src/session/settings.ts:104-190`：`prewalk.enabled`（boolean，默认 false）、`prewalk.from`（string，默认 `@default`）、`prewalk.into`（string，默认 `@smol`）、`prewalk.auto`（enum `off|suggest|on|escalate`，默认 `off`）
  - `packages/coding-agent/src/session/settings.ts:1033-1048`：`retry.fallbackChains`（record，默认 `{}`），键可为角色、`provider/model-id`、`provider/*` 等；值为有序 selector 数组；`[]` 显式表示无回退
  - `docs/prewalk.md`：Prewalk 为一次性交接，`todo` 建立后首个 edit/write 触发；`auto` 需要原生 judge；`escalate` 先切到 `prewalk.from`
  - `docs/settings.md:117,725`：`modelRoles` / `retry.fallbackChains` 修改由配置监听热重载，不重启内核

## 1. 现状与缺口

- 模型角色矩阵（`ModelRolesPanel.tsx`）可编辑 `modelRoles` 与 `advisor.enabled`，但无 `retry.fallbackChains` 入口；仅能在 omp 高级设置 JSON 手写。
- Prewalk 无 GUI 入口，只能在 `config.yml` 手写或 `/prewalk` 命令；用户无法直观看到 from/into/auto 含义。

## 2. 纯逻辑（`src/lib/modelRoles.ts`）

- `parseFallbackChains(value): Record<string, string[]>`：只接受对象；保留每个合法键（含显式空数组 `[]` 与未知/通配键）；数组元素去空白并过滤空串；非数组值跳过。
- `applyFallbackChain(current, key, chain)`：返回新 record；chain 去空白过滤空串；空链删除该 key（恢复 omp 默认链/内置链）；其它键原样保留。
- `addFallbackItem(chain, selector)`：去空白；空值或已存在则返回副本（不重复）。
- `moveFallbackItem(chain, index, delta)`：上/下移；越界返回副本。
- `sameFallbackChains(a, b)`：忽略键顺序比较；比较数组顺序与长度（`[]` 与缺失键不同）。
- `PREWALK_DEFAULTS = { enabled: false, from: "@default", into: "@smol", auto: "off" }`、`PREWALK_AUTO_MODES = ["off","suggest","on","escalate"]`。
- 单测 `tests/model-roles.test.cjs` 新增 fallback chain 组。

## 3. GUI 设计

### 3.1 备用模型链（角色行内展开）

- 数据源：snapshot 的 `retry.fallbackChains` entry；`globalValue` 为草稿基线，`value` 为生效值；pending change 优先作为草稿。
- 每个角色行 badges 增加「备用链 · N」按钮（展开/收起，`aria-expanded`）；展开后在该行下方跨列显示 `.mr-fallback-panel`：
  - 头部「备用模型链（失败时按顺序切换）」+ 待保存徽标 +「清空（恢复默认）」（仅链非空时）；
  - 有序列表：每项显示 selector，提供上移/下移/删除按钮；空链显示「未配置：使用 omp 内置链」；
  - 添加行：模型下拉（该角色可用模型，复用 `roleOptions`）+「添加」按钮；
  - 说明「清空会删除 retry.fallbackChains.<role> 并恢复 omp 默认链；其它键保持不变」；若存在非角色键（如 `provider/*`、未知键）显示保留提示。
- 写入：任何编辑经 `applyFallbackChain` 生成完整 record；与 `globalFallbacks` 相等则清除 pending change，否则 `onDraftChange("retry.fallbackChains", { key, value: record })`。
- 项目层覆盖 `retry.fallbackChains` 时在模型角色卡片显示警告；保存仍写全局 config.yml。
- 未知键/通配键在整 record read-modify-write 中保留。

### 3.2 省钱模式 · Prewalk 卡片

- 放在模型角色与 Advisor 卡片之后：
  - 标题「省钱模式 · Prewalk」，说明强模型规划后首个 edit/write 交接给便宜模型，写入 `config.yml` 的 `prewalk.*` 并热重载；
  - 右上角开关（`role="switch"`，`aria-checked`，`aria-label="启用 Prewalk"`）+ 待保存徽标；
  - 三列字段：
    - 规划模型 `prewalk.from`：下拉含 `@role · 标签`（chat 角色）与 chat 模型 selector；当前自定义值不在列表时补「当前值」；`@role` 解析到模型时显示「当前解析：provider/id」；
    - 交接目标 `prewalk.into`：同上；
    - 自动判断 `prewalk.auto`：off/suggest/on/escalate；
  - 说明 auto 各模式含义、from/into 接受角色或模型 selector、交接触发条件、`prewalk.autoTarget` 默认 @smol 需在高级设置改。
- 草稿/默认值：
  - 全局未设置时显示 omp 默认值（false / `@default` / `@smol` / `off`）；
  - 选择默认值保存时：若该键有 global 则 `{reset:true}` 清除，否则不产生 change；选择非默认值写 `{key, value}`；
  - 全局值等于当前选择时清除 pending change；
  - 项目/覆盖层覆盖 prewalk 键时显示警告。
- `App.applyOmpSettings`：保存包含 `prewalk.*` 或 `retry.fallbackChains` 时刷新内核状态（现有 modelRoles/advisor 逻辑扩展）。

## 4. 错误与边界

| 场景 | 行为 |
|---|---|
| `retry.fallbackChains` 含非法值 | 解析时跳过该键，不崩溃；其它键保留 |
| 清空角色链 | 删除该角色键；不写 `[]`（显式无回退需手写 config.yml） |
| 添加重复/空 selector | 忽略，不产生重复项 |
| 上下移越界 | 链不变 |
| 未知键 / `provider/*` | 保留在整 record 中，界面提示「保留其它键」 |
| 项目层覆盖 fallback/prewalk | 显示项目覆盖警告；保存写全局 |
| 未设置键选回默认 | 有 global 时 reset（unset），否则无 change |
| 快照未加载 | 显示加载中/未找到设置项提示 |

## 5. 验收标准

1. 模型角色行展开备用链，可添加/删除/上移/下移；保存后 `config.yml` 的 `retry.fallbackChains.<role>` 为有序数组。
2. 清空备用链并保存后，`retry.fallbackChains` 中该角色键被删除（不是 `[]`），其它键（含 `provider/*`）保持不变。
3. Prewalk 开关、from/into、auto 修改保存后写入 `config.yml` 的 `prewalk.*`；选择默认值保存后对应键被清除/恢复默认。
4. 保存后内核配置热重载无错误（`applyOmpSettings` 刷新状态），现有模型角色/Advisor 编辑不回归。
5. 单测覆盖 fallback chain 解析/应用/增删移/比较。

## 6. 测试与实测计划

- 单测 `tests/model-roles.test.cjs`。
- 实机：隔离 OB_HOME + mock provider（两个模型 chat-alpha/chat-beta）+ 预置 `retry.fallbackChains.mockprov/*` 未知/通配键：
  - 设置 → 模型：展开角色备用链，添加/上移/下移/删除，保存，检查 config.yml；
  - 重新打开验证回显；清空并保存验证键删除且 `mockprov/*` 保留；
  - 开启 Prewalk、from=@slow、auto=suggest 保存，检查 config.yml；再恢复默认保存，检查键被清除；
  - 确认无错误 toast、现有角色矩阵/Advisor 卡片正常。
