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

/** Puts new cards on a wall where there is room, nearest to a point, and returns their ids. */
fun Store.place(cards: List<Map<String, Any?>>, wall: String, near: Point, exactly: Boolean = false): List<String> {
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

/** Leaves cards where they were let go. What is put on another card lies on top of it. */
fun Store.drop(moved: Map<String, Box>, wall: String) {
    val all = cardsOf(wall)
    val rest = all.filter { it.id !in moved && it.type != Type.zone }
    val z = top(wall) + 1
    edit { d ->
        for (c in all) {
            val r = moved[c.id] ?: continue
            d.card(c.id, "x" to rounded(r.x), "y" to rounded(r.y))
            if (c.type != Type.zone && rest.any { it.z >= c.z && it.box.meets(r) }) d.card(c.id, "z" to z)
        }
    }
}

/** How a card is when its corner is pulled: pictures and drawings keep their shape; text finds its own height. */
fun resized(c: Card, dx: Double, dy: Double): Box {
    val r = c.box
    val w = maxOf(if (c.type == Type.ink) 16.0 else 90.0, r.w + dx)
    val h = when {
        c.type == Type.image || c.type == Type.ink || (c.type == Type.file && c.picture.isNotEmpty()) -> c.height * w / c.w
        c.h == 0.0 || c.isWords -> c.copy(w = rounded(w)).height
        else -> maxOf(if (c.type == Type.wall) Metrics.HEAD + 60 else 70.0, r.h + dy)
    }
    return Box(r.x, r.y, w, h)
}

fun Store.resize(c: Card, r: Box) = edit { d ->
    d.card(c.id, "w" to rounded(r.w))
    if (c.h != 0.0) d.card(c.id, "h" to rounded(r.h))
}

fun Store.connect(a: String, b: String, wall: String) {
    if (a == b || linesOf(wall).any { it.a == a && it.b == b }) return
    edit { it.add(Kind.line, mapOf("wall" to wall, "a" to a, "b" to b, "gone" to false)) }
}

/** Takes cards and a line away; the wall behind a wall's card goes with it. */
fun Store.remove(cards: List<Card>, line: String? = null) = edit { d ->
    for (c in cards) {
        d.card(c.id, "gone" to true)
        if (c.type == Type.wall) d.wall(c.to, "gone" to true)
    }
    if (line != null) d.line(line, "gone" to true)
}

fun Store.duplicate(cards: List<Card>, wall: String): List<String> {
    val z = top(wall) + 1
    val now = LinkedHashMap<String, String>()
    edit { d ->
        for (c in cards) {
            val fields = HashMap(c.fields)
            if (c.type == Type.wall) fields["to"] = copyWall(d, c.to)
            fields += mapOf("x" to c.x + 28, "y" to c.y + 28, "z" to z)
            now[c.id] = d.add(Kind.card, fields)
        }
        for (l in linesOf(wall)) {
            d.add(Kind.line, mapOf("wall" to wall, "a" to (now[l.a] ?: continue), "b" to (now[l.b] ?: continue), "text" to l.text, "gone" to false))
        }
    }
    return now.values.toList()
}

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
    val next = tidy(cardsOf(wall), chosen, order)
    edit { d -> for (c in next) d.card(c.id, "x" to c.x, "y" to c.y, "w" to c.w, "h" to c.h) }
}

/** Draws a line of a pen, as a card of its own. */
fun Store.draw(points: List<Point>, wall: String): String? {
    if (points.size < 3) return null
    val r = bounds(points.map { Box(it.x, it.y, 0.0, 0.0) })
    val w = maxOf(8.0, rounded(r.w))
    val h = maxOf(8.0, rounded(r.h))
    val z = top(wall) + 1
    var id: String? = null
    edit { d ->
        id = d.add(Kind.card, mapOf(
            "type" to Type.ink, "wall" to wall, "gone" to false, "x" to rounded(r.x), "y" to rounded(r.y), "w" to w, "h" to h,
            "size" to "${w.toLong()} ${h.toLong()}", "z" to z, "path" to smooth(points.map { Point(it.x - r.x, it.y - r.y) }),
        ))
    }
    return id
}

/** Ticks a box of a note, or a task. */
fun Store.tick(c: Card, source: Int) = edit { d ->
    d.card(c.id, if (c.type == Type.task) "done" to !c.done else "text" to toggleLine(c.text, source))
}

/** Keeps what was written on a card; a note left empty goes away. `fresh` when it was just made: one undo takes it back. */
fun Store.wrote(c: Card, written: String, fresh: Boolean) {
    val text = trimEnd(written).take(100_000)
    val isEmpty = trim(markOf(text)?.let { text.substring(it.length) } ?: if (text in listOf("-", "#", "*", "[ ]")) "" else text).isEmpty()
    edit(join = fresh) { d ->
        when {
            isEmpty -> if (c.type == Type.note || c.type == Type.table || (c.type == Type.task && c.task.isEmpty())) d.card(c.id, "gone" to true)
            c.type == Type.wall -> d.wall(c.to, "title" to trim(text))
            c.type == Type.task -> d.card(c.id, "text" to squeezed(text).take(500))
            else -> d.card(c.id, "text" to text)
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
            "type" to Type.palette, "wall" to c.wall, "colors" to c.colors, "gone" to false, "z" to z, "x" to c.x, "y" to c.y + c.h + 14, "w" to c.w,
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
