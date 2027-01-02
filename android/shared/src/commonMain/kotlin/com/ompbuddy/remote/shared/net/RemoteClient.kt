package com.ompbuddy.remote.shared.net

import com.ompbuddy.remote.shared.crypto.KeyPair
import com.ompbuddy.remote.shared.crypto.NoiseException
import com.ompbuddy.remote.shared.crypto.NoiseInitiator
import com.ompbuddy.remote.shared.crypto.NoiseTransport
import com.ompbuddy.remote.shared.crypto.constantTimeEquals
import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.ChunkAssembler
import com.ompbuddy.remote.shared.protocol.ERR_DISCONNECTED
import com.ompbuddy.remote.shared.protocol.ERR_INTERNAL
import com.ompbuddy.remote.shared.protocol.ERR_TIMEOUT
import com.ompbuddy.remote.shared.protocol.ProtocolException
import com.ompbuddy.remote.shared.protocol.RemoteJson
import com.ompbuddy.remote.shared.protocol.encodeApplicationMessage
import com.ompbuddy.remote.shared.protocol.handshakePayload
import com.ompbuddy.remote.shared.protocol.longOrNull
import com.ompbuddy.remote.shared.protocol.objOrNull
import com.ompbuddy.remote.shared.protocol.parseEnvelopeText
import com.ompbuddy.remote.shared.protocol.requestEnvelope
import com.ompbuddy.remote.shared.protocol.stringOrNull
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CompletableDeferred
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
import kotlinx.coroutines.channels.Channel
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlin.random.Random

enum class ClientState { DISCONNECTED, CONNECTING, WS_OPEN, HANDSHAKING, READY }

class RemoteException(val code: String, message: String) : Exception(message)

data class RemoteEvent(val event: String, val seq: Long?, val data: JsonObject)

private sealed interface ReadyOutcome {
    data class Ready(val connId: String) : ReadyOutcome
    data class Terminal(val event: WsEvent) : ReadyOutcome
    data class ProtocolError(val message: String) : ReadyOutcome
    data object Timeout : ReadyOutcome
}

private sealed interface BinaryOutcome {
    data class Data(val bytes: ByteArray) : BinaryOutcome
    data class Terminal(val event: WsEvent) : BinaryOutcome
    data object Timeout : BinaryOutcome
}

private sealed interface OpenOutcome {
    data object Open : OpenOutcome
    data class Terminal(val event: WsEvent) : OpenOutcome
    data object Timeout : OpenOutcome
}

private class ConnResult(val ready: Boolean, val closeCode: Int? = null, val fatal: String? = null)

class RemoteClient(
    private val transport: WsTransport,
    private val relay: String,
    private val room: String,
    private val desktopKey: ByteArray,
    private val staticKeys: KeyPair,
    private val deviceName: String,
    pairSecret: String?,
    private val scope: CoroutineScope,
    private val handshakeTimeoutMs: Long = 15_000L,
    private val reconnectBaseMs: Long = 1_000L,
    private val reconnectMaxMs: Long = 30_000L,
    private val random: Random = Random.Default
) {
    private val _state = MutableStateFlow(ClientState.DISCONNECTED)
    val state: StateFlow<ClientState> = _state

    private val _fatalError = MutableStateFlow<String?>(null)
    val fatalError: StateFlow<String?> = _fatalError

    val events = MutableSharedFlow<RemoteEvent>(replay = 0, extraBufferCapacity = 64)

    private var pairSecret: String? = pairSecret
    private var loopJob: Job? = null
    private var manualStop = false

    private val sendMutex = Mutex()
    private val pendingMutex = Mutex()
    private var crypto: NoiseTransport? = null
    private var connection: WsConnection? = null
    private var connId: String? = null
    private var nextRequestId = 0L
    private val pending = mutableMapOf<String, CompletableDeferred<JsonObject>>()

    fun start() {
        if (loopJob?.isActive == true) return
        manualStop = false
        _fatalError.value = null
        loopJob = scope.launch { runLoop() }
    }

    fun stop() {
        manualStop = true
        loopJob?.cancel()
        loopJob = null
        val c = connection
        connection = null
        if (c != null) runCatching { c.close(1000, "bye") }
        crypto = null
        connId = null
        _state.value = ClientState.DISCONNECTED
        scope.launch { failPending("连接已断开") }
    }

    fun clearPairSecret() {
        pairSecret = null
    }

    suspend fun request(
        method: String,
        params: JsonObject = buildJsonObject { },
        timeoutMs: Long = 30_000L
    ): JsonObject {
        if (_state.value != ClientState.READY) throw RemoteException(ERR_DISCONNECTED, "未连接到桌面")
        val deferred = CompletableDeferred<JsonObject>()
        val id = pendingMutex.withLock {
            val requestId = "c-" + (++nextRequestId)
            pending[requestId] = deferred
            requestId
        }
        try {
            sendEnvelope(requestEnvelope(id, method, params))
            return withTimeout(timeoutMs) { deferred.await() }
        } catch (e: kotlinx.coroutines.TimeoutCancellationException) {
            throw RemoteException(ERR_TIMEOUT, "请求超时")
        } finally {
            pendingMutex.withLock { pending.remove(id) }
        }
    }

    suspend fun sendEnvelope(envelope: JsonObject) {
        val chunks = encodeApplicationMessage(envelope)
        sendMutex.withLock {
            if (_state.value != ClientState.READY) throw RemoteException(ERR_DISCONNECTED, "未连接到桌面")
            val activeCrypto = crypto ?: throw RemoteException(ERR_DISCONNECTED, "未连接到桌面")
            val activeConnection = connection ?: throw RemoteException(ERR_DISCONNECTED, "未连接到桌面")
            val activeConnId = connId ?: throw RemoteException(ERR_DISCONNECTED, "未连接到桌面")
            for (chunk in chunks) {
                val encrypted = activeCrypto.encrypt(chunk)
                val frame = buildFrame(activeConnId, encrypted)
                if (!activeConnection.sendBinary(frame)) {
                    throw RemoteException(ERR_DISCONNECTED, "发送失败")
                }
            }
        }
    }

    private fun setState(next: ClientState) {
        _state.value = next
    }

    private suspend fun runLoop() {
        var backoff = reconnectBaseMs
        while (currentCoroutineContext().isActive && !manualStop) {
            val result = connectOnce()
            if (manualStop) break
            if (result.fatal != null) {
                _fatalError.value = result.fatal
                break
            }
            if (result.closeCode == 4003) {
                _fatalError.value = "设备未授权，请重新配对"
                break
            }
            if (result.ready) backoff = reconnectBaseMs
            val jitter = 0.8 + random.nextDouble() * 0.4
            val waitMs = (backoff * jitter).toLong().coerceIn(0L, reconnectMaxMs)
            delay(waitMs)
            if (!result.ready) backoff = (backoff * 2).coerceAtMost(reconnectMaxMs)
        }
        setState(ClientState.DISCONNECTED)
    }

    private suspend fun connectOnce(): ConnResult {
        setState(ClientState.CONNECTING)
        val channel = Channel<WsEvent>(Channel.UNLIMITED)
        val url = relay.trimEnd('/') + "/v1/client/" + room
        var localConnection: WsConnection? = null
        var becameReady = false
        try {
            localConnection = transport.connect(url) { event -> channel.trySend(event) }
            connection = localConnection

            when (val open = awaitOpen(channel, handshakeTimeoutMs)) {
                OpenOutcome.Open -> Unit
                is OpenOutcome.Terminal -> return ConnResult(false, (open.event as? WsEvent.Closed)?.code)
                OpenOutcome.Timeout -> {
                    localConnection.close(1002, "open timeout")
                    return ConnResult(false, 1002)
                }
            }
            setState(ClientState.WS_OPEN)

            val cid = when (val ready = awaitReady(channel, handshakeTimeoutMs)) {
                is ReadyOutcome.Ready -> ready.connId
                is ReadyOutcome.Terminal -> return ConnResult(false, (ready.event as? WsEvent.Closed)?.code)
                is ReadyOutcome.ProtocolError -> {
                    localConnection.close(1002, "protocol error")
                    return ConnResult(false, 1002)
                }
                ReadyOutcome.Timeout -> {
                    localConnection.close(1008, "ready timeout")
                    return ConnResult(false, 1008)
                }
            }
            setState(ClientState.HANDSHAKING)

            val initiator = NoiseInitiator(
                staticPrivateKey = staticKeys.privateKey,
                msg3Payload = handshakePayload(deviceName, pairSecret)
            )
            if (!localConnection.sendBinary(buildFrame(cid, initiator.msg1))) {
                return ConnResult(false)
            }

            val msg2 = when (val binary = awaitBinary(channel, handshakeTimeoutMs)) {
                is BinaryOutcome.Data -> try {
                    parseFrame(binary.bytes, cid)
                } catch (_: ProtocolException) {
                    localConnection.close(1002, "frame error")
                    return ConnResult(false, 1002)
                }
                is BinaryOutcome.Terminal -> return ConnResult(false, (binary.event as? WsEvent.Closed)?.code)
                BinaryOutcome.Timeout -> {
                    localConnection.close(1008, "handshake timeout")
                    return ConnResult(false, 1008)
                }
            }

            val handshake = try {
                initiator.processMessage2(msg2)
            } catch (_: NoiseException) {
                localConnection.close(1008, "handshake failed")
                return ConnResult(false, 1008)
            }
            if (!constantTimeEquals(handshake.remoteStatic, desktopKey)) {
                localConnection.close(1008, "desktop key mismatch")
                return ConnResult(false, 1008, fatal = "桌面身份校验失败，请重新配对")
            }
            if (!localConnection.sendBinary(buildFrame(cid, handshake.msg3))) {
                return ConnResult(false)
            }
            val activeCrypto = initiator.finalize()
            sendMutex.withLock {
                crypto = activeCrypto
                connId = cid
            }
            setState(ClientState.READY)
            becameReady = true

            val assembler = ChunkAssembler()
            while (true) {
                when (val event = channel.receive()) {
                    is WsEvent.Binary -> {
                        val payload = try {
                            parseFrame(event.bytes, cid)
                        } catch (_: ProtocolException) {
                            localConnection.close(1002, "frame error")
                            return ConnResult(true, 1002)
                        }
                        val plaintext = try {
                            activeCrypto.decrypt(payload)
                        } catch (_: NoiseException) {
                            localConnection.close(1008, "decrypt failed")
                            return ConnResult(true, 1008)
                        }
                        if (!handlePlaintext(plaintext, assembler)) {
                            localConnection.close(1002, "envelope error")
                            return ConnResult(true, 1002)
                        }
                    }
                    is WsEvent.Text -> Unit
                    is WsEvent.Open -> Unit
                    is WsEvent.Closed -> return ConnResult(true, event.code)
                    is WsEvent.Failure -> return ConnResult(true)
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            return ConnResult(becameReady)
        } finally {
            withContext(NonCancellable) {
                val c = localConnection
                if (connection === c) connection = null
                sendMutex.withLock {
                    crypto = null
                    connId = null
                }
                if (c != null) runCatching { c.close(1000, "bye") }
                failPending("连接已断开")
                setState(ClientState.DISCONNECTED)
            }
        }
        @Suppress("UNREACHABLE_CODE")
        return ConnResult(becameReady)
    }

    private suspend fun awaitOpen(channel: Channel<WsEvent>, timeoutMs: Long): OpenOutcome =
        withTimeoutOrNull(timeoutMs) {
            var outcome: OpenOutcome? = null
            while (outcome == null) {
                when (val event = channel.receive()) {
                    is WsEvent.Open -> outcome = OpenOutcome.Open
                    is WsEvent.Text -> Unit
                    is WsEvent.Binary -> outcome = OpenOutcome.Terminal(event)
                    is WsEvent.Closed -> outcome = OpenOutcome.Terminal(event)
                    is WsEvent.Failure -> outcome = OpenOutcome.Terminal(event)
                }
            }
            outcome
        } ?: OpenOutcome.Timeout

    private suspend fun awaitReady(channel: Channel<WsEvent>, timeoutMs: Long): ReadyOutcome =
        withTimeoutOrNull(timeoutMs) {
            var outcome: ReadyOutcome? = null
            while (outcome == null) {
                when (val event = channel.receive()) {
                    is WsEvent.Open -> Unit
                    is WsEvent.Text -> {
                        val id = try {
                            parseReadyConnId(event.text)
                        } catch (e: ProtocolException) {
                            outcome = ReadyOutcome.ProtocolError(e.message ?: "ready 非法")
                            null
                        }
                        if (id != null) outcome = ReadyOutcome.Ready(id)
                    }
                    is WsEvent.Binary -> outcome = ReadyOutcome.ProtocolError("握手前收到二进制帧")
                    is WsEvent.Closed -> outcome = ReadyOutcome.Terminal(event)
                    is WsEvent.Failure -> outcome = ReadyOutcome.Terminal(event)
                }
            }
            outcome
        } ?: ReadyOutcome.Timeout

    private suspend fun awaitBinary(channel: Channel<WsEvent>, timeoutMs: Long): BinaryOutcome =
        withTimeoutOrNull(timeoutMs) {
            var outcome: BinaryOutcome? = null
            while (outcome == null) {
                when (val event = channel.receive()) {
                    is WsEvent.Binary -> outcome = BinaryOutcome.Data(event.bytes)
                    is WsEvent.Text -> Unit
                    is WsEvent.Open -> Unit
                    is WsEvent.Closed -> outcome = BinaryOutcome.Terminal(event)
                    is WsEvent.Failure -> outcome = BinaryOutcome.Terminal(event)
                }
            }
            outcome
        } ?: BinaryOutcome.Timeout

    private fun parseReadyConnId(text: String): String? {
        val obj = try {
            RemoteJson.parseToJsonElement(text) as? JsonObject
        } catch (_: Exception) {
            null
        } ?: return null
        if (obj.stringOrNull("t") != "ready") return null
        val id = obj.stringOrNull("connId") ?: throw ProtocolException("ready 缺少 connId")
        if (!Base64Codec.isBase64UrlToken(id, 16)) throw ProtocolException("ready connId 非法")
        return id
    }

    private suspend fun handlePlaintext(plaintext: ByteArray, assembler: ChunkAssembler): Boolean {
        val text = try {
            plaintext.decodeToString(throwOnInvalidSequence = true)
        } catch (_: Exception) {
            return false
        }
        val envelope = try {
            parseEnvelopeText(text)
        } catch (_: ProtocolException) {
            return false
        }
        return handleEnvelope(envelope, assembler)
    }

    private suspend fun handleEnvelope(envelope: JsonObject, assembler: ChunkAssembler): Boolean {
        return when (envelope.stringOrNull("kind")) {
            "chunk" -> {
                val bytes = try {
                    assembler.push(envelope)
                } catch (_: ProtocolException) {
                    return false
                }
                if (bytes == null) return true
                val text = try {
                    bytes.decodeToString(throwOnInvalidSequence = true)
                } catch (_: Exception) {
                    return false
                }
                val nested = try {
                    parseEnvelopeText(text)
                } catch (_: ProtocolException) {
                    return false
                }
                if (nested.stringOrNull("kind") == "chunk") return false
                handleEnvelope(nested, assembler)
            }
            "evt" -> {
                val event = envelope.stringOrNull("event") ?: return false
                val data = envelope.objOrNull("data") ?: buildJsonObject { }
                val seq = envelope.longOrNull("seq")
                if (event == "server.ready") pairSecret = null
                events.tryEmit(RemoteEvent(event, seq, data))
                true
            }
            "res" -> {
                val id = envelope.stringOrNull("id") ?: return false
                val deferred = pendingMutex.withLock { pending.remove(id) } ?: return true
                val error = envelope.objOrNull("error")
                if (error != null) {
                    val code = error.stringOrNull("code") ?: ERR_INTERNAL
                    val message = error.stringOrNull("message") ?: "请求失败"
                    deferred.completeExceptionally(RemoteException(code, message))
                } else {
                    deferred.complete(envelope.objOrNull("result") ?: buildJsonObject { })
                }
                true
            }
            else -> false
        }
    }

    private suspend fun failPending(message: String) {
        val list = pendingMutex.withLock {
            val copy = pending.values.toList()
            pending.clear()
            copy
        }
        for (deferred in list) {
            deferred.completeExceptionally(RemoteException(ERR_DISCONNECTED, message))
        }
    }

    private fun buildFrame(connId: String, payload: ByteArray): ByteArray {
        val idBytes = connId.encodeToByteArray()
        if (idBytes.size !in 1..64) throw ProtocolException("connId 长度非法")
        val out = ByteArray(2 + idBytes.size + payload.size)
        out[0] = 0x01
        out[1] = idBytes.size.toByte()
        idBytes.copyInto(out, 2)
        payload.copyInto(out, 2 + idBytes.size)
        return out
    }

    private fun parseFrame(bytes: ByteArray, expectedConnId: String): ByteArray {
        if (bytes.size > 262_144) throw ProtocolException("帧过大")
        if (bytes.size < 2 || bytes[0] != 0x01.toByte()) throw ProtocolException("非法帧头")
        val len = bytes[1].toInt() and 0xff
        if (len !in 1..64) throw ProtocolException("非法 connId 长度")
        if (bytes.size < 2 + len) throw ProtocolException("帧长度不足")
        val cid = bytes.copyOfRange(2, 2 + len).decodeToString()
        if (cid != expectedConnId) throw ProtocolException("connId 不匹配")
        return bytes.copyOfRange(2 + len, bytes.size)
    }
}
