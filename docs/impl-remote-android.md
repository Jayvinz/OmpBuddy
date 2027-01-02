# Android 端实现文档（KMP + Jetpack Compose）

- 关联需求：`docs/prd-remote-control.md`（协议/加密契约见 §4，必须逐条实现）
- 目录：`android/`（独立 Gradle 工程，不加入根 npm 构建）
- 架构：**Kotlin Multiplatform（KMP）**，为后续 iOS 端复用协议/加密/状态机；Android 端 UI 用 Jetpack Compose
- 实测设备：本机已启动模拟器 `emulator-5554`（Android 9 / API 28 / x86_64 / 1080x1920）；另有真机 `d7b5cbfe`，**不要操作真机**，只用 `emulator-5554`。

## 1. KMP 模块划分（优先于单模块方案）

```text
android/
  settings.gradle.kts          # include(":shared", ":app")
  shared/                      # KMP 共享模块
    build.gradle.kts           # kotlin multiplatform + serialization；androidTarget()；macOS host 条件声明 iOS targets
    src/commonMain/kotlin/com/ompbuddy/remote/shared/
      protocol/                # 信封/分块/模型/PairingOffer 校验/UiMessage 辅助
      crypto/                  # Noise_XX 状态机 + expect 原语接口（X25519/ChaCha20Poly1305/HMAC）
      net/                     # RemoteClient 状态机、请求/响应/事件、重连（依赖 expect WsTransport）
      data/                    # RemoteRepository 状态机、会话/消息/审批/重连；SecureStorage expect
    src/commonTest/kotlin/...  # Noise 向量、协议、分块、pairing、状态机单测
    src/androidMain/kotlin/... # BouncyCastle 加密 actual、OkHttp WsTransport actual、Android Keystore SecureStorage actual
    src/iosMain/kotlin/...     # 可编译占位 actual（X25519/ChaCha/WsTransport/SecureStorage 抛 UnsupportedOperationException，注明后续 CryptoKit/NSURLSessionWebSocketTask/Keychain）
  app/                         # Android 应用（Compose UI + 前台服务 + 通知 + 扫码）
    build.gradle.kts           # com.android.application + kotlin.android + compose；implementation(project(":shared"))
    src/main/java/com/ompbuddy/remote/  # MainActivity、UI 页面、前台服务、通知、扫码
    src/main/AndroidManifest.xml
    src/main/res/xml/network_security_config.xml
  app/src/test/...             # 可选 Android 侧纯逻辑测试（核心测试放 shared/commonTest）
```

KMP 规则：
- `commonMain` 不得 import Android/OkHttp/BouncyCastle；只用 Kotlin 标准库、kotlinx.coroutines、kotlinx.serialization。
- 加密：`expect` 原语（X25519、ChaCha20-Poly1305、HMAC-SHA256；HMAC 可纯 Kotlin 实现），Noise_XX 状态机放 `commonMain`；`androidMain` 用 BouncyCastle 真实实现；`iosMain` 仅保留可编译占位 actual（不要求 iOS 功能完成，本机 Windows 不编译 iOS）。
- 网络：`commonMain` 定义 `WsTransport`/事件接口，`RemoteClient` 协议与 Noise 状态机在 commonMain；`androidMain` 用 OkHttp 实现；`iosMain` 占位（后续 NSURLSessionWebSocketTask）。
- 存储：`commonMain` 定义 `SecureStorage`；`androidMain` 用 Android Keystore AES-GCM + SharedPreferences；`iosMain` 占位（后续 Keychain）。
- iOS targets：仅 macOS host 声明 `iosX64/iosArm64/iosSimulatorArm64`（Windows 上跳过 target 配置但保留 `iosMain` 目录），避免 Windows 构建失败；在文档/README 中写明 iOS 后续接入点。
- Android 构建/单测任务必须通过：`./gradlew :shared:testDebugUnitTest :app:assembleDebug --console=plain`（具体任务名按 KMP 插件实际调整，并在报告中给出）；APK 输出 `android/app/build/outputs/apk/debug/app-debug.apk`。

## 2. 构建环境与版本

- JDK 17（`C:\Users\garen\.jdks\ms-17.0.19`）；`ANDROID_HOME=D:\Android\Sdk`；SDK platforms 含 android-35，build-tools 含 35.0.0。
- Gradle 8.9 已缓存：`C:\Users\garen\.gradle\wrapper\dists\gradle-8.9-bin\...\gradle-8.9`；AGP `8.7.3`、Kotlin `2.1.21`、Compose 编译器插件 `2.1.21`、序列化插件 `2.1.21`、coroutines `1.10.1`、serialization-json `1.7.3`、OkHttp `4.12.0`、BouncyCastle `bcprov-jdk18on:1.77`、Compose runtime/ui/foundation/material-icons 1.7.6、material3 `1.3.1`、activity-compose `1.9.0`、lifecycle `2.8.7` 均已在 Gradle 缓存。缺的依赖（如 CameraX/ZXing）可通过已配置代理下载（`~/.gradle/gradle.properties` 已有 `127.0.0.1:7890`）。
- 依赖建议：
  - `implementation("androidx.core:core-ktx:1.13.1")`
  - `implementation("androidx.activity:activity-compose:1.9.0")`
  - `implementation("androidx.lifecycle:lifecycle-runtime-ktx:2.8.7")`
  - `implementation("androidx.lifecycle:lifecycle-runtime-compose:2.8.7")`
  - `implementation("androidx.compose.ui:ui:1.7.6")`
  - `implementation("androidx.compose.foundation:foundation:1.7.6")`
  - `implementation("androidx.compose.material3:material3:1.3.1")`
  - `implementation("androidx.compose.material:material-icons-core:1.7.6")`
  - `implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.10.1")`
  - `implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")`
  - `implementation("com.squareup.okhttp3:okhttp:4.12.0")`
  - `implementation("org.bouncycastle:bcprov-jdk18on:1.77")`
  - QR 扫码：`implementation("com.google.zxing:core:3.5.3")` + `androidx.camera:camera-core/camera-camera2/camera-lifecycle/camera-view:1.3.4`（需下载；若下载/编译不可用，可降级为「粘贴链接」为主，但保留扫码入口的占位提示并明确报告）。
  - `testImplementation("junit:junit:4.13.2")`、`testImplementation("org.bouncycastle:bcprov-jdk18on:1.77")`、`testImplementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.7.3")`。
- 插件：`com.android.application` 8.7.3、`org.jetbrains.kotlin.multiplatform` 2.1.21（`:shared`）、`org.jetbrains.kotlin.android` 2.1.21、`org.jetbrains.kotlin.plugin.compose` 2.1.21、`org.jetbrains.kotlin.plugin.serialization` 2.1.21。
- `compileSdk = 35`、`minSdk = 28`、`targetSdk = 35`；Java 17；`namespace = "com.ompbuddy.remote"`。
- `android/local.properties` 写入 `sdk.dir=D\:\\Android\\Sdk`（**不提交**，加入 `.gitignore`）。
- 生成/提供 Gradle wrapper（`gradlew`、`gradlew.bat`、`gradle/wrapper/*`），distributionUrl 指向 `gradle-8.9-bin.zip`；可用缓存中的 gradle 8.9 可执行文件运行 `gradle wrapper --gradle-version 8.9`。不要提交 `.gradle/`、`build/`、`app/build/`、`local.properties`、keystore。
- 构建命令（在 `android/`）：
  ```bash
  ./gradlew :app:testDebugUnitTest :app:assembleDebug --console=plain
  ```
  Windows 用 `gradlew.bat`。APK 输出 `app/build/outputs/apk/debug/app-debug.apk`。

## 3. 文件结构（在 §1 模块划分基础上）

```text
android/
  settings.gradle.kts
  build.gradle.kts
  gradle.properties
  gradlew / gradlew.bat / gradle/wrapper/...
  app/build.gradle.kts
  app/src/main/AndroidManifest.xml
  app/src/main/res/xml/network_security_config.xml
  app/src/main/res/values/strings.xml, themes.xml
  shared/src/commonMain/...      # 协议/加密状态机/网络状态机/Repository（见 §1）
  shared/src/androidMain/...     # BC 原语 + OkHttp WsTransport + Android Keystore SecureStorage
  shared/src/iosMain/...         # 占位 actual（后续 iOS 实现）
  shared/src/commonTest/...      # NoiseVectorTest / ProtocolTest / PairingParseTest / RepositoryTest
  shared/src/commonTest/resources/remote-noise-vectors.json  # 从 tests/fixtures 复制
  app/src/main/java/com/ompbuddy/remote/
    MainActivity.kt
    RemoteApp.kt                 # Application：初始化 Repository/通知渠道
    net/RemoteForegroundService.kt
    ui/AppRoot.kt                # 页面切换与全局状态
    ui/PairingScreen.kt          # 粘贴链接 + 扫码
    ui/QrScannerScreen.kt        # CameraX + ZXing（可降级）
    ui/SessionListScreen.kt
    ui/ChatScreen.kt
    ui/ApprovalDialog.kt
    ui/Theme.kt
```

## 4. 协议与加密（Kotlin commonMain + androidMain actual）

### 3.1 数据模型

- 用 kotlinx.serialization `Json { ignoreUnknownKeys = true; encodeDefaults = false; explicitNulls = false }`。
- `Envelope`：`v:Int=1, kind:String, id:String?=null, method:String?=null, params:JsonObject?=null, result:JsonObject?=null, error:RemoteError?=null, event:String?=null, seq:Long?=null, data:JsonObject?=null, chunkId:String?=null, index:Int?=null, count:Int?=null, dataBase64:String?=null`（`chunk.data` 用 `@SerialName("data")`；与普通 `data` 冲突时用 `JsonObject` 手工构建更简单：建议信封用 `JsonObject` 构建/解析，少踩序列化坑）。
- 模型：`PairingOffer`, `Workspace`, `RemoteSession`, `UiMessage`（`content: List<JsonObject>`）, `Snapshot`, `UiRequest`, `SessionEvent`。提供辅助函数：`textOf(message)`、`thinkingOf(message)`、`toolCalls(message)`、`toolResults(message)`、`titleOf`。
- `PairingOffer` 校验（与 PRD §4.1 一致）：
  - `v==1`、`proto==1`、`relay` 为 `ws://` 或 `wss://`（非本地地址要求 `wss://`；本地 `127.0.0.1/localhost/10.0.2.2` 允许 `ws://`）、`room` 43 字符 base64url→32B、`desktopKey` base64→32B、`pairSecret` 43 字符 base64url→32B、`expiresAt` 未来且 ≤ now+5min+30s、`name` 非空 ≤64。
  - 解析入口：`parsePairingInput(input: String): PairingOffer`：接受 `ompbuddy://pair?code=...`（也允许 `ompbuddy://pair#...`）或裸 base64url code；前后空白忽略；非法给明确错误。
- 分块：发送时 UTF-8 JSON 字节 > 48 KiB 按 40 KiB 切片，封装 `kind:"chunk"`（`data` 为 base64）；接收端按 `chunkId` 重组，总字节 ≤ 2 MiB、块数 ≤ 128；超限报错并断开。

### 3.2 Noise_XX（BouncyCastle）

- 使用 `org.bouncycastle.crypto`：
  - X25519：`X25519PrivateKeyParameters(raw, 0)` / `X25519PublicKeyParameters(raw, 0)` / `X25519Agreement().init(priv); calculateAgreement(pub, out, 0)`。
  - 公钥导出：`priv.generatePublicKey().encoded`（32 字节）；keypair 生成 `X25519PrivateKeyParameters(SecureRandom())`。
  - ChaCha20-Poly1305：`ChaCha20Poly1305()` + `AEADParameters(KeyParameter(key), 128, nonce12, ad)`；`processBytes`/`doFinal` 输出 `ciphertext||tag`；解密失败抛 `InvalidCipherTextException`。
  - HMAC-SHA256：`HMac(SHA256Digest())`，`init(KeyParameter(key))`，`update`，`doFinal`；HKDF 按 Noise 手写两输出：`temp=HMAC(ck, ikm)`、`o1=HMAC(temp,0x01)`、`o2=HMAC(temp,o1||0x02)`。
  - Nonce：12 字节，前 4 字节 0，后 8 字节小端计数器。
- 实现 `NoiseInitiator` / `NoiseResponder`，与桌面接口对称；**测试构造器必须允许注入临时私钥**，以便逐字节匹配 `tests/fixtures/remote-noise-vectors.json`：
  - 向量文件字段：`keys.initiatorStaticPrivate/Public`、`responderStaticPrivate/Public`、`initiatorEphemeralPrivate/Public`、`responderEphemeralPrivate/Public`（均 base64 raw 32B）；`handshake.msg1/msg2/msg3`、`msg3Payload`、`handshakeHash`、`initiatorSendKey/initiatorRecvKey/responderSendKey/responderRecvKey`；`transport[]`（direction/nonce/plaintext/ciphertext）。
  - 测试要求：initiator 用固定临时私钥生成 msg1 == 向量；responder 用固定临时私钥处理 msg1 生成 msg2 == 向量；initiator 处理 msg2 生成 msg3 == 向量且解出 msg3Payload；responder 解 msg3；双方密钥/hash 与向量一致；transport 加密/解密逐字节一致；篡改密文抛错。
- 握手 payload（msg3）JSON：`{"deviceName":"Android","pairSecret":"...","proto":1}`（重连省略 pairSecret）。
- 校验桌面静态公钥：initiator `processMessage2` 返回 `remoteStatic`，必须等于 offer/本地保存的 `desktopKey`（`constantTimeEquals`），否则断开。

## 5. 网络层 `RemoteClient.kt`（commonMain 状态机 + androidMain WsTransport）

- OkHttp `OkHttpClient.Builder().pingInterval(20, TimeUnit.SECONDS).connectTimeout(10s).readTimeout(0).build()`；WS 连接 URL：`relay.trimEnd('/') + "/v1/client/" + room`（注意 relay 是 `ws://`/`wss://`，OkHttp `Request.Builder().url(...)` 支持 ws/wss）。
- 状态机：`DISCONNECTED → CONNECTING → WS_OPEN → HANDSHAKING → READY`；`onFailure/onClosed` 触发重连（指数退避 1s→30s + 随机抖动，最大 30s；用户主动断开/解除配对不重连；HTTP 503 也退避）。
- 连接流程：
  1. WebSocket onOpen 后等待文本 `{"t":"ready","connId":...}`（超时 15s）。
  2. 发送 Noise msg1（二进制）；等待 msg2；处理 msg2（校验 desktopKey）发送 msg3；握手完成进入 READY。
  3. 收到二进制帧：必须 `[0x01][len][connId]` 且 connId 等于自己的；Noise decrypt → chunk assembler → 信封处理。
  4. 文本帧：`ready` 之外忽略；错误关闭。
- 请求/响应：`suspend fun request(method, params: JsonObject, timeoutMs = 30_000): JsonObject`；`CompletableDeferred` map by id；超时移除并抛 `RemoteException(code, message)`；`session.send`/`session.new` 超时 90s。并发请求允许；收到 `res` 完成对应 deferred；`error` 映射异常。
- 事件流：`MutableSharedFlow<RemoteEvent>`（replay=0, extraBufferCapacity=64）；`session.resume` 在重连后由 Repository 对当前打开的会话调用（`lastSeq`）。
- 发送分块：`sendEnvelope(JsonObject)`：`encodeChunks` → 每块 Noise encrypt → binary frame；发送在单线程/串行队列确保 nonce 顺序（Noise nonce 必须严格递增；所有加密/发送必须在同一锁内完成）。
- 连接关闭：清理 pending（异常 `DISCONNECTED`）、清空 Noise 状态；重连后重新握手。

## 6. 数据与安全 `SecretStore.kt` / `RemoteRepository.kt`

- `SecretStore`：
  - SharedPreferences `ompbuddy_remote`：`pairing` JSON（`relay, room, desktopKey, deviceName, desktopName, deviceId`）、`encryptedPrivateKey`（base64 iv+ciphertext）、`encryptedPublicKey`? 公钥可明文存；`lastSessionId/workspaceId` 可选。
  - Android Keystore：alias `ompbuddy_remote_aes`，AES/GCM/NoPadding，256 位；首次生成；加密/解密静态私钥 32 字节；Keystore 不可用/解密失败 → 清空配对并要求重新配对。
  - 配对成功才保存；`pairSecret` 永不写入存储。
- `RemoteRepository`（Application 单例，`StateFlow`）：
  - `connectionState: StateFlow<ConnectionState>`（`Unpaired/Disconnected/Connecting/Handshaking/Connected/Error(message)`）。
  - `desktopName`, `workspaces`, `sessions`, `currentSession: SessionUiState?`（`snapshot` + `messages: List<UiMessage>` + `running` + `queue` + `pendingUi: List<UiRequest>` + `lastSeq` + `loading`）。
  - 方法：`pairFromInput(input)`、`connect()`、`disconnect()`、`unpair()`、`refreshSessions()`、`openSession(session)`、`loadOlder()`、`newSession(workspaceId)`、`send(text, mode)`、`abort()`、`respondUi(request, response)`。
  - 连接成功（`server.ready`）后：启动/保持前台服务，刷新 `sessions.list`；若之前有当前会话则 `session.open` 恢复。
  - 事件处理：
    - `message`：按 `messageId`/`key` 更新或追加（`start`/`update` 替换 `live:<id>`，`end` 替换并设 `streaming=false`）；若当前会话匹配。
    - `tool`：更新工具状态（可作为消息内工具卡片状态；至少维护 `toolStates` map 供 UI 显示运行/完成/错误）。
    - `turn.started` → `running=true`；`turn.finished` → `running=false`，刷新 sessions 列表；错误/失败显示 toast。
    - `session.status`/`session.title` → 更新 sessions 与当前会话标题。
    - `queue.updated` → 更新排队列表。
    - `ui.request` → 加入 `pendingUi`（若属于当前会话/工作区）并发本地通知；`ui.resolved` → 移除并取消通知。
    - `session.changed` → 若当前会话属于该 workspace 且 sessionId 不同，提示「桌面已切换会话」并重新 `session.open` 新 session（或回到列表）；简单安全策略：刷新 sessions，若当前打开会话与事件不同，调用 `openSession` 最新会话（通过 `sessions.list` 找 sessionId），失败则回列表。
    - `sessions.changed` → 防抖 300ms 刷新列表。
    - 重连后：若当前会话存在，`session.resume(lastSeq)`；`events` 依次应用；`snapshot` 替换当前状态。
  - 发送：`session.send` 的 `mode`：若当前 `running` 默认 `followUp`（UI 可切换 steer）；否则 `prompt`。成功后清空输入（UI 控制）。
- 前台服务 `RemoteForegroundService`：
  - 权限：`INTERNET`、`ACCESS_NETWORK_STATE`、`FOREGROUND_SERVICE`、`FOREGROUND_SERVICE_CONNECTED_DEVICE`、`POST_NOTIFICATIONS`、`CAMERA`。
  - `onStartCommand`：`ServiceCompat.startForeground(this, 1001, notification, if (SDK>=29) FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE else 0)`；通知渠道 `remote_connection`，内容随连接状态更新（Connected/Connecting/Disconnected + desktopName）；`START_STICKY`。
  - `RemoteRepository` 持有连接；Service 仅保活 + 通知（避免重复连接）。
  - `POST_NOTIFICATIONS`：API 33+ 首次进入主界面请求；API 28 直接发通知。
  - 通知：审批 `ui.request` 用独立通知 ID（hash requestId），点击 PendingIntent 打开 MainActivity；`turn.finished` 失败/完成可选提示（仅当 App 不在前台时；可用 `ProcessLifecycleOwner` 或简单 `MainActivity.visible` 标志）。
- 解除配对：断开 WS、停止服务、清 SharedPreferences/Keystore 配对数据（保留或重置设备密钥？重新配对可生成新密钥；v1 直接清空并生成新密钥）；清空状态回配对页。

## 7. UI（Compose，app 模块）

- `MainActivity`：`ComponentActivity`，`setContent { OmpBuddyRemoteTheme { AppRoot() } }`；处理 `intent.dataString`（`onCreate`/`onNewIntent`）：若 `ompbuddy://pair?...` 则调用 `repository.pairFromInput(url)` 并切到主界面；`launchMode="singleTask"`，`android:exported="true"`，intent-filter：`VIEW` + `scheme="ompbuddy"` + `host="pair"`。
- `AppRoot`：
  - 未配对：`PairingScreen`（标题 "OmpBuddy Remote"；说明；`OutlinedTextField` 粘贴配对链接；按钮 "连接"；按钮 "扫码配对"；错误文案；loading）。
  - 已配对：按 `currentSession == null` 显示 `SessionListScreen`，否则 `ChatScreen`；`BackHandler` 从 Chat 返回列表。
  - 全局：`ApprovalDialog` 当 `pendingUi` 非空且当前会话匹配时显示（或在任何页面显示第一个 pending）。
- `PairingScreen`：粘贴框支持 `ompbuddy://pair?...` 或裸 code；`连接` 调用 `pairFromInput`；`扫码配对` 打开 `QrScannerScreen`（CameraX Preview + ImageAnalysis + ZXing `MultiFormatReader` 解码 QR；请求 CAMERA 权限；识别到 `ompbuddy://pair...` 后回填并自动配对；无相机/权限拒绝时提示用粘贴）。文案包含 "粘贴配对链接"、"连接"、"扫码配对"。
- `SessionListScreen`：
  - 顶栏：桌面名 + 连接状态（"已连接"/"连接中…"/"未连接"）+ 刷新按钮 + 菜单（"解除配对"）。
  - 工作区筛选 chips（全部 + 各工作区名）。
  - 会话列表：标题（空则 "未命名会话"）、状态标签（工作中/待处理/已完成/失败/计划中）、更新时间（相对/本地时间）、CLI 标记（"CLI（不支持远程）"，禁用点击）。点击调用 `openSession`。
  - 右下 FAB "新会话"：若多个工作区弹选择（或使用当前筛选/第一个）；调用 `newSession`。
  - 空态："暂无会话，点击新会话开始"。
- `ChatScreen`：
  - 顶栏：返回、标题、运行状态、连接状态；运行中显示 "停止" 按钮（调用 `abort`）；菜单可刷新。
  - 消息 `LazyColumn`（reverseLayout=false，自动滚动到底部）：顶部 "加载更早消息"（hasMore 时）；消息渲染：
    - `user`：右对齐气泡文本。
    - `assistant`：文本（Markdown 简化为纯文本/保留换行；代码块可等宽字体）、`thinking` 折叠（点击展开）、`toolCall` 卡片（名称 + args 摘要，运行中/完成/错误状态来自 `toolStates`）、`toolResult` 卡片（等宽，错误红色，截断显示）。
    - 流式消息末尾显示光标/加载指示。
  - 底部：排队提示（若有）；`OutlinedTextField` 输入；运行中可切换 "排队"/"引导"（默认排队）；按钮 "发送"；运行中额外 "停止" 或顶栏停止。
  - 审批：`ApprovalDialog`（见下）。
- `ApprovalDialog`：
  - 显示 `title`/`message`；`approval` 时显示警告 "选择非批准项或取消均视为拒绝"。
  - `select`：选项列表（单选：点击即发送 `{"value": option}`；`selectionMarker=="checkbox"` 时按桌面逻辑：点击任意项发送 `{"value": option}`；显示 `optionDetails` 描述；`planFilePath` 显示路径）。底部 "取消" → `{"cancelled":true}`。
  - `confirm`：消息 + "取消"（`{"confirmed":false}`）/"确认"（`{"confirmed":true}`）。
  - `input`/`editor`：输入框（secret 用密码框；prefill 预填）+"取消"/"确定"（`{"value": text}`）。
  - `ask`：按 `questions` 渲染每题选项（单选/多选）+ 自定义输入；"提交" 发送 `{"answers":[{"id","selectedOptions":[...],"customInput"?}]}`；"取消"。
  - `form`：显示 "请在桌面处理此表单" + "取消"（发送 `{"cancelled":true}`）。
  - 提交后禁用按钮；收到 `ui.resolved` 关闭；请求消失/会话切换时关闭。
- 文案使用中文（与 OmpBuddy 一致）；按钮文本明确，便于 UI 自动化（"连接"、"新会话"、"发送"、"停止"、"确认"、"取消"、"解除配对"）。不要依赖只有图标无 contentDescription 的按钮；图标按钮加 `contentDescription`。
- 主题：Material3 深/浅色跟随系统；简洁即可，不引入第三方 UI 库。

## 8. 测试（KMP commonTest + Android 构建）

- `NoiseVectorTest`（commonTest）：读取 `shared/src/commonTest/resources/remote-noise-vectors.json`（从根 `tests/fixtures/remote-noise-vectors.json` 复制），按 §4.2 校验全部向量与篡改拒绝。
- `ProtocolTest`：pairing URL 编解码/校验（非法字段、过期、超 TTL、非法 relay、错误 room 长度）；信封编解码；分块重组与超限拒绝；`UiMessage` 辅助函数；`workspaceId` 不需要（客户端只消费 id）。
- `PairingParseTest`：`ompbuddy://pair?code=...`、裸 code、前后空白、非法输入报错。
- 运行：`./gradlew :shared:testDebugUnitTest :app:assembleDebug --console=plain`（任务名按实际 KMP 配置调整），确认单测通过与 APK 产出。
- 模拟器安装/启动（实测由主代理/或你完成后记录）：
  ```bash
  adb -s emulator-5554 install -r android/app/build/outputs/apk/debug/app-debug.apk
  adb -s emulator-5554 shell am start -W -a android.intent.action.VIEW -d "ompbuddy://pair?code=..." com.ompbuddy.remote
  ```
  模拟器通过 `adb reverse tcp:8787 tcp:8787` 可访问宿主机 `ws://127.0.0.1:8787`；`network_security_config.xml` 允许 `127.0.0.1/localhost/10.0.2.2` 明文，其余禁止明文（生产必须 wss）。

## 9. 交付边界

- 只新增 `android/` 与文档；不修改桌面/Go 代码。
- KMP 共享代码必须可复用：协议/加密状态机/连接与仓库状态机放 `commonMain`；iOS 端 v1 只保留可编译占位 actual 与 target 配置，不要求 iOS 功能实测。
- 不实现 iOS、推送、文件/终端/设置/模型管理、CLI 会话、`form` 完整渲染。
- 不提交 `local.properties`、构建产物、`.gradle/`、keystore、模拟器数据。
- 完成后报告：Gradle 版本/依赖实际下载情况、单测与 APK 构建结果、扫码功能是否可用（若因依赖/相机降级需说明）。
