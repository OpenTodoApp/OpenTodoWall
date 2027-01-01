package app.opentodo.wall.core

import java.io.File

/**
 * What a phone caught, sent in one request with a key that can only add: by the share menu or a widget, while the app is closed
 * (internal/server/phone.go). Sent twice, it is there once.
 */
class Caught(val id: String = newId(), val wall: String, val section: String, val cards: List<Item>) {
    /** `type` is note, link, image or file. */
    class Item(val type: String, val text: String = "", val url: String = "", val picture: String = "", val file: String = "", val size: String = "", val original: String = "")

    /** A file that goes with it: `picture`, `small` or `file`, and its hash. */
    class Part(val kind: String, val hash: String, val file: File)

    /** Writes the whole request body into a file, to be sent when there is a network. */
    fun write(parts: List<Part>, to: File) = to.outputStream().buffered().use { out ->
        fun head(name: String) = out.write("--wall-$id\r\nContent-Disposition: form-data; name=\"$name\"\r\n\r\n".toByteArray())
        head("cards")
        out.write(Json.write(mapOf("id" to id, "wall" to wall, "section" to section, "cards" to cards.map {
            mapOf("type" to it.type, "text" to it.text, "url" to it.url, "picture" to it.picture, "file" to it.file, "size" to it.size) +
                // An older server knows nothing of it.
                if (it.original.isEmpty()) emptyMap() else mapOf("original" to it.original)
        })).toByteArray())
        for (p in parts) {
            out.write("\r\n".toByteArray())
            head("${p.kind} ${p.hash}")
            p.file.inputStream().use { it.copyTo(out, 1 shl 16) }
        }
        out.write("\r\n--wall-$id--\r\n".toByteArray())
    }
}
