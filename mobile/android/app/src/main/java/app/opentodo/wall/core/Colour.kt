package app.opentodo.wall.core

import kotlin.math.abs
import kotlin.math.atan2
import kotlin.math.cbrt
import kotlin.math.hypot
import kotlin.math.pow
import kotlin.math.sqrt

/** Colours as people see them: OKLCH, for finding and ordering by colour (web/src/board/colour.ts). */
object Colour {
    fun rgb(hex: String): Int = hex.drop(1).toIntOrNull(16) ?: 0
    private class Lch(val l: Double, val c: Double, val h: Double)

    private fun lch(hex: String): Lch {
        fun line(n: Int): Double = (n / 255.0).let { if (it > 0.04045) ((it + 0.055) / 1.055).pow(2.4) else it / 12.92 }
        val n = rgb(hex)
        val r = line(n shr 16 and 255)
        val g = line(n shr 8 and 255)
        val b = line(n and 255)
        val l = cbrt(0.4122 * r + 0.5363 * g + 0.0815 * b)
        val m = cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b)
        val s = cbrt(0.0883 * r + 0.2817 * g + 0.63 * b)
        val x = 1.978 * l - 2.4286 * m + 0.4506 * s
        val y = 0.0259 * l + 0.7828 * m - 0.8087 * s
        return Lch(0.2105 * l + 0.7936 * m - 0.0041 * s, hypot(x, y), (atan2(y, x) * 180 / Math.PI + 360) % 360)
    }

    fun isDark(hex: String): Boolean = rgb(hex).let { (it shr 16 and 255) * 0.3 + (it shr 8 and 255) * 0.59 + (it and 255) * 0.11 < 140 }

    /** Whether a picture or palette with these colours, the main one first, is of the colour looked for. */
    fun isNear(colors: List<String>, wanted: String): Boolean {
        val a = lch(wanted)
        return colors.take(3).any {
            val b = lch(it)
            val turn = abs((a.h - b.h + 540) % 360 - 180)
            if (a.c < 0.035) b.c < 0.045 && abs(a.l - b.l) < 0.15 else turn < 26 && b.c > a.c * 0.45 && abs(a.l - b.l) < 0.2
        }
    }

    /** Where something belongs in a row of all colours: the hues from red on, then the greys, then what has none. */
    fun hueOf(colors: List<String>): Double {
        val c = lch(colors.firstOrNull() ?: return 999.0)
        return if (c.c < 0.03) 400 + c.l else (c.h + 350) % 360
    }

    /** The up to five colours that stand out in a picture, from its pixels (ARGB). */
    fun standOut(pixels: IntArray): List<String> {
        class Bin { var n = 0.0; var r = 0.0; var g = 0.0; var b = 0.0 }
        val bins = LinkedHashMap<Int, Bin>()
        for (p in pixels) {
            if (p ushr 24 < 128) continue
            val r = p shr 16 and 255
            val g = p shr 8 and 255
            val b = p and 255
            bins.getOrPut((r shr 5 shl 6) or (g shr 5 shl 3) or (b shr 5)) { Bin() }.let { it.n++; it.r += r; it.g += g; it.b += b }
        }
        val found = ArrayList<List<Double>>()
        for (b in bins.values.sortedByDescending { sqrt(it.n) * (0.25 + (maxOf(it.r, it.g, it.b) - minOf(it.r, it.g, it.b)) / it.n / 255) }) {
            val c = listOf(b.r, b.g, b.b).map { rounded(it / b.n) }
            if (found.all { o -> o.zip(c).sumOf { (x, y) -> (x - y) * (x - y) } > 2600 }) found.add(c)
            if (found.size == 5) break
        }
        return found.map { c -> "#" + c.joinToString("") { it.toInt().toString(16).padStart(2, '0') } }
    }

    /** The colours to look for, and the words for them (web/src/find.ts). */
    val dots = listOf(
        "#8c3422", "#b0713a", "#c9a43c", "#5a6a35", "#4b8f82", "#6fa3c4", "#054372", "#6b4a8c", "#c76b8f", "#e0c9a8", "#8a8f98", "#1f1613",
    )
    val names: Map<String, String> = dots.zip(
        listOf(
            listOf("red", "rosso"), listOf("orange", "arancione", "brown", "marrone"), listOf("yellow", "giallo", "gold", "oro"),
            listOf("green", "verde"), listOf("teal"), listOf("azzurro", "celeste"), listOf("blue", "blu"), listOf("purple", "viola"),
            listOf("pink", "rosa"), listOf("beige", "sand", "sabbia"), listOf("grey", "gray", "grigio"), listOf("black", "nero"),
        ),
    ).flatMap { (dot, all) -> all.map { it to dot } }.toMap()
}
