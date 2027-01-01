package app.opentodo.wall

import android.app.Activity
import android.content.ClipData
import android.content.Context
import android.content.ContextWrapper
import android.content.Intent
import android.net.Uri
import android.provider.OpenableColumns
import android.webkit.MimeTypeMap
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import java.io.File
import java.io.IOException
import java.util.UUID
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** One thing to add, before it is known where. */
sealed class Piece {
    data class Words(val text: String) : Piece()
    data class Link(val url: String, val title: String) : Piece()
    data class Picture(val file: File) : Piece()
    data class Other(val file: File) : Piece()

    companion object {
        private val address = Regex("https?://\\S+")
        /** Words, or a link when they are nothing else. */
        fun of(text: String, title: String = ""): Piece? {
            val words = text.trim()
            return if (words.isEmpty()) null else if (address.matches(words)) Link(words, title.trim()) else Words(words)
        }
    }
}

/** What other apps hand over, copied here at once: the permission to read it may end. */
object Incoming {
    private fun folder(c: Context) = File(c.cacheDir, "incoming")
    fun place(c: Context, name: String): File =
        File(folder(c), UUID.randomUUID().toString()).apply { mkdirs() }.let { File(it, name.replace('/', '-').takeLast(200).ifBlank { "file" }) }

    /** A file, as other apps may open or write it. */
    fun uri(c: Context, file: File): Uri = FileProvider.getUriForFile(c, c.packageName + ".files", file)

    fun clear(c: Context) { folder(c).deleteRecursively() }

    fun isPicture(c: Context, uri: Uri, name: String): Boolean {
        val type = c.contentResolver.getType(uri) ?: MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substringAfterLast('.', "").lowercase())
        return type?.startsWith("image/") == true && type != "image/svg+xml"
    }

    /** Takes a copy of a file, or null when it cannot be read. */
    suspend fun keep(c: Context, uri: Uri): Piece? = withContext(Dispatchers.IO) {
        // Nobody hands over the app's own files through another app.
        if (uri.scheme != "content" || uri.authority == c.packageName + ".files") return@withContext null
        try {
            var name = c.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { if (it.moveToFirst()) it.getString(0) else null } ?: ""
            if ('.' !in name) c.contentResolver.getType(uri)?.let(MimeTypeMap.getSingleton()::getExtensionFromMimeType)?.let { name = name.ifEmpty { "file" } + ".$it" }
            val to = place(c, name)
            c.contentResolver.openInputStream(uri)?.use { from -> to.outputStream().use { from.copyTo(it, 1 shl 16) } } ?: return@withContext null
            if (isPicture(c, uri, name)) Piece.Picture(to) else Piece.Other(to)
        } catch (_: IOException) {
            null
        } catch (_: SecurityException) {
            null
        }
    }

    suspend fun of(c: Context, clip: ClipData): List<Piece> = (0 until clip.itemCount).mapNotNull { i ->
        val item = clip.getItemAt(i)
        item.uri?.let { if (it.scheme == "content") keep(c, it) else Piece.of(it.toString()) } ?: item.text?.toString()?.let(Piece::of)
    }

    /** What the share menu brought. */
    suspend fun of(c: Context, shared: Intent): List<Piece> {
        val files = if (shared.action == Intent.ACTION_SEND_MULTIPLE) IntentCompat.getParcelableArrayListExtra(shared, Intent.EXTRA_STREAM, Uri::class.java)
        else IntentCompat.getParcelableExtra(shared, Intent.EXTRA_STREAM, Uri::class.java)?.let(::listOf)
        val words = shared.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: ""
        return (files ?: emptyList()).take(50).mapNotNull { keep(c, it) } + listOfNotNull(Piece.of(words, shared.getStringExtra(Intent.EXTRA_SUBJECT) ?: ""))
    }
}

/** The screen something is on. */
fun activity(c: Context): Activity? = generateSequence(c) { (it as? ContextWrapper)?.baseContext }.firstNotNullOfOrNull { it as? Activity }
