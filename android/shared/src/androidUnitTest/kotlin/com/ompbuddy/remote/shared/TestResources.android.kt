package com.ompbuddy.remote.shared

actual fun loadTestResource(name: String): String {
    val loader = Thread.currentThread().contextClassLoader ?: ClassLoader.getSystemClassLoader()
    val stream = loader.getResourceAsStream(name)
        ?: ClassLoader.getSystemResourceAsStream(name)
        ?: error("Missing test resource: $name")
    return stream.use { it.readBytes().decodeToString() }
}
