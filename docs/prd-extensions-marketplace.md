# OmpBuddy 扩展 / Marketplace 中心 接入需求文档（P7）

- 状态：已审核，已合并（`2708a16`，见 `docs/feat-plan.md` P7）
- 范围：能力中心新增「扩展」tab：已安装插件列表、启用/禁用、卸载；市场添加/更新/移除；市场插件浏览/搜索/安装（user/project scope）；扩展命令提示；不实现插件 features/config 编辑、不实现交互式 marketplace TUI
- 对齐：vendored omp 19.8.16
- 关联代码：新增 `electron/omp/plugins.ts`、`src/components/ExtensionsPanel.tsx`、`tests/plugins.test.cjs`；修改 `electron/main.ts`、`electron/preload.ts`、`src/bridge.ts`、`src/types.ts`、`src/components/CapabilitiesView.tsx`、`src/styles/app.css`
- omp 依据：
  - `docs/marketplace.md`：CLI 等价命令 `omp plugin list --json`、`omp plugin marketplace add/remove/update/list`、`omp plugin discover [marketplace]`、`omp plugin install [--force] [--scope user|project] name@marketplace`、`uninstall`、`upgrade`、`enable/disable [--scope] <id>`
  - `packages/coding-agent/src/cli/plugin-cli.ts`：`list --json` 输出 `{npm: InstalledPlugin[], marketplace: InstalledPluginSummary[]}`；`enable/disable --json` 输出 `{enabled|disabled: id}`；`discover` 输出文本 `Available Plugins (marketplace):` + 两空格缩进插件行 + 四空格描述行；marketplace 管理输出文本
  - `packages/coding-agent/src/extensibility/plugins/marketplace/types.ts`：marketplace installed summary `{id, scope, entries: [{version, enabled?, ...}], shadowedBy?}`；`enabled = entries[0]?.enabled !== false`
  - `docs/extensions.md`：扩展可提供 skills/commands/agents/hooks/tools/MCP 等；`ExtensionDialog` 已处理运行时扩展 UI 请求（不在本 Plan 改动）
  - 插件 CLI 使用 `buildKernelEnv({ompRoot, agentDir, env})` 隔离环境，cwd 使用当前 workspace（`ompSettingsOptions(workspace)`）

## 1. 现状与缺口

- 能力中心只有技能/专家/连接器三个 tab；插件（npm/marketplace）无 GUI 入口。
- 用户只能通过终端运行 `omp plugin ...` 或会话内 `/marketplace`、`/plugins` 命令；无法查看已安装插件/市场、切换启用状态或安装/卸载。
- 插件 CLI 已有 `--json` 输出与文本输出；可在 Electron main 用内嵌 bun + cli.ts 执行，不依赖用户本机 omp。

## 2. 纯逻辑（`electron/omp/plugins.ts`）

- `parsePluginListJson(text): PluginInfo[]`：
  - 解析 `{npm, marketplace}` JSON；
  - npm 项：`id/name=p.name`，`version`，`source="npm"`，`enabled=p.enabled !== false`，`description=p.manifest?.description ?? ""`；
  - marketplace 项：`id=summary.id`，`name=id`，`version=entries[0]?.version ?? ""`，`source="marketplace"`，`scope`，`enabled=entries[0]?.enabled !== false`，`shadowedBy`；
  - 非法/缺失字段跳过，不崩溃。
- `parseMarketplaceListText(text): MarketplaceInfo[]`：去 ANSI；匹配 `^  (\S+)\s{2,}(.+)$` 行 → `{name, source}`。
- `parseDiscoverText(text, marketplace): AvailablePluginInfo[]`：去 ANSI；匹配两空格缩进插件行（`name` 或 `name@version`），后续四空格行作为描述；`id = marketplace ? name@marketplace : name`；空/无插件文本返回 `[]`。
- `parsePluginAction(raw): PluginCenterAction`：校验动作类型与必填字符串；scope 仅 `user|project`；拒绝以 `-` 开头的参数值（避免被 CLI 当 flag）；非法抛错。
- `getPluginSnapshot(options): PluginCenterSnapshot`：并发运行 `list --json`、`marketplace list`；若市场列表非空，对每个市场并发 `discover <name>`，解析并合并 `available`；单个市场 discover 失败写入 `discoverError`（不使整个快照失败）。
- `runPluginAction(options, action): { message, snapshot }`：映射到 `omp plugin` 子命令，失败时以 stderr/stdout 作为错误抛出；成功后刷新快照返回。
- CLI 调用：`spawn(paths.bun, [paths.cli, "plugin", ...args], {cwd, env: buildKernelEnv(...)})`，超时 60s（安装/更新 120s），超时杀进程树；ANSI 清理。

## 3. IPC 与类型

- `src/types.ts`：`PluginInfo`、`MarketplaceInfo`、`AvailablePluginInfo`、`PluginCenterSnapshot`、`PluginCenterActionRequest`（联合：`addMarketplace/removeMarketplace/updateMarketplaces/install/uninstall/enable/disable/upgrade`）、`PluginActionResult`。
- `electron/preload.ts`：`pluginsSnapshot(workspace?)`、`pluginAction(workspace, action)`。
- `src/bridge.ts`：`api.pluginsSnapshot`、`api.pluginAction` 返回 `IpcResult`。
- `electron/main.ts`：
  - `ipcMain.handle("ompbuddy:plugins:snapshot", (workspace?) => ok(await getPluginSnapshot(ompSettingsOptions(workspace))))`
  - `ipcMain.handle("ompbuddy:plugins:action", (workspace, raw) => parsePluginAction(raw) → runPluginAction(ompSettingsOptions(workspace), action))`
  - 错误统一 `fail(err)`。

## 4. GUI 设计（能力中心「扩展」tab）

- `CapabilitiesView`：`CapabilityTab` 增加 `"extensions"`；tab 栏显示「扩展」+ 已安装数量（由 `ExtensionsPanel` 回调）；标题副文案更新；扩展 tab 隐藏能力搜索/操作按钮/目录栏/能力横幅，改为渲染 `ExtensionsPanel`；header 刷新按钮在扩展 tab 同时递增 `refreshNonce`。
- `ExtensionsPanel`（复用 `.cap-panel/.cap-row/.cap-badge/.cap-banner` 样式）：
  - 说明条：扩展由 `omp plugin` CLI 管理；安装/卸载/启用/禁用后点击右上角「重启内核生效」；会话内可用 `/plugins list`、`/marketplace discover`、`/plugins enable|disable`。
  - 搜索框：过滤已安装与可用市场插件（id/名称/描述/市场）。
  - 「已安装」区：空状态提示；每行显示来源徽标（npm / 市场）、scope（user/project）、shadowed 提示；启停开关（调用 enable/disable，市场插件带 scope）；卸载按钮（`window.confirm` 确认后调用 uninstall）。操作期间禁用该行控件；成功/失败 toast。
  - 「市场与可用插件」区：
    - 添加市场表单：输入 source（`owner/repo`、URL 或本地目录）+「添加市场」；
    - 已配置市场列表：显示 name/source，提供「更新」「移除」（移除需确认）；提供「更新全部」；
    - 安装范围选择（user 默认 / project）；
    - 可用插件列表：显示 `name@version`、描述、市场；已安装显示「已安装」徽标，否则「安装」按钮（调用 install 带 scope）。
  - 命令提示区：列出常用 `/marketplace ...`、`/plugins ...` 命令与说明。
  - 加载/错误/空状态：加载中显示状态；快照错误显示 banner + 重试；`discoverError` 显示警告但不阻塞已安装列表。
  - 刷新：挂载/workspace 变化/refreshNonce 变化时重新拉取快照。
- 不阻塞现有 skills/experts/connectors tab；`focusRequest` 仅处理三类 capability。

## 5. 错误与边界

| 场景 | 行为 |
|---|---|
| 无市场配置 | marketplaces/available 为空；提示添加市场 |
| discover 某个市场失败（网络/目录失效） | 其他市场/已安装列表正常显示；`discoverError` 警告 |
| CLI 退出非 0 | 显示 stderr/stdout 清理后的错误 toast，不更新快照 |
| CLI 超时/启动失败 | 错误 toast；杀进程树 |
| 安装已存在插件 | CLI 报错或 force 不传时提示；UI 对已安装项显示「已安装」 |
| 卸载/移除市场误操作 | `window.confirm` 二次确认，取消不发请求 |
| 参数以 `-` 开头 / 空字符串 / 非法 scope | `parsePluginAction` 拒绝并返回错误 |
| 未打开内核 | 扩展 tab 仍可用（CLI 独立于内核）；提示重启内核生效 |
| 插件变更生效 | 不自动重启内核；提示点击「重启内核生效」 |

## 6. 验收标准

1. 能力中心显示「扩展」tab，加载已安装插件列表与已配置市场/可用插件；原有三 tab 正常。
2. 本地测试市场：添加市场 → 发现插件 → 安装（user/project）→ 列表出现且可禁用/启用/卸载；每步结果与 `omp plugin list --json` 一致。
3. 搜索可过滤已安装与可用插件；错误（无效市场/安装失败）有 toast 提示；卸载/移除市场需确认。
4. 命令提示可见；重启内核按钮可用；切换 tab/刷新不阻塞/不丢状态。
5. 单测覆盖 `parsePluginListJson` / `parseMarketplaceListText` / `parseDiscoverText` / `parsePluginAction`。
6. `npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` 通过；隔离 OB_HOME + 本地市场实机验证并截图。

## 7. 实测计划

- 单元：`tests/plugins.test.cjs` 使用样例 JSON/文本验证解析与校验。
- 实机：隔离 OB_HOME，本地 fixture marketplace（`test-mkt` + `demo-plugin`）：
  - 能力中心 → 扩展：空状态；添加市场 `C:\...\p7-mkt`；出现市场与可用插件 `demo-plugin@test-mkt`；
  - 安装 user → 已安装列表出现 demo-plugin@test-mkt；禁用 → 徽标/开关变化（读 `omp plugin list --json` 确认 enabled=false）；启用；卸载（取消不删/确认删除）；
  - 添加第二个无效/不存在市场错误提示（或 discover 失败提示）；搜索过滤；截图确认视觉。
