package com.ompbuddy.remote.shared.crypto

const val NOISE_PROTOCOL_NAME = "Noise_XX_25519_ChaChaPoly_SHA256"
const val MAX_NOISE_PLAINTEXT = 65535

class NoiseException(message: String) : Exception(message)

data class HandshakeResult(val msg3: ByteArray, val remoteStatic: ByteArray, val payload: ByteArray)
data class ResponderResult(val remoteStatic: ByteArray, val payload: ByteArray)

private class SymmetricState {
    var h: ByteArray = NOISE_PROTOCOL_NAME.encodeToByteArray().copyOf(32)
    private var ck: ByteArray = h.copyOf()
    private var k: ByteArray? = null
    private var n: Long = 0
    private val aead = defaultChaCha20Poly1305()

    fun mixHash(data: ByteArray) {
        h = Sha256.hash(h + data)
    }

    fun mixKey(ikm: ByteArray) {
        val temp = HmacSha256.mac(ck, ikm)
        val o1 = HmacSha256.mac(temp, byteArrayOf(1))
        val o2 = HmacSha256.mac(temp, o1 + byteArrayOf(2))
        ck = o1
        k = o2
        n = 0
    }

    fun encryptAndHash(plaintext: ByteArray): ByteArray {
        val key = k
        val ciphertext = if (key == null) {
            plaintext.copyOf()
        } else {
            val c = aead.encrypt(key, nonceBytes(n), plaintext, h)
            n++
            c
        }
        mixHash(ciphertext)
        return ciphertext
    }

    fun decryptAndHash(ciphertext: ByteArray): ByteArray {
        val key = k
        val plaintext = if (key == null) {
            ciphertext.copyOf()
        } else {
            val p = aead.decrypt(key, nonceBytes(n), ciphertext, h)
            n++
            p
        }
        mixHash(ciphertext)
        return plaintext
    }

    fun split(): Pair<ByteArray, ByteArray> {
        val temp = HmacSha256.mac(ck, ByteArray(0))
        val k1 = HmacSha256.mac(temp, byteArrayOf(1))
        val k2 = HmacSha256.mac(temp, k1 + byteArrayOf(2))
        return k1 to k2
    }

    fun handshakeHash(): ByteArray = h.copyOf()
}

private fun nonceBytes(counter: Long): ByteArray {
    val nonce = ByteArray(12)
    var v = counter
    for (i in 0 until 8) {
        nonce[4 + i] = (v and 0xff).toByte()
        v = v ushr 8
    }
    return nonce
}

class NoiseTransport internal constructor(
    private val sendKey: ByteArray,
    private val recvKey: ByteArray,
    val handshakeHash: ByteArray
) {
    private val aead = defaultChaCha20Poly1305()
    private var sendCounter = 0L
    private var recvCounter = 0L

    val sendKeyBytes: ByteArray get() = sendKey.copyOf()
    val recvKeyBytes: ByteArray get() = recvKey.copyOf()

    fun encrypt(plaintext: ByteArray): ByteArray {
        if (plaintext.size > MAX_NOISE_PLAINTEXT) throw NoiseException("明文超过 65535 字节")
        val out = aead.encrypt(sendKey, nonceBytes(sendCounter), plaintext, ByteArray(0))
        sendCounter++
        return out
    }

    fun decrypt(ciphertext: ByteArray): ByteArray {
        if (ciphertext.size < 16 || ciphertext.size - 16 > MAX_NOISE_PLAINTEXT) {
            throw NoiseException("密文长度非法")
        }
        val out = try {
            aead.decrypt(recvKey, nonceBytes(recvCounter), ciphertext, ByteArray(0))
        } catch (e: NoiseException) {
            throw e
        } catch (e: Exception) {
            throw NoiseException("解密失败")
        }
        recvCounter++
        return out
    }
}

/** Initiator side of Noise_XX (phone). */
class NoiseInitiator(
    staticPrivateKey: ByteArray,
    ephemeralPrivateKey: ByteArray? = null,
    msg3Payload: ByteArray = ByteArray(0),
    private val x25519: X25519 = defaultX25519()
) {
    private val sym = SymmetricState()
    private val staticPriv = staticPrivateKey.copyOf()
    private val ephPriv: ByteArray = ephemeralPrivateKey?.copyOf() ?: x25519.generatePrivateKey()
    private val ephPub: ByteArray = x25519.publicKey(ephPriv)
    private val payload3: ByteArray = msg3Payload.copyOf()
    private var transport: NoiseTransport? = null
    private var finished = false

    val msg1: ByteArray
    val handshakeHash: ByteArray get() = sym.handshakeHash()

    init {
        require(staticPriv.size == 32) { "静态私钥必须为 32 字节" }
        sym.mixHash(ephPub)
        msg1 = ephPub + sym.encryptAndHash(ByteArray(0))
    }

    fun processMessage2(msg2: ByteArray): HandshakeResult {
        if (finished) throw NoiseException("握手已完成")
        if (msg2.size < 32 + 48 + 16) throw NoiseException("msg2 长度非法")
        val re = msg2.copyOfRange(0, 32)
        sym.mixHash(re)
        sym.mixKey(x25519.dh(ephPriv, re))
        val remoteStatic = sym.decryptAndHash(msg2.copyOfRange(32, 80))
        if (remoteStatic.size != 32) throw NoiseException("桌面静态公钥长度非法")
        sym.mixKey(x25519.dh(ephPriv, remoteStatic))
        val payload2 = sym.decryptAndHash(msg2.copyOfRange(80, msg2.size))

        val staticPub = x25519.publicKey(staticPriv)
        val encStatic = sym.encryptAndHash(staticPub)
        sym.mixKey(x25519.dh(staticPriv, re))
        val encPayload = sym.encryptAndHash(payload3)
        val msg3 = encStatic + encPayload

        val (k1, k2) = sym.split()
        transport = NoiseTransport(k1, k2, sym.handshakeHash())
        finished = true
        return HandshakeResult(msg3, remoteStatic, payload2)
    }

    fun finalize(): NoiseTransport = transport ?: throw NoiseException("尚未处理 msg2")
}

/** Responder side of Noise_XX (desktop, also used by tests/fakes). */
class NoiseResponder(
    staticPrivateKey: ByteArray,
    msg1: ByteArray,
    ephemeralPrivateKey: ByteArray? = null,
    msg2Payload: ByteArray = ByteArray(0),
    private val x25519: X25519 = defaultX25519()
) {
    private val sym = SymmetricState()
    private val staticPriv = staticPrivateKey.copyOf()
    private val ephPriv: ByteArray = ephemeralPrivateKey?.copyOf() ?: x25519.generatePrivateKey()
    private val ephPub: ByteArray = x25519.publicKey(ephPriv)
    private var transport: NoiseTransport? = null
    private var finished = false

    val msg2: ByteArray
    val handshakeHash: ByteArray get() = sym.handshakeHash()

    init {
        require(staticPriv.size == 32) { "静态私钥必须为 32 字节" }
        if (msg1.size < 32) throw NoiseException("msg1 长度非法")
        val ie = msg1.copyOfRange(0, 32)
        val payload1 = msg1.copyOfRange(32, msg1.size)
        sym.mixHash(ie)
        sym.decryptAndHash(payload1)
        sym.mixHash(ephPub)
        sym.mixKey(x25519.dh(ephPriv, ie))
        val staticPub = x25519.publicKey(staticPriv)
        val encStatic = sym.encryptAndHash(staticPub)
        sym.mixKey(x25519.dh(staticPriv, ie))
        val encPayload = sym.encryptAndHash(msg2Payload)
        msg2 = ephPub + encStatic + encPayload
    }

    fun processMessage3(msg3: ByteArray): ResponderResult {
        if (finished) throw NoiseException("握手已完成")
        if (msg3.size < 48 + 16) throw NoiseException("msg3 长度非法")
        val remoteStatic = sym.decryptAndHash(msg3.copyOfRange(0, 48))
        if (remoteStatic.size != 32) throw NoiseException("客户端静态公钥长度非法")
        sym.mixKey(x25519.dh(ephPriv, remoteStatic))
        val payload = sym.decryptAndHash(msg3.copyOfRange(48, msg3.size))
        val (k1, k2) = sym.split()
        transport = NoiseTransport(k2, k1, sym.handshakeHash())
        finished = true
        return ResponderResult(remoteStatic, payload)
    }

    fun finalize(): NoiseTransport = transport ?: throw NoiseException("尚未处理 msg3")
}
