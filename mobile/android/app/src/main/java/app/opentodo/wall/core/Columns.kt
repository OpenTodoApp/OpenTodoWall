package app.opentodo.wall.core

import kotlin.math.abs

// A column is a section that keeps its cards one under the other, as wide as it is (web/src/board/columns.ts). Each card has its
// place as on the rest of the wall; after every step they are put in order here.

object Column {
    /** The `size` of such a section. */
    const val SIZE = "column"
    const val EDGE = 22.0
    const val TITLE = 66.0
    const val GAP = 12.0
    const val WIDTH = 314.0
    const val LEAST = 130.0
}

/** What a column puts in order: a drawing lies over it, where it was drawn. */
val Card.inOrder get() = type != Type.zone && type != Type.ink

val Card.isColumn get() = type == Type.zone && size == Column.SIZE

/** It as wide as given: what has a shape keeps it, a palette keeps its height, and words find their own. */
fun Card.wide(w: Double) = copy(w = w, h = if (h != 0.0 && type != Type.palette) rounded(h * w / this.w) else h)

/** The cards of a column in order, each in its place, and the column as tall as they need. */
fun stacked(zone: Card, cards: List<Card>): List<Card> {
    var y = zone.y + Column.TITLE
    val placed = cards.map { c ->
        c.wide(zone.w - 2 * Column.EDGE).copy(x = zone.x + Column.EDGE, y = y).also { y += it.height + Column.GAP }
    }
    return listOf(zone.copy(h = maxOf(Column.LEAST, rounded(y - Column.GAP + Column.EDGE - zone.y)))) + placed
}

/**
 * What the columns of a wall make of a step: `after` has the cards it touched as it leaves them, new ones too, and the answer every
 * card that then has another place. A card is in the column it was in, unless it was moved; one that was moved is where its middle is.
 */
fun settled(before: List<Card>, after: List<Card>): List<Card> {
    if (before.none { it.isColumn } && after.none { it.isColumn }) return emptyList()
    val was = before.associateBy { it.id }
    val touchedNow = after.associateBy { it.id }
    val now = before.map { touchedNow[it.id] ?: it } + after.filter { it.id !in was }
    val all = now.filter { it.inOrder && !it.gone }
    val taken = HashSet<String>()
    val made = ArrayList<Card>()
    for (zone in now) {
        if (!zone.isColumn || zone.gone) continue
        val old = was[zone.id]
        val held = old?.box
        val box = zone.box
        var touched = zone.id in touchedNow
        val mine = ArrayList<Pair<Card, Point>>()
        for (c in all) {
            val o = was[c.id]
            val stays = o != null && o.x == c.x && o.y == c.y
            val wasIn = held != null && o != null && held.holds(o.box.middle)
            val isIn = c.id !in taken && if (stays && held != null) wasIn else box.holds(c.box.middle)
            // One that left leaves a gap.
            if (c.id in touchedNow && (isIn || wasIn)) touched = true
            if (!isIn) continue
            taken += c.id
            // One that grew is where it was among the others.
            mine += c to (if (stays) o else c).box.middle
        }
        if (held != null && after.any { c -> c.gone && c.inOrder && was[c.id]?.let { held.holds(it.box.middle) } == true }) touched = true
        if (!touched) continue
        // What becomes a column is read as it stood: in rows.
        val slack = if (old?.isColumn != false) 0.0 else 60.0
        made += stacked(zone, mine.ordered { (_, a), (_, b) -> if (abs(a.y - b.y) > slack) a.y - b.y else a.x - b.x }.map { it.first })
    }
    return made
}

/** The column at a point. */
fun columnAt(cards: List<Card>, p: Point): Card? = cards.firstOrNull { it.isColumn && it.box.holds(p) }

/** The column a card is in, or is. */
fun columnOf(cards: List<Card>, card: Card): Card? = when (card.type) {
    Type.zone -> card.takeIf { it.isColumn }
    Type.ink -> null
    else -> columnAt(cards, card.box.middle)
}
