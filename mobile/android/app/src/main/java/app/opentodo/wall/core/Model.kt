package app.opentodo.wall.core

// What a wall is made of. Every field is written and merged by itself; the web app's half is web/src/data/model.ts.

enum class Kind { wall, card, line, comment }

/** One field of one thing, as a device wrote it. */
data class Change(
    val id: String, val kind: String, val entity: String, val field: String, val value: Any?, val at: String, val step: String,
    val seq: Long? = null,
) {
    fun json(): Map<String, Any?> =
        mapOf("id" to id, "kind" to kind, "entity" to entity, "field" to field, "value" to value, "at" to at, "step" to step)

    companion object {
        fun of(m: Map<String, Any?>) = Change(
            m["id"] as? String ?: "", m["kind"] as? String ?: "", m["entity"] as? String ?: "", m["field"] as? String ?: "", m["value"],
            m["at"] as? String ?: "", m["step"] as? String ?: "", (m["seq"] as? Double)?.toLong(),
        )
    }
}

/** What a kind of card is. One from a newer version of Wall is kept and shown as such, never changed. */
object Type {
    const val note = "note"
    const val image = "image"
    const val palette = "palette"
    const val link = "link"
    const val zone = "zone"
    const val ink = "ink"
    const val wall = "wall"
    const val task = "task"
    const val file = "file"
    const val table = "table"
    val known = setOf(note, image, palette, link, zone, ink, wall, task, file, table)
}

/** A thing whose fields come one by one. It never changes: taking a value gives another. */
interface Thing {
    val id: String
    val gone: Boolean

    /** The fields a newer version of Wall wrote: a copy has them too. */
    val more: Map<String, Any?>

    /** What a field holds; null for one this app does not know, and that nobody wrote. */
    operator fun get(field: String): Any?
}

data class Wall(
    override val id: String, val title: String = "",
    /** Kept before the others. */
    val pinned: Boolean = false,
    /** Its symbol and its colour, by the names in Badge; "" for those it has by itself. */
    val icon: String = "", val color: String = "",
    /** To begin others from: it is not among the walls one works on. */
    val template: Boolean = false, override val gone: Boolean = false, override val more: Map<String, Any?> = emptyMap(),
) : Thing {
    override fun get(field: String): Any? = when (field) {
        "title" -> title
        "pinned" -> pinned
        "icon" -> icon
        "color" -> color
        "template" -> template
        "gone" -> gone
        else -> more[field]
    }

    /** With a value, unless it has the wrong shape. */
    fun take(field: String, v: Any?): Wall = when (field) {
        "title" -> if (v is String) copy(title = v) else this
        "pinned" -> if (v is Boolean) copy(pinned = v) else this
        "icon" -> if (v is String) copy(icon = v) else this
        "color" -> if (v is String) copy(color = v) else this
        "template" -> if (v is Boolean) copy(template = v) else this
        "gone" -> if (v is Boolean) copy(gone = v) else this
        else -> copy(more = more + (field to v))
    }
}

data class Card(
    override val id: String = "", val wall: String = "", val type: String = Type.note, val x: Double = 0.0, val y: Double = 0.0, val w: Double = 260.0,
    /** 0 for a card as tall as its text. */
    val h: Double = 0.0, val z: Double = 0.0,
    /** Stays where it is, and as it is. */
    val locked: Boolean = false,
    /** Beside its wall, with no place on it yet. */
    val aside: Boolean = false, override val gone: Boolean = false, val text: String = "",
    /** The paper of a note: "", yellow, blue, green or pink. The colour of a drawing: Ink.colours. */
    val color: String = "",
    /** The hash of the picture's file. */
    val picture: String = "",
    /** The hash of the picture as it was before it was made light, where the owner keeps those. `size` is its. */
    val original: String = "",
    /** What stands out in a picture, or a palette: #rrggbb. */
    val colors: List<String> = emptyList(),
    /** The part of the picture that shows, as "x y w h" in parts of the whole, or "" for all of it. `h` is as tall as it. */
    val crop: String = "",
    /** The words under a picture. */
    val caption: String = "", val url: String = "",
    /** The wall a wall's card opens. */
    val to: String = "",
    /** A drawing, as an SVG path in a box of `size`. */
    val path: String = "",
    /** What a drawing was made with: "", fine, broad or marker. */
    val stroke: String = "",
    /** The hash of a file that is not a picture. `text` is its name. */
    val file: String = "",
    /** "big" for a headline; the box of a drawing, as "w h"; the bytes and the kind of a file or an original, as "2400000 pdf". */
    val size: String = "",
    /** A task in OpenTodo, by its id there. */
    val task: String = "", val done: Boolean = false,
    /** Its day, as 2027-01-31, or "". */
    val due: String = "", override val more: Map<String, Any?> = emptyMap(),
) : Thing {
    val isKnown get() = type in Type.known

    override fun get(field: String): Any? = when (field) {
        "wall" -> wall
        "type" -> type
        "x" -> x
        "y" -> y
        "w" -> w
        "h" -> h
        "z" -> z
        "locked" -> locked
        "aside" -> aside
        "gone" -> gone
        "text" -> text
        "color" -> color
        "picture" -> picture
        "original" -> original
        "colors" -> colors
        "crop" -> crop
        "caption" -> caption
        "stroke" -> stroke
        "url" -> url
        "to" -> to
        "path" -> path
        "file" -> file
        "size" -> size
        "task" -> task
        "done" -> done
        "due" -> due
        else -> more[field]
    }

    fun take(field: String, v: Any?): Card = when (field) {
        "x" -> if (v is Number) copy(x = v.toDouble()) else this
        "y" -> if (v is Number) copy(y = v.toDouble()) else this
        "w" -> if (v is Number && v.toDouble() > 0) copy(w = v.toDouble()) else this
        "h" -> if (v is Number) copy(h = v.toDouble()) else this
        "z" -> if (v is Number) copy(z = v.toDouble()) else this
        "gone" -> if (v is Boolean) copy(gone = v) else this
        "done" -> if (v is Boolean) copy(done = v) else this
        "locked" -> if (v is Boolean) copy(locked = v) else this
        "aside" -> if (v is Boolean) copy(aside = v) else this
        "colors" -> if (v is List<*> && v.all { it is String && isColor.matches(it) }) copy(colors = v.map { it as String }) else this
        "wall" -> if (v is String) copy(wall = v) else this
        "type" -> if (v is String) copy(type = v) else this
        "text" -> if (v is String) copy(text = v) else this
        "color" -> if (v is String) copy(color = v) else this
        "picture" -> if (v is String) copy(picture = v) else this
        "original" -> if (v is String) copy(original = v) else this
        "crop" -> if (v is String) copy(crop = v) else this
        "caption" -> if (v is String) copy(caption = v) else this
        "stroke" -> if (v is String) copy(stroke = v) else this
        "url" -> if (v is String) copy(url = v) else this
        "to" -> if (v is String) copy(to = v) else this
        "path" -> if (v is String) copy(path = v) else this
        "file" -> if (v is String) copy(file = v) else this
        "size" -> if (v is String) copy(size = v) else this
        "task" -> if (v is String) copy(task = v) else this
        "due" -> if (v is String) copy(due = v) else this
        else -> copy(more = more + (field to v))
    }

    /** Everything it holds, to write it again as another card. */
    val fields: Map<String, Any?> get() = more + names.associateWith { this[it] }

    /** What a card like this one is made with: what it says, without what a card has anyway. It is not locked, and not aside. */
    val like: Map<String, Any?> get() = fields.filter { (k, v) -> k != "locked" && k != "aside" && (k in always || v != plain[k]) }

    companion object {
        val names = listOf(
            "wall", "type", "x", "y", "w", "h", "z", "locked", "aside", "gone", "text", "color", "picture", "original", "colors", "crop", "caption", "url", "to", "path",
            "stroke", "file", "size", "task", "done", "due",
        )
        private val always = setOf("type", "x", "y", "w", "h", "z", "gone")
        private val plain by lazy { Card("").fields }
        private val isColor = Regex("#[0-9a-f]{6}")

        fun of(fields: Map<String, Any?>, id: String = "") = fields.entries.fold(Card(id)) { c, (k, v) -> c.take(k, v) }
    }
}

data class Line(
    override val id: String, val wall: String = "", val a: String = "", val b: String = "", val text: String = "",
    /** A colour of the pens, or "" for the one lines have. */
    val color: String = "",
    /** "dashed", or "" for a whole line. */
    val style: String = "",
    /** Where its arrows are: "" at the end, "both", or "none". */
    val ends: String = "", override val gone: Boolean = false,
    override val more: Map<String, Any?> = emptyMap(),
) : Thing {
    override fun get(field: String): Any? = when (field) {
        "wall" -> wall
        "a" -> a
        "b" -> b
        "text" -> text
        "color" -> color
        "style" -> style
        "ends" -> ends
        "gone" -> gone
        else -> more[field]
    }

    /** What a line like this one is made with, but for where it goes. */
    val like: Map<String, Any?> get() = mapOf("text" to text, "gone" to false) + mapOf("color" to color, "style" to style, "ends" to ends).filterValues { it.isNotEmpty() }

    fun take(field: String, v: Any?): Line = when (field) {
        "wall" -> if (v is String) copy(wall = v) else this
        "a" -> if (v is String) copy(a = v) else this
        "b" -> if (v is String) copy(b = v) else this
        "text" -> if (v is String) copy(text = v) else this
        "color" -> if (v is String) copy(color = v) else this
        "style" -> if (v is String) copy(style = v) else this
        "ends" -> if (v is String) copy(ends = v) else this
        "gone" -> if (v is Boolean) copy(gone = v) else this
        else -> copy(more = more + (field to v))
    }
}

/** What someone said about a card. */
data class Comment(
    override val id: String, val wall: String = "", val card: String = "", val text: String = "",
    /** Who said it, as they called themselves, and when, in milliseconds. */
    val by: String = "", val at: Double = 0.0,
    /** Whether they came with a link; only the server says so. */
    val guest: Boolean = false,
    /** Settled: nobody waits for an answer. */
    val done: Boolean = false, override val gone: Boolean = false, override val more: Map<String, Any?> = emptyMap(),
) : Thing {
    override fun get(field: String): Any? = when (field) {
        "wall" -> wall
        "card" -> card
        "text" -> text
        "by" -> by
        "when" -> at
        "guest" -> guest
        "done" -> done
        "gone" -> gone
        else -> more[field]
    }

    fun take(field: String, v: Any?): Comment = when (field) {
        "wall" -> if (v is String) copy(wall = v) else this
        "card" -> if (v is String) copy(card = v) else this
        "text" -> if (v is String) copy(text = v) else this
        "by" -> if (v is String) copy(by = v) else this
        "when" -> if (v is Number) copy(at = v.toDouble()) else this
        "guest" -> if (v is Boolean) copy(guest = v) else this
        "done" -> if (v is Boolean) copy(done = v) else this
        "gone" -> if (v is Boolean) copy(gone = v) else this
        else -> copy(more = more + (field to v))
    }
}

/** The things of the walls, as some changes left them. */
class Merged {
    val walls = HashMap<String, Wall>()
    val cards = HashMap<String, Card>()
    val lines = HashMap<String, Line>()
    val comments = HashMap<String, Comment>()
    private val stamps = HashMap<String, HashMap<String, String>>()

    /** Takes a change in, unless a later one holds, and says whether it did. */
    fun apply(c: Change): Boolean {
        val mine = stamps.getOrPut(c.entity) { HashMap() }
        mine[c.field]?.let { if (it >= c.at) return false }
        mine[c.field] = c.at
        when (c.kind) {
            "wall" -> walls[c.entity] = (walls[c.entity] ?: Wall(c.entity)).take(c.field, c.value)
            "card" -> cards[c.entity] = (cards[c.entity] ?: Card(c.entity)).take(c.field, c.value)
            "line" -> lines[c.entity] = (lines[c.entity] ?: Line(c.entity)).take(c.field, c.value)
            "comment" -> comments[c.entity] = (comments[c.entity] ?: Comment(c.entity)).take(c.field, c.value)
            else -> return false // a kind of thing from a newer version of Wall
        }
        return true
    }

    /** Gives changes that already hold a new stamp (Sync.restamp). */
    fun restamp(changes: List<Change>) { for (c in changes) stamps.getOrPut(c.entity) { HashMap() }[c.field] = c.at }

    /** When each thing was last changed: the stamp. To pin a wall is no work on it. */
    fun latest(): Map<String, String> = stamps.mapValues { (_, all) -> all.entries.maxOfOrNull { if (it.key == "pinned") "" else it.value } ?: "" }

    fun at(entity: String, field: String): String? = stamps[entity]?.get(field)

    fun thing(kind: Kind, id: String): Thing? = when (kind) {
        Kind.wall -> walls[id]
        Kind.card -> cards[id]
        Kind.line -> lines[id]
        Kind.comment -> comments[id]
    }
}

/** The cards and lines of each wall that are not gone, the cards from the bottom to the top. */
class OnWalls(state: Merged) {
    private val off = state.cards.values.filter { it.gone || it.aside }.mapTo(HashSet()) { it.id }

    /** What waits beside each wall, the last put there first. */
    val aside: Map<String, List<Card>> = state.cards.values.filter { it.aside && !it.gone }.groupBy { it.wall }
        .mapValues { (_, all) -> all.sortedWith(compareByDescending<Card> { state.at(it.id, "aside") ?: "" }.thenByDescending { it.id }) }
    val cards: Map<String, List<Card>> = state.cards.values.filter { it.id !in off }.groupBy { it.wall }
        .mapValues { (_, all) -> all.sortedWith(compareBy<Card> { it.type != Type.zone }.thenBy { it.z }.thenBy { it.id }) }
    val lines: Map<String, List<Line>> = state.lines.values
        .filter { !it.gone && it.a !in off && it.b !in off }.groupBy { it.wall }
        .mapValues { (_, all) -> all.sortedBy { it.id } }
    val comments: Map<String, List<Comment>> = state.comments.values.filter { !it.gone && it.text.isNotEmpty() }
        .mapNotNull { c -> state.cards[c.card]?.takeIf { it.id !in off }?.let { it.wall to c } }.groupBy({ it.first }, { it.second })
        .mapValues { (_, all) -> all.sortedWith(compareBy({ it.at }, { it.id })) }
}
