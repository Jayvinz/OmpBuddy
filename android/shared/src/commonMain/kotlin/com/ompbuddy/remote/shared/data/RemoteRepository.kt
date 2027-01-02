package com.ompbuddy.remote.shared.data

import com.ompbuddy.remote.shared.crypto.generateKeyPair
import com.ompbuddy.remote.shared.crypto.keyPairFromPrivate
import com.ompbuddy.remote.shared.net.ClientState
import com.ompbuddy.remote.shared.net.RemoteClient
import com.ompbuddy.remote.shared.net.RemoteEvent
import com.ompbuddy.remote.shared.net.RemoteException
import com.ompbuddy.remote.shared.net.WsTransport
import com.ompbuddy.remote.shared.net.defaultWsTransport
import com.ompbuddy.remote.shared.platform.platformNowMillis
import com.ompbuddy.remote.shared.protocol.Base64Codec
import com.ompbuddy.remote.shared.protocol.ERR_NOT_FOUND
import com.ompbuddy.remote.shared.protocol.PairingOffer
import com.ompbuddy.remote.shared.protocol.ProtocolException
import com.ompbuddy.remote.shared.protocol.QueueState
import com.ompbuddy.remote.shared.protocol.RemoteSession
import com.ompbuddy.remote.shared.protocol.Snapshot
import com.ompbuddy.remote.shared.protocol.UiMessage
import com.ompbuddy.remote.shared.protocol.UiRequest
import com.ompbuddy.remote.shared.protocol.Workspace
import com.ompbuddy.remote.shared.protocol.arrayOrNull
import com.ompbuddy.remote.shared.protocol.boolOrNull
import com.ompbuddy.remote.shared.protocol.deviceIdFor
import com.ompbuddy.remote.shared.protocol.intOrNull
import com.ompbuddy.remote.shared.protocol.longOrNull
import com.ompbuddy.remote.shared.protocol.objOrNull
import com.ompbuddy.remote.shared.protocol.objects
import com.ompbuddy.remote.shared.protocol.parsePairingInput
import com.ompbuddy.remote.shared.protocol.parseRemoteSession
import com.ompbuddy.remote.shared.protocol.parseSnapshot
import com.ompbuddy.remote.shared.protocol.parseUiMessage
import com.ompbuddy.remote.shared.protocol.parseUiRequest
import com.ompbuddy.remote.shared.protocol.parseWorkspace
import com.ompbuddy.remote.shared.protocol.stringOrNull
import com.ompbuddy.remote.shared.protocol.strings
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put

sealed interface ConnectionState {
    data object Unpaired : ConnectionState
    data object Disconnected : ConnectionState
    data object Connecting : ConnectionState
    data object Handshaking : ConnectionState
    data object Connected : ConnectionState
    data class Error(val message: String) : ConnectionState
}

data class PendingUi(
    val workspaceId: String,
    val sessionId: String,
    val request: UiRequest
)

data class ToolState(
    val toolCallId: String,
    val toolName: String,
    val phase: String,
    val args: JsonObject? = null,
    val partialResult: String? = null,
    val result: String? = null,
    val isError: Boolean = false
)

data class SessionUiState(
    val snapshot: Snapshot? = null,
    val messages: List<UiMessage> = emptyList(),
    val running: Boolean = false,
    val queue: QueueState = QueueState(),
    val lastSeq: Long = 0L,
    val loading: Boolean = false,
    val loadingOlder: Boolean = false,
    val hasMore: Boolean = false,
    val nextBefore: Int? = null,
    val title: String = "",
    val toolStates: Map<String, ToolState> = emptyMap()
)

data class RepositoryState(
    val pairing: StoredPairing? = null,
    val connectionState: ConnectionState = ConnectionState.Unpaired,
    val desktopName: String = "",
    val workspaces: List<Workspace> = emptyList(),
    val sessions: List<RemoteSession> = emptyList(),
    val currentSession: SessionUiState? = null,
    val pendingUi: List<PendingUi> = emptyList(),
    val pairingBusy: Boolean = false,
    val errorMessage: String? = null,
    val notice: String? = null,
    val refreshing: Boolean = false
)

class RemoteRepository(
    private val storage: SecureStorage,
    private val scope: CoroutineScope,
    private val transport: WsTransport = defaultWsTransport(),
    private val now: () -> Long = { platformNowMillis() },
    private val clientHandshakeTimeoutMs: Long = 15_000L,
    private val reconnectBaseMs: Long = 1_000L,
    private val reconnectMaxMs: Long = 30_000L
) {
    private data class PendingPairing(
        val offer: PairingOffer,
        val stored: StoredPairing,
        val privateKey: ByteArray
    )

    private val _state = MutableStateFlow(RepositoryState())
    val state: StateFlow<RepositoryState> = _state

    private var client: RemoteClient? = null
    private var clientJob: Job? = null
    private var pendingPairing: PendingPairing? = null
    private var privateKey: ByteArray? = null
    private var debounceJob: Job? = null
    private val pendingEvents = mutableListOf<RemoteEvent>()

    init {
        val stored = storage.loadPairing()
        if (stored != null) {
            val key = storage.loadStaticPrivateKey()
            val desktopKeyOk = key != null && key.size == 32 && runCatching {
                Base64Codec.decodeStandardStrict(stored.desktopKey).size == 32
            }.getOrDefault(false)
            if (desktopKeyOk) {
                privateKey = key
                _state.value = RepositoryState(
                    pairing = stored,
                    desktopName = stored.desktopName,
                    connectionState = ConnectionState.Disconnected
                )
                startClient(stored, key!!, pairSecret = null)
            } else {
                storage.clearPairing()
            }
        }
    }

    // -----------------------------------------------------------------------
    // Pairing / connection lifecycle
    // -----------------------------------------------------------------------

    fun pairFromInput(input: String) {
        if (_state.value.pairing != null) {
            _state.update { it.copy(errorMessage = "已配对，请先解除配对") }
            return
        }
        val offer = try {
            parsePairingInput(input, now())
        } catch (e: ProtocolException) {
            _state.update { it.copy(errorMessage = e.message ?: "配对码无效") }
            return
        } catch (_: Exception) {
            _state.update { it.copy(errorMessage = "配对码无效") }
            return
        }
        val keys = generateKeyPair()
        val stored = StoredPairing(
            relay = offer.relay,
            room = offer.room,
            desktopKey = Base64Codec.encodeStandard(offer.desktopKey),
            deviceName = "Android",
            desktopName = offer.name,
            deviceId = deviceIdFor(keys.publicKey)
        )
        pendingPairing = PendingPairing(offer, stored, keys.privateKey)
        _state.update {
            it.copy(
                pairingBusy = true,
                errorMessage = null,
                desktopName = offer.name
            )
        }
        startClient(stored, keys.privateKey, pairSecret = offer.pairSecret)
    }

    fun connect() {
        val current = _state.value
        if (current.pairing == null) return
        if (client == null) {
            val key = privateKey ?: storage.loadStaticPrivateKey()
            if (key == null || key.size != 32) {
                storage.clearPairing()
                _state.value = RepositoryState(connectionState = ConnectionState.Unpaired, errorMessage = "请重新配对")
                return
            }
            privateKey = key
            startClient(current.pairing, key, pairSecret = null)
        } else {
            _state.update { it.copy(connectionState = ConnectionState.Connecting) }
            client?.start()
        }
    }

    fun disconnect() {
        client?.stop()
        if (_state.value.pairing != null) {
            _state.update { it.copy(connectionState = ConnectionState.Disconnected) }
        }
    }

    fun unpair() {
        stopClient()
        pendingPairing = null
        privateKey = null
        debounceJob?.cancel()
        pendingEvents.clear()
        storage.clearPairing()
        _state.value = RepositoryState(connectionState = ConnectionState.Unpaired)
    }

    private fun startClient(pairing: StoredPairing, key: ByteArray, pairSecret: String?) {
        stopClient()
        val desktopKey = runCatching { Base64Codec.decodeStandardStrict(pairing.desktopKey) }.getOrNull() ?: return
        val c = RemoteClient(
            transport = transport,
            relay = pairing.relay,
            room = pairing.room,
            desktopKey = desktopKey,
            staticKeys = keyPairFromPrivate(key),
            deviceName = pairing.deviceName,
            pairSecret = pairSecret,
            scope = scope,
            handshakeTimeoutMs = clientHandshakeTimeoutMs,
            reconnectBaseMs = reconnectBaseMs,
            reconnectMaxMs = reconnectMaxMs
        )
        client = c
        clientJob = scope.launch {
            launch {
                c.state.collect { onClientState(it) }
            }
            launch {
                c.fatalError.collect { fatal ->
                    if (fatal != null) onFatalError(fatal)
                }
            }
            launch {
                c.events.collect { onRemoteEvent(it) }
            }
            // Start only after the collectors are launched so early events (e.g. server.ready)
            // are not dropped by the replay=0 SharedFlow.
            c.start()
        }
    }

    private fun stopClient() {
        clientJob?.cancel()
        clientJob = null
        val c = client
        client = null
        if (c != null) c.stop()
    }

    private fun onClientState(clientState: ClientState) {
        val current = _state.value
        if (current.pairing == null && pendingPairing == null) return
        if (clientState == ClientState.DISCONNECTED && current.connectionState is ConnectionState.Error) return
        val mapped = when (clientState) {
            ClientState.CONNECTING, ClientState.WS_OPEN -> ConnectionState.Connecting
            ClientState.HANDSHAKING -> ConnectionState.Handshaking
            ClientState.READY -> if (current.connectionState is ConnectionState.Connected) ConnectionState.Connected else ConnectionState.Handshaking
            ClientState.DISCONNECTED -> if (current.pairing == null) ConnectionState.Unpaired else ConnectionState.Disconnected
        }
        _state.update { it.copy(connectionState = mapped) }
    }

    private fun onFatalError(message: String) {
        val pending = pendingPairing
        if (pending != null) {
            pendingPairing = null
            _state.update {
                it.copy(
                    pairingBusy = false,
                    errorMessage = message,
                    connectionState = ConnectionState.Unpaired
                )
            }
        } else {
            _state.update { it.copy(connectionState = ConnectionState.Error(message)) }
        }
        stopClient()
    }

    // -----------------------------------------------------------------------
    // Public UI actions
    // -----------------------------------------------------------------------

    fun clearError() = _state.update { it.copy(errorMessage = null) }

    fun clearNotice() = _state.update { it.copy(notice = null) }

    fun closeSession() {
        pendingEvents.clear()
        _state.update { it.copy(currentSession = null) }
    }

    fun refreshSessions() {
        scope.launch { refreshSessionsInternal() }
    }

    private suspend fun refreshSessionsInternal() {
        val c = client ?: return
        if (c.state.value != ClientState.READY) return
        _state.update { it.copy(refreshing = true) }
        try {
            val result = c.request("sessions.list", buildJsonObject { })
            val sessions = result.arrayOrNull("sessions")?.objects()?.mapNotNull { parseRemoteSession(it) } ?: emptyList()
            _state.update { state ->
                val cur = state.currentSession
                val updatedCurrent = if (cur?.snapshot != null) {
                    val snap = cur.snapshot
                    val matching = sessions.find { it.id == snap.session.id && it.workspaceId == snap.session.workspaceId }
                    if (matching != null) {
                        val merged = matching.copy(title = matching.title.ifBlank { snap.session.title })
                        cur.copy(snapshot = snap.copy(session = merged), title = merged.title.ifBlank { cur.title })
                    } else cur
                } else cur
                state.copy(sessions = sessions, currentSession = updatedCurrent)
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Session list refresh failures are non-fatal; next event/reconnect retries.
        } finally {
            _state.update { it.copy(refreshing = false) }
        }
    }

    suspend fun openSession(session: RemoteSession) {
        openSessionInternal(session, fallbackToList = false)
    }

    suspend fun reloadCurrentSession() {
        val snap = _state.value.currentSession?.snapshot ?: return
        openSessionInternal(snap.session, fallbackToList = false)
    }

    private suspend fun openSessionInternal(session: RemoteSession, fallbackToList: Boolean) {
        if (session.mode == "cli") {
            _state.update { it.copy(notice = "CLI（不支持远程）") }
            return
        }
        val c = client
        if (c == null || c.state.value != ClientState.READY) {
            _state.update { it.copy(notice = "未连接到桌面") }
            return
        }
        val previous = _state.value.currentSession
        pendingEvents.clear()
        _state.update { it.copy(currentSession = SessionUiState(loading = true, title = session.title)) }
        try {
            val result = c.request("session.open", buildJsonObject {
                put("sessionId", session.id)
                put("workspaceId", session.workspaceId)
            })
            applySnapshot(parseSnapshot(result))
        } catch (e: CancellationException) {
            throw e
        } catch (e: RemoteException) {
            _state.update {
                it.copy(
                    currentSession = if (fallbackToList) null else previous,
                    notice = e.message ?: "打开会话失败"
                )
            }
        } catch (_: Exception) {
            _state.update {
                it.copy(
                    currentSession = if (fallbackToList) null else previous,
                    notice = "打开会话失败"
                )
            }
        }
    }

    suspend fun newSession(workspaceId: String, title: String? = null) {
        val c = client
        if (c == null || c.state.value != ClientState.READY) {
            _state.update { it.copy(notice = "未连接到桌面") }
            return
        }
        val previous = _state.value.currentSession
        pendingEvents.clear()
        _state.update { it.copy(currentSession = SessionUiState(loading = true, title = title ?: "")) }
        try {
            val params = buildJsonObject {
                put("workspaceId", workspaceId)
                if (!title.isNullOrBlank()) put("title", title.trim())
            }
            val result = c.request("session.new", params, 90_000L)
            applySnapshot(parseSnapshot(result))
            refreshSessionsInternal()
        } catch (e: CancellationException) {
            throw e
        } catch (e: RemoteException) {
            _state.update { it.copy(currentSession = previous, notice = e.message ?: "新建会话失败") }
        } catch (_: Exception) {
            _state.update { it.copy(currentSession = previous, notice = "新建会话失败") }
        }
    }

    fun loadOlder() {
        scope.launch { loadOlderInternal() }
    }

    private suspend fun loadOlderInternal() {
        val cur = _state.value.currentSession ?: return
        val snap = cur.snapshot ?: return
        if (!cur.hasMore || cur.loadingOlder || cur.nextBefore == null) return
        val c = client ?: return
        if (c.state.value != ClientState.READY) return
        _state.update { it.copy(currentSession = cur.copy(loadingOlder = true)) }
        try {
            val result = c.request("session.history", buildJsonObject {
                put("sessionId", snap.session.id)
                put("workspaceId", snap.session.workspaceId)
                put("beforeIndex", cur.nextBefore)
                put("limit", 30)
            })
            val older = result.arrayOrNull("messages")?.objects()?.mapNotNull { parseUiMessage(it) } ?: emptyList()
            val nextBefore = result.intOrNull("nextBefore")
            _state.update { state ->
                val current = state.currentSession ?: return@update state
                if (current.snapshot?.session?.id != snap.session.id) return@update state
                val existingKeys = current.messages.map { it.key }.toSet()
                val merged = older.filter { it.key.isEmpty() || it.key !in existingKeys } + current.messages
                state.copy(
                    currentSession = current.copy(
                        messages = merged,
                        loadingOlder = false,
                        hasMore = nextBefore != null,
                        nextBefore = nextBefore
                    )
                )
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: RemoteException) {
            _state.update {
                it.copy(
                    currentSession = it.currentSession?.copy(loadingOlder = false),
                    notice = e.message ?: "加载历史失败"
                )
            }
        } catch (_: Exception) {
            _state.update {
                it.copy(
                    currentSession = it.currentSession?.copy(loadingOlder = false),
                    notice = "加载历史失败"
                )
            }
        }
    }

    suspend fun send(text: String, mode: String? = null): Boolean {
        val cur = _state.value.currentSession ?: return false
        val snap = cur.snapshot ?: return false
        val c = client ?: return false
        if (c.state.value != ClientState.READY) {
            _state.update { it.copy(notice = "未连接到桌面") }
            return false
        }
        val trimmed = text.trim()
        if (trimmed.isEmpty()) return false
        if (trimmed.length > 20000) {
            _state.update { it.copy(notice = "消息过长（最多 20000 字符）") }
            return false
        }
        val actualMode = mode ?: if (cur.running) "followUp" else "prompt"
        if (actualMode !in setOf("prompt", "followUp", "steer")) {
            _state.update { it.copy(notice = "不支持的发送模式") }
            return false
        }
        return try {
            c.request("session.send", buildJsonObject {
                put("sessionId", snap.session.id)
                put("workspaceId", snap.session.workspaceId)
                put("text", trimmed)
                put("mode", actualMode)
            }, 90_000L)
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: RemoteException) {
            _state.update { it.copy(notice = e.message ?: "发送失败") }
            false
        } catch (_: Exception) {
            _state.update { it.copy(notice = "发送失败") }
            false
        }
    }

    suspend fun abort(): Boolean {
        val cur = _state.value.currentSession ?: return false
        val snap = cur.snapshot ?: return false
        val c = client ?: return false
        if (c.state.value != ClientState.READY) {
            _state.update { it.copy(notice = "未连接到桌面") }
            return false
        }
        return try {
            c.request("session.abort", buildJsonObject {
                put("sessionId", snap.session.id)
                put("workspaceId", snap.session.workspaceId)
            })
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: RemoteException) {
            _state.update { it.copy(notice = e.message ?: "停止失败") }
            false
        } catch (_: Exception) {
            _state.update { it.copy(notice = "停止失败") }
            false
        }
    }

    suspend fun respondUi(pending: PendingUi, response: JsonObject): Boolean {
        val c = client ?: return false
        if (c.state.value != ClientState.READY) {
            _state.update { it.copy(notice = "未连接到桌面") }
            return false
        }
        return try {
            c.request("ui.respond", buildJsonObject {
                if (pending.sessionId.isNotBlank()) put("sessionId", pending.sessionId)
                put("workspaceId", pending.workspaceId)
                put("requestId", pending.request.id)
                put("response", response)
            })
            removePending(pending.request.id)
            true
        } catch (e: CancellationException) {
            throw e
        } catch (e: RemoteException) {
            if (e.code == ERR_NOT_FOUND) removePending(pending.request.id)
            _state.update { it.copy(notice = e.message ?: "提交失败") }
            false
        } catch (_: Exception) {
            _state.update { it.copy(notice = "提交失败") }
            false
        }
    }

    // -----------------------------------------------------------------------
    // Incoming events
    // -----------------------------------------------------------------------

    private suspend fun onRemoteEvent(event: RemoteEvent) {
        if (event.seq != null && _state.value.currentSession?.loading == true) {
            if (pendingEvents.size >= 1000) pendingEvents.removeAt(0)
            pendingEvents.add(event)
            return
        }
        when (event.event) {
            "server.ready" -> handleServerReady(event.data)
            "sessions.changed" -> scheduleSessionsRefresh()
            "session.changed" -> handleSessionChanged(event.data)
            else -> applySessionEvent(event.event, event.seq, event.data)
        }
    }

    private suspend fun handleServerReady(data: JsonObject) {
        val desktopName = data.stringOrNull("desktopName")?.takeIf { it.isNotBlank() } ?: _state.value.desktopName
        val workspaces = data.arrayOrNull("workspaces")?.objects()?.mapNotNull { parseWorkspace(it) } ?: emptyList()
        val pending = pendingPairing
        if (pending != null) {
            if (!storage.savePairing(pending.stored, pending.privateKey)) {
                pendingPairing = null
                stopClient()
                _state.update {
                    it.copy(
                        pairingBusy = false,
                        connectionState = ConnectionState.Unpaired,
                        errorMessage = "安全存储不可用，无法保存配对信息"
                    )
                }
                return
            }
            pendingPairing = null
            privateKey = pending.privateKey
            _state.update {
                it.copy(
                    pairing = pending.stored,
                    pairingBusy = false,
                    errorMessage = null,
                    desktopName = desktopName.ifBlank { pending.offer.name },
                    workspaces = workspaces,
                    connectionState = ConnectionState.Connected
                )
            }
        } else {
            _state.update {
                it.copy(
                    desktopName = desktopName.ifBlank { it.desktopName },
                    workspaces = workspaces,
                    connectionState = ConnectionState.Connected
                )
            }
        }
        scope.launch {
            refreshSessionsInternal()
            resumeOrOpenCurrent()
        }
    }

    private suspend fun resumeOrOpenCurrent() {
        val cur = _state.value.currentSession ?: return
        val snap = cur.snapshot ?: return
        val c = client ?: return
        if (c.state.value != ClientState.READY) return
        val workspaceId = snap.session.workspaceId
        val sessionId = snap.session.id
        try {
            val result = c.request("session.resume", buildJsonObject {
                put("sessionId", sessionId)
                put("workspaceId", workspaceId)
                put("lastSeq", cur.lastSeq)
            })
            when (result.stringOrNull("mode")) {
                "events" -> {
                    val events = result.arrayOrNull("events")?.objects() ?: emptyList()
                    val parsed = events.mapNotNull { obj ->
                        val name = obj.stringOrNull("event") ?: return@mapNotNull null
                        RemoteEvent(name, obj.longOrNull("seq"), obj.objOrNull("data") ?: buildJsonObject { })
                    }.sortedBy { it.seq ?: 0L }
                    for (event in parsed) {
                        if ((event.seq ?: 0L) > cur.lastSeq) applySessionEvent(event.event, event.seq, event.data)
                    }
                }
                "snapshot" -> {
                    val snapshotObj = result.objOrNull("snapshot") ?: return
                    applySnapshot(parseSnapshot(snapshotObj))
                }
            }
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
            // Resume failed (e.g. desktop restarted): fall back to a fresh snapshot.
            try {
                val opened = c.request("session.open", buildJsonObject {
                    put("sessionId", sessionId)
                    put("workspaceId", workspaceId)
                })
                applySnapshot(parseSnapshot(opened))
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                _state.update { it.copy(currentSession = null) }
            }
        }
    }

    private fun applySnapshot(snapshot: Snapshot) {
        val session = snapshot.session
        val pendingForSession = snapshot.pendingUi.map { PendingUi(session.workspaceId, session.id, it) }
        val uiState = SessionUiState(
            snapshot = snapshot,
            messages = snapshot.messages,
            running = snapshot.running,
            queue = snapshot.queue,
            lastSeq = snapshot.lastSeq,
            loading = false,
            hasMore = snapshot.hasMore,
            nextBefore = snapshot.nextBefore,
            title = session.title,
            toolStates = emptyMap()
        )
        _state.update { state ->
            val otherPending = state.pendingUi.filterNot {
                it.workspaceId == session.workspaceId && it.sessionId == session.id
            }
            val sessions = state.sessions.map { if (it.id == session.id && it.workspaceId == session.workspaceId) session.copy(title = session.title.ifBlank { it.title }) else it }
            val hasSession = sessions.any { it.id == session.id && it.workspaceId == session.workspaceId }
            state.copy(
                currentSession = uiState,
                pendingUi = otherPending + pendingForSession,
                sessions = if (hasSession) sessions else listOf(session) + sessions
            )
        }
        val buffered = pendingEvents.toList()
        pendingEvents.clear()
        for (event in buffered.sortedBy { it.seq ?: 0L }) {
            if ((event.seq ?: 0L) > snapshot.lastSeq) applySessionEvent(event.event, event.seq, event.data)
        }
    }

    private fun scheduleSessionsRefresh() {
        debounceJob?.cancel()
        debounceJob = scope.launch {
            delay(300)
            refreshSessionsInternal()
        }
    }

    private fun handleSessionChanged(data: JsonObject) {
        val workspaceId = data.stringOrNull("workspaceId") ?: return
        val sessionId = data.stringOrNull("sessionId") ?: return
        val cur = _state.value.currentSession
        val snap = cur?.snapshot
        if (snap != null && snap.session.workspaceId == workspaceId && snap.session.id != sessionId) {
            _state.update { it.copy(notice = "桌面已切换会话") }
            scope.launch {
                val c = client ?: return@launch
                if (c.state.value != ClientState.READY) return@launch
                try {
                    val result = c.request("sessions.list", buildJsonObject { })
                    val sessions = result.arrayOrNull("sessions")?.objects()?.mapNotNull { parseRemoteSession(it) } ?: emptyList()
                    _state.update { it.copy(sessions = sessions) }
                    val target = sessions.find { it.id == sessionId && it.workspaceId == workspaceId }
                    if (target != null && target.mode != "cli") {
                        openSessionInternal(target, fallbackToList = true)
                    } else {
                        _state.update { it.copy(currentSession = null) }
                    }
                } catch (e: CancellationException) {
                    throw e
                } catch (_: Exception) {
                    _state.update { it.copy(currentSession = null) }
                }
            }
        } else {
            scheduleSessionsRefresh()
        }
    }

    private fun applySessionEvent(event: String, seq: Long?, data: JsonObject) {
        when (event) {
            "message" -> handleMessageEvent(seq, data)
            "tool" -> handleToolEvent(seq, data)
            "turn.started" -> {
                val ws = data.stringOrNull("workspaceId") ?: return
                val sid = data.stringOrNull("sessionId") ?: return
                updateSessionInList(sid, ws) { it.copy(running = true) }
                updateCurrentSessionMeta(ws, sid) { it.copy(running = true) }
                updateCurrentEvent(seq, data) { it.copy(running = true) }
            }
            "turn.finished" -> {
                val ws = data.stringOrNull("workspaceId") ?: return
                val sid = data.stringOrNull("sessionId") ?: return
                val status = data.stringOrNull("status") ?: "completed"
                val error = data.stringOrNull("error")
                updateSessionInList(sid, ws) {
                    it.copy(running = false, status = if (status == "failed") "failed" else it.status)
                }
                updateCurrentSessionMeta(ws, sid) { it.copy(running = false) }
                updateCurrentEvent(seq, data) { it.copy(running = false) }
                if (status == "failed") {
                    _state.update { it.copy(notice = error?.let { msg -> "任务失败：$msg" } ?: "任务失败") }
                }
                scheduleSessionsRefresh()
            }
            "session.status" -> {
                val ws = data.stringOrNull("workspaceId") ?: return
                val sid = data.stringOrNull("sessionId") ?: return
                val status = data.stringOrNull("status")
                val running = data.boolOrNull("running") ?: (status in setOf("working", "planning", "pending"))
                updateSessionInList(sid, ws) { it.copy(status = status ?: it.status, running = running) }
                updateCurrentSessionMeta(ws, sid) { it.copy(status = status ?: it.status, running = running) }
                updateCurrentEvent(seq, data) { it.copy(running = running) }
            }
            "session.title" -> {
                val ws = data.stringOrNull("workspaceId") ?: return
                val sid = data.stringOrNull("sessionId") ?: return
                val title = data.stringOrNull("title") ?: ""
                updateSessionInList(sid, ws) { it.copy(title = title) }
                updateCurrentSessionMeta(ws, sid) { it.copy(title = title) }
                updateCurrentEvent(seq, data) { it.copy(title = title) }
            }
            "queue.updated" -> {
                val queue = QueueState(
                    steering = data.arrayOrNull("steering")?.strings() ?: emptyList(),
                    followUp = data.arrayOrNull("followUp")?.strings() ?: emptyList()
                )
                updateCurrentEvent(seq, data) { it.copy(queue = queue) }
            }
            "ui.request" -> {
                val reqObj = data.objOrNull("request") ?: return
                val request = parseUiRequest(reqObj) ?: return
                val curSnap = _state.value.currentSession?.snapshot?.session
                val ws = data.stringOrNull("workspaceId") ?: curSnap?.workspaceId ?: ""
                val sid = data.stringOrNull("sessionId")?.takeIf { it.isNotBlank() } ?: curSnap?.id ?: ""
                addPending(PendingUi(ws, sid, request))
                updateCurrentEvent(seq, data) { it }
            }
            "ui.resolved" -> {
                val requestId = data.stringOrNull("requestId") ?: return
                removePending(requestId)
                updateCurrentEvent(seq, data) { it }
            }
            "notice" -> {
                val message = data.stringOrNull("message")
                if (!message.isNullOrBlank()) {
                    val level = data.stringOrNull("level")
                    if (isCurrentEvent(data) || level == "error") {
                        _state.update { it.copy(notice = message) }
                    }
                }
                updateCurrentEvent(seq, data) { it }
            }
        }
    }

    private fun handleMessageEvent(seq: Long?, data: JsonObject) {
        val messageId = data.stringOrNull("messageId") ?: ""
        val phase = data.stringOrNull("phase") ?: "update"
        val msgObj = data.objOrNull("message") ?: return
        val parsed = parseUiMessage(msgObj) ?: return
        val liveKey = "live:$messageId"
        val message = parsed.copy(
            key = parsed.key.ifBlank { liveKey },
            streaming = if (phase == "end") false else parsed.streaming
        )
        updateCurrentEvent(seq, data) { cur ->
            val index = cur.messages.indexOfFirst {
                it.key == message.key || it.key == liveKey
            }
            val messages = if (index >= 0) {
                cur.messages.toMutableList().also { it[index] = message }
            } else {
                cur.messages + message
            }
            cur.copy(messages = messages)
        }
    }

    private fun handleToolEvent(seq: Long?, data: JsonObject) {
        val toolCallId = data.stringOrNull("toolCallId") ?: return
        val toolName = data.stringOrNull("toolName") ?: ""
        val phase = data.stringOrNull("phase") ?: "update"
        val existing = _state.value.currentSession?.toolStates?.get(toolCallId)
        val updated = ToolState(
            toolCallId = toolCallId,
            toolName = toolName.ifBlank { existing?.toolName ?: "" },
            phase = phase,
            args = data.objOrNull("args") ?: existing?.args,
            partialResult = jsonText(data["partialResult"]) ?: existing?.partialResult,
            result = jsonText(data["result"]) ?: existing?.result,
            isError = data.boolOrNull("isError") ?: existing?.isError ?: false
        )
        updateCurrentEvent(seq, data) { cur ->
            cur.copy(toolStates = cur.toolStates + (toolCallId to updated))
        }
    }

    private fun jsonText(element: JsonElement?): String? = when {
        element == null || element is JsonNull -> null
        else -> (element as? kotlinx.serialization.json.JsonPrimitive)?.takeIf { it.isString }?.content ?: element.toString()
    }

    private fun isCurrentEvent(data: JsonObject): Boolean {
        val cur = _state.value.currentSession ?: return false
        return matchesCurrent(cur, data)
    }

    private fun matchesCurrent(cur: SessionUiState, data: JsonObject): Boolean {
        val snap = cur.snapshot ?: return false
        val ws = data.stringOrNull("workspaceId") ?: snap.session.workspaceId
        val sid = data.stringOrNull("sessionId") ?: snap.session.id
        return snap.session.workspaceId == ws && snap.session.id == sid
    }

    private fun updateCurrentEvent(seq: Long?, data: JsonObject, transform: (SessionUiState) -> SessionUiState) {
        _state.update { state ->
            val cur = state.currentSession ?: return@update state
            if (cur.loading || !matchesCurrent(cur, data)) return@update state
            val next = transform(cur)
            val withSeq = if (seq != null && seq > next.lastSeq) next.copy(lastSeq = seq) else next
            state.copy(currentSession = withSeq)
        }
    }

    private fun updateSessionInList(sessionId: String, workspaceId: String, transform: (RemoteSession) -> RemoteSession) {
        _state.update { state ->
            val sessions = state.sessions.map {
                if (it.id == sessionId && it.workspaceId == workspaceId) transform(it) else it
            }
            state.copy(sessions = sessions)
        }
    }

    private fun updateCurrentSessionMeta(workspaceId: String, sessionId: String, transform: (RemoteSession) -> RemoteSession) {
        _state.update { state ->
            val cur = state.currentSession ?: return@update state
            val snap = cur.snapshot ?: return@update state
            if (snap.session.id != sessionId || snap.session.workspaceId != workspaceId) return@update state
            val updated = transform(snap.session)
            state.copy(
                currentSession = cur.copy(
                    snapshot = snap.copy(session = updated),
                    title = updated.title
                )
            )
        }
    }

    private fun addPending(pending: PendingUi) {
        _state.update { state ->
            val rest = state.pendingUi.filterNot { it.request.id == pending.request.id }
            state.copy(pendingUi = rest + pending)
        }
    }

    private fun removePending(requestId: String) {
        _state.update { state ->
            state.copy(pendingUi = state.pendingUi.filterNot { it.request.id == requestId })
        }
    }
}
