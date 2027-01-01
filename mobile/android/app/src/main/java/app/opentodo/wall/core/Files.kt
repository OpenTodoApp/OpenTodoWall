package app.opentodo.wall.core

import java.io.File
import java.security.MessageDigest

/** What a file's card says about it: it keeps its bytes and its kind in `size`, as "2400000 pdf" (web/src/data/files.ts). */
class About(val bytes: Double, val kind: String, val name: String) {
    val isVideo get() = kind in setOf("mp4", "m4v", "mov", "webm")
    val isAudio get() = kind in setOf("mp3", "m4a", "wav", "ogg", "oga", "opus")

    /** Shown with the sign to play it. */
    val isFilm get() = isVideo || isAudio

    /** The line above a file's name: "PDF, 2.4 MB". */
    val line: String
        get() {
            val (n, unit) = if (bytes < 1000) bytes to "B" else if (bytes < 1e6) bytes / 1e3 to "KB" else bytes / 1e6 to "MB"
            val size = if (n < 10 && unit == "MB") String.format(java.util.Locale.ROOT, "%.1f", n) else rounded(n).toLong().toString()
            return (if (kind.isEmpty()) "" else kind.uppercase() + ", ") + "$size $unit"
        }
}

val Card.about: About
    get() {
        val parts = size.split(' ')
        val kind = parts.getOrElse(1) { "" }
        val name = text.ifEmpty { "file" }
        return About(parts[0].toDoubleOrNull() ?: 0.0, kind, if (kind.isEmpty() || name.lowercase().endsWith(".$kind")) name else "$name.$kind")
    }

/** What the server takes. */
object Most {
    const val PICTURE = 40L shl 20
    const val FILE = 200L shl 20
    const val IN_DEMO = 10L shl 20

    /** The long side of a small picture. */
    const val SMALL = 640
}

/** The name of a file on the server: the SHA-256 of what is in it. */
object Hash {
    private fun hex(b: ByteArray) = b.joinToString("") { "%02x".format(it) }
    fun of(data: ByteArray): String = hex(MessageDigest.getInstance("SHA-256").digest(data))
    fun of(file: File): String {
        val h = MessageDigest.getInstance("SHA-256")
        file.inputStream().use { from ->
            val some = ByteArray(1 shl 16)
            while (true) {
                val n = from.read(some)
                if (n < 0) break
                h.update(some, 0, n)
            }
        }
        return hex(h.digest())
    }
}
