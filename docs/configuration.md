# OmpBuddy 配置参考

本文档列出 OmpBuddy 使用的全部配置：目录布局、环境变量、配置文件 schema、内嵌 omp 内核配置、工作区/Worktree 规则、构建与打包配置。路径解析以 `electron/paths.ts` 为唯一真源。

## 1. 三个隔离域

| 域 | 根目录 | 说明 |
|---|---|---|
| host omp | `%USERPROFILE%\.omp`（`~/.omp`） | 永不读写；内核进程通过 `PI_CONFIG_ROOT` 隔离 |
| OmpBuddy debug | `%APPDATA%\OmpBuddy-debug` + `%LOCALAPPDATA%\OmpBuddy-debug\worktrees` | `npm run dev`、`out/debug` 构建、`npm start` |
| OmpBuddy prod | `%APPDATA%\OmpBuddy` + `%LOCALAPPDATA%\OmpBuddy\worktrees` | `out/prod`、打包后的 `OmpBuddy.exe`；打包态固定 prod |

构建变体判定（`resolveVariant`）：

1. `app.isPackaged === true` → `prod`；
2. 否则读取 `<bundleDir>/variant.json`（`out/<variant>/variant.json`），缺失或非法直接报错退出。

打包应用忽略 `PB_HOME`、`PB_DEFAULT_CWD`、`PB_BUN`、`PB_OMP_CLI`、`PB_DEV_URL`，始终使用正式 prod profile。

## 2. 目录布局（每个 profile 内）

| 路径 | 归属 | 内容 |
|---|---|---|
| `<profile>/settings.json` | OmpBuddy | 主配置，见第 5 节 |
| `<profile>/settings.json.bak` | OmpBuddy | 上一版成功配置备份（best-effort，读取失败时回退） |
| `<profile>/last-good.json` | OmpBuddy | 最近一次模型/环境变量变更前的可用配置快照；内核启动成功后清除，仅用于未验证保存的跨重启回滚 |
| `<profile>/settings.json.corrupt-*` | OmpBuddy | 无法解析时保留的损坏主文件，避免被默认配置覆盖 |
| `<profile>/session-status.json` | OmpBuddy | 会话运行状态，见第 5.4 节 |
| `<profile>/sessions-meta.json` | OmpBuddy | 会话分组与 Worktree 元数据，见第 5.5 节 |
| `<profile>/automations.json` | OmpBuddy | 自动化配置与运行记录（`{version:1, automations, runs}`；每自动化保留 100 条 run，输出截断 4000 字符）；损坏时重命名 `.corrupt-<ts>` 并从空配置启动 |
| `<profile>/logs/kernel.log` | OmpBuddy | 内核 stderr 追加日志 |
| `<profile>/omp/` | omp | `PI_CONFIG_ROOT` |
| `<profile>/omp/agent/` | omp | `PI_CODING_AGENT_DIR` |
| `<profile>/omp/agent/models.yml` | OmpBuddy 生成 | 自定义模型服务，见第 6.1 节 |
| `<profile>/omp/agent/config.yml` | omp | omp 设置，见第 6.2 节 |
| `<profile>/omp/agent/mcp.json` | 用户/omp | MCP 服务器（`mcpServers` + `disabledServers`/`enabledServers` 覆盖），见第 6.3 节 |
| `<profile>/omp/agent/agents/*.md` | 用户/omp | 子代理/专家物化定义，见第 6.4 节 |
| `<profile>/omp/agent/skills/` | 用户/omp | 技能目录，见第 6.4 节 |
| `<profile>/omp/agent/experts/<id>/` | OmpBuddy | 专家包规范副本（plugin.json、agents、assets、skills），见第 6.4 节 |
| `<profile>/omp/agent/.pibuddy-tmp/` | OmpBuddy | 能力安装事务临时目录：每步 rename 前写 `journal.json`，成功写 `committed` 标记后清理；启动时按 journal 回滚未完成事务并清理残留 |
| `<profile>/capabilities.json` | OmpBuddy | 能力展示元数据（专家显示字段、ownedSkills、连接器描述/授权提示），可损坏时忽略并重新生成 |
| `<profile>/capability-assets/` | OmpBuddy | 专家头像（≤512 KiB，经 IPC 以 data URL 返回） |
| `<profile>/capability-packages/` | OmpBuddy | 导入的连接器插件包副本（供相对命令/`${PLUGIN_ROOT}` 解析） |
| `<profile>/capability-data/<id>/` | OmpBuddy | 连接器 `${PLUGIN_DATA}` 数据目录 |
| `<profile>/omp/agent/sessions/**/*.jsonl` | omp | 会话记录（OmpBuddy 只读扫描并重命名标题） |
| `<profile>/{Cache,Local Storage,IndexedDB,...}` | Electron | 渲染层存储；`userData` 与 `sessionData` 显式指向 `<profile>` |
| `%LOCALAPPDATA%\<profile>\worktrees\` | OmpBuddy | Git 任务 Worktree（不随漫游配置同步） |
| `%USERPROFILE%\<profile>\workspaces\` | OmpBuddy | 默认工作区与「新建分组」根目录 |

`<profile>` 名称：prod 为 `OmpBuddy`，debug 为 `OmpBuddy-debug`。

首次启动迁移：若新 profile 目录不存在且旧 `%APPDATA%\PiBuddy`（debug 为 `PiBuddy-debug`）存在，`migrateLegacyUserDataDir` 会把旧 profile 一次性重命名为新目录，保留 `settings.json`、`omp/` 与历史会话；已存在新目录时不覆盖。旧工作区与 Worktree 路径不移动，原有 `defaultWorkspace` / `sessions-meta.json` 中的绝对路径继续有效；若旧 `<profile>/worktrees` 存在也不自动迁移，旧会话仍可通过绝对路径打开，但不会进入新 Worktree 根的批量清理列表，诊断页会给出 `warn`。

默认工作区：`<workspaceRoot>`（prod：`~/OmpBuddy/workspaces`，debug：`~/OmpBuddy-debug/workspaces`）。仅当 `settings.json` 的 `defaultWorkspace` 等于受管默认工作区时启动时自动创建该目录；用户自选工作区不会自动创建。

## 3. 环境变量

### 3.1 应用自身（仅未打包构建生效）

| 变量 | 默认 | 说明 |
|---|---|---|
| `PB_HOME` | — | 绝对路径。设置后覆盖全部运行目录：`<PB_HOME>` 作为 userData，`omp/`、`logs/`、`worktrees/`、`workspaces/` 均在其下。相对路径忽略并打印警告 |
| `PB_DEFAULT_CWD` | `<workspaceRoot>` | 绝对路径；覆盖默认工作区。相对路径忽略并打印警告 |
| `PB_BUN` | `<repo>/vendor/runtime/bun/bun.exe`（Windows 缺失时回退 `vendor/runtime/bun/downloads/<platform>-<arch>/bun.exe`） | 覆盖未打包构建的 Bun 路径 |
| `PB_OMP_CLI` | `<repo>/vendor/oh-my-pi/packages/coding-agent/src/cli.ts` | 覆盖未打包构建的 omp CLI 入口 |
| `PB_DEV_URL` | — | 开发服务器地址；仅当 `PB_DEV=1` 且协议 `http:`、主机为本机回环（`localhost` / `127.0.0.1` / `[::1]`）时生效 |
| `PB_DEV` | — | `scripts/dev.mjs` 注入为 `1`，缺少该标记时忽略 `PB_DEV_URL` |

应用读取的系统环境：`APPDATA`（经 `app.getPath("appData")`）、`LOCALAPPDATA`（worktree 根；缺失/相对路径时回退 `<profile>/worktrees`）、`USERPROFILE`（经 `os.homedir()`）。`PB_*` 不会传入内核子进程。

### 3.2 构建脚本环境

| 变量 | 取值 | 说明 |
|---|---|---|
| `PB_BUILD_VARIANT` | `debug` / `prod` | 由 `scripts/build.mjs` 传给 Vite，选择 `out/<variant>/renderer`；与 Vite `mode` 解耦（始终 production 语义） |
| `ELECTRON_GET_USE_PROXY` | 任意 | 非应用配置；网络受限时打包下载 Electron 校验文件用（配合 `HTTPS_PROXY`） |

### 3.3 内核子进程环境（`buildKernelEnv`）

构造顺序：

1. 复制宿主进程环境，删除所有 `PB_*`、`PI_*`、`OMP_*` 以及 `ELECTRON_RUN_AS_NODE`、`NODE_OPTIONS`；
2. 写入 `NO_COLOR=1`、`FORCE_COLOR=0`；
3. 合并 `settings.json` 的 `env` 字段（合法键：`^[A-Za-z_][A-Za-z0-9_]*$`；丢弃 `PB_*` 与保留键；空白值不保存，值本身保留原样不做 trim）；
4. 强制写入隔离变量。

保留键（宿主环境被清除、`settings.json` 保存时被拒绝、内核注入时最终覆盖）：

| 键 | 值 |
|---|---|
| `PI_CONFIG_ROOT` | `<profile>/omp` |
| `PI_CODING_AGENT_DIR` | `<profile>/omp/agent` |
| `PI_NO_PTY` | `1` |
| `PI_CONFIG_DIR` | 不设置（防止改写 omp 默认配置目录名） |
| `PI_PROFILE` / `OMP_PROFILE` | 不设置（防止 omp 切到 `<PI_CONFIG_ROOT>/profiles/<name>`，导致 agent 目录与 OmpBuddy 的假设不一致） |
| `NODE_OPTIONS` / `ELECTRON_RUN_AS_NODE` | 不设置（防止用户环境变量注入运行时选项） |

同样的环境规则用于内核子进程与 omp 设置辅助进程（`settings-helper`）。

## 4. 内核启动参数（固定配置）

`bun <omp-cli> --mode rpc-ui [--model <defaultModel>] [--approval-mode <approvalMode>]`，工作目录为工作区绝对路径，`windowsHide: true`。

- 协议：omp JSONL RPC v2（`rpc_chunk` 重组，上限采用 ready 帧声明的 `maxReassembledFrameBytes`，默认 64 MiB）。
- 超时：内核启动 90s；普通 RPC 请求 60s；IPC 请求 90s；`get_available_models` 120s；omp 设置辅助进程 60s。
- `--approval-mode` 取值：`yolo`（允许完全访问）/ `write`（默认权限）/ `always-ask`（写入与执行前询问）/ `always-ask-cached`（记住授权）。未配置或非法值默认 `write`。修改 `settings.json.approvalMode` 时会同步写入 omp 的 `tools.approvalMode`，并在启动时补齐缺失或不一致的全局值；读取 omp 设置不产生写入副作用。
- 每个工作区一个内核进程；内核 key 在 win32 下按小写路径归一化。

## 5. OmpBuddy 配置文件

所有写入均为原子写：写唯一临时文件并 `fsync` 后 rename，失败时直接覆盖；`settings.json` 额外维护 `.bak`（保留上一版成功配置，尽力而为）。`settings.json` 与 `models.yml` 写入失败时回滚 `settings.json` 并返回错误。主文件与 `.bak` 均损坏时保留 `settings.json.corrupt-*` 并使用默认设置，通过 `appInfo.settingsRecoveryWarning` 在设置页提示。

### 5.1 `<profile>/settings.json`

| 字段 | 类型 | 默认/规则 |
|---|---|---|
| `version` | `1` | 固定为 1 |
| `workspaces` | `string[]` | 去除首尾空白，仅接受绝对路径；Windows 下按大小写不敏感去重；为空时写入默认工作区 |
| `workspaceNames` | `Record<string,string>` | 键为已登记工作区路径（解析后），值为去空白后的非空名称，否则丢弃 |
| `pinnedItems` | `{kind:"session"\|"group", id:string}[]` | group 的 id 解析为绝对路径且必须在 `workspaces` 中；按 `kind+id` 去重（group 忽略大小写） |
| `groupSortMode` | `"updatedAt" \| "manual"` | 非 `manual` 时均为 `updatedAt` |
| `groupOrder` | `string[]` | 仅保留已登记工作区，未列出的工作区按 `workspaces` 顺序补齐 |
| `defaultWorkspace` | `string?` | 解析为绝对路径；Windows 下按大小写不敏感匹配 `workspaces`；缺失或不在其中时取 `workspaces[0]` |
| `defaultModel` | `string?` | 仅旧版兼容：启动时一次性迁移到 `<agentDir>/config.yml` 的 `modelRoles.default` 后清除；内核不再接收 `--model` |
| `approvalMode` | `"yolo" \| "write" \| "always-ask" \| "always-ask-cached"` | 默认 `write`；非法值回退 `write`；传给 `--approval-mode` |
| `thinkingLevel` | `string?` | 仅接受 `off`/`minimal`/`low`/`medium`/`high`/`xhigh`/`max`/`persistent`/`inherit`；`auto` 等价于未设置 |
| `providers` | `CustomProvider[]` | 见 5.2 |
| `env` | `Record<string,string>` | 自定义环境变量；保留键在保存时直接拒绝（见 3.3），`PB_*` 在注入内核时丢弃 |
| `theme` | `"light" \| "dark"` | 非 `dark` 均为 `light` |

### 5.2 `providers[]`（`CustomProvider`）

| 字段 | 类型 | 默认/规则 |
|---|---|---|
| `id` | `string` | 必填；保存时校验 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` 且不能重复（忽略大小写）；可与内置服务商同 id（覆盖内置配置） |
| `name` | `string?` | 仅 OmpBuddy 展示，不写入 `models.yml` |
| `api` | `string?` | 省略时：定义模型或 `type` 时写 `openai-completions`，覆盖型条目省略 |
| `type` | `string?` | 原生 provider endpoint type（serving engine，如 `ollama`、`lm-studio`） |
| `baseUrl` | `string?` | 定义 `models` 时必填；仅覆盖型条目可省略 |
| `apiKey` | `string?` | 原生 `apiKey` 值：字面量 / 环境变量名（整串匹配，omp 运行时解析）/ `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | 原生 `auth`；`none` 不需要 Key |
| `headers` | `Record<string,string>`? | 原生 `headers` |
| `discovery` | `{type, timeoutMs?, injectV1?, advertisedReasoning?}`? | 原生 `discovery`（类型枚举见 omp schema） |
| `modelOverrides` / `compat` / `extra` | `object?` | 原生字段透传（`extra` 承载其余 ProviderConfig 字段） |
| `models` | `CustomModelConfig[]` | 可为空（依赖 discovery / 覆盖配置） |

`CustomModelConfig`：`id`、`name`（默认 `id`）、`reasoning`（默认 `true`）、`input`（`text|image|audio|video`，默认 `["text","image"]`）、`contextWindow`（默认 `128000`）、`maxTokens`（默认 `16384`）、`cost`、`compat`、`imageCountBudget`、`kind`、`extra`（其余原生模型字段透传）。保存时校验模型 `id` 非空、不含空白字符且同一 provider 内不重复。

`settings:save` 在规范化前执行 `validateSettingsInput`：拒绝非法/重复 provider id、非法/重复模型 id、不支持的思考强度、非法或保留的环境变量名；通过后再用候选 `providers` 与候选 `env` 运行原生 `omp models --json` 校验（见 `electron/omp/models.ts`）。

### 5.3 `<agentDir>/models.yml`（生成文件）

由 `settings.json.providers` 渲染，每次保存设置/启动时重写；无 provider 时删除该文件。头注释标明由 OmpBuddy 生成、手改会被覆盖。YAML 字符串使用 JSON 双引号转义；结构：

```yaml
providers:
  "<provider.id>":
    type: "<type>"            # 可选
    baseUrl: "<baseUrl>"
    api: "openai-completions"
    apiKey: "DEEPSEEK_API_KEY" # 字面量 / 环境变量名 / !command
    auth: "none"               # apiKey | none | oauth（可选）
    headers: {"X-Title":"OmpBuddy"}
    discovery: {"type":"ollama"}   # 可选
    compat: {...}
    modelOverrides: {...}
    models:                    # 可省略（discovery / 覆盖型条目）
      - id: "<id>"
        name: "<name>"
        reasoning: true|false
        input: ["text","image"]
        contextWindow: 128000
        maxTokens: 16384
```

保存前主进程把候选 `providers` 渲染进临时 `PI_CODING_AGENT_DIR`，携带候选 `env` 运行原生 `omp models --json`，出现 `models.yml validation failed` 类告警时阻止保存；模型/环境变量变更前把上一份配置写入 `<profile>/last-good.json` 并备份到 `<profile>/backups/models/`（保留 10 份）。内核启动失败且错误指向 models.yml/provider 配置时，优先使用内存快照、否则使用 `last-good.json` 回滚（`config.yml` 错误不回滚 settings）；任一内核启动成功后清除 `last-good.json`。服务商启用/停用与 omp 设置一起在设置弹窗保存时先通过 `omp-settings:validate` 校验再提交到 `config.yml` 的 `disabledProviders`；默认模型通过单次 `model-role` 辅助动作调用 omp `setModelRole` 写入 `modelRoles.default`。模型测试连接使用草稿中的 `providers`、`env`、当前工作区与所选凭据模式。

### 5.4 `<profile>/session-status.json`

```json
{
  "version": 1,
  "sessions": {
    "<sessionId>": { "status": "working|completed|failed|pending|planning", "updatedAt": 0, "reason": "…" }
  }
}
```

启动加载时，残留的 `working` / `pending` / `planning` 会被改写为 `failed`、`reason: "interrupted"`。文件损坏或缺失时从空状态开始。

### 5.5 `<profile>/sessions-meta.json`

`Record<sessionId, SessionMetaEntry>`：

| 字段 | 说明 |
|---|---|
| `sessionId` | 主键（去空白的非空字符串） |
| `groupCwd` | 任务所属分组的工作区绝对路径；空字符串表示显式移出分组 |
| `worktree` | 可选：`{ path, branch, baseBranch, repoCwd, baseRef? }`，路径均 `path.resolve` |
| `createdAt` | 毫秒时间戳 |

兼容读取旧文件 `<profile>/session-worktrees.json`（仅当 `sessions-meta.json` 不存在或损坏时作为候选）。写入串行化（进程内队列）并原子替换。

### 5.6 日志

`<profile>/logs/kernel.log`：追加写入内核 stderr（stdout 走 RPC 协议不落盘）。

## 6. 内嵌 omp 内核配置

omp 配置位于 `<profile>/omp/agent`（绝不读写 `~/.omp`）。OmpBuddy 只对 vendored omp 做一处补丁：`vendor/oh-my-pi/packages/utils/src/dirs.ts` 的 `getBaseConfigRoot()` 支持绝对路径 `PI_CONFIG_ROOT`。

### 6.1 `models.yml`

见 5.3；通过 omp 自己的模型配置加载器读取。

### 6.2 `config.yml`

omp 原生配置文件，由 omp 设置注册表管理，覆盖 `omp config list/get/set/reset` 支持的全部键（设置弹窗「omp 设置」分组按外观/模型/交互/上下文/记忆/文件/终端/工具/任务/服务商/高级键展示）。

- 读写入口：设置弹窗 → omp 设置；OmpBuddy 通过 `settings-helper` 调用 omp 的注册表完成校验、规范化、重置与脱敏。
- 模型角色矩阵与 Advisor 开关：设置弹窗 → 模型与密钥，直接读写 `config.yml` 的 `modelRoles` 与 `advisor.enabled`（不新增 OmpBuddy 持久化字段；`default` 行仍走 `onSaveDefaultModel`）。
- 双向同步键：`tools.approvalMode` ↔ `settings.json.approvalMode`（保存设置/应用 omp 设置时同步，启动时补齐缺失或不一致的全局值；读取列表不写盘）。
- 保存前通过 `settings-helper` 的 `validate` 动作在内存中校验全部待提交键（不写盘、不返回完整快照），再统一写入。
- 行内展示 `effective` 与全局值差异，以及 project/env 覆盖提示。
- 修改后内核会重载/重启以生效（`tools.approvalMode` 等需要重启的变更由 OmpBuddy 重启内核；模型角色与 Advisor 由 config watcher 热重载）。

### 6.3 `mcp.json` 与连接器

```json
{
  "$schema": "…（可选）",
  "mcpServers": {
    "<name>": {
      "type": "stdio | http | sse",
      "command": "…", "args": ["…"], "cwd": "…", "env": { "KEY": "VALUE" },
      "url": "…", "headers": { "KEY": "VALUE" },
      "enabled": true
    }
  },
  "disabledServers": ["…"],
  "enabledServers": ["…"]
}
```

位于 `<agentDir>/mcp.json`。有效启用状态由 omp 规则计算：`disabledServers` 始终优先，`enabledServers` 可覆盖条目的 `enabled:false`。能力中心写入时：

- 名称校验与 omp 一致：`^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$`、≤100 字符；stdio 需 `command`，http/sse 需 `url`，不得同时设置 `command` 与 `url`。
- 启停同时维护条目 `enabled` 与 `disabledServers`/`enabledServers`，并保留文件中其他未知字段、其他 server 与 `$schema`。
- env/headers 明文保存；UI 列表仅展示 key，不展示值。
- 导入的连接器（裸 `mcp.json`、文件夹或 WorkBuddy 连接器插件包）默认 `enabled:false` 且不进入 `enabledServers`，需用户确认后启用；插件包相对 `command`/`cwd` 解析到 `<profile>/capability-packages/connector-<id>/`，`${PLUGIN_ROOT}`/`${PLUGIN_DATA}` 相应展开，`skills/` 安装到 `<agentDir>/skills/` 并记录归属。
- 连接器变更后重启内核；运行中任务结束后自动重启，或点击能力中心「重启内核生效」。
- 编辑连接器时仅覆盖表单拥有的字段（`type/command/args/cwd/env/url/headers/enabled`），条目上其他未知字段（如 `timeout`）原样保留；顶层未知字段同样保留。
- 探活：`mcp-test` 通过独立 Bun 辅助进程按当前配置连接并列出工具（45 秒超时），返回结构化成功/失败/是否需要认证；不等于内核实时连接状态。stdio 连接器首次测试前在 UI 展示将启动的命令/参数/工作目录/环境变量 key 并要求确认；配置变化后需重新确认。

### 6.4 `agents/*.md`、`skills/` 与专家包

- `<agentDir>/agents/*.md`：omp 子代理/专家定义（frontmatter `name`/`description` 等，omp 完整 schema）。能力中心只展示由 omp 实际发现到的条目；来源为 bundled/project/外部目录的条目标注只读，仅允许启停。
- `<agentDir>/skills/<slug>/SKILL.md`：技能目录，由 omp 原生 provider 加载；frontmatter 至少包含 `name`、`description`，保存/导入前由 Bun 辅助进程调用 omp 解析器校验。
- 专家导入支持：单 `.md` 文件、包含 `.codebuddy-plugin/plugin.json`（或 `plugin.json`）的文件夹/ZIP、或仅含一个 `.md` 的文件夹/ZIP。`members` 专家团与多 agent 包会被明确拒绝（`UNSUPPORTED:`）。
- 专家包原始副本保存到 `<agentDir>/experts/<id>/`；agent 定义物化到 `<agentDir>/agents/<name>.md`，正文里引用包内实际存在的相对路径（如 `assets/guide.md`）会被改写为安装目录绝对路径（`${OMP_PLUGIN_ROOT}`/`${CLAUDE_PLUGIN_ROOT}`/`${PLUGIN_ROOT}`/`${PLUGIN_DATA}` 一并展开）；随包 `skills/` 安装到 `<agentDir>/skills/` 并记入 `capabilities.json` 的 `ownedSkills`。删除专家会清理物化文件、专家包与未被其他专家/连接器引用的 owned 技能。
- 开关：技能停用写 `disabledExtensions` 追加 `skill:<name>`（同时从 `enabledExtensions` 清理）；技能「仅手动调用」写 `skills.manualSkills`；专家停用写 `task.disabledAgents`。均通过 omp 设置辅助进程读写 `<agentDir>/config.yml`，内核 Settings watcher 会重载配置，会话通过 `/reload` 刷新技能/代理列表。
- 能力中心通过 `fs.watch` 监听 `skills/`、`agents/`、`experts/`、`mcp.json` 与 `capabilities.json`（300ms 防抖）推送 `pibuddy:capabilities:changed`，外部改动后列表自动刷新。
- 所有目录型安装/删除走 `<agentDir>/.pibuddy-tmp/` 事务：先在同卷 staging 中校验，再备份目标、rename 提交，失败逆序回滚；每次 rename 前把目标/备份映射追加写入事务内 `journal.json`，提交后写 `committed` 标记，启动时 `recoverCapabilityTransactions` 回滚无标记事务（删除半成品并恢复备份）并清理已提交目录。专家包目录 id 被其他专家占用时拒绝覆盖，确认覆盖同一 id 且 agent 改名时迁移并删除旧专家/旧 owned 技能；连接器插件覆盖会清理新包已移除的 owned 技能与旧插件包。ZIP 导入限制 2000 条目 / 单文件 20 MiB / 总量 100 MiB，拒绝 `..`、绝对路径、盘符、符号链接与加密条目，文案依赖直接声明 `yauzl`。

### 6.5 `<profile>/capabilities.json`

```json
{
  "version": 1,
  "skills": { "<name>": { "source": "imported|local|expert:<id>|connector:<id>", "installedAt": 0, "updatedAt": 0 } },
  "experts": {
    "<agentName>": {
      "id": "<package dir>", "packageDir": "<id>", "agentFile": "agents/x.md",
      "displayName": "…", "profession": "…", "quickPrompts": ["…"], "defaultInitPrompt": "…",
      "avatar": "…", "version": "…", "source": "local|imported", "installedAt": 0,
      "ownedSkills": ["…"]
    }
  },
  "connectors": {
    "<serverName>": { "description": "…", "source": "custom|imported|plugin", "ownedSkills": ["…"], "authNote": "…" }
  }
}
```

仅用于展示与归属记录，不是开关状态真源（开关在 `config.yml` / `mcp.json`）。文件损坏时列表仍可从磁盘恢复，变更写入使用事务/原子替换。

### 6.6 `sessions/**/*.jsonl`

omp 会话文件，位于 `<agentDir>/sessions` 深度 ≤3。OmpBuddy 扫描时：

- 只解析头部 64 KiB 和尾部 64 KiB 判断标题/时间/工作区；空会话隐藏；
- 重命名直接改写标题行：首行标题槽固定 256 字节（空格补齐），同时更新 `session`/`title` 行的 `title` 字段，保持行长度不变，临时文件原子替换；
- 仅允许操作 `<agentDir>/sessions` 之内的文件。

## 7. 工作区与 Worktree 配置

| 项 | 规则 |
|---|---|
| 默认工作区 | `PB_DEFAULT_CWD`（未打包且为绝对路径）否则 `<workspaceRoot>` |
| 新建分组 | 在 `<workspaceRoot>/<name>` 创建目录并加入 `workspaces`；名称不能含 `\ / : * ? " < > |`、不能超过 255 字符、不能为 `.`/`..` 或 Windows 保留设备名（`con`/`prn`/`aux`/`nul`/`com1-9`/`lpt1-9`）；结果必须位于 `<workspaceRoot>` 内；Windows 下按大小写不敏感判重并复用已登记路径 |
| 工作区路径 | 保存与加载时去空白、仅保留绝对路径；Windows 下 `defaultWorkspace`/`workspaceNames`/`groupOrder`/`pinnedItems` 与 `workspaces` 按大小写不敏感匹配 |
| Worktree 根 | Windows：`%LOCALAPPDATA%\<profile>\worktrees`（`LOCALAPPDATA` 缺失/非绝对时回退 `<profile>/worktrees`）；macOS/Linux：`<userData>/worktrees` |
| Worktree 路径 | `<worktreeRoot>/<repo 目录名>/<base 分支 slug>-<8 位随机 hex>` |
| 任务分支前缀 | `workbuddy/`；任务分支名 `workbuddy/<slug>-<uid>`；禁止以任务分支作为基础分支；只能通过 OmpBuddy 清理任务分支 |
| 基础分支 | 必须为 `HEAD`、`refs/heads/*` 或 `refs/remotes/*` 且可解析为 commit |
| 批量清理 | 仅清理根目录内、`workbuddy/` 分支、非使用中、无未提交、无未推送、未锁定、目录存在且满足天数条件的 Worktree；按 Worktree 目录修改时间计算天数 |

## 8. 构建配置

### 8.1 变体产物布局

```text
out/debug/{package.json, variant.json, electron/*.js(+.map), renderer/…}   # sourcemap、未压缩渲染层
out/prod/{package.json, variant.json, electron/*.js, renderer/…}          # 压缩渲染层
release/OmpBuddy-<platform>-<arch>/                                         # 宿主平台 prod 打包（win32/darwin/linux）
```

变体 `package.json`：`{ name: "ompbuddy", productName: "OmpBuddy", version, description, main: "electron/main.js" }`；`variant.json`：`{"variant":"<variant>"}`。

### 8.2 npm scripts

| 命令 | 行为 |
|---|---|
| `npm run dev` | 编译 `out/debug/electron` → Vite dev server（端口 5273）→ `electron out/debug`，注入 `PB_DEV_URL` + `PB_DEV=1` |
| `npm run build:debug` / `build:prod` | `scripts/build.mjs <variant>`：tsc（debug 带 `--sourceMap`）+ Vite build（`PB_BUILD_VARIANT`） |
| `npm run build` | 等价 `build:prod` |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` + `tsc -p tsconfig.electron.json --noEmit` |
| `npm run start` | `electron out/debug`（变体取自 `out/debug/variant.json`） |
| `npm run start:prod` | 运行 `out/prod`；**要求 `PB_HOME` 为绝对路径**，否则拒绝启动 |
| `npm test` | 编译 debug electron → `node --test tests/*.test.cjs` |
| `npm run package` | `build:prod` → `@electron/packager` 按宿主平台/架构打包 `out/prod` → 复制当前平台 Bun、原生 addon 与 vendored omp → `release/`（macOS 附加临时签名） |
| `npm run vendor:install` | 缺失时按当前平台从 npm 下载 Bun 运行时与 `pi_natives` 原生 addon，再用内嵌 Bun 执行 `install --frozen-lockfile` 安装 `vendor/oh-my-pi/node_modules` |

### 8.3 Vite（`vite.config.mts`）

- `base: "./"`，`root: "."`；dev server：`port: 5273`、`strictPort: true`；
- `build.target: "chrome138"`；产物 `out/<variant>/renderer`，`emptyOutDir: true`；
- debug：`sourcemap: true`、`minify: false`；prod：`sourcemap: false`、`minify: "esbuild"`；
- 构建时注入 CSP `<meta>`（`apply: "build"`）：
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:`

### 8.4 TypeScript

- `tsconfig.json`：渲染层（React JSX、ESM、bundler resolution、strict）。
- `tsconfig.electron.json`：Electron 主进程（CommonJS、`moduleResolution: Node`、`rootDir: electron`、无固定 `outDir`，由构建脚本传入 `out/<variant>/electron`、strict、类型 `node`）。

### 8.5 打包（`scripts/package.mjs`）

| 项 | 值 |
|---|---|
| 源目录 | `out/prod`（缺失 `electron/main.js` 或 `renderer/index.html` 时拒绝打包） |
| 输出 | `release/OmpBuddy-<platform>-<arch>/`；Windows 为 `OmpBuddy.exe`，macOS 为 `OmpBuddy.app`，Linux 为 `OmpBuddy` |
| 元数据 | `name: OmpBuddy`、`executableName: OmpBuddy`、`appBundleId: com.ompbuddy.app`；Windows 附加 `ProductName`/`FileDescription`/`CompanyName`/`InternalName` |
| 图标 | Windows `brand/icon.ico`、macOS `brand/icon.icns` 嵌入应用包；Linux 与 Windows 运行时通过 `extraResource` 提供 `icon-512.png` / `icon.ico`，`BrowserWindow.icon` 在开发态直接读取 `brand/` |
| 平台/架构 | 宿主平台/架构（`win32`/`darwin`/`linux` × `x64`/`arm64`），`asar: false`，`prune: false`，`overwrite: true` |
| Electron 版本 | 读取根 `package.json` 的 `devDependencies.electron`（当前 `37.10.3`） |
| Fuses | `RunAsNode=false`、`EnableNodeOptionsEnvironmentVariable=false`、`EnableNodeCliInspectArguments=false` |
| 随包资源 | `resources/bun(.exe)` + `resources/pi_natives.<platform>-<arch>.node` + 运行时依赖（node-pty、koffi、node-screenshots 及平台包、yauzl）+ 平台图标（Windows `icon.ico`、Linux `icon-512.png`）；`vendor/oh-my-pi` → `resources/oh-my-pi`（解引用复制，跳过 `tests`/`test`/`__tests__`/`site`/`bench`/`.github`/`docs`/`.git` 与 `pi_natives.*.node`）；macOS 资源位于 `OmpBuddy.app/Contents/Resources` |

打包态资源定位：内核 `resources/bun(.exe)` + `resources/oh-my-pi/packages/coding-agent/src/cli.ts`（原生 addon 与 Bun 同目录，供 omp loader 的 execDir 候选加载）；渲染层 `resources/app/renderer/index.html`（导航白名单只允许该文件及 hash/query 变体）。

### 8.6 仓库级环境前提（`scripts/vendor.mjs` 与 `.gitattributes`）

- Node.js `>= 22.12.0`（`package.json.engines`）。
- Git LFS 跟踪：`vendor/runtime/bun/bun.exe`（Bun 1.5.0）、`vendor/oh-my-pi/packages/natives/native/pi_natives.win32-x64.node`；非 Windows 或缺失/仍为 LFS 指针时由 `npm run vendor:install` 通过 `npm pack @oven/bun-*` / `@oh-my-pi/pi-natives-<platform>-<arch>` 下载：Windows 的 Bun 写入 `vendor/runtime/bun/downloads/<platform>-<arch>/`（不覆盖 LFS 跟踪文件），其余写入 `vendor/runtime/bun/`；下载先写临时文件再原子重命名。
- `vendor/oh-my-pi/node_modules` 必须存在（`npm run vendor:install`）。
- `.gitignore`：`node_modules/`、`out/`、`.tmp/`、`release/`、`*.log`、`vendor/runtime/bun/bun`、`vendor/runtime/bun/pi_natives.*.node`、`vendor/runtime/bun/downloads/`。
- CI（`.github/workflows/ci.yml`）：PR/push 跑 Linux + Windows（typecheck/test/package）；macOS 仅在 `v*` tag 或手动 `workflow_dispatch` 时运行；产物先打成 `tar.gz` 再上传以保留 Unix 权限与 symlink。
- 已知版本：Electron `37.10.3`、TypeScript `5.7.x`、Vite `6.x`、内嵌 omp `19.8.16`。

## 9. 安全与运行时常量

| 项 | 配置 |
|---|---|
| 窗口 | `contextIsolation: true`、`nodeIntegration: false`、`sandbox: true`、`preload: electron/preload.js`、自定义标题栏（`titleBarStyle: "hidden"`；Windows/Linux 使用高度 30 的 titleBarOverlay，macOS 使用系统交通灯并保留 role 菜单以支持 Cmd+C/V/Q/W） |
| 导航限制 | 阻止 `will-navigate`/`will-redirect` 到非白名单 URL；`setWindowOpenHandler` 一律 `deny`；dev 仅允许 dev server origin |
| 打开路径 | `openPath` 仅允许目录及安全扩展名：`.html .htm .txt .md .json .log .png .jpg .jpeg .gif .webp .pdf` |
| 外链 | `openExternal` 仅允许 `http(s)://` |
| 单实例 | `app.requestSingleInstanceLock()` 在 `setPath("userData")`/`setPath("sessionData")` 之后调用；debug 与 prod profile 各自独立，可同时运行 |
| 诊断阈值 | 内存：使用率 ≥90% warn、≥98% fail；磁盘剩余：<5 GiB warn、<1 GiB fail；数据目录 >5 GiB warn |

## 10. 修改入口与优先级

1. **目录解析优先级**：未打包且 `PB_HOME` 为绝对路径 → `PB_HOME` 根；否则 `appData/<profile>` + `localAppData/<profile>/worktrees` + `homeDir/<profile>/workspaces`。`LOCALAPPDATA` 不可用时 worktree 回退 `<profile>/worktrees`。
2. **默认工作区优先级**：未打包且 `PB_DEFAULT_CWD` 为绝对路径 → 该路径；否则 `<workspaceRoot>`；启动时 `settings.json` 校验后最终以 `settings.defaultWorkspace` 为准。
3. **内核环境优先级**：宿主进程环境（已剥离 `PB_*`/`PI_*`/`OMP_*`）→ `settings.json.env`（已剥离 `PB_*` 与保留键）→ 强制隔离变量。
4. **界面入口**：侧栏 → 能力中心（技能 / 专家 / 连接器管理、导入、新建/编辑、探活、目录与内核同步）；设置 → 数据与目录（查看运行变体/profile、配置文件、`PI_CONFIG_ROOT`、`PI_CODING_AGENT_DIR`、userData、Worktree 目录、默认工作区根）；设置 → 模型与密钥（providers、env）；设置 → 权限（approvalMode）；设置 → omp 设置（config.yml 全部键）。
5. **重置**：退出应用后删除对应 `<profile>` 目录即可重置该变体（不影响另一个变体与 host omp）；删除 `out/` 重新构建产物。
