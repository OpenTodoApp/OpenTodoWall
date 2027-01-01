package app.opentodo.wall

import android.graphics.Bitmap
import android.media.MediaMetadataRetriever
import android.util.LruCache
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import app.opentodo.wall.core.FileStore
import app.opentodo.wall.core.Refusal
import app.opentodo.wall.core.rounded
import java.io.File
import java.util.concurrent.ConcurrentHashMap
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.withContext

/** The pictures as the board draws them: asked for from any thread, and brought when they are not here yet. */
class Pictures(private val files: FileStore, private val scope: CoroutineScope, /** Said on a card this app is too old for. */ val update: String) {
    private val cache = object : LruCache<String, Bitmap>((Runtime.getRuntime().maxMemory() / 3).coerceAtMost(220L shl 20).toInt()) {
        override fun sizeOf(key: String, value: Bitmap) = value.byteCount
    }
    private val asked = ConcurrentHashMap.newKeySet<String>()
    private val few = Semaphore(3)

    /** Goes up when pictures asked for have come, some at a time. */
    var come by mutableIntStateOf(0)
        private set
    private var telling = false

    private enum class Level(val most: Int) { tiny(96), small(640), large(2048) }

    /** The best picture there is for one shown this many pixels wide, asking for a better one when it is not enough. */
    fun image(hash: String, wide: Double): Bitmap? {
        val want = if (wide < 130) Level.tiny else if (wide < 900) Level.small else Level.large
        cache["${want.most} $hash"]?.let { return it }
        ask(hash, want)
        return listOf(Level.small, Level.tiny, Level.large).firstNotNullOfOrNull { cache["${it.most} $hash"] }
    }

    private fun ask(hash: String, level: Level) {
        val key = "${level.most} $hash"
        if (!asked.add(key)) return
        scope.launch(Dispatchers.IO) {
            try {
                val file = if (level == Level.large) files.whole(hash, isPicture = true) else files.small(hash)
                few.withPermit { PictureFile.reduced(file, level.most) }?.let { cache.put(key, it) }
            } catch (_: Refusal) {
                // Not here, and no network: asked for again in a while.
                delay(10_000)
            }
            asked.remove(key)
            withContext(Dispatchers.Main) { tell() }
        }
    }

    private suspend fun tell() {
        if (telling) return
        telling = true
        delay(50)
        telling = false
        come++
    }

    /** Takes a picture in, as a card of it. `name` is its file's. */
    suspend fun add(p: PictureFile, wide: Double = 300.0, name: String = ""): Map<String, Any?> {
        val w = minOf(wide, p.width)
        return mapOf(
            "type" to "image", "picture" to files.add(p.data, p.small), "colors" to p.colors, "w" to rounded(w), "h" to maxOf(1.0, rounded(p.height * w / p.width)),
        ) + (p.original?.let { mapOf("original" to files.add(it), "size" to sizeOf(it, name)) } ?: emptyMap())
    }

    /** Takes any other file in, with a picture of it when it is a film. */
    suspend fun add(file: File, name: String): Map<String, Any?> {
        val card = mutableMapOf<String, Any?>("type" to "file", "file" to files.add(file), "size" to sizeOf(file, name), "text" to name.take(500), "w" to 300.0)
        still(file, name)?.let { PictureFile.of(it) }?.let { p -> card += add(p, 420.0) - "type" }
        return card
    }

    companion object {
        /** The bytes of a file and its kind, as a card keeps them. */
        fun sizeOf(file: File, name: String): String {
            val kind = name.substringAfterLast('.', "").lowercase()
            return if (Regex("[a-z0-9]{1,8}").matches(kind)) "${file.length()} $kind" else "${file.length()}"
        }

        /** A picture from near the beginning of a film. */
        suspend fun still(file: File, name: String): Bitmap? {
            if (name.substringAfterLast('.').lowercase() !in setOf("mp4", "m4v", "mov", "webm", "3gp", "mkv")) return null
            return withContext(Dispatchers.IO) {
                val m = MediaMetadataRetriever()
                try {
                    m.setDataSource(file.path)
                    val length = m.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0
                    m.getFrameAtTime(minOf(1000, length / 4) * 1000)
                } catch (_: RuntimeException) {
                    null // not a film this phone can read
                } finally {
                    m.release()
                }
            }
        }
    }
}
