package com.ompbuddy.remote.shared.crypto

interface X25519 {
    fun generatePrivateKey(): ByteArray
    fun publicKey(privateKey: ByteArray): ByteArray
    fun dh(privateKey: ByteArray, publicKey: ByteArray): ByteArray
}

interface ChaCha20Poly1305 {
    /** Returns ciphertext || 16-byte tag. */
    fun encrypt(key: ByteArray, nonce: ByteArray, plaintext: ByteArray, aad: ByteArray): ByteArray

    /** Accepts ciphertext || 16-byte tag; throws [NoiseException] on authentication failure. */
    fun decrypt(key: ByteArray, nonce: ByteArray, ciphertext: ByteArray, aad: ByteArray): ByteArray
}

expect fun defaultX25519(): X25519

expect fun defaultChaCha20Poly1305(): ChaCha20Poly1305

data class KeyPair(val publicKey: ByteArray, val privateKey: ByteArray)

fun generateKeyPair(): KeyPair {
    val x = defaultX25519()
    val privateKey = x.generatePrivateKey()
    return KeyPair(x.publicKey(privateKey), privateKey)
}

fun keyPairFromPrivate(privateKey: ByteArray): KeyPair {
    val x = defaultX25519()
    return KeyPair(x.publicKey(privateKey), privateKey)
}

fun constantTimeEquals(a: ByteArray, b: ByteArray): Boolean {
    if (a.size != b.size) return false
    var diff = 0
    for (i in a.indices) diff = diff or (a[i].toInt() xor b[i].toInt())
    return diff == 0
}
