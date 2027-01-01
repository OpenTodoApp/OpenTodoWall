package app.opentodo.wall

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapShader
import android.graphics.Canvas
import android.graphics.Matrix
import android.graphics.DashPathEffect
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.Shader
import android.text.format.DateFormat
import androidx.compose.ui.graphics.asAndroidPath
import androidx.compose.ui.graphics.vector.PathParser
import app.opentodo.wall.core.Badge
import app.opentodo.wall.core.Box
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Colour
import app.opentodo.wall.core.Curve
import app.opentodo.wall.core.Ink
import app.opentodo.wall.core.Lens
import app.opentodo.wall.core.Line
import app.opentodo.wall.core.Look
import app.opentodo.wall.core.Looks
import app.opentodo.wall.core.Memory
import app.opentodo.wall.core.Metrics
import app.opentodo.wall.core.Point
import app.opentodo.wall.core.Store
import app.opentodo.wall.core.Style
import app.opentodo.wall.core.TableText
import app.opentodo.wall.core.TextLine
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.about
import app.opentodo.wall.core.badge
import app.opentodo.wall.core.bounds
import app.opentodo.wall.core.box
import app.opentodo.wall.core.captionHeight
import app.opentodo.wall.core.captionLines
import app.opentodo.wall.core.hasPicture
import app.opentodo.wall.core.part
import app.opentodo.wall.core.headline
import app.opentodo.wall.core.linesOf
import app.opentodo.wall.core.shown
import app.opentodo.wall.core.words
import app.opentodo.wall.core.wordsTop
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.format.DateTimeParseException
import java.util.Locale
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.log2
import kotlin.math.pow
import kotlin.math.sin

/** A wall and the walls in it at one moment, to be painted on any thread. */
class Sight private constructor() {
    class Sheet(val title: String, val badge: Badge, val cards: List<Card>, val lines: List<Line>) {
        /** Where each of the cards is, in the same order. */
        val boxes = cards.map { it.box }
        val content = bounds(boxes)
    }
    val sheets = HashMap<String, Sheet>()

    /** How many comments wait on each card. */
    val said = HashMap<String, Int>()

    /** The wall, and the walls seen inside its cards. */
    constructor(store: Store, wall: String) : this() {
        fun put(id: String, depth: Int) {
            if (id in sheets) return
            val cards = store.cardsOf(id)
            sheets[id] = Sheet(store.title(id), store.state.walls[id].badge, cards, store.linesOf(id))
            if (depth < 3) for (c in cards) if (c.type == Kinds.wall) put(c.to, depth + 1)
        }
        put(wall, 0)
        for (c in store.commentsOf(wall)) if (!c.done) said[c.card] = (said[c.card] ?: 0) + 1
    }

    companion object {
        val none = Sight()

        /** A card by itself: only a card of a wall shows something else. */
        fun only(store: Store, c: Card) = if (c.type == Kinds.wall) Sight(store, c.to) else none
    }
}

/** Draws walls, as web/src/board/paint.ts does on a canvas. */
class Painter(
    private val g: Canvas,
    /** How many pixels a unit of the wall is: words too small to read become bars. */
    private val scale: Double,
    private val colours: Colours, private val pictures: Pictures, private val sight: Sight,
) {
    private val fill = Paint(Paint.ANTI_ALIAS_FLAG)
    private val stroke = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
    }
    private val words = HashMap<Look, Paint>()

    private fun filled(color: Int) = fill.apply { this.color = color }
    private fun stroked(color: Int, wide: Double) = stroke.apply { this.color = color; strokeWidth = wide.toFloat() }
    private fun paint(look: Look, color: Int) = words.getOrPut(look) { Paint(Type.paint(look)) }.apply { this.color = color }

    private enum class Side { left, middle, right }

    /** Writes a line with its middle at y. Returns how wide it is. */
    private fun write(text: String, x: Double, y: Double, look: Look, color: Int, side: Side = Side.left, leans: Boolean = false): Double {
        val p = paint(look, color)
        val w = p.measureText(text).toDouble()
        val from = (when (side) { Side.left -> x; Side.right -> x - w; Side.middle -> x - w / 2 }).toFloat()
        // Half the height of a capital of Inter under the middle.
        val base = (y + look.size * 0.3638).toFloat()
        // The typeface has no italics: its letters lean, and are as wide.
        p.textSkewX = if (leans) -0.2f else 0f
        g.drawText(text, from, base, p)
        return w
    }

    private fun write(text: String, x: Double, y: Double, size: Double, color: Int, weight: Double = 400.0) {
        if (size * scale < 4) rect(Box(x, y - size * 0.3, text.length * size * 0.5, size * 0.6), colours.line)
        else write(text, x, y, Look(size, weight, size), color)
    }

    private fun rect(r: Box, color: Int) = g.drawRect(r.rect, filled(color))
    private fun round(r: Box, radius: Double, p: Paint) {
        val k = minOf(radius, r.w / 2, r.h / 2).toFloat()
        g.drawRoundRect(r.rect, k, k, p)
    }
    private inline fun clipped(r: Box, radius: Double, draw: () -> Unit) {
        val k = minOf(radius, r.w / 2, r.h / 2).toFloat()
        g.save()
        g.clipPath(Path().apply { addRoundRect(r.rect, k, k, Path.Direction.CW) })
        draw()
        g.restore()
    }

    /** The dots of the board: they spread as the wall gets smaller, so there are always about as many. */
    fun dots(seen: Box, zoom: Double) {
        val step = 26 * 2.0.pow(maxOf(0.0, ceil(log2(0.6 / zoom))))
        val (across, down) = (seen.w / step).toInt() + 1 to (seen.h / step).toInt() + 1
        val (x0, y0) = ceil(seen.x / step) * step to ceil(seen.y / step) * step
        val all = FloatArray(across * down * 2)
        var i = 0
        for (a in 0 until across) for (b in 0 until down) {
            all[i++] = (x0 + a * step).toFloat()
            all[i++] = (y0 + b * step).toFloat()
        }
        g.drawPoints(all, stroked(colours.dot, 2 / zoom))
    }

    fun zone(c: Card, r: Box) {
        round(r, 18.0, filled(colours.zone))
        round(r, 18.0, stroked(colours.line, 1.0))
        if (c.text.isNotEmpty()) clipped(r, 18.0) { write(c.text, r.x + 22, r.y + 33, 25.0, colours.text, 680.0) }
    }

    fun line(l: Line, a: Box, b: Box, on: Boolean = false) {
        val text = l.text
        val c = Curve(a, b)
        val color = if (l.color.isNotEmpty()) colours.ink(l.color, "") else if (on) colours.accentText else colours.muted
        val (cs, sn) = cos(c.turn) to sin(c.turn)
        // An arrow takes the place of the end of the line.
        val back = if (l.ends == "both") 8 else 0
        val front = if (l.ends == "none") 0 else 8
        val path = Path().apply {
            moveTo(c.from.x + cs * back, c.from.y + sn * back)
            cubicTo(c.c1.x, c.c1.y, c.c2.x, c.c2.y, c.to.x - cs * front, c.to.y - sn * front)
        }
        // Selected, it keeps its colour and shines.
        if (on) g.drawPath(path, stroked(colours.accentText and 0xffffff or (0x4d shl 24), 9.0))
        val brush = stroked(color, if (on) 3.0 else 2.2)
        if (l.style == "dashed") brush.pathEffect = DashPathEffect(floatArrayOf(7f, 7f), 0f)
        g.drawPath(path, brush)
        brush.pathEffect = null
        fun arrow(p: Point, k: Int) = g.drawPath(Path().apply {
            moveTo(p.x, p.y)
            lineTo(p.x - k * (cs * 10 - sn * 6), p.y - k * (sn * 10 + cs * 6))
            lineTo(p.x - k * (cs * 10 + sn * 6), p.y - k * (sn * 10 - cs * 6))
            close()
        }, filled(color))
        if (l.ends != "none") arrow(c.to, 1)
        if (l.ends == "both") arrow(c.from, -1)
        if (text.isEmpty() || 13 * scale < 4) return
        val look = Look(13.0, 500.0, 18.0)
        val p = paint(look, colours.wall)
        p.style = Paint.Style.STROKE
        p.strokeJoin = Paint.Join.ROUND
        p.strokeWidth = 6f
        write(text, c.mid.x, c.mid.y, look, colours.wall, Side.middle)
        p.style = Paint.Style.FILL
        write(text, c.mid.x, c.mid.y, look, colours.text, Side.middle)
    }

    fun card(c: Card, r: Box, depth: Int = 0) {
        if (c.type == Kinds.zone) return zone(c, r)
        if (c.type == Kinds.ink) return ink(c, r)
        val bare = c.size == "big"
        if (!bare && c.type != Kinds.palette) {
            val paper = when {
                c.type == Kinds.image -> c.colors.firstOrNull()?.let(::hex) ?: colours.line
                c.type == Kinds.wall -> colours.wall
                else -> colours.papers[c.color] ?: colours.surface
            }
            round(r, 10.0, filled(paper))
        }
        if (c.hasPicture) return picture(c, r)
        if (c.type == Kinds.palette) return palette(c, r)
        if (!bare) round(r, 10.0, stroked(colours.line, 1.0))
        if (c.type == Kinds.wall) return door(c, r, depth)
        if (c.type == Kinds.table) return table(c, r)
        if (!c.isKnown) return write(pictures.update, r.x + Metrics.PAD_X, r.y + 24, 13.0, colours.muted)
        if (c.shown > 0) clipped(r, if (scale > 0.15) 10.0 else 0.0) {
            val top = Box(r.x, r.y, r.w, c.shown)
            rect(top, c.colors.firstOrNull()?.let(::hex) ?: colours.line)
            pictures.image(c.picture, r.w * scale)?.let { cover(top, it) }
        }
        c.headline?.let { write(it, r.x + Metrics.PAD_X, r.y + c.shown + 20, 13.0, colours.muted) }
        text(c, r)
    }

    private fun picture(c: Card, all: Box) {
        val r = Box(all.x, all.y, all.w, all.h - c.captionHeight)
        val k = if (scale > 0.15) 10.0 else 0.0
        if (c.caption.isNotEmpty()) {
            round(all, 10.0, filled(colours.surface))
            runs(c.captionLines, "caption", all.x + Metrics.CAPTION_X, r.bottom + Metrics.CAPTION_Y, c.w - 2 * Metrics.CAPTION_X)
        }
        val part = c.part
        val image = pictures.image(c.picture, r.w * scale / part.w) ?: return
        // The part that shows covers the card, and what is too much is cut off.
        val m = maxOf(r.w / (image.width * part.w), r.h / (image.height * part.h))
        val shade = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
        shade.shader = BitmapShader(image, Shader.TileMode.CLAMP, Shader.TileMode.CLAMP).apply {
            setLocalMatrix(Matrix().apply {
                setScale(m.toFloat(), m.toFloat())
                postTranslate((r.middle.x - part.middle.x * image.width * m).toFloat(), (r.middle.y - part.middle.y * image.height * m).toFloat())
            })
        }
        if (c.caption.isEmpty()) round(r, k, shade) else {
            val (a, b) = k.toFloat() to 0f
            g.drawPath(Path().apply { addRoundRect(r.rect, floatArrayOf(a, a, a, a, b, b, b, b), Path.Direction.CW) }, shade)
        }
        if (c.type != Kinds.file) return
        if (c.about.isFilm) {
            val m = r.middle
            g.drawCircle(m.x.toFloat(), m.y.toFloat(), 26f, filled(SHADE))
            g.drawPath(Path().apply {
                moveTo(m.x - 7, m.y - 11)
                lineTo(m.x + 12, m.y)
                lineTo(m.x - 7, m.y + 11)
                close()
            }, filled(WHITE))
        } else if (scale > 0.3) {
            val look = Look(12.0, 600.0, 16.0)
            val w = paint(look, WHITE).measureText(c.about.line)
            round(Box(r.x + 8, r.bottom - 32, w + 16.0, 24.0), 7.0, filled(SHADE))
            write(c.about.line, r.x + 16, r.bottom - 20, look, WHITE)
        }
    }

    /** The middle of a picture, as large as it takes to fill a box. */
    private fun cover(r: Box, image: Bitmap) {
        val k = maxOf(r.w / image.width, r.h / image.height)
        val (w, h) = (r.w / k).toInt() to (r.h / k).toInt()
        val (x, y) = (image.width - w) / 2 to (image.height - h) / 2
        g.drawBitmap(image, Rect(x, y, x + w, y + h), r.rect, Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG))
    }

    private fun palette(c: Card, r: Box) = clipped(r, 10.0) {
        // The main colour is wider, as on the page.
        val share = r.w / (c.colors.size + 0.8)
        var x = r.x
        c.colors.forEachIndexed { i, color ->
            val w = share * if (i == 0) 1.8 else 1.0
            rect(Box(x, r.y, w + 1, r.h), hex(color))
            if (scale > 0.5) {
                write(color.drop(1), x + w / 2, r.bottom - 14, Look(11.0, 500.0, 14.0), if (Colour.isDark(color)) WHITE else 0xff121212.toInt(), Side.middle)
            }
            x += w
        }
    }

    private fun ink(c: Card, r: Box) {
        val box = c.size.split(' ').mapNotNull { it.toDoubleOrNull() }
        g.save()
        g.translate(r.x.toFloat(), r.y.toFloat())
        if (box.size == 2 && box[0] > 0 && box[1] > 0) g.scale((r.w / box[0]).toFloat(), (r.h / box[1]).toFloat())
        g.drawPath(pathOf(c.path), stroked(colours.ink(c.color, c.stroke), Ink.width(c.stroke)))
        g.restore()
    }

    private fun table(c: Card, r: Box) {
        val laid = TableText.layOut(c.text, c.w)
        laid.rows.forEachIndexed { n, row ->
            val look = TableText.look(n)
            if (n > 0) rect(Box(r.x, r.y + row.y, r.w, 1.0), colours.line)
            row.cells.forEachIndexed { i, lines ->
                val column = laid.columns[i]
                if (i > 0 && scale > 0.15) rect(Box(r.x + column.x, r.y + row.y, 1.0, row.h), colours.line)
                lines.forEachIndexed { k, text ->
                    if (text.isEmpty()) return@forEachIndexed
                    val y = r.y + row.y + TableText.CELL_Y + (k + 0.5) * look.height
                    val x = r.x + column.x + TableText.CELL_X
                    val room = column.w - 2 * TableText.CELL_X
                    if (look.size * scale < 4) bar(x, y, minOf(room, text.length * 7.5), 6.0)
                    else if (column.number && n > 0) write(text, x + room, y, look, colours.text, Side.right)
                    else write(text, x, y, look, colours.text)
                }
            }
        }
    }

    private fun bar(x: Double, y: Double, w: Double, h: Double) = rect(Box(x, y - h / 2, w, h), colours.muted and 0xffffff or (0x73 shl 24))

    private fun text(c: Card, r: Box) =
        runs(linesOf(c.words(Day::short), c.w - 2 * Metrics.PAD_X, c.size), c.size, r.x + Metrics.PAD_X, r.y + c.wordsTop, c.w - 2 * Metrics.PAD_X)

    private fun runs(lines: List<TextLine>, size: String, left: Double, top: Double, width: Double) {
        for (l in lines) {
            val look = Looks.of(l.style, size)
            val x = left + look.indent
            val y = top + l.y + l.height / 2
            if (look.size * scale < 4) {
                if (l.text.isNotEmpty()) bar(x, y, minOf(width - look.indent, l.text.length * look.size * 0.5), look.size * 0.44)
                continue
            }
            val isPale = l.style == Style.done || l.style == Style.small || (size.isNotEmpty() && l.style == Style.text)
            if (l.first && l.style == Style.item) g.drawCircle((left + 6).toFloat(), y.toFloat(), 2.4f, filled(colours.text))
            if (l.first && (l.style == Style.todo || l.style == Style.done)) tick(left + 9, y, l.style == Style.done)
            var at = x
            for (run in l.runs) {
                val color = if (run.url != null) colours.accentText else if (isPale) colours.muted else colours.text
                val w = write(run.text, at, y, if (run.bold) look.bold else look, color, leans = run.italic)
                if (run.strike || l.style == Style.done) rect(Box(at, y, w, 1.2), color)
                at += w
            }
        }
    }

    private fun tick(x: Double, y: Double, done: Boolean) {
        if (!done) return g.drawCircle(x.toFloat(), y.toFloat(), 8f, stroked(colours.muted, 1.7))
        g.drawCircle(x.toFloat(), y.toFloat(), 8f, filled(colours.accentText))
        g.drawPath(Path().apply {
            moveTo(x - 3.6, y + 0.2)
            lineTo(x - 1, y + 3)
            lineTo(x + 3.8, y - 2.6)
        }, stroked(colours.surface, 2.0))
    }

    /** The card of a wall: its name, and the wall itself, smaller. */
    private fun door(c: Card, r: Box, depth: Int) {
        val sheet = sight.sheets[c.to] ?: return
        clipped(r, 10.0) {
            rect(Box(r.x, r.y, r.w, Metrics.HEAD), colours.surface)
            write(sheet.title, r.x + 42, r.y + Metrics.HEAD / 2, 15.0, colours.text, 620.0)
            Badges.paint(g, sheet.badge, r.x + 12, r.y + (Metrics.HEAD - 22) / 2, 22.0)
            rect(Box(r.x, r.y + Metrics.HEAD, r.w, 1.0), colours.line)
            if (depth < 2 && sheet.cards.isNotEmpty()) {
                val to = Lens(r, sheet.content)
                g.translate(to.x.toFloat(), to.y.toFloat())
                g.scale(to.m.toFloat(), to.m.toFloat())
                Painter(g, scale * to.m, colours, pictures, sight).all(c.to, depth + 1)
            }
        }
    }

    /** A whole wall, in its own coordinates. */
    fun all(wall: String, depth: Int = 0) {
        val sheet = sight.sheets[wall] ?: return
        val boxes = HashMap<String, Box>()
        sheet.cards.forEachIndexed { i, c -> boxes[c.id] = sheet.boxes[i] }
        for (c in sheet.cards) if (c.type == Kinds.zone) zone(c, boxes.getValue(c.id))
        for (l in sheet.lines) line(l, boxes[l.a] ?: continue, boxes[l.b] ?: continue)
        for (c in sheet.cards) if (c.type != Kinds.zone) card(c, boxes.getValue(c.id), depth)
    }

    fun said(n: Int, r: Box) {
        if (scale <= 0.3) return
        val look = Look(12.0, 650.0, 16.0)
        val w = maxOf(22.0, paint(look, colours.surface).measureText("$n") + 13.0)
        round(Box(r.right - w / 2 - 4, r.y - 11, w, 22.0), 11.0, filled(colours.accentText))
        write("$n", r.right - 4, r.y, look, colours.surface, Side.middle)
    }

    companion object {
        private const val SHADE = 0x8c000000.toInt()
        private const val WHITE = -1
        private val paths = Memory<String, Path>(500)

        /** A drawing. One that cannot be read shows nothing. */
        private fun pathOf(d: String): Path = paths.of(d) {
            try { PathParser().parsePathString(d).toPath().asAndroidPath() } catch (_: IllegalArgumentException) { Path() }
        }

        /** A wall as it looks from afar, to fill a picture of this many pixels. */
        fun preview(sight: Sight, wall: String, width: Int, height: Int, pixels: Double, colours: Colours, pictures: Pictures): Bitmap {
            val image = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
            val g = Canvas(image)
            g.drawColor(colours.wall)
            val sheet = sight.sheets[wall]
            if (sheet == null || sheet.cards.isEmpty()) return image
            val pad = 12 * pixels
            val c = sheet.content
            // A long wall shows its top, large enough to tell what it is.
            val whole = minOf((width - 2 * pad) / c.w, (height - 2 * pad) / c.h)
            val z = minOf(maxOf(whole, minOf((width - 2 * pad) / c.w, whole * 1.8)), pixels)
            g.translate(((width - c.w * z) / 2 - c.x * z).toFloat(), (if (c.h * z > height - 2 * pad) pad - c.y * z else (height - c.h * z) / 2 - c.y * z).toFloat())
            g.scale(z.toFloat(), z.toFloat())
            Painter(g, z, colours, pictures, sight).all(wall)
            return image
        }
    }
}

object Day {
    private val known = Memory<String, String>(400)

    /** A day such as "Thu, 31 Dec". Any other text comes back as it is. */
    fun short(due: String): String {
        val here = Locale.getDefault()
        return known.of("$here $due") {
            try { LocalDate.parse(due).format(DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(here, "EEEdMMM"), here)) } catch (_: DateTimeParseException) { due }
        }
    }
}

fun hex(color: String): Int = (color.drop(1).toIntOrNull(16) ?: 0) or (0xff shl 24)
val Box.rect get() = RectF(x.toFloat(), y.toFloat(), right.toFloat(), bottom.toFloat())
fun Path.moveTo(x: Double, y: Double) = moveTo(x.toFloat(), y.toFloat())
fun Path.lineTo(x: Double, y: Double) = lineTo(x.toFloat(), y.toFloat())
fun Path.cubicTo(a: Double, b: Double, c: Double, d: Double, x: Double, y: Double) =
    cubicTo(a.toFloat(), b.toFloat(), c.toFloat(), d.toFloat(), x.toFloat(), y.toFloat())
