package app.opentodo.wall.core

import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.hypot

// Where things are on a wall (web/src/board/geometry.ts).

data class Point(val x: Double, val y: Double) {
    fun distance(p: Point) = hypot(x - p.x, y - p.y)
}

data class Box(val x: Double, val y: Double, val w: Double, val h: Double) {
    val right get() = x + w
    val bottom get() = y + h
    val middle get() = Point(x + w / 2, y + h / 2)
    fun meets(b: Box) = x < b.right && b.x < right && y < b.bottom && b.y < bottom
    fun holds(p: Point) = p.x >= x && p.x <= right && p.y >= y && p.y <= bottom
    fun holds(b: Box) = b.x >= x && b.right <= right && b.y >= y && b.bottom <= bottom
    fun moved(dx: Double, dy: Double) = Box(x + dx, y + dy, w, h)
    fun grown(by: Double) = Box(x - by, y - by, w + 2 * by, h + 2 * by)
}

object Metrics {
    const val PAD_X = 15.0
    const val PAD_Y = 13.0

    /** The name above what a wall's card shows. */
    const val HEAD = 40.0

    /** From the top of a link's card to its title. */
    const val LINK_TOP = 36.0

    /** A section is taken by this much of its top. */
    const val ZONE_TITLE = 56.0

    /** Around the words under a picture. */
    const val CAPTION_X = 12.0
    const val CAPTION_Y = 9.0
}

/** Whether it is as tall as its words. */
val Card.isWords get() = type == Type.table || type == Type.note || type == Type.link || type == Type.task || (type == Type.file && picture.isEmpty()) || !isKnown

private val host = Regex("^[a-zA-Z][a-zA-Z0-9+.-]*://(?:[^/?#@]*@)?([^/?#:]+)")

/** The small line above its name: the site of a link, the kind and size of a file. */
val Card.headline: String?
    get() {
        if (type == Type.file && picture.isEmpty()) return about.line
        if (type != Type.link) return null
        return host.find(url)?.groupValues?.get(1)?.removePrefix("www.") ?: url
    }

/** What it says, as the lines of a note are written: a link has its name for a headline, a task is one box to tick. */
fun Card.words(day: (String) -> String = { it }): String = when (type) {
    Type.link, Type.file -> "# " + text.ifEmpty { url }
    Type.task -> "[${if (done) "x" else " "}] $text" + if (due.isEmpty()) "" else "\n$SMALL${day(due)}"
    else -> text
}

/** How tall it is: as it was made, or as its text needs. */
val Card.height: Double
    get() {
        if (type == Type.table) return TableText.layOut(text, w).height
        if (!isWords) return (if (h == 0.0) 120.0 else h) + captionHeight
        return heightOf(linesOf(words(), w - 2 * Metrics.PAD_X, size)) + 2 * Metrics.PAD_Y + (if (headline == null) 0.0 else Metrics.LINK_TOP - Metrics.PAD_Y) + shown
    }

/** How high the picture of a link's page is: as wide as the card, in the shape pages make them for. */
val Card.shown get() = if (type == Type.link && picture.isNotEmpty()) rounded(w * 0.525) else 0.0

/** How much of its top is a picture, that stays in sight while the words under it are written. */
val Card.picturePart get() = if (hasPicture) h else shown

val Card.hasPicture get() = picture.isNotEmpty() && (type == Type.image || type == Type.file)
val Card.captionLines get() = linesOf(caption, w - 2 * Metrics.CAPTION_X, "caption")

/** How much taller a picture's card is than the picture. */
val Card.captionHeight get() = if (caption.isEmpty() || !hasPicture) 0.0 else heightOf(captionLines) + 2 * Metrics.CAPTION_Y

val Card.box get() = Box(x, y, w, height)

/** Where its words begin, from its top. */
val Card.wordsTop get() = shown + if (headline == null) Metrics.PAD_Y else Metrics.LINK_TOP

/** The address of the words at a point, from the top left of the card. */
fun Card.link(p: Point): String? {
    val isNote = type == Type.note
    val lines = if (hasPicture) captionLines else if (isNote) linesOf(text, w - 2 * Metrics.PAD_X, size) else return null
    val top = if (isNote) wordsTop else height - captionHeight + Metrics.CAPTION_Y
    val l = lines.firstOrNull { p.y >= top + it.y && p.y < top + it.y + it.height } ?: return null
    val look = Looks.of(l.style, if (isNote) size else "caption")
    var at = (if (isNote) Metrics.PAD_X else Metrics.CAPTION_X) + look.indent
    for (r in l.runs) {
        val w = Measure.of(r.text, if (r.bold) look.bold else look)
        if (p.x >= at && p.x < at + w) return r.url
        at += w
    }
    return null
}

/** The addresses in its words. */
val Card.links: List<String>
    get() = (if (hasPicture) caption else if (type == Type.note) text else "").split('\n').flatMap { l -> runsOf(l).mapNotNull { it.url } }.distinct()

fun bounds(boxes: List<Box>): Box {
    if (boxes.isEmpty()) return Box(0.0, 0.0, 900.0, 600.0)
    val x = boxes.minOf { it.x }
    val y = boxes.minOf { it.y }
    return Box(x, y, boxes.maxOf { it.right } - x, boxes.maxOf { it.bottom } - y)
}

/** The cards whose middle is in a zone: they move with it, and are tidied inside it. */
fun inside(zone: Card, cards: List<Card>): List<Card> {
    val z = zone.box
    return cards.filter { it.type != Type.zone && z.holds(it.box.middle) }
}

/** The order a wall is read in: rows from the top, each from the left. */
fun reading(slack: Double): (Card, Card) -> Double = { a, b -> if (abs(a.y - b.y) > slack) a.y - b.y else a.x - b.x }

/**
 * Sorted as JavaScript sorts a short list, one put after the other: reading order is no strict order, as a row may lean, and two
 * ways to sort may end differently.
 */
fun <T> List<T>.ordered(compare: (T, T) -> Double): List<T> {
    val done = ArrayList<T>(size)
    for (e in this) {
        var from = 0
        var to = done.size
        while (from < to) {
            val mid = (from + to) / 2
            if (compare(e, done[mid]) < 0) to = mid else from = mid + 1
        }
        done.add(from, e)
    }
    return done
}

/** The line between two cards, from the sides that face each other. */
class Curve(a: Box, b: Box) {
    val from: Point
    val c1: Point
    val c2: Point
    val to: Point

    /** The way the tip points, in radians. */
    val turn: Double

    init {
        val ca = a.middle
        val cb = b.middle
        val flat = maxOf(b.x - a.x - a.w, a.x - b.x - b.w) >= maxOf(b.y - a.y - a.h, a.y - b.y - b.h)
        val s = if ((if (flat) cb.x - ca.x else cb.y - ca.y) < 0) -1.0 else 1.0
        from = if (flat) Point(ca.x + s * a.w / 2, ca.y) else Point(ca.x, ca.y + s * a.h / 2)
        to = if (flat) Point(cb.x - s * (b.w / 2 + 3), cb.y) else Point(cb.x, cb.y - s * (b.h / 2 + 3))
        val k = s * maxOf(26.0, abs(if (flat) to.x - from.x else to.y - from.y) / 2)
        c1 = if (flat) Point(from.x + k, from.y) else Point(from.x, from.y + k)
        c2 = if (flat) Point(to.x - k, to.y) else Point(to.x, to.y - k)
        turn = if (flat) (if (s > 0) 0.0 else PI) else s * PI / 2
    }

    val mid get() = at(0.5)
    fun at(t: Double): Point {
        val u = 1 - t
        val a = u * u * u
        val b = 3 * u * u * t
        val c = 3 * u * t * t
        val d = t * t * t
        return Point(a * from.x + b * c1.x + c * c2.x + d * to.x, a * from.y + b * c1.y + c * c2.y + d * to.y)
    }
    fun distance(p: Point): Double = (0..24).minOf { at(it / 24.0).distance(p) }
}

fun lineAt(lines: List<Line>, box: (String) -> Box?, p: Point, within: Double): Line? {
    var found: Line? = null
    var near = within
    for (l in lines) {
        val c = Curve(box(l.a) ?: continue, box(l.b) ?: continue)
        // The points are sampled, so the reach is at least half the way between two of them.
        val d = c.distance(p)
        if (d < maxOf(near, c.to.distance(c.from) / 48)) {
            found = l
            near = d
        }
    }
    return found
}

/** `upright` for one that goes from top to bottom, at an x. */
data class Guide(val upright: Boolean, val at: Double, val from: Double, val to: Double)
class Snap(val dx: Double, val dy: Double, val guides: List<Guide>)

/** How far to move a box so that it lines up with others, and the lines to show for it. */
fun snap(box: Box, others: List<Box>, reach: Double): Snap {
    val guides = ArrayList<Guide>()
    val parts = doubleArrayOf(0.0, 0.5, 1.0)
    fun along(upright: Boolean): Double {
        val at = if (upright) box.x else box.y
        val size = if (upright) box.w else box.h
        val side = if (upright) box.y else box.x
        val deep = if (upright) box.h else box.w
        var best = reach
        var by = 0.0
        var guide: Guide? = null
        for (o in others) {
            val start = if (upright) o.x else o.y
            val length = if (upright) o.w else o.h
            val other = if (upright) o.y else o.x
            val across = if (upright) o.h else o.w
            for (mine in parts) for (theirs in parts) {
                val to = start + length * theirs
                val d = to - (at + size * mine)
                if (abs(d) >= best) continue
                best = abs(d)
                by = d
                guide = Guide(upright, to, minOf(other, side), maxOf(other + across, side + deep))
            }
        }
        guide?.let(guides::add)
        return by
    }
    val dx = along(true)
    return Snap(dx, along(false), guides)
}

/** Where a nested wall's own coordinates land inside its card: what the card shows is the wall itself, only smaller. */
class Lens(card: Box, content: Box) {
    val m = minOf((card.w - 28) / content.w, (card.h - Metrics.HEAD - 28) / content.h, 1.0)
    val x = card.x + (card.w - content.w * m) / 2 - content.x * m
    val y = card.y + Metrics.HEAD + (card.h - Metrics.HEAD - content.h * m) / 2 - content.y * m
}

/** A drawing's points as a smooth path. */
fun smooth(points: List<Point>): String {
    fun n(v: Double): String = (rounded(v * 10) / 10).let { if (it == Math.rint(it)) it.toLong().toString() else it.toString() }
    fun at(p: Point) = "${n(p.x)} ${n(p.y)}"
    if (points.isEmpty()) return ""
    if (points.size < 3) return "M${at(points.first())}L${at(points.last())}"
    val d = StringBuilder("M${at(points.first())}")
    for (i in 1 until points.size - 1) {
        val (p, q) = points[i] to points[i + 1]
        d.append("Q${at(p)} ${at(Point((p.x + q.x) / 2, (p.y + q.y) / 2))}")
    }
    return d.append("L${at(points.last())}").toString()
}

/** The place nearest to a point where a box lies on no other card, and across the edge of no section. */
fun freeSpot(w: Double, h: Double, near: Point, cards: List<Card>): Point {
    val taken = cards.filter { it.type != Type.zone }.map { it.box }
    val zones = cards.filter { it.type == Type.zone }.map { it.box }
    fun free(p: Box) = zones.none { r ->
        r.meets(p) && (p.x < r.x || p.y < r.y + Metrics.ZONE_TITLE || p.right > r.right || p.bottom > r.bottom)
    } && taken.none { it.meets(p) }
    val start = Point(near.x - w / 2, near.y - h / 2)
    for (ring in 0 until 60) {
        var best: Point? = null
        var far = Double.POSITIVE_INFINITY
        for (i in -ring..ring) for ((dx, dy) in listOf(i to -ring, i to ring, -ring to i, ring to i)) {
            val d = hypot(dx.toDouble(), dy.toDouble())
            val p = Point(start.x + dx * 40, start.y + dy * 40)
            if (d < far && free(Box(p.x, p.y, w, h).grown(16.0))) { best = p; far = d }
        }
        best?.let { return it }
    }
    return start
}
