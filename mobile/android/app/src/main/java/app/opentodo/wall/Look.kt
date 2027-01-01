package app.opentodo.wall

import android.content.Context
import android.content.res.AssetManager
import android.content.res.Configuration
import android.graphics.Paint
import android.graphics.Typeface
import app.opentodo.wall.core.Ink
import app.opentodo.wall.core.Look
import app.opentodo.wall.core.Measure
import java.util.concurrent.ConcurrentHashMap

/** OpenTodo's colours, those of web/src/index.css, in light and dark. */
class Colours private constructor(val isDark: Boolean) {
    private fun pair(light: Long, dark: Long) = (if (isDark) dark else light).toInt()
    val wall = pair(0xfff2f3f6, 0xff080d1d)
    val dot = pair(0xffcfd1d5, 0xff1e263a)
    val surface = pair(0xffffffff, 0xff111628)
    val zone = pair(0x8cffffff, 0x08ffffff)
    val selected = pair(0xffe7e9ec, 0xff21283f)
    val text = pair(0xff0e1116, 0xffeef1f7)
    val muted = pair(0xff5c6169, 0xffa3abbf)
    val line = pair(0xffdee0e3, 0xff232b42)
    val accent = 0xff047857.toInt()
    val accentText = pair(0xff047857, 0xff41d69a)
    val accentSoft = pair(0xffd7f3e5, 0xff103627)
    val danger = pair(0xffbd2f2a, 0xfff0716d)
    val warningText = pair(0xff92400e, 0xfffcd34d)
    val papers = mapOf(
        "yellow" to pair(0xfffcf0b6, 0xff4a3f1b), "blue" to pair(0xffd3e5fa, 0xff213956),
        "green" to pair(0xffd2efdb, 0xff204633), "pink" to pair(0xfffddde0, 0xff59333a),
    )

    /** What a pen leaves. */
    val inks = mapOf(
        "" to text, "red" to pair(0xffd33b36, 0xfff66d67), "orange" to pair(0xffe38305, 0xfff7a73b), "green" to pair(0xff249057, 0xff44ca89),
        "blue" to pair(0xff2570cc, 0xff64a9f3), "purple" to pair(0xff8254c4, 0xffb692f2),
    )
    fun ink(color: String, stroke: String): Int =
        (inks[color] ?: text).let { if (stroke == "marker") it and 0xffffff or ((255 * Ink.MARKER).toInt() shl 24) else it }

    companion object {
        val light = Colours(false)
        val dark = Colours(true)
        fun of(dark: Boolean) = if (dark) this.dark else light
        fun of(c: Context) = of(c.resources.configuration.uiMode and Configuration.UI_MODE_NIGHT_MASK == Configuration.UI_MODE_NIGHT_YES)
    }
}

/** The typeface, with the weights and sizes of the web app, so that words break in the same places. */
object Type {
    private lateinit var assets: AssetManager
    private val faces = ConcurrentHashMap<Pair<Int, Int>, Typeface>()
    private val paints = ConcurrentHashMap<Look, Paint>()

    /** The engine measures words with it. */
    fun begin(c: Context) {
        assets = c.applicationContext.assets
        val wide = ConcurrentHashMap<Look, Paint>()
        // Measured larger than they are written, as a phone may round the width of each letter.
        Measure.width = { s, look -> wide.getOrPut(look) { Paint(paint(look)).apply { textSize = look.size.toFloat() * 8; letterSpacing = 0f } }.measureText(s) / 8.0 }
    }

    /** 'opsz' and 'wght' are the two axes of Inter. */
    fun face(size: Double, weight: Double): Typeface = faces.getOrPut(size.coerceIn(14.0, 32.0).toInt() to weight.toInt()) {
        Typeface.Builder(assets, "InterVariable-latin.ttf")
            .setFontVariationSettings("'opsz' ${size.coerceIn(14.0, 32.0)}, 'wght' $weight").setFallback("sans-serif").build() ?: Typeface.DEFAULT
    }

    /** To write with this look. It is shared: only its colour may be changed, on a copy. */
    fun paint(look: Look): Paint = paints.getOrPut(look) {
        Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG or Paint.LINEAR_TEXT_FLAG).apply {
            typeface = face(look.size, look.weight)
            textSize = look.size.toFloat()
            letterSpacing = (look.spacing / look.size).toFloat()
            hinting = Paint.HINTING_OFF
        }
    }
}
