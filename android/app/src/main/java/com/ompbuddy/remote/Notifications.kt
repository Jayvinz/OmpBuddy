package com.ompbuddy.remote

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import com.ompbuddy.remote.shared.data.PendingUi

object Notifications {
    const val CHANNEL_CONNECTION = "remote_connection"
    const val CHANNEL_APPROVAL = "remote_approval"
    const val CONNECTION_NOTIFICATION_ID = 1001

    fun ensureChannels(context: Context) {
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_CONNECTION, "远程连接", NotificationManager.IMPORTANCE_LOW).apply {
                description = "保持与桌面的远程连接"
            }
        )
        manager.createNotificationChannel(
            NotificationChannel(CHANNEL_APPROVAL, "远程审批", NotificationManager.IMPORTANCE_HIGH).apply {
                description = "桌面请求审批时通知"
            }
        )
    }

    fun connectionNotification(context: Context, text: String): Notification {
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            0,
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return Notification.Builder(context, CHANNEL_CONNECTION)
            .setSmallIcon(R.drawable.ic_remote)
            .setContentTitle("OmpBuddy Remote")
            .setContentText(text)
            .setContentIntent(pendingIntent)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_SERVICE)
            .build()
    }

    fun notifyApproval(context: Context, pending: PendingUi) {
        val request = pending.request
        val intent = Intent(context, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            context,
            request.id.hashCode(),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        val title = request.title?.takeIf { it.isNotBlank() } ?: defaultApprovalTitle(request.method)
        val text = request.message?.takeIf { it.isNotBlank() } ?: "桌面正在等待你的处理"
        val notification = Notification.Builder(context, CHANNEL_APPROVAL)
            .setSmallIcon(R.drawable.ic_remote)
            .setContentTitle(title)
            .setContentText(text)
            .setStyle(Notification.BigTextStyle().bigText(text))
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .setCategory(Notification.CATEGORY_MESSAGE)
            .build()
        context.getSystemService(NotificationManager::class.java).notify(request.id.hashCode(), notification)
    }

    fun cancelApproval(context: Context, requestId: String) {
        context.getSystemService(NotificationManager::class.java).cancel(requestId.hashCode())
    }

    private fun defaultApprovalTitle(method: String): String = when (method) {
        "select" -> "请选择"
        "confirm" -> "请确认"
        "input", "editor" -> "请输入"
        "ask" -> "需要你回答几个问题"
        "form" -> "表单请求"
        else -> "需要你的处理"
    }
}
