# WorkBuddy 5.14.3 能力复刻 feat-plan 与自闭环实施循环（R1–R18）

- 状态：已完成（R1–R18 merged）
- 创建：2027-01-02
- 分支：`Jayvinz/more-func`；每轮完成后提交并推送当前分支（`main` 工作树存在用户未提交改动时不直接合入 main，最终交付时统一说明）
- 调研：`docs/research-workbuddy-features.md`
- 需求基线：`docs/prd-workbuddy-replication.md`（审核修订见其 §5，与正文冲突以 §5 为准）
- 本文件是**唯一进度真相源**：每完成一个 gate 立即更新 §2 进度表与 §6 进度日志；会话中断后按 §7 恢复。

## 1. 目标与原则

把 WorkBuddy 5.14.3 中适合本地 coding agent 桌面端的能力按 18 个功能点轮次复刻到 OmpBuddy。

约束：

- 优先复用 omp 原生 RPC / 事件 / 设置 / extension 机制，不修改 `vendor/oh-my-pi`；若必须改 vendor，先记录 `vendor/oh-my-pi/OMPBUDDY_VENDOR.md` 并在 PRD §5 评审。
- 每个功能点一轮闭环：实施 → 自检构建 → 实机实测 → 代码审查 → 提交并合入 `main` 推送 → 更新本文件 → 下一轮。
- 上一轮未通过实机实测与审查，不进入下一轮；阻塞/降级必须记录证据。
- 每轮改动尽量小、可独立回滚；不顺手做 PRD 外功能。
- 保持现有架构：`IpcResult<T>`、`window.ompbuddy`、每 workspace 一个 `OmpKernel`、`App.tsx` 状态机、`t()` 文案、现有组件/CSS 约定。
- 全局快捷键/原生对话框等无法纯 CDP 点击的项，用 computer-use/系统输入 + 状态 IPC/日志辅助断言。

## 2. 轮次总览与进度

状态值：`pending` → `implementing` → `live-test` → `review` → `merged`（`blocked` / `degraded` 需在备注记录证据）。

| ID | 需求点 | 优先级 | 状态 | PRD | 提交 | 备注 |
|---|---|---|---|---|---|---|
| R1 | 工作区授信 / 受限模式 | P0 | merged | `docs/prd-workbuddy-replication.md` §3 R1 | `fe8a47b` | 实机 A–F 通过：受限内核参数/AGENTS 排除/Bash 禁用/项目扩展不加载/设置无 project 覆盖、横幅+盾牌、解除恢复、信任弹窗默认受限与取消回滚、运行中确认且无残留内核 |
| R2 | 编辑前自动备份 + 文件版本恢复 | P0 | merged | §3 R2 | `7bfcb33` | 实机 A–F 通过：write/edit 前后备份清单与副本、新文件 existed:false 恢复删除、历史版本列表/diff/恢复与预览刷新、运行中拒绝且按钮禁用、排除/超大跳过/会话清理标记已清理、设置清空全部；偏差：单会话上限校验 500 MiB 对齐 UI，扩展安装为 `.js`，实测用 omp 默认 sloppy edit 头 |
| R3 | 会话归档 / 取消归档 | P0 | merged | §3 R3 | `3d3a206` | 实机 A–F 通过：右键归档/取消归档、主列表与分组计数隐藏、已归档视图与搜索、重启持久化、打开已归档并发送自动取消归档、运行中菜单禁用、批量归档跳过工作项 toast、永久删除清文件/meta 与空态 |
| R4 | 应用内文件编辑 / 保存 / 重命名 | P0 | merged | §3 R4 + §5 第 7 条 | `970faa52` / `f7b80d96` | 实机 A–F 通过：编辑/原始-修改切换/Tab 缩进/Ctrl+S 保存、mtime 冲突覆盖与重新加载、标签切换 dirty 三键确认、草稿跨重载恢复/丢弃、树右键与预览重命名校验/重名/保存并重命名/放弃并重命名、文件+历史版本标签同步与目录展开保持、GB18030/二进制/超大禁用原因、IPC 越界/超限/冲突 code+data/重名/跨目录拒绝；偏差：冲突当前 mtime 放于 `data.currentMtimeMs`（遵循 §5 第 7 条），重名内联校验基于对话框打开时 fsList 快照且不调用 fsRename，关闭面板/切会话以 localStorage 草稿保留替代确认 |
| R5 | 消息级回退 / 重放 | P1 | merged | §3 R5 | `2c74ff78` | 实机 A–D 通过：3 轮用户消息操作按钮与映射、确认取消保持历史、回退到 U2 后仅 U1/A1 且输入框写入聚焦与 leaf 上移、回退分支重发重复文本 U3 后重新生成仅作用于当前分支并生成 A3_PRIME、运行中全部按钮禁用与 spinner、从此消息分叉新会话历史到 U3 且原会话保留、慢回合/未知 entryId 的 session_busy/entry_not_found 错误码；偏差：实测 omp `get_branch_messages` 返回整棵会话树条目而非当前分支，新增 `get_entries` leaf 父链过滤避免重复文本误绑旧分支；无法映射消息隐藏操作；忙/未知错误码实机以原始 RPC 验证，UI 映射由单测覆盖 |
| R6 | 个性化中心 | P1 | merged | §3 R6 | `4dce4c27` | 实机通过：4 档风格卡片即时写 config.yml 且下一轮 systemPrompt 切换 friendly/pragmatic/default/none（none 无风格块）、自定义指令 APPEND_SYSTEM.md 标记写入/清空、自定义风格 PERSONALITY.md 覆盖预设与恢复默认、项目级 APPEND 提示与路径、欢迎语开关持久化 settings.json、非法 kind/超 64 KiB 写入拒绝与超限读取标记；偏差：APPEND_SYSTEM.md/PERSONALITY.md 变更需新开会话（或提示词重建）才进入 systemPrompt，toast 已按 PRD 风险文案提示「如未生效请新开会话」；omp 发现顺序项目级 APPEND 覆盖用户级，实机按此验证；欢迎语通过 onSave 全量设置同步 |
| R7 | 发送模式设置 | P1 | merged | §3 R7 | `92531a62` | 实机通过：默认 follow_up 运行中 Enter 排队出现 followUp chip、当前回合不打断且无提前请求、chip 移除有效、回合结束后插话/排队消息作为下一次请求送达；设置→通用两张单选卡片切换 steer 保存后 settings.json 持久化、重载后仍生效；steer 模式运行中按钮文案/title 变「插话/插话（立即注入当前任务）」、Shift+Enter 不触发排队、点击按钮出现 steering chip 且下一请求包含插话文本、回合不误结束；空闲 Enter 仍走普通 prompt；单测覆盖 normalize/命令/文案/store 归一化与校验；偏差：无（实机慢 mock 使用非重复文本避免 omp thinking_loop_detected 额外续写请求） |
| R8 | 预览格式补齐 | P1 | merged | §3 R8 + §5 第 8 条 | `1bab93dc` | 实机通过（debug 与 build:prod 双跑）：ompbuddy-file 协议 200/206/416/404、Range 0-9/后缀/越界/Content-Range/Accept-Ranges、token 越界与非法扩展拒绝、>2 MiB 媒体走 media 分支；Markdown 渲染标题/列表/代码块、预览/源码切换、编辑保存后重渲染；HTML sandbox=\"\" srcdoc 内联样式生效且脚本未执行（iframe title 保持 HTML FIXTURE、data-script 为 null、主页面标题不变）；WAV duration 0.5s/readyState 4、MP4 duration 0.6s/160x120、损坏 mp3 与超大假 mp3 兜底；PDF 在 plugins:true 下内嵌查看器正常渲染；二进制/过大统一兜底 + 在系统中打开；偏差：CSP 在 §5 第 8 条 media-src/frame-src 之外为 connect-src 追加 ompbuddy-file:（否则 CDP fetch Range 被 CSP 拦截）；PDF 内嵌查看器实测可用未走 4 秒兜底；二进制/过大提示改为统一兜底文案；新增预览样式放入 right-panel.css；HTML 语言标识沿用现有检测显示 xml 不影响预览 |
| R9 | 字号 + 简洁模式 | P1 | merged | §3 R9 | `3a9b4a4f` | 实机通过：6 档字号 dataset/root zoom（0.9/1/1.08/1.16/1.16/1.16）与 chat-column 额外 zoom（5 档 1.1、6 档 1.2）逐档生效并写 settings.json、单选状态正确；简洁模式实测侧栏 nav 33→24、session 31→24、消息纵向 padding 34→16、工具体 24→12、工具卡 4→0、输入区 19→8、session 时间隐藏，关闭后全部恢复；1024 宽（CDP 模拟）6 档×简洁开关均无横向溢出且设置弹窗不溢出；zoom 1.16 下标题栏菜单/设置下拉/侧栏右键菜单/右栏文件树右键菜单均在视口内且锚定点击位置；保存失败注入（settings.json 占位目录）后字号与简洁开关均回滚并提示「保存外观失败」，清理后保存恢复；完整重启应用后 fontSize=4/compact=true 与 UI 选中保持；终端 xterm 在 zoom 1.16+简洁模式下尺寸适配、无横向溢出并可输入回显；偏差：侧栏紧凑通过高度/行高压缩（基础 padding 为 0）而非 padding；lead 补齐右栏文件树右键菜单坐标除以 effectiveZoom；`settingsDifferOnlyByAppearance` 让外观自动保存不重置弹窗草稿 |
| R10 | 桌面常驻 | P1 | merged | §3 R10 + §5 第 10 条 | `d32f3fe9` | 实机通过：设置→桌面与通知默认值与说明/托盘可用状态；关闭行为切换托盘立即创建托盘并写 settings.json，空闲关闭窗口隐藏到托盘、进程存活、second-instance 恢复；运行中关闭弹原生对话框（Orca UIA 实测标题/详情与三按钮）：取消保持窗口与任务运行、最小化到后台运行隐藏窗口且任务继续完成、退出并停止任务退出应用并清理内核进程；运行任务时防休眠 busy 期间 `preventSleepActive=true`/日志 active、任务结束 inactive；开机自启 UI 开关写真实 Windows Run 注册表项（`com.ompbuddy.app`，dev args 使用 `app.getAppPath()`）且状态 effective=true，关闭后注册表项清理、状态 false；关闭桌面通知后隐藏窗口运行自动化通知被抑制（日志 suppressed），开启后隐藏窗口自动化通知显示（日志 shown）；重启后 closeBehavior/autoLaunch/preventSleep/notifications 与托盘启动状态全部持久化；单测覆盖 close action 矩阵、tray 菜单显示/隐藏/新建任务/退出与 fallback 事件、托盘点击切换、auto-launch 参数、powerSave 启停、设置归一化/校验（395 pass）；偏差：设置面板即时保存并隐藏该分区底部保存栏（SettingsModal 同步 draft 字段，避免覆盖其他分区未保存修改）；托盘原生图标右键菜单未做 GUI 点击自动化（Windows 后台输入不可用），菜单行为由控制器单测 + 托盘创建/隐藏/恢复实机覆盖；托盘不可用回退最小化未在 Windows 实机触发；原生对话框三选项与通知门控通过 Orca UIA + 日志断言 |
| R11 | 快捷键设置 + 全局快捷键 | P1 | merged | §3 R11 + §5 第 10 条 | `a2717bd7` | 实机通过：设置→快捷键列出 7 动作与默认值/范围徽标/全局说明/注册状态；捕获态纯字符行内报「无效的快捷键」不改变绑定、Esc 取消、Backspace 重置默认；改绑全局搜索 Ctrl+Shift+F 保存后 settings.json 仅存非默认项、Ctrl+Shift+F 打开全局搜索且 Ctrl+K 失效；与「全局搜索」冲突行内报错且不保存；全部恢复默认清空 shortcuts 并恢复 Ctrl+K/Ctrl+B/Ctrl+Shift+B/Ctrl+, 默认行为；Ctrl+N 从会话回到新建任务视图；.xterm 聚焦跳过应用快捷键；Ctrl+W 经 R10 close-to-tray 隐藏窗口且空闲不弹忙碌提示、second-instance 恢复；重启后改绑的 Ctrl+Shift+F / Ctrl+Shift+O / 全局热键保持并即时生效；全局热键：本机 WorkBuddy 正在运行占用默认 Shift+Alt+W，启动注册按设计返回 registered=false 并在面板显示「全局快捷键注册失败，可能被其他应用占用」（日志/状态一致），改绑可用 Ctrl+Alt+W 后系统输入实测隐藏/显示主窗口；占用助手占用 Shift+Alt+Y 时改绑保存成功但状态失败并显示错误；重启后 Ctrl+Alt+W 注册成功并在 Ctrl+W 隐藏后恢复窗口；单测 13 项覆盖解析/格式化 win+mac/事件匹配/冲突/回退/存储归一化校验/全局控制器（408 pass）；偏差：本机无法验证默认 Shift+Alt+W 注册成功（WorkBuddy 占用），以默认占用失败路径 + 可用组合成功路径 + 控制器单测覆盖；显示/注册顺序为 Alt+Shift+W（PRD 非 mac 顺序 Ctrl+Alt+Shift+，Electron accelerator 等价）；显式 Cmd 解析为 Mod（绑定模型无独立 meta 字段）；实时全局热键用 PowerShell keybd_event 系统输入（PRD §5 第 10 条允许） |
| R12 | 存储清理 | P2 | merged | §3 R12 | `114e530c` | 实机通过：设置→数据与目录显示存储清理卡片（数据目录总占用 8.6 MB 与 IPC 一致、4 分类行/路径 tooltip/文件数/大小/最旧时间/清理按钮/刷新/打开数据目录）；夹具实测 logs 仅清理 8 天前 old.log（4096 B）保留当天 today.log，toast「已清理 旧日志，释放 4.0 KB」且占用归 0；model-backups 删除旧 2 份保留最新 3 份 + backups/models/last-good.json + 根目录 last-good.json；file-backups 弹确认「清空全部文件备份？」后清空会话备份目录保留 config.json，现有 R2 备份统计刷新为 0；crash-dumps 仅删 8 天前 old.dmp 保留 new.dmp；锁定文件（PowerShell FileShare.None）清理时其他旧日志已删、行内显示 EBUSY 错误与「部分清理失败」toast，解锁后重试清理成功；全程未改 settings.json、会话文件、models.yml、last-good.json；单测 10 项覆盖选择器/用量/清理/缺失目录/锁定失败（418 pass）；偏差：StorageItem 增加可选 sessions；file-backups 统计含 manifest 等备份根内除 config.json 外全部文件；totalBytes 为 userDataDir 全量递归扫描（可能对超大目录耗时）；model-backups 仅统计可清理的旧备份占用（清理后归 0）；crashDumps 实测位于 OB_HOME/Crashpad |
| R13 | 按轮 / 本会话变更过滤 | P2 | merged | §3 R13 | `04b1d174` | 实机通过：夹具 git 仓库两轮 mock 工具调用（round1 write a.txt + d.txt，round2 edit a.txt + write b.txt，外部改 c.txt；额外 d.txt 用于区分本会话/上一轮）并创建第二会话；manifest 记录 round=1/2 与 existed:false；IPC backupPaths(session)=[a.txt,d.txt,b.txt]、lastTurn=[a.txt,b.txt]，非法 scope/会话返回「无效的变更范围」「无效的会话 ID」；无会话/新建任务视图本会话/上一轮按钮禁用且 title「会话开始后可用」；打开原会话文件变更页：全部 4（a/b/c/d）、本会话 3（a/b/d）、上一轮 2（a/b）并显示过滤提示行；在上一轮过滤下对 a.txt 行暂存/取消暂存成功且过滤保持；切换会话筛选重置为全部；清空备份后刷新，本会话/上一轮显示对应空态文案；在上一轮空态下提交按钮仍显示 (4)，提交后 git 提交包含全部 a/b/c/d；单测覆盖 pathsFromBackupEntries/filterGitChanges/backupPathsForSession（423 pass）；偏差：夹具额外 round1 写 d.txt 以区分两过滤范围；lead 修复渲染进程 filterGitChanges 默认平台在浏览器无 process 时改为 navigator.platform 并由 ChangesTab 显式传 PLATFORM，保证 Windows 大小写不敏感 |
| R14 | MCP 工具级开关 + 工具数预警 | P2 | merged | §3 R14 | `eadb3eb2` | 实机通过：夹具 stdio MCP 服务器（echo/fail）添加为 r14fixture 连接器后连接器 tab 顶部先示「部分连接器尚未获取工具列表」；详情初始显示「尚未获取工具列表」，点击刷新工具列表后缓存 capabilities.json（tools + 内部 toolNames 映射 mcp__r14fixture_echo/mcp__r14fixture_fail），详情显示 2 个勾选工具、连接器行显示 2 个工具、统计条「已启用 MCP 工具 2 个」；取消勾选 fail 写入 <ompRoot>/mcp-tool-policy.json（disabled:["mcp__r14fixture_fail"]）、行徽标「已禁用 1 / 2」、复选框未勾选；内核隔离开启（夹具 config.yml 设 tools.commands:false 使 MCP 工具为顶层，便于按 PRD 断言 dumpTools/请求工具表）：禁用后首轮 mock 请求工具表与 get_state.dumpTools 含 mcp__r14fixture_echo、不含 mcp__r14fixture_fail，模型强行调用已移除的 fail 被 omp 以「Tool mcp__r14fixture_fail not found」拒绝且未触达 MCP 服务器；重新勾选 fail 后 policy 清空、徽标消失，下一轮请求工具表/dumpTools 恢复含 fail，fail 工具真实执行返回 FAIL_TOOL_CALLED；回合中通过 UI 取消勾选 fail（mock 下一步延迟 2500ms）使当前活动表仍含 fail，随后强制调用被扩展 tool_call 兜底拦截并返回「该 MCP 工具已在 OmpBuddy 中禁用」，MCP 服务器未被第二次调用，下一轮 before_agent_start 后请求工具表/dumpTools 重新移除 fail；默认 tools.commands=true 另测：before_agent_start 活动工具含 echo 不含 fail 且系统提示 MCP 命令目录仅出现 echo；预置 meta 41 工具时顶部警告样式与「已启用 MCP 工具 41 个，占用上下文较多；建议关闭不用的工具或服务器（omp 设置 → 工具 → MCP 命名空间阈值可合并过多工具）」出现，恢复 2 工具后普通统计；删除 meta 工具缓存显示「部分连接器尚未获取工具列表」；离线刷新报错行「失败：spawnRaw ...」且保留旧 2 工具缓存与 meta；损坏策略文件 getToolPolicy 回退 {version:1,disabled:[]} 且重开详情工具仍勾选不崩溃；单测 8 项覆盖 filterActiveTools/策略读写损坏/计数警告/setConnectorDisabledTools 缓存与 minter 失败/meta 未知字段保留/扩展行为/真实 Bun helper 命名样例（431 pass）；偏差：工具缓存沿用现有 <userDataDir>/capabilities.json（非 PRD 示例文件名 capabilities-meta.json），新增内部 toolNames raw→minted 映射以支持重启后禁用态；connectorTools 返回 tools/updatedAt/disabledRaw/toolNames，tool-policy:get/set 返回 {version,disabled}；PRD 验收的 dumpTools 顶层断言在夹具关闭 tools.commands 下执行，默认 true 的命令挂载路径另行实测通过；已移除工具后再被模型幻觉调用时由 omp 返回 not found（tool_call 钩子不触达未注册工具），回合中策略变更路径实测返回扩展禁用原因 |
| R15 | 安全中心简化版 | P2 | merged | §3 R15 | `75490afc` | 实机通过：设置→工具与权限保留 4 档审批模式卡片，新增 SecurityCenterPanel 三块（逐工具审批策略/受限文件夹/已记住的授权）与范围说明条；初次打开（approval-cache.db 缺失）授权列表空态「暂无已记住的授权」，点击清除全部→确认清除成功 toast「已清除 0 条已记住的授权」且不创建 db；既有 config.yml `tools.approval.browser: allow` 正确加载；将 bash 设为「禁止 deny」保存后 config.yml 出现 `bash: deny` 且保留 `browser: allow`，toast「已保存；下一个工具调用生效」；read 设「允许 allow」保存→改回「默认」保存后 read 键删除、browser allow 与 bash deny 保留且下拉回到默认；yolo 内核 mock 触发 bash 调用被拒（工具结果「Tool "bash" is blocked by user policy. To allow: remove "tools.approval.bash: deny" from config.」）且命令未执行；受限文件夹通过真实原生选择目录对话框（Win32 对话框自动化辅助脚本）选中 ws/restricted 并保存，config.yml `restrictedFolders` 写入绝对路径；切换 approvalMode=write 后内核重启，mock write 该目录内文件弹出审批对话框（Approve/Deny，approvalHint=true），点击 Approve 写入成功；删除文件夹并保存后 config.yml 移除 restrictedFolders，重启内核后 write 同目录文件不再弹窗且写入成功；切换 always-ask-cached 后 mock write grant-test.txt 弹出含 Approve Directory/Approve File/Always Approve Directory/Always Approve File/Approve Once/Deny 的审批框，点击 Always Approve File 后 approval-cache.db 生成授权行（tool=write，key=write\0d:\tmp\ob-live\run-r15\ws\grant-test.txt）；设置面板授权列表显示 write、路径与批准时间，注明「当前会话内核内存中的授权在重启会话后失效」；点击清除全部出现确认框「确定清除全部已记住的授权吗？」（取消/确认清除），确认后 UI 空态且 IPC/DB grants 表为空；单测 11 项覆盖 mergeToolApproval/设置清除/保留未知键/非法值拒绝、normalizeRestrictedFolders 去重去空保序、绝对路径校验、parseGrantRows NUL key/approved_at/缺字段容错、policyLabel（438 pass）；偏差：bridge listApprovalGrants 返回原始 GrantRow[]（renderer parseGrantRows 解析），受限文件夹空列表保存使用 {reset:true}，授权行 subject 展示不含 capability 前缀（完整 key 保留在 title/data 属性）；受限文件夹移除后实测等待后首次提示仍弹窗（运行内核未即时刷新 restrictedFolders），实机在移除后重启内核再验证 write 不弹窗；原生文件夹选择器实机用 Win32 对话框消息自动化（不改产品代码）；未测 Windows 数据库被锁定错误路径（helper 错误面上报与重试按钮由实现/单测覆盖） |
| R16 | Git URL 克隆新建任务 | P2 | merged | §3 R16 | `31704a84` | 实机通过：新建任务视图工作区下拉底部新增「从 Git URL 克隆…」；打开弹窗含 aria-label「Git 仓库地址」输入框、placeholder `https://github.com/org/repo.git 或 git@host:org/repo.git`、说明「支持 https / ssh / git@ / file://；使用系统 Git 凭据与 SSH 代理」、目标位置「克隆到 <workspaceRoot>/仓库名 并加入工作区列表」（workspaceRoot 来自 AppInfo，异步加载完成前显示 `…/仓库名`，加载后显示实际路径）与「克隆/取消」按钮；非法 URL（空→「请输入 Git 仓库地址」、`-oops`→「仓库地址不能以 - 开头」、`ext::` 与 `ftp://`→不支持地址说明且不回显原串）均在弹窗内联显示错误、弹窗不关闭、工作区列表不变（含换行/空白/超长等由单测覆盖）；目标目录已存在夹具（workspaces/demo 预置 keep-marker.txt）克隆 `file:///.../demo.git` 内联显示「目标目录已存在」且已有目录与 marker 未被修改；不存在仓库 `file:///.../missing.git` 内联显示有界 stderr 摘要（≤400 字符）且失败后清理部分目标目录、弹窗保持可重试；成功克隆本地 bare 仓库 `file:///.../demo.git` 到 <workspaceRoot>/demo：弹窗关闭、toast「已克隆并添加工作区」、README/src/index.ts 内容正确、settings.workspaces 加入该绝对路径、复用 R1 工作区信任对话框且默认选中「受限模式（推荐）」，点击「正常打开」+「打开」后工作区被选中（新建任务底部显示 demo）；克隆慢仓库期间确认按钮禁用并显示「正在克隆…（大仓库可能需要几分钟）」，点击「取消」关闭弹窗后主进程继续完成克隆：工作区仍加入、toast 与信任对话框仍出现、确认后选中 slow；重新打开弹窗状态干净（无残留输入/错误/busy）；单测 5 组覆盖 renderer/main 双份 parseCloneUrl（https/http/ssh/git/file/git@ 合法；空、`-`、`ext::`、换行空白、ftp/javascript、超长 2049 拒绝）、repoNameFromUrl（.git/尾斜杠/scp/非法字符清洗/Windows 保留名/超长/.. 拒绝）、cloneDestination 归一化与逃逸拒绝、sanitizeCloneError 去 userinfo 并截尾 400（443 pass）；偏差：主进程 workspaceRoot 用 `path.resolve(APP_PATHS.workspaceRoot)`，cloneDestination 纯字符串实现避免 renderer 引入 node:path；成功克隆后由 R1 信任对话框确认回调选择工作区（取消仍走 R1 移除工作区逻辑，避免确认前在设置中留下被选中的已移除工作区）；新建任务下拉触发按钮补 `data-workspace-picker-trigger`、弹窗补 `data-clone-*` 供实机定位；不支持真实远程认证网络成功路径与 Git 缺失实机（`git` 从 PATH 隐藏），依赖现有 runGit GitNotFoundError 透传与单测；并发外部进程创建同名目标目录的 exists→clone 竞态未测（进程内克隆队列串行） |
| R17 | 闲置能力清理 | P2 | merged | §3 R17 | `1a70458f` | 实机通过：夹具（agentDir/skills 下 old-skill/new-skill/off-skill，config disabledExtensions 停用 off-skill；mcp.json demo/unused 连接器，capabilities.json meta 中五项 installedAt 均为 40 天前；config tools.commands:false 使 MCP 工具顶层暴露）隔离技能/专家后，内核经 kernelCommand 发送 `/skill:new-skill hi`，mock 第一步调用 `mcp__demo_echo`（工具表含 mcp__demo_echo/mcp__demo_fail/mcp__unused_echo/mcp__unused_fail，工具结果 ECHO:hi），`<OB_HOME>/capability-usage.json` 生成 `{version:1,usage:{skill:new-skill,connector:demo}}` 且时间戳为当下，未记录 old-skill/unused/off-skill；能力中心顶部「闲置清理」按钮打开对话框：阈值「7 天 / 30 天（默认，active）/ 90 天」、说明「最近使用时间来自 OmpBuddy 记录：技能按 /skill: 调用，连接器按 MCP 工具调用；从未记录的以安装时间为准」；默认 30 天列表恰为 skill:old-skill 与 connector:unused，行显示「安装后未使用：2026/11/23」「40 天」且默认全选；7 天仍两项，90 天显示空态「没有闲置超过 90 天的已启用能力」，切回 30 天全选重置；点击「停用选中的 2 项」出现内联确认「将停用 2 项能力，可随时在能力中心重新启用。继续？」，取消后未停用；再次确认后连续 toggleCapability 完成，toast「已停用 2 项，失败 0 项」，对话框关闭，快照 old-skill/unused enabled=false、new-skill/demo 仍启用、off-skill 仍停用，config.yml disabledExtensions 增补 skill:old-skill，mcp.json unused enabled=false 且 disabledServers 含 unused，能力中心技能 tab old-skill 行与连接器 tab unused 行均为 is-disabled；损坏 usage 文件第二隔离 HOME 启动：`capabilityUsage()` 返回 `{usage:{}}` 不崩溃，对话框按 installedAt 回退列出 4 个启用能力均「安装后未使用」且可勾选（截图 30 天列表/90 天空态/确认框/停用后列表/损坏回退）；单测 12 项覆盖 sanitizeMcpServerName、applyUsageFromFrame/recordUsageFromFrame 前缀最长匹配与忽略非工具/未匹配、extractSkillMentions、recordUsageFromPrompt 仅已知技能、classifyIdle 阈值边界/未使用/已停用排除/回退/排序、formatIdleDays、usage 文件损坏与防抖读写（455 pass）；偏差：实机夹具通过 config skills.enableAgentsUser:false 排除宿主用户技能、task.disabledAgents 停用 5 个内置专家（reviewer/scout/security-reviewer/sonic/task）以匹配 PRD 五项夹具，真实应用会按 PRD「无 installedAt 且无使用记录→未知置顶」列出已启用内置专家并显示「安装后未使用：未知 / 未知」，因此 90 天空态仅在无此类能力时出现；formatIdleDays 返回中文字面量「未知」「N 天」（其他文案走 t()，非中文 locale 下该项未本地化）；usage 路径为 `<userDataDir>/capability-usage.json`（调试 OB_HOME 即 `<OB_HOME>/capability-usage.json`）；MCP 夹具 unused 与 demo 使用不同 args 以避开 omp 对等价 server 配置的去重（非产品问题）；`skill://` 按 PRD 正则仅取首段，命名空间用 `/skill:ns/name`；连接器名称缓存 5s/监听 watcher 刷新，首帧早于预热可能跳过；自动化 runner 已接入记录但实机未验证；未测写入无权限与正常退出触发 before-quit flush（实机用 taskkill，防抖落盘已验证） |
| R18 | 参照 Skill / 专家创建提示 | P2 | merged | §3 R18 | `d4078475` | 实机通过：能力中心技能/专家 tab 工具栏「新建技能/新建专家」旁出现可用「用 AI 创建」按钮（`data-cap-ai-create`，图标 Sparkles；连接器 tab 不显示），点击打开模态（技能标题「用 AI 创建技能」/专家「用 AI 创建专家」）；顶部说明精确为「选择示例模板，把提示词发送给任意任务，由 agent 按 omp 规范创建并保存到你的能力目录。」；技能弹窗 3 张卡片：代码评审清单 code-review、提交信息规范 commit-style、发布说明生成 release-notes，每卡标题/一行说明/「查看提示词」初始折叠/「复制提示词」/「在新任务中使用」；展开后只读 `<pre>` 提示词含绝对路径 `<snapshot.dirs.skillsDir>/<id>/SKILL.md`（如 `D:/tmp/.../agent/skills/code-review/SKILL.md`）、YAML frontmatter 的 `name`/`description` 要求、执行步骤与检查清单、保存后确认路径，无 `{{`/`undefined`；点击 code-review「复制提示词」→ toast「已复制」且 `readClipboard()` 返回文本与展示提示词逐字符一致（973 字符）；点击 release-notes「在新任务中使用」→ 模板弹窗关闭、切换至新建任务视图、`textarea.nt-textarea` 值与该提示词逐字符一致（974 字符）；专家弹窗 2 张卡片：测试工程师 test-engineer、文档工程师 docs-writer，提示词含绝对路径 `<snapshot.dirs.agentsDir>/<id>.md`、frontmatter `name`/`description`、专长/工作流程/输出约定与确认路径，复制 test-engineer 后剪贴板内容与展示一致；关闭按钮关闭弹窗；连接器 tab 无「用 AI 创建」；原「新建技能」「新建专家」点击仍分别打开既有编辑器（标题「新建技能」/「新建专家」）并可取消回归通过（截图技能弹窗/展开/新任务预填/专家展开）；单测 10 项覆盖 5 模板 id 唯一、title/description 非空、`templatesFor("skill")`=3/`("expert")`=2 与标题、buildPrompt 含对应绝对目标路径与 name/description 且无未替换占位符、缺省目录回退、路径含空格/中文保留、workspace 上下文（466 pass）；偏差：模板标题/描述/提示词为纯逻辑模块内中文字面量，弹窗框架/按钮/说明/toast 走 `t()` 并补齐 7 份渲染语言；lead 补充导出 PRD 命名的 `buildPrompt(template, ctx)` 并在弹窗统一调用；CapabilitiesView 未向模板传 workspace（ctx.workspace 可选，传入时提示词会附当前工作区）；未调用模型、不写文件（仅复制/预填）；未实机测剪贴板写入失败 toast 错误与 snapshot.dirs 缺失禁用态（代码/单测覆盖路径） |

> Gate 1（需求文档）与 Gate 2（审核修订）已对 R1–R18 全部完成（PRD 已审核并写入 §5 审核修订）。各轮直接从 Gate 3 开始。

## 3. 每轮自闭环流程（Round Protocol）

每轮只处理总览表中下一个 `pending` 的 R 轮次（按 ID 顺序；`blocked` 跳过并记录原因，继续下一个）。

### Gate 3：自主实施到可交付

1. 按 PRD 对应 R 节实现，保持最小；先写纯逻辑/单测，再接 UI/IPC。
2. 补 `tests/<slug>.test.cjs` 覆盖新增分支/解析/错误路径（沿用 `node:test` + `typescript.transpileModule` 加载纯 TS）。
3. 自查：类型、未知键保留、错误处理、空状态、内核未就绪回退、路径越界/注入、性能、可访问性。
4. 最后一次编辑后运行：`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`。
5. 状态改为 `live-test`，记录日志。

### Gate 4：自主启动界面实测

1. 隔离 `OB_HOME`（临时目录）启动 `out/debug` Electron（`--remote-debugging-port=9223`），mock OpenAI SSE（`127.0.0.1:18080/v1`）。
2. 通过 CDP 驱动真实 UI，覆盖本轮 PRD「验收标准」与「测试计划」：主流程、空态、错误/禁用态、内核未就绪态、跨会话/跨工作区切换；截图确认布局。
3. 记录实测命令、关键观察、发现的问题；发现 bug 回 Gate 3 修复，直到验收通过。状态改为 `review`。

### Gate 5：代码审查、修复、提交并推送

1. 自审或派 `reviewer` 子代理：bug、数据丢失、安全（路径越界/任意读写/注入）、重复加载、可访问性、死代码与多余抽象；对照 PRD 验收逐条核对。
2. 修复审查发现，重跑 Gate 3 检查与必要的 Gate 4 回归。
3. 提交本轮相关文件与进度文档并推送当前分支（`git push origin HEAD`；`main` 合入策略见顶部）；提交信息 `feat(workbuddy-<slug>): <摘要>`，正文列验证结果。
4. 更新本文件 §2 状态为 `merged`、记录提交 hash 与实测摘要；清理临时目录/mock 进程/截图。
5. 进入下一轮；全部 `merged`（或明确 `degraded` 并记录）后停止循环。

## 4. 各轮验收与测试入口（摘要）

以 `docs/prd-workbuddy-replication.md` 对应 R 节为完整基线；每轮必做的通用项：`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod` + 实机实测。

- R1 工作区授信：受限内核 `--untrusted-project --cwd <ws> --config <overlay>`，Bash 禁用，AGENTS/项目配置/项目扩展不加载；横幅/徽标/解除/运行中确认。
- R2 备份/版本：`write`/`edit` 前备份到 `<ompRoot>/backups/<sessionId>`，历史版本列表、diff、恢复（含新建文件删除）；上限/排除/清空/运行中拒绝。
- R3 归档：归档/取消归档/已归档页/批量跳过运行中/打开并发送自动取消归档/重启保持。
- R4 编辑：UTF-8 文本编辑保存、mtime 冲突（覆盖/重载）、草稿恢复、重命名（重名/未保存/树与标签同步）、只读态禁用。
- R5 回退/重放：用户消息操作（回退/重新生成/分叉），`get_branch_messages` 映射、`navigate_tree`/`fork`、运行中禁用、错误映射。
- R6 个性化：`personality` 4 值、`APPEND_SYSTEM.md`、`PERSONALITY.md`、欢迎语开关；`get_state.systemPrompt` 断言生效。
- R7 发送模式：默认 follow_up / steer 切换，运行中 Enter 发送，chip 与文案，不误结束回合。
- R8 预览：Markdown 渲染/源码、HTML 沙箱（脚本不执行）、音频/视频/PDF、`ompbuddy-file://` token + Range、CSP/prod 实测、兜底系统打开。
- R9 字号/简洁：6 档 zoom（5/6 仅对话区）、简洁模式紧凑样式、持久化、菜单定位/窄屏/终端回归。
- R10 桌面常驻：托盘、关闭到后台/运行中关闭确认、自启、防休眠、通知开关、状态 IPC。
- R11 快捷键：7 个动作注册表 + 捕获/冲突/恢复默认、全局热键、状态 IPC、持久化。
- R12 存储清理：logs/file-backups/model-backups/crash-dumps 占用与清理、保留规则、失败容错。
- R13 变更过滤：全部/本会话/上一轮（round）过滤、无会话禁用、切换重置、不影响操作。
- R14 MCP 工具开关：工具缓存、minted 名策略文件、扩展 setActiveTools + tool_call 拦截、工具数预警 >40、离线容错。
- R15 安全中心：`tools.approval` 逐工具策略、`tools.restrictedFolders`、`approval-cache.db` 授权列表/清除、picker。
- R16 Git clone：URL 校验/防注入、仓库名推导、`git clone --`、目标存在/失败清理、加入工作区、授信弹窗。
- R17 闲置能力：使用记录（`/skill:`、`skill://`、`mcp__` 前缀）、30 天阈值切换、批量停用、损坏容错。
- R18 创建提示：技能 3 模板 + 专家 2 模板、复制提示词、在新任务中使用、目录路径正确。

## 5. 实测基座（可复用）

- 隔离运行：`OB_HOME=<temp> ./node_modules/electron/dist/electron.exe --remote-debugging-port=9223 out/debug`
- mock 模型：本地 `http://127.0.0.1:18080/v1` OpenAI 兼容服务（SSE 流式），配置到临时 `settings.json` 的 provider（`api: "openai-completions"`），必要时脚本化工具调用（`write`/`edit`/`bash`/MCP 工具）与慢延迟。
- 驱动 UI：CDP `/json/list` + `Runtime.evaluate`；关键交互用真实 DOM 点击/输入；截图（`Page.captureScreenshot`）确认布局。
- 原生对话框/全局热键：computer-use 或系统输入 + 状态 IPC/主进程日志辅助断言。
- 收尾：停掉测试 Electron 与 mock 进程，删除临时目录与截图。

## 6. 进度日志

| 时间 | 轮次 | 阶段 | 结果摘要 | 提交 |
|---|---|---|---|---|
| 2027-01-02 | Gate 1 | 调研 | `docs/research-workbuddy-features.md` 落盘（WorkBuddy 5.14.3 静态解包调研） | — |
| 2027-01-02 | Gate 1 | PRD | PM 子代理产出 `docs/prd-workbuddy-replication.md`（18 轮详细需求） | — |
| 2027-01-02 | Gate 2 | 审核 | 主理人逐项复核 omp/OmpBuddy 契约，写入 PRD §5 审核修订（11 条）并同步修订 R1/R2/R3/R4/R8/R13/R15 正文；建立本进度文件 | — |
| 2027-01-02 | R1 | Gate 3 | 开始实施工作区授信/受限模式 | — |
| 2027-01-02 | R1 | Gate 3 | 工程师子代理完成实现；`npm run typecheck`、`npm test`（332 pass）、`npm run build:debug`、`npm run build:prod` 通过 | — |
| 2027-01-02 | R1 | Gate 4 | 隔离 `OB_HOME` + mock SSE + CDP 实机：阶段 A–F 全过（受限内核 flags、AGENTS 排除、bash 禁用、项目扩展不加载、项目设置 provenance 为空、横幅/盾牌、解除限制恢复、新分组信任弹窗默认受限/取消回滚、运行中切换确认与无残留内核）；截图确认横幅布局完整 | — |
| 2027-01-02 | R1 | Gate 5 | 自审修复：信任弹窗默认焦点、横幅解除确认 Escape/取消焦点、取消新建分组不再误弹成功 toast；复跑四项检查与实机 A–F 通过；提交 `fe8a47b` | `fe8a47b` |
| 2027-01-02 | R2 | Gate 3 | 开始实施编辑前自动备份与文件版本恢复（工程师子代理 EngineerR2） | — |
| 2027-01-02 | R2 | Gate 3 | 工程师子代理完成实现；`npm run typecheck`、`npm test`（342 pass）、`npm run build:debug`、`npm run build:prod` 通过 | — |
| 2027-01-02 | R2 | Gate 4 | 隔离 `OB_HOME` + mock SSE + CDP 实机：阶段 A–F 全过（扩展安装/默认 config、write/edit 备份 manifest 与 files、diff 与恢复覆盖/新文件删除及预览刷新、运行中恢复拒绝+按钮禁用、exclude/too-large/prune 标记、设置清空全部）；覆盖 omp 默认 sloppy edit 头；截图确认版本列表/diff/清理列表/设置卡片 | — |
| 2027-01-02 | R2 | Gate 5 | 自审修复：单会话备份上限校验对齐 UI 500 MiB；已清理条目并发读取不再误弹错误 toast；复跑四项检查与实机 A–F 通过；提交 `7bfcb33` | `7bfcb33` |
| 2027-01-02 | R3 | Gate 3 | 开始实施会话归档/取消归档（工程师子代理 EngineerR3） | — |
| 2027-01-02 | R3 | Gate 3 | 工程师子代理完成实现；`npm run typecheck`、`npm test`（346 pass）、`npm run build:debug`、`npm run build:prod` 通过 | — |
| 2027-01-02 | R3 | Gate 4 | 隔离 `OB_HOME` + mock SSE + CDP 实机：阶段 A–F 全过（右键归档、已归档视图与徽标计数、取消归档、重启持久化、打开已归档发送自动取消归档、运行中归档禁用 title、批量归档跳过 working 并 toast、永久删除与空态、非法 IPC 拒绝）；截图确认已归档页与禁用菜单 | — |
| 2027-01-02 | R3 | Gate 5 | 自审通过：meta 保留/清理、运行过滤、自动取消归档、批量跳过与删除流程核对；复跑四项检查与实机 A–F 通过；提交 `3d3a206` | `3d3a206` |
| 2027-01-02 | R4 | Gate 3 | 开始实施应用内文件编辑/保存/重命名（工程师子代理 EngineerR4） | — |
| 2027-01-02 | R4 | Gate 3 | 工程师子代理完成实现；`npm run typecheck`、`npm test`（353 pass）、`npm run build:debug`、`npm run build:prod` 通过 | — |
| 2027-01-02 | R4 | Gate 4 | 隔离 `OB_HOME` + CDP 实机：阶段 A–F 全过（编辑/Tab/原始-修改/Ctrl+S、冲突覆盖与重载、dirty 确认与草稿恢复/丢弃、树/预览重命名与保存/放弃流程、标签与历史版本同步、只读原因、IPC 越界/超限/冲突/重名/跨目录）；截图确认编辑态/冲突条/草稿条/重命名弹层 | — |
| 2027-01-02 | R4 | Gate 5 | 自审修复：所有切换激活路径（树打开文件/新标签/单例标签/历史版本/图片）统一走 dirty 三键确认；复跑四项检查与实机 A–F 通过；提交 `970faa52` + `f7b80d96` | `970faa52` |
| 2027-01-02 | R5 | Gate 3 | 开始实施消息级回退/重放（工程师子代理 EngineerR5） | — |
| 2027-01-02 | R5 | Gate 3 | 工程师子代理完成实现；`npm run typecheck`、`npm test`（358 pass）、`npm run build:debug`、`npm run build:prod` 通过 | — |
| 2027-01-02 | R5 | Gate 4 | 隔离 `OB_HOME` + mock SSE + CDP 实机：阶段 A–D 全过（操作按钮/确认文案、回退后历史/输入框/焦点/leaf、重复文本 U3 重新生成当前分支 A3_PRIME、运行中禁用、分叉新会话原会话保留、session_busy/entry_not_found 错误码）；截图确认操作区与分叉会话 | — |
| 2027-01-02 | R5 | Gate 5 | 自审修复：实测 `get_branch_messages` 含废弃分支条目，新增 `filterBranchMessages` 按 `get_entries` leaf 父链过滤并补单测，实机重复文本 U3 场景验证不误绑旧分支；复跑四项检查（359 pass）与实机 A–D 通过；提交 `2c74ff78` | `2c74ff78` |
| 2027-01-02 | R6 | Gate 3 | 开始实施个性化中心（工程师子代理 EngineerR6） | — |
| 2027-01-02 | R6 | Gate 3 | 工程师子代理完成实现；`npm run typecheck`、`npm test`（367 pass）、`npm run build:debug`、`npm run build:prod` 通过 | — |
| 2027-01-02 | R6 | Gate 4 | 隔离 `OB_HOME` + mock SSE + CDP 实机：4 风格卡片与 systemPrompt 热更新、APPEND/PERSONALITY 标记在新会话 systemPrompt 生效与恢复、欢迎语开关、项目级 APPEND 提示、IPC 非法 kind/超限/大文件读取；截图确认个性化面板/关闭风格/覆盖提示/欢迎语 | — |
| 2027-01-02 | R6 | Gate 5 | 自审确认白名单路径/64 KiB 校验/原子写/错误保留草稿与 >64 KiB 仅可重置；记录提示词重建与项目覆盖偏差；复跑四项检查与实机通过；提交 `4dce4c27` | `4dce4c27` |
| 2027-01-02 | R7 | Gate 3 | 实现 runningSendMode 设置、纯逻辑 helpers、Composer 运行中按钮/Enter、App queuePrompt 模式命令、通用设置单选卡片与 14 份语言；`npm run typecheck`、`npm test`（371 pass）、`npm run build:debug`、`npm run build:prod` 通过 | — |
| 2027-01-02 | R7 | Gate 4 | 隔离 `OB_HOME` + mock SSE + CDP 实机：默认 follow_up Enter/按钮排队与移除、回合不打断、回合后送达；设置切 steer 持久化并重载；steer 按钮点击 chip 与模型收到插话、Shift+Enter 不排队、空闲 Enter 正常；截图确认通用设置卡片与 steering chip | — |
| 2027-01-02 | R7 | Gate 5 | 自审确认空输入/内核未就绪不发送、失败保留输入、菜单/IME/Shift+Enter 优先路径、队列 chip 既有逻辑不回归；复跑检查与实机通过；提交 `92531a62` | `92531a62` |
| 2027-01-02 | R8 | Gate 3 | 开始实施预览格式补齐（工程师子代理 EngineerR8） | — |
| 2027-01-02 | R8 | Gate 3 | 工程师子代理完成实现（media 分支/协议/token/Range、CSP、plugins、预览组件与兜底、14 份语言、tests/file-preview）；typecheck、npm test（378 pass）、build:debug/prod 通过；lead 将样式移入 right-panel.css | — |
| 2027-01-02 | R8 | Gate 4 | 隔离 OB_HOME + CDP 实机 debug 与 prod 双跑：协议 200/206/416/404 与 Range 头、Markdown 预览/源码/编辑保存、HTML 沙箱样式与脚本阻断（OOPIF 检查）、WAV/MP4 元数据、PDF 内嵌查看器、损坏/大媒体/二进制/过大兜底与系统打开按钮；截图确认 Markdown/HTML/视频/PDF；实测补 connect-src ompbuddy-file: | — |
| 2027-01-02 | R8 | Gate 5 | 自审确认 token 路径/symlink 复验、TTL 滑动续期、流式 Response 背压、HTML 无 allow-scripts/allow-same-origin、webview 加固未改；复跑四项检查（378 pass）与 debug+prod 实机通过；提交 `1bab93dc` | `1bab93dc` |
| 2027-01-02 | R9 | Gate 3 | 开始实施字号 + 简洁模式（工程师子代理 EngineerR9） | — |
| 2027-01-02 | R9 | Gate 3 | 工程师子代理完成实现（settings 归一化/校验、appearanceScale、App 乐观保存回滚、AppearancePanel 控件、CSS zoom/compact、menu effectiveZoom 与 Sidebar/ModelPicker/CliSessionView 坐标、tests/appearance-scale）；typecheck、npm test（387 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R9 | Gate 4 | 隔离 OB_HOME + mock 工具调用 + CDP 实机：6 档 zoom/持久化、简洁模式 5 类间距实测降幅与恢复、1024 无溢出、zoom 下标题栏/侧栏/右栏右键菜单定位、保存失败回滚与恢复、完整重启持久化、xterm 终端适配与输入回显；截图确认 6 档与简洁模式；发现并修复右栏文件树右键菜单坐标未除以 zoom | — |
| 2027-01-02 | R9 | Gate 5 | 自审确认非法值回退/校验、请求序号防竞态、滚动/菜单/弹窗在 zoom 下不越界、xterm 回归；复跑四项检查（387 pass）与实机通过；提交 `3a9b4a4f` | `3a9b4a4f` |
| 2027-01-02 | R10 | Gate 3 | 开始实施桌面常驻（工程师子代理 EngineerR10） | — |
| 2027-01-02 | R10 | Gate 3 | 工程师子代理完成实现（electron/desktop 控制器、main 关闭拦截/原生对话框/托盘/自启/防休眠/通知门控、store 设置与校验、DesktopSettingsPanel、preload/bridge/types、14 份语言、tests/desktop-resident、package 托盘图标）；typecheck、npm test（393 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R10 | Gate 3 | 自审修复：DesktopSettingsPanel 改为接收已保存 settings 且 SettingsModal 同步桌面字段到 draft（防止覆盖其他分区未保存修改/开关回弹）；dev 开机自启参数由 process.argv[1] 改为 app.getAppPath()（修复带 Chromium 开关启动时注册表写入错误路径）；补充通知门控/托盘新建任务日志；新增控制器假 Electron 运行时单测；typecheck、npm test（395 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R10 | Gate 4 | 隔离 OB_HOME + mock SSE + CDP 实机（r10-live.mjs，原生对话框用 Orca computer UIA 点击）：设置面板控件/状态、closeBehavior=quit 空闲退出、托盘创建/隐藏/second-instance 恢复、auto-launch 注册表写入与清理及 effective 状态、防休眠 active/inactive、原生关闭提示三选项（取消/最小化后台/退出并停止，退出后内核进程数 0）、重启持久化、通知禁用抑制/启用显示；截图确认桌面设置面板与自启状态；实测两次通过（104s），注册表清理确认无残留 | — |
| 2027-01-02 | R10 | Gate 5 | 自审确认关闭动作优先级（quitting→busy→tray→quit）、托盘销毁/隐藏恢复、原生对话框 busy 防重入、自启 dev/packaged 参数、powerSave 防重复与退出释放、通知门控与设置 draft 同步；复跑 typecheck、npm test（395 pass）、build:debug/prod 与最终代码实机通过；提交 `d32f3fe9` | `d32f3fe9` |
| 2027-01-02 | R11 | Gate 3 | 开始实施快捷键设置 + 全局快捷键（工程师子代理 EngineerR11） | — |
| 2027-01-02 | R11 | Gate 3 | 工程师子代理完成实现（src/lib/shortcuts 注册表/解析/冲突/回退、electron/shortcuts 全局控制器、ShortcutsPanel 捕获/冲突/恢复默认/状态、App keydown 注册表化、store shortcuts 归一化/校验、main globalShortcut 注册/重注册/status IPC、preload/bridge/types、14 份语言、tests/shortcuts）；typecheck、npm test（408 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R11 | Gate 4 | 隔离 OB_HOME + mock SSE + CDP 实机（r11-live.mjs）：快捷键面板/默认值/捕获态/纯字符拒绝/Esc 取消/冲突错误/保存仅非默认项、Ctrl+Shift+F 生效 Ctrl+K 失效、Backspace 重置、全部恢复默认、Ctrl+K/B/Shift+B/,/N/W 与 .xterm 跳过、R10 close-to-tray 联动；系统输入热键隐藏/显示、WorkBuddy 占用默认 Shift+Alt+W 失败状态、Ctrl+Alt+W 成功注册、占用助手失败状态、重启持久化与全局热键恢复；截图确认面板/捕获/冲突/全局失败/持久化；发现并修复测试夹具 setup-state 与 closeBehavior 状态同步问题 | — |
| 2027-01-02 | R11 | Gate 5 | 自审确认绑定校验（修饰键/F1–F12/禁止纯字符）、平台 Mod 语义与冲突等价、resolveShortcuts 冲突回退、捕获阶段阻止 Electron/App 快捷键、设置保存仅存非默认项、全局热键注销/重注册/失败保留设置、toggleMainWindow 与 R10 托盘联动；复跑 typecheck、npm test（408 pass）、build:debug/prod 与实机通过；提交 `a2717bd7` | `a2717bd7` |
| 2027-01-02 | R12 | Gate 3 | 开始实施存储清理（工程师子代理 EngineerR12） | — |
| 2027-01-02 | R12 | Gate 3 | 工程师子代理完成实现（electron/storage 纯函数/用量收集/逐项清理/错误收集、main storage usage/clear IPC 串行队列与白名单、StorageCleanupCard、SettingsModal 数据分区集成与 R2 统计刷新、preload/bridge/types、14 份语言、tests/storage-cleanup）；typecheck、npm test（418 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R12 | Gate 4 | 隔离 OB_HOME + CDP 实机（r12-live.mjs）：预置日志/5 份模型备份+last-good/会话备份/崩溃转储夹具，核对卡片总占用与四分类用量和磁盘一致；逐项清理 logs/model-backups/file-backups(确认文案)/crash-dumps，验证保留规则、toast 释放大小、占用刷新、R2 备份统计刷新；锁定文件失败路径行内错误+其他文件清理+解锁重试；确认会话文件/models.yml/settings.json/last-good/config.json 未删；截图确认卡片初始/错误/清理后 | — |
| 2027-01-02 | R12 | Gate 5 | 自审确认 7 天严格早于边界与目录跳过、模型备份 mtime/savedAt 排序与 last-good 保护、R2 config.json 保留、IPC sender 校验/id 白名单/串行清理、清理中禁用与错误行；复跑 typecheck、npm test（418 pass）、build:debug/prod 与实机通过；提交 `114e530c` | `114e530c` |
| 2027-01-02 | R13 | Gate 3 | 开始实施按轮 / 本会话变更过滤（工程师子代理 EngineerR13） | — |
| 2027-01-02 | R13 | Gate 3 | 工程师子代理完成实现（electron/backups backupPathsForSession + backups:paths IPC、src/lib/changesFilter、ChangesTab 范围分段/计数/提示/空态/选择联动、RightPanel 传 sessionId、preload/bridge/types、14 份语言、tests/changes-filter）；typecheck、npm test（423 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R13 | Gate 3 | lead 自审修复：渲染进程 filterGitChanges 平台默认兼容 navigator.platform 且 ChangesTab 显式传 PLATFORM（Windows 大小写不敏感）；typecheck、npm test（423 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R13 | Gate 4 | 隔离 OB_HOME + mock 两轮 write/edit + git 夹具 + CDP 实机（r13-live.mjs）：无会话按钮禁用、manifest round 记录、backupPaths IPC 校验与集合、全部/本会话/上一轮计数与行集合、提示行、过滤下暂存/取消暂存、切换会话重置全部、清空备份空态、过滤状态下提交全量 4 文件；截图确认全部/上一轮/空态 | — |
| 2027-01-02 | R13 | Gate 5 | 自审确认 lastTurn 仅取最大 round 且无 round 不计入、去重保序、pruned 记录仍有效、Windows 大小写/分隔符归一、错误 toast 回退全部、过滤仅影响展示且 stage/commit 用完整列表；复跑 typecheck、npm test（423 pass）、build:debug/prod 与实机通过；提交 `04b1d174` | `04b1d174` |
| 2027-01-02 | R14 | Gate 3 | 开始实施 MCP 工具级开关 + 工具数预警（工程师子代理 EngineerR14） | — |
| 2027-01-02 | R14 | Gate 3 | 工程师子代理完成实现（新扩展 ompbuddy-tool-policy.js、Bun helper mcp-tool-helper、electron/mcp-tool-policy、capabilities meta 工具缓存/toolNames、tools/tool-policy IPC、CapabilitiesView 工具面板/统计条/警告/徽标、14 份语言、tests/mcp-tool-policy）；typecheck、npm test（431 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R14 | Gate 4 | 隔离 OB_HOME + Node stdio MCP 夹具 + mock（独立端口 18185/9285，避免与其他实测会话冲突）+ CDP（r14-live.mjs）：连接器添加/工具刷新缓存/统计条未知与正常、取消勾选 fail 写 minted 策略/徽标/复选框、禁用后请求工具表与 dumpTools 去 fail 留 echo、强制调用不触达服务器、重新启用恢复并可执行、回合中禁用触发 tool_call 禁用原因拦截、下一轮移除、默认 tools.commands=true 路径验证、41 工具警告文案与样式、离线刷新失败保留缓存、损坏策略回退；截图工具列表/禁用/警告/离线失败 | — |
| 2027-01-02 | R14 | Gate 5 | 自审确认 createMCPToolName 由 vendored tool-bridge 计算（含 >64 截断 hash）、扩展 mtime 缓存与 removedBySession 幂等、setActiveTools 失败不阻塞、策略写入原子且损坏回退、meta 保留未知字段、刷新失败不清缓存、helper 失败不写半成品、IPC isMainSender/参数校验/500 上限；复跑 typecheck、npm test（431 pass）、build:debug/prod 与实机通过；提交 `eadb3eb2` | `eadb3eb2` |
| 2027-01-02 | R15 | Gate 3 | 开始实施安全中心简化版（工程师子代理 EngineerR15） | — |
| 2027-01-02 | R15 | Gate 3 | 工程师子代理完成实现（electron/omp/approval-helper bun:sqlite、electron/security helper 队列/超时、files:pick-directory 与 security:grants:list/clear IPC、preload/bridge/types、src/lib/securityCenter、SecurityCenterPanel 三块面板/确认/重试、SettingsModal permissions 集成、14 份语言、tests/security-center）；typecheck、npm test（438 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R15 | Gate 4 | 隔离 OB_HOME + mock（独立端口 18187/9286）+ CDP（r15-live.mjs）：审批模式卡片保留、三块面板/范围说明、缺失 db 空态与清除 0 成功不建库、加载既有 browser allow、bash deny 保存与内核拒绝执行、read allow/默认增删保留未知键、原生目录选择器添加受限文件夹/保存/写入审批 Approve/移除保存/重载内核后免审批写入、always-ask-cached 记住文件授权生成 db 行、列表展示/内存提示/清除确认/清空 DB 与 UI；截图三块面板与清除后空态 | — |
| 2027-01-02 | R15 | Gate 5 | 自审确认 helper 缺失 db/无 grants 表按 0 成功、只读列表/读写清空、Windows 锁与损坏错误上报、helper 串行队列与 60s 超时、IPC isMainSender/目录 picker 取消、前端绝对路径校验与去重、保存未知键保留、清除确认与刷新；复跑 typecheck、npm test（438 pass）、build:debug/prod 与实机通过；提交 `75490afc` | `75490afc` |
| 2027-01-02 | R16 | Gate 3 | 开始实施 Git URL 克隆新建任务（工程师子代理 EngineerR16） | — |
| 2027-01-02 | R16 | Gate 3 | 工程师子代理完成实现（src/lib/gitClone 与 electron/git-clone 双份纯逻辑、electron/git cloneGitRepo、main workspaces:clone IPC + 串行队列 + settings 持久化、preload/bridge/types、CloneRepoDialog、NewTaskView 下拉入口与 trust 后选择、14 份语言、tests/git-clone）；typecheck、npm test（443 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R16 | Gate 4 | 隔离 OB_HOME + 本地 bare git 夹具（demo.git/slow.git，独立端口 9288）+ CDP（r16-live.mjs）：弹窗字段/说明/目标路径、空/-/ext::/ftp 内联错误不关窗且不改 settings、目标已存在拒绝且保留 marker、缺失仓库 stderr 摘要与部分目录清理、file:// 成功克隆 + 复制内容 + settings 更新 + toast + 信任对话框默认受限 + 确认后选中、慢仓库 busy 文案/禁用 + 取消关窗后后台完成与 toast/信任框/选中、重开弹窗干净；截图弹窗/错误/信任/选中；lead 修正 NewTaskView 不在信任确认前提前选中已克隆工作区（信任确认回调负责选中） | — |
| 2027-01-02 | R16 | Gate 5 | 自审确认 URL 校验拒绝空、`-` 注入、ext::、空白换行、ftp/javascript、超长，参数数组带 `--` 分隔、GIT_TERMINAL_PROMPT=0、10 分钟超时、目标已存在先拒绝、失败清理部分目录、stderr 尾部 400 且去 userinfo、Git 缺失错误透传、IPC isMainSender + 类型校验 + 模块队列 + settings 去重、弹窗内联错误/可重试、关闭弹窗后台继续不更新已卸载状态、信任取消沿用 R1 回滚；复跑 typecheck、npm test（443 pass）、build:debug/prod 与实机通过；提交 `31704a84` | `31704a84` |
| 2027-01-02 | R17 | Gate 3 | 开始实施闲置能力清理（工程师子代理 EngineerR17） | — |
| 2027-01-02 | R17 | Gate 3 | 工程师子代理完成实现（electron/capability-usage 使用记录/防抖原子写/纯匹配函数、main 与 automations runner 的 frame/prompt 接入、capabilities:usage IPC、preload/bridge/types、src/lib/capabilityIdle、IdleCapabilityDialog、CapabilitiesView 工具栏与顺序停用、14 份语言、tests/capability-idle）；typecheck、npm test（455 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R17 | Gate 4 | 隔离 OB_HOME + mock（独立端口 18188/9290/9291）+ 夹具 MCP 服务器 + 配置隔离宿主技能与内置专家（r17-live.mjs）：`/skill:new-skill hi` + mock 调用 mcp__demo_echo → usage 文件记录 skill:new-skill/connector:demo；能力中心打开闲置清理：默认 30 天恰列 old-skill/unused（安装后未使用、40 天、默认全选），7/30/90 阈值切换与 90 天空态，确认取消不生效、确认后顺序停用 → toast「已停用 2 项，失败 0 项」+ 对话框关闭 + 快照/config/mcp.json 生效 + 能力中心技能/连接器行 is-disabled；损坏 usage 文件回退 installedAt 列出 4 项仍可用；截图 5 张 | — |
| 2027-01-02 | R17 | Gate 5 | 自审确认 usage 文件缺失/损坏/非 v1 回退空、1s 防抖原子写+before-quit flush、只记录 tool_execution_start 且 mcp__ 前缀最长匹配、/skill: 与 skill:// 精确名称匹配且只写已知技能、frame 监听含主内核与自动化 runner、prompt 在主内核 command/自动化 prompt 记录、IPC isMainSender、分类仅 enabled、阈值含边界、排序与未知置顶、确认框取消/确认、单项失败继续并汇总、刷新快照、无新增设置字段；复跑 typecheck、npm test（455 pass）、build:debug/prod 与实机通过；提交 `1a70458f` | `1a70458f` |
| 2027-01-02 | R18 | Gate 3 | 开始实施参照 Skill / 专家创建提示（工程师子代理 EngineerR18） | — |
| 2027-01-02 | R18 | Gate 3 | 工程师子代理完成实现（src/lib/capabilityTemplates 纯模板 3 技能+2 专家与 buildPrompt、CapabilityTemplateDialog 展开/复制/在新任务中使用/关闭、CapabilitiesView 技能/专家 tab「用 AI 创建」按钮与 dirs 缺失禁用、App startTaskWithPrompt 预填新建任务、7 份渲染语言、tests/capability-templates）；lead 补导出 buildPrompt(template, ctx) 并接入弹窗；typecheck、npm test（466 pass）、build:debug/prod 通过 | — |
| 2027-01-02 | R18 | Gate 4 | 隔离 OB_HOME（独立端口 9292，r18-live.mjs）：技能 tab 3 模板标题/描述/折叠/绝对 skillsDir 目标与 frontmatter 要求、复制提示词剪贴板逐字一致 + toast「已复制」、在新任务中使用切换新建任务视图且输入框逐字预填、专家 tab 2 模板绝对 agentsDir 目标与工作流程/输出约定、复制一致、连接器 tab 无按钮、新建技能/新建专家既有编辑器回归；截图 4 张 | — |
| 2027-01-02 | R18 | Gate 5 | 自审确认模板唯一 id/标题/描述、buildPrompt 绝对路径与 name/description 要求且无未替换占位符、路径 join 归一化并保留中文/空格、workspace 可选上下文、只读 pre、剪贴板与展示使用同一 prompt 值、复制失败 toast 错误不破坏展示、在新任务中使用仅在回调提供时渲染并预填新任务输入后切视图、按钮 disabled/title 在 snapshot.dirs/agentDir 缺失时生效、连接器/扩展 tab 不显示、原新建流程未改；复跑 typecheck、npm test（466 pass）、build:debug/prod 与实机通过；提交 `d4078475` | `d4078475` |

## 7. 中断恢复说明

1. 读本文件 §2 总览表，找第一个非 `merged` 的轮次（或当前 `implementing`/`live-test`/`review` 轮次）。
2. 读 §6 最后几行日志与 `docs/prd-workbuddy-replication.md` 对应 R 节（含 §5 审核修订）。
3. 读 `git status` / `git log -3`，不要重做已完成的 gate。
4. 从该 Gate 继续；若 Gate 3 有未提交改动，先检查 diff 是否符合 PRD，再补齐验证。
5. 每完成一个 gate 立即更新 §2 状态与 §6 日志，再进入下一步。
