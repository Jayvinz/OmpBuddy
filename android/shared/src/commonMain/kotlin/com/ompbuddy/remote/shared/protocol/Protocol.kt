package com.ompbuddy.remote.shared.protocol

import com.ompbuddy.remote.shared.crypto.Sha256
import com.ompbuddy.remote.shared.platform.platformNowMillis
import com.ompbuddy.remote.shared.platform.secureRandomBytes
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import kotlinx.serialization.json.put

const val REMOTE_PROTO = 1
const val PAIRING_TTL_MS = 5 * 60 * 1000L
const val PAIRING_TTL_SKEW_MS = 30_000L
const val CHUNK_THRESHOLD = 48 * 1024
const val CHUNK_SIZE = 40 * 1024
const val MAX_CHUNK_TOTAL = 2 * 1024 * 1024
const val MAX_CHUNK_COUNT = 128
const val MAX_PENDING_CHUNKS = 32

const val ERR_BAD_REQUEST = "BAD_REQUEST"
const val ERR_NOT_FOUND = "NOT_FOUND"
const val ERR_BUSY = "BUSY"
const val ERR_UNSUPPORTED_SESSION = "UNSUPPORTED_SESSION"
const val ERR_UNAUTHORIZED = "UNAUTHORIZED"
const val ERR_RATE_LIMITED = "RATE_LIMITED"
const val ERR_TOO_LARGE = "TOO_LARGE"
const val ERR_INTERNAL = "INTERNAL"
const val ERR_DISCONNECTED = "DISCONNECTED"
const val ERR_TIMEOUT = "TIMEOUT"

val RemoteJson: Json = Json {
    ignoreUnknownKeys = true
    encodeDefaults = false
    explicitNulls = false
    isLenient = false
}

class ProtocolException(message: String) : Exception(message)

fun JsonObject.stringOrNull(key: String): String? {
    val p = this[key] as? JsonPrimitive ?: return null
    if (p is JsonNull || !p.isString) return null
    return p.content
}

fun JsonObject.intOrNull(key: String): Int? {
    val p = this[key] as? JsonPrimitive ?: return null
    if (p is JsonNull || p.isString) return null
    return p.intOrNull
}

fun JsonObject.longOrNull(key: String): Long? {
    val p = this[key] as? JsonPrimitive ?: return null
    if (p is JsonNull || p.isString) return null
    return p.longOrNull
}

fun JsonObject.boolOrNull(key: String): Boolean? {
    val p = this[key] as? JsonPrimitive ?: return null
    if (p is JsonNull || p.isString) return null
    return p.booleanOrNull
}

fun JsonObject.objOrNull(key: String): JsonObject? = this[key] as? JsonObject

fun JsonObject.arrayOrNull(key: String): JsonArray? = this[key] as? JsonArray

fun JsonArray.strings(): List<String> = mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.content }

fun JsonArray.objects(): List<JsonObject> = mapNotNull { it as? JsonObject }

fun randomToken(bytes: Int): String = Base64Codec.encodeUrl(secureRandomBytes(bytes))

fun deviceIdFor(publicKey: ByteArray): String =
    Base64Codec.encodeUrl(Sha256.hash(publicKey).copyOf(16))

// ---------------------------------------------------------------------------
// Pairing offer
// ---------------------------------------------------------------------------

data class PairingOffer(
    val v: Int,
    val relay: String,
    val room: String,
    val desktopKey: ByteArray,
    val pairSecret: String,
    val expiresAt: Long,
    val name: String,
    val proto: Int
)

private val LOCAL_RELAY_HOSTS = setOf("127.0.0.1", "localhost", "10.0.2.2")

private fun validateRelay(relay: String) {
    val schemeEnd = relay.indexOf("://")
    if (schemeEnd <= 0) throw ProtocolException("配对链接中的中继地址无效")
    val scheme = relay.substring(0, schemeEnd).lowercase()
    if (scheme != "ws" && scheme != "wss") throw ProtocolException("中继地址必须以 ws:// 或 wss:// 开头")
    val rest = relay.substring(schemeEnd + 3)
    if (rest.isEmpty()) throw ProtocolException("中继地址缺少主机名")
    val authority = rest.substringBefore('/').substringBefore('?').substringBefore('#')
    if (authority.isEmpty() || authority.contains('@')) throw ProtocolException("中继地址无效")
    val host = if (authority.startsWith("[")) {
        authority.substringBefore(']').removePrefix("[").lowercase()
    } else {
        authority.substringBefore(':').lowercase()
    }
    if (host.isEmpty()) throw ProtocolException("中继地址缺少主机名")
    if (scheme == "ws" && host !in LOCAL_RELAY_HOSTS) {
        throw ProtocolException("非本地中继必须使用 wss://")
    }
}

fun parsePairingOffer(obj: JsonObject, now: Long = platformNowMillis()): PairingOffer {
    val v = obj.intOrNull("v") ?: throw ProtocolException("配对信息缺少 v")
    if (v != 1) throw ProtocolException("不支持的配对版本")
    val proto = obj.intOrNull("proto") ?: throw ProtocolException("配对信息缺少 proto")
    if (proto != 1) throw ProtocolException("不支持的协议版本")
    val relay = obj.stringOrNull("relay")?.trim()?.trimEnd('/') ?: throw ProtocolException("配对信息缺少 relay")
    validateRelay(relay)
    val room = obj.stringOrNull("room") ?: throw ProtocolException("配对信息缺少 room")
    if (!Base64Codec.isBase64UrlToken(room, 32)) throw ProtocolException("room 必须为 43 位 base64url 编码的 32 字节")
    val desktopKeyStr = obj.stringOrNull("desktopKey") ?: throw ProtocolException("配对信息缺少 desktopKey")
    val desktopKey = try {
        Base64Codec.decodeStandardStrict(desktopKeyStr)
    } catch (_: IllegalArgumentException) {
        throw ProtocolException("desktopKey 不是合法的 base64")
    }
    if (desktopKey.size != 32) throw ProtocolException("desktopKey 必须为 32 字节")
    val pairSecret = obj.stringOrNull("pairSecret") ?: throw ProtocolException("配对信息缺少 pairSecret")
    if (!Base64Codec.isBase64UrlToken(pairSecret, 32)) throw ProtocolException("pairSecret 必须为 43 位 base64url 编码的 32 字节")
    val expiresAt = obj.longOrNull("expiresAt") ?: throw ProtocolException("配对信息缺少 expiresAt")
    if (expiresAt <= now) throw ProtocolException("配对码已过期，请在桌面重新生成")
    if (expiresAt > now + PAIRING_TTL_MS + PAIRING_TTL_SKEW_MS) throw ProtocolException("配对码有效期异常")
    val name = obj.stringOrNull("name") ?: throw ProtocolException("配对信息缺少桌面名称")
    if (name.isBlank() || name.length > 64) throw ProtocolException("桌面名称长度必须为 1..64")
    return PairingOffer(v, relay, room, desktopKey, pairSecret, expiresAt, name, proto)
}

fun encodePairingUrl(offer: PairingOffer): String {
    val obj = buildJsonObject {
        put("v", offer.v)
        put("relay", offer.relay)
        put("room", offer.room)
        put("desktopKey", Base64Codec.encodeStandard(offer.desktopKey))
        put("pairSecret", offer.pairSecret)
        put("expiresAt", offer.expiresAt)
        put("name", offer.name)
        put("proto", offer.proto)
    }
    return "ompbuddy://pair?code=" + Base64Codec.encodeUrl(obj.toString().encodeToByteArray())
}

fun decodePairingCode(code: String, now: Long = platformNowMillis()): PairingOffer {
    if (code.isEmpty() || !code.all { it.isLetterOrDigit() || it == '-' || it == '_' }) {
        throw ProtocolException("配对码格式无效")
    }
    val bytes = try {
        Base64Codec.decodeUrlStrict(code)
    } catch (_: IllegalArgumentException) {
        throw ProtocolException("配对码不是合法的 base64url")
    }
    val text = try {
        bytes.decodeToString(throwOnInvalidSequence = true)
    } catch (_: Exception) {
        throw ProtocolException("配对码不是合法的 UTF-8")
    }
    val obj = try {
        RemoteJson.parseToJsonElement(text) as? JsonObject
    } catch (_: Exception) {
        null
    } ?: throw ProtocolException("配对码内容不是合法的 JSON")
    return parsePairingOffer(obj, now)
}

fun parsePairingInput(input: String, now: Long = platformNowMillis()): PairingOffer {
    val trimmed = input.trim()
    if (trimmed.isEmpty()) throw ProtocolException("请输入配对链接或配对码")
    val scheme = "ompbuddy://pair"
    if (trimmed.startsWith(scheme, ignoreCase = true)) {
        val rest = trimmed.substring(scheme.length)
        val code: String? = when {
            rest.startsWith("?") -> {
                val query = rest.substring(1)
                query.split('&').firstNotNullOfOrNull { part ->
                    if (part.startsWith("code=")) part.substring(5) else null
                }
            }
            rest.startsWith("#") -> {
                val frag = rest.substring(1)
                if (frag.startsWith("code=")) frag.substring(5) else frag
            }
            else -> null
        }
        if (code.isNullOrEmpty()) throw ProtocolException("配对链接缺少 code 参数")
        return decodePairingCode(code, now)
    }
    if (trimmed.contains("://") || trimmed.any { it.isWhitespace() }) {
        throw ProtocolException("无法识别的配对链接，请粘贴 ompbuddy://pair?code=... 或配对码")
    }
    return decodePairingCode(trimmed, now)
}

// ---------------------------------------------------------------------------
// Envelopes
// ---------------------------------------------------------------------------

fun requestEnvelope(id: String, method: String, params: JsonObject = buildJsonObject { }): JsonObject =
    buildJsonObject {
        put("v", REMOTE_PROTO)
        put("kind", "req")
        put("id", id)
        put("method", method)
        put("params", params)
    }

fun resultEnvelope(id: String, result: JsonObject): JsonObject = buildJsonObject {
    put("v", REMOTE_PROTO)
    put("kind", "res")
    put("id", id)
    put("result", result)
}

fun errorEnvelope(id: String, code: String, message: String): JsonObject = buildJsonObject {
    put("v", REMOTE_PROTO)
    put("kind", "res")
    put("id", id)
    put("error", buildJsonObject {
        put("code", code)
        put("message", message)
    })
}

fun eventEnvelope(event: String, data: JsonObject, seq: Long? = null): JsonObject = buildJsonObject {
    put("v", REMOTE_PROTO)
    put("kind", "evt")
    put("event", event)
    if (seq != null) put("seq", seq)
    put("data", data)
}

fun chunkEnvelope(chunkId: String, index: Int, count: Int, dataBase64: String): JsonObject = buildJsonObject {
    put("v", REMOTE_PROTO)
    put("kind", "chunk")
    put("chunkId", chunkId)
    put("index", index)
    put("count", count)
    put("data", dataBase64)
}

fun parseEnvelopeText(text: String): JsonObject {
    val obj = try {
        RemoteJson.parseToJsonElement(text) as? JsonObject
    } catch (_: Exception) {
        null
    } ?: throw ProtocolException("信封不是合法的 JSON 对象")
    val v = obj.intOrNull("v")
    if (v != REMOTE_PROTO) throw ProtocolException("信封版本不支持")
    val kind = obj.stringOrNull("kind") ?: throw ProtocolException("信封缺少 kind")
    if (kind !in setOf("req", "res", "evt", "chunk")) throw ProtocolException("未知信封类型: $kind")
    return obj
}

// ---------------------------------------------------------------------------
// Chunking
// ---------------------------------------------------------------------------

fun encodeApplicationMessage(obj: JsonObject, chunkId: String = "ch-" + randomToken(9)): List<ByteArray> {
    val bytes = obj.toString().encodeToByteArray()
    if (bytes.size <= CHUNK_THRESHOLD) return listOf(bytes)
    if (bytes.size > MAX_CHUNK_TOTAL) throw ProtocolException("消息过大")
    val count = (bytes.size + CHUNK_SIZE - 1) / CHUNK_SIZE
    if (count > MAX_CHUNK_COUNT) throw ProtocolException("消息过大")
    val out = ArrayList<ByteArray>(count)
    for (index in 0 until count) {
        val start = index * CHUNK_SIZE
        val end = minOf(bytes.size, start + CHUNK_SIZE)
        val part = bytes.copyOfRange(start, end)
        val encoded = chunkEnvelope(chunkId, index, count, Base64Codec.encodeStandard(part)).toString().encodeToByteArray()
        if (encoded.size >= 64 * 1024) throw ProtocolException("分块信封超过 64 KiB")
        out.add(encoded)
    }
    return out
}

class ChunkAssembler {
    private class Partial(val count: Int) {
        val parts = arrayOfNulls<ByteArray>(count)
        var received = 0
        var totalBytes = 0
    }

    private val pending = mutableMapOf<String, Partial>()

    fun push(chunk: JsonObject): ByteArray? {
        val chunkId = chunk.stringOrNull("chunkId") ?: throw ProtocolException("分块缺少 chunkId")
        val index = chunk.intOrNull("index") ?: throw ProtocolException("分块缺少 index")
        val count = chunk.intOrNull("count") ?: throw ProtocolException("分块缺少 count")
        val data = chunk.stringOrNull("data") ?: throw ProtocolException("分块缺少 data")
        if (count !in 1..MAX_CHUNK_COUNT) throw ProtocolException("分块数量超限")
        if (index !in 0 until count) throw ProtocolException("分块序号非法")
        val bytes = try {
            Base64Codec.decodeStandardStrict(data)
        } catch (_: IllegalArgumentException) {
            throw ProtocolException("分块数据不是合法的 base64")
        }
        if (bytes.size > 64 * 1024) throw ProtocolException("分块过大")
        val partial = pending[chunkId] ?: run {
            if (pending.size >= MAX_PENDING_CHUNKS) throw ProtocolException("待重组分块过多")
            Partial(count).also { pending[chunkId] = it }
        }
        if (partial.count != count) {
            pending.remove(chunkId)
            throw ProtocolException("分块数量不一致")
        }
        if (partial.parts[index] != null) {
            pending.remove(chunkId)
            throw ProtocolException("分块重复")
        }
        partial.totalBytes += bytes.size
        if (partial.totalBytes > MAX_CHUNK_TOTAL) {
            pending.remove(chunkId)
            throw ProtocolException("分块总大小超限")
        }
        partial.parts[index] = bytes
        partial.received++
        if (partial.received < partial.count) return null
        pending.remove(chunkId)
        val out = ByteArray(partial.totalBytes)
        var offset = 0
        for (part in partial.parts) {
            val p = part ?: throw ProtocolException("分块缺失")
            p.copyInto(out, offset)
            offset += p.size
        }
        return out
    }

    fun reset() = pending.clear()
}

// ---------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------

data class Workspace(val id: String, val name: String)

data class RemoteSession(
    val id: String,
    val workspaceId: String,
    val title: String = "",
    val status: String = "completed",
    val mode: String = "chat",
    val updatedAt: Long = 0L,
    val running: Boolean = status in setOf("working", "planning", "pending")
)

data class UiMessage(
    val key: String,
    val role: String,
    val content: List<JsonObject>,
    val timestamp: Long? = null,
    val provider: String? = null,
    val model: String? = null,
    val stopReason: String? = null,
    val errorMessage: String? = null,
    val toolCallId: String? = null,
    val toolName: String? = null,
    val isError: Boolean? = null,
    val streaming: Boolean = false
)

data class QueueState(
    val steering: List<String> = emptyList(),
    val followUp: List<String> = emptyList()
)

data class OptionDetail(val description: String? = null, val label: String? = null)

data class AskOption(val label: String, val description: String? = null, val preview: String? = null)

data class AskQuestion(
    val id: String,
    val question: String,
    val header: String? = null,
    val options: List<AskOption> = emptyList(),
    val multi: Boolean = false,
    val recommended: Int? = null
)

data class UiRequest(
    val id: String,
    val method: String,
    val title: String? = null,
    val message: String? = null,
    val options: List<String> = emptyList(),
    val optionDetails: List<OptionDetail> = emptyList(),
    val initialIndex: Int? = null,
    val selectionMarker: String? = null,
    val checkedIndices: List<Int> = emptyList(),
    val markableCount: Int? = null,
    val approval: Boolean = false,
    val toolCallId: String? = null,
    val parentToolCallId: String? = null,
    val planFilePath: String? = null,
    val timeout: Long? = null,
    val placeholder: String? = null,
    val secret: Boolean = false,
    val prefill: String? = null,
    val notifyType: String? = null,
    val questions: List<AskQuestion> = emptyList(),
    val html: String? = null
)

data class Snapshot(
    val session: RemoteSession,
    val running: Boolean,
    val model: String?,
    val messages: List<UiMessage>,
    val hasMore: Boolean,
    val nextBefore: Int?,
    val pendingUi: List<UiRequest>,
    val queue: QueueState,
    val lastSeq: Long
)

fun parseWorkspace(obj: JsonObject): Workspace? {
    val id = obj.stringOrNull("id") ?: return null
    return Workspace(id, obj.stringOrNull("name") ?: id)
}

fun parseRemoteSession(obj: JsonObject): RemoteSession? {
    val id = obj.stringOrNull("id") ?: return null
    val workspaceId = obj.stringOrNull("workspaceId") ?: return null
    val status = obj.stringOrNull("status") ?: "completed"
    val mode = obj.stringOrNull("mode") ?: "chat"
    val running = obj.boolOrNull("running") ?: (status in setOf("working", "planning", "pending"))
    return RemoteSession(
        id = id,
        workspaceId = workspaceId,
        title = obj.stringOrNull("title") ?: "",
        status = status,
        mode = mode,
        updatedAt = obj.longOrNull("updatedAt") ?: 0L,
        running = running
    )
}

fun parseUiMessage(obj: JsonObject): UiMessage? {
    val role = obj.stringOrNull("role") ?: return null
    val content: List<JsonObject> = when (val raw = obj["content"]) {
        is JsonArray -> raw.objects()
        is JsonPrimitive -> if (raw.isString) listOf(buildJsonObject {
            put("type", "text")
            put("text", raw.content)
        }) else emptyList()
        else -> emptyList()
    }
    return UiMessage(
        key = obj.stringOrNull("key") ?: "",
        role = role,
        content = content,
        timestamp = obj.longOrNull("timestamp"),
        provider = obj.stringOrNull("provider"),
        model = obj.stringOrNull("model"),
        stopReason = obj.stringOrNull("stopReason"),
        errorMessage = obj.stringOrNull("errorMessage"),
        toolCallId = obj.stringOrNull("toolCallId"),
        toolName = obj.stringOrNull("toolName"),
        isError = obj.boolOrNull("isError"),
        streaming = obj.boolOrNull("streaming") ?: false
    )
}

fun parseQueueState(obj: JsonObject?): QueueState {
    if (obj == null) return QueueState()
    return QueueState(
        steering = obj.arrayOrNull("steering")?.strings() ?: emptyList(),
        followUp = obj.arrayOrNull("followUp")?.strings() ?: emptyList()
    )
}

fun parseUiRequest(obj: JsonObject): UiRequest? {
    val id = obj.stringOrNull("id") ?: return null
    val method = obj.stringOrNull("method") ?: return null
    val options = obj.arrayOrNull("options")?.strings() ?: emptyList()
    val optionDetails = obj.arrayOrNull("optionDetails")?.objects()?.map {
        OptionDetail(description = it.stringOrNull("description"), label = it.stringOrNull("label"))
    } ?: emptyList()
    val checkedIndices = obj.arrayOrNull("checkedIndices")?.mapNotNull {
        (it as? JsonPrimitive)?.takeIf { p -> !p.isString }?.intOrNull
    } ?: emptyList()
    val questions = obj.arrayOrNull("questions")?.objects()?.mapNotNull { q ->
        val qid = q.stringOrNull("id") ?: return@mapNotNull null
        val question = q.stringOrNull("question") ?: return@mapNotNull null
        val qOptions = q.arrayOrNull("options")?.objects()?.mapNotNull { o ->
            val label = o.stringOrNull("label") ?: return@mapNotNull null
            AskOption(
                label = label,
                description = o.stringOrNull("description"),
                preview = o.stringOrNull("preview")?.takeIf { it.isNotEmpty() }
            )
        } ?: emptyList()
        AskQuestion(
            id = qid,
            question = question,
            header = q.stringOrNull("header"),
            options = qOptions,
            multi = q.boolOrNull("multi") ?: false,
            recommended = q.intOrNull("recommended")
        )
    } ?: emptyList()
    return UiRequest(
        id = id,
        method = method,
        title = obj.stringOrNull("title"),
        message = obj.stringOrNull("message"),
        options = options,
        optionDetails = optionDetails,
        initialIndex = obj.intOrNull("initialIndex"),
        selectionMarker = obj.stringOrNull("selectionMarker"),
        checkedIndices = checkedIndices,
        markableCount = obj.intOrNull("markableCount"),
        approval = obj.boolOrNull("approval") ?: false,
        toolCallId = obj.stringOrNull("toolCallId"),
        parentToolCallId = obj.stringOrNull("parentToolCallId"),
        planFilePath = obj.stringOrNull("planFilePath"),
        timeout = obj.longOrNull("timeout"),
        placeholder = obj.stringOrNull("placeholder"),
        secret = obj.boolOrNull("secret") ?: false,
        prefill = obj.stringOrNull("prefill"),
        notifyType = obj.stringOrNull("notifyType"),
        questions = questions,
        html = obj.stringOrNull("html")
    )
}

fun parseSnapshot(obj: JsonObject): Snapshot {
    val sessionObj = obj.objOrNull("session") ?: throw ProtocolException("快照缺少 session")
    val session = parseRemoteSession(sessionObj) ?: throw ProtocolException("快照 session 无效")
    val messages = obj.arrayOrNull("messages")?.objects()?.mapNotNull { parseUiMessage(it) } ?: emptyList()
    val pendingUi = obj.arrayOrNull("pendingUi")?.objects()?.mapNotNull { parseUiRequest(it) } ?: emptyList()
    return Snapshot(
        session = session,
        running = obj.boolOrNull("running") ?: false,
        model = obj.stringOrNull("model"),
        messages = messages,
        hasMore = obj.boolOrNull("hasMore") ?: false,
        nextBefore = obj.intOrNull("nextBefore"),
        pendingUi = pendingUi,
        queue = parseQueueState(obj.objOrNull("queue")),
        lastSeq = obj.longOrNull("lastSeq") ?: 0L
    )
}

fun textOf(message: UiMessage): String = message.content
    .filter { it.stringOrNull("type") == "text" }
    .mapNotNull { it.stringOrNull("text") }
    .joinToString("")

fun thinkingOf(message: UiMessage): String = message.content
    .filter { it.stringOrNull("type") == "thinking" }
    .mapNotNull { it.stringOrNull("thinking") }
    .joinToString("\n\n")

fun toolCalls(message: UiMessage): List<JsonObject> =
    message.content.filter { it.stringOrNull("type") == "toolCall" }

fun toolResults(message: UiMessage): List<JsonObject> =
    message.content.filter { it.stringOrNull("type") == "toolResult" }

fun titleOf(title: String?): String = title?.takeIf { it.isNotBlank() } ?: "未命名会话"

fun titleOf(session: RemoteSession): String = titleOf(session.title)

fun handshakePayload(deviceName: String, pairSecret: String?): ByteArray {
    val obj = buildJsonObject {
        put("deviceName", deviceName)
        if (pairSecret != null) put("pairSecret", pairSecret)
        put("proto", REMOTE_PROTO)
    }
    return obj.toString().encodeToByteArray()
}
