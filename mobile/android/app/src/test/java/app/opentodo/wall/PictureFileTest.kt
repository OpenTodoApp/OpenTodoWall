package app.opentodo.wall

import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.media.ExifInterface
import app.opentodo.wall.core.Limits
import java.io.File
import java.nio.file.Files
import java.util.Random
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Assert.fail
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

/** Heavy pictures are made light before they are sent. */
@RunWith(RobolectricTestRunner::class)
class PictureFileTest {
    private val folder = Files.createTempDirectory("pictures").toFile()

    /** Every pixel another colour, as heavy as a picture gets. */
    private fun picture(w: Int, h: Int, name: String, kind: Bitmap.CompressFormat, clear: Boolean = false): File {
        val dice = Random(1)
        val pixels = IntArray(w * h) { if (clear && it < w) 0 else dice.nextInt() or Color.BLACK }
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { setPixels(pixels, 0, w, 0, 0, w, h) }
        return File(folder, name).also { f -> f.outputStream().use { b.compress(kind, 90, it) } }
    }
    private fun sizeOf(data: ByteArray) = BitmapFactory.Options().apply { inJustDecodeBounds = true }.also { BitmapFactory.decodeByteArray(data, 0, data.size, it) }

    @Test fun aPhotoOfACamera() {
        val photo = picture(3200, 1600, "a.jpg", Bitmap.CompressFormat.JPEG)
        ExifInterface(photo.path).apply {
            setAttribute(ExifInterface.TAG_GPS_LATITUDE, "45/1,0/1,0/1")
            setAttribute(ExifInterface.TAG_GPS_LATITUDE_REF, "N")
            setAttribute(ExifInterface.TAG_GPS_LONGITUDE, "9/1,0/1,0/1")
            setAttribute(ExifInterface.TAG_GPS_LONGITUDE_REF, "E")
            saveAttributes()
        }
        assertTrue(ExifInterface(photo.path).getLatLong(FloatArray(2)))
        val p = PictureFile.of(photo)!!
        assertEquals(2560 to 1280, sizeOf(p.data).let { it.outWidth to it.outHeight })
        assertEquals(3200.0, p.width, 0.01)
        assertNull(p.original)

        // Where the owner keeps them, the file as it was goes too, without the place.
        val original = PictureFile.of(photo, Limits(originals = true))!!.original!!
        assertEquals(3200, sizeOf(original.readBytes()).outWidth)
        assertFalse(ExifInterface(original.path).getLatLong(FloatArray(2)))
        assertNull(PictureFile.of(photo, Limits(originals = true, file = 1000))!!.original)

        // A server that takes less gets less.
        assertTrue(PictureFile.of(photo, Limits(picture = 1L shl 20))!!.data.size <= 1 shl 20)
    }

    @Test fun aLightOneStaysAsItIs() {
        val png = picture(300, 200, "b.png", Bitmap.CompressFormat.PNG)
        val p = PictureFile.of(png, Limits(originals = true))!!
        assertArrayEquals(png.readBytes(), p.data)
        assertNull(p.original)
    }

    @Test fun seeThroughStaysSo() {
        val png = picture(2700, 300, "c.png", Bitmap.CompressFormat.PNG, clear = true)
        val p = PictureFile.of(png)!!
        assertEquals("image/webp", sizeOf(p.data).outMimeType)
        assertEquals(0, Color.alpha(BitmapFactory.decodeByteArray(p.data, 0, p.data.size).getPixel(100, 0)) / 64)
    }

    @Test fun oneThatMoves() {
        assertTrue(PictureFile.moves("gif", ByteArray(0)))
        assertTrue(PictureFile.moves("png", "....IHDR....acTL....IDAT".toByteArray()))
        assertFalse(PictureFile.moves("png", "....IHDR....IDAT..acTL".toByteArray()))
        val webp = "RIFF....WEBPVP8X....".toByteArray()
        assertTrue(PictureFile.moves("webp", webp + 2))
        assertFalse(PictureFile.moves("webp", webp + 16))
        // A GIF of one pixel, and much after it.
        val gif = File(folder, "d.gif").apply {
            writeBytes(java.util.Base64.getDecoder().decode("R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7") + ByteArray(5000))
        }
        assertArrayEquals(gif.readBytes(), PictureFile.of(gif)!!.data)
        try { PictureFile.of(gif, Limits(picture = 2000)); fail() } catch (_: TooHeavy) {}
    }
}
