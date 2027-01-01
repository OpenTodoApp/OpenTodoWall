package app.opentodo.wall.core

import java.text.Normalizer
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/** One field that a step writes. */
data class Write(val kind: Kind, val entity: String, val field: String, val value: Any?) {
    val place get() = entity to field
}

/** Collects what one step writes. */
class Draft {
    val writes = ArrayList<Write>()
    fun add(kind: Kind, fields: Map<String, Any?>, id: String = newId()): String {
        put(kind, id, fields)
        return id
    }
    fun card(id: String, vararg fields: Pair<String, Any?>) = put(Kind.card, id, fields.toMap())
    fun line(id: String, vararg fields: Pair<String, Any?>) = put(Kind.line, id, fields.toMap())
    fun wall(id: String, vararg fields: Pair<String, Any?>) = put(Kind.wall, id, fields.toMap())
    fun comment(id: String, vararg fields: Pair<String, Any?>) = put(Kind.comment, id, fields.toMap())
    private fun put(kind: Kind, id: String, fields: Map<String, Any?>) { for ((f, v) in fields) writes.add(Write(kind, id, f, v)) }
}

/**
 * The walls, as this device knows them (web/src/data/store.ts). Every write is a step: applied at once, kept on the device, sent when
 * there is a network, and undone as one. Used from one thread, the screen's; `disk` is the one thread that keeps.
 */
class Store(val kept: Kept, val clock: Clock, private val scope: CoroutineScope, private val disk: CoroutineDispatcher) {
    val state = Merged()

    /** Goes up with every change; `onChange` tells. */
    var version = 0
        private set
    var onChange: () -> Unit = {}

    /** Set while the device cannot keep a change: its storage is full. */
    var broken = false
        private set

    /** What was done here and the device does not keep yet: for a moment, or for as long as it cannot. */
    var unkept: List<Change> = emptyList()
        private set
    private var retry: Job? = null

    /** Told after this device wrote something. */
    var onWrite: () -> Unit = {}
    val canUndo get() = undos.isNotEmpty()
    val canRedo get() = redos.isNotEmpty()

    /** One thing a person did: what it wrote, and what was there before. */
    private class Step(val id: String, val before: List<Write>, val after: List<Write>)
    private val undos = ArrayList<Step>()
    private val redos = ArrayList<Step>()
    private var saving: Job? = null

    companion object {
        suspend fun open(kept: Kept, scope: CoroutineScope, disk: CoroutineDispatcher, now: () -> Long = System::currentTimeMillis): Store {
            val (device, held) = withContext(disk) {
                (kept.about("device") ?: newId().also { kept.setAbout("device", it) }) to kept.held()
            }
            return Store(kept, Clock(device, now), scope, disk).apply { take(held) }
        }

        private fun joined(s: Step, before: List<Write>, after: List<Write>): Step {
            val was = s.before.map { it.place }.toSet()
            val now = after.map { it.place }.toSet()
            return Step(s.id, s.before + before.filter { it.place !in was }, s.after.filter { it.place !in now } + after)
        }

        private fun isNothing(s: Step): Boolean {
            fun gone(l: List<Write>) = l.filter { it.field == "gone" && it.value == true }.map { it.entity }.toSet()
            val never = gone(s.before) intersect gone(s.after)
            return s.after.all { it.entity in never }
        }
    }

    suspend fun <T> onDisk(what: (Kept) -> T): T = withContext(disk) { what(kept) }

    private fun tell() {
        version++
        onChange()
    }

    /** Takes in changes from elsewhere. */
    fun take(changes: List<Change>) {
        var news = false
        for (c in changes) {
            clock.see(c.at)
            news = state.apply(c) || news
        }
        if (news) tell()
    }

    /**
     * Does one step. Fields that would not change are left out; a step that changes nothing is none. With `join` it is part of the
     * last step: a note and its first words are written, and undone, as one.
     */
    fun edit(join: Boolean = false, make: (Draft) -> Unit) {
        val writes = Draft().also(make).also(::settle).writes
        val last = HashMap<Pair<String, String>, Int>()
        writes.forEachIndexed { i, w -> last[w.place] = i }
        fun now(w: Write) = state.thing(w.kind, w.entity)
        fun same(a: Any?, b: Any?) = if (a is Number && b is Number) a.toDouble() == b.toDouble() else a == b
        val after = writes.filterIndexedTo(ArrayList()) { i, w -> last[w.place] == i && (now(w) == null || !same(now(w)!![w.field], w.value)) }
        if (after.isEmpty()) return
        val before = ArrayList<Write>()
        val fresh = LinkedHashMap<String, Kind>()
        for (w in after) {
            if (now(w) == null) fresh[w.entity] = w.kind
            before.add(now(w)?.let { w.copy(value = it[w.field] ?: w.value) } ?: w)
        }
        // What did not exist before is gone after an undo; its other fields stay, for a redo.
        before.removeAll { it.field == "gone" && it.entity in fresh }
        val said = after.filter { it.field == "gone" }.map { it.entity }.toSet()
        for ((id, kind) in fresh) {
            before.add(Write(kind, id, "gone", true))
            if (id !in said) after.add(Write(kind, id, "gone", false))
        }
        redos.clear()
        val open = if (join) undos.removeLastOrNull() else null
        val step = open?.let { joined(it, before, after) } ?: Step(newId(), before, after)
        // A card made and taken away in one step leaves nothing to undo.
        if (open == null || !isNothing(step)) undos.add(step)
        if (undos.size > 200) undos.removeAt(0)
        write(after, step.id)
    }

    /** Keeps the columns in order: adds to a step the places of what is in them. */
    private fun settle(d: Draft) {
        val after = LinkedHashMap<String, Card>()
        for (w in d.writes) if (w.kind == Kind.card) after[w.entity] = (after[w.entity] ?: state.cards[w.entity] ?: Card(w.entity)).take(w.field, w.value)
        for (wall in after.values.flatMap { listOfNotNull(it.wall, state.cards[it.id]?.wall) }.toSet()) {
            val here = after.values.mapNotNull { if (it.wall == wall && !it.aside) it else if (state.cards[it.id]?.wall == wall) it.copy(gone = true) else null }
            for (c in settled(cardsOf(wall), here)) d.card(c.id, "x" to c.x, "y" to c.y, "w" to c.w, "h" to c.h)
        }
    }

    fun undo() {
        val step = undos.removeLastOrNull() ?: return
        redos.add(step)
        write(step.before, newId())
    }

    fun redo() {
        val step = redos.removeLastOrNull() ?: return
        undos.add(step)
        write(step.after, newId())
    }

    private fun write(writes: List<Write>, step: String) {
        val changes = writes.map { Change(newId(), it.kind.name, it.entity, it.field, it.value, clock.stamp(), step) }
        for (c in changes) state.apply(c)
        tell()
        unkept = unkept + changes
        keep()
    }

    private fun keep() {
        retry?.cancel()
        val before = saving
        saving = scope.launch {
            before?.join()
            val now = unkept
            if (now.isEmpty()) return@launch
            try {
                withContext(disk) { kept.keep(now, mine = true) }
                keeps(now)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                if (!broken) {
                    broken = true
                    tell()
                }
                retry = scope.launch {
                    delay(10_000)
                    scope.launch { keep() }
                }
            }
            onWrite()
        }
    }

    /** These changes are safe: on the device, or with the server when the device has no room (Sync). */
    fun keeps(changes: List<Change>) {
        val ids = changes.mapTo(HashSet()) { it.id }
        unkept = unkept.filter { it.id !in ids }
        if (unkept.isNotEmpty() || !broken) return
        broken = false
        tell()
    }

    /** Ends once everything done so far is kept on the device. */
    suspend fun settled() { saving?.join() }

    /** A copy of a wall with all that is on it, the walls in it too; what was said about it stays with the first. */
    fun copyWall(d: Draft, wall: String, title: String? = null, seen: List<String> = emptyList()): String {
        val look = state.walls[wall]?.let { mapOf("icon" to it.icon, "color" to it.color).filterValues { v -> v.isNotEmpty() } } ?: emptyMap()
        val copy = d.add(Kind.wall, look + mapOf("title" to (title ?: title(wall)), "gone" to false))
        copyOnto(d, wall, copy, seen)
        return copy
    }

    /** Puts what is on a wall on another one too. */
    fun copyOnto(d: Draft, wall: String, copy: String, seen: List<String> = emptyList()) {
        val now = HashMap<String, String>()
        for (c in cardsOf(wall)) {
            val fields = HashMap(c.like)
            if (c.type == Type.wall) {
                if (c.to in seen || c.to == wall) continue
                fields["to"] = copyWall(d, c.to, seen = seen + wall)
            }
            fields["wall"] = copy
            now[c.id] = d.add(Kind.card, fields)
        }
        for (l in linesOf(wall)) {
            d.add(Kind.line, l.like + mapOf("wall" to copy, "a" to (now[l.a] ?: continue), "b" to (now[l.b] ?: continue)))
        }
    }

    // What is on the walls

    private var onAt = -1
    private var onNow = OnWalls(state)
    private var doorsNow: Map<String, Card> = emptyMap()
    private fun look(): OnWalls {
        if (onAt != version) {
            onAt = version
            onNow = OnWalls(state)
            // The same one each time, should there be two.
            doorsNow = state.cards.values.filter { it.type == Type.wall && it.to.isNotEmpty() && !it.gone }.sortedByDescending { it.id }.associateBy { it.to }
        }
        return onNow
    }

    fun card(id: String): Card? = state.cards[id]?.takeIf { !it.gone }
    fun cardsOf(wall: String): List<Card> = look().cards[wall] ?: emptyList()
    /** What waits beside a wall, the last put there first. */
    fun asideOf(wall: String): List<Card> = look().aside[wall] ?: emptyList()
    fun linesOf(wall: String): List<Line> = look().lines[wall] ?: emptyList()

    /** What was said about the cards of a wall that are there, the oldest first. */
    fun commentsOf(wall: String): List<Comment> = look().comments[wall] ?: emptyList()
    fun title(wall: String): String = state.walls[wall]?.title ?: ""

    /** The card that opens a wall from another, if there is one that is not gone. */
    fun door(wall: String): Card? { look(); return doorsNow[wall] }

    /** The walls from the outermost to this one. */
    fun trail(wall: String): List<String> {
        val trail = arrayListOf(wall)
        var up = door(wall)?.wall
        while (up != null && up !in trail) {
            trail.add(0, up)
            up = door(up)?.wall
        }
        return trail
    }

    /** Whether a wall can be opened: it is there, and so are the walls it is in. */
    fun isOpen(wall: String): Boolean = trail(wall).all { state.walls[it]?.gone == false }

    /** Whether a wall is a template, or is in one. */
    fun isOfTemplate(wall: String): Boolean = state.walls[trail(wall).first()]?.template == true

    /** The templates the owner made, the oldest first. */
    fun templates(): List<Wall> = state.walls.values.filter { !it.gone && it.template }.sortedWith(compareBy({ state.at(it.id, "gone") ?: "" }, { it.id }))

    /** The walls in no other wall: the pinned ones, then the oldest first. */
    fun tops(): List<Wall> = state.walls.values.filter { !it.gone && !it.template && door(it.id) == null }
        .sortedWith(compareBy({ !it.pinned }, { state.at(it.id, "gone") ?: "" }, { it.id }))

    private var workedAt = -1
    private val worked = HashMap<String, Long>()

    /**
     * The walls in no other wall, or with `inner` all that can be opened: the pinned ones, then the last ones worked on, each with when
     * that was. Work on a wall is work on the walls around it.
     */
    fun recent(inner: Boolean = false): List<Pair<Wall, Long>> {
        if (workedAt != version) {
            workedAt = version
            worked.clear()
            fun on(wall: String, at: Long) { if (wall.isNotEmpty()) worked[wall] = maxOf(worked[wall] ?: 0, at) }
            for ((id, stamp) in state.latest()) on(if (id in state.walls) id else state.cards[id]?.wall ?: state.lines[id]?.wall ?: "", timeOf(stamp))
            for ((id, at) in worked.toMap()) for (up in trail(id)) on(up, at)
        }
        return (if (inner) state.walls.values.filter { isOpen(it.id) && !isOfTemplate(it.id) } else tops()).map { it to (worked[it.id] ?: 0) }
            .sortedWith(compareBy({ !it.first.pinned }, { -it.second }, { it.first.id }))
    }

    /** When a wall, or one in it, was last worked on. */
    fun workedOn(wall: String): Long {
        recent()
        return worked[wall] ?: 0
    }

    /** The walls that were deleted, the last one first. */
    fun deleted(): List<Wall> = state.walls.values.filter { it.gone && it.title.isNotEmpty() && door(it.id) == null }
        .sortedByDescending { state.at(it.id, "gone") ?: "" }

    class Found(val card: Card, val text: String) {
        /** The words alone, without the marks of headings and lists. */
        val said get() = text.split('\n').map { styleOf(it).second }.filter { it.isNotEmpty() }.joinToString("\n")
    }

    /** The cards with all of some words in them, or of a colour, on every wall that can be opened (web/src/find.ts). */
    fun find(query: String, color: String? = null): List<Found> {
        val words = wordsOf(plain(query))
        val wanted = color ?: Colour.names[trim(query).lowercase()]
        if (words.isEmpty() && wanted == null) return emptyList()
        val open = HashMap<String, Boolean>()
        return state.cards.values.filter { !it.gone && open.getOrPut(it.wall) { isOpen(it.wall) && !isOfTemplate(it.wall) } }
            .sortedWith(compareBy({ it.wall }, { it.y }, { it.x }, { it.id })).mapNotNull { card ->
                val text = if (card.type == Type.wall) title(card.to) else bare(listOf(card.text, card.caption).filter { it.isNotEmpty() }.joinToString("\n")).replace("\t", "  ")
                if (wanted != null && Colour.isNear(card.colors, wanted)) return@mapNotNull Found(card, text)
                if (color != null || words.isEmpty()) return@mapNotNull null
                val all = plain("$text ${card.url} ${if (card.type == Type.palette) card.colors.joinToString(" ") else ""}")
                if (words.all { it in all }) Found(card, text) else null
            }
    }
    private val accents = Regex("\\p{Mn}+")
    private fun plain(s: String) = Normalizer.normalize(s, Normalizer.Form.NFD).replace(accents, "").lowercase()
}
