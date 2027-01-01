# OmpBuddy 设置优化方案（审核与实施记录）

本文档是 2026-12 设置审计的落地版本：先给出审核结论与范围裁剪，再列出本轮已实施项与后续待办。行为变化同步记录在 `docs/configuration.md`。

## 1. 现状与目标

设置分为四层：

| 层 | 位置 | 说明 |
|---|---|---|
| OmpBuddy 主设置 | `<profile>/settings.json` | 工作区、默认工作区、审批模式、思考强度、服务商、环境变量、旧版 `defaultModel` |
| 模型配置 | `<profile>/omp/agent/models.yml` | 由 `providers` 生成，`SettingsStore.save()` 重写 |
| omp 配置 | `<profile>/omp/agent/config.yml` | 通过 `settings-helper` 走 omp 设置注册表；`modelRoles.default`、`disabledProviders`、`tools.approvalMode` 及全部 omp tab |
| 内核环境 | `buildKernelEnv` | 宿主环境过滤 + `settings.env` + 隔离变量 |

目标：把保存边界校验、失败回滚、路径规范化、默认安全值、草稿一致性和可诊断性补齐；暂不引入新的设置框架。

## 2. 审核结论与范围裁剪

原审计提出的 P0/P1/P2 问题按“收益高、风险低、可测试”优先落地：

- **本轮落地**：路径规范化、保存边界校验、候选 env 校验/测试连接、默认审批模式、读副作用移除、写入失败回滚、损坏配置保留、跨重启回滚快照、omp 设置预校验、停用服务商草稿化、env 值不 trim、危险环境变量拦截、默认模型单次原子写入、脏检查关闭确认、omp effective/provenance 提示。
- **本轮暂缓（明确留待后续）**：密钥 `safeStorage` 加密与备份脱敏（涉及 omp 明文 `models.yml` 兼容，需单独设计并做真实内核启动验证）；单一 `settings:commit` 大事务（当前先用 `omp-settings:validate` 做保存前预校验，消除最常见的半提交）；设置页完整工作区管理/备份恢复/导入导出 UI；omp tab 动态化；设置写入 revision 并发控制。

## 3. 已实施清单

### 3.1 路径与校验（P0）

- `electron/store.ts`
  - 新增 `normalizeWorkspacePath` / `workspacePathKey` / `sameWorkspacePath`：trim、拒绝空串与相对路径、Windows 大小写不敏感去重与匹配；`workspaces`、`workspaceNames`、`pinnedItems`、`groupOrder`、`defaultWorkspace` 统一使用。
  - 新增 `validateSettingsInput()`：在 `settings:save` 规范化前拒绝非法/重复 provider id、空/含空白/重复模型 id、不支持的 `thinkingLevel`、非法或保留环境变量名。
  - `normalizeSettings()`：非法 `thinkingLevel`/`auto` 归一为未设置；默认 `approvalMode` 由 `yolo` 改为 `write`。
- `electron/main.ts`
  - `settings:save` 先跑 `validateSettingsInput`，再规范化并用**候选 `env`**校验候选 providers。
  - `workspaces:add/remove/create` 使用 `sameWorkspacePath`，新建分组路径前缀检查改为分隔符安全版本。

### 3.2 模型校验、测试连接与默认模型（P0/P1）

- `electron/main.ts`：`ompSettingsOptions(workspace?, envOverride?)` 支持候选 env，cwd 用 `isDirectory` 校验；`omp-models:run` 接受 `workspace` 与草稿 `env`。
- `electron/omp/models.ts`：`resolveProbeApiKey` 对环境变量引用缺失返回 `missingEnv`，测试连接直接报“环境变量 X 未设置或为空”，不再把变量名当字面量 Key 发送。
- `electron/omp/settings-helper.ts` / `settings.ts`：
  - 新增 `validate` 动作（内存中校验全部 omp 改动，不写盘）与 `validateOmpSettings()`；
  - 新增 `model-role` 动作与 `setOmpModelRole()`，默认模型改为单次辅助进程原子写入 `modelRoles.default`。
- `src/components/ModelsSettingsPanel.tsx`：测试连接与模型目录加载携带当前 `workspace` 与草稿 `env`；`disabledProviders` 改为草稿回调，不再绕过保存直接写盘。
- `src/components/SettingsModal.tsx`：保存前先调用 `omp-settings:validate`；停用服务商草稿合并进 omp 待保存项。

### 3.3 写入安全、恢复与回滚（P0/P1）

- `electron/store.ts`
  - `writeFileAtomicSync` 使用唯一临时文件名 + `fsync`；失败清理临时文件。
  - `SettingsStore.save()`：写入前把旧主文件复制为 `.bak`（保留上一版），`models.yml` 写入失败时回滚 `settings.json` 并抛出错误。
  - `writeOmpConfig()` 不再吞异常；`app.whenReady` 启动写入失败改为记录告警。
  - 主文件与 `.bak` 均不可读时保留 `settings.json.corrupt-*`，设置 `recoveryWarning` 并通过 `appInfo.settingsRecoveryWarning` 在设置页展示。
  - 新增 `last-good.json` 快照读写；模型/环境变量保存前持久化上一份配置，内核启动失败时优先内存快照、否则读取磁盘快照回滚。
- `electron/main.ts`：`settings:save` 在 providers/env 变化前写 `last-good.json` 并备份（env 变化也纳入备份）。

### 3.4 环境变量与 omp 设置（P1）

- `electron/omp/kernel.ts`：保留键新增 `NODE_OPTIONS`、`ELECTRON_RUN_AS_NODE`；`src/components/ModelsSettingsPanel.tsx` 同步拦截。
- `src/lib/modelConfig.ts`：`envEntriesToRecord` 只 trim 变量名，值保留原样（空白值仍丢弃）。
- `electron/main.ts`：`omp-settings:list` 移除读取时自动写 `config.yml` 的副作用；新增 `ompbuddy:omp-settings:validate` IPC。
- `src/components/OmpSettingsPanel.tsx`：显示 `effective` 与全局值差异；project/env 覆盖时给出明确提示。

### 3.5 设置体验（P1）

- `src/components/SettingsModal.tsx`：未保存变更检测；关闭（X / Esc / 遮罩 / 取消）时确认；数据页展示配置恢复告警。
- `src/App.tsx`：`approvalMode` 渲染回退由 `yolo` 改为 `write`。

### 3.6 测试

`tests/core.test.cjs` 新增/更新：

- 工作区空串/空白/相对路径/Windows 大小写去重与默认工作区匹配；
- `validateSettingsInput` 非法 provider/模型/思考强度/保留环境变量；
- 默认审批模式 `write` 与思考强度归一化；
- 损坏配置保留 `settings.json.corrupt-*` 并产生恢复告警；
- `models.yml` 写入失败回滚与上一版 `.bak` 语义；
- `last-good.json` 快照读写；
- 环境变量值保留空白、危险保留键过滤；
- 探针缺失环境变量报错。

## 4. 后续待办（建议下一轮）

1. **密钥保护**：`safeStorage` 加密 settings 中的 `apiKey`/secret env；备份脱敏；`models.yml` 改环境变量引用注入，避免明文 Key。
2. **统一提交事务**：`ompbuddy:settings:commit` 合并 settings + defaultModel + ompChanges，一次校验/备份/写入/内核重启，失败整体回滚。
3. **设置页完整管理**：工作区增删改重命名集中管理、备份列表与恢复、导入/导出（默认不含 secret）、重置设置、全局设置搜索、保存前校验汇总。
4. **omp 设置动态 tab 与缓存**：按 `snapshot.tabs` 生成侧栏；缓存 `listOmpSettings`（config.yml mtime 失效），减少 Bun 辅助进程启动。
5. **并发控制**：主进程设置写入队列 + revision/字段级 patch，避免整对象覆盖 `savePreferences` 的置顶/排序等字段。
6. **测试补齐**：`settings:save` / `omp-settings:validate` / `model-role` 的 IPC 级测试，以及真实内核启动回滚的集成验证。
