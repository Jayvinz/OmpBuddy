package com.ompbuddy.remote.shared.crypto

// iOS placeholders: implement with CryptoKit / CommonCrypto in a follow-up.
private object IosX25519Placeholder : X25519 {
    override fun generatePrivateKey(): ByteArray =
        throw UnsupportedOperationException("iOS X25519 not implemented yet; use CryptoKit Curve25519")

    override fun publicKey(privateKey: ByteArray): ByteArray =
        throw UnsupportedOperationException("iOS X25519 not implemented yet; use CryptoKit Curve25519")

    override fun dh(privateKey: ByteArray, publicKey: ByteArray): ByteArray =
        throw UnsupportedOperationException("iOS X25519 not implemented yet; use CryptoKit Curve25519")
}

private object IosChaCha20Poly1305Placeholder : ChaCha20Poly1305 {
    override fun encrypt(key: ByteArray, nonce: ByteArray, plaintext: ByteArray, aad: ByteArray): ByteArray =
        throw UnsupportedOperationException("iOS ChaCha20-Poly1305 not implemented yet; use CryptoKit ChaChaPoly")

    override fun decrypt(key: ByteArray, nonce: ByteArray, ciphertext: ByteArray, aad: ByteArray): ByteArray =
        throw UnsupportedOperationException("iOS ChaCha20-Poly1305 not implemented yet; use CryptoKit ChaChaPoly")
}

actual fun defaultX25519(): X25519 = IosX25519Placeholder

actual fun defaultChaCha20Poly1305(): ChaCha20Poly1305 = IosChaCha20Poly1305Placeholder
