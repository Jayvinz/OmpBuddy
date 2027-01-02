package com.ompbuddy.remote.shared.platform

import java.security.SecureRandom

private val secureRandom = SecureRandom()

actual fun platformNowMillis(): Long = System.currentTimeMillis()

actual fun secureRandomBytes(size: Int): ByteArray =
    ByteArray(size).also { secureRandom.nextBytes(it) }
