package com.ompbuddy.remote.shared

import com.ompbuddy.remote.shared.crypto.generateKeyPair
import com.ompbuddy.remote.shared.net.ClientState
import com.ompbuddy.remote.shared.net.RemoteClient
import com.ompbuddy.remote.shared.net.RemoteEvent
import com.ompbuddy.remote.shared.net.RemoteException
import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.boolOrNull
import com.ompbuddy.remote.shared.protocol.stringOrNull
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.launch
import kotlinx.coroutines.test.runTest
import kotlinx.coroutines.withTimeout
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class RemoteClientTest {
    private val room = Base64Codec.encodeUrl(ByteArray(32) { 5 })
    private val pairSecret = Base64Codec.encodeUrl(ByteArray(32) { 6 })

    private fun clientFor(
        desktop: FakeDesktop,
        scope: kotlinx.coroutines.CoroutineScope,
        desktopKey: ByteArray = desktop.staticKeys.publicKey,
        pairSecret: String? = this.pairSecret,
        reconnectBaseMs: Long = 60_000L,
        reconnectMaxMs: Long = 60_000L
    ): RemoteClient = RemoteClient(
        transport = desktop.transport(),
        relay = "ws://127.0.0.1:8787",
        room = room,
        desktopKey = desktopKey,
        staticKeys = generateKeyPair(),
        deviceName = "Android",
        pairSecret = pairSecret,
        scope = scope,
        handshakeTimeoutMs = 2_000L,
        reconnectBaseMs = reconnectBaseMs,
        reconnectMaxMs = reconnectMaxMs
    )

    @Test
    fun handshakeRequestEventsAndErrors() = runTest {
        val desktop = FakeDesktop(handler = { method, _ ->
            when (method) {
                "ping" -> FakeReply.Result(buildJsonObject { put("pong", true) })
                else -> FakeReply.Error("NOT_FOUND", "no such method")
            }
        })
        val client = clientFor(desktop, backgroundScope)
        val events = mutableListOf<RemoteEvent>()
        val collector = launch { client.events.collect { events.add(it) } }
        client.start()
        try {
            withTimeout(2_000) { client.state.first { it == ClientState.READY } }
            withTimeout(2_000) {
                while (events.none { it.event == "server.ready" }) delay(5)
            }
            val ready = events.first { it.event == "server.ready" }
            assertEquals("TestDesktop", ready.data.stringOrNull("desktopName"))
            assertNull(ready.seq)
            assertEquals("Android", desktop.handshakePayloads[0].stringOrNull("deviceName"))
            assertEquals(pairSecret, desktop.handshakePayloads[0].stringOrNull("pairSecret"))

            val pong = client.request("ping", buildJsonObject { })
            assertEquals(true, pong.boolOrNull("pong"))

            val error = runCatching { client.request("nope") }.exceptionOrNull()
            assertTrue(error is RemoteException)
            assertEquals("NOT_FOUND", error.code)

            desktop.sendEvent("sessions.changed", buildJsonObject { put("reason", "test") })
            withTimeout(2_000) {
                while (events.none { it.event == "sessions.changed" }) delay(5)
            }
            assertEquals("test", events.first { it.event == "sessions.changed" }.data.stringOrNull("reason"))

            desktop.sendEvent("turn.started", buildJsonObject {
                put("workspaceId", "w1")
                put("sessionId", "s1")
            }, seq = 3L)
            withTimeout(2_000) {
                while (events.none { it.event == "turn.started" }) delay(5)
            }
            assertEquals(3L, events.first { it.event == "turn.started" }.seq)
        } finally {
            client.stop()
            collector.cancel()
        }
    }

    @Test
    fun desktopKeyMismatchIsFatal() = runTest {
        val desktop = FakeDesktop()
        val otherKey = generateKeyPair().publicKey
        val client = clientFor(desktop, backgroundScope, desktopKey = otherKey)
        client.start()
        try {
            val fatal = withTimeout(2_000) { client.fatalError.first { it != null } }
            assertNotNull(fatal)
            assertTrue(fatal!!.contains("身份校验失败"))
            assertTrue(desktop.connections == 1)
            assertNull(client.state.value.takeIf { it == ClientState.READY })
        } finally {
            client.stop()
        }
    }

    @Test
    fun pairSecretIsOmittedOnReconnect() = runTest {
        val desktop = FakeDesktop()
        val client = clientFor(desktop, backgroundScope, reconnectBaseMs = 20L, reconnectMaxMs = 50L)
        val events = mutableListOf<RemoteEvent>()
        val collector = launch { client.events.collect { events.add(it) } }
        client.start()
        try {
            withTimeout(2_000) {
                while (events.none { it.event == "server.ready" }) delay(5)
            }
            assertEquals(pairSecret, desktop.handshakePayloads[0].stringOrNull("pairSecret"))

            desktop.close(1012, "agent gone")
            withTimeout(2_000) {
                while (desktop.handshakePayloads.size < 2) delay(5)
            }
            assertEquals(2, desktop.connections)
            assertNull(desktop.handshakePayloads[1].stringOrNull("pairSecret"))
            assertEquals("Android", desktop.handshakePayloads[1].stringOrNull("deviceName"))
        } finally {
            client.stop()
            collector.cancel()
        }
    }

    @Test
    fun authDropIsFatalAndStopsReconnect() = runTest {
        val desktop = FakeDesktop()
        val client = clientFor(desktop, backgroundScope, reconnectBaseMs = 10L, reconnectMaxMs = 20L)
        client.start()
        try {
            withTimeout(2_000) { client.state.first { it == ClientState.READY } }
            desktop.close(4003, "auth")
            val fatal = withTimeout(2_000) { client.fatalError.first { it != null } }
            assertTrue(fatal!!.contains("未授权"))
            assertEquals(1, desktop.connections)
        } finally {
            client.stop()
        }
    }

    @Test
    fun eventBurstIsNotDropped() = runTest {
        val desktop = FakeDesktop()
        val client = clientFor(desktop, backgroundScope)
        client.start()
        try {
            val ready = withTimeout(2_000) { client.events.first() }
            assertEquals("server.ready", ready.event)
            repeat(100) { i ->
                desktop.sendEvent("notice", buildJsonObject { put("i", i) }, seq = (i + 1).toLong())
            }
            val received = withTimeout(2_000) { client.events.take(100).toList() }
            assertEquals((1..100).map { it.toLong() }, received.map { it.seq })
        } finally {
            client.stop()
        }
    }

    @Test
    fun requestWhileDisconnectedThrows() = runTest {
        val desktop = FakeDesktop()
        val client = clientFor(desktop, backgroundScope)
        val error = runCatching { client.request("ping") }.exceptionOrNull()
        assertTrue(error is RemoteException)
        assertEquals("DISCONNECTED", error.code)
    }
}
