package com.ompbuddy.remote.ui

import com.ompbuddy.remote.shared.data.ConnectionState
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

fun connectionText(state: ConnectionState): String = when (state) {
    is ConnectionState.Connected -> "已连接"
    is ConnectionState.Connecting, is ConnectionState.Handshaking -> "连接中…"
    is ConnectionState.Disconnected, is ConnectionState.Error -> "未连接"
    is ConnectionState.Unpaired -> "未配对"
}

fun statusLabel(status: String): String = when (status) {
    "working" -> "工作中"
    "pending" -> "待处理"
    "completed" -> "已完成"
    "failed" -> "失败"
    "planning" -> "计划中"
    else -> status
}

fun formatTime(millis: Long): String {
    if (millis <= 0L) return ""
    return SimpleDateFormat("MM-dd HH:mm", Locale.getDefault()).format(Date(millis))
}

fun approvalTitle(method: String): String = when (method) {
    "select" -> "请选择"
    "confirm" -> "请确认"
    "input", "editor" -> "请输入"
    "ask" -> "需要你回答几个问题"
    "form" -> "表单请求"
    else -> "需要你的处理"
}
