package com.ompbuddy.remote.shared.net

sealed interface WsEvent {
    data object Open : WsEvent
    data class Text(val text: String) : WsEvent
    data class Binary(val bytes: ByteArray) : WsEvent
    data class Closed(val code: Int?, val reason: String?) : WsEvent
    data class Failure(val error: Throwable) : WsEvent
}

interface WsConnection {
    fun sendText(text: String): Boolean
    fun sendBinary(bytes: ByteArray): Boolean
    fun close(code: Int, reason: String)
    fun cancel()
}

fun interface WsTransport {
    fun connect(url: String, listener: (WsEvent) -> Unit): WsConnection
}

expect fun defaultWsTransport(): WsTransport
