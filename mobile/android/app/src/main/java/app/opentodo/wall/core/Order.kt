package app.opentodo.wall.core

import kotlin.math.ceil
import kotlin.math.sqrt

// Putting a wall in order, and reading it as a page (web/src/board/tidy.ts, web/src/Page.tsx).

enum class Order { reading, colour }

private const val GAP = 20.0
private const val COLUMN = 270.0

/** Inside a zone: the sides, and the room for its title. */
private const val SIDE = 22.0
private const val TITLE = 66.0

/** Puts cards into columns of equal width, each filled from the shortest one, and says how far down they go. */
private fun pack(cards: List<Card>, order: Order, x: Double, y: Double, width: Double): Pair<List<Card>, Double> {
    val n = rounded((width + GAP) / (COLUMN + GAP)).coerceIn(1.0, maxOf(1, cards.size).toDouble())
    val w = rounded((width - GAP * (n - 1)) / n)
    val columns = DoubleArray(n.toInt()) { y }
    val read = reading(90.0)
    val hues = if (order == Order.colour) cards.associate { it.id to Colour.hueOf(it.colors) } else emptyMap()
    val placed = cards.ordered { a, b ->
        val d = if (order == Order.colour) hues.getValue(a.id) - hues.getValue(b.id) else 0.0
        if (d != 0.0) d else read(a, b)
    }.map { c ->
        val k = columns.indexOfFirst { it == columns.min() }
        val next = c.copy(
            x = x + k * (w + GAP), y = columns[k], w = if (c.size == "big") maxOf(c.w, w) else w,
            // Pictures, drawings and walls keep their shape; a palette keeps its height; text finds its own.
            h = if (c.h != 0.0 && c.type != Type.palette) rounded(c.h * w / c.w) else c.h,
        )
        columns[k] += next.height + GAP
        next
    }
    return placed to if (cards.isEmpty()) y else columns.max() - GAP
}

private fun areaOf(cards: List<Card>) = cards.sumOf { (it.w + GAP) * (it.height + GAP) }

/**
 * The same cards, in order. With a selection only it moves: a zone keeps its place and tidies what is in it. Headlines and drawings
 * stay where the person put them, unless they are chosen.
 */
fun tidy(all: List<Card>, chosen: List<Card>, order: Order): List<Card> {
    fun fill(zone: Card, cards: List<Card>, x: Double, y: Double, w: Double): List<Card> {
        if (zone.isColumn) {
            // By colour the order is another; as one reads, it is the one it has.
            fun moved(c: Card) = c.copy(x = c.x + x - zone.x, y = c.y + y - zone.y)
            val (its, over) = cards.partition { it.inOrder }
            val one = if (order == Order.colour) pack(its, order, x + SIDE, y + TITLE, COLUMN).first else its.map(::moved)
            return settled(emptyList(), listOf(zone.copy(x = x, y = y)) + one) + over.map(::moved)
        }
        val (placed, bottom) = pack(cards, order, x + SIDE, y + TITLE, w - 2 * SIDE)
        return listOf(zone.copy(x = x, y = y, w = w, h = maxOf(140.0, bottom - y + SIDE))) + placed
    }
    val zones = chosen.filter { it.type == Type.zone }
    val loose = chosen.filter { it.type != Type.zone }
    if (chosen.isNotEmpty() && (zones.isNotEmpty() || loose.size > 1)) {
        val done = zones.flatMap { fill(it, inside(it, all), it.x, it.y, it.w) }
        val taken = done.map { it.id }.toSet()
        val rest = loose.filter { it.id !in taken }
        if (rest.size < 2) return done
        val b = bounds(rest.map { it.box })
        return done + pack(rest, order, b.x, b.y, sqrt(areaOf(rest) * 1.6).coerceIn(COLUMN, 2400.0)).first
    }

    val rows = all.filter { it.type == Type.zone }.ordered(reading(200.0))
    val lots = rows.map { inside(it, all) }
    val taken = lots.flatten().map { it.id }.toSet()
    val free = all.filter { it.type != Type.zone && it.type != Type.ink && it.size != "big" && it.id !in taken }
    if (rows.isEmpty()) {
        if (free.isEmpty()) return emptyList()
        val b = bounds(free.map { it.box })
        return pack(free, order, b.x, b.y, sqrt(areaOf(free) * 1.5).coerceIn(560.0, 6000.0)).first
    }
    // The zones stand side by side, each as wide as what is in it asks for, in rows as long as the wall is wide.
    val at = bounds(rows.map { it.box })
    val wide = rows.zip(lots).map { (zone, lot) ->
        if (zone.isColumn) zone.w else ceil(sqrt(lot.size.toDouble())).coerceIn(1.0, 6.0).let { it * COLUMN + (it - 1) * GAP + 2 * SIDE }
    }
    val room = lots.zip(wide).sumOf { (lot, w) -> maxOf(w * 200, areaOf(lot) * 1.3) }
    val most = maxOf(wide.max(), sqrt(room * 1.7))
    val done = ArrayList<Card>()
    var x = at.x
    var y = at.y
    var deep = 0.0
    rows.forEachIndexed { i, zone ->
        val w = wide[i]
        if (x > at.x && x + w > at.x + most) {
            x = at.x
            y += deep + 40
            deep = 0.0
        }
        val cards = fill(zone, lots[i], x, y, w)
        done += cards
        deep = maxOf(deep, cards[0].h)
        x += w + 40
    }
    if (free.isNotEmpty()) {
        val w = (free.size * (COLUMN + GAP) - GAP).coerceIn(COLUMN, maxOf(most, COLUMN))
        done += pack(free, order, at.x, y + deep + 40, w).first
    }
    return done
}

/** A section of a wall as it is read, or what is in none: blocks, where pictures that follow one another make one. */
class Part(val zone: Card?, val blocks: List<List<Card>>)

fun partsOf(cards: List<Card>): List<Part> {
    val taken = HashSet<String>()
    val parts = cards.filter { it.type == Type.zone }.ordered(reading(200.0)).map { zone ->
        Part(zone, blocksOf(inside(zone, cards).filter { taken.add(it.id) }.ordered(reading(60.0))))
    }
    val rest = cards.filter { it.type != Type.zone && it.id !in taken }.ordered(reading(60.0))
    return if (rest.isEmpty()) parts else listOf(Part(null, blocksOf(rest))) + parts
}

private fun blocksOf(cards: List<Card>): List<List<Card>> {
    val blocks = ArrayList<ArrayList<Card>>()
    for (c in cards) if (c.type == Type.image && blocks.lastOrNull()?.first()?.type == Type.image) blocks.last().add(c) else blocks.add(arrayListOf(c))
    return blocks
}
