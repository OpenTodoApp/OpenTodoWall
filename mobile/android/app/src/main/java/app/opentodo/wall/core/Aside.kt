package app.opentodo.wall.core

import java.net.URLDecoder

// What waits beside a wall, the walls others begin from, and links that show their page (web/src/board/Board.ts, room.ts and
// links.ts).

/** Takes cards off the wall, to wait beside it. Sections and walls are places, and stay. */
fun Store.putAside(cards: List<Card>) =
    edit { d -> for (c in cards) if (c.type != Type.zone && c.type != Type.wall && !c.locked) d.card(c.id, "aside" to true) }

/** The same with new ones. */
fun Store.addAside(cards: List<Map<String, Any?>>, wall: String) = edit { d ->
    for (c in cards) d.add(Kind.card, mapOf("w" to 260.0, "x" to 0.0, "y" to 0.0, "z" to 0.0, "gone" to false) + c + mapOf("wall" to wall, "aside" to true))
}

/** Gives one of them its place, where there is room near a point. */
fun Store.putDown(id: String, near: Point) {
    val c = card(id)?.takeIf { it.aside } ?: return
    val r = c.box
    bring(listOf(c), c.wall, freeSpot(r.w, maxOf(r.h, 100.0), near, cardsOf(c.wall)))
}

/** A wall like this one, kept to begin others from. */
fun Store.saveTemplate(wall: String) = edit { d -> d.wall(copyWall(d, wall), "template" to true) }

/** Puts all that is on a template on an empty wall, and gives it its look; its name too, when the wall has none of its own. */
fun Store.begin(wall: String, template: String, named: Boolean) {
    val t = state.walls[template] ?: return
    edit { d ->
        if (named) {
            d.wall(wall, "title" to t.title)
            if (t.icon.isNotEmpty()) d.wall(wall, "icon" to t.icon)
            if (t.color.isNotEmpty()) d.wall(wall, "color" to t.color)
        }
        copyOnto(d, template, wall)
    }
}

/** Gives links what their pages say of themselves, in one step; the cards under those that grow make room. */
fun Store.show(pages: Map<String, Map<String, Any?>>) = edit { d ->
    // One may have been deleted while its page was asked.
    val grown = pages.mapNotNull { (id, fields) ->
        val c = card(id) ?: return@mapNotNull null
        for ((k, v) in fields) d.card(id, k to v)
        fields.entries.fold(c) { now, (k, v) -> now.take(k, v) }
    }
    for (wall in grown.map { it.wall }.toSet()) {
        for ((id, place) in roomFor(cardsOf(wall), grown.filter { it.wall == wall && !it.aside })) d.card(id, place)
    }
}

/** Links show only their names again. */
fun Store.hidePages(links: List<Card>) = edit { d -> for (c in links) d.card(c.id, "picture" to "", "colors" to emptyList<String>()) }

private val address = Regex("^(?i:https?)://(?:[^/?#@]*@)?([^/?#:]+)(?::\\d+)?([^?#]*)")
private val ending = Regex("\\.[A-Za-z0-9_]{2,4}$")
private val dashes = Regex("[-_]+")

/** What a link is called by its address alone. */
fun nameOf(url: String): String {
    val (host, path) = address.find(url)?.destructured ?: return url
    val last = path.split('/').lastOrNull { it.isNotEmpty() } ?: ""
    val said = try { URLDecoder.decode(last.replace("+", "%2B"), "UTF-8") } catch (_: IllegalArgumentException) { last }
    return said.replace(ending, "").replace(dashes, " ").ifEmpty { host.removePrefix("www.") }
}

/** Whether nobody gave a link its name. */
val Card.isUnnamed get() = text.isEmpty() || text == url || text == nameOf(url) || text == headline

/** Whether a page can be asked for its picture. */
val Card.canShow get() = type == Type.link && address.containsMatchIn(url)

/**
 * Where the cards under some that grow go, so that none is covered: down, as little as it takes, and their sections grow with them. What
 * is in a column has its place from it.
 */
fun roomFor(cards: List<Card>, grown: List<Card>): Map<String, Pair<String, Double>> {
    val gap = 20.0
    val zones = cards.filter { it.type == Type.zone }
    val settled = zones.filter { it.isColumn }.flatMap { inside(it, cards) }.mapTo(HashSet()) { it.id }
    val was = cards.associate { it.id to it.box }
    val now = HashMap(was)
    val pushed = HashMap<String, Pair<String, Double>>()
    val waiting = ArrayList(grown.filter { it.id !in settled && it.id in was }.sortedBy { it.y })
    for (c in waiting) now[c.id] = now.getValue(c.id).copy(h = c.height)
    var i = 0
    while (i < waiting.size) {
        val c = waiting[i++]
        val old = was.getValue(c.id)
        val next = now.getValue(c.id)
        for (o in cards) {
            val r = now.getValue(o.id)
            if (o.id == c.id || was.getValue(o.id).y < old.bottom - 1 || o.type == Type.zone || o.locked || o.id in settled || !next.meets(r)) continue
            val y = rounded(next.bottom + gap)
            now[o.id] = r.copy(y = y)
            pushed[o.id] = "y" to y
            waiting += o
        }
    }
    for (z in zones) {
        if (z.isColumn) continue
        val most = inside(z, cards).filter { now[it.id] != was[it.id] }.maxOfOrNull { now.getValue(it.id).bottom + gap } ?: continue
        if (most > z.y + z.h) pushed[z.id] = "h" to rounded(most - z.y)
    }
    return pushed
}
