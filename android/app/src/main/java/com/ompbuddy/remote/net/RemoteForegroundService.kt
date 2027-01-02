package com.ompbuddy.remote.net

import android.app.NotificationManager
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.ompbuddy.remote.Notifications
import com.ompbuddy.remote.RemoteApp
import com.ompbuddy.remote.shared.data.ConnectionState
import com.ompbuddy.remote.shared.data.RepositoryState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

class RemoteForegroundService : Service() {
    private val serviceScope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private var foregroundStarted = false

    override fun onCreate() {
        super.onCreate()
        serviceScope.launch {
            (application as RemoteApp).repository.state.collect { state ->
                if (foregroundStarted) {
                    getSystemService(NotificationManager::class.java).notify(
                        Notifications.CONNECTION_NOTIFICATION_ID,
                        Notifications.connectionNotification(this@RemoteForegroundService, statusText(state))
                    )
                }
            }
        }
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val state = (application as RemoteApp).repository.state.value
        val notification = Notifications.connectionNotification(this, statusText(state))
        val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE
        } else {
            0
        }
        ServiceCompat.startForeground(this, Notifications.CONNECTION_NOTIFICATION_ID, notification, type)
        foregroundStarted = true
        return START_STICKY
    }

    override fun onDestroy() {
        serviceScope.cancel()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun statusText(state: RepositoryState): String = when (val connection = state.connectionState) {
        is ConnectionState.Connected -> "已连接 · ${state.desktopName.ifBlank { "桌面" }}"
        is ConnectionState.Connecting, is ConnectionState.Handshaking -> "连接中…"
        is ConnectionState.Error -> "未连接"
        is ConnectionState.Disconnected -> "未连接"
        is ConnectionState.Unpaired -> "已解除配对"
    }

    companion object {
        fun start(context: Context) {
            ContextCompat.startForegroundService(context, Intent(context, RemoteForegroundService::class.java))
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, RemoteForegroundService::class.java))
        }
    }
}
