package com.ompbuddy.remote.shared.data

import android.content.Context
import android.content.SharedPreferences
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import com.ompbuddy.remote.shared.protocol.Base64Codec
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** Holds the application context so commonMain's `defaultSecureStorage()` needs no Android parameter. */
object AndroidShared {
    private var appContext: Context? = null

    fun init(context: Context) {
        appContext = context.applicationContext
    }

    fun requireContext(): Context =
        appContext ?: throw IllegalStateException("AndroidShared.init(context) must be called from Application.onCreate")
}

private class AndroidSecureStorage(context: Context) : SecureStorage {
    private val prefs: SharedPreferences =
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    override fun loadPairing(): StoredPairing? {
        val json = prefs.getString(KEY_PAIRING, null) ?: return null
        return StoredPairing.fromJson(json)
    }

    override fun savePairing(pairing: StoredPairing, staticPrivateKey: ByteArray): Boolean {
        if (staticPrivateKey.size != 32) return false
        return try {
            val encrypted = encrypt(staticPrivateKey)
            prefs.edit()
                .putString(KEY_PAIRING, pairing.toJson())
                .putString(KEY_PRIVATE_KEY, encrypted)
                .commit()
        } catch (_: Exception) {
            clearPairing()
            false
        }
    }

    override fun loadStaticPrivateKey(): ByteArray? {
        val encoded = prefs.getString(KEY_PRIVATE_KEY, null) ?: return null
        return try {
            val key = decrypt(encoded)
            if (key.size != 32) {
                clearPairing()
                null
            } else {
                key
            }
        } catch (_: Exception) {
            clearPairing()
            null
        }
    }

    override fun clearPairing() {
        prefs.edit().remove(KEY_PAIRING).remove(KEY_PRIVATE_KEY).commit()
        runCatching {
            val keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }
            if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS)
        }
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        val existing = keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry
        if (existing != null) return existing.secretKey
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build()
        )
        return generator.generateKey()
    }

    private fun encrypt(plaintext: ByteArray): String {
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
        val iv = cipher.iv
        val ciphertext = cipher.doFinal(plaintext)
        return Base64Codec.encodeStandard(iv + ciphertext)
    }

    private fun decrypt(encoded: String): ByteArray {
        val raw = Base64Codec.decodeStandardStrict(encoded)
        if (raw.size < IV_SIZE + 16) throw IllegalArgumentException("ciphertext too short")
        val iv = raw.copyOfRange(0, IV_SIZE)
        val ciphertext = raw.copyOfRange(IV_SIZE, raw.size)
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, iv))
        return cipher.doFinal(ciphertext)
    }

    private companion object {
        const val PREFS_NAME = "ompbuddy_remote"
        const val KEY_PAIRING = "pairing"
        const val KEY_PRIVATE_KEY = "encryptedPrivateKey"
        const val KEYSTORE = "AndroidKeyStore"
        const val KEY_ALIAS = "ompbuddy_remote_aes"
        const val TRANSFORMATION = "AES/GCM/NoPadding"
        const val IV_SIZE = 12
    }
}

actual fun defaultSecureStorage(): SecureStorage =
    AndroidSecureStorage(AndroidShared.requireContext())
