package com.ompbuddy.remote.shared.data

// iOS placeholder: implement with Keychain + Secure Enclave in a follow-up.
private object IosSecureStoragePlaceholder : SecureStorage {
    override fun loadPairing(): StoredPairing? =
        throw UnsupportedOperationException("iOS secure storage not implemented yet; use Keychain")

    override fun savePairing(pairing: StoredPairing, staticPrivateKey: ByteArray): Boolean =
        throw UnsupportedOperationException("iOS secure storage not implemented yet; use Keychain")

    override fun loadStaticPrivateKey(): ByteArray? =
        throw UnsupportedOperationException("iOS secure storage not implemented yet; use Keychain")

    override fun clearPairing() =
        throw UnsupportedOperationException("iOS secure storage not implemented yet; use Keychain")
}

actual fun defaultSecureStorage(): SecureStorage = IosSecureStoragePlaceholder
