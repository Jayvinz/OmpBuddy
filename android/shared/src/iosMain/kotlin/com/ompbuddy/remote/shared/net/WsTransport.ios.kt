package com.ompbuddy.remote.shared.net

// iOS placeholder: implement with NSURLSessionWebSocketTask in a follow-up.
private object IosWsTransportPlaceholder : WsTransport {
    override fun connect(url: String, listener: (WsEvent) -> Unit): WsConnection =
        throw UnsupportedOperationException("iOS WebSocket transport not implemented yet; use NSURLSessionWebSocketTask")
}

actual fun defaultWsTransport(): WsTransport = IosWsTransportPlaceholder
