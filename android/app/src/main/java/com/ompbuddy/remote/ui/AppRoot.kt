package com.ompbuddy.remote.ui

import android.widget.Toast
import androidx.activity.compose.BackHandler
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.ompbuddy.remote.shared.data.RemoteRepository
import kotlinx.coroutines.launch

@Composable
fun AppRoot(repository: RemoteRepository) {
    val state by repository.state.collectAsStateWithLifecycle()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var showScanner by remember { mutableStateOf(false) }

    LaunchedEffect(state.notice) {
        val notice = state.notice
        if (notice != null) {
            Toast.makeText(context, notice, Toast.LENGTH_SHORT).show()
            repository.clearNotice()
        }
    }

    if (state.pairing == null) {
        PairingScreen(
            state = state,
            onConnect = { repository.pairFromInput(it) },
            onScan = { showScanner = true },
            onClearError = { repository.clearError() }
        )
    } else {
        val current = state.currentSession
        if (current == null) {
            SessionListScreen(
                state = state,
                onRefresh = { repository.refreshSessions() },
                onOpenSession = { session -> scope.launch { repository.openSession(session) } },
                onNewSession = { workspaceId -> scope.launch { repository.newSession(workspaceId) } },
                onUnpair = { repository.unpair() }
            )
        } else {
            BackHandler { repository.closeSession() }
            ChatScreen(
                state = state,
                session = current,
                onBack = { repository.closeSession() },
                onLoadOlder = { repository.loadOlder() },
                onSend = { text, mode -> repository.send(text, mode) },
                onAbort = { scope.launch { repository.abort() } },
                onRefresh = { scope.launch { repository.reloadCurrentSession() } }
            )
        }
    }

    val currentMeta = state.currentSession?.snapshot?.session
    val pending = state.pendingUi.firstOrNull { p ->
        currentMeta != null && p.workspaceId == currentMeta.workspaceId && p.sessionId == currentMeta.id
    } ?: state.pendingUi.firstOrNull()
    if (pending != null) {
        ApprovalDialog(
            pending = pending,
            onRespond = { response -> repository.respondUi(pending, response) }
        )
    }

    if (showScanner) {
        QrScannerScreen(
            onResult = { code ->
                showScanner = false
                repository.pairFromInput(code)
            },
            onCancel = { showScanner = false }
        )
    }
}
