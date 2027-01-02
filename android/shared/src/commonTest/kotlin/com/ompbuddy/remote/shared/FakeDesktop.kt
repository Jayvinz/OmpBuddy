package com.ompbuddy.remote.shared

import com.ompbuddy.remote.shared.crypto.KeyPair
import com.ompbuddy.remote.shared.crypto.NoiseResponder
import com.ompbuddy.remote.shared.crypto.NoiseTransport
import com.ompbuddy.remote.shared.crypto.generateKeyPair
import com.ompbuddy.remote.shared.net.WsConnection
import com.ompbuddy.remote.shared.net.WsEvent
import com.ompbuddy.remote.shared.net.WsTransport
import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.RemoteJson
import com.ompbuddy.remote.shared.protocol.Workspace
import com.ompbuddy.remote.shared.protocol.encodeApplicationMessage
import com.ompbuddy.remote.shared.protocol.errorEnvelope
import com.ompbuddy.remote.shared.protocol.eventEnvelope
import com.ompbuddy.remote.shared.protocol.objOrNull
import com.ompbuddy.remote.shared.protocol.parseEnvelopeText
import com.ompbuddy.remote.shared.protocol.resultEnvelope
import com.ompbuddy.remote.shared.protocol.stringOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

sealed interface FakeReply {
    data class Result(val result: JsonObject) : FakeReply
    data class Error(val code: String, val message: String) : FakeReply
}

class FakeConnection(
    private val listener: (WsEvent) -> Unit,
    private val onText: (String) -> Unit,
    private val onBinary: (ByteArray) -> Unit
) : WsConnection {
    var closed = false

    override fun sendText(text: String): Boolean {
        if (closed) return false
        onText(text)
        return true
    }

    override fun sendBinary(bytes: ByteArray): Boolean {
        if (closed) return false
        onBinary(bytes)
        return true
    }

    override fun close(code: Int, reason: String) {
        closed = true
    }

    override fun cancel() {
        closed = true
    }

    fun emit(event: WsEvent) = listener(event)
    fun serverText(text: String) = listener(WsEvent.Text(text))
    fun serverBinary(bytes: ByteArray) = listener(WsEvent.Binary(bytes))

    fun serverClose(code: Int, reason: String) {
        closed = true
        listener(WsEvent.Closed(code, reason))
    }

    fun serverFailure(error: Throwable = RuntimeException("boom")) {
        closed = true
        listener(WsEvent.Failure(error))
    }
}

/** In-memory relay + desktop responder that speaks the real Noise/XX and envelope protocol. */
class FakeDesktop(
    val staticKeys: KeyPair = generateKeyPair(),
    val deviceName: String = "TestDesktop",
    val connId: String = Base64Codec.encodeUrl(ByteArray(16)),
    val workspaces: List<Workspace> = listOf(Workspace("w1", "Workspace 1")),
    var handler: (method: String, params: JsonObject) -> FakeReply = { _, _ ->
        FakeReply.Error("BAD_REQUEST", "unknown method")
    }
) {
    var connection: FakeConnection? = null
    var responder: NoiseResponder? = null
    var transport: NoiseTransport? = null
    var clientStaticKey: ByteArray? = null
    val handshakePayloads = mutableListOf<JsonObject>()
    val requests = mutableListOf<Pair<String, JsonObject>>()
    var connections = 0
    var framesAfterReady = 0

    fun transport(): WsTransport = WsTransport { _, listener -> attach(listener) }

    fun attach(listener: (WsEvent) -> Unit): WsConnection {
        connections++
        responder = null
        transport = null
        val conn = FakeConnection(
            listener = listener,
            onText = { },
            onBinary = { bytes -> handleClientBinary(bytes) }
        )
        connection = conn
        conn.emit(WsEvent.Open)
        conn.serverText("""{"t":"ready","connId":"$connId"}""")
        return conn
    }

    private fun frame(payload: ByteArray): ByteArray {
        val id = connId.encodeToByteArray()
        return byteArrayOf(0x01, id.size.toByte()) + id + payload
    }

    private fun handleClientBinary(bytes: ByteArray) {
        val conn = connection ?: return
        if (bytes.size < 2 || bytes[0] != 0x01.toByte()) return
        val len = bytes[1].toInt() and 0xff
        if (bytes.size < 2 + len) return
        val cid = bytes.copyOfRange(2, 2 + len).decodeToString()
        if (cid != connId) return
        val payload = bytes.copyOfRange(2 + len, bytes.size)
        val activeTransport = transport
        if (activeTransport == null) {
            val activeResponder = responder
            if (activeResponder == null) {
                val r = NoiseResponder(staticKeys.privateKey, payload)
                responder = r
                conn.serverBinary(frame(r.msg2))
            } else {
                val result = activeResponder.processMessage3(payload)
                clientStaticKey = result.remoteStatic
                val payloadJson = RemoteJson.parseToJsonElement(result.payload.decodeToString()) as JsonObject
                handshakePayloads.add(payloadJson)
                val t = activeResponder.finalize()
                transport = t
                sendEnvelope(eventEnvelope("server.ready", buildJsonObject {
                    put("desktopName", deviceName)
                    put("appVersion", "test")
                    put("proto", 1)
                    put("workspaces", buildJsonArray {
                        workspaces.forEach { w ->
                            add(buildJsonObject {
                                put("id", w.id)
                                put("name", w.name)
                            })
                        }
                    })
                }))
            }
        } else {
            framesAfterReady++
            val plain = activeTransport.decrypt(payload)
            val envelope = parseEnvelopeText(plain.decodeToString())
            if (envelope.stringOrNull("kind") == "req") {
                val id = envelope.stringOrNull("id") ?: return
                val method = envelope.stringOrNull("method") ?: return
                val params = envelope.objOrNull("params") ?: buildJsonObject { }
                requests.add(method to params)
                when (val reply = handler(method, params)) {
                    is FakeReply.Result -> sendEnvelope(resultEnvelope(id, reply.result))
                    is FakeReply.Error -> sendEnvelope(errorEnvelope(id, reply.code, reply.message))
                }
            }
        }
    }

    fun sendEnvelope(envelope: JsonObject) {
        val conn = connection ?: return
        val t = transport ?: return
        for (chunk in encodeApplicationMessage(envelope)) {
            conn.serverBinary(frame(t.encrypt(chunk)))
        }
    }

    fun sendEvent(event: String, data: JsonObject, seq: Long? = null) {
        sendEnvelope(eventEnvelope(event, data, seq))
    }

    fun sendRawBinary(bytes: ByteArray) {
        connection?.serverBinary(bytes)
    }

    fun close(code: Int = 1012, reason: String = "agent gone") {
        connection?.serverClose(code, reason)
    }
}
