package com.ompbuddy.remote.shared.platform

import platform.Foundation.NSDate

actual fun platformNowMillis(): Long = (NSDate().timeIntervalSince1970 * 1000.0).toLong()

actual fun secureRandomBytes(size: Int): ByteArray =
    throw UnsupportedOperationException("iOS secure RNG not implemented yet; use SecRandomCopyBytes")
