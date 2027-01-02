package com.ompbuddy.remote.shared.protocol

/**
 * Small dependency-free Base64 / Base64url codec so commonMain stays free of platform APIs.
 */
object Base64Codec {
    private const val STD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
    private const val URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"

    fun encodeStandard(bytes: ByteArray): String = encode(bytes, STD, pad = true)
    fun encodeUrl(bytes: ByteArray): String = encode(bytes, URL, pad = false)

    fun decodeStandardStrict(value: String): ByteArray = decode(value, STD, allowPadding = true)
    fun decodeUrlStrict(value: String): ByteArray = decode(value, URL, allowPadding = false)

    fun isBase64UrlToken(value: String, bytes: Int): Boolean {
        if (value.length != (bytes * 8 + 5) / 6) return false
        for (c in value) if (URL.indexOf(c) < 0) return false
        return try {
            decodeUrlStrict(value).size == bytes
        } catch (_: IllegalArgumentException) {
            false
        }
    }

    private fun encode(bytes: ByteArray, alphabet: String, pad: Boolean): String {
        val sb = StringBuilder((bytes.size + 2) / 3 * 4)
        var i = 0
        while (i < bytes.size) {
            val b0 = bytes[i].toInt() and 0xff
            val b1 = if (i + 1 < bytes.size) bytes[i + 1].toInt() and 0xff else 0
            val b2 = if (i + 2 < bytes.size) bytes[i + 2].toInt() and 0xff else 0
            sb.append(alphabet[b0 ushr 2])
            sb.append(alphabet[((b0 and 0x03) shl 4) or (b1 ushr 4)])
            if (i + 1 < bytes.size) sb.append(alphabet[((b1 and 0x0f) shl 2) or (b2 ushr 6)]) else if (pad) sb.append('=')
            if (i + 2 < bytes.size) sb.append(alphabet[b2 and 0x3f]) else if (pad) sb.append('=')
            i += 3
        }
        return sb.toString()
    }

    private fun decode(value: String, alphabet: String, allowPadding: Boolean): ByteArray {
        if (value.isEmpty()) return ByteArray(0)
        var end = value.length
        var padding = 0
        while (end > 0 && value[end - 1] == '=') {
            if (!allowPadding) throw IllegalArgumentException("不允许 padding")
            end--
            padding++
        }
        if (padding > 2) throw IllegalArgumentException("非法 padding")
        if (padding > 0 && value.length % 4 != 0) throw IllegalArgumentException("非法 base64 长度")
        val body = value.substring(0, end)
        if (body.length % 4 == 1) throw IllegalArgumentException("非法 base64 长度")
        val out = ByteArray(body.length * 3 / 4)
        var outIndex = 0
        var i = 0
        while (i < body.length) {
            val c0 = indexOf(alphabet, body[i])
            val c1 = if (i + 1 < body.length) indexOf(alphabet, body[i + 1]) else 0
            val c2 = if (i + 2 < body.length) indexOf(alphabet, body[i + 2]) else 0
            val c3 = if (i + 3 < body.length) indexOf(alphabet, body[i + 3]) else 0
            if (i + 1 >= body.length) throw IllegalArgumentException("非法 base64 长度")
            out[outIndex++] = ((c0 shl 2) or (c1 ushr 4)).toByte()
            if (i + 2 < body.length) out[outIndex++] = (((c1 and 0x0f) shl 4) or (c2 ushr 2)).toByte()
            if (i + 3 < body.length) out[outIndex++] = (((c2 and 0x03) shl 6) or c3).toByte()
            i += 4
        }
        return out
    }

    private fun indexOf(alphabet: String, c: Char): Int {
        val idx = alphabet.indexOf(c)
        if (idx < 0) throw IllegalArgumentException("非法 base64 字符")
        return idx
    }
}
