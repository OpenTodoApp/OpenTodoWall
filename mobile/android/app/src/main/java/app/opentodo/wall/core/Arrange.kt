package app.opentodo.wall.core

// Lining cards up (web/src/board/arrange.ts), and the part of a picture that shows (crop.ts).

/** To an edge or the middle of all of them, or with as much room between them from side to side, or from top to bottom. */
enum class Align { left, centre, right, top, middle, bottom, across, down }

/** Where the cards chosen go. A section takes what is in it along. */
fun aligned(all: List<Card>, chosen: List<Card>, how: Align): Map<String, Point> {
    val within = chosen.filter { it.type == Type.zone }.associate { it.id to inside(it, all) }
    val taken = within.values.flatten().map { it.id }.toSet()
    val units = chosen.filter { it.id !in taken }
    val box = bounds(units.map { it.box })
    val to = LinkedHashMap<String, Point>()
    fun put(c: Card, dx: Double, dy: Double) {
        for (o in listOf(c) + (within[c.id] ?: emptyList())) to[o.id] = Point(rounded(o.x + dx), rounded(o.y + dy))
    }
    if (how == Align.across || how == Align.down) {
        fun at(b: Box) = if (how == Align.across) b.x else b.y
        fun size(b: Box) = if (how == Align.across) b.w else b.h
        // Cards that do not fit beside each other get room.
        val room = if (units.size > 1) (size(box) - units.sumOf { size(it.box) }) / (units.size - 1) else 0.0
        val gap = if (room < 0) 20.0 else room
        var next = at(box)
        for (c in units.ordered { a, b -> at(a.box) - at(b.box) }) {
            val by = next - at(c.box)
            put(c, if (how == Align.across) by else 0.0, if (how == Align.down) by else 0.0)
            next += size(c.box) + gap
        }
        return to
    }
    for (c in units) {
        val r = c.box
        when (how) {
            Align.left -> put(c, box.x - r.x, 0.0)
            Align.centre -> put(c, box.x + box.w / 2 - r.x - r.w / 2, 0.0)
            Align.right -> put(c, box.right - r.x - r.w, 0.0)
            Align.top -> put(c, 0.0, box.y - r.y)
            Align.middle -> put(c, 0.0, box.y + box.h / 2 - r.y - r.h / 2)
            else -> put(c, 0.0, box.bottom - r.y - r.h)
        }
    }
    return to
}

private val WHOLE = Box(0.0, 0.0, 1.0, 1.0)

/** The part of a picture that the card shows, in parts of the whole. */
val Card.part: Box
    get() {
        if (crop.isEmpty()) return WHOLE
        val n = crop.split(' ').map { it.toDoubleOrNull() ?: return WHOLE }
        val ok = n.size >= 4 && n[0] >= 0 && n[1] >= 0 && n[2] >= 0.02 && n[3] >= 0.02 && n[0] + n[2] <= 1.001 && n[1] + n[3] <= 1.001
        return if (ok) Box(n[0], n[1], n[2], n[3]) else WHOLE
    }

/** Where the whole picture would be on the wall, as large as the part that shows. */
val Card.whole: Box get() = part.let { p -> Box(x - p.x * (w / p.w), y - p.y * (h / p.h), w / p.w, h / p.h) }

/** It when it shows a part of its picture: a box in the whole one, as large as that is on the wall. */
fun Card.cropped(all: Box, part: Box): Card {
    val now = listOf(part.x / all.w, part.y / all.h, part.w / all.w, part.h / all.h)
    val isWhole = now[2] > 0.995 && now[3] > 0.995
    val r = if (isWhole) Box(0.0, 0.0, all.w, all.h) else part
    return copy(
        x = rounded(all.x + r.x), y = rounded(all.y + r.y), w = rounded(r.w), h = maxOf(1.0, rounded(r.h)),
        crop = if (isWhole) "" else now.joinToString(" ") { short(rounded(it.coerceIn(0.0, 1.0) * 1e4) / 1e4) },
    )
}

/** A number as JavaScript writes it: no ".0", and no exponent. */
fun short(v: Double): String = java.math.BigDecimal.valueOf(v).stripTrailingZeros().toPlainString()
