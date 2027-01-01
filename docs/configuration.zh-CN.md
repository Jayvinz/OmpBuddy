# OmpBuddy 配置参考

[← 返回 README](../README.zh-CN.md)

<p><a href="configuration.md">English</a> · <strong>简体中文</strong> · <a href="configuration.zh-TW.md">繁體中文</a> · <a href="configuration.ja.md">日本語</a> · <a href="configuration.ko.md">한국어</a> · <a href="configuration.ru.md">Русский</a> · <a href="configuration.ar.md">العربية</a></p>

英文版是本文档的默认及权威版本。各翻译版本可能滞后于英文版。

本文档列出 OmpBuddy 使用的所有配置面：目录布局、环境变量、配置文件架构、内嵌 omp 内核配置、工作区/工作树规则，以及构建/打包配置。`electron/paths.ts` 是路径解析的事实来源。

## 1. 三个隔离领域

| 领域 | 根目录 | 说明 |
| --- | --- | --- |
| 宿主 omp | `%USERPROFILE%\.omp`（`~/.omp`） | 从不读写；内核进程通过 `PI_CONFIG_ROOT` 隔离 |
| OmpBuddy 调试版 | `%APPDATA%\OmpBuddy-debug` + `%LOCALAPPDATA%\OmpBuddy-debug\worktrees` | `npm run dev`、`out/debug`、`npm start` |
| OmpBuddy 生产版 | `%APPDATA%\OmpBuddy` + `%LOCALAPPDATA%\OmpBuddy\worktrees` | `out/prod` 及打包构建；打包模式始终为生产版 |

变体解析（`resolveVariant`）：

1. `app.isPackaged === true` → `prod`；
2. 否则读取 `<bundleDir>/variant.json`（`out/<variant>/variant.json`）；文件缺失或无效时会报错中止。

打包后的应用会忽略 `OB_HOME`、`OB_DEFAULT_CWD`、`OB_BUN`、`OB_OMP_CLI` 和 `OB_DEV_URL`，始终使用真正的生产档案。

## 2. 目录布局（各档案内部）

| 路径 | 归属 | 内容 |
| --- | --- | --- |
| `<profile>/settings.json` | OmpBuddy | 主配置，见第 5 节 |
| `<profile>/settings.json.bak` | OmpBuddy | 上一次成功保存的配置（读取失败时的尽力回退） |
| `<profile>/last-good.json` | OmpBuddy | 变更前最后一次可用模型/环境配置的快照；内核成功启动后清除，仅用于在重启之间回滚未经验证的保存 |
| `<profile>/settings.json.corrupt-*` | OmpBuddy | 保留无法解析的主文件，避免默认值静默覆盖它 |
| `<profile>/session-status.json` | OmpBuddy | 会话运行状态，见 5.4 节 |
| `<profile>/sessions-meta.json` | OmpBuddy | 会话分组与工作树元数据，见 5.5 节 |
| `<profile>/automations.json` | OmpBuddy | 自动化定义与运行历史（`{version:1, automations, runs}`；每个自动化最多 100 条运行记录，输出截断至 4000 字符）；损坏时重命名为 `.corrupt-<ts>` 并以空状态启动 |
| `<profile>/logs/kernel.log` | OmpBuddy | 仅追加的内核 stderr 日志 |
| `<profile>/omp/` | omp | `PI_CONFIG_ROOT` |
| `<profile>/omp/agent/` | omp | `PI_CODING_AGENT_DIR` |
| `<profile>/omp/agent/models.yml` | 由 OmpBuddy 生成 | 自定义模型提供商，见 6.1 节 |
| `<profile>/omp/agent/config.yml` | omp | omp 设置，见 6.2 节 |
| `<profile>/omp/agent/mcp.json` | 用户/omp | MCP 服务器（`mcpServers` 外加 `disabledServers`/`enabledServers` 覆盖项），见 6.3 节 |
| `<profile>/omp/agent/agents/*.md` | 用户/omp | 物化的子智能体/专家定义，见 6.4 节 |
| `<profile>/omp/agent/skills/` | 用户/omp | 技能目录，见 6.4 节 |
| `<profile>/omp/agent/experts/<id>/` | OmpBuddy | 规范专家包副本（`plugin.json`、智能体、素材、技能），见 6.4 节 |
| `<profile>/omp/agent/.ompbuddy-tmp/` | OmpBuddy | 能力安装事务目录：每次重命名前写入 `journal.json`，成功时写入 `committed` 标记后清理；启动时会依据日志回滚未完成的事务并清除残留 |
| `<profile>/capabilities.json` | OmpBuddy | 能力展示元数据（专家展示字段、`ownedSkills`、连接器描述/认证提示）；损坏时忽略并重新生成 |
| `<profile>/capability-assets/` | OmpBuddy | 专家头像（≤512 KiB，通过 IPC 以 data URL 返回） |
| `<profile>/capability-packages/` | OmpBuddy | 导入的连接器插件包副本（用于相对命令与 `${PLUGIN_ROOT}` 解析） |
| `<profile>/capability-data/<id>/` | OmpBuddy | 连接器 `${PLUGIN_DATA}` 数据目录 |
| `<profile>/omp/agent/sessions/**/*.jsonl` | omp | 会话记录（OmpBuddy 仅以只读方式扫描并重写标题） |
| `<profile>/{Cache,Local Storage,IndexedDB,...}` | Electron | 渲染进程存储；`userData` 与 `sessionData` 均指向 `<profile>` |
| `%LOCALAPPDATA%\<profile>\worktrees\` | OmpBuddy | Git 任务工作树（不与漫游设置同步） |
| `%USERPROFILE%\<profile>\workspaces\` | OmpBuddy | 默认工作区，也是新分组的根目录 |

生产版中 `<profile>` 为 `OmpBuddy`，调试版中为 `OmpBuddy-debug`。

旧位置：如果存在 `<profile>/worktrees`，它不会被自动迁移；旧会话仍可通过绝对路径打开，但不会被纳入新工作树根目录下的批量清理列表，诊断页面会报告一条警告。

默认工作区：`<workspaceRoot>`（生产版为 `~/OmpBuddy/workspaces`，调试版为 `~/OmpBuddy-debug/workspaces`）。当 `settings.json` 的 `defaultWorkspace` 等于受管的默认工作区时，该目录会在启动时创建；用户选择的工作区不会自动创建。

## 3. 环境变量

### 3.1 应用变量（仅未打包构建）

| 变量 | 默认值 | 描述 |
| --- | --- | --- |
| `OB_HOME` | — | 绝对路径。覆盖所有运行时目录：`<OB_HOME>` 成为 userData，其下包含 `omp/`、`logs/`、`worktrees/` 和 `workspaces/`。相对路径会被忽略并给出警告 |
| `OB_DEFAULT_CWD` | `<workspaceRoot>` | 绝对路径；覆盖默认工作区。相对路径会被忽略并给出警告 |
| `OB_BUN` | `<repo>/vendor/runtime/bun/bun.exe`（Windows 缺失时回退至 `vendor/runtime/bun/downloads/<platform>-<arch>/bun.exe`） | 为未打包构建覆盖 Bun 可执行文件 |
| `OB_OMP_CLI` | `<repo>/vendor/oh-my-pi/packages/coding-agent/src/cli.ts` | 为未打包构建覆盖 omp CLI 入口 |
| `OB_DEV_URL` | — | 开发服务器 URL；仅当 `OB_DEV=1` 且该 URL 使用 `http:` 与回环主机（`localhost`、`127.0.0.1` 或 `[::1]`）时生效 |
| `OB_DEV` | — | 由 `scripts/dev.mjs` 注入为 `1`；缺少它时 `OB_DEV_URL` 会被忽略 |

应用读取的系统环境：`APPDATA`（通过 `app.getPath("appData")`）、`LOCALAPPDATA`（工作树根目录；缺失或为相对路径时回退至 `<profile>/worktrees`）和 `USERPROFILE`（通过 `os.homedir()`）。`OB_*` 变量从不会传递给内核子进程。

### 3.2 构建脚本环境

| 变量 | 值 | 描述 |
| --- | --- | --- |
| `OB_BUILD_VARIANT` | `debug` / `prod` | 由 `scripts/build.mjs` 传给 Vite，用于选择 `out/<variant>/renderer`；与 Vite `mode` 解耦（始终采用生产语义） |
| `ELECTRON_GET_USE_PROXY` | 任意值 | 非应用设置；网络受限时用于 Electron 打包获取校验和（配合 `HTTPS_PROXY`） |

### 3.3 内核子进程环境（`buildKernelEnv`）

构建顺序：

1. 复制宿主进程环境，移除所有 `OB_*`、`PI_*`、`OMP_*`，以及 `ELECTRON_RUN_AS_NODE` 和 `NODE_OPTIONS`；
2. 设置 `NO_COLOR=1` 和 `FORCE_COLOR=0`；
3. 合并 `settings.json` 中的 `env` 字段（有效键：`^[A-Za-z_][A-Za-z0-9_]*$`；`OB_*` 与保留键会被丢弃；空值不会被保存；值按原样保留，不做裁剪）；
4. 强制设置隔离变量。

保留键（会从宿主环境中移除，保存 `settings.json` 时被拒绝，并最终为内核覆盖）：

| 键 | 值 |
| --- | --- |
| `PI_CONFIG_ROOT` | `<profile>/omp` |
| `PI_CODING_AGENT_DIR` | `<profile>/omp/agent` |
| `PI_NO_PTY` | `1` |
| `PI_CONFIG_DIR` | 取消设置（防止更改 omp 的默认配置目录名） |
| `PI_PROFILE` / `OMP_PROFILE` | 取消设置（防止 omp 切换到 `<PI_CONFIG_ROOT>/profiles/<name>`，从而破坏所假定的智能体目录） |
| `NODE_OPTIONS` / `ELECTRON_RUN_AS_NODE` | 取消设置（防止注入运行时选项） |

相同的环境规则适用于内核子进程和 omp 设置辅助程序（`settings-helper`）。

## 4. 内核启动参数（固定配置）

`bun <omp-cli> --mode rpc-ui [--model <defaultModel>] [--approval-mode <approvalMode>]`，工作目录为工作区的绝对路径，且 `windowsHide: true`。

- 协议：omp JSONL RPC v2（`rpc_chunk` 重组，上限由就绪帧中声明的 `maxReassembledFrameBytes` 决定，默认 64 MiB）。
- 超时：内核启动 90 秒；常规 RPC 请求 60 秒；IPC 请求 90 秒；`get_available_models` 120 秒；omp 设置辅助程序 60 秒。
- `--approval-mode` 取值：`yolo`（完全访问）、`write`（默认权限）、`always-ask`（写入和命令前询问）、`always-ask-cached`（记住批准结果）。缺失或无效值默认回退为 `write`。修改 `settings.json.approvalMode` 时也会写入 omp 的 `tools.approvalMode`，启动时会补全缺失或不一致的全局值；读取 omp 设置不产生写入副作用。
- 每个工作区一个内核进程；内核键在 win32 上归一化为小写路径。

## 5. OmpBuddy 配置文件

所有写入均为原子操作：写入唯一临时文件，`fsync`，然后重命名；失败时按需直接覆盖目标。`settings.json` 还会维护 `.bak`（尽力而为）。如果写入 `settings.json` 或 `models.yml` 失败，`settings.json` 会回滚并返回错误。如果主文件与 `.bak` 均损坏，主文件会保留为 `settings.json.corrupt-*`，使用默认值，设置页面显示 `appInfo.settingsRecoveryWarning`。

### 5.1 `<profile>/settings.json`

| 字段 | 类型 | 默认值/规则 |
| --- | --- | --- |
| `version` | `1` | 固定为 1 |
| `language` | `"zh-CN" \| "zh-TW" \| "en" \| "ja" \| "ko" \| "ru" \| "ar"` | 界面语言。无效值会被丢弃并使用系统区域设置；在此键存在之前创建的设置文件保留 `zh-CN` |
| `theme` | `string` | 取值之一：`light`、`dark`、`system`、`bamboo-mist`、`warm-paper`、`sea-salt`、`deep-sea`；无效值归一化为 `light` |
| `workspaces` | `string[]` | 仅限裁剪后的绝对路径；在 Windows 上大小写不敏感去重；为空时默认为默认工作区 |
| `workspaceNames` | `Record<string,string>` | 键为已注册工作区路径（解析后），值为非空且裁剪后的显示名称；无效条目会被丢弃 |
| `pinnedItems` | `{kind:"session"\|"group", id:string}[]` | 分组 id 会解析为绝对路径，且必须存在于 `workspaces` 中；按 `kind+id` 去重（分组 id 大小写不敏感） |
| `groupSortMode` | `"updatedAt" \| "manual"` | 除 `manual` 以外的任何值都变为 `updatedAt` |
| `groupOrder` | `string[]` | 仅保留已注册工作区；未列出的工作区按 `workspaces` 顺序追加 |
| `defaultWorkspace` | `string?` | 解析后的绝对路径；在 Windows 上大小写不敏感匹配；缺失或未注册时默认为 `workspaces[0]` |
| `defaultModel` | `string?` | 仅用于旧版兼容：启动时一次性迁移到 `<agentDir>/config.yml` 的 `modelRoles.default`，然后清除；内核不再从该字段接收 `--model` |
| `approvalMode` | `"yolo" \| "write" \| "always-ask" \| "always-ask-cached"` | 默认为 `write`；无效值回退为 `write`；作为 `--approval-mode` 传入 |
| `thinkingLevel` | `string?` | 接受的值：`off`、`minimal`、`low`、`medium`、`high`、`xhigh`、`max`、`persistent`、`inherit`；`auto` 视为未设置 |
| `providers` | `CustomProvider[]` | 见 5.2 节 |
| `env` | `Record<string,string>` | 自定义环境变量；保存时拒绝保留键（3.3 节）；注入内核时丢弃 `OB_*` |

### 5.2 `providers[]`（`CustomProvider`）

| 字段 | 类型 | 默认值/规则 |
| --- | --- | --- |
| `id` | `string` | 必填；保存时按 `^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$` 校验且大小写不敏感唯一；可与内置提供商 id 相同以覆盖其配置 |
| `name` | `string?` | 仅用于 OmpBuddy 展示标签；不写入 `models.yml` |
| `api` | `string?` | 定义模型或 `type` 时默认为 `openai-completions`；仅覆盖的条目省略 |
| `type` | `string?` | 原生提供商端点类型（服务引擎，例如 `ollama` 或 `lm-studio`） |
| `baseUrl` | `string?` | 定义 `models` 时必填；仅覆盖的条目可选 |
| `apiKey` | `string?` | 原生 `apiKey` 值：字面量、环境变量名（整串匹配，由 omp 在运行时解析）或 `!command` |
| `auth` | `"apiKey" \| "none" \| "oauth"`? | 原生 `auth`；`none` 要求无需密钥 |
| `headers` | `Record<string,string>`? | 原生 `headers` |
| `discovery` | `{type, timeoutMs?, injectV1?, advertisedReasoning?}`? | 原生 `discovery`（type 枚举遵循 omp 架构） |
| `modelOverrides` / `compat` / `extra` | `object?` | 透传的原生字段（`extra` 携带其他 ProviderConfig 字段） |
| `models` | `CustomModelConfig[]` | 可为空（依赖发现或覆盖配置） |

`CustomModelConfig`：`id`、`name`（默认为 `id`）、`reasoning`（默认 `true`）、`input`（`text|image|audio|video`，默认 `["text","image"]`）、`contextWindow`（默认 `128000`）、`maxTokens`（默认 `16384`）、`cost`、`compat`、`imageCountBudget`、`kind`、`extra`（透传的其他原生模型字段）。保存时，模型 `id` 必须非空、不含空白字符，并在提供商内唯一。

在归一化之前，`settings:save` 会运行 `validateSettingsInput`：拒绝无效/重复的提供商 id、无效/重复的模型 id、不支持的思考等级，以及无效或保留的环境变量名。候选的 `providers` 与 `env` 随后会由原生 `omp models --json` 校验（见 `electron/omp/models.ts`）。

### 5.3 `<agentDir>/models.yml`（生成文件）

由 `settings.json.providers` 渲染而来，在每次保存设置和启动时重写；没有提供商时删除。文件头部注释说明该文件由 OmpBuddy 生成，手动编辑会被覆盖。YAML 字符串使用 JSON 双引号转义。结构：

```yaml
providers:
  "<provider.id>":
    type: "<type>"            # optional
    baseUrl: "<baseUrl>"
    api: "openai-completions"
    apiKey: "DEEPSEEK_API_KEY" # literal / env var name / !command
    auth: "none"               # apiKey | none | oauth (optional)
    headers: {"X-Title":"OmpBuddy"}
    discovery: {"type":"ollama"}   # optional
    compat: {...}
    modelOverrides: {...}
    models:                    # optional (discovery / override entries)
      - id: "<id>"
        name: "<name>"
        reasoning: true|false
        input: ["text","image"]
        contextWindow: 128000
        maxTokens: 16384
```

保存前，主进程会将候选 `providers` 渲染到临时 `PI_CODING_AGENT_DIR`，使用候选 `env` 运行原生 `omp models --json`，并在出现诸如 `models.yml validation failed` 的警告时阻止保存。在进行模型/环境变更前，旧配置会写入 `<profile>/last-good.json`，并在 `<profile>/backups/models/` 下备份（保留 10 份）。如果内核启动失败且错误指向 models.yml/提供商配置，OmpBuddy 会先使用内存快照回滚，否则使用 `last-good.json`（`config.yml` 错误不会回滚设置）；内核成功启动后会清除 `last-good.json`。提供商启用/禁用状态与 omp 设置会先通过 `omp-settings:validate` 一并校验，再提交到 `config.yml` 的 `disabledProviders`；默认模型通过单个 `model-role` 辅助操作调用 omp `setModelRole` 写入 `modelRoles.default`。模型连接测试使用草稿 `providers`、`env`、当前工作区以及选定的凭据模式。

### 5.4 `<profile>/session-status.json`

```json
{
  "version": 1,
  "sessions": {
    "<sessionId>": { "status": "working|completed|failed|pending|planning", "updatedAt": 0, "reason": "…" }
  }
}
```

加载时，遗留的 `working` / `pending` / `planning` 状态会被改写为 `failed`，并附带 `reason: "interrupted"`。文件缺失或损坏时以空状态启动。

### 5.5 `<profile>/sessions-meta.json`

`Record<sessionId, SessionMetaEntry>`：

| 字段 | 描述 |
| --- | --- |
| `sessionId` | 主键（非空且裁剪后的字符串） |
| `groupCwd` | 任务所属工作区分组的绝对路径；空字符串表示显式从分组中移除 |
| `worktree` | 可选：`{ path, branch, baseBranch, repoCwd, baseRef? }`；所有路径均使用 `path.resolve` |
| `createdAt` | 毫秒时间戳 |

仅当 `sessions-meta.json` 缺失或损坏时，才会为兼容性读取旧文件 `<profile>/session-worktrees.json`。写入操作串行化（进程内队列）并原子替换。

### 5.6 日志

`<profile>/logs/kernel.log`：仅追加的内核 stderr（stdout 承载 RPC 协议，从不写入磁盘）。

## 6. 内嵌 omp 内核配置

omp 配置位于 `<profile>/omp/agent`（从不使用 `~/.omp`）。OmpBuddy 会修补一个内置的 omp 文件：`vendor/oh-my-pi/packages/utils/src/dirs.ts` 中的 `getBaseConfigRoot()` 遵循绝对路径的 `PI_CONFIG_ROOT`。

### 6.1 `models.yml`

见 5.3 节；通过 omp 自身的模型配置加载器加载。

### 6.2 `config.yml`

由 omp 的设置注册表管理的原生 omp 配置，覆盖 `omp config list/get/set/reset` 支持的所有键（对话框中的 omp 设置区域将它们分为外观/模型/交互/上下文/记忆/文件/终端/工具/任务/提供商/高级）。

- 读写入口：设置对话框 → omp 设置；OmpBuddy 使用 `settings-helper` 调用 omp 的注册表进行校验、归一化、重置和密钥脱敏。
- 模型角色矩阵与顾问开关：设置对话框 → 模型与密钥直接读写 `config.yml` 的 `modelRoles` 和 `advisor.enabled`（不新增 OmpBuddy 持久化字段；`default` 行仍然经过 `onSaveDefaultModel`）。
- 双向同步键：`tools.approvalMode` ↔ `settings.json.approvalMode`（在保存设置/应用 omp 设置时同步，启动时在缺失或不一致时修复；读取列表不会写入磁盘）。
- 保存前，`settings-helper` 的 `validate` 动作会在内存中校验所有待处理的键（不写入，也不返回完整快照），随后原子地批量写入。
- 行中会显示 `effective` 与全局值之间的差异，以及项目/环境覆盖提示。
- 更改会导致内核按需重新加载/重启（`tools.approvalMode` 及类似需要重启的键由 OmpBuddy 重启；模型角色和顾问通过配置监视器重新加载）。

### 6.3 `mcp.json` 与连接器

```json
{
  "$schema": "… (optional)",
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

位于 `<agentDir>/mcp.json`。实际启用规则遵循 omp：`disabledServers` 始终优先；`enabledServers` 可以覆盖条目的 `enabled:false`。当能力中心写入该文件时：

- 名称校验与 omp 一致：`^[a-zA-Z0-9_.:-]+(?: [a-zA-Z0-9_.:-]+)*$`，≤100 个字符；stdio 需要 `command`，http/sse 需要 `url`，且 `command` 与 `url` 不能同时设置。
- 启用/禁用会同时更新条目的 `enabled` 字段和 `disabledServers`/`enabledServers`，并保留未知字段、其他服务器和 `$schema`。
- `env`/`headers` 以明文存储；界面只列出键，从不显示值。
- 导入的连接器（普通 `mcp.json`、文件夹或 WorkBuddy 连接器插件包）以 `enabled:false` 启动且不会加入 `enabledServers`；用户必须确认启用。插件包的相对 `command`/`cwd` 会解析到 `<profile>/capability-packages/connector-<id>/`，`${PLUGIN_ROOT}`/`${PLUGIN_DATA}` 也相应展开，`skills/` 会安装到 `<agentDir>/skills/` 并记录归属。
- 连接器变更会重启内核；如果有任务正在运行，则在任务结束后重启，或者用户可以在能力中心点击“重启内核以应用”。
- 编辑连接器时仅覆盖表单拥有的字段（`type/command/args/cwd/env/url/headers/enabled`）；条目上的其他未知字段（例如 `timeout`）以及顶层未知字段会被保留。
- 健康检查：`mcp-test` 使用独立的 Bun 辅助进程，以当前配置连接并列出工具（45 秒超时），返回结构化的成功/失败/需要认证结果。它不反映实时内核状态。首次 stdio 测试前，界面会显示确切的命令/参数/工作目录/环境变量键名并要求确认；配置变更后需要再次确认。

### 6.4 `agents/*.md`、`skills/` 与专家包

- `<agentDir>/agents/*.md`：omp 子智能体/专家定义（frontmatter `name`/`description`，完整 omp 架构）。能力中心仅显示 omp 实际发现的条目；来自内置/项目/外部目录的条目标记为只读，只能启用或禁用。
- `<agentDir>/skills/<slug>/SKILL.md`：由 omp 原生提供者加载的技能目录；frontmatter 至少须包含 `name` 和 `description`，Bun 辅助进程会在保存或导入前用 omp 的解析器进行校验。
- 专家导入支持：单个 `.md` 文件、包含 `.codebuddy-plugin/plugin.json`（或 `plugin.json`）的文件夹/ZIP，或恰好包含一个 `.md` 文件的文件夹/ZIP。`members` 专家团队和多智能体包会被以 `UNSUPPORTED:` 拒绝。
- 规范的专家包副本存储在 `<agentDir>/experts/<id>/`；智能体定义物化到 `<agentDir>/agents/<name>.md`，其正文中存在且位于包内的相对路径（如 `assets/guide.md`）会被改写为绝对安装路径（`${OMP_PLUGIN_ROOT}`/`${CLAUDE_PLUGIN_ROOT}`/`${PLUGIN_ROOT}`/`${PLUGIN_DATA}` 也会展开）；包内 `skills/` 会安装到 `<agentDir>/skills/` 并记录在 `capabilities.json` 的 `ownedSkills` 中。删除专家会移除物化文件、包副本，以及未被其他专家/连接器引用的归属技能。
- 开关：禁用技能会向 `disabledExtensions` 追加 `skill:<name>`（并从 `enabledExtensions` 中移除）；“仅手动调用”写入 `skills.manualSkills`；禁用专家写入 `task.disabledAgents`。这些均通过 omp 设置辅助程序读写 `<agentDir>/config.yml`；内核设置监视器会重新加载配置，会话则通过 `/reload` 刷新技能/智能体。
- 能力中心对 `skills/`、`agents/`、`experts/`、`mcp.json` 和 `capabilities.json` 使用 `fs.watch`（300 毫秒防抖），在外部变更后推送 `ompbuddy:capabilities:changed` 并刷新列表。
- 所有目录安装/移除均通过 `<agentDir>/.ompbuddy-tmp/` 中的事务进行：在同卷暂存区校验，备份目标，重命名提交，失败时按相反顺序回滚；每次重命名都会将目标/备份映射追加到事务的 `journal.json`，成功时写入 `committed` 标记，启动时 `recoverCapabilityTransactions` 会回滚未标记的事务（删除部分输出并恢复备份）并清除已提交的残留。由其他专家拥有的专家包目录 id 永不会被覆盖；对相同 id 且智能体重命名的情况确认覆盖后，会迁移并删除旧专家/归属技能；连接器插件覆盖会移除新包与旧插件包中已丢弃的归属技能。ZIP 导入限制为 2000 个条目 / 单文件 20 MiB / 总计 100 MiB，并拒绝 `..`、绝对路径、盘符、符号链接和加密条目；ZIP 依赖声明为 `yauzl`。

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

仅是展示与归属元数据；它不是启用状态的事实来源（后者位于 `config.yml` / `mcp.json`）。如果损坏，列表仍可从磁盘恢复；更改通过事务/原子替换保存。

### 6.6 `sessions/**/*.jsonl`

`<agentDir>/sessions` 下的 omp 会话文件，深度 ≤3。扫描时，OmpBuddy：

- 仅解析前 64 KiB 和后 64 KiB 以确定标题/时间/工作区；空会话会被隐藏；
- 通过重写标题行来重命名：首行标题槽固定为 256 字节（以空格填充），`session`/`title` 行中的 `title` 字段也会更新，同时保持行长度不变；通过临时文件原子替换；
- 仅操作 `<agentDir>/sessions` 下的文件。

## 7. 工作区与工作树配置

| 项目 | 规则 |
| --- | --- |
| 默认工作区 | `OB_DEFAULT_CWD`（未打包且为绝对路径时）否则为 `<workspaceRoot>` |
| 新建分组 | 创建 `<workspaceRoot>/<name>` 并将其加入 `workspaces`；名称不能包含 `\ / : * ? " < > |`、不得超过 255 个字符、不能为 `.`/`..`，也不能使用 Windows 保留设备名（`con`/`prn`/`aux`/`nul`/`com1-9`/`lpt1-9`）；结果必须保持在 `<workspaceRoot>` 内；在 Windows 上以大小写不敏感方式检测重复，并复用已注册的现有路径 |
| 工作区路径 | 保存和加载时均裁剪且仅接受绝对路径；在 Windows 上 `defaultWorkspace`/`workspaceNames`/`groupOrder`/`pinnedItems` 和 `workspaces` 以大小写不敏感方式匹配 |
| 工作树根目录 | Windows：`%LOCALAPPDATA%\<profile>\worktrees`（`LOCALAPPDATA` 缺失/非绝对时回退至 `<profile>/worktrees`）；macOS/Linux：`<userData>/worktrees` |
| 工作树路径 | `<worktreeRoot>/<repo dir name>/<base branch slug>-<8 random hex>` |
| 任务分支前缀 | `workbuddy/`；任务分支名为 `workbuddy/<slug>-<uid>`；任务分支不能作为基础分支；仅 OmpBuddy 清理任务分支 |
| 基础分支 | 必须是 `HEAD`、`refs/heads/*` 或 `refs/remotes/*`，并能解析到某个提交 |
| 批量清理 | 仅清理位于根目录内、处于 `workbuddy/` 分支、未被使用、无未提交更改、无未推送提交、未锁定、目录存在且满足时长要求的工作树；时长根据工作树目录的修改时间计算 |

## 8. 构建配置

### 8.1 变体产物布局

```text
out/debug/{package.json, variant.json, electron/*.js(+.map), renderer/…}   # source maps, unminified renderer
out/prod/{package.json, variant.json, electron/*.js, renderer/…}          # minified renderer
release/OmpBuddy-<platform>-<arch>/                                         # host-platform prod package (win32/darwin/linux)
```

变体 `package.json`：`{ name: "ompbuddy", productName: "OmpBuddy", version, description, main: "electron/main.js" }`；`variant.json`：`{"variant":"<variant>"}`。

### 8.2 npm 脚本

| 命令 | 行为 |
| --- | --- |
| `npm run dev` | 编译 `out/debug/electron` → Vite 开发服务器（端口 5273）→ `electron out/debug`，注入 `OB_DEV_URL` + `OB_DEV=1` |
| `npm run build:debug` / `build:prod` | `scripts/build.mjs <variant>`：tsc（调试版带 `--sourceMap`）+ Vite 构建（`OB_BUILD_VARIANT`） |
| `npm run build` | 与 `build:prod` 相同 |
| `npm run typecheck` | `tsc -p tsconfig.json --noEmit` + `tsc -p tsconfig.electron.json --noEmit` |
| `npm run start` | `electron out/debug`（从 `out/debug/variant.json` 读取变体） |
| `npm run start:prod` | 运行 `out/prod`；**要求 `OB_HOME` 为绝对路径**，否则拒绝启动 |
| `npm test` | 编译调试版 electron → `node --test tests/*.test.cjs` |
| `npm run package` | `build:prod` → `@electron/packager` 为宿主平台/架构打包 `out/prod` → 复制宿主 Bun、原生插件和内置 omp → `release/`（macOS 添加临时签名） |
| `npm run vendor:install` | 缺少时从 npm 下载宿主 Bun 运行时和 `pi_natives` 原生插件，然后使用内嵌 Bun 运行 `install --frozen-lockfile` 安装 `vendor/oh-my-pi/node_modules` |

### 8.3 Vite（`vite.config.mts`）

- `base: "./"`，`root: "."`；开发服务器：`port: 5273`，`strictPort: true`；
- `build.target: "chrome138"`；输出 `out/<variant>/renderer`，`emptyOutDir: true`；
- 调试版：`sourcemap: true`，`minify: false`；生产版：`sourcemap: false`，`minify: "esbuild"`；
- 构建时注入 CSP `<meta>`（`apply: "build"`）：
  `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:`

### 8.4 TypeScript

- `tsconfig.json`：渲染进程（React JSX、ESM、bundler 解析、strict）。
- `tsconfig.electron.json`：Electron 主进程（CommonJS、`moduleResolution: Node`、`rootDir: electron`、无固定 `outDir` —— 由构建脚本传入 `out/<variant>/electron`、strict、`node` 类型）。

### 8.5 打包（`scripts/package.mjs`）

| 项目 | 值 |
| --- | --- |
| 源目录 | `out/prod`（缺少 `electron/main.js` 或 `renderer/index.html` 时拒绝） |
| 输出 | `release/OmpBuddy-<platform>-<arch>/`；Windows `OmpBuddy.exe`，macOS `OmpBuddy.app`，Linux `OmpBuddy` |
| 元数据 | `name: OmpBuddy`，`executableName: OmpBuddy`，`appBundleId: com.ompbuddy.app`；Windows 还会设置 `ProductName`/`FileDescription`/`CompanyName`/`InternalName` |
| 图标 | Windows `brand/icon.ico` 和 macOS `brand/icon.icns` 嵌入应用；Linux 和 Windows 在运行时通过 `extraResource` 暴露 `icon-512.png` / `icon.ico`；`BrowserWindow.icon` 在开发时直接读取 `brand/` |
| 平台/架构 | 宿主平台/架构（`win32`/`darwin`/`linux` × `x64`/`arm64`），`asar: false`，`prune: false`，`overwrite: true` |
| Electron 版本 | 从根 `package.json` 的 `devDependencies.electron` 读取（当前为 `37.10.3`） |
| Fuses | `RunAsNode=false`，`EnableNodeOptionsEnvironmentVariable=false`，`EnableNodeCliInspectArguments=false` |
| 捆绑资源 | `resources/bun(.exe)` + `resources/pi_natives.<platform>-<arch>.node` + 运行时依赖（node-pty、koffi、node-screenshots 及平台包、yauzl）+ 平台图标（Windows `icon.ico`，Linux `icon-512.png`）；`vendor/oh-my-pi` → `resources/oh-my-pi`（解引用复制，跳过 `tests`/`test`/`__tests__`/`site`/`bench`/`.github`/`docs`/`.git` 和 `pi_natives.*.node`）；macOS 资源位于 `OmpBuddy.app/Contents/Resources` 下 |

打包后的素材位置：内核使用 `resources/bun(.exe)` + `resources/oh-my-pi/packages/coding-agent/src/cli.ts`（原生插件与 Bun 放在一起，以便 omp 的加载器通过其 execDir 候选找到它）；渲染进程为 `resources/app/renderer/index.html`（导航白名单仅允许该文件及其 hash/query 变体）。

### 8.6 仓库级前置条件（`scripts/vendor.mjs` 和 `.gitattributes`）

- Node.js `>= 22.12.0`（`package.json.engines`）。
- Git LFS 跟踪 `vendor/runtime/bun/bun.exe`（Bun 1.5.0）和 `vendor/oh-my-pi/packages/natives/native/pi_natives.win32-x64.node`；在非 Windows 上或文件缺失/仍为 LFS 指针时，`npm run vendor:install` 会通过 `npm pack @oven/bun-*` / `@oh-my-pi/pi-natives-<platform>-<arch>` 从 npm 下载它们：Windows 将 Bun 写入 `vendor/runtime/bun/downloads/<platform>-<arch>/`（不覆盖 LFS 跟踪的文件），其他平台写入 `vendor/runtime/bun/`；下载内容先写入临时文件再原子重命名。
- `vendor/oh-my-pi/node_modules` 必须存在（`npm run vendor:install`）。
- `.gitignore`：`node_modules/`、`out/`、`.tmp/`、`release/`、`*.log`、`vendor/runtime/bun/bun`、`vendor/runtime/bun/pi_natives.*.node`、`vendor/runtime/bun/downloads/`。
- CI（`.github/workflows/ci.yml`）：PR/push 在 Linux + Windows 上运行（typecheck/test/package）；macOS 仅在 `v*` 标签或手动 `workflow_dispatch` 时运行；产物在上传前归档为 `tar.gz`，以保留 Unix 权限和符号链接。
- 已知版本：Electron `37.10.3`、TypeScript `5.7.x`、Vite `6.x`、内置 omp `19.8.16`。

## 9. 安全与运行时常量

| 项目 | 配置 |
| --- | --- |
| 窗口 | `contextIsolation: true`，`nodeIntegration: false`，`sandbox: true`，`preload: electron/preload.js`，自定义标题栏（`titleBarStyle: "hidden"`；Windows/Linux 使用 30 px 的 `titleBarOverlay`，macOS 使用系统交通灯按钮，并为 Cmd+C/V/Q/W 提供角色菜单） |
| 导航 | 阻止对非白名单 URL 的 `will-navigate`/`will-redirect`；`setWindowOpenHandler` 始终拒绝；开发模式仅允许开发服务器源 |
| 打开路径 | `openPath` 仅允许目录和安全扩展名：`.html .htm .txt .md .json .log .png .jpg .jpeg .gif .webp .pdf` |
| 外部链接 | `openExternal` 仅允许 `http(s)://` |
| 单实例 | `app.requestSingleInstanceLock()` 在 `setPath("userData")`/`setPath("sessionData")` 之后调用；调试版与生产版档案相互独立，可同时运行 |
| 诊断阈值 | 内存：使用率 ≥90% 警告，≥98% 失败；可用磁盘：<5 GiB 警告，<1 GiB 失败；数据目录 >5 GiB 警告 |

## 10. 入口点与优先级

1. **目录解析优先级**：未打包且 `OB_HOME` 为绝对路径 → `OB_HOME` 根目录；否则 `appData/<profile>` + `localAppData/<profile>/worktrees` + `homeDir/<profile>/workspaces`。当 `LOCALAPPDATA` 不可用时，工作树回退至 `<profile>/worktrees`。
2. **默认工作区优先级**：未打包且 `OB_DEFAULT_CWD` 为绝对路径 → 该路径；否则 `<workspaceRoot>`；启动校验后，`settings.defaultWorkspace` 为最终依据。
3. **内核环境优先级**：宿主进程环境（剥离 `OB_*`/`PI_*`/`OMP_*`）→ `settings.json.env`（剥离 `OB_*` 和保留键）→ 强制隔离变量。
4. **界面入口**：侧边栏 → 能力中心（技能 / 专家 / 连接器管理、导入、创建/编辑、健康检查、目录与内核同步）；设置 → 数据与目录（运行时变体/档案、配置文件、`PI_CONFIG_ROOT`、`PI_CODING_AGENT_DIR`、userData、工作树目录、默认工作区根目录）；设置 → 模型与密钥（提供商、env）；设置 → 权限（`approvalMode`）；设置 → omp 设置（所有 `config.yml` 键）。
5. **重置**：退出应用并删除对应的 `<profile>` 目录即可重置该变体（另一变体和宿主 omp 不受影响）；删除 `out/` 可重新构建产物。