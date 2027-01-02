package com.ompbuddy.remote

import android.app.Application
import com.ompbuddy.remote.shared.data.ConnectionState
import com.ompbuddy.remote.shared.data.RemoteRepository
import com.ompbuddy.remote.shared.data.defaultSecureStorage
import com.ompbuddy.remote.net.RemoteForegroundService
import com.ompbuddy.remote.shared.data.AndroidShared
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.flow.map
import kotlinx.coroutines.launch

class RemoteApp : Application() {
    lateinit var repository: RemoteRepository
        private set

    private val appScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)
    private val knownApprovalIds = mutableSetOf<String>()

    override fun onCreate() {
        super.onCreate()
        AndroidShared.init(this)
        Notifications.ensureChannels(this)
        repository = RemoteRepository(defaultSecureStorage(), appScope)
        observeConnection()
        observeApprovals()
    }

    private fun observeConnection() {
        appScope.launch {
            repository.state
                .map { Pair(it.pairing != null, it.connectionState) }
                .distinctUntilChanged()
                .collect { (paired, connection) ->
                    when {
                        !paired -> RemoteForegroundService.stop(this@RemoteApp)
                        connection == ConnectionState.Connected -> RemoteForegroundService.start(this@RemoteApp)
                    }
                }
        }
    }

    private fun observeApprovals() {
        appScope.launch {
            repository.state
                .map { it.pendingUi.map { pending -> pending.request.id }.toSet() }
                .distinctUntilChanged()
                .collect { currentIds ->
                    val removed = knownApprovalIds - currentIds
                    for (id in removed) Notifications.cancelApproval(this@RemoteApp, id)
                    knownApprovalIds.retainAll(currentIds)
                    for (pending in repository.state.value.pendingUi) {
                        if (pending.request.id !in knownApprovalIds) {
                            knownApprovalIds.add(pending.request.id)
                            Notifications.notifyApproval(this@RemoteApp, pending)
                        }
                    }
                }
        }
    }
}
