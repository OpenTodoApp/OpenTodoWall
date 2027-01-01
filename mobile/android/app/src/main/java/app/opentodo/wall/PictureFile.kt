package app.opentodo.wall

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.os.Build
import app.opentodo.wall.core.Colour
import app.opentodo.wall.core.Limits
import app.opentodo.wall.core.Size
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.IOException

/** A picture that cannot be made light enough: one that moves. */
class TooHeavy : Exception()

/**
 * A picture as the server takes it: PNG, JPEG, WebP or GIF, light, without the place it was taken, and a small version of it.
 * `width` and `height` are its size on the wall, before it is made to fit. `original` is the file as it was, when it was made light and
 * the owner keeps those.
 */
class PictureFile(val data: ByteArray, val small: ByteArray, val width: Double, val height: Double, val colors: List<String>, val original: File? = null) {
    companion object {
        /** The kind of a picture, by its first bytes: names lie. */
        private fun kind(b: ByteArray): String {
            fun starts(at: Int, s: String) = b.size >= at + s.length && s.indices.all { b[at + it].toInt() and 255 == s[it].code }
            return when {
                starts(0, "\u0089PNG") -> "png"
                starts(0, "\u00ff\u00d8") -> "jpeg"
                starts(0, "GIF8") -> "gif"
                starts(0, "RIFF") && starts(8, "WEBP") -> "webp"
                else -> ""
            }
        }

        /** Reads a file, null when it is not a picture. Blocking. */
        fun of(file: File, limits: Limits = Limits()): PictureFile? {
            val size = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, size)
            if (size.outWidth <= 0) return null
            val small = reduced(file, Size.SMALL) ?: return null
            val head = file.inputStream().use { from -> ByteArray(4096).let { it.copyOf(maxOf(0, from.read(it))) } }
            val kind = kind(head)
            val isSmall = maxOf(size.outWidth, size.outHeight) <= Size.DETAIL
            fun same() = if (kind == "jpeg") withoutPlace(file.readBytes()) else file.readBytes()
            var original: File? = null
            val data = if (kind.isNotEmpty() && isSmall && file.length() <= minOf(Size.LIGHT, limits.picture)) same()
            else if (moves(kind, head)) {
                if (file.length() > limits.picture) throw TooHeavy()
                same()
            } else {
                // HEIC and the rest, and what is heavy, are drawn again.
                val light = light(file, limits.picture) ?: return null
                if (kind.isNotEmpty() && isSmall && file.length() <= light.size) same()
                else light.also { if (limits.originals) original = asItWas(file, kind)?.takeIf { it.length() <= limits.file } }
            }
            val long = maxOf(size.outWidth, size.outHeight) / maxOf(small.width, small.height).toDouble()
            // The small one has been turned the right way up.
            return PictureFile(data, encoded(small, 82), small.width * long, small.height * long, standOut(small), original)
        }

        /** Whether a picture moves, by how its file begins. To draw it would stop it. */
        fun moves(kind: String, head: ByteArray): Boolean = when (kind) {
            "gif" -> true
            "webp" -> head.size > 20 && String(head, 12, 4, Charsets.ISO_8859_1) == "VP8X" && head[20].toInt() and 2 != 0
            "png" -> "acTL" in String(head, Charsets.ISO_8859_1).substringBefore("IDAT")
            else -> false
        }

        private fun light(file: File, most: Long): ByteArray? {
            var side = Size.DETAIL
            while (true) {
                val drawn = encoded(reduced(file, side) ?: return null, 82)
                if (drawn.size <= most || side <= Size.SMALL) return drawn
                side = side * 7 / 10
            }
        }

        /** The file to keep beside the light picture, without the place: null when the place cannot be taken out of it. */
        private fun asItWas(file: File, kind: String): File? = try {
            if (kind == "jpeg") File(file.path + ".bare").also { it.writeBytes(withoutPlace(file.readBytes())) }
            else file.takeUnless { ExifInterface(it.path).getLatLong(FloatArray(2)) }
        } catch (_: OutOfMemoryError) {
            null
        } catch (_: IOException) {
            file // nothing is written in it
        }

        fun of(image: Bitmap): PictureFile {
            val k = minOf(1.0, Size.SMALL / maxOf(image.width, image.height).toDouble())
            val small = Bitmap.createScaledBitmap(image, maxOf(1, (image.width * k).toInt()), maxOf(1, (image.height * k).toInt()), true)
            return PictureFile(encoded(image, 82), encoded(small, 82), image.width.toDouble(), image.height.toDouble(), standOut(small))
        }

        /** A picture no longer than this on its long side, the right way up. Never holds it whole when it is large. */
        fun reduced(file: File, most: Int): Bitmap? = try {
            val o = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            BitmapFactory.decodeFile(file.path, o)
            val long = maxOf(o.outWidth, o.outHeight)
            o.inJustDecodeBounds = false
            o.inSampleSize = Integer.highestOneBit(maxOf(1, long / most))
            BitmapFactory.decodeFile(file.path, o)?.let { image ->
                val k = minOf(1f, most / maxOf(image.width, image.height).toFloat())
                val m = Matrix().apply { setScale(k, k); postConcat(turn(file)) }
                if (m.isIdentity) image else Bitmap.createBitmap(image, 0, 0, image.width, image.height, m, true)
            }
        } catch (_: OutOfMemoryError) {
            null
        }

        private fun turn(file: File): Matrix {
            val m = Matrix()
            val way = try { ExifInterface(file.path).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) } catch (_: IOException) { 1 }
            if (way in intArrayOf(2, 4, 5, 7)) m.postScale(-1f, 1f)
            m.postRotate(when (way) { 3, 4 -> 180f; 5, 8 -> 270f; 6, 7 -> 90f; else -> 0f })
            return m
        }

        private fun encoded(image: Bitmap, quality: Int): ByteArray = ByteArrayOutputStream().also {
            image.compress(if (image.hasAlpha()) clear else Bitmap.CompressFormat.JPEG, quality, it)
        }.toByteArray()

        /** What keeps the see-through parts. */
        @Suppress("DEPRECATION")
        private val clear = if (Build.VERSION.SDK_INT >= 30) Bitmap.CompressFormat.WEBP_LOSSY else Bitmap.CompressFormat.WEBP

        private fun standOut(image: Bitmap): List<String> {
            val n = 48
            val pixels = IntArray(n * n)
            Bitmap.createScaledBitmap(image, n, n, true).getPixels(pixels, 0, n, 0, 0, n, n)
            return Colour.standOut(pixels)
        }

        /**
         * The same bytes of a JPEG, without what the camera wrote about it, where the place is, but for which way is up.
         * The picture itself is not touched.
         */
        fun withoutPlace(b: ByteArray): ByteArray {
            val out = ByteArrayOutputStream(b.size)
            var way = 1
            var at = 2
            val rest = ByteArrayOutputStream()
            while (at + 4 <= b.size && b[at].toInt() and 255 == 0xff) {
                val mark = b[at + 1].toInt() and 255
                if (mark == 0xda) break // the picture begins
                val end = at + 2 + ((b[at + 2].toInt() and 255) shl 8 or (b[at + 3].toInt() and 255))
                if (end > b.size) return b
                // APP1 is EXIF and XMP, APP13 is what Photoshop writes.
                if (mark == 0xe1) way = orientation(b, at + 4, end) ?: way else if (mark != 0xed) rest.write(b, at, end - at)
                at = end
            }
            out.write(b, 0, 2)
            if (way in 2..8) out.write(
                byteArrayOf(0xff.toByte(), 0xe1.toByte(), 0, 34) + "Exif\u0000\u0000MM\u0000*".toByteArray() +
                    byteArrayOf(0, 0, 0, 8, 0, 1, 1, 0x12, 0, 3, 0, 0, 0, 1, 0, way.toByte(), 0, 0, 0, 0, 0, 0),
            )
            out.write(rest.toByteArray())
            out.write(b, at, b.size - at)
            return out.toByteArray()
        }

        private fun orientation(b: ByteArray, from: Int, end: Int): Int? {
            if (end - from < 14 || String(b, from, 4, Charsets.ISO_8859_1) != "Exif") return null
            val tiff = from + 6
            val little = b[tiff] == 'I'.code.toByte()
            fun n(at: Int, bytes: Int): Int = (0 until bytes).fold(0) { v, i -> v shl 8 or (b.getOrElse(at + if (little) bytes - 1 - i else i) { 0 }.toInt() and 255) }
            val dir = tiff + n(tiff + 4, 4)
            if (dir !in tiff until end) return null
            return (0 until n(dir, 2)).map { dir + 2 + it * 12 }.firstOrNull { it + 12 <= end && n(it, 2) == 0x112 }?.let { n(it + 8, 2) }
        }
    }
}
