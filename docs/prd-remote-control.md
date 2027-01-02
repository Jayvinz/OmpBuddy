# OmpBuddy 远程控制 v1 需求文档（Android 远控桌面）

- 状态：实施基线（2027-01-02）
- 关联调研：`docs/plan-remote-control.md`
- 实现文档：`docs/impl-remote-desktop.md`（桌面端）；中继服务端见 https://github.com/Jayvinz/OmpBuddy-Relay ；Android 客户端见 https://github.com/Jayvinz/OmpBuddy-Android
- 协议/加密共享契约：本文件 §4（三端必须逐字节一致）
- 测试向量：`tests/fixtures/remote-noise-vectors.json`

---

## 1. 产品目标与范围

用户在 Windows/macOS/Linux 桌面运行 OmpBuddy；第一版通过原生 Android App，经自建香港 VPS 中继，远程查看会话、发送消息、停止任务、处理审批。桌面端仍是唯一执行环境与数据源；中继只转发端到端加密后的二进制帧，不存消息；手机不接触模型密钥、文件、设置、终端。

### 1.1 v1 必须交付

1. **后端中继（Go）**：单二进制 + Docker Compose + Caddy；`/healthz`、桌面 agent 注册、Android client 连接、按 `connId` 转发密文帧、注册密钥、限流/帧上限/慢客户端断开、无消息落盘。
2. **桌面端（Electron）**：设置页「远程控制」开关/中继地址/配对二维码/设备列表与撤销/重新生成；持久化桌面密钥与房间；Noise_XX 握手与白名单鉴权；方法白名单；会话快照/事件流/重放；与桌面渲染端同步会话切换和审批状态；开发环境测试钩子。
3. **Android 端（KMP + Compose）**：采用 Kotlin Multiplatform 结构，协议/加密/连接与状态机放 `commonMain` 共享模块，Android UI/前台服务/扫码放 app 模块；后续 iOS 复用 shared 并通过 expect/actual 补平台实现。功能：扫码或粘贴配对链接；设备密钥安全存储；前台服务保持连接与重连；工作区/会话列表；新会话；聊天（流式、历史分页、停止、排队/引导、队列移除/提升并区分 live-steered）；扩展状态/组件/标题/编辑器文本/打开链接；审批弹窗（select/confirm/input/editor/ask/form 结构化表单，计划审批展示计划全文）；自动化列表/运行记录查看、暂停/恢复、立即运行、取消运行与自动化审批；本地通知（审批、自动化审批、任务完成/失败）；解除配对。
4. **实测**：Android 模拟器（`emulator-5554`，API 28 x86_64）连接本机 Go 中继与真实 OmpBuddy 桌面进程，完成配对、列会话、新会话、发消息收到流式回复、停止、审批闭环。

### 1.2 v1 明确不做

远程桌面/屏幕控制、终端/CLI 会话、文件浏览/上传/下载、Git 操作、模型/Provider/设置修改、会话删除/重命名、附件与图片上传、自动化任务的新建/编辑/删除与 shell 命令编辑、模板/调度编辑、iOS、云端执行、离线推送（FCM/APNs）、中继存储 transcript。`form` 由桌面解析为结构化表单后下发，手机不直接渲染原始 HTML。

---

## 2. 用户故事与验收

| 编号 | 用户故事 | 验收标准 |
|---|---|---|
| U1 | 我在桌面设置里打开远程控制并生成配对码 | 设置页显示连接状态、二维码与可复制链接；5 分钟后二维码失效；再次生成使旧码失效 |
| U2 | 我用 Android 扫码/粘贴链接完成配对 | 手机显示桌面名称并进入会话列表；桌面设备列表出现新设备；同一配对码不能被第二台设备复用 |
| U3 | 我查看桌面所有会话并发起新会话 | 列表按工作区展示标题/状态/更新时间；CLI 会话不可打开；新会话创建后桌面 UI 同步切到该会话 |
| U4 | 我在手机上给会话发消息并看到流式输出 | 手机实时看到文本/思考/工具卡片更新；桌面同一会话同步显示；运行中可发送排队或引导 |
| U5 | 我停止正在运行的任务 | 手机点停止后回合结束，桌面与手机状态一致 |
| U6 | 桌面触发工具审批，我在手机上处理 | 手机弹出审批（命令/选项/风险提示）；选择后桌面弹窗同步消失，内核继续执行；桌面先处理时手机弹窗也消失 |
| U7 | 网络抖动后手机自动恢复 | 切 Wi-Fi/4G 或重启 App 后自动重连；未收到的事件通过 `session.resume` 补发，缺口大时回快照 |
| U8 | 我手机丢了或不再信任某设备 | 桌面撤销设备后该手机立即断开且重连被拒；重新生成后所有设备失效 |
| U9 | 我在桌面切换会话/新建会话 | 手机收到 `session.changed` 并提示/重载，不会继续向错误会话发送 |
| U10 | 我在 4 Mbps 香港 VPS 上使用 | 纯文本流式、审批正常；中继进程常驻内存 < 256 MB；无大帧/无限队列导致 OOM |

---

## 3. 三端职责与边界

```mermaid
flowchart LR
  subgraph Desktop["桌面端 OmpBuddy（Electron 主进程）"]
    RS["RemoteService<br/>配对/设备/Noise/方法路由/事件缓冲"]
    K["OmpKernel（每 workspace 一个）"]
    UI["Renderer 设置页/聊天/审批弹窗"]
    RS --- K
    RS --- UI
  end
  Relay["Go 中继 + Caddy TLS<br/>只转发密文"]
  Android["Android App<br/>Noise/会话/审批/前台服务"]
  RS ---|"WSS /v1/agent?th=sha256(room)"| Relay
  Relay ---|"WSS /v1/client/{room}"| Android
```

- 桌面端：唯一真相源。所有会话/内核/审批/状态持久化在桌面；远程方法只能调用白名单内的桌面能力。
- 中继：无状态（仅内存房间表）；不解析 Noise 载荷；不存消息；进程重启后桌面/手机自动重连。
- Android：纯客户端；只持有设备静态私钥、配对信息与当前会话视图；不缓存长期历史（仅内存分页）。

---

## 4. 共享协议与加密契约（v1）

> 三端实现必须严格遵循本节；修改需同时更新三端与测试向量。

### 4.1 配对

二维码/深链：`ompbuddy://pair?code=<base64url(JSON UTF-8)>`（base64url 无 padding）。

```json
{
  "v": 1,
  "relay": "wss://relay.example.com",
  "room": "<base64url 32 随机字节，43 字符>",
  "desktopKey": "<base64 标准 32 字节 X25519 公钥>",
  "pairSecret": "<base64url 32 随机字节，43 字符>",
  "expiresAt": 1767225600000,
  "name": "DESKTOP-XYZ",
  "proto": 1
}
```

> 官方默认中继地址为 `wss://ompbdc.atoken.tech`；桌面端未配置自定义地址时使用该默认值，设置页可改为用户自部署地址（清空保存回退默认）。中继服务端已拆分至独立仓库 https://github.com/Jayvinz/OmpBuddy-Relay ，Android 客户端见 https://github.com/Jayvinz/OmpBuddy-Android ；中继代码开源且不含任何密钥；`RELAY_REGISTRATION_KEY` 由部署方在服务端配置，用于注册门禁而非消息加密。官方发布构建可在打包时通过 `OB_OFFICIAL_REMOTE_REGISTRATION_KEY`（或本地 `.env.official`）注入官方密钥实现开箱即用，密钥不提交仓库且只发送给官方中继。

规则：
- `expiresAt = 生成时刻 + 5 分钟`；一次性，配对成功即失效；重新生成配对码使旧码失效。
- 桌面持久化 `room`（重启后已配对手机仍可重连）；仅「重新生成」时更换 `room` 并清空设备。
- 桌面持久化 X25519 静态密钥对；`desktopKey` 必须与持久化公钥一致。
- 手机首次配对生成并持久化自己的 X25519 静态密钥对；`deviceId = base64url(sha256(staticPublicKey)[0..16])`。
- 生产环境 `relay` 必须 `wss://`；本地开发/模拟器允许 `ws://`（`127.0.0.1`、`localhost`、`10.0.2.2`）。
- 配对成功后手机丢弃 `pairSecret`；后续重连不再携带。

### 4.2 握手与传输加密

协议：**Noise_XX_25519_ChaChaPoly_SHA256**（Noise Protocol Framework，protocol name 恰为 32 字节）。手机为 initiator，桌面为 responder。每次 WebSocket 连接都执行全新握手（新临时密钥），断线重连重新握手。

握手消息（payload 位于各消息末尾）：
1. `-> e`：msg1 payload 为空。
2. `<- e, ee, s, es`：msg2 payload 为空。
3. `-> s, se`：msg3 payload 为 UTF-8 JSON：`{"deviceName":"...","pairSecret":"<可选>","proto":1}`。首次配对必须带 `pairSecret`；已配对设备重连省略。

握手校验：
- 手机在解密 msg2 后必须校验桌面静态公钥等于 offer/本地保存的 `desktopKey`，不一致立即断开。
- 桌面解密 msg3 后：
  - 若客户端静态公钥在设备白名单：接受，忽略 `pairSecret`，更新 `name`/`lastSeenAt`。
  - 否则必须是首次配对：存在未过期、未使用的 offer，`proto === 1`，且 `pairSecret` 与 offer 常量时间相等；接受后登记设备并消费 offer。
  - 其余情况拒绝：向中继发送 `{"t":"drop","connId":"...","reason":"auth"}` 并清理连接状态。
- 握手完成：桌面发送加密事件 `server.ready`；手机收到后进入已连接状态。

传输层：
- 每条 WebSocket **二进制消息 = 一个 Noise transport message**；明文上限 65535 字节；Noise transport 使用空 AAD，发送/接收方向各自从 nonce 0 递增。
- 应用层 UTF-8 JSON；超过 48 KiB 时在 Noise 明文内分块（见 §4.4）。
- 实现要求：
  - 桌面端 Node `node:crypto`：X25519（JWK 或 PKCS8/SPKI raw）、ChaCha20-Poly1305（12 字节 nonce = 4 个 0 字节 + 8 字节小端计数器）、HMAC-SHA256、HKDF。
  - Android 端 BouncyCastle 纯 Java：X25519、ChaCha20Poly1305、HMac(SHA256)、HKDF。
  - 两端都必须通过 `tests/fixtures/remote-noise-vectors.json`：用向量中的静态/临时私钥完成握手，逐字节比对 msg1/msg2/msg3、handshakeHash、发送/接收密钥；并用向量密文验证 nonce 0/1 的传输加解密与篡改拒绝。

### 4.3 中继线协议

端点：
- `GET /healthz` → `200 application/json` `{"ok":true,"version":"...","proto":1}`。
- `WSS /v1/agent?th=<sha256_hex(room)>`（桌面 agent）。
- `WSS /v1/client/<room>`（Android client）。

Agent 连接流程：
1. 连接后 10 秒内发送文本帧：`{"t":"register","proto":1,"key":"<可选注册密钥>"}`。
2. 中继校验 `th`（64 位小写 hex）、`proto === 1`、若配置 `RELAY_REGISTRATION_KEY` 则常量时间比较 `key`。
3. 成功回 `{"t":"registered","proto":1}`；同一 `th` 新连接顶替旧连接（旧连接关闭码 `4000`）。
4. 失败关闭码：`4002` 参数非法、`4003` 鉴权失败、`1013` 过载。

Client 连接流程：
1. 校验 `room` 为 43 字符 base64url（解码后 32 字节）；非法 HTTP 404；无 agent 在线 HTTP 503；房间客户端已满 HTTP 503/429。
2. 升级 WebSocket 后发送文本帧：`{"t":"ready","connId":"<16 随机字节 base64url，22 字符>"}`。
3. 通知 agent 文本帧：`{"t":"open","connId":"..."}`。
4. 断开时通知 agent：`{"t":"close","connId":"..."}`；agent 断开时中继以 `1012` 关闭该房间全部 client。

二进制数据帧（中继只校验并转发，不解析载荷）：
```text
byte 0        : 0x01
byte 1        : connId 长度（1..64）
bytes 2..    : connId ASCII
剩余字节      : Noise 握手/传输消息
```
- agent → 中继：connId 必须属于该房间且存在；转发给对应 client。
- client → 中继：connId 必须等于该连接自己的 connId；转发给 agent。
- 单帧总字节上限默认 262144（`RELAY_MAX_FRAME_BYTES`）；非法帧关闭连接（1002/1008）。
- agent 控制文本帧：`{"t":"drop","connId":"...","reason":"auth"}` → 中继关闭对应 client（4003）并移除；`{"t":"ping"}` → 回 `{"t":"pong"}`。
- 其他文本帧：中继忽略或按协议错误关闭。

中继限制与可靠性：
- 每房间最多 8 个 client（`RELAY_MAX_CLIENTS_PER_ROOM`）。
- 每连接发送队列上限 64 帧或 1 MiB（`RELAY_MAX_QUEUE_FRAMES`）；溢出关闭慢接收方（1013）。
- 服务端每 20 秒 ping，60 秒无 pong 关闭；单连接独立 writer goroutine，禁止并发写。
- 不记录 room token、注册密钥、Noise 载荷；访问日志关闭或脱敏 `/v1/*`。

### 4.4 应用层信封与分块

```json
{"v":1,"kind":"req","id":"c-1","method":"sessions.list","params":{}}
{"v":1,"kind":"res","id":"c-1","result":{}}
{"v":1,"kind":"res","id":"c-1","error":{"code":"NOT_FOUND","message":"..."}}
{"v":1,"kind":"evt","event":"server.ready","seq":0,"data":{}}
{"v":1,"kind":"chunk","chunkId":"ch-1","index":0,"count":2,"data":"<base64 原始字节>"}
```

- `seq` 仅会话事件携带，从 1 递增；非会话事件省略。
- 请求 `id` 由手机生成，连接内唯一；响应必须匹配 `id`。手机请求超时：普通 30 秒，`session.send`/`session.new` 90 秒。
- 分块：序列化后的 UTF-8 JSON > 48 KiB 时，按 40 KiB 原始字节切块，逐块封装为 `kind:"chunk"` 信封（`data` 为 base64）；每块 JSON 必须 < 64 KiB。接收端按 `chunkId` 重组后解析原信封。分块信封本身不再嵌套分块。
- 未知 `kind`/`method` 返回 `BAD_REQUEST`；未知事件忽略。

错误码：`BAD_REQUEST`、`NOT_FOUND`、`BUSY`、`UNSUPPORTED_SESSION`、`UNAUTHORIZED`、`RATE_LIMITED`、`TOO_LARGE`、`INTERNAL`。

### 4.5 方法与事件

**方法白名单（v1）**

| 方法 | 参数 | 结果 |
|---|---|---|
| `ping` | `{}` | `{pong:true, ts}` |
| `workspaces.list` | `{}` | `{workspaces:[{id,name}]}` |
| `sessions.list` | `{}` | `{sessions:[{id,workspaceId,title,status,mode,updatedAt,running}]}` |
| `session.open` | `{sessionId, workspaceId}` | Snapshot（见下） |
| `session.history` | `{sessionId, workspaceId, beforeIndex?: number, limit?: number}` | `{messages: UiMessage[], nextBefore: number \| null}` |
| `session.new` | `{workspaceId, title?: string}` | Snapshot（新会话） |
| `session.send` | `{sessionId, workspaceId, text, mode?: "prompt"\|"followUp"\|"steer"}` | `{accepted:true}` |
| `session.abort` | `{sessionId, workspaceId}` | `{aborted:true}` |
| `session.queue.remove` | `{sessionId, workspaceId, queue:"steering"\|"followUp", message}` | `{removed:boolean}` |
 | `session.queue.promote` | `{sessionId, workspaceId, message}` | `{promoted:boolean}` |
 | `session.presentation.dismiss` | `{sessionId, workspaceId, kind:"openUrl"\|"editorText", id}` | `{dismissed:boolean}` |
 | `ui.respond` | `{sessionId, workspaceId, requestId, response}` | `{ok:true}` |
| `session.resume` | `{sessionId, workspaceId, lastSeq}` | `{mode:"events", events:[{seq,event,data}]}` 或 `{mode:"snapshot", snapshot:Snapshot}` |
| `automations.list` | `{}` | `{automations:[RemoteAutomation], pendingUi:[RemoteAutomationPendingUi]}` |
| `automations.runs` | `{automationId, before?: number, limit?: number}` | `{runs:[RemoteAutomationRun], nextBefore: number \| null}` |
| `automations.setStatus` | `{id, status:"active"\|"paused"}` | `{automation: RemoteAutomation}` |
| `automations.runNow` | `{id}` | `{run: RemoteAutomationRun}` |
| `automations.cancelRun` | `{runId}` | `{run: RemoteAutomationRun}` |
| `automations.ui.respond` | `{runId, requestId, response}` | `{ok:true}` |

- `workspaceId = base64url(sha256(workspacePathKey)[0..12])`；`workspacePathKey` 与桌面 `electron/store.ts` 的 `workspacePathKey` 一致（解析绝对路径、`\`→`/`、去尾斜杠、win32 小写）。
- `title` 空字符串表示未命名；`status` 取 `SessionInfo.status`；`running = status ∈ {working, planning, pending}`；`mode` 为 `"chat"|"cli"`；CLI 会话在 `session.open` 返回 `UNSUPPORTED_SESSION`。
- `session.open`/`session.new` 在目标 workspace 内核正流式运行其他会话时返回 `BUSY`；不会强制打断桌面任务。
- `session.send` 文本去空白后长度 1..20000；`mode` 默认 `prompt`；运行中 `followUp`/`steer` 分别映射内核 `follow_up`/`steer`。首次消息且会话标题为空时，桌面用共享 `deriveTitle` 设置标题。
- `session.queue.remove` 仅作用于当前会话内核；`message` 去空白后 1..20000 字符，`queue` 为 `steering` 或 `followUp`；映射内核 `remove_queued_message`，返回内核 `removed` 布尔值。`queuedMessages.liveSteered` 标记的引导消息内核无法移除，手机 UI 显示为“已注入”且不提供移除按钮。
 - `session.queue.promote` 仅作用于当前会话内核；`message` 去空白后 1..20000 字符；映射内核 `promote_queued_message`，返回内核 `promoted` 布尔值。
 - `session.presentation.dismiss` 清除当前会话快照中匹配 `id` 的 `openUrl` 或 `editorText` 提示；手机展示/应用后调用，避免重连或重建界面时重复弹出。返回是否命中。
- `ui.respond.response` 只允许键：`value`、`confirmed`、`cancelled`、`answers`、`data`；桌面强制 `type:"extension_ui_response"` 与 `id:requestId`；`requestId` 必须是当前未决且属于该 workspace/session，否则 `NOT_FOUND`。
- `session.history`：`beforeIndex` 表示从末尾跳过的消息数（默认 0），`limit` 默认 30、最大 50；返回按时间正序；`nextBefore` 为下一页参数，无更多时为 `null`。
- 自动化远程投影只读列表/运行记录并控制状态；不提供新建/编辑/删除、模板或调度编辑、shell 命令编辑。自动化仍继承桌面全局审批模式，远程响应走 `AutomationService.uiResponse(runId, requestId)`，不绕过审批。
- `automations.list` 最多返回 100 个任务且任务投影序列化总大小 ≤ 1 MiB；每个任务动作 prompt 截断至 4000 字符、shell 命令/预检命令至 2000 字符；不返回 `workspace` 绝对路径、`sessionFile` 或运行记录中的预检命令；工作区仅映射为 `workspaceId`/`workspaceName`。`pendingUi` 最多 10 条且序列化总大小 ≤ 512 KiB，超出预算先移除 `form` 再跳过放不下的请求。
- `automations.runs` 按创建时间倒序，`before` 为跳过条数（默认 0），`limit` 默认 20、最大 50；`output`/`error` 截断至 4000 字符，预检输出截断至 1000 字符；单页 runs 序列化总大小 ≤ 1.5 MiB，超预算时提前结束该页并按实际返回数量计算 `nextBefore`；`nextBefore` 为下一页参数，无更多时为 `null`。
- `automations.setStatus` 仅允许 `active`/`paused`；`automations.runNow` 在任务正在运行时返回 `BUSY`；`automations.cancelRun` 仅取消非终态运行；`automations.ui.respond.response` 只允许 `value`、`confirmed`、`cancelled`、`answers`、`data`，由桌面补 `id:requestId` 后交给自动化运行器；不存在/已处理/已结束返回 `NOT_FOUND`，运行中/忙返回 `BUSY`。

**Snapshot**

```json
{
  "session": {"id":"...","workspaceId":"...","title":"...","status":"completed","mode":"chat","updatedAt":1767225600000},
  "running": false,
  "model": "provider/model 或 null",
  "messages": [ /* UiMessage[]，最新一页，时间正序 */ ],
  "hasMore": true,
  "nextBefore": 30,
  "pendingUi": [ /* ExtensionUiRequest[] */ ],
  "queue": {"steering": [], "followUp": [], "liveSteered": 0},
  "presentation": {
    "statuses": {"phase": "Working"},
    "widgets": {"todo": {"placement": "aboveEditor|belowEditor", "lines": ["..."]}},
    "title": "可选扩展标题",
    "editorText": {"id": "...", "text": "可选最近一次预填文本"},
    "openUrl": {"id": "...", "url": "...", "launchUrl": "...", "instructions": "可选最近一次打开链接请求"}
  },
  "lastSeq": 12
}
```

**UiMessage（远程归一化）**

```json
{
  "key": "hist:0 或 live:<messageId>",
  "role": "user | assistant | toolResult | ...",
  "content": [
    {"type":"text","text":"..."},
    {"type":"thinking","thinking":"..."},
    {"type":"toolCall","id":"...","name":"bash","arguments":{}},
    {"type":"toolResult","toolCallId":"...","toolName":"bash","text":"...","isError":false}
  ],
  "timestamp": 1767225600000,
  "provider": "...",
  "model": "...",
  "stopReason": "...",
  "errorMessage": "...",
  "toolCallId": "...",
  "toolName": "...",
  "isError": false,
  "streaming": false
}
```

归一化规则（桌面 `electron/remote/normalize.ts`，与 `src/lib/messages.ts` 输出字段保持一致）：
- 原样保留 `text`/`thinking`/`toolCall`/`toolResult` 等块类型；`image` 块移除 `data`，改为 `{"type":"image","omitted":true}`；未知块原样保留但递归截断字符串。
- `text`/`thinking` 超过 16000 字符截断并追加 `…`；`toolResult` 文本超过 16000 字符同样截断；省略 `details`/`usage`。
- `toolResult` 消息的 `content` 中文本块归一化为 `{"type":"toolResult","toolCallId":...,"toolName":...,"text":...,"isError":...}` 简化块，便于手机渲染。
- `ExtensionUiRequest` 字段与 `src/lib/uiRequest.ts` 一致：`{id, method, title?, message?, options?, optionDetails?, initialIndex?, selectionMarker?, checkedIndices?, markableCount?, approval?, toolCallId?, parentToolCallId?, planFilePath?, planContent?, timeout?, placeholder?, secret?, prefill?, notifyType?, questions?, html?, form?, raw?}`；远程只发送 `select/confirm/input/editor/ask/form` 及 `cancel` 通知，`raw` 仅保留必要字段（`questions` 等），不含 `html` 全文时可截断至 8 KiB。
- `form` 请求由桌面共享解析器 `parseFormHtml`（`electron/shared/html-form.ts`，parse5）解析 `html` 后附带 `form` 结构化字段：`{sections:[{title,blocks:[{kind:"text"|"field"|"card",...}]}], fields:[...], hidden:[[name,value]], cards:[...]}`；`fields` 支持 `choice`（radio/checkbox/select、options、other、required）和 `text`（input/textarea、type、placeholder、rows、min/max/minLength/maxLength/pattern、required）。桌面在发送前对结构化表单做体积限制：字段/选项/卡片/隐藏项/区块数量超限，或任何提交相关字段（字段名、`type`、`value`、`pattern`、选项值、隐藏项名/值、卡片名）超过 4000 字符，或整体 JSON > 512 KiB 时，直接省略 `form` 让手机回退“请在桌面处理”，不截断提交值；仅展示用文本（标签、占位符、选项标签、文本块、卡片文案/按钮、区块标题）超 4000 字符时截断并追加 `…`。手机渲染结构化字段并提交 `ui.respond` 的 `{data}`；`html` 仅作兼容保留。表单校验仅警告不阻塞，手机端需提供“仍然提交”二次确认并允许桌面接受的邮箱/URL 值（如 `user@localhost`、`ftp://...`）。
- 带 `planFilePath` 的审批请求会附带 `planContent`（桌面仅读取该待决请求指定的计划文件，最多 32 KiB，超出截断并追加 `…`；读取失败则省略），供手机在批准前查看计划全文。

**事件**

| 事件 | `data` | 说明 |
|---|---|---|
| `server.ready` | `{desktopName, appVersion, proto:1, workspaces:[{id,name}]}` | 握手完成后的首个事件（无 seq） |
| `sessions.changed` | `{reason}` | 会话列表可能变化，手机刷新列表（无 seq，节流 500ms） |
| `session.changed` | `{workspaceId, sessionId, reason}` | 桌面切换/新建了该 workspace 当前会话；手机重载或提示（无 seq） |
| `automations.changed` | `{reason, ts}` | 自动化列表、状态或待审批请求变化；手机防抖刷新列表（无 seq） |
| `automation.notice` | `{kind:"waiting"\|"completed"\|"failed", title, body, ts}` | 自动化等待确认/完成/失败通知（无 seq；手机忽略 `waiting`，以 `pendingUi` 通知为准） |
| `turn.started` | `{workspaceId, sessionId}` | 内核 `agent_start`（带 seq） |
| `turn.finished` | `{workspaceId, sessionId, status:"completed"\|"failed"\|"aborted", error?}` | `prompt_result`/`session_settled`（带 seq） |
| `session.status` | `{workspaceId, sessionId, status, running}` | 状态变化（带 seq） |
| `session.title` | `{workspaceId, sessionId, title}` | 标题变化（带 seq） |
| `message` | `{workspaceId, sessionId, messageId, phase:"start"\|"update"\|"end", message: UiMessage}` | 流式消息全量快照（50ms 合并；带 seq） |
| `tool` | `{workspaceId, sessionId, toolCallId, toolName, phase:"start"\|"update"\|"end", args?, partialResult?, result?, isError?}` | 工具执行状态（50ms 合并 update；带 seq） |
| `queue.updated` | `{workspaceId, sessionId, steering:string[], followUp:string[], liveSteered:number}` | 队列快照（带 seq） |
| `extension.status` | `{workspaceId, sessionId, key, text?}` | 扩展状态；无 `text` 表示删除（带 seq） |
| `extension.widget` | `{workspaceId, sessionId, key, lines?:string[], placement?:"aboveEditor"\|"belowEditor"}` | 扩展组件；无 `lines` 表示删除（带 seq） |
| `extension.title` | `{workspaceId, sessionId, title}` | 扩展标题；空字符串清除（带 seq） |
| `extension.editorText` | `{workspaceId, sessionId, id, text}` | 扩展预填输入框（带 seq） |
| `extension.openUrl` | `{workspaceId, sessionId, id, url, launchUrl?, instructions?}` | 扩展请求打开链接（带 seq） |
| `ui.request` | `{workspaceId, sessionId, request: ExtensionUiRequest}` | 需要用户处理（带 seq） |
| `ui.resolved` | `{workspaceId, sessionId, requestId, by:"desktop"\|"mobile"\|"cancelled"\|"timeout"}` | 请求已处理/取消（带 seq） |
| `notice` | `{workspaceId, sessionId, level, message}` | 内核 `notice`/`extension_error` 等提示（带 seq） |

- 会话事件带 `seq`（顶层字段），每会话（`workspaceId:sessionId`）单调递增；桌面为每个会话保留最近 1000 条或 5 分钟环形缓冲。
- `session.resume`：缓冲覆盖 `lastSeq+1..seq` 时返回缺失事件；否则回新 Snapshot（等价 `session.open`）。
- `message` 合并：桌面每 50ms 对同一会话的待发 `message`/`tool` 更新合并一次；`start`/`end` 立即发送。
- 内核帧映射：`agent_start`→`turn.started`；`prompt_result`/`session_settled`→`turn.finished`；`message_start/update/end`→`message`；`tool_execution_start/update/end`→`tool`；`queue_update`→`queue.updated`（含 `liveSteered`，夹取到 `0..steering.length`）；`extension_ui_request`→`ui.request`/`ui.resolved`/`notice`，其中 `setStatus`/`setWidget`/`setTitle`/`set_editor_text`/`open_url` 分别映射为 `extension.status`/`extension.widget`/`extension.title`/`extension.editorText`/`extension.openUrl` 并维护快照中的 `presentation`（状态/组件最多 20 项、组件最多 100 行、单行 2000 字符；标题 500 字符；状态/组件/标题的序列化体积合计 ≤ 256 KiB，超出预算时裁剪新组件行或忽略放不下的更新；编辑器文本 ≤ 20000 字符、链接/说明 ≤ 4096/2000 字符，并保留在快照中直到手机通过 `session.presentation.dismiss` 清除；会话映射建立前的展示帧最多缓冲 50 条并在会话打开/映射时归属到目标会话）；`notice`/`extension_error`→`notice`；`session_info_update`→`session.title`。
- 桌面端从内核 `get_messages` 取历史；实时事件与桌面渲染端同时收到（桌面 `ompbuddy:frame` 不改变）。

### 4.6 安全要求

- 远程默认关闭；启用需桌面本地 UI 操作；中继只允许 `wss://`（开发除外）。
- 配对码 5 分钟过期、单次；`pairSecret` 常量时间比较；握手失败不泄露原因。
- 设备白名单按静态公钥；撤销立即断开对应连接；重新生成更换 room 并清空设备。
- 远程方法严格白名单 + 参数校验；不暴露设置/密钥/文件/Git 写/终端/截图/删除会话；不允许远程改审批模式。
- 审批必须显式用户操作；不自动批准；`ui.respond` 仅匹配当前 pending。
- 日志脱敏：不打印配对码、pairSecret、room token、注册密钥、Noise 载荷、消息正文。
- 中继：注册密钥、每 IP 连接限速（agent 与 client 各自默认 60 次/分钟）、全局房间上限、帧/队列/客户端上限、慢客户端断开、无消息落盘。

---

## 5. 非功能需求

- 性能：4 Mbps 下文本流式可用；中继单进程常驻内存目标 < 256 MB；事件 50ms 合并；快照分页 30 条；单帧明文 ≤ 64 KiB。
- 可靠性：桌面/手机断线自动重连（指数退避 1s→30s + 抖动）；中继重启后自动恢复；事件缓冲覆盖常见断线；缺口回快照。
- 兼容：Windows/macOS/Linux 桌面；Android 8.0+（minSdk 28，模拟器 API 28 实测）；Android 端基于 KMP 组织，iOS 端后续复用 `commonMain` 协议/加密/状态机（v1 仅保留 iosMain 占位 actual 与 target 配置，不做 iOS 实测）。
- 可维护：三端协议共享本节与 `tests/fixtures/remote-noise-vectors.json`；Go/Node/Kotlin 各有单元测试；无原生 Node 加密依赖。

---

## 6. 里程碑与验收门

| 阶段 | 内容 | 验收 |
|---|---|---|
| M0 后端 | Go 中继 + 部署文件 + 测试 | `go test ./...` 通过；模拟 agent/client 完成注册、转发、顶替、限流、错误码 |
| M1 桌面 | remote 模块 + IPC + 设置页 + 同步 | `npm run typecheck`、`npm test`、`npm run build:debug` 通过；远程单测覆盖握手/配对/方法/重放/审批 |
| M2 Android | Kotlin App + 单测 + APK | `./gradlew :app:testDebugUnitTest :app:assembleDebug` 通过；Noise 向量测试通过 |
| M3 实测 | 模拟器 + 本机中继 + 真实桌面 | 完成 U1–U7 冒烟；截图/日志留档；问题修复后复测 |
| M4 交付 | 全量检查 + 提交推送 | 桌面 `typecheck/test/build:debug/build:prod`、Go 测试、Android 单测/构建；提交并推送分支 |
