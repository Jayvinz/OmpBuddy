package com.ompbuddy.remote.shared

// iOS placeholder: load the fixture from NSBundle when iOS tests are enabled on macOS.
actual fun loadTestResource(name: String): String =
    throw UnsupportedOperationException("iOS test resource loader not implemented yet; load $name from NSBundle")
