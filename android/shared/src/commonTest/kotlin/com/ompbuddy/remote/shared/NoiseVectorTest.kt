package com.ompbuddy.remote.shared

import com.ompbuddy.remote.shared.crypto.NoiseException
import com.ompbuddy.remote.shared.crypto.NoiseInitiator
import com.ompbuddy.remote.shared.crypto.NoiseResponder
import com.ompbuddy.remote.shared.crypto.defaultChaCha20Poly1305
import com.ompbuddy.remote.shared.crypto.defaultX25519
import com.ompbuddy.remote.shared.crypto.generateKeyPair
import com.ompbuddy.remote.shared.crypto.keyPairFromPrivate
import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.RemoteJson
import com.ompbuddy.remote.shared.protocol.arrayOrNull
import com.ompbuddy.remote.shared.protocol.longOrNull
import com.ompbuddy.remote.shared.protocol.objOrNull
import com.ompbuddy.remote.shared.protocol.objects
import com.ompbuddy.remote.shared.protocol.stringOrNull
import kotlinx.serialization.json.JsonObject
import kotlin.test.Test
import kotlin.test.assertContentEquals
import kotlin.test.assertEquals
import kotlin.test.assertFailsWith
import kotlin.test.assertTrue

class NoiseVectorTest {
    private fun b64(value: String): ByteArray = Base64Codec.decodeStandardStrict(value)

    private val root: JsonObject =
        RemoteJson.parseToJsonElement(loadTestResource("remote-noise-vectors.json")) as JsonObject

    @Test
    fun handshakeMatchesVectorByteForByte() {
        val keys = root.objOrNull("keys")!!
        val hs = root.objOrNull("handshake")!!
        val initiatorStaticPriv = b64(keys.stringOrNull("initiatorStaticPrivate")!!)
        val initiatorStaticPub = b64(keys.stringOrNull("initiatorStaticPublic")!!)
        val responderStaticPriv = b64(keys.stringOrNull("responderStaticPrivate")!!)
        val responderStaticPub = b64(keys.stringOrNull("responderStaticPublic")!!)
        val initiatorEphPriv = b64(keys.stringOrNull("initiatorEphemeralPrivate")!!)
        val initiatorEphPub = b64(keys.stringOrNull("initiatorEphemeralPublic")!!)
        val responderEphPriv = b64(keys.stringOrNull("responderEphemeralPrivate")!!)
        val responderEphPub = b64(keys.stringOrNull("responderEphemeralPublic")!!)

        val x25519 = defaultX25519()
        assertContentEquals(initiatorStaticPub, x25519.publicKey(initiatorStaticPriv))
        assertContentEquals(responderStaticPub, x25519.publicKey(responderStaticPriv))
        assertContentEquals(initiatorEphPub, x25519.publicKey(initiatorEphPriv))
        assertContentEquals(responderEphPub, x25519.publicKey(responderEphPriv))

        val msg3Payload = hs.stringOrNull("msg3Payload")!!.encodeToByteArray()
        val initiator = NoiseInitiator(
            staticPrivateKey = initiatorStaticPriv,
            ephemeralPrivateKey = initiatorEphPriv,
            msg3Payload = msg3Payload
        )
        assertContentEquals(b64(hs.stringOrNull("msg1")!!), initiator.msg1)

        val responder = NoiseResponder(
            staticPrivateKey = responderStaticPriv,
            msg1 = initiator.msg1,
            ephemeralPrivateKey = responderEphPriv
        )
        assertContentEquals(b64(hs.stringOrNull("msg2")!!), responder.msg2)

        val initResult = initiator.processMessage2(responder.msg2)
        assertContentEquals(b64(hs.stringOrNull("msg3")!!), initResult.msg3)
        assertContentEquals(responderStaticPub, initResult.remoteStatic)
        assertContentEquals(ByteArray(0), initResult.payload)

        val respResult = responder.processMessage3(initResult.msg3)
        assertContentEquals(initiatorStaticPub, respResult.remoteStatic)
        assertContentEquals(msg3Payload, respResult.payload)

        val initiatorTransport = initiator.finalize()
        val responderTransport = responder.finalize()
        val expectedHash = b64(hs.stringOrNull("handshakeHash")!!)
        assertContentEquals(expectedHash, initiator.handshakeHash)
        assertContentEquals(expectedHash, responder.handshakeHash)
        assertContentEquals(expectedHash, initiatorTransport.handshakeHash)
        assertContentEquals(expectedHash, responderTransport.handshakeHash)

        assertContentEquals(b64(hs.stringOrNull("initiatorSendKey")!!), initiatorTransport.sendKeyBytes)
        assertContentEquals(b64(hs.stringOrNull("initiatorRecvKey")!!), initiatorTransport.recvKeyBytes)
        assertContentEquals(b64(hs.stringOrNull("responderSendKey")!!), responderTransport.sendKeyBytes)
        assertContentEquals(b64(hs.stringOrNull("responderRecvKey")!!), responderTransport.recvKeyBytes)
    }

    @Test
    fun transportMatchesVectorAndRejectsTampering() {
        val keys = root.objOrNull("keys")!!
        val hs = root.objOrNull("handshake")!!
        val initiator = NoiseInitiator(
            staticPrivateKey = b64(keys.stringOrNull("initiatorStaticPrivate")!!),
            ephemeralPrivateKey = b64(keys.stringOrNull("initiatorEphemeralPrivate")!!),
            msg3Payload = hs.stringOrNull("msg3Payload")!!.encodeToByteArray()
        )
        val responder = NoiseResponder(
            staticPrivateKey = b64(keys.stringOrNull("responderStaticPrivate")!!),
            msg1 = initiator.msg1,
            ephemeralPrivateKey = b64(keys.stringOrNull("responderEphemeralPrivate")!!)
        )
        val initResult = initiator.processMessage2(responder.msg2)
        responder.processMessage3(initResult.msg3)
        val initiatorTransport = initiator.finalize()
        val responderTransport = responder.finalize()

        val vectors = root.arrayOrNull("transport")!!.objects()
        assertEquals(3, vectors.size)

        val first = vectors[0]
        assertEquals("initiator->responder", first.stringOrNull("direction"))
        assertEquals(0L, first.longOrNull("nonce"))
        val plain0 = first.stringOrNull("plaintext")!!.encodeToByteArray()
        val cipher0 = b64(first.stringOrNull("ciphertext")!!)
        assertContentEquals(cipher0, initiatorTransport.encrypt(plain0))
        assertContentEquals(plain0, responderTransport.decrypt(cipher0))

        val second = vectors[1]
        assertEquals("responder->initiator", second.stringOrNull("direction"))
        assertEquals(0L, second.longOrNull("nonce"))
        val plain1 = second.stringOrNull("plaintext")!!.encodeToByteArray()
        val cipher1 = b64(second.stringOrNull("ciphertext")!!)
        assertContentEquals(cipher1, responderTransport.encrypt(plain1))
        assertContentEquals(plain1, initiatorTransport.decrypt(cipher1))

        val third = vectors[2]
        assertEquals("initiator->responder", third.stringOrNull("direction"))
        assertEquals(1L, third.longOrNull("nonce"))
        val plain2 = third.stringOrNull("plaintext")!!.encodeToByteArray()
        val cipher2 = b64(third.stringOrNull("ciphertext")!!)
        assertContentEquals(cipher2, initiatorTransport.encrypt(plain2))
        assertContentEquals(plain2, responderTransport.decrypt(cipher2))

        // Tampering must fail authentication (use fresh transports so nonces line up).
        val freshInitiator = NoiseInitiator(
            staticPrivateKey = b64(keys.stringOrNull("initiatorStaticPrivate")!!),
            ephemeralPrivateKey = b64(keys.stringOrNull("initiatorEphemeralPrivate")!!),
            msg3Payload = hs.stringOrNull("msg3Payload")!!.encodeToByteArray()
        )
        val freshResponder = NoiseResponder(
            staticPrivateKey = b64(keys.stringOrNull("responderStaticPrivate")!!),
            msg1 = freshInitiator.msg1,
            ephemeralPrivateKey = b64(keys.stringOrNull("responderEphemeralPrivate")!!)
        )
        freshResponder.processMessage3(freshInitiator.processMessage2(freshResponder.msg2).msg3)
        freshInitiator.finalize()
        val freshResponderTransport = freshResponder.finalize()
        val tampered = cipher0.copyOf()
        tampered[tampered.size - 1] = (tampered[tampered.size - 1].toInt() xor 0x01).toByte()
        assertFailsWith<NoiseException> { freshResponderTransport.decrypt(tampered) }
    }

    @Test
    fun randomHandshakeRoundTripAndLimits() {
        val x25519 = defaultX25519()
        repeat(5) {
            val initiatorKeys = generateKeyPair()
            val responderKeys = generateKeyPair()
            assertContentEquals(initiatorKeys.publicKey, x25519.publicKey(initiatorKeys.privateKey))
            assertContentEquals(keyPairFromPrivate(initiatorKeys.privateKey).publicKey, initiatorKeys.publicKey)

            val initiator = NoiseInitiator(
                staticPrivateKey = initiatorKeys.privateKey,
                msg3Payload = """{"deviceName":"Android","proto":1}""".encodeToByteArray()
            )
            val responder = NoiseResponder(responderKeys.privateKey, initiator.msg1)
            val result = initiator.processMessage2(responder.msg2)
            assertContentEquals(responderKeys.publicKey, result.remoteStatic)
            val response = responder.processMessage3(result.msg3)
            assertContentEquals(initiatorKeys.publicKey, response.remoteStatic)
            val it = initiator.finalize()
            val rt = responder.finalize()
            assertContentEquals(it.handshakeHash, rt.handshakeHash)

            val plain = "hello 世界".encodeToByteArray()
            val cipher = it.encrypt(plain)
            assertContentEquals(plain, rt.decrypt(cipher))
            val reply = "reply".encodeToByteArray()
            val replyCipher = rt.encrypt(reply)
            assertContentEquals(reply, it.decrypt(replyCipher))
        }

        val key = ByteArray(32) { it.toByte() }
        val nonce = ByteArray(12)
        val aead = defaultChaCha20Poly1305()
        val plaintext = "aead roundtrip".encodeToByteArray()
        val ciphertext = aead.encrypt(key, nonce, plaintext, ByteArray(0))
        assertContentEquals(plaintext, aead.decrypt(key, nonce, ciphertext, ByteArray(0)))
        assertFailsWith<NoiseException> {
            val bad = ciphertext.copyOf()
            bad[0] = (bad[0].toInt() xor 0x01).toByte()
            aead.decrypt(key, nonce, bad, ByteArray(0))
        }
        assertTrue(ciphertext.size == plaintext.size + 16)
    }
}
