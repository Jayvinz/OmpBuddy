# 桌面端（Electron）实现文档

- 关联需求：`docs/prd-remote-control.md`（协议/加密契约见 §4，必须逐条实现）
- 关联仓库：中继服务端 https://github.com/Jayvinz/OmpBuddy-Relay ；Android 客户端 https://github.com/Jayvinz/OmpBuddy-Android
- 目标：在主进程内实现远程服务与设置 UI，复用现有 `OmpKernel`/`sessions.ts`/`store.ts`/`App.tsx`，不改变桌面现有行为。
- 约束：不引入原生模块；不修改 `vendor/oh-my-pi`；保持 `IpcResult<T>`、`ompbuddy:*`、`window.ompbuddy`、中文 UI 字符串约定。

## 1. 依赖

在根 `package.json` 增加：
- dependencies：`ws`、`qrcode`、`@noble/ciphers`
- devDependencies：`@types/ws`、`@types/qrcode`

用 `npm install ws qrcode @noble/ciphers && npm install -D @types/ws @types/qrcode`（本机 npm 代理已配置）。X25519/HMAC/HKDF 使用 Node `node:crypto`；Electron 37 的 BoringSSL 构建不含 `chacha20-poly1305`，ChaCha20-Poly1305 必须用纯 JS 的 `@noble/ciphers/chacha.js`（系统 Node 测试与 Electron 运行时一致）。

官方默认中继地址 `wss://ompbdc.atoken.tech` 内置在 `electron/remote/protocol.ts` 的 `DEFAULT_REMOTE_RELAY_URL`。官方注册密钥不提交仓库：`scripts/build.mjs` 在构建时读取环境变量 `OB_OFFICIAL_REMOTE_REGISTRATION_KEY`（或 gitignored 的 `.env.official` 中同名键），生成 `out/<variant>/electron/remote/official-config.js`；未注入密钥时桌面端回退为手动填写。密钥只会在中继地址等于官方默认地址且用户未保存自定义密钥时发送，绝不会发送给自部署地址。

## 2. 新增/修改文件

```text
electron/remote/
  crypto.ts       # Noise_XX_25519_ChaChaPoly_SHA256、X25519、HKDF、ChaCha20-Poly1305、raw key 编解码
  protocol.ts     # 信封、分块、配对 offer、方法/错误码常量、校验、base64url、workspaceId
  normalize.ts    # 主进程自包含的消息/UI 请求归一化与截断（与 src/lib/messages.ts、uiRequest.ts 输出一致）
  store.ts        # identity.json / devices.json / registration key 原子读写与权限
  relay-client.ts # 出站 WSS、注册、重连退避、sendText/sendBinary、事件回调
  service.ts      # RemoteService：配对、握手、设备白名单、请求路由、事件流/缓冲、审批、桌面同步、自动化投影/控制
  types.ts        # RemoteService 依赖与对外状态类型（含 RemoteAutomation* 投影）
electron/automations/service.ts # AutomationService 待审批生命周期 emit()，供远程事件桥接
electron/main.ts            # 实例化/接线、IPC、内核帧/命令/退出/审批钩子、自动化 onChange/notify 桥接、开发环境钩子、退出清理
electron/preload.ts         # 暴露 remote* 方法与事件
src/types.ts                # Settings 字段 + Remote* 类型镜像
src/bridge.ts               # 包装 preload API
src/components/RemoteControlPanel.tsx  # 设置页远程控制面板
src/components/SettingsModal.tsx       # 新增 remote 分区
src/App.tsx                 # 监听 remote:ui-resolved / remote:session-opened
tests/remote-crypto.test.cjs
tests/remote-protocol.test.cjs
tests/remote-service.test.cjs
```

> `normalize.ts` 不直接 import `src/lib/*`：`tsconfig.electron.json` 的 `rootDir` 为 `electron`，跨目录导入会破坏输出路径。保持与 `src/lib/messages.ts`/`uiRequest.ts` 字段一致即可，Android 只消费桌面归一化结果。

## 3. 加密模块 `electron/remote/crypto.ts`

必须逐字节匹配 `tests/fixtures/remote-noise-vectors.json`。

导出（命名可微调，但测试与 service 需使用）：

```ts
export interface KeyPair { publicKey: Buffer; privateKey: Buffer; } // 各 32 字节 raw
export function generateKeyPair(): KeyPair;
export function publicKeyFromPrivate(privateKey: Buffer): Buffer;
export function dh(privateKey: Buffer, publicKey: Buffer): Buffer;
export function createInitiator(
  staticKeys: KeyPair,
  opts?: { ephemeralKeys?: KeyPair; payload?: Buffer }
): {
  msg1: Buffer;
  processMessage2(msg2: Buffer): { msg3: Buffer; remoteStatic: Buffer; payload: Buffer };
  finalize(): NoiseTransport; // 在 processMessage2 之后调用；initiator send=first key, recv=second
};
export function createResponder(
  staticKeys: KeyPair,
  msg1: Buffer,
  opts?: { ephemeralKeys?: KeyPair; payload?: Buffer }
): {
  msg2: Buffer;
  processMessage3(msg3: Buffer): { remoteStatic: Buffer; payload: Buffer };
  finalize(): NoiseTransport; // responder send=second key, recv=first key
};
export interface NoiseTransport {
  encrypt(plaintext: Buffer): Buffer; // 空 AAD，nonce 递增；明文 ≤ 65535
  decrypt(ciphertext: Buffer): Buffer; // 校验失败抛错
}
```

实现要点：
- Protocol name 常量 `"Noise_XX_25519_ChaChaPoly_SHA256"`（恰 32 字节）。
- `SymmetricState`：`h=protocol`、`ck=h`、`k=null`、`n=0`；`MixHash`、`MixKey`（HKDF 两输出）、`EncryptAndHash`、`DecryptAndHash`、`Split` 按 Noise 规范；`EncryptWithAd` 的 AAD 为当前 `h`；`hkdf2(ck, ikm)` 用 HMAC-SHA256 手写：`temp=HMAC(ck, ikm)`，`o1=HMAC(temp,0x01)`，`o2=HMAC(temp,o1||0x02)`。
- XX 模式：msg1 `e`（写入后 MixHash）；msg2 `e,ee,s,es`；msg3 `s,se`；payload 按顺序 EncryptAndHash/DecryptAndHash。注意 msg1 也必须 `MixHash(e_pub)`（测试向量已按正确规范生成）。
- X25519：`KeyPair` 为 raw 32 字节；用 PKCS8/SPKI 固定前缀导入 Node KeyObject（PKCS8 `302e020100300506032b656e04220420` + raw；SPKI `302a300506032b656e032100` + raw），或 JWK；`dh` 用 `crypto.diffieHellman`。
- ChaCha20-Poly1305：`chacha20poly1305(key, nonce, ad).encrypt/decrypt`（`@noble/ciphers/chacha.js`），nonce = 4 零字节 + `uint64LE(counter)`（12 字节），输出 `ciphertext||tag`。不要用 `node:crypto` 的 `chacha20-poly1305`（Electron 会报 Unknown cipher）。
- 传输：`encrypt`/`decrypt` 使用空 AAD（`Buffer.alloc(0)`），nonce 从 0 开始；明文上限 65535，超限抛错；认证失败抛错。
- 所有随机数用 `crypto.randomBytes(32)`；禁止 `Math.random`。

## 4. 协议模块 `electron/remote/protocol.ts`

导出：
- 常量：`REMOTE_PROTO = 1`、`DEFAULT_REMOTE_RELAY_URL = "wss://ompbdc.atoken.tech"`、`PAIRING_TTL_MS = 5*60*1000`、`MAX_NOISE_PLAINTEXT = 65535`、`CHUNK_THRESHOLD = 48*1024`、`CHUNK_SIZE = 40*1024`、错误码表。
- `base64urlEncode/Buffer`、`base64urlDecodeStrict`、`isBase64UrlToken(value, bytes)`（43 字符 → 32 字节）。
- `workspaceIdFor(workspace: string): string`：`sha256(workspacePathKey(workspace))` 前 12 字节 base64url；`workspacePathKey` 复刻 `electron/store.ts` 逻辑（`path.resolve`、`\`→`/`、去尾斜杠、win32 小写）。
- `createPairingOffer(input): { url, code, offer, qrDataUrl? }` 与 `encodePairingUrl(offer)` / `parsePairingUrl(url)`（供测试；桌面只生成）。
  - offer 字段校验：`v===1`、`relay` 允许 `wss://` 或 `ws://`（`ws://` 仅 `localhost/127.0.0.1/10.0.2.2`）、`room` 43 字符 base64url 32B、`desktopKey` base64 32B、`pairSecret` 43 字符 base64url 32B、`expiresAt` 未来且 ≤ now+5min+30s、`name` 1..64、`proto===1`。
- 信封类型与校验：`RemoteEnvelope`（`req|res|evt|chunk`）；`parseEnvelope(raw: Buffer|string)` 返回规范化对象或抛错；`encodeEnvelope(obj)`；`validateRequestMethod(method, params)` 白名单与参数校验。
- 分块：`encodeApplicationMessage(obj): Buffer[]` 返回 1..N 个明文 Buffer（每块为完整信封 JSON）；`ChunkAssembler` 类 `push(chunkEnvelope): Buffer | null`，超时/超限（总字节 > 2 MiB、count > 128）清理并抛错。
- 方法列表常量：`ping`、`workspaces.list`、`sessions.list`、`session.open`、`session.history`、`session.new`、`session.send`、`session.abort`、`session.queue.remove`、`session.queue.promote`、`session.presentation.dismiss`、`ui.respond`、`session.resume`、`automations.list`、`automations.runs`、`automations.setStatus`、`automations.runNow`、`automations.cancelRun`、`automations.ui.respond`。
- 自动化参数校验：`automations.runs` 需 `automationId`、`before≥0`、`limit 1..50`；`automations.setStatus` 仅 `active|paused`；`automations.cancelRun` 需 `runId`；`automations.ui.respond` 需 `runId/requestId` 且 `response` 仅允许 `UI_RESPONSE_KEYS`（`value/confirmed/cancelled/answers/data`）。
- `sessionKey(workspaceId, sessionId)`、`deviceIdFor(publicKey)`（sha256 前 16 字节 base64url）。

## 5. 归一化模块 `electron/remote/normalize.ts`

实现并导出（对照 `src/lib/messages.ts`、`src/lib/uiRequest.ts`）：
- `isRecord`、`normalizeContent`、`normalizeRawMessage`、`toUiMessage`、`deriveTitle`、`parseUiRequest`。
- `normalizeForRemote(raw: unknown, key: string, streaming = false): UiMessage | null`：
  - `role`、`content` 块：`text`/`thinking` 超 16000 字符截断加 `…`；`image` 块改为 `{type:"image", omitted:true}`；`toolCall` 保留 `id/name/arguments`；`toolResult` 角色消息的文本块转成 `{type:"toolResult", toolCallId, toolName, text, isError}`（文本截断 16000）；未知块保留并截断其字符串字段（递归，单字段 ≤ 4000）。
  - 字段：`key, role, content, timestamp?, provider?, model?, stopReason?, errorMessage?, toolCallId?, toolName?, isError?, streaming?`；不发送 `details`/`usage`。
- `parseUiRequestForRemote(frame): RemoteUiRequest | null`：同 `parseUiRequest` 字段 + `questions`（`frame.questions` 保留结构，最多 10 题）、`html` 截断 8192、`raw` 省略（除 `questions` 外不发送）；仅对 `select/confirm/input/editor/ask/form` 返回。`handleExtensionUiRequest` 对 `form` 用共享 `parse5` 解析器 `electron/shared/html-form.ts`（`src/lib/htmlForm.ts` 与 `electron/remote/html-form.ts` 复用同一解析核心）生成结构化 `form`，并用 `fitFormForRemote` 限制字段/选项/卡片/隐藏项/区块数量与整体 512 KiB 上限；任何提交相关字段（字段名、`type`、`value`、`pattern`、选项值、隐藏项名/值、卡片名）超 4000 字符或数量/体积超限时省略 `form`，不截断提交值；仅展示文本（标签/占位符/选项标签/文本块/卡片文案与按钮/区块标题）超 4000 字符时截断加 `…`（避免 2 MiB 传输上限断开连接）；对带 `planFilePath` 的请求同步读取该文件并附带最多 32 KiB 的 `planContent`（失败忽略，可注入 `readPlanFile` 测试）。
- `describeTool` 可选：不需要，Android 自行展示 toolName/args。

## 6. 持久化 `electron/remote/store.ts`

目录：`<userDataDir>/remote/`（`fs.mkdirSync(..., {recursive:true})`；POSIX `chmod 0700`）。
- `identity.json`：`{v:1, publicKey, privateKey, room, createdAt}`；不存在时生成并原子写入（`tmp + rename`），POSIX 文件 `0600`。损坏/字段非法时备份为 `identity.json.corrupt-<ts>` 并重新生成（记录警告，不抛到 UI）。
- `devices.json`：`{v:1, devices:[{id,name,publicKey,pairedAt,lastSeenAt}]}`；原子写入；按 `id` 去重。
- `registration-key`：纯文本（可选）；`chmod 0600`；不通过 IPC 回传明文（仅 `hasRegistrationKey`）。
- 导出 `RemoteStore` 类：`loadIdentity()`, `saveDevices()`, `loadDevices()`, `getRegistrationKey()`, `setRegistrationKey()`, `resetIdentityAndDevices()`（重新生成：新 room + 新桌面密钥对 + 清空 devices + 删除 registration key? 保留注册密钥更合理，只换 room/key 并清空 devices）。
- 测试使用临时目录；不依赖 Electron `safeStorage`（v1 文件权限 + 用户目录隔离；文档说明后续可升级）。

## 7. 中继客户端 `electron/remote/relay-client.ts`

```ts
export interface RelayClientOptions {
  url: string; // 完整 ws(s) 基址
  room: string;
  registrationKey?: string;
  WebSocketImpl?: typeof WebSocket; // 测试注入；默认 require("ws")
  onText(msg: string): void;
  onBinary(data: Buffer): void;
  onOpen?(): void;
  onClose?(info: { code: number; reason: string; willReconnect: boolean }): void;
  onStatus?(status: "connecting" | "registered" | "disconnected" | "error", error?: string): void;
}
export class RelayClient {
  start(): void; stop(): void; reconfigure(opts: Partial<RelayClientOptions>): void;
  sendText(msg: string): void; sendBinary(data: Buffer): void;
  get connected(): boolean; // 收到 registered 后为 true
}
```
- URL：`${base.replace(/\/+$/,"")}/v1/agent?th=${sha256Hex(room)}`；base 支持 `ws://`/`wss://`（若设置里给了 `http(s)://` 自动转换）。
- 连接后首帧发送 `{"t":"register","proto":1,...(key?{key}:{})}`；收到 `{"t":"registered"}` 置 connected；否则关闭/重连。
- 重连：1s 起步指数退避到 30s，±20% 抖动；`stop()` 后不重连；收到 close code 4003（注册密钥错误）停止自动重连并上报 error；4000 被顶替时也退避重连（避免死循环，最小 5s）。
- `sendText/sendBinary` 仅在 OPEN 且 registered 后发送；未连接时丢弃并返回 false（远程事件不排队到中继；由应用层重连恢复）。
- 心跳：ws 库 `ping` 可选；依赖服务端 ping；客户端 ws 自动回 pong。设置 `perMessageDeflate: false`（减少 CPU/延迟）。

## 8. RemoteService `electron/remote/service.ts`

### 8.1 依赖接口（由 main.ts 注入）

```ts
export interface RemoteDeps {
  userDataDir: string;
  agentDir: string;
  appVersion: string;
  desktopName: string;
  getSettings(): { remoteEnabled?: boolean; remoteRelayUrl?: string; workspaces: string[]; workspaceNames?: Record<string,string>; defaultWorkspace?: string };
  listWorkspaces(): Array<{ id: string; path: string; name: string }>;
  listSessions(): Promise<SessionInfo[]>;
  ensureKernel(workspace: string): Promise<OmpKernel>;
  currentKernel(workspace: string): OmpKernel | null;
  getKernelState(workspace: string): Promise<Record<string, unknown> | null>; // 内部调 kernel.send({type:"get_state"})，失败返回 null
  sendKernelCommand(workspace: string, command: Record<string, unknown>, timeoutMs?: number): Promise<unknown>;
  respondUi(workspace: string, response: Record<string, unknown>): void;
  getSessionStatus(sessionId: string): SessionStatus | undefined;
  setSessionStatus(sessionId: string, status: SessionStatus, reason?: string): void;
  notifyRenderer(channel: string, payload: unknown): void; // mainWindow?.webContents.send
  automations?: RemoteAutomationDeps; // snapshot/setStatus/runNow/cancelRun/uiResponse；main 闭包延迟读取 automationService
  log?(message: string): void;
}
```

`main.ts` 注入时 `ensureKernel` 复用现有函数；`currentKernel` 用 `kernels.get(kernelKey(workspace))`；`sendKernelCommand` 复用 `kernel.send`（90s/120s 超时规则）；`getKernelState` 用 `kernel.send({type:"get_state"}, 15_000)`；`listSessions` 复用 `listSessions(store.agentDir, store.userDataDir, id => statusStore.get(id))`。

### 8.2 生命周期与状态

- 构造时加载 identity/devices；`start()`：若 settings `remoteEnabled` 则连接中继（`resolvedRelayUrl()`：devOverride 或 settings `remoteRelayUrl` 合法则用，否则回退 `DEFAULT_REMOTE_RELAY_URL = "wss://ompbdc.atoken.tech"`；用户自部署地址保存在 `remoteRelayUrl`，清空保存回退默认）；注册 `onChanged` 回调给 main 推 `ompbuddy:remote:changed`。
- `stop()`：关闭 relay 与所有连接状态；不删持久化数据。
- `applySettings()`：设置变更后重连/断开；`setEnabled(enabled)`、`setConfig({relayUrl, registrationKey?})` 由 IPC 调用（main 保存 settings 后调用 `service.applySettings()`）。
- 状态对象：
```ts
interface RemoteStatus {
  enabled: boolean;
  relayUrl: string;
  connected: boolean;       // relay registered
  connecting: boolean;
  lastError: string | null;
  hasRegistrationKey: boolean;
  devices: RemoteDeviceInfo[]; // {id,name,pairedAt,lastSeenAt}
  pairing: { url: string; expiresAt: number; qrDataUrl: string } | null;
  desktopName: string;
}
```
- 配对：`createPairing(): Promise<{url, expiresAt, qrDataUrl}>`：生成新 `pairSecret`（旧 offer 立即失效），`expiresAt = now + 5min`，offer 用 identity.room/identity.publicKey/desktopName；用 `qrcode.toDataURL(url,{margin:1,width:320})`；存 `this.offer`；定时器到期清理并推 changed。`devices.revoke(id)`：从 devices 删除并持久化；找到该设备当前 connId 的连接，向中继发 `{t:"drop",connId,reason:"revoked"}` 并清理本地握手/传输状态。`regenerate()`：关闭所有 client、`remoteStore.resetIdentityAndDevices()`、重新加载 identity、清空 offer/streams/pendingUi，重连 relay，推 changed。
- 每个 client 连接状态：
```ts
interface ClientConn {
  connId: string;
  phase: "handshake" | "ready";
  handshake: ResponderHandshake | null;
  transport: NoiseTransport | null;
  assembler: ChunkAssembler;
  deviceId?: string;
  attachedSession?: string; // sessionKey
  pending: Map<string, {resolve, reject, timer}>; // 仅客户端发起的 req 不需要；桌面只响应
  lastSeenAt: number;
}
```
- 中继 `onOpen(connId)`：创建 `handshake` 状态（responder 用 identity 静态密钥），等待二进制 msg1。
- 中继 `onBinary(connId, frame)`：解析帧头（`0x01` + len + connId），校验 connId；`phase==="handshake"` 时：
  - 若尚无 msg1：`createResponder(identity, noiseMsg1)` 得 `msg2`，发送二进制帧 `msg2`。
  - 否则视为 msg3：`processMessage3` 得 `{remoteStatic, payload}`；解析 payload JSON `{deviceName?, pairSecret?, proto}`；`proto===1`；按 PRD §4.2 校验白名单/offer（常量时间）；失败发 `{t:"drop",connId,reason:"auth"}`、清理、推 changed；成功 `finalize()` 得 transport、设置 `phase="ready"`、登记/更新设备、消费 offer、发送 `server.ready` 事件、更新 status。
  - 注意：桌面必须能从 msg1/msg3 区分：`phase==="handshake"` 且 `handshake` 未创建→msg1；已创建→msg3。任何多余/错误帧关闭。
- `phase==="ready"`：`transport.decrypt(frame)` → 交给 `ChunkAssembler` → 完整明文 JSON 解析信封：
  - `kind:"req"`：校验 `v===1`、`id` 字符串、method 白名单、params 校验；异步执行 `handleRequest(conn, method, params)`；回复 `res`（错误用 `error`）；请求处理串行队列（每连接 Promise 链）避免并发 `open_session` 竞态；超时/异常映射 `INTERNAL`。
  - 其他 kind（客户端不应发 evt/res）：忽略或 `BAD_REQUEST`。
- 发送：`sendEnvelope(conn, obj)`：`encodeApplicationMessage(obj)` 得到明文块 → `transport.encrypt` → 加帧头 `0x01|len|connId` → `relayClient.sendBinary`；加密/队列失败清理连接。
- 中继 `onClose(connId)`：清理连接；若其附加会话无其他 client，安排 5 分钟后清理 stream。

### 8.3 事件流与缓冲

- `streams: Map<sessionKey, {seq:number; events:Array<{seq,event,data}>; timer?:NodeJS.Timeout}>`；最大 1000 条或 5 分钟（按时间戳清理）。
- `ensureStream(workspaceId, sessionId)` 创建/返回 stream。
- `appendEvent(workspaceId, sessionId, event, data)`：`seq++`；push；裁剪；广播给所有 `phase==="ready"` 且 `attachedSession===sessionKey` 的连接：信封 `{v:1,kind:"evt",event,seq,data}`。对非会话事件（`server.ready`、`sessions.changed`、`session.changed`、`automations.changed`、`automation.notice`）用 `broadcastEvent`（无 seq，发给所有 ready 连接或指定 workspace）。
- 自动化事件：`handleAutomationsChanged(reason)` 广播 `automations.changed {reason, ts}`；`handleAutomationNotice(notification)` 广播 `automation.notice {kind, title, body, ts}`（`waiting|completed|failed`）。
- 内核帧入口 `handleKernelFrame(workspace, frame)`：
  - 仅处理当前映射到该 workspace 的会话（`workspaceCurrentSession: Map<workspaceKey, sessionId>`；映射由 `session.open`/`session.new`/`handleKernelCommand` 维护）。若无映射：对 `extension_ui_request` 也需处理（可从 pending 关联）；其他忽略。
  - 映射：
    - `agent_start` → `appendEvent("turn.started", {workspaceId, sessionId})`；状态 running。
    - `prompt_result`：`status==="completed"` 且 `sessionSettled!==false` → `turn.finished completed`；`status==="error"` → `failed`（error.message）；`aborted` → `aborted`；`sessionSettled===false` 暂不结束（等 `session_settled`）。
    - `session_settled` → `turn.finished completed`（若尚未结束）。
    - `message_start/update/end`：`normalizeForRemote(frame.message, "live:"+messageId, streaming)`；`message_start/end` 立即发，`message_update` 50ms 合并（同会话同 messageId 只保留最新；发送时用最新快照）；事件 `message` data `{workspaceId, sessionId, messageId, phase, message}`。`messageId` 缺失时用 `"m-"+counter`。
    - `tool_execution_start/update/end`：`tool` 事件；update 50ms 合并；end 带 `isError`。
    - `queue_update`：解析 `frame.steering/followUp` 字符串数组（过滤非字符串）与 `liveSteered`（整数夹取到 `0..steering.length`）→ `queue.updated`。
    - `extension_ui_request`：`method==="cancel"` → 移除 `targetId` pending 并发 `ui.resolved {by:"cancelled"}`；`notify` → `notice`；`setStatus`/`setWidget`/`setTitle`/`set_editor_text`/`open_url` → 维护 `presentations: Map<sessionKey, RemotePresentation>`（状态/组件最多 20 项，组件最多 100 行、单行 2000 字符；标题 500 字符；状态/组件/标题核心 JSON 体积合计 ≤ 256 KiB，超出预算时二分裁剪新组件行或忽略放不下的更新；编辑器文本 20000 字符、链接/说明 4096/2000 字符，并保留在快照中直到 `session.presentation.dismiss` 清除；无会话映射时展示帧按 workspace 缓冲最多 50 条，映射建立时归属到目标会话），分别发 `extension.status`/`extension.widget`/`extension.title`/`extension.editorText`/`extension.openUrl`；`parseUiRequestForRemote` 成功 → 补充结构化 `form` / `planContent` 后存入 `pendingUi`（key `${workspaceKey}:${id}`，记录 workspace/sessionId），发 `ui.request`。
    - `notice` / `extension_error` → `notice`。
    - `session_info_update` 带 title → `session.title`，并推 `sessions.changed`。
    - `command_output` 忽略。
  - `handleKernelExit(workspace, code, signal)`：若当前会话映射存在，发 `turn.finished {status:"failed", error:"kernel exited"}`；清映射、该 workspace 的 `presentations` 与 `pendingPresentation` 缓冲；推 `sessions.changed`。
- `handleKernelCommand(workspace, command, response)`（main 在 `ompbuddy:kernel:command` 成功后调用）：
  - `get_state`：若 response 有 `sessionId`，更新 `workspaceCurrentSession`（若变化则发 `session.changed` 并更新 attached clients? 发送 `session.changed` 给该 workspace 的所有 ready 连接）。
  - `open_session` / `new_session` / `switch_session` / `fork`：异步 `getKernelState` 后更新映射并广播 `session.changed {workspaceId, sessionId, reason:command.type}`；清空该 workspace 旧会话 pending？不自动取消桌面 pending；保留。
  - `prompt` / `follow_up` / `steer`：若映射缺失，异步 get_state 补映射。
- 桌面审批响应钩子：`handleUiResponseFromDesktop(workspace, requestId)`：移除 pending；若关联 session 存在，发 `ui.resolved {by:"desktop"}`；否则广播给该 workspace 连接。
- 渲染端审批取消（`cancelPendingUiForWorkspace` 调用 `ompbuddy:kernel:ui-response`）也会经过上述钩子，正常广播。

### 8.4 请求处理细节

- 通用：先校验 params 对象；workspace 从 `deps.listWorkspaces()` 按 `id` 查（未知 → `NOT_FOUND`）；session 从 `deps.listSessions()` 按 `id` 查（未知 → `NOT_FOUND`；`workspaceId` 必须匹配；`mode==="cli"` → `UNSUPPORTED_SESSION`）。`listSessions` 可能慢，按需调用。
- `ping` → `{pong:true, ts:Date.now()}`。
- `workspaces.list` → `{workspaces: deps.listWorkspaces().map(({id,name})=>({id,name}))}`。
- `sessions.list` → 获取 sessions；映射 `{id, workspaceId: workspaceIdFor(cwd), title: title||"", status: status||"completed", mode, updatedAt, running: ["working","planning","pending"].includes(status)}`；过滤 workspace 不在当前 settings 的？保留（手机仍可显示；打开会 NOT_FOUND workspace）；排序按 updatedAt 降序（`listSessions` 已排序）。
- `session.open`：
  1. 校验 session/workspace；若 `mode==="cli"` → UNSUPPORTED_SESSION。
  2. `ensureKernel(workspace)`；`get_state`；若 `state.isStreaming===true && state.sessionId !== sessionId` → `BUSY`。
  3. 若 `state.sessionId !== sessionId`：`sendKernelCommand(workspace, {type:"open_session", sessionDir: session.dir, sessionId}, 30_000)`；更新映射；通知渲染端 `ompbuddy:remote:session-opened` 携带 `{workspace, session}`（SessionInfo 完整字段）。
  4. `get_messages`（`sendKernelCommand(workspace,{type:"get_messages"},30_000)`）；取 `messages` 数组；归一化全部为 `UiMessage[]`（`hist:<原始索引>`）；计算最新一页（最后 30 条）与 `nextBefore`（若有更早则 = 当前已返回数量；即 `messages.length - page.length + ...` 用简单公式：`pageStart = max(0, total-30)`；`hasMore = pageStart>0`；`nextBefore = hasMore ? total - pageStart : null`）。`session.history` 用 `beforeIndex`（默认 0）从末尾跳过：`end = max(0,total-beforeIndex)`，`start=max(0,end-limit)`；返回该区间；`nextBefore = start>0 ? total-start : null`。
  5. 获取 `pendingUi` 中属于该 workspace/session 的请求；`queue` 从 state.queuedMessages（`steering/followUp` 字符串数组 + `liveSteered`）；`presentation` 从 `presentations` 取该会话的状态/组件/标题及最近 `editorText`/`openUrl` 快照。
  6. `ensureStream(workspaceId, sessionId)`；`lastSeq = stream.seq`；附加 `conn.attachedSession = sessionKey`。
  7. 返回 Snapshot（`session` 使用最新 listSessions 项或传入的 session 信息；`model` 取 state.model 或 `provider/id` 字符串/null；`running = state.isStreaming===true`）。
  8. 出错返回映射错误码（BUSY/UNSUPPORTED/NOT_FOUND/INTERNAL）。
- `session.new`：
  1. 校验 workspace；`ensureKernel`；`get_state`；若 `isStreaming` → BUSY。
  2. `sendKernelCommand(workspace,{type:"new_session"},30_000)`；若 params.title 非空（≤200 字符）调用 `set_session_name`。
  3. 重新 `get_state` 得新 sessionId/file；更新映射；通知渲染端 `session-opened`（构造 SessionInfo：从 `get_state` 取 sessionFile/sessionId/cwd；title = params.title 或 state.sessionName 或 ""；status "completed"；mode "chat"；updatedAt Date.now()）。
  4. **缓存新会话**：`listSessions()` 会隐藏首条消息前的空会话；把 SessionInfo 存入 `knownSessions`，`requireSession` 先查 `listSessions()` 未命中再查缓存（克隆对象避免改列表引用），`sessions.list` 合并缓存去重；否则新会话发首条消息会 `NOT_FOUND`。
  4. 然后走 `session.open` 快照逻辑（同一 sessionId）返回 Snapshot。
- `session.send`：
  1. 校验 text（trim 非空、长度 ≤20000）、mode 合法、session/workspace 匹配且非 CLI。
  2. `ensureKernel`；`get_state`；若 `isStreaming && state.sessionId !== sessionId` → BUSY；若当前会话不同则先 `open_session`（不要求渲染端同步？要同步：同 `session.open` 步骤 3）。
  3. 若会话标题为空：`deriveTitle(text)`，调用 `set_session_name`（失败忽略），发 `session.title` 并推 sessions.changed。
  4. `setSessionStatus(sessionId, "pending", "remote_send")`（best effort）。
  5. `sendKernelCommand(workspace, mode==="followUp"?{type:"follow_up",message:text}: mode==="steer"?{type:"steer",message:text}:{type:"prompt",message:text}, 90_000)`；返回 `{accepted:true}`。失败：`setSessionStatus(sessionId,"failed","remote_send_failed")` 并抛错。
- `session.abort`：校验 session/workspace 与当前映射（若 state.sessionId 不同 → NOT_FOUND/BUSY? 用 NOT_FOUND）；`sendKernelCommand(workspace,{type:"abort"},30_000)`；返回 `{aborted:true}`。
- `session.queue.remove`：校验 session/workspace 与当前映射（非当前 → NOT_FOUND）；`sendKernelCommand(workspace,{type:"remove_queued_message",message,queue},30_000)`；返回 `{removed:boolean}`。
- `session.queue.promote`：校验 session/workspace 与当前映射（非当前 → NOT_FOUND）；`sendKernelCommand(workspace,{type:"promote_queued_message",message},30_000)`；返回 `{promoted:boolean}`。
- `session.presentation.dismiss`：校验 session/workspace 与 `kind`（`openUrl`|`editorText`）/`id`（1..200 字符）；匹配时清除快照中对应提示并返回 `{dismissed:boolean}`，不匹配返回 `false`。
- 会话映射：`session.open`/`session.send` 在等待 `open_session` 前设置 `workspaceCurrentSession`（失败回滚），`session.new`/`handleKernelCommand` 更新映射时同步冲刷该 workspace 的待归属展示帧；`handlePresentationFrame` 在无会话映射时缓存帧而不是丢弃。
- `ui.respond`：
  - 校验 `requestId` 字符串、`response` 为 plain object 且仅含允许键 `value/confirmed/cancelled/answers/data`；查 `pendingUi` 存在且 workspace/session 匹配（sessionId 若提供必须匹配）。
  - 构造 `{type:"extension_ui_response", id:requestId, ...allowed}`；`deps.respondUi(workspace, full)`；移除 pending；发 `ui.resolved {by:"mobile"}`；`notifyRenderer("ompbuddy:remote:ui-resolved", {workspace, requestId})`；返回 `{ok:true}`。
- `session.resume`：校验 session/workspace；`stream = streams.get(sessionKey)`；若存在且 `lastSeq` 为整数且 `lastSeq <= stream.seq` 且缺失条数 `stream.seq - lastSeq <= stream.events.length`：返回缺失 `events`（`seq > lastSeq`）；若 `lastSeq === stream.seq` 返回空；否则执行 `session.open` 并返回 `{mode:"snapshot", snapshot}`。
- 自动化方法（`deps.automations` 缺失返回 `INTERNAL`；不提供新建/编辑/删除）：
  - `automations.list`：`snapshot()` 投影最多 100 个任务（任务序列化总大小 ≤ 1 MiB）与最多 10 条/512 KiB 的 `pendingUi`；任务不返回 `workspace` 绝对路径与 `sessionFile`，动作 prompt 截断 4000、shell/预检命令截断 2000；工作区映射 `workspaceId/workspaceName`；`pendingUi` 复用 `parseUiRequestForRemote`/`parseFormHtmlForRemote`/`fitFormForRemote`/`readPlanFile`，超预算先移除 `form` 再跳过请求。
  - `automations.runs`：`before` 默认 0、`limit` 默认 20/最大 50，按创建时间倒序返回；`output/error` 截断 4000，预检输出 1000；单页序列化总大小 ≤ 1.5 MiB，超预算提前结束并按实际数量计算 `nextBefore`；不返回 `sessionFile` 和预检命令；`nextBefore` 无更多为 `null`。
  - `automations.setStatus` / `runNow` / `cancelRun` / `ui.respond`：分别调用 `deps.automations.setStatus/runNow/cancelRun/uiResponse`；`ui.respond` 把 `{...response, id:requestId}` 交给 `AutomationService.uiResponse(runId, requestId)`；错误映射：不存在/已删除/失效/已处理/已结束 → `NOT_FOUND`，正在运行/忙 → `BUSY`，其余 → `BAD_REQUEST`。

### 8.5 桌面同步

- `notifyRenderer("ompbuddy:remote:session-opened", {workspace, session})`：`session` 为完整 SessionInfo（含 file/dir/id/cwd/groupCwd/title/createdAt/updatedAt/status/mode）。
- 手机 `session.new`/`session.open`/`session.send` 切换会话时都发此事件；桌面 `App.tsx` 监听并切到该会话。
- 桌面主动切换：main 的 `ompbuddy:kernel:command` 钩子调用 `handleKernelCommand` → 更新映射并广播 `session.changed` 给手机。
- 桌面 `ompbuddy:kernel:ui-response` 成功后 main 调 `handleUiResponseFromDesktop`。

## 9. `main.ts` 接线

1. 在 store/statusStore 初始化后（`app.whenReady` 内、createWindow 附近）创建 `RemoteService`；`desktopName = os.hostname()`（限制 64 字符，空则 "OmpBuddy Desktop"）。
2. `deps.listWorkspaces`：`store.get().workspaces` 映射 `{id: workspaceIdFor(ws), path: ws, name: workspaceNames[ws] || path.basename(ws) || ws}`。
3. `kernel.on("frame")` 现有回调里增加 `remoteService?.handleKernelFrame(resolved, frame)`（放在转发 renderer 前/后均可；确保异常不阻断 renderer）。
4. `kernel.on("exit")` 增加 `remoteService?.handleKernelExit(resolved, code, signal)`。
5. `ompbuddy:kernel:command` handler：`const data = await kernel.send(...)` 后 `void remoteService?.handleKernelCommand(workspace, command, data).catch(...)`。
6. `ompbuddy:kernel:ui-response` handler：`currentKernel(workspace).respondUi(response)` 后调用 `remoteService?.handleUiResponseFromDesktop(workspace, typeof response.id==="string"?response.id:"")`。
7. 自动化桥接：`AutomationService.onChange` 回调调用 `remoteService?.handleAutomationsChanged("changed")`（保留桌面原有 `ompbuddy:automations:changed` 推送）；`AutomationService.notify` 回调调用 `remoteService?.handleAutomationNotice(notification)` 后再走桌面通知。`RemoteDeps.automations` 用闭包延迟读取 `requireAutomationService()` 的 `snapshot/setStatus/runNow/cancelRun/uiResponse`。
8. 新 IPC handler（全部 `IpcResult<T>`）：
   - `ompbuddy:remote:status` → `ok(remoteService.getStatus())`
   - `ompbuddy:remote:set-enabled` `(enabled: boolean)` → 更新 settings（`store.save({remoteEnabled: enabled})`）→ `remoteService.applySettings()` → 返回 status
   - `ompbuddy:remote:set-config` `({relayUrl?: string, registrationKey?: string})` → 校验 relayUrl（空或 `ws/wss/http/https` 合法 URL；归一化 http→ws、https→wss）；更新 settings.remoteRelayUrl；registrationKey 非 undefined 时 `remoteStore.setRegistrationKey`（空字符串清除）；`remoteService.applySettings()`；返回 status
   - `ompbuddy:remote:pairing:create` → `ok(await remoteService.createPairing())`（需 enabled 且 relayUrl 配置？允许先生成，UI 提示；建议 enabled 时）
   - `ompbuddy:remote:devices:revoke` `(deviceId: string)` → `remoteService.revokeDevice(deviceId)` → status
   - `ompbuddy:remote:regenerate` → `remoteService.regenerate()` → status
   - 注意：`remoteService.onChanged` 回调里 `mainWindow?.webContents.send("ompbuddy:remote:changed", status)`；窗口重建后也可推。
9. 开发测试钩子（仅 `!app.isPackaged`）：
   - 若 `process.env.OB_REMOTE_ENABLED === "1"` 或 `OB_REMOTE_RELAY_URL` 存在：启动时用 env 覆盖服务配置（不写 settings.json）：enabled=true、relayUrl=`OB_REMOTE_RELAY_URL || settings.remoteRelayUrl`、registrationKey=`OB_REMOTE_REGISTRATION_KEY`（如设置）；启动服务。
   - 若 `OB_REMOTE_PAIR_FILE` 为绝对路径：服务启动/重连后自动 `createPairing()` 并把 `{url, expiresAt}` 写入该文件（覆盖写，仅开发）；若 offer 过期可忽略。这样 E2E 脚本无需操作桌面 UI。
   - 打包构建必须忽略这些 `OB_REMOTE_*`（与 `OB_DEV_URL` 安全约定一致）。
10. `before-quit` / `window-all-closed`：`remoteService?.stop()`（不阻塞退出）。

## 10. preload / bridge / 类型

- `src/types.ts`：`Settings` 增加 `remoteEnabled?: boolean; remoteRelayUrl?: string;`；新增：
```ts
export interface RemoteDeviceInfo { id: string; name: string; pairedAt: number; lastSeenAt?: number; }
export interface RemotePairingInfo { url: string; expiresAt: number; qrDataUrl: string; }
export interface RemoteStatus { enabled: boolean; relayUrl: string; connected: boolean; connecting: boolean; lastError: string | null; hasRegistrationKey: boolean; devices: RemoteDeviceInfo[]; pairing: RemotePairingInfo | null; desktopName: string; }
export interface RemoteSessionOpenedPayload { workspace: string; session: SessionInfo; }
export interface RemoteUiResolvedPayload { workspace: string; requestId: string; }
```
- `electron/store.ts`：`normalizeSettings` 保留/校验 `remoteEnabled`（boolean）、`remoteRelayUrl`（string；trim；空或合法 URL；`http/https` 归一化为 `ws/wss`；其他丢弃）。`OmpBuddySettings` 类型在 store.ts 同步。
- `electron/preload.ts`：`remoteStatus()`, `remoteSetEnabled(enabled)`, `remoteSetConfig(payload)`, `remoteCreatePairing()`, `remoteRevokeDevice(deviceId)`, `remoteRegenerate()`, `onRemoteChanged(cb)`, `onRemoteUiResolved(cb)`, `onRemoteSessionOpened(cb)`（事件监听返回取消函数）。
- `src/bridge.ts`：对应 `api.remoteStatus()` 等返回 `IpcResult<T>`；事件直接转发。

## 11. 渲染端 UI

- `SettingsModal.tsx`：`BASE_SECTIONS` 增加 `"remote"`；`SECTION_LIST` 增加 `{id:"remote", label:t("远程控制"), icon:<Smartphone size={15}/>}`；渲染 `<RemoteControlPanel ... onToast={onToast} />`。
- `RemoteControlPanel.tsx`：
  - 挂载时 `api.remoteStatus()`；订阅 `api.onRemoteChanged(status)`；卸载取消。
  - 显示状态：已启用/未启用、中继连接状态（已连接/连接中/未连接）、最后错误。
  - 开关：调用 `remoteSetEnabled`，成功后更新 status。
  - 中继地址输入框 + 保存按钮：默认显示官方地址 `wss://ompbdc.atoken.tech`，可填写自部署地址并保存；清空保存回退默认。注册密钥输入框（placeholder "已设置，留空保持不变" / 未设置） + 保存；调用 `remoteSetConfig`。注册密钥优先级：dev 覆盖 > 用户保存的 `remote/registration-key` > 构建注入的官方密钥（仅官方 URL）；密钥是部署方配置，不提交源码，官方安装包通过构建时注入实现开箱即用。
  - 「配对新设备」按钮：调用 `remoteCreatePairing`，显示 QR（`<img src={pairing.qrDataUrl} alt="配对二维码" />`）、链接文本、复制按钮（`navigator.clipboard.writeText` 或现有 clipboard API）、倒计时（每秒刷新，过期隐藏/提示）；按钮禁用条件：未启用/无 relayUrl/connecting? 允许生成但提示先启用。
  - 设备列表：名称、deviceId 短码、配对时间、最近连接时间；每项「撤销」按钮（确认后调用 `remoteRevokeDevice`）。
  - 「重新生成配对信息」按钮（确认弹窗：将断开所有设备并更换房间）；调用 `remoteRegenerate`。
  - 复用现有设置面板 CSS 类（`settings-desc`、`settings-row` 等，参考 `SettingsModal.tsx`/`AppearancePanel.tsx`），不新增 CSS 框架。
- `App.tsx`：
  - 新增 effect 订阅 `api.onRemoteUiResolved(({workspace, requestId}) => updatePendingUi(prev => prev.filter(item => item.request.id !== requestId)))`。
  - 订阅 `api.onRemoteSessionOpened(({workspace, session}) => { ... })`：
    - 若当前 `current.workspace` 与 session.cwd 不同或当前 session id 不同：若 `runningRef.current` 为 true 则只 `pushToast("info", t("远程已切换会话"))`；否则调用 `openSession(session)`（需从 refs 获取最新函数，可用 ref 包装或依赖列表）。
    - 若已是当前会话：`void loadSessionHistory(workspace, switchSeqRef.current)`。
  - 注意避免循环：`openSession` 内部调用 `kernelCommand` 的 `open_session` 会触发 `handleKernelCommand` → 广播 `session.changed`，但不会再发 `remote:session-opened`（该事件只由远程请求触发）。桌面主动切换通过 `session.changed` 通知手机。
- i18n：新增中文 `t("...")` 字符串；若 `src/lib/i18n.ts` 需要英文映射，可补充 `src/lib/locale.ts`/locale 文件（检查现有机制；无强制则保持中文 key 回退）。不要破坏现有 i18n 测试。

## 12. 测试

### 12.1 `tests/remote-crypto.test.cjs`

- 读取 `tests/fixtures/remote-noise-vectors.json`；用 `out/debug/electron/remote/crypto.js` 的确定性接口（`ephemeralKeys` 注入）：
  - responder 处理 msg1、生成 msg2 与向量逐字节一致；initiator 处理 msg2、生成 msg3 与向量一致；双方 finalize 的 handshakeHash（如需导出）与 send/recv key 与向量一致。
  - 传输：initiator 加密 plaintext1 → 向量 ciphertext；responder 解密；responder 加密 → 向量；initiator 加密第二条（nonce 1）→ 向量。
  - 篡改密文/错误 nonce/错误公钥必须抛错。
- 随机密钥生成/加解密往返 50 次；明文 65536 抛错。

### 12.2 `tests/remote-protocol.test.cjs`

- pairing URL 编解码往返；非法字段（非 ws/wss、room 长度、expiresAt 过期/超 5min+30s、proto 错误、base64 非法）拒绝。
- `workspaceIdFor` 与 `store.workspacePathKey` 行为一致（大小写/尾斜杠/win32）。
- 信封校验/方法白名单/参数校验；分块：>48KiB 消息分块后重组一致；超限/缺块/重复块拒绝；单块 <64KiB。
- `deviceIdFor` 稳定；`sessionKey` 格式。

### 12.3 `tests/remote-service.test.cjs`

用 mock `RemoteDeps` + 临时目录 + 可注入 `WebSocketImpl`/直接调用 service 的 `handleRelayOpen/Binary/Close`（建议 service 暴露 `__testHandleOpen` 或依赖注入 relay client；至少覆盖）：
- 首次配对：创建 offer → 模拟手机 Noise 握手（用 crypto 模块）→ 设备登记、offer 消费、收到 `server.ready`；重复使用同一 offer 被拒；过期 offer 被拒；白名单设备重连成功；未知设备无 pairSecret 被拒。
- 设备撤销：撤销后旧 connId 被 drop，重连被拒。
- 方法：`sessions.list` 过滤/映射；`session.open` 快照分页、CLI 拒绝、busy 拒绝；`session.history` 分页；`session.send` 映射 prompt/follow_up/steer、首次标题、状态更新；`session.abort`；`session.queue.remove`；`session.queue.promote`；`ui.respond` 校验/移除/通知 renderer；`session.resume` 缓冲命中/缺口回快照；自动化方法覆盖安全投影（无绝对路径/sessionFile/预检命令）、pending 10 条/512 KiB 预算、runs 分页/截断、setStatus/runNow busy/cancel/404、ui.respond 补 id/重复请求 404、`automations.changed`/`automation.notice` 广播。
- `tests/automations.test.cjs`：pending UI 增删/响应触发 `onChange`，保证远程事件桥接及时。
- 依赖：桌面主进程新增生产依赖 `parse5`（`scripts/package.mjs` 同时打包 `parse5`/`entities`），共享解析器 `electron/shared/html-form.ts` 供渲染端与远程端复用；测试覆盖结构化表单、超大表单回退（不截断提交值）、展示文本截断、计划全文截断、队列移除/提升、presentation 体积预算/快照提示/dismiss、启动及打开会话期间展示帧归属。
- 内核帧映射：`agent_start`、`message_start/update/end`（50ms 合并用可注入时钟或 fake timers）、`tool_execution_*`、`queue_update`（含 `liveSteered`）、`extension_ui_request`/`cancel`（含 presentation/control 帧转发、快照保留 `editorText`/`openUrl`、dismiss 与无映射缓冲）、`session_info_update`、`prompt_result`/`session_settled`。
- 白名单：未知 method → `BAD_REQUEST`；不允许的 `ui.respond` 字段被拒。
- 事件缓冲上限 1000 条。

### 12.4 必跑检查

```bash
npm run typecheck
npm test
npm run build:debug
npm run build:prod
```

（`npm test` 会先编译 debug electron 再跑 `tests/*.test.cjs`；新增测试必须不依赖网络/真实 Electron 窗口。）

## 13. 交付边界

- 不改 `vendor/oh-my-pi`；不引入新的状态库/CSS 框架；不删除现有功能。
- 不实现远程文件/终端/设置/模型管理/会话删除。
- 开发钩子 `OB_REMOTE_*` 仅未打包生效；不得在打包产物中读取。
- 完成后报告：改动文件、测试结果、未覆盖风险（例如真实模型审批格式差异）。
