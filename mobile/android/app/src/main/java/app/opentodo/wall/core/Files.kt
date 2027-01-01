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

/** How much the server takes, in bytes (internal/server/room.go). With `originals` a picture is kept as it was too, beside the light one. */
data class Limits(val originals: Boolean = false, val picture: Long = 10L shl 20, val file: Long = 50L shl 20) {
    val fields get() = mapOf("originals" to originals, "picture" to picture.toDouble(), "file" to file.toDouble())

    companion object {
        /** As the server says them, or the usual ones from a server that does not. */
        fun of(m: Any?): Limits = Limits().let { usual ->
            fun n(name: String) = ((m as? Map<*, *>)?.get(name) as? Double)?.toLong()?.takeIf { it > 0 }
            Limits((m as? Map<*, *>)?.get("originals") == true, n("picture") ?: usual.picture, n("file") ?: usual.file)
        }
    }
}

/** How large a picture is kept (web/src/data/pictures.ts). */
object Size {
    /** The longest side of a picture that is kept: sharp on a large screen, a tenth of what a camera makes. */
    const val DETAIL = 2560

    /** A picture no larger than that and no heavier than this stays as it is. */
    const val LIGHT = 2L shl 20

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
