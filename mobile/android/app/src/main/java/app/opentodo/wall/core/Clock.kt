package app.opentodo.wall.core

import java.security.SecureRandom
import java.util.Base64

/**
 * The device's hybrid clock: milliseconds, a counter for what happens in the same one, and the device. As text, the order of two
 * stamps is the order in time, on every device (web/src/data/clock.ts; the server checks the shape).
 */
class Clock(private val device: String, private val now: () -> Long = System::currentTimeMillis) {
    private var last = 0L
    private var count = 0

    /** How far the server's clock is from this device's. */
    private var offset = 0L

    fun stamp(): String {
        val at = now() + offset
        if (at > last) {
            last = at
            count = 0
        } else if (++count > 0xffff) {
            last++
            count = 0
        }
        return "${last.toString().padStart(13, '0')}-${count.toString(16).padStart(4, '0')}-$device"
    }

    /** After seeing another device's stamp, the next one here is later, whatever this clock says. */
    fun see(stamp: String) {
        val a = stamp.indexOf('-')
        val b = stamp.indexOf('-', a + 1)
        if (a < 1 || b < 0) return
        val at = stamp.substring(0, a).toLongOrNull() ?: return
        if (at <= last) return
        last = at
        count = stamp.substring(a + 1, b).toIntOrNull(16) ?: 0
    }

    /** The server says what time it is: stamps from the future are forgotten. */
    fun correct(server: Long) {
        offset = server - now()
        if (last > server) last = server
    }
}

fun timeOf(stamp: String): Long = stamp.take(13).toLongOrNull() ?: 0

private val random = SecureRandom()

/** A random name for a thing, a change or a device. */
fun newId(): String = Base64.getUrlEncoder().withoutPadding().encodeToString(ByteArray(12).also(random::nextBytes))
