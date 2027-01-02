package com.ompbuddy.remote.shared.data

import com.ompbuddy.remote.shared.protocol.RemoteJson
import com.ompbuddy.remote.shared.protocol.stringOrNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

/** Pairing metadata persisted on device. `pairSecret` is intentionally never stored. */
data class StoredPairing(
    val relay: String,
    val room: String,
    val desktopKey: String,
    val deviceName: String,
    val desktopName: String,
    val deviceId: String
) {
    fun toJson(): String = buildJsonObject {
        put("relay", relay)
        put("room", room)
        put("desktopKey", desktopKey)
        put("deviceName", deviceName)
        put("desktopName", desktopName)
        put("deviceId", deviceId)
    }.toString()

    companion object {
        fun fromJson(text: String): StoredPairing? {
            val obj = try {
                RemoteJson.parseToJsonElement(text) as? JsonObject
            } catch (_: Exception) {
                null
            } ?: return null
            val relay = obj.stringOrNull("relay") ?: return null
            val room = obj.stringOrNull("room") ?: return null
            val desktopKey = obj.stringOrNull("desktopKey") ?: return null
            val deviceName = obj.stringOrNull("deviceName") ?: "Android"
            val desktopName = obj.stringOrNull("desktopName") ?: ""
            val deviceId = obj.stringOrNull("deviceId") ?: ""
            if (relay.isBlank() || room.isBlank() || desktopKey.isBlank()) return null
            return StoredPairing(relay, room, desktopKey, deviceName, desktopName, deviceId)
        }
    }
}

interface SecureStorage {
    fun loadPairing(): StoredPairing?

    /** Encrypts and persists the static private key alongside the pairing metadata. */
    fun savePairing(pairing: StoredPairing, staticPrivateKey: ByteArray): Boolean

    fun loadStaticPrivateKey(): ByteArray?

    fun clearPairing()
}

expect fun defaultSecureStorage(): SecureStorage
