package app.opentodo.wall.core

import kotlin.math.ceil
import kotlin.math.sqrt

// What a person does to the cards of a wall, each as one step (web/src/board/Board.ts).

private fun Store.top(wall: String) = cardsOf(wall).maxOfOrNull { it.z }?.coerceAtLeast(0.0) ?: 0.0

/** Cards, with what is in the zones among them. */
fun Store.carried(cards: List<Card>, wall: String): List<Card> {
    val all = cardsOf(wall)
    val ids = cards.map { it.id }.toHashSet()
    for (z in cards) if (z.type == Type.zone) ids += inside(z, all).map { it.id }
    return all.filter { it.id in ids }
}

/**
 * Puts new cards on a wall where there is room, nearest to a point, and returns their ids. In a column they go to its end, or after one
 * of its cards.
 */
fun Store.place(
    cards: List<Map<String, Any?>>, wall: String, near: Point, exactly: Boolean = false, column: Card? = null, after: Card? = null,
): List<String> {
    if (cards.isEmpty()) return emptyList()
    val made = cards.map { Card.of(it) }
    // A few come side by side; the person tidies them, or leaves them.
    val columns = ceil(sqrt(made.size.toDouble())).toInt()
    val wide = made.maxOf { it.w } + 20
    val ends = DoubleArray(columns)
    val boxes = made.mapIndexed { i, c ->
        val k = if (made.size < 4) i % columns else ends.indexOfFirst { it == ends.min() }
        Box(k * wide, ends[k], c.w, maxOf(c.height, 1.0)).also { ends[k] += it.h + 20 }
    }
    val all = bounds(boxes)
    val corner = if (exactly) Point(near.x - all.w / 2, near.y - minOf(all.h / 2, 200.0)) else freeSpot(all.w, maxOf(all.h, 100.0), near, cardsOf(wall))
    val z = top(wall)
    val ids = ArrayList<String>()
    val into = column ?: if (exactly) columnAt(cardsOf(wall), near) else null
    if (into != null) {
        val end = if (exactly) near.y else minOf(into.box.bottom, after?.box?.bottom ?: Double.MAX_VALUE) - 1
        edit { d ->
            made.forEachIndexed { i, c ->
                // Just above where they go: the column puts them in order.
                val next = c.wide(into.w - 2 * Column.EDGE)
                ids += d.add(Kind.card, cards[i] + mapOf(
                    "wall" to wall, "gone" to false, "z" to z + 1 + i, "w" to next.w, "h" to next.h, "x" to into.x + Column.EDGE,
                    "y" to end - next.height / 2 + (i - made.size) / 100.0,
                ))
            }
        }
        return ids
    }
    edit { d ->
        cards.forEachIndexed { i, fields ->
            ids += d.add(
                Kind.card, fields + mapOf(
                    "wall" to wall, "gone" to false, "z" to if (made[i].type == Type.zone) 0.0 else z + 1 + i,
                    "x" to rounded(corner.x + boxes[i].x), "y" to rounded(corner.y + boxes[i].y),
                ),
            )
        }
    }
    return ids
}

/** A new wall, as a card on this one. */
fun Store.placeWall(title: String, wall: String, near: Point): String {
    val p = freeSpot(380.0, 270.0, near, cardsOf(wall))
    val z = top(wall) + 1
    var id = ""
    edit { d ->
        val to = d.add(Kind.wall, mapOf("title" to title, "gone" to false))
        id = d.add(Kind.card, mapOf(
            "type" to Type.wall, "wall" to wall, "to" to to, "gone" to false, "z" to z, "w" to 380.0, "h" to 270.0, "x" to rounded(p.x), "y" to rounded(p.y),
        ))
    }
    return id
}

/** A section around some cards, or an empty one. */
fun Store.placeZone(title: String, around: List<Card>, wall: String, near: Point): String {
    val cards = around.filter { it.type != Type.zone }
    val r = if (cards.isNotEmpty()) bounds(cards.map { it.box }) else freeSpot(624.0, 418.0, near, cardsOf(wall)).let { Box(it.x + 22, it.y + 66, 580.0, 330.0) }
    var id = ""
    edit { d ->
        id = d.add(Kind.card, mapOf(
            "type" to Type.zone, "wall" to wall, "text" to title, "gone" to false, "x" to rounded(r.x - 22), "y" to rounded(r.y - 66),
            "w" to rounded(r.w + 44), "h" to rounded(r.h + 88),
        ))
    }
    return id
}

/** A column of some cards, or an empty one. */
fun Store.placeColumn(title: String, of: List<Card>, wall: String, near: Point): String {
    val cards = of.filter { it.inOrder }.ordered(reading(60.0))
    val at = if (cards.isEmpty()) freeSpot(Column.WIDTH, Column.LEAST, near, cardsOf(wall))
    else bounds(cards.map { it.box }).let { Point(it.x - Column.EDGE, it.y - Column.TITLE) }
    val zone = Card(
        newId(), wall, Type.zone, rounded(at.x), rounded(at.y), Column.WIDTH, Column.LEAST, text = title, size = Column.SIZE,
    )
    edit { d ->
        d.add(Kind.card, zone.fields, zone.id)
        stacked(zone, cards).drop(1).forEachIndexed { i, c ->
            d.card(c.id, "x" to c.x, "w" to c.w, "h" to c.h, "y" to zone.y + Column.TITLE + i / 100.0 - c.height / 2)
        }
    }
    return zone.id
}

/** Makes a column of a section, or a section of a column. */
fun Store.turn(zone: Card) = edit { d ->
    if (zone.isColumn) d.card(zone.id, "size" to "") else d.card(zone.id, "size" to Column.SIZE, "w" to if (zone.w > 460) Column.WIDTH else zone.w)
}

/** The column that would take these cards at a point. */
fun Store.columnUnder(cards: List<Card>, at: Point, wall: String): Card? =
    if (cards.any { it.type == Type.zone } || cards.none { it.inOrder }) null else columnAt(cardsOf(wall), at)

/** Cards that are held, as they would be if they were let go: over a column they are as wide as it. */
fun Store.held(cards: List<Card>, dx: Double, dy: Double, at: Point, wall: String): List<Card> {
    val into = columnUnder(cards, at, wall)
    return cards.map { c ->
        val now = c.copy(x = c.x + dx, y = c.y + dy)
        if (into == null || !c.inOrder) return@map now
        val mid = now.box.middle.y.coerceIn(into.y + 1, into.y + into.h - 1)
        now.wide(into.w - 2 * Column.EDGE).let { it.copy(x = into.x + Column.EDGE, y = mid - it.height / 2) }
    }
}

/** Leaves cards where they were let go. What is put on another card lies on top of it. */
fun Store.drop(lands: List<Card>, wall: String) {
    val ids = lands.mapTo(HashSet()) { it.id }
    val rest = cardsOf(wall).filter { it.id !in ids && it.type != Type.zone }
    val z = top(wall) + 1
    edit { d ->
        for (c in lands) {
            val r = c.box
            d.card(c.id, "x" to rounded(r.x), "y" to rounded(r.y), "w" to c.w, "h" to c.h)
            if (c.type != Type.zone && rest.any { it.z >= c.z && it.box.meets(r) }) d.card(c.id, "z" to z)
        }
    }
}

// Arranging

/** Lines cards up, or spreads them evenly. */
fun Store.align(cards: List<Card>, how: Align, wall: String) =
    edit { d -> for ((id, p) in aligned(cardsOf(wall), cards, how)) d.card(id, "x" to p.x, "y" to p.y) }

/** Puts cards on top of the others, or under them. */
fun Store.layer(cards: List<Card>, front: Boolean, wall: String) {
    val z = if (front) top(wall) + 1 else cardsOf(wall).fold(0.0) { z, c -> minOf(z, c.z) } - cards.size
    edit { d -> cards.sortedBy { it.z }.forEachIndexed { i, c -> d.card(c.id, "z" to z + i) } }
}

/** Keeps cards where they are, or lets them go. */
fun Store.lock(cards: List<Card>) {
    val locked = !cards.all { it.locked }
    edit { d -> for (c in cards) d.card(c.id, "locked" to locked) }
}

/** The paper of notes, or the colour of drawings. */
fun Store.colour(cards: List<Card>, type: String, color: String) =
    edit { d -> for (c in cards) if (c.type == type && !c.locked) d.card(c.id, "color" to color) }

/** How a card is when its corner is pulled: pictures and drawings keep their shape; text finds its own height. */
fun resized(c: Card, dx: Double, dy: Double): Box {
    val r = c.box
    val w = maxOf(if (c.type == Type.ink) 16.0 else 90.0, r.w + dx)
    val h = when {
        c.type == Type.image || c.type == Type.ink || c.hasPicture -> c.copy(w = w, h = (if (c.h == 0.0) 120.0 else c.h) * w / c.w).height
        c.h == 0.0 || c.isWords -> c.copy(w = rounded(w)).height
        else -> maxOf(if (c.type == Type.wall) Metrics.HEAD + 60 else 70.0, r.h + dy)
    }
    return Box(r.x, r.y, w, h)
}

fun Store.resize(c: Card, r: Box) = edit { d ->
    d.card(c.id, "w" to rounded(r.w))
    if (c.h != 0.0) d.card(c.id, "h" to rounded(if (c.hasPicture) c.h * r.w / c.w else r.h))
}

fun Store.connect(a: String, b: String, wall: String) {
    if (a == b || linesOf(wall).any { it.a == a && it.b == b }) return
    edit { it.add(Kind.line, mapOf("wall" to wall, "a" to a, "b" to b, "gone" to false)) }
}

/** Takes cards and a line away; the wall behind a wall's card goes with it. */
fun Store.remove(cards: List<Card>, line: String? = null) = edit { d ->
    for (c in cards) {
        if (c.locked) continue
        d.card(c.id, "gone" to true)
        if (c.type == Type.wall) d.wall(c.to, "gone" to true)
    }
    if (line != null) d.line(line, "gone" to true)
}

/** Copies of cards beside them. */
fun Store.duplicate(cards: List<Card>, wall: String): List<String> =
    if (cards.isEmpty()) emptyList() else bounds(cards.map { it.box }).let { copies(cards, wall, Point(it.x + 28, it.y + 28)) }

/** Whether a wall's card may go on a wall: not on its own, nor on one inside it. */
private fun Store.mayGo(c: Card, wall: String) = c.type != Type.wall || c.to !in trail(wall)

/** New cards like these on a wall, as they stand to one another, the first corner at a point, with the lines between them. */
fun Store.copies(cards: List<Card>, wall: String, at: Point): List<String> {
    val go = cards.filter { mayGo(it, wall) }.sortedBy { it.z }
    if (go.isEmpty()) return emptyList()
    val from = bounds(go.map { it.box })
    val z = top(wall) + 1
    val now = LinkedHashMap<String, String>()
    edit { d ->
        go.forEachIndexed { i, c ->
            val fields = HashMap(c.like)
            if (c.type == Type.wall) fields["to"] = copyWall(d, c.to)
            fields += mapOf("wall" to wall, "gone" to false, "x" to rounded(at.x + c.x - from.x), "y" to rounded(at.y + c.y - from.y), "z" to z + i)
            now[c.id] = d.add(Kind.card, fields)
        }
        for (l in state.lines.values) {
            if (!l.gone) d.add(Kind.line, l.like + mapOf("wall" to wall, "a" to (now[l.a] ?: continue), "b" to (now[l.b] ?: continue)))
        }
    }
    return now.values.toList()
}

/** Cards that were cut are back, on this wall: the same ones, with their history and what was said about them. */
fun Store.bring(cards: List<Card>, wall: String, at: Point): List<String> {
    val go = cards.filter { mayGo(it, wall) }.sortedBy { it.z }
    if (go.isEmpty()) return emptyList()
    val from = bounds(go.map { it.box })
    val ids = go.map { it.id }
    val z = top(wall) + 1
    edit { d ->
        go.forEachIndexed { i, c ->
            d.card(c.id, "wall" to wall, "gone" to false, "aside" to false, "x" to rounded(at.x + c.x - from.x), "y" to rounded(at.y + c.y - from.y), "z" to z + i)
            if (c.type == Type.wall) d.wall(c.to, "gone" to false)
        }
        for (l in state.lines.values) if (!l.gone && l.a in ids && l.b in ids) d.line(l.id, "wall" to wall)
    }
    return ids
}

/** Cards as words, for any other app. A table on its own goes as cells, which a spreadsheet takes. */
fun Store.wordsOf(cards: List<Card>): String = cards.ordered(reading(60.0)).map { c ->
    when (c.type) {
        Type.table -> if (cards.size > 1) TableText.markdown(c.text) else c.text
        Type.task -> if (cards.size > 1) "[${if (c.done) "x" else " "}] ${c.text}" else c.text
        Type.link -> if (cards.size > 1 && c.text.isNotEmpty()) "${bare(c.text)}\n${c.url}" else c.url
        Type.palette -> c.colors.joinToString(" ")
        Type.wall -> title(c.to)
        Type.image -> listOf(c.caption.ifEmpty { c.text }, c.url).filter { it.isNotEmpty() }.joinToString("\n")
        Type.ink -> ""
        else -> bare(c.text)
    }
}.filter { it.isNotEmpty() }.joinToString("\n\n")

/** Turns a line the other way. */
fun Store.turn(line: Line) = edit { it.line(line.id, "a" to line.b, "b" to line.a) }

/** Takes cards to another wall, below what is there, keeping their places beside each other. */
fun Store.move(chosen: List<Card>, from: String, to: String) {
    val cards = carried(chosen, from).filter { it.type != Type.wall || it.to !in trail(to) }
    if (cards.isEmpty() || from == to) return
    val mine = bounds(cards.map { it.box })
    val there = cardsOf(to)
    val corner = if (there.isEmpty()) Point(0.0, 0.0) else bounds(there.map { it.box }).let { Point(it.x, it.bottom + 60) }
    val ids = cards.map { it.id }.toSet()
    val z = top(to) + 1
    edit { d ->
        cards.forEachIndexed { i, c ->
            d.card(c.id, "wall" to to, "x" to rounded(corner.x + c.x - mine.x), "y" to rounded(corner.y + c.y - mine.y), "z" to z + i)
        }
        for (l in linesOf(from)) {
            if (l.a in ids && l.b in ids) d.line(l.id, "wall" to to) else if (l.a in ids || l.b in ids) d.line(l.id, "gone" to true)
        }
    }
}

/** Puts a wall, or what is chosen on it, in order. */
fun Store.tidyUp(wall: String, chosen: List<Card> = emptyList(), order: Order = Order.reading) {
    val next = tidy(cardsOf(wall).filter { !it.locked }, chosen.filter { !it.locked }, order)
    edit { d -> for (c in next) d.card(c.id, "x" to c.x, "y" to c.y, "w" to c.w, "h" to c.h) }
}

/** Shows another part of a picture: a box in the whole one, as large as that is on the wall. */
fun Store.crop(c: Card, part: Box) {
    val n = c.cropped(c.whole, part)
    edit { it.card(c.id, "x" to n.x, "y" to n.y, "w" to n.w, "h" to n.h, "crop" to n.crop) }
}

/** Draws a line of a pen, as a card of its own. */
fun Store.draw(points: List<Point>, wall: String, color: String = "", stroke: String = ""): String? {
    if (points.size < 3) return null
    val r = bounds(points.map { Box(it.x, it.y, 0.0, 0.0) })
    val w = maxOf(8.0, rounded(r.w))
    val h = maxOf(8.0, rounded(r.h))
    val z = top(wall) + 1
    var id: String? = null
    edit { d ->
        id = d.add(Kind.card, mapOf(
            "type" to Type.ink, "color" to color, "stroke" to stroke, "wall" to wall, "gone" to false, "x" to rounded(r.x), "y" to rounded(r.y), "w" to w, "h" to h,
            "size" to "${w.toLong()} ${h.toLong()}", "z" to z, "path" to smooth(points.map { Point(it.x - r.x, it.y - r.y) }),
        ))
    }
    return id
}

/** Ticks a box of a note, or a task. */
fun Store.tick(c: Card, source: Int) = edit { d ->
    d.card(c.id, if (c.type == Type.task) "done" to !c.done else "text" to toggleLine(c.text, source))
}

/** What is written on a card: its name, the words under a picture, or its words. */
fun Store.words(c: Card) = if (c.type == Type.wall) title(c.to) else if (c.hasPicture) c.caption else c.text

/**
 * Keeps what was written on a card, which said `before`; a note left empty goes away. What someone else wrote meanwhile stays. `fresh`
 * when it was just made: one undo takes it back.
 */
fun Store.wrote(id: String, written: String, before: String, fresh: Boolean) {
    val c = card(id) ?: return
    val text = trimEnd(written).take(100_000)
    val isEmpty = trim(markOf(text)?.let { text.substring(it.length) } ?: if (text in listOf("-", "#", "*", "[ ]")) "" else text).isEmpty()
    if (text == trimEnd(before) && !isEmpty) return
    edit(join = fresh) { d ->
        when {
            c.hasPicture -> d.card(id, "caption" to trim(text).take(2000))
            isEmpty -> if (c.type == Type.note || c.type == Type.table || (c.type == Type.task && c.task.isEmpty())) d.card(id, "gone" to true)
            c.type == Type.wall -> d.wall(c.to, "title" to trim(text))
            c.type == Type.task -> d.card(id, "text" to squeezed(text).take(500))
            c.type == Type.note || c.type == Type.table -> d.card(id, "text" to merge(trimEnd(before), text, trimEnd(c.text)))
            else -> d.card(id, "text" to text)
        }
    }
}

/** The boxes of a note, as tasks under what is left of it. */
fun Store.makeTasks(c: Card): List<String> {
    val (tasks, rest) = tasksIn(c.text)
    if (c.type != Type.note || tasks.isEmpty()) return emptyList()
    var y = c.y + if (rest.isEmpty()) 0.0 else c.copy(text = rest).height + 10
    val z = top(c.wall) + 1
    val ids = ArrayList<String>()
    edit { d ->
        d.card(c.id, if (rest.isEmpty()) "gone" to true else "text" to rest)
        tasks.forEachIndexed { i, (text, done) ->
            ids += d.add(Kind.card, mapOf(
                "type" to Type.task, "wall" to c.wall, "text" to text, "done" to done, "gone" to false, "w" to c.w, "x" to rounded(c.x),
                "y" to rounded(y), "z" to z + i,
            ))
            y += c.copy(type = Type.task, text = text, size = "").height + 10
        }
    }
    return ids
}

/** The colours of a picture, as a card under it. */
fun Store.palette(c: Card): String? {
    if (c.colors.isEmpty()) return null
    val z = top(c.wall) + 1
    var id: String? = null
    edit { d ->
        id = d.add(Kind.card, mapOf(
            "type" to Type.palette, "wall" to c.wall, "colors" to c.colors, "gone" to false, "z" to z, "x" to c.x, "y" to c.y + c.height + 14, "w" to c.w,
            "h" to 100.0,
        ))
    }
    return id
}

/**
 * Puts new cards in the section with a name on a wall, making it below everything when it is not there, as the server does with
 * what a phone sends. Returns their ids.
 */
fun Store.land(cards: List<Map<String, Any?>>, wall: String, section: String): List<String> {
    val width = 260.0
    val gap = 20.0
    val edge = 22.0
    val now = cardsOf(wall)
    val fresh = cards.map { Card.of(it) }
    val zone = now.firstOrNull { it.type == Type.zone && trim(it.text).equals(trim(section), ignoreCase = true) }
    val all = bounds(now.map { it.box })
    val n = zone?.let { maxOf(1, ((it.w - 2 * edge + gap) / (width + gap)).toInt()) } ?: minOf(maxOf(1, fresh.size), 2)
    val box = zone?.box ?: Box(if (now.isEmpty()) 0.0 else all.x, if (now.isEmpty()) 0.0 else all.bottom + 60, n * (width + gap) - gap + 2 * edge, 0.0)
    val start = (zone?.let { inside(it, now) } ?: emptyList()).fold(box.y + 66) { y, c -> maxOf(y, c.box.bottom + gap) }
    val ends = DoubleArray(n) { start }
    val ids = ArrayList<String>()
    edit { d ->
        val w = minOf(width, maxOf(90.0, box.w - 2 * edge))
        val top = now.maxOfOrNull { it.z }?.coerceAtLeast(0.0) ?: 0.0
        fresh.forEachIndexed { i, c ->
            val k = ends.indexOfFirst { it == ends.min() }
            val made = c.copy(w = w, h = if (c.h > 0) rounded(c.h * w / c.w) else 0.0)
            val fields = HashMap(cards[i])
            fields += mapOf("x" to rounded(box.x + edge + k * (w + gap)), "y" to rounded(ends[k]), "w" to rounded(w), "z" to top + 1 + i, "wall" to wall, "gone" to false)
            if (c.h > 0) fields["h"] = made.h
            ids += d.add(Kind.card, fields)
            ends[k] += made.height + gap
        }
        val bottom = ends.max() - gap + edge
        if (zone == null) {
            d.add(Kind.card, mapOf(
                "type" to Type.zone, "wall" to wall, "text" to section, "gone" to false, "x" to rounded(box.x), "y" to rounded(box.y), "w" to box.w,
                "h" to rounded(bottom - box.y),
            ))
            return@edit
        }
        val more = bottom - box.bottom
        if (more <= 0) return@edit
        d.card(zone.id, "h" to rounded(box.h + more))
        for (c in now) if (c.id != zone.id && c.y >= box.bottom) d.card(c.id, "y" to rounded(c.y + more))
    }
    return ids
}
