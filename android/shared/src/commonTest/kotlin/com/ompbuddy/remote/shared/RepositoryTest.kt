package com.ompbuddy.remote.shared

import com.ompbuddy.remote.shared.data.ConnectionState
import com.ompbuddy.remote.shared.data.RemoteRepository
import com.ompbuddy.remote.shared.data.SecureStorage
import com.ompbuddy.remote.shared.data.StoredPairing
import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.PairingOffer
import com.ompbuddy.remote.shared.protocol.RemoteSession
import com.ompbuddy.remote.shared.protocol.boolOrNull
import com.ompbuddy.remote.shared.protocol.encodePairingUrl
import com.ompbuddy.remote.shared.protocol.intOrNull
import com.ompbuddy.remote.shared.protocol.stringOrNull
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

private class MemoryStorage : SecureStorage {
    var pairing: StoredPairing? = null
    var privateKey: ByteArray? = null

    override fun loadPairing(): StoredPairing? = pairing
    override fun savePairing(pairing: StoredPairing, staticPrivateKey: ByteArray): Boolean {
        this.pairing = pairing
        this.privateKey = staticPrivateKey.copyOf()
        return true
    }
    override fun loadStaticPrivateKey(): ByteArray? = privateKey
    override fun clearPairing() {
        pairing = null
        privateKey = null
    }
}

class RepositoryTest {
    private val now = 1_800_000_000_000L
    private val room = Base64Codec.encodeUrl(ByteArray(32) { 11 })
    private val pairSecret = Base64Codec.encodeUrl(ByteArray(32) { 12 })

    private fun sessionJson(
        running: Boolean = false,
        status: String = "completed",
        messages: JsonArray = buildJsonArray { },
        lastSeq: Long = 4L
    ): JsonObject = buildJsonObject {
        put("session", buildJsonObject {
            put("id", "s1")
            put("workspaceId", "w1")
            put("title", "会话一")
            put("status", status)
            put("mode", "chat")
            put("updatedAt", now)
        })
        put("running", running)
        put("model", "p/m")
        put("messages", messages)
        put("hasMore", false)
        put("pendingUi", buildJsonArray { })
        put("queue", buildJsonObject {
            put("steering", buildJsonArray { })
            put("followUp", buildJsonArray { })
        })
        put("lastSeq", lastSeq)
    }

    private fun uiMessage(key: String, text: String, streaming: Boolean = false): JsonObject = buildJsonObject {
        put("key", key)
        put("role", "assistant")
        put("content", buildJsonArray {
            add(buildJsonObject {
                put("type", "text")
                put("text", text)
            })
        })
        put("streaming", streaming)
    }

    @Test
    fun pairOpenSendApprovalAndUnpair() = runTest {
        val storage = MemoryStorage()
        lateinit var desktop: FakeDesktop
        desktop = FakeDesktop(handler = { method, params ->
            when (method) {
                "sessions.list" -> FakeReply.Result(buildJsonObject {
                    put("sessions", buildJsonArray {
                        add(buildJsonObject {
                            put("id", "s1"); put("workspaceId", "w1"); put("title", "会话一")
                            put("status", "completed"); put("mode", "chat"); put("updatedAt", now)
                            put("running", false)
                        })
                        add(buildJsonObject {
                            put("id", "cli1"); put("workspaceId", "w1"); put("title", "CLI")
                            put("status", "completed"); put("mode", "cli"); put("updatedAt", now)
                            put("running", false)
                        })
                    })
                })
                "session.open" -> FakeReply.Result(sessionJson(messages = buildJsonArray {
                    add(uiMessage("hist:0", "历史消息"))
                }))
                "session.new" -> FakeReply.Result(sessionJson(messages = buildJsonArray { }, lastSeq = 0L))
                "session.send" -> FakeReply.Result(buildJsonObject { put("accepted", true) })
                "session.abort" -> FakeReply.Result(buildJsonObject { put("aborted", true) })
                "session.resume" -> FakeReply.Result(buildJsonObject {
                    put("mode", "events")
                    put("events", buildJsonArray {
                        add(buildJsonObject {
                            put("seq", 9L)
                            put("event", "message")
                            put("data", buildJsonObject {
                                put("workspaceId", "w1")
                                put("sessionId", "s1")
                                put("messageId", "m9")
                                put("phase", "end")
                                put("message", uiMessage("live:m9", "重连后的消息"))
                            })
                        })
                    })
                })
                "ui.respond" -> FakeReply.Result(buildJsonObject { put("ok", true) })
                else -> FakeReply.Error("BAD_REQUEST", "unknown")
            }
        })

        val repo = RemoteRepository(
            storage = storage,
            scope = backgroundScope,
            transport = desktop.transport(),
            now = { now },
            clientHandshakeTimeoutMs = 2_000L,
            reconnectBaseMs = 20L,
            reconnectMaxMs = 50L
        )

        val offer = PairingOffer(
            v = 1,
            relay = "ws://127.0.0.1:8787",
            room = room,
            desktopKey = desktop.staticKeys.publicKey,
            pairSecret = pairSecret,
            expiresAt = now + 5 * 60 * 1000L,
            name = "TestDesktop",
            proto = 1
        )
        repo.pairFromInput(encodePairingUrl(offer))
        val paired = withTimeout(3_000) {
            repo.state.first { it.pairing != null && it.connectionState == ConnectionState.Connected }
        }
        assertNotNull(storage.pairing)
        assertNotNull(storage.privateKey)
        assertEquals(32, storage.privateKey!!.size)
        assertFalse(storage.pairing.toString().contains(pairSecret))
        assertEquals("TestDesktop", paired.desktopName)
        assertEquals(listOf("w1"), paired.workspaces.map { it.id })
        assertEquals(pairSecret, desktop.handshakePayloads[0].stringOrNull("pairSecret"))

        withTimeout(3_000) { repo.state.first { it.sessions.isNotEmpty() } }
        val sessions = repo.state.value.sessions
        assertEquals(2, sessions.size)

        // A UI request with a blank session id falls back to none and omits the field on reply.
        desktop.sendEvent("ui.request", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "")
            put("request", buildJsonObject {
                put("id", "r0"); put("method", "confirm"); put("title", "确认"); put("message", "继续？")
            })
        })
        withTimeout(2_000) { repo.state.first { it.pendingUi.any { p -> p.request.id == "r0" } } }
        val pendingBlank = repo.state.value.pendingUi.first { it.request.id == "r0" }
        assertEquals("", pendingBlank.sessionId)
        assertTrue(repo.respondUi(pendingBlank, buildJsonObject { put("confirmed", true) }))
        val blankReply = desktop.requests.last { it.first == "ui.respond" }.second
        assertNull(blankReply.stringOrNull("sessionId"))

        // CLI sessions are rejected locally.
        repo.openSession(sessions.first { it.mode == "cli" })
        assertTrue(repo.state.value.notice!!.contains("CLI"))
        repo.clearNotice()
        assertNull(repo.state.value.currentSession)

        repo.openSession(sessions.first { it.mode == "chat" })
        val opened = withTimeout(3_000) { repo.state.first { it.currentSession?.snapshot != null } }
        val current = opened.currentSession!!
        assertEquals("s1", current.snapshot!!.session.id)
        assertEquals("历史消息", current.messages.first().let { m ->
            (m.content.first()["text"] as JsonPrimitive).content
        })
        assertEquals(4L, current.lastSeq)

        // Send while idle -> prompt.
        assertTrue(repo.send("你好"))
        val sendReq = desktop.requests.last { it.first == "session.send" }.second
        assertEquals("prompt", sendReq.stringOrNull("mode"))
        assertEquals("你好", sendReq.stringOrNull("text"))

        // Turn starts -> running, queued send uses followUp.
        desktop.sendEvent("turn.started", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1")
        }, seq = 5L)
        withTimeout(2_000) { repo.state.first { it.currentSession?.running == true } }
        assertEquals(5L, repo.state.value.currentSession!!.lastSeq)

        assertTrue(repo.send("继续", mode = "followUp"))
        val followReq = desktop.requests.last { it.first == "session.send" }.second
        assertEquals("followUp", followReq.stringOrNull("mode"))

        // Streaming message updates replace the live message in place.
        desktop.sendEvent("message", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1")
            put("messageId", "m1"); put("phase", "start")
            put("message", uiMessage("live:m1", "你", streaming = true))
        }, seq = 6L)
        desktop.sendEvent("message", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1")
            put("messageId", "m1"); put("phase", "update")
            put("message", uiMessage("live:m1", "你好", streaming = true))
        }, seq = 7L)
        desktop.sendEvent("message", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1")
            put("messageId", "m1"); put("phase", "end")
            put("message", uiMessage("live:m1", "你好！", streaming = false))
        }, seq = 8L)
        withTimeout(2_000) {
            repo.state.first { s ->
                s.currentSession?.messages?.any { m ->
                    m.key == "live:m1" && m.content.firstOrNull()?.stringOrNull("text") == "你好！" && !m.streaming
                } == true
            }
        }
        val liveMessages = repo.state.value.currentSession!!.messages.filter { it.key == "live:m1" }
        assertEquals(1, liveMessages.size)
        assertEquals(8L, repo.state.value.currentSession!!.lastSeq)

        // Tool state tracking.
        desktop.sendEvent("tool", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1")
            put("toolCallId", "t1"); put("toolName", "bash"); put("phase", "end"); put("isError", false)
        }, seq = 8L)
        withTimeout(2_000) {
            repo.state.first { it.currentSession?.toolStates?.get("t1")?.phase == "end" }
        }

        // Approval request -> pending + response.
        val uiRequestJson = buildJsonObject {
            put("id", "r1"); put("method", "confirm"); put("title", "确认执行？")
            put("message", "运行命令"); put("approval", true)
        }
        desktop.sendEvent("ui.request", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1")
            put("request", uiRequestJson)
        }, seq = 8L)
        withTimeout(2_000) { repo.state.first { it.pendingUi.any { p -> p.request.id == "r1" } } }
        val pending = repo.state.value.pendingUi.first { it.request.id == "r1" }
        assertEquals("confirm", pending.request.method)

        assertTrue(repo.respondUi(pending, buildJsonObject { put("confirmed", true) }))
        assertTrue(repo.state.value.pendingUi.none { it.request.id == "r1" })
        val respondReq = desktop.requests.last { it.first == "ui.respond" }.second
        assertEquals("r1", respondReq.stringOrNull("requestId"))
        assertEquals("w1", respondReq.stringOrNull("workspaceId"))
        assertEquals(true, respondReq["response"]?.let { (it as JsonObject).boolOrNull("confirmed") })

        // Desktop resolves a second approval -> pending removed via event.
        desktop.sendEvent("ui.request", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1")
            put("request", buildJsonObject { put("id", "r2"); put("method", "select") })
        }, seq = 8L)
        withTimeout(2_000) { repo.state.first { it.pendingUi.any { p -> p.request.id == "r2" } } }
        desktop.sendEvent("ui.resolved", buildJsonObject {
            put("workspaceId", "w1"); put("sessionId", "s1"); put("requestId", "r2"); put("by", "desktop")
        }, seq = 8L)
        withTimeout(2_000) { repo.state.first { it.pendingUi.none { p -> p.request.id == "r2" } } }

        // Abort.
        assertTrue(repo.abort())
        assertTrue(desktop.requests.any { it.first == "session.abort" })

        // Reconnect resumes with lastSeq and applies missed events.
        val beforeClose = repo.state.value.currentSession!!.lastSeq
        desktop.close(1012, "agent gone")
        withTimeout(3_000) {
            repo.state.first { s ->
                s.connectionState == ConnectionState.Connected &&
                    s.currentSession?.messages?.any { it.key == "live:m9" } == true
            }
        }
        val resumeReq = desktop.requests.last { it.first == "session.resume" }.second
        assertEquals(beforeClose, resumeReq["lastSeq"]?.let { (it as JsonPrimitive).content.toLong() })

        // New session in workspace.
        repo.newSession("w1")
        withTimeout(3_000) {
            repo.state.first { it.currentSession?.snapshot != null && it.currentSession?.lastSeq == 0L }
        }

        // Unpair clears storage and state.
        repo.unpair()
        assertNull(storage.pairing)
        assertNull(storage.privateKey)
        assertNull(repo.state.value.pairing)
        assertEquals(ConnectionState.Unpaired, repo.state.value.connectionState)
        assertNull(repo.state.value.currentSession)
        assertTrue(repo.state.value.sessions.isEmpty())
    }

    @Test
    fun pairingFailsForExpiredOfferAndBadInput() = runTest {
        val storage = MemoryStorage()
        val desktop = FakeDesktop()
        val repo = RemoteRepository(
            storage = storage,
            scope = backgroundScope,
            transport = desktop.transport(),
            now = { now },
            clientHandshakeTimeoutMs = 2_000L
        )
        repo.pairFromInput("garbage input")
        assertNotNull(repo.state.value.errorMessage)
        assertNull(repo.state.value.pairing)
        repo.clearError()

        val expired = PairingOffer(
            v = 1,
            relay = "ws://127.0.0.1:8787",
            room = room,
            desktopKey = desktop.staticKeys.publicKey,
            pairSecret = pairSecret,
            expiresAt = now - 1,
            name = "TestDesktop",
            proto = 1
        )
        repo.pairFromInput(encodePairingUrl(expired))
        assertTrue(repo.state.value.errorMessage!!.contains("过期"))
        assertNull(storage.pairing)
    }
}
