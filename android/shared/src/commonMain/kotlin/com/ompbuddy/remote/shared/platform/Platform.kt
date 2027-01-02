package com.ompbuddy.remote.shared.platform

expect fun platformNowMillis(): Long

expect fun secureRandomBytes(size: Int): ByteArray
