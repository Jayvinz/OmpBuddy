# OmpBuddy 远程控制（Android v1）调研与实现方案

- 状态：调研版；详细需求见 `docs/prd-remote-control.md`，桌面端实现见 `docs/impl-remote-desktop.md`；中继服务端与 Android 客户端已拆分至独立仓库（https://github.com/Jayvinz/OmpBuddy-Relay 、https://github.com/Jayvinz/OmpBuddy-Android）
- 日期：2027-01-02
- 范围：Android app 远控桌面 OmpBuddy；第一版只做「会话列表 / 读会话 / 发消息 / 停止 / 审批交互」，不做远程桌面、终端、文件管理、设置修改
- 部署目标：一台香港 VPS（4 核 / 8 GB / 4 Mbps），自建轻量中继
- 关联代码：`electron/main.ts`、`electron/preload.ts`、`electron/omp/kernel.ts`、`electron/sessions.ts`、`electron/store.ts`、`src/App.tsx`、`src/lib/messages.ts`、`src/lib/uiRequest.ts`、`src/bridge.ts`、`src/types.ts`、`scripts/build.mjs`、`scripts/package.mjs`、`tests/`

---

## 1. 结论摘要

采用 **「桌面端主动出站 + 自建盲转中继 + 端到端加密 + 原生 Android 客户端」**，与 Alma / Paseo / Orca 的远程模型一致，不采用 Claude Code 的云端托管模型，也不采用 OpenCode 的「反向隧道 + 本机 HTTP 服务」模型。

核心决策：

1. **执行与数据都在桌面端**。OmpBuddy 主进程仍是唯一真相源：会话、内核、模型密钥、文件、审批都不出电脑；手机只是加密的遥控器。
2. **中继只做密文转发，不落盘消息**。桌面与手机都主动连出 WSS 到中继；中继按房间路由二进制帧，不解析 E2EE 内容，不存会话记录。断线恢复由桌面端的事件环形缓冲 + `lastSeq` 重放完成。
3. **配对走一次性二维码/深链**：`ompbuddy://pair?code=...`，5 分钟过期、单次有效；二维码内含中继地址、房间令牌、桌面静态公钥、配对密钥；配对成功后桌面端登记手机静态公钥，可按设备撤销。
4. **E2EE 用 Noise_XX_25519_ChaChaPoly_SHA256**（首次配对在加密载荷里校验配对密钥，之后用设备静态公钥白名单鉴权）。桌面端可用 Node 22 内置 `crypto` 或 `@noble/*`；Android 端用 BouncyCastle 纯 Java 实现，避免 JNI/ABI 包袱。两端用同一套跨语言测试向量校验。
5. **中继用 Node 22 + TypeScript + `ws`**（无数据库、无 Redis），Caddy 自动 HTTPS，Docker Compose 部署在香港 VPS；单进程内存约 100 MB 级，4 核 8 GB 严重富余，4 Mbps 对纯文本流式输出足够。
6. **Android 用 Kotlin + Jetpack Compose**，OkHttp WebSocket，ZXing + CameraX 扫码，前台服务（`connectedDevice`）维持连接并本地通知；第一版不依赖 FCM/GMS，规避国内手机无 Google 服务的问题。
7. **v1 协议方法白名单**：工作区/会话列表、打开会话（分页快照）、发消息（prompt/follow_up/steer）、停止、审批响应；其余 IPC 能力（设置、模型密钥、文件、Git 写操作、终端、截图、删除会话）一律不暴露。

---

## 2. 本机同类产品调研

本机实测/可读代码版本：Claude Code 2.1.358（`claude.exe` + 官方文档）、Alma（桌面端 + `alma-relay` 开源协议文档 + `relay-setup` skill）、Paseo 0.21.5（daemon + `@getpaseo/relay`/`server` 源码）、Orca（`app.asar` 内 `remote-runtime`/`mobile-web` + CLI）、OpenCode v2.5.1（CLI + 官方文档）。

### 2.1 对比表

| 产品 | 拓扑 | 配对/鉴权 | 端到端加密 | 离线/重连 | 推送 | 对本项目的启示 |
|---|---|---|---|---|---|---|
| **Claude Code** | 本机进程只出站 HTTPS，注册到 Anthropic API 桥接；手机/网页经 claude.ai 连接 | claude.ai OAuth 订阅；短时多凭证；Trusted Devices（设备注册 + 18 小时内登录/生物识别）；组织策略 | 无（TLS 到 Anthropic，服务端可见并存储 transcript） | 服务端存 transcript，断线重连恢复；server 模式断网约 10 分钟退出；停服后 4 小时内可 `--continue`/`--session-id` 恢复 | Claude 手机 app 推送（完成/需决策） | server 模式（多会话、spawn 模式、容量上限）、二维码/链接、审批转发、推送、可信设备这些 UX 可借鉴；服务端存明文不适合自建隐私目标 |
| **Alma** | 桌面出站 WSS `/agent?th=sha256(token)`；手机经 `/c/<token>/…` 走 HTTP/WS 隧道；中继可自建（Docker / Cloudflare Workers） | 256 位连接码；二维码含路由 token + E2EE 密钥；可设 `RELAY_REGISTRATION_KEY` 限制注册；可重新生成/单设备移除；同 Wi-Fi 可直连回退 | 默认开启；`alma-relay-e2e/v1`：AES-GCM，每方向 64 位计数器，IV=4 零字节+计数器，带重放窗口；中继只看到密文 | 协议 2/3 流控与分块；`resume` 支持桌面断线后中继保留手机 socket 30 秒、每 socket 1 MiB 排队 | 中继代发 APNs/FCM（自建 relay 用不了官方 App 的推送密钥） | **最贴近本项目**：中继协议、流控、断线恢复、注册密钥、单设备撤销、部署方式都可直接借鉴；我们不需要它的 HTTP 隧道和 TURN/远程画面 |
| **Paseo** | 本机 daemon WS `127.0.0.1:6767`；出站连 `relay.paseo.sh:443/ws?serverId=&role=server|client`；中继为 Cloudflare Durable Objects（上游 Fly.io） | 二维码/链接含 `serverId` + daemon 静态公钥；可选 bcrypt 密码；daemon 密钥持久化在 `~/.paseo/daemon-keypair.json` | 默认 `Noise_NK_25519_ChaChaPoly_SHA256`（旧版 NaCl box 兼容）；记录帧有认证与序号；握手 1s 重试；每帧大小限制 | 控制 socket + 每客户端 data socket；中继为未连上的客户端缓存最多 200 帧；控制 socket 心跳/半开检测与重连 | daemon 调 Expo Push API（FCM/APNs），token 存本机 | 单 daemon 多客户端、Noise 握手与帧保护、QR 带公钥、密钥持久化、推送 token 存本机等做法可直接复用 |
| **Orca** | 本机 runtime server（默认 6768）；手机可直连 LAN/Tailscale 或走 Orca 云端 relay（需登录）；桌面 `orca serve` 可 headless | `orca://pair?code=base64url(json)`；offer v2 含 endpoint、deviceToken、publicKeyB64、scope、relay{directorUrl, cellUrl, relayHostId, inviteToken, inviteExpiresAt≤10 分钟, e2eeFraming:2}；`orca pair devices/revoke`；invite 单次、可 rotate | `orca-mobile-e2ee/v2`：hello/ready 交换 X25519 公钥与 32 字节 nonce，带上下文与 transcript 域分离；帧头含 32 字节 sessionId + 方向 + payloadKind + 64 位计数器，AES-256-GCM 或 XSalsa20 secretbox，AAD 绑定帧头 | 有连接/重连/心跳/背压状态机；`relay` 仅 mobile scope | 有移动通知事件与推送契约 | offer 字段校验、10 分钟上限、设备列表/撤销、E2EE v2 的计数器/AAD/重放防护、邀请单次使用；但 Orca 中继依赖其云账号，不适合我们直接照搬 |
| **OpenCode** | 本机 HTTP API + Web UI（默认 `127.0.0.1:49374`，Windows 28894）；`opencode pair` 生成一次性链接/二维码；`--remote` 经 OpenTunnel（`opentunnel.xyz`，可自建 `OPENTUNNEL_API`）暴露到公网 | 服务器密码（Basic auth / 会话 cookie，400 天）；一次性链接 5 分钟、单次使用；`--remote` 需确认暴露，流量端到端加密 + 服务器密码 | 传输层由 OpenTunnel 负责，应用层是服务器密码 | 本质是把本机 HTTP/WS 服务暴露出去，重连由客户端/隧道负责 | 手机 app 连接配对链接 | 一次性 5 分钟配对链接、二维码+粘贴链接双通道、确认暴露的交互；但「反向隧道 + 本机 HTTP 服务」攻击面更大、设备级撤销粒度弱，不作为首选 |

### 2.2 关键结论

1. **主流自建方案都是「出站连接 + 盲转中继」**：Alma、Paseo 都是桌面主动连出，手机连中继，中继按 token/房间转发；没有端口映射、没有公网入站端口。Claude 依赖 Anthropic 云，OpenCode 用隧道暴露本机 HTTP 服务，均不如前者适合「一台自建小 VPS + 自控隐私」。
2. **E2EE 是自建中继的必选项**：Alma 默认开启且文档明确「中继只看到密文」；Paseo 已从 NaCl box 迁移到 Noise NK（有重放保护）；Orca 的 E2EE v2 用 sessionId + 方向 + 计数器做 AAD，明确防重放/重排。我们应该从第一天就做 E2EE + 计数器/重放窗口，而不是先明文后补。
3. **配对凭证必须短时、单次、可撤销**：Orca invite ≤10 分钟且单次；OpenCode 5 分钟单次；Alma 可重新生成/移除单设备。QR 含长期密钥或长期 token 的设计要避免。
4. **桌面端必须能重放/快照恢复**：Alma 有 resume grace + 流控；Paseo 中继缓存有限帧；Claude 服务端存 transcript。OmpBuddy 不存中继，因此由桌面端维护有界事件环形缓冲 + `lastSeq`，缺口时直接发快照。
5. **OmpBuddy 的会话模型是「每 workspace 一个 `OmpKernel` 进程，进程内单会话」**（`open_session` 会切换内核当前会话），不像 Claude/Alma 的服务端多会话。远程切换会话时必须和桌面渲染进程同步，否则内核当前会话与桌面 UI 展示会分叉；这是本项目特有的关键约束（见 §5.4）。
6. **4 Mbps 只够文本/审批**：4 Mbps ≈ 500 KB/s，文本 token 流 + 工具事件足够；图片需压缩且限大小；远程画面/终端视频流（Alma 用 TURN 做 Remote Screen）明确不进 v1。

---

## 3. 推荐架构

```mermaid
flowchart LR
  subgraph Desktop["桌面端 OmpBuddy（Electron 主进程）"]
    UI["Renderer<br/>Settings / Chat / 审批弹窗"]
    RS["RemoteService<br/>配对 / 设备白名单 / 方法路由 / 事件缓冲"]
    K["OmpKernel（每 workspace 一个）"]
    S["sessions.ts / store.ts"]
    UI ---|"IPC（现有 + ompbuddy:remote:*）"| RS
    RS ---|"同一套核心操作"| K
    RS --- S
  end

  Relay["香港 VPS<br/>relay（Node/ws）+ Caddy TLS<br/>只转发密文，不落盘"]

  subgraph Phone["Android app（Kotlin/Compose）"]
    AUI["会话列表 / 聊天 / 审批"]
    AS["前台服务 + WebSocket"]
    AUI --- AS
  end

  RS ---|"WSS /v1/agent（桌面主动出站）"| Relay
  Relay ---|"WSS /v1/client/<token>（手机主动出站）"| AS
```

- **桌面端**：`electron/remote/` 新模块，由主进程持有；设置里开启后连中继。不开放任何本地监听端口。渲染进程只负责设置 UI（显示二维码、设备列表、撤销）和审批弹窗同步。
- **中继**：单个 Node 进程（`relay/` 独立小项目，自带 `package.json`/`Dockerfile`/`docker-compose.yml`/`Caddyfile`），无状态房间注册表 + 帧转发 + 限流；可加 `RELAY_REGISTRATION_KEY` 只允许自己的桌面注册房间。
- **Android**：原生 Kotlin + Compose；前台服务保持长连接，扫码配对，聊天/审批 UI；不依赖 GMS。

---

## 4. 协议设计（v1）

### 4.1 配对

桌面端在「设置 → 远程控制」点「配对新设备」时生成一次性 offer，存内存（不落盘）：

```json
{
  "v": 1,
  "relay": "wss://relay.example.com",
  "room": "<base64url 32B 随机房间令牌>",
  "desktopKey": "<base64 32B X25519 公钥>",
  "pairSecret": "<base64url 32B 一次性配对密钥>",
  "expiresAt": 1767...,
  "name": "DESKTOP-XYZ",
  "proto": 1
}
```

- 编码为 `ompbuddy://pair?code=<base64url(JSON)>`，同时展示二维码和可粘贴文本（长度 < 600 字符）。
- **TTL 5 分钟**（对齐 OpenCode 的 5 分钟；不超过 Orca 的 10 分钟上限）；使用一次即作废；再次点击「配对新设备」或「重新生成」使旧 offer 失效。
- 房间令牌只出现在二维码里；中继按 `sha256_hex(room)` 找桌面，不存原始令牌，访问日志关闭或脱敏路径。
- 桌面端持久化自己的静态 X25519 密钥对（`userData/remote/desktop-keypair.json`，0600；可用 Electron `safeStorage` 加密私钥，Linux 无 keyring 时降级为文件权限并提示）。
- 配对成功后桌面端保存：`deviceId`（手机静态公钥哈希前 16 字节 base64url）、`name`、`publicKey`、`pairedAt`、`lastSeenAt`。无需额外长期 token：后续连接直接用设备静态公钥白名单鉴权。

### 4.2 握手与加密

- **Noise_XX_25519_ChaChaPoly_SHA256**（`Noise_XX` 握手，无自定义密码学）。
  - 消息 3 的加密载荷：`{ pairSecret?, deviceName, proto }`。
  - 首次配对：桌面端尚未认识客户端静态公钥，仅当 `pairSecret` 与当前未过期 offer 常量时间相等且未使用过时接受，随后登记该静态公钥并清掉 offer。
  - 后续连接：桌面端在握手阶段校验客户端静态公钥必须在设备白名单内；不在则拒绝并关闭。
  - 每次连接都产生全新临时密钥，断线重连重新握手；连接内由 Noise CipherState 递增 nonce 防重放/篡改。
- 传输：每个 WebSocket **二进制消息 = 一个 Noise transport message**，明文 JSON UTF-8；单帧明文上限 64 KiB，超过用分块/分页。
- 实现：
  - 桌面端：Node 22 内置 `crypto`（X25519 / HKDF-SHA256 / ChaCha20-Poly1305 / SHA-256）或 `@noble/*` 纯 JS；不引入原生模块，避免 Electron 打包问题。
  - Android：BouncyCastle 纯 Java（X25519、ChaCha20-Poly1305、HKDF），无 JNI/ABI 负担。
  - 两端共用 `tests/fixtures/remote-noise-vectors.json`（含官方 Noise 向量 + 自生成跨端握手/帧向量）做单元测试；实现若无法通过向量，回退到 Orca v2 风格的显式 hello/ready + X25519 + HKDF + AES-256-GCM + 计数器 AAD（同样有本机生产实现参考）。

### 4.3 中继线协议

- 端点：
  - `GET /healthz` → `{ ok, version, proto: 1 }`
  - `WSS /v1/agent?th=<sha256_hex(room)>`：桌面 agent。首帧 JSON `{ "t": "register", "proto": 1, "key": "<可选注册密钥>" }`；中继回 `{ "t": "registered", "proto": 1 }`；错误关闭码：`4002` 房间哈希非法、`4003` 注册密钥错误、`4000` 被新连接顶替、`1013` 过载。
  - `WSS /v1/client/<room>`：手机 client。中继分配 `connId`（16B base64url），通知 agent `{ "t": "open", "connId": "..." }`，通知 client `{ "t": "ready", "connId": "..." }`。
- 数据帧（二进制，避免 base64 的 33% 带宽开销）：

  ```text
  [kind: u8 = 0x01][connIdLen: u8][connId: UTF-8][E2EE payload]
  ```

  - client → 中继 → agent；agent → 中继 → client；中继只校验长度和 connId 映射，不解析 payload。
  - 控制消息（JSON）只在中继 ↔ agent 之间：`open` / `close`（client 断开）/ `ping` / `pong`。
- 连接生命周期：
  - 同一房间只保留一个 agent；新 agent 顶掉旧 agent（`4000`，旧连接不自动重连循环）。
  - agent 断开：中继立即以 `1012` 关闭该房间所有 client，手机按退避重连。
  - client 断开：中继通知 agent `{t:"close", connId}`，桌面清理该连接状态。
  - v1 不做中继侧 resume/排队（保持中继无状态）；断线由应用层 `session.resume` + 桌面快照恢复。若实测握手+快照超过 2 秒，再按 Alma 的 `resume` 方案加 30 秒 grace（P1）。
- 限制（中继强制）：
  - 注册超时 10 秒；WS ping 20 秒 / 超时 60 秒。
  - 单帧上限 256 KiB（明文 64 KiB + Noise 开销 + 帧头）；每 client 待发队列上限 1 MiB，超限关闭 `1012`；每房间最多 8 个 client；每 IP 连接速率限制（如 30 次/分钟）。
  - 注册密钥校验（推荐在公网 VPS 启用）；房间哈希只存内存；不写消息日志；访问日志关闭 `/v1/client/*` 或脱敏。

### 4.4 应用层消息

加密后的 JSON 信封：

```json
{ "v": 1, "kind": "req" | "res" | "evt", "id": "c-1", "method": "...", "params": {}, "result": {}, "error": { "code": "...", "message": "..." } }
```

**方法（v1 白名单）**

| 方法 | 说明 |
|---|---|
| `server.info` | 握手后自动返回：桌面名、版本、平台、`proto`、能力位 |
| `workspaces.list` | 工作区列表：`{ workspaceId, name }`；`workspaceId = base64url(sha256(realpath).slice(0,12))`，不暴露绝对路径 |
| `sessions.list` | 复用 `listSessions()`：`sessionId`、`workspaceId`、`title`、`status`、`mode`、`updatedAt`、`running`；CLI 模式会话标记 `mode:"cli"` 并禁止打开 |
| `session.open` | `{ sessionId, workspaceId }` → 快照（见下）；内核 `open_session` + `get_state` + `get_messages`（分页） |
| `session.history` | `{ sessionId, before?, limit }` 取更早消息（默认 50 条/页） |
| `session.send` | `{ sessionId, text, mode?: "prompt" \| "followUp" \| "steer" }`；空闲用 `prompt`，运行中用 `follow_up`/`steer`；返回 `{ accepted: true }` |
| `session.abort` | `{ sessionId }` → 内核 `abort` |
| `ui.respond` | `{ requestId, response }` → 内核 `extension_ui_response`；按原 request method 校验字段，只允许处理当前未决请求 |
| `session.resume` | `{ sessionId, lastSeq }` → 返回环形缓冲内缺失事件；缺口过大则返回新快照 |
| `session.model.list/set` | P1：模型列表/切换（对应 `get_available_models`/`set_model`） |
| `session.new` | P1：在指定 workspace 新建会话（`new_session`） |

**会话快照**

```json
{
  "sessionId": "...",
  "workspaceId": "...",
  "title": "...",
  "running": false,
  "model": "provider/id",
  "messages": [/* 归一化后的 UiMessage，最新一页 */],
  "hasMore": true,
  "pendingUi": [/* ExtensionUiRequest 列表 */],
  "queue": { "steering": [], "followUp": [] },
  "lastSeq": 42
}
```

**事件（`evt`，按会话带 `seq`，`sessionKey = workspaceId:sessionId`）**

- `agent_start`、`prompt_result`、`session_settled`
- `message_start` / `message_update`（文本、thinking、工具参数增量；服务端 50 ms 合并一次，降低 4 Mbps 下帧数与电量消耗）/ `message_end`
- `tool_start` / `tool_update` / `tool_end`
- `ui_request`（含完整工具参数/问题文本/选项）、`ui_resolved`（桌面或手机任一方处理、或 `cancel`/超时后广播）
- `session_status`、`session_title`、`queue_update`、`kernel_exit`
- 分页/分块：单条消息或快照超过 64 KiB 时按 `{t:"chunk", id, index, count}` 分块（总计 ≤ 2 MiB），或直接分页。

**事件重放**

- 桌面 `RemoteService` 对每个已附加会话维护环形缓冲（如最近 1000 条事件或 5 分钟，先到为准）；事件 `seq` 单调递增。
- 手机重连后对当前会话发 `session.resume { lastSeq }`：缓冲覆盖则补发缺失事件；否则回新快照（`session.open` 等价）。无中继存储，隐私最好。

---

## 5. 桌面端（OmpBuddy）改造

### 5.1 新增模块

```text
electron/remote/
  protocol.ts        # 消息类型、白名单方法、手写校验（沿用仓库无校验库风格）
  crypto.ts          # Noise_XX 握手、帧加解密、密钥生成/持久化
  relay-client.ts    # 出站 WSS、注册、重连退避、心跳、connId 多路复用
  service.ts         # RemoteService：配对 offer、设备表、请求路由、事件缓冲、审批同步
  core.ts            # 从 main.ts 抽出的共享核心操作（IPC 与远程共用）
electron/shared/     # 无 Electron/DOM 依赖的纯函数（见 §5.3）
```

### 5.2 配置与 IPC

- `Settings` 增加非敏感字段：`remoteEnabled: boolean`、`remoteRelayUrl: string`（默认空；仅允许 `https://`/`wss://`，开发模式才允许 `http://`/`ws://`）。`store.ts` 的 `normalizeSettings` 做校验；默认关闭。
- 敏感数据放 `userData/remote/`：桌面私钥、设备公钥表、可选注册密钥；不写 `settings.json`。
- 新 IPC（`IpcResult<T>` 包装，`preload.ts`/`src/bridge.ts`/`src/types.ts` 同步）：
  - `ompbuddy:remote:status` → `{ enabled, relayUrl, connected, devices, pairing?: { url, expiresAt } }`
  - `ompbuddy:remote:set-enabled`、`ompbuddy:remote:set-config`（relayUrl + 可选注册密钥）
  - `ompbuddy:remote:pairing:create` → `{ url, qrDataUrl, expiresAt }`（QR 用 `qrcode` 依赖在渲染端或主进程生成）
  - `ompbuddy:remote:devices:list` / `ompbuddy:remote:devices:revoke`
  - `ompbuddy:remote:regenerate`（换房间令牌 + 清空所有设备，断开全部手机）
  - 事件 `ompbuddy:remote:changed`（状态/设备变化）
  - 事件 `ompbuddy:remote:ui-resolved` `{ workspace, requestId }`：手机处理审批后通知渲染端移除对应 `pendingUi`
- 渲染端：Settings 增加「远程控制」分区（开关、中继地址、配对新设备二维码 + 倒计时、已配对设备列表 + 撤销、重新生成）；沿用 `SettingsModal` 现有分区模式。审批弹窗复用现有 `PendingUi` 展示。

### 5.3 共享核心操作（关键重构）

当前会话操作逻辑大量在 `src/App.tsx` 和 `main.ts` 的 IPC 闭包里；远程服务不能走 Electron IPC，也不能依赖 React 状态。需要把「主进程可用的最小核心」抽出来：

1. **`electron/remote/core.ts`**（或 `electron/core.ts`）提供与现有 IPC 语义一致的函数，IPC handler 改为薄包装：
   - `listSessionsForUi()`（复用 `listSessions` + `statusStore`）
   - `ensureKernelForWorkspace(workspace)`（复用现有 `ensureKernel`，保留 `activeCli` 冲突处理与内核事件转发）
   - `openSessionForRemote(workspace, sessionId, dir)`：`open_session` + `get_state` + `get_messages`（分页）+ 归一化
   - `sendPromptForRemote(workspace, text, mode)`：移植 `sendPromptTo` 的关键语义（首次消息设标题、`prompt`/`follow_up`/`steer`、状态持久化）；内核事件仍走现有 `ompbuddy:frame` 推送渲染端，渲染端与手机同步更新
   - `abortForRemote(workspace)`、`respondUiForRemote(workspace, response)`
2. **纯函数共享**：把 `normalizeRawMessage`、`toUiMessage`、`parseUiRequest`、`deriveTitle`、`describeToolCall` 等无 DOM/React 依赖的逻辑及其纯类型从 `src/lib/messages.ts`、`src/lib/uiRequest.ts`、`src/types.ts` 抽到 `electron/shared/`（tsconfig.electron 的 `rootDir: "electron"` 可直接包含；渲染端用相对路径导入，Vite 会打包）。`src/lib/*`、`src/types.ts` 保留 re-export 以免大改调用点。避免 Android 端重复实现 omp 帧解析。
3. **审批同步**：
   - `RemoteService` 监听内核 `frame`：`extension_ui_request`（select/confirm/input/editor/ask/form 等）加入 pending 并推给手机；`cancel` 移除并广播 `ui_resolved`。
   - 手机 `ui.respond` → 校验 request 仍存在且属于该 workspace → `kernel.respondUi` → 广播 `ui_resolved` → 给渲染端发 `ompbuddy:remote:ui-resolved` 关闭桌面弹窗。
   - 桌面端 `ompbuddy:kernel:ui-response` handler 成功后通知 `RemoteService` 广播 `ui_resolved`，手机弹窗同步关闭。
   - 超时：若 request 带 `timeout`，桌面/手机两侧都按它清理；不自动替用户做任何批准。
4. **会话切换同步（本项目特有）**：`OmpKernel` 每个 workspace 同一时间只服务一个会话。远程 `session.open` 在 workspace 内切换内核会话后，必须：
   - 向渲染端发送 `ompbuddy:remote:session-opened { workspace, sessionId }`，渲染端调用现有 `openSession`/重载流程切到同一会话（或至少重新加载历史），避免桌面 UI 与内核分叉；
   - 若该 workspace 有运行中的回合且不是目标会话：远程 `session.open` 返回 `busy`，不强行 `disposeKernel` 打断桌面任务（与现有 `openSession` 的打断行为区分，安全优先）；
   - 桌面端主动切换会话时，`RemoteService` 在已附加的会话上广播 `session_changed`/`ui_resolved`，手机跟随或提示重载。
5. **状态持久化**：远程发消息/停止沿用 `statusStore` 与 `persistSessionStatus` 语义（pending/working/completed/failed），保证桌面会话列表和手机列表状态一致。

### 5.4 明确不做（v1）

- 不暴露：`settings:*`、`omp-settings:*`、模型/provider 密钥、`fs:*`、`git:*` 写操作、`terminal:*`、`cli:*`、`screenshot:*`、`workspaces:*` 修改、`sessions:delete/rename`、扩展/插件/自动化配置。
- 不允许远程修改审批模式（approval mode）或绕过审批；不实现「信任此设备自动批准」。
- 不支持 CLI 模式会话（`mode === "cli"` 直接拒绝打开）。
- 不支持附件/文件上传（P2 再评估图片：限 1280px、JPEG/WebP、≤1 MiB、分块传输；禁止任意文件写入桌面）。

---

## 6. Android 客户端（v1）

- **技术栈**：Kotlin + Jetpack Compose，单模块 `android/`（Gradle wrapper，独立于根 npm 构建）；`minSdk 28`、`targetSdk 35`。
- **依赖**：OkHttp（WebSocket）、kotlinx.serialization、CameraX + ZXing core（扫码，不依赖 GMS）、BouncyCastle（Noise 原语）、AndroidX Security/Keystore（密钥与设备信息加密存储）。
- **页面**：
  1. 配对页：扫码 / 粘贴 `ompbuddy://pair?...`；显示中继与桌面名；配对成功后保存设备密钥并进入会话列表。
  2. 会话列表：按 workspace 分组，显示标题、状态（working/completed/failed/pending）、更新时间；下拉刷新；CLI 会话置灰不可点。
  3. 聊天页：消息列表（Markdown 渲染、代码块、折叠 thinking、工具卡片显示名称/参数摘要/状态）、流式增量、输入框、发送/排队/停止按钮、连接状态条、重连按钮；长会话分页加载。
  4. 审批页/底部弹窗：展示 `ui_request` 的标题、问题、完整工具参数/命令、选项；选择/确认/输入/多选/表单按 method 渲染；提交后等待 `ui_resolved`；超时提示。
  5. 设置：桌面信息、中继地址、设备名、解除配对、重新连接。
- **后台连接**：前台服务（`connectedDevice` 类型 + `CHANGE_NETWORK_STATE` 权限 + 常驻通知）持有 WebSocket；指数退避（1s→30s，带抖动）+ 20s 心跳；收到 `ui_request`、回合结束/失败时发本地通知（Android 13+ 请求 `POST_NOTIFICATIONS`）；提示用户关闭电池优化。v1 不接 FCM（无 GMS 也可用）；P2 可加自建 FCM 项目或 ntfy/UnifiedPush 做离线推送。
- **配对与密钥**：首次启动生成设备 X25519 静态密钥对，存 Android Keystore 包装的加密存储；QR 解析后只接受 `https/wss` 中继与 `proto:1`；配对请求需在 5 分钟内完成。
- **协议实现**：Kotlin 版 Noise_XX + JSON 信封 + 分块/分页；与桌面共用 `tests/fixtures/remote-*.json` 向量做 JVM 单元测试。
- **构建产物**：`./gradlew assembleDebug` 产出 APK，v1 侧载安装；正式签名密钥与发布流程后续处理。

---

## 7. 安全模型与威胁分析

| 威胁 | 防护 |
|---|---|
| 公网中继被攻破/恶意 | E2EE（Noise_XX）；中继只见房间哈希与密文；无明文消息/transcript 落盘；篡改/重放由 Noise nonce + 应用 `seq` 拒绝 |
| 网络窃听/中间人 | TLS（Caddy）+ E2EE 双层；二维码内桌面静态公钥用于认证桌面；握手 transcript 绑定 |
| 未授权设备连入 | 默认关闭远程；配对需桌面本地 UI 操作；QR 含 256-bit 一次性 `pairSecret`，TTL 5 分钟、单次使用；配对后仅白名单静态公钥可握手 |
| 手机丢失 | 桌面「已配对设备」一键撤销（立即关闭该连接并移出白名单）；重新生成会断开全部设备；中继无法代为解锁（桌面离线即不可用） |
| 手机被他人短暂使用 | 审批需要显式点击；不提供自动批准；远程不暴露设置/密钥/文件/终端；可在桌面端随时撤销 |
| 恶意客户端扫描 QR 后重放 | `pairSecret` 单次且过期；握手每次新临时密钥；重复握手/非法帧关闭连接 |
| 中继滥用/扫描 | 注册密钥（`RELAY_REGISTRATION_KEY`）；房间 token 256-bit 不可枚举；每 IP 限流、房间连接数上限、帧大小上限、慢客户端断开；日志脱敏 |
| 桌面密钥泄露 | 私钥存 `userData/remote/`（0600，优先 `safeStorage`）；重新生成房间令牌与桌面密钥可整体重置 |
| 权限提升 | 远程方法白名单 + 参数校验；审批响应只允许匹配当前 pending request；不允许改 approval mode；不执行任意 shell/文件操作 |
| 4 Mbps 链路上的 DoS | 单帧 64 KiB 明文、队列 1 MiB、慢客户端断开、token 增量 50 ms 合并、历史分页、附件上限（如启用） |

说明：E2EE 保护消息内容，但中继仍能看到连接元数据（房间哈希、连接时间、流量大小）；这与其他自建方案（Alma/Paseo）相同，需在隐私说明中写明。

---

## 8. 香港 VPS 部署与容量

### 8.1 部署形态

```text
relay/
  package.json          # node >=22, ws
  src/server.ts|js      # /healthz、/v1/agent、/v1/client/<token>、限流、帧转发
  Dockerfile
  docker-compose.yml    # relay + caddy
  Caddyfile             # 自动 HTTPS，WebSocket 反代，flush_interval -1，/v1/client 日志脱敏/关闭
  .env.example          # RELAY_DOMAIN、RELAY_REGISTRATION_KEY、MAX_FRAME_BYTES、MAX_CLIENTS_PER_ROOM
```

- 系统：Ubuntu 24.04，Docker + Compose；安全组/防火墙只开 22/80/443。
- DNS：`relay.example.com` A 记录指向 VPS；Caddy 自动申请/续期证书；验证 `curl https://relay.example.com/healthz`。
- 中继只绑定回环，由 Caddy 反代；容器非 root、日志轮转、`restart: unless-stopped`；`/healthz` 监控；无需数据库/Redis/备份（除配置）。
- 可选：在 Caddy 层加基础速率限制；fail2ban 保护 SSH；自动安全更新。
- 不部署 TURN、不转发屏幕视频；如未来做远程画面，4 Mbps 上行也不够，需要单独评估升级带宽或改用 P2P/直连。

### 8.2 4 核 / 8 GB / 4 Mbps 评估

- **带宽**：4 Mbps ≈ 500 KB/s。文本流式输出经 50 ms 合并后典型 2–10 KB/s/会话，单用户 1–2 路流远低于上限；可支撑约 50 路并发文本流。图片若启用：1280px JPEG ≈ 150–400 KB，双向传输约 1–2 秒，需限 ≤1 MiB；视频/终端实时流不做。
- **CPU/内存**：中继只做 WebSocket 帧转发和房间映射（E2EE 在两端），Node 进程约 100 MB 级 + Caddy 约 30–50 MB；4 核 8 GB 可同时跑其他服务，余量充足。
- **磁盘**：无消息落盘；仅容器镜像、日志（轮转）、配置；< 1 GB。
- **延迟**：香港到国内通常 30–60 ms，聊天/审批体验可接受；握手 + 快照在 4G 网络约 1 秒级。

---

## 9. 实施里程碑与验收

### M0 协议与中继骨架（1–2 天）

- 产出 `docs/plan-remote-control.md` 细化后的协议 schema（`electron/remote/protocol.ts` 可先作为唯一类型来源）。
- 中继 `relay/`：`/healthz`、`/v1/agent`、`/v1/client`、房间注册/顶替、帧转发、限流、注册密钥、Docker Compose + Caddy。
- 桌面/手机模拟客户端（Node 脚本）走通：注册 → 连接 → 握手 → 收发密文帧 → 断线重连。
- 验收：`docker compose up -d` 后 `/healthz` 200；模拟客户端通过 100 次随机帧往返与篡改/重放拒绝测试。

### M1 桌面端桥接（3–5 天）

- `electron/remote/*`：密钥、Noise 握手、RelayClient、RemoteService、设备表、配对 offer、方法路由、事件环形缓冲、`session.resume`。
- 核心操作抽取（`core.ts`）+ 共享纯函数（`electron/shared/`）+ 会话切换同步事件 + 审批双向同步。
- Settings 远程控制分区 + IPC + preload/bridge/types。
- 验收：Node 集成测试用模拟手机完成：配对、列会话、打开会话、发消息、收到流式事件、停止、审批响应（双向）、断线重连补事件、撤销设备后握手被拒；`npm run typecheck`、`npm test`、`npm run build:debug` 通过。

### M2 Android 客户端（5–8 天）

- Gradle 工程、配对页（扫码/粘贴）、E2EE 通道、会话列表、聊天页（快照 + 流式 + 停止）、审批弹窗、前台服务 + 重连 + 本地通知。
- 验收：真机通过香港 VPS 配对桌面；4G/Wi-Fi 切换后自动重连；审批在桌面和手机任一侧处理都会同步消失；桌面撤销设备后手机立即掉线且无法重连。

### M3 加固与发布（2–4 天）

- 重放/乱序/大帧/慢客户端/恶意输入测试；日志脱敏；错误文案；协议版本拒绝提示；部署文档（`docs/remote-control-deploy.md` 或并入本文件）。
- 验收：`npm run typecheck`、`npm test`、`npm run build:debug`、`npm run build:prod`；`relay` 单元/集成测试；Android `./gradlew test assembleDebug`；真机冒烟记录。

### 测试清单

- `tests/remote-protocol.test.cjs`：offer 编解码/长度/过期/单次、消息 schema 校验、分块/分页、seq 重放窗口。
- `tests/remote-crypto.test.cjs`：Noise 握手向量、配对密钥校验、设备白名单、篡改/重放拒绝、跨端帧向量。
- `tests/remote-service.test.cjs`：方法白名单、设备撤销、核心操作映射、事件缓冲/resume、审批双向同步（mock 内核）。
- `tests/remote-relay.test.cjs`：真实中继进程 + 模拟桌面/手机客户端端到端；房间顶替、断线、限流、注册密钥。
- Android JVM 单测：同一套握手/帧向量、协议编解码；扫码/配对解析边界（超长、非法协议、过期）。

---

## 10. 范围外与风险

**明确不在 v1**：远程桌面/屏幕控制、终端/CLI、文件浏览/上传/下载、Git 操作、模型/设置修改、会话删除/重命名、多用户/团队、iOS、云端执行（桌面关机即不可用，与 Claude/Alma/Paseo 本地模式一致）、中继存 transcript、离线推送（App 被系统杀死后无通知）。

**风险与应对**：

1. **Android 后台保活**：国产 ROM 可能杀前台服务；v1 用前台服务 + 电池优化提示，接受「进程被杀后需重新打开 App」；P2 用自建 ntfy/UnifiedPush 或 FCM（自建 Firebase 项目）补离线推送。
2. **Noise 自实现风险**：两端都需实现 Noise_XX；用官方 test vectors + 跨语言向量 + 篡改/重放测试约束；若 Android 侧实现成本超预期，按 §4.2 回退到 Orca v2 风格显式握手（同为成熟生产方案）。
3. **会话切换与内核单会话约束**：远程/桌面同时操作同一 workspace 时可能竞争；采用 `busy` 拒绝、串行队列、双向同步事件，必要时手机只允许操作当前桌面会话（v1 可先限制，M2 再放开浏览其他会话）。
4. **中继单点**：单台香港 VPS；挂了手机显示「桌面离线/中继不可达」，桌面任务不受影响；恢复后重连。中继无状态，重建容器即可。
5. **4 Mbps 带宽**：文本没问题；图片/长历史/大工具输出需分页与上限；远程画面不做。
6. **桌面端必须运行**：手机无法唤醒关机/休眠的电脑；可在设置页提示；桌面端断网时中继关闭手机连接，手机明确显示离线。
7. **代码复用与重构范围**：`core.ts`/共享纯函数抽取涉及 `main.ts` 与 `src/lib/*`，需保持现有 IPC 行为不变并用现有测试兜底；`openSession` 的展示层状态（presentation、subagent、CLI）不在 v1 远程范围，远程打开会话时只同步核心会话选择。
8. **分发**：Android v1 侧载 APK，需固定签名密钥；上架 Google Play 需隐私政策与数据安全表单（P2）。

---

## 11. 参考

- 本机 Claude Code 2.1.358 `claude --help` / 二进制内 remote-control 桥接字符串；官方文档：`https://code.claude.com/docs/en/remote-control`
- 本机 Alma 安装与 `relay-setup` skill；Alma 文档：`https://alma.now/docs/guide/mobile`、`https://alma.now/docs/guide/server`；开源中继：`https://github.com/yetone/alma-relay`（`docs/PROTOCOL.md`）
- 本机 Paseo 0.21.5：`%APPDATA%/Paseo`、`~/.paseo/config.json`、`G:/Program Files/Paseo/resources/app.asar` 内 `@getpaseo/relay`、`@getpaseo/server`、`@getpaseo/cli` 的 pair/relay/e2ee 代码
- 本机 Orca：`%LOCALAPPDATA%/Programs/orca/resources/app.asar` 内 `out/shared/remote-runtime/{pairing,e2ee,control}`、`out/cli/server/pair.js`、`orca pair --help`、`orca serve --help`
- 本机 OpenCode v2.5.1 `opencode pair/machine/serve --help`；官方文档：`https://opencode.ai/docs/cli/web`、`https://opencode.ai/mobile`
- OmpBuddy 现有实现：`electron/main.ts`（IPC/内核事件）、`electron/omp/kernel.ts`（JSONL RPC v2）、`electron/sessions.ts`（会话扫描）、`src/App.tsx`（帧处理/会话打开/发送/审批）、`src/lib/messages.ts`、`src/lib/uiRequest.ts`
