package com.ompbuddy.remote.shared.net

import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import okio.ByteString.Companion.toByteString
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean

private class OkHttpWsTransport : WsTransport {
    private val client: OkHttpClient = OkHttpClient.Builder()
        .pingInterval(20, TimeUnit.SECONDS)
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    override fun connect(url: String, listener: (WsEvent) -> Unit): WsConnection {
        val request = Request.Builder().url(url).build()
        val terminal = AtomicBoolean(false)
        val socket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                listener(WsEvent.Open)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                listener(WsEvent.Text(text))
            }

            override fun onMessage(webSocket: WebSocket, bytes: okio.ByteString) {
                listener(WsEvent.Binary(bytes.toByteArray()))
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(code, reason)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (terminal.compareAndSet(false, true)) {
                    listener(WsEvent.Closed(code, reason))
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (terminal.compareAndSet(false, true)) {
                    listener(WsEvent.Failure(t))
                }
            }
        })
        return object : WsConnection {
            override fun sendText(text: String): Boolean = socket.send(text)

            override fun sendBinary(bytes: ByteArray): Boolean = socket.send(bytes.toByteString())

            override fun close(code: Int, reason: String) {
                socket.close(code, reason)
            }

            override fun cancel() {
                socket.cancel()
            }
        }
    }
}

actual fun defaultWsTransport(): WsTransport = OkHttpWsTransport()
