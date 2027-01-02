# OmpBuddy Remote — Android (KMP + Jetpack Compose)

Kotlin Multiplatform client for the OmpBuddy remote control protocol (`docs/prd-remote-control.md` §4, `docs/impl-remote-android.md`). The shared core lives in `:shared` so a future iOS app can reuse protocol, Noise, connection and repository state machines; the Android app lives in `:app`.

## Modules

- `:shared` — `org.jetbrains.kotlin.multiplatform` + `com.android.library` + serialization.
  - `commonMain` (pure Kotlin, no Android/OkHttp/BouncyCastle):
    - `protocol/` — Base64/Base64url codec, pairing offer parsing/validation, envelopes, chunking (`encodeApplicationMessage` / `ChunkAssembler`), UiMessage/UiRequest/Snapshot models and helpers (`textOf`, `thinkingOf`, `toolCalls`, `toolResults`, `titleOf`).
    - `crypto/` — pure Kotlin SHA-256 + HMAC-SHA256, `X25519`/`ChaCha20Poly1305` expect interfaces, Noise_XX state machine (`NoiseInitiator`, `NoiseResponder`, `NoiseTransport`).
    - `net/` — `WsTransport`/`WsConnection`/`WsEvent` abstraction and `RemoteClient` (relay framing, Noise handshake, request/response, event flow, reconnect backoff).
    - `data/` — `SecureStorage` expect interface, `RemoteRepository` state machine (pairing, connection, sessions, messages, tools, queue, approvals, resume).
  - `androidMain` actuals:
    - X25519 + ChaCha20-Poly1305 via BouncyCastle (`bcprov-jdk18on:1.77`), verified against `tests/fixtures/remote-noise-vectors.json`.
    - WebSocket via OkHttp 4.12.0 (`WsTransport.android.kt`).
    - Storage via Android Keystore AES-256-GCM + SharedPreferences (`SecureStorage.android.kt`); `pairSecret` is never persisted.
    - `platformNowMillis` / `secureRandomBytes`.
  - `iosMain` placeholders (compile-ready on macOS, throw `UnsupportedOperationException` with follow-up notes):
    - Crypto → CryptoKit/CommonCrypto; WebSocket → `NSURLSessionWebSocketTask`; storage → Keychain.
  - `commonTest` — Noise vector test, protocol/chunking tests, pairing parse tests, RemoteClient and RemoteRepository state machine tests using an in-memory relay/desktop that runs the real Noise/XX protocol.
- `:app` — Android Compose UI (pairing via paste/QR, session list, chat streaming/history/stop/queue, approval dialogs, local notifications, foreground service, deep link `ompbuddy://pair?code=...`).

## iOS targets

iOS targets (`iosX64`, `iosArm64`, `iosSimulatorArm64`) are declared in `shared/build.gradle.kts` only when the host OS is macOS, so Windows/Linux builds stay green. `shared/src/iosMain` and `shared/src/iosTest` are kept in the tree; when iOS targets are enabled on macOS, implement the placeholder actuals there (CryptoKit, NSURLSessionWebSocketTask, Keychain, NSBundle test resource loader).

## Build & test

Requirements: JDK 17, Android SDK with platform 35 and build-tools 35.0.0 (`ANDROID_HOME` or `local.properties` with `sdk.dir`). Gradle wrapper points at Gradle 8.9.

```bash
./gradlew :shared:testDebugUnitTest :app:assembleDebug --console=plain
```

- Shared unit tests: `:shared:testDebugUnitTest` (includes Noise vectors in `shared/src/commonTest/resources/remote-noise-vectors.json`).
- APK output: `app/build/outputs/apk/debug/app-debug.apk`.
- Optional emulator check (only `emulator-5554`, never physical devices):

```bash
adb -s emulator-5554 install -r app/build/outputs/apk/debug/app-debug.apk
adb -s emulator-5554 shell am start -W -n com.ompbuddy.remote/.MainActivity
# or deep link:
adb -s emulator-5554 shell am start -W -a android.intent.action.VIEW -d "ompbuddy://pair?code=<...>" com.ompbuddy.remote
```

For a local relay on the host: `adb -s emulator-5554 reverse tcp:8787 tcp:8787` and use `ws://127.0.0.1:8787` in the pairing offer. Cleartext is allowed only for `127.0.0.1`, `localhost` and `10.0.2.2` (`res/xml/network_security_config.xml`); production requires `wss://`.

## QR scanning

CameraX 1.3.4 (`camera-core`, `camera-camera2`, `camera-lifecycle`, `camera-view`) + ZXing core 3.5.3 decode QR codes from the camera preview. If CAMERA permission is denied or no camera is available, the scanner shows a message and the user can fall back to pasting the pairing link.

## Dependencies

Pinned versions: Gradle 8.9, AGP 8.7.3, Kotlin 2.1.21, coroutines 1.10.1, serialization-json 1.7.3, OkHttp 4.12.0, BouncyCastle 1.77, Compose 1.7.6, material3 1.3.1, activity-compose 1.9.0, lifecycle 2.8.7. CameraX 1.3.4 and ZXing 3.5.3 are fetched through the configured Gradle proxy.

## Limitations (v1)

- `form` approval requests show "请在桌面处理此表单" with a cancel action; no HTML form rendering.
- iOS actual implementations are placeholders only (not built on Windows).
- No push notifications, file/terminal/settings/model management, CLI sessions, or transcript caching beyond the current in-memory session view.
