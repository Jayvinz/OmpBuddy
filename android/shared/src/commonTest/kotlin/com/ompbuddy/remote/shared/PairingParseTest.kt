package com.ompbuddy.remote.shared

import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.PairingOffer
import com.ompbuddy.remote.shared.protocol.ProtocolException
import com.ompbuddy.remote.shared.protocol.encodePairingUrl
import com.ompbuddy.remote.shared.protocol.parsePairingInput
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith

class PairingParseTest {
    private val now = 1_800_000_000_000L
    private val offer = PairingOffer(
        v = 1,
        relay = "wss://relay.example.com",
        room = Base64Codec.encodeUrl(ByteArray(32) { 1 }),
        desktopKey = ByteArray(32) { 2 },
        pairSecret = Base64Codec.encodeUrl(ByteArray(32) { 3 }),
        expiresAt = now + 5 * 60 * 1000L,
        name = "DESKTOP-XYZ",
        proto = 1
    )
    private val url = encodePairingUrl(offer)
    private val code = url.substringAfter("code=")

    @Test
    fun parsesDeepLinkAndBareCode() {
        val fromUrl = parsePairingInput(url, now)
        assertEquals(offer.relay, fromUrl.relay)
        assertEquals(offer.room, fromUrl.room)
        assertContentEquals(offer.desktopKey, fromUrl.desktopKey)
        assertEquals(offer.pairSecret, fromUrl.pairSecret)
        assertEquals(offer.name, fromUrl.name)
        assertEquals(offer.expiresAt, fromUrl.expiresAt)

        val fromBare = parsePairingInput(code, now)
        assertEquals(offer.room, fromBare.room)

        val fromPadded = parsePairingInput("  \n $url \t ", now)
        assertEquals(offer.name, fromPadded.name)

        val fromFragment = parsePairingInput("ompbuddy://pair#$code", now)
        assertEquals(offer.room, fromFragment.room)

        val fromFragmentCode = parsePairingInput("ompbuddy://pair#code=$code", now)
        assertEquals(offer.room, fromFragmentCode.room)

        val fromQueryWithExtra = parsePairingInput("ompbuddy://pair?foo=1&code=$code&bar=2", now)
        assertEquals(offer.room, fromQueryWithExtra.room)
    }

    @Test
    fun rejectsInvalidInputWithClearError() {
        assertFailsWith<ProtocolException> { parsePairingInput("", now) }
        assertFailsWith<ProtocolException> { parsePairingInput("   ", now) }
        assertFailsWith<ProtocolException> { parsePairingInput("hello world", now) }
        assertFailsWith<ProtocolException> { parsePairingInput("https://example.com/pair?code=$code", now) }
        assertFailsWith<ProtocolException> { parsePairingInput("ompbuddy://pair", now) }
        assertFailsWith<ProtocolException> { parsePairingInput("ompbuddy://pair?code=", now) }
        assertFailsWith<ProtocolException> { parsePairingInput("ompbuddy://pair?code=!!!", now) }
        assertFailsWith<ProtocolException> { parsePairingInput("not-base64url-code", now) }
        // Expired offer (now beyond expiresAt).
        assertFailsWith<ProtocolException> { parsePairingInput(url, offer.expiresAt + 1) }
        // Offer beyond the allowed TTL window.
        assertFailsWith<ProtocolException> { parsePairingInput(url, offer.expiresAt - 5 * 60 * 1000L - 60_000L) }
    }
}
