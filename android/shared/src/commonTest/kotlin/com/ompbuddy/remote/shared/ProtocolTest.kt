package com.ompbuddy.remote.shared

import com.ompbuddy.remote.shared.crypto.HmacSha256
import com.ompbuddy.remote.shared.crypto.Sha256
import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.CHUNK_THRESHOLD
import com.ompbuddy.remote.shared.protocol.ChunkAssembler
import com.ompbuddy.remote.shared.protocol.MAX_CHUNK_TOTAL
import com.ompbuddy.remote.shared.protocol.PAIRING_TTL_MS
import com.ompbuddy.remote.shared.protocol.PAIRING_TTL_SKEW_MS
import com.ompbuddy.remote.shared.protocol.PairingOffer
import com.ompbuddy.remote.shared.protocol.ProtocolException
import com.ompbuddy.remote.shared.protocol.RemoteJson
import com.ompbuddy.remote.shared.protocol.UiMessage
import com.ompbuddy.remote.shared.protocol.arrayOrNull
import com.ompbuddy.remote.shared.protocol.boolOrNull
import com.ompbuddy.remote.shared.protocol.chunkEnvelope
import com.ompbuddy.remote.shared.protocol.decodePairingCode
import com.ompbuddy.remote.shared.protocol.deviceIdFor
import com.ompbuddy.remote.shared.protocol.encodeApplicationMessage
import com.ompbuddy.remote.shared.protocol.encodePairingUrl
import com.ompbuddy.remote.shared.protocol.errorEnvelope
import com.ompbuddy.remote.shared.protocol.eventEnvelope
import com.ompbuddy.remote.shared.protocol.intOrNull
import com.ompbuddy.remote.shared.protocol.objOrNull
import com.ompbuddy.remote.shared.protocol.parseEnvelopeText
import com.ompbuddy.remote.shared.protocol.parsePairingOffer
import com.ompbuddy.remote.shared.protocol.parseSnapshot
import com.ompbuddy.remote.shared.protocol.parseUiMessage
import com.ompbuddy.remote.shared.protocol.parseUiRequest
import com.ompbuddy.remote.shared.protocol.requestEnvelope
import com.ompbuddy.remote.shared.protocol.resultEnvelope
import com.ompbuddy.remote.shared.protocol.stringOrNull
import com.ompbuddy.remote.shared.protocol.textOf
import com.ompbuddy.remote.shared.protocol.thinkingOf
import com.ompbuddy.remote.shared.protocol.titleOf
import com.ompbuddy.remote.shared.protocol.toolCalls
import com.ompbuddy.remote.shared.protocol.toolResults
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class ProtocolTest {
    private val now = 1_800_000_000_000L
    private val room = Base64Codec.encodeUrl(ByteArray(32) { (it + 1).toByte() })
    private val secret = Base64Codec.encodeUrl(ByteArray(32) { (it + 2).toByte() })
    private val desktopKey = ByteArray(32) { (it + 3).toByte() }

    private fun validOfferJson(now: Long = this.now): JsonObject = buildJsonObject {
        put("v", 1)
        put("relay", "wss://relay.example.com")
        put("room", room)
        put("desktopKey", Base64Codec.encodeStandard(desktopKey))
        put("pairSecret", secret)
        put("expiresAt", now + 5 * 60 * 1000L)
        put("name", "DESKTOP-XYZ")
        put("proto", 1)
    }

    private fun validOffer(now: Long = this.now): PairingOffer = PairingOffer(
        v = 1,
        relay = "wss://relay.example.com",
        room = room,
        desktopKey = desktopKey,
        pairSecret = secret,
        expiresAt = now + 5 * 60 * 1000L,
        name = "DESKTOP-XYZ",
        proto = 1
    )

    @Test
    fun sha256AndHmacKnownVectors() {
        assertEquals(
            "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
            Sha256.hash("abc".encodeToByteArray()).joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
        )
        val key = ByteArray(20) { 0x0b }
        val mac = HmacSha256.mac(key, "Hi There".encodeToByteArray())
        assertEquals(
            "b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7",
            mac.joinToString("") { (it.toInt() and 0xff).toString(16).padStart(2, '0') }
        )
    }

    @Test
    fun pairingOfferRoundTripAndValidation() {
        val offer = parsePairingOffer(validOfferJson(), now)
        assertEquals("wss://relay.example.com", offer.relay)
        assertContentEquals(desktopKey, offer.desktopKey)
        val url = encodePairingUrl(offer)
        assertTrue(url.startsWith("ompbuddy://pair?code="))
        val code = url.substringAfter("code=")
        val decoded = decodePairingCode(code, now)
        assertEquals(offer.room, decoded.room)
        assertEquals(offer.pairSecret, decoded.pairSecret)
        assertEquals(offer.name, decoded.name)
        assertEquals(offer.expiresAt, decoded.expiresAt)

        // Local ws:// allowed for loopback/emulator hosts only.
        assertEquals(
            "ws://127.0.0.1:8787",
            parsePairingOffer(validOfferJson().with("relay", "ws://127.0.0.1:8787"), now).relay
        )
        assertEquals(
            "ws://10.0.2.2:8787",
            parsePairingOffer(validOfferJson().with("relay", "ws://10.0.2.2:8787"), now).relay
        )
        assertFailsWith<ProtocolException> {
            parsePairingOffer(validOfferJson().with("relay", "ws://relay.example.com"), now)
        }
        assertFailsWith<ProtocolException> {
            parsePairingOffer(validOfferJson().with("relay", "http://relay.example.com"), now)
        }

        val invalidCases: List<Pair<JsonObject, Long>> = listOf(
            validOfferJson().with("v", 2) to now,
            validOfferJson().with("proto", 2) to now,
            validOfferJson().with("room", "short") to now,
            validOfferJson().with("desktopKey", Base64Codec.encodeStandard(ByteArray(31))) to now,
            validOfferJson().with("pairSecret", "short") to now,
            validOfferJson().with("name", "") to now,
            validOfferJson().with("name", "x".repeat(65)) to now,
            validOfferJson().with("expiresAt", now) to now,
            validOfferJson().with("expiresAt", now + PAIRING_TTL_MS + PAIRING_TTL_SKEW_MS + 1) to now,
            validOfferJson() to now + 6 * 60 * 1000L
        )
        for ((json, time) in invalidCases) {
            assertFailsWith<ProtocolException> { parsePairingOffer(json, time) }
        }
    }

    private fun JsonObject.with(key: String, value: Any): JsonObject = JsonObject(
        this + (key to when (value) {
            is String -> JsonPrimitive(value)
            is Int -> JsonPrimitive(value)
            is Long -> JsonPrimitive(value)
            else -> error("unsupported")
        })
    )

    @Test
    fun envelopeEncodeDecode() {
        val req = requestEnvelope("c-1", "sessions.list", buildJsonObject { put("a", 1) })
        assertEquals("req", req.stringOrNull("kind"))
        assertEquals("c-1", req.stringOrNull("id"))
        assertEquals("sessions.list", req.stringOrNull("method"))
        assertEquals(1, req.objOrNull("params")?.intOrNull("a"))
        assertEquals("req", parseEnvelopeText(req.toString()).stringOrNull("kind"))

        val res = resultEnvelope("c-1", buildJsonObject { put("ok", true) })
        assertEquals(true, parseEnvelopeText(res.toString()).objOrNull("result")?.boolOrNull("ok"))

        val err = errorEnvelope("c-1", "NOT_FOUND", "missing")
        val parsedErr = parseEnvelopeText(err.toString()).objOrNull("error")
        assertEquals("NOT_FOUND", parsedErr?.stringOrNull("code"))
        assertEquals("missing", parsedErr?.stringOrNull("message"))

        val evt = eventEnvelope("turn.started", buildJsonObject { put("sessionId", "s1") }, seq = 7L)
        val parsedEvt = parseEnvelopeText(evt.toString())
        assertEquals("evt", parsedEvt.stringOrNull("kind"))
        assertEquals("turn.started", parsedEvt.stringOrNull("event"))
        assertEquals(7L, parsedEvt["seq"]?.let { (it as JsonPrimitive).content.toLong() })

        assertFailsWith<ProtocolException> { parseEnvelopeText("not json") }
        assertFailsWith<ProtocolException> { parseEnvelopeText("""{"v":2,"kind":"req"}""") }
        assertFailsWith<ProtocolException> { parseEnvelopeText("""{"v":1,"kind":"weird"}""") }
    }

    @Test
    fun chunkingReassemblesAndRejectsBadChunks() {
        val small = requestEnvelope("c-1", "ping", buildJsonObject { })
        val smallChunks = encodeApplicationMessage(small)
        assertEquals(1, smallChunks.size)
        assertEquals(small.toString(), smallChunks[0].decodeToString())

        val bigText = "x".repeat(CHUNK_THRESHOLD + 5000)
        val big = requestEnvelope("c-2", "session.send", buildJsonObject { put("text", bigText) })
        val chunks = encodeApplicationMessage(big, chunkId = "ch-test")
        assertTrue(chunks.size > 1)
        val assembler = ChunkAssembler()
        var reassembled: ByteArray? = null
        for (chunkBytes in chunks) {
            assertTrue(chunkBytes.size < 64 * 1024)
            val env = parseEnvelopeText(chunkBytes.decodeToString())
            assertEquals("chunk", env.stringOrNull("kind"))
            assertEquals("ch-test", env.stringOrNull("chunkId"))
            reassembled = assembler.push(env)
        }
        assertNotNull(reassembled)
        assertEquals(big.toString(), reassembled.decodeToString())

        // Duplicate chunk is rejected.
        val dup = parseEnvelopeText(chunks[0].decodeToString())
        val dupAssembler = ChunkAssembler()
        assertNull(dupAssembler.push(dup))
        assertFailsWith<ProtocolException> { dupAssembler.push(dup) }

        // Inconsistent count is rejected.
        val badCount = parseEnvelopeText(chunks[0].decodeToString()).let { env ->
            chunkEnvelope(env.stringOrNull("chunkId")!!, 0, 3, env.stringOrNull("data")!!)
        }
        val countAssembler = ChunkAssembler()
        assertNull(countAssembler.push(dup))
        assertFailsWith<ProtocolException> { countAssembler.push(badCount) }

        // Too many chunks in one envelope are rejected.
        assertFailsWith<ProtocolException> {
            ChunkAssembler().push(chunkEnvelope("c-bad", 0, 129, Base64Codec.encodeStandard(ByteArray(1))))
        }

        // Total reassembled size above 2 MiB is rejected.
        val largeAssembler = ChunkAssembler()
        val part = Base64Codec.encodeStandard(ByteArray(60 * 1024))
        var threw = false
        for (i in 0 until 40) {
            try {
                largeAssembler.push(chunkEnvelope("c-large", i, 40, part))
            } catch (_: ProtocolException) {
                threw = true
                break
            }
        }
        assertTrue(threw)

        // Messages above the 2 MiB total limit cannot be encoded even under the chunk-count limit.
        val overTotal = requestEnvelope("c-4", "session.send", buildJsonObject { put("text", "z".repeat(MAX_CHUNK_TOTAL + 1)) })
        assertFailsWith<ProtocolException> { encodeApplicationMessage(overTotal) }

        // Messages above the 128-chunk limit cannot be encoded.
        val huge = requestEnvelope("c-3", "session.send", buildJsonObject { put("text", "y".repeat(5 * 1024 * 1024)) })
        assertFailsWith<ProtocolException> { encodeApplicationMessage(huge) }
    }

    @Test
    fun uiMessageHelpersAndModels() {
        val raw = buildJsonObject {
            put("key", "live:m1")
            put("role", "assistant")
            put("content", buildJsonArray {
                add(buildJsonObject { put("type", "text"); put("text", "hello ") })
                add(buildJsonObject { put("type", "thinking"); put("thinking", "hmm") })
                add(buildJsonObject {
                    put("type", "toolCall")
                    put("id", "t1")
                    put("name", "bash")
                    put("arguments", buildJsonObject { put("command", "ls") })
                })
                add(buildJsonObject {
                    put("type", "toolResult")
                    put("toolCallId", "t1")
                    put("toolName", "bash")
                    put("text", "ok")
                    put("isError", false)
                })
                add(buildJsonObject { put("type", "text"); put("text", "world") })
            })
            put("streaming", true)
        }
        val message = parseUiMessage(raw)!!
        assertEquals("live:m1", message.key)
        assertEquals("hello world", textOf(message))
        assertEquals("hmm", thinkingOf(message))
        assertEquals(1, toolCalls(message).size)
        assertEquals("bash", toolCalls(message)[0].stringOrNull("name"))
        assertEquals(1, toolResults(message).size)
        assertEquals("ok", toolResults(message)[0].stringOrNull("text"))
        assertTrue(message.streaming)
        assertEquals("未命名会话", titleOf(""))
        assertEquals("标题", titleOf("标题"))

        val req = parseUiRequest(buildJsonObject {
            put("id", "r1")
            put("method", "select")
            put("title", "请选择")
            put("message", "选择一项")
            put("options", buildJsonArray { add(JsonPrimitive("A")); add(JsonPrimitive("B")) })
            put("optionDetails", buildJsonArray {
                add(buildJsonObject { put("label", "A"); put("description", "desc A") })
            })
            put("approval", true)
            put("planFilePath", "/tmp/plan.md")
        })!!
        assertEquals("select", req.method)
        assertEquals(listOf("A", "B"), req.options)
        assertEquals("desc A", req.optionDetails[0].description)
        assertTrue(req.approval)
        assertEquals("/tmp/plan.md", req.planFilePath)

        val ask = parseUiRequest(buildJsonObject {
            put("id", "r2")
            put("method", "ask")
            put("questions", buildJsonArray {
                add(buildJsonObject {
                    put("id", "q1")
                    put("question", "选哪个？")
                    put("header", "Q1")
                    put("multi", true)
                    put("recommended", 1)
                    put("options", buildJsonArray {
                        add(buildJsonObject { put("label", "A"); put("description", "a") })
                        add(buildJsonObject { put("label", "B"); put("preview", "code") })
                    })
                })
            })
        })!!
        assertEquals(1, ask.questions.size)
        assertEquals("q1", ask.questions[0].id)
        assertTrue(ask.questions[0].multi)
        assertEquals(1, ask.questions[0].recommended)
        assertEquals("code", ask.questions[0].options[1].preview)

        val snapshot = parseSnapshot(buildJsonObject {
            put("session", buildJsonObject {
                put("id", "s1"); put("workspaceId", "w1"); put("title", "T")
                put("status", "working"); put("mode", "chat"); put("updatedAt", 123L)
            })
            put("running", true)
            put("model", "p/m")
            put("messages", buildJsonArray { add(raw) })
            put("hasMore", true)
            put("nextBefore", 30)
            put("pendingUi", buildJsonArray { add(buildJsonObject { put("id", "r3"); put("method", "confirm") }) })
            put("queue", buildJsonObject {
                put("steering", buildJsonArray { add(JsonPrimitive("steer")) })
                put("followUp", buildJsonArray { add(JsonPrimitive("later")) })
            })
            put("lastSeq", 42L)
        })
        assertEquals("s1", snapshot.session.id)
        assertTrue(snapshot.running)
        assertEquals("p/m", snapshot.model)
        assertEquals(1, snapshot.messages.size)
        assertEquals(1, snapshot.pendingUi.size)
        assertEquals(listOf("steer"), snapshot.queue.steering)
        assertEquals(listOf("later"), snapshot.queue.followUp)
        assertEquals(42L, snapshot.lastSeq)
        assertTrue(snapshot.hasMore)
        assertEquals(30, snapshot.nextBefore)
        assertEquals(1, snapshot.session.let { parseSnapshot(buildJsonObject {
            put("session", buildJsonObject { put("id", "s2"); put("workspaceId", "w2"); put("status", "planning") })
        }).session.running.let { if (it) 1 else 0 } })
    }

    @Test
    fun deviceIdIsStable22Chars() {
        val id = deviceIdFor(ByteArray(32) { 7 })
        assertEquals(22, id.length)
        assertTrue(Base64Codec.isBase64UrlToken(id, 16))
        assertEquals(id, deviceIdFor(ByteArray(32) { 7 }))
        assertTrue(Base64Codec.decodeStandardStrict(Base64Codec.encodeStandard(ByteArray(32) { 9 })).contentEquals(ByteArray(32) { 9 }))
    }
}
