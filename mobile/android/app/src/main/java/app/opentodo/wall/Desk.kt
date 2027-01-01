package app.opentodo.wall

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import app.opentodo.wall.core.Align
import app.opentodo.wall.core.Box
import app.opentodo.wall.core.Card
import app.opentodo.wall.core.Kind
import app.opentodo.wall.core.Line
import app.opentodo.wall.core.Order
import app.opentodo.wall.core.Point
import app.opentodo.wall.core.Store
import app.opentodo.wall.core.Type as Kinds
import app.opentodo.wall.core.align
import app.opentodo.wall.core.bounds
import app.opentodo.wall.core.box
import app.opentodo.wall.core.bring
import app.opentodo.wall.core.canShow
import app.opentodo.wall.core.carried
import app.opentodo.wall.core.colour
import app.opentodo.wall.core.columnOf
import app.opentodo.wall.core.copies
import app.opentodo.wall.core.crop
import app.opentodo.wall.core.duplicate
import app.opentodo.wall.core.freeSpot
import app.opentodo.wall.core.hidePages
import app.opentodo.wall.core.layer
import app.opentodo.wall.core.lock
import app.opentodo.wall.core.makeTasks
import app.opentodo.wall.core.move
import app.opentodo.wall.core.palette
import app.opentodo.wall.core.place
import app.opentodo.wall.core.placeColumn
import app.opentodo.wall.core.putAside
import app.opentodo.wall.core.putDown
import app.opentodo.wall.core.remove
import app.opentodo.wall.core.tidyUp
import app.opentodo.wall.core.turn
import app.opentodo.wall.core.words
import app.opentodo.wall.core.wordsOf
import app.opentodo.wall.core.wrote

/**
 * What is going on at a wall: where one is, what is chosen, what is being written. The board changes it, and what is around the
 * board shows it.
 */
class Desk(val session: Session, wall: String) {
    val store: Store get() = session.store
    var wall by mutableStateOf(wall)
        private set
    var selected by mutableStateOf(emptySet<String>())
        private set
    var line by mutableStateOf<String?>(null)
        private set
    var pen by mutableStateOf(false)
        private set

    /** What one draws with; `rubs` takes drawings away. */
    data class Pen(val color: String = "", val stroke: String = "", val rubs: Boolean = false)
    var ink by mutableStateOf(Pen())
    private val lately = ArrayList<String>()
    fun drew(id: String) { lately += id }

    /** The card being written in place, what it said, and whether it was just made. */
    class Writing(val id: String, val was: String, val fresh: Boolean)
    var writing by mutableStateOf<Writing?>(null)
        private set

    /** What is asked for in a dialog: the name of a section, a wall or a line, or a link. */
    sealed class Naming {
        data class OfCard(val id: String) : Naming()
        data class OfLine(val id: String) : Naming()
        object Here : Naming()
        object NewWall : Naming()
        object NewZone : Naming()
        object NewColumn : Naming()
        object NewLink : Naming()
    }
    var naming by mutableStateOf<Naming?>(null)

    /** The table open to be written, the picture or file open, the picture of which a part is chosen, and the card whose comments are read. */
    var table by mutableStateOf<Card?>(null)
    var open by mutableStateOf<Card?>(null)
    var cropping by mutableStateOf<Card?>(null)
    var talking by mutableStateOf<Card?>(null)

    /** The cards found by a search; the others step back. */
    var found by mutableStateOf<Set<String>?>(null)
        private set

    var board: BoardView? = null

    val chosen: List<Card> get() = selected.let { some -> if (some.isEmpty()) emptyList() else store.cardsOf(wall).filter { it.id in some } }

    /** What of it may be moved and changed. */
    val free: List<Card> get() = chosen.filter { !it.locked }

    /** The column that what is added goes to: the one chosen, or that of the card chosen. */
    val column: Card? get() = chosen.singleOrNull()?.let { columnOf(store.cardsOf(wall), it) }
    private val last get() = chosen.firstOrNull { it.type != Kinds.zone }

    fun select(ids: Set<String>, line: String? = null) {
        if (ids == selected && line == this.line) return
        selected = ids
        this.line = line
        board?.invalidate()
    }
    fun draw(on: Boolean) {
        if (on == pen) return
        pen = on
        ink = ink.copy(rubs = false)
        // What was drawn is one thing to move.
        select(if (on) emptySet() else lately.filter { store.card(it) != null }.toSet())
        lately.clear()
    }
    fun show(ids: Set<String>?) {
        if (ids == found) return
        found = ids
        board?.show(ids)
    }

    /** Another wall is shown. */
    fun went(to: String) {
        wall = to
        selected = emptySet()
        line = null
        pen = false
        session.look(to)
    }

    /** What went away on another device is no longer chosen. */
    fun changed() {
        val here = store.cardsOf(wall).map { it.id }.toSet()
        if (!here.containsAll(selected)) select(selected intersect here)
        if (line != null && store.linesOf(wall).none { it.id == line }) select(selected)
        if (writing != null && writing?.id !in here) board?.finish()
    }

    /** Changes places as a movement, where there is a board to show it. */
    private fun glide(lasts: Double = 0.48, change: () -> Unit) { board?.glide(lasts, change) ?: change() }

    private val near get() = board?.centre ?: Point(0.0, 0.0)

    enum class New { note, todo, heading, task }
    fun write(kind: New, at: Point? = null) {
        val card = when (kind) {
            New.note -> mapOf("type" to Kinds.note, "w" to 280.0)
            New.todo -> mapOf("type" to Kinds.note, "w" to 280.0, "text" to "[ ] ")
            New.heading -> mapOf("type" to Kinds.note, "w" to 640.0, "text" to "# ", "size" to "big")
            New.task -> mapOf("type" to Kinds.task, "w" to 280.0)
        }
        store.place(listOf(card), wall, at?.let { Point(it.x + 130, it.y + 20) } ?: near, at != null, if (at == null) column else null, last).firstOrNull()?.let { begin(it, fresh = true) }
    }

    fun put(cards: List<Map<String, Any?>>, at: Point? = null) {
        if (cards.isEmpty()) return
        var ids = emptyList<String>()
        glide(0.26) { ids = store.place(cards, wall, at ?: near, at != null, if (at == null) column else null, last) }
        select(ids.toSet())
        board?.reveal(ids)
        board?.feel(Feel.done)
    }

    fun newTable() {
        val ids = store.place(listOf(mapOf("type" to Kinds.table, "text" to "\t\t\n\t\t\n\t\t", "w" to 480.0)), wall, near, column = column, after = last)
        select(ids.toSet())
        table = ids.firstOrNull()?.let(store::card)
    }

    /** Opens a card: its words, the wall behind it, the picture up close. */
    fun enter(c: Card) {
        when {
            c.type == Kinds.wall -> board?.visit(c.to)
            c.type == Kinds.image || c.type == Kinds.file -> open = c
            c.locked -> {}
            c.type == Kinds.zone -> naming = Naming.OfCard(c.id)
            c.type == Kinds.table -> table = c
            c.type == Kinds.note || c.type == Kinds.task || c.type == Kinds.link -> begin(c.id, fresh = false)
        }
    }

    fun begin(id: String, fresh: Boolean) {
        writing = Writing(id, store.card(id)?.let(store::words) ?: "", fresh)
        select(setOf(id))
        board?.write(id)
    }

    /** The board closed the field: these are the words in it. */
    fun wrote(text: String) {
        val w = writing ?: return
        writing = null
        // Opened and left as it was, it takes back nothing another device wrote meanwhile.
        store.wrote(w.id, text, w.was, w.fresh)
        changed()
    }

    fun remove() {
        val cards = free
        if (cards.isEmpty() && line == null) return
        glide(0.26) { store.remove(cards, line) }
        select(emptySet())
        board?.feel(Feel.tick)
    }
    fun duplicate() {
        val ids = store.duplicate(store.carried(chosen, wall), wall)
        select(ids.toSet())
        board?.reveal(ids)
    }

    /** Takes what is chosen along, to be pasted on any wall, and returns it as words for the other apps. */
    fun clip(cut: Boolean): String {
        val cards = store.carried(if (cut) free else chosen, wall)
        session.clip = Session.Clip(cards.map { it.id }, cut)
        val words = store.wordsOf(cards)
        if (cut) {
            glide(0.26) { store.remove(cards) }
            select(emptySet())
        }
        board?.feel(Feel.tick)
        return words
    }

    /** Puts what was copied here, where there is room. */
    fun paste() {
        val clip = session.clip ?: return
        val cards = clip.ids.mapNotNull { store.state.cards[it] }
        if (cards.isEmpty()) return
        val r = bounds(cards.map { it.box })
        val at = freeSpot(r.w, r.h, near, store.cardsOf(wall))
        var ids = emptyList<String>()
        // Cut and not yet pasted, they are the cards themselves.
        glide(0.26) { ids = if (clip.cut && cards.all { it.gone }) store.bring(cards, wall, at) else store.copies(cards, wall, at) }
        select(ids.toSet())
        board?.reveal(ids)
        board?.feel(Feel.done)
    }

    /** The line chosen, and how it looks. */
    val lineNow: Line? get() = line?.let { id -> store.linesOf(wall).firstOrNull { it.id == id } }
    fun drawLine(vararg look: Pair<String, String>) { line?.let { id -> store.edit { it.line(id, *look) } } }
    fun turnLine() { lineNow?.let(store::turn) }

    fun colour(type: String, color: String) = store.colour(chosen, type, color)
    fun align(how: Align) {
        glide(0.3) { store.align(free, how, wall) }
        board?.feel(Feel.tick)
    }
    fun layer(front: Boolean) {
        store.layer(free, front, wall)
        board?.feel(Feel.tick)
    }
    fun lock() {
        store.lock(chosen)
        board?.feel(Feel.tick)
    }
    fun turn() { free.firstOrNull()?.let { c -> glide { store.turn(c) } } }
    fun newColumn(title: String) {
        var id = ""
        glide { id = store.placeColumn(title, free, wall, near) }
        select(setOf(id))
        board?.reveal(listOf(id))
    }
    fun crop(c: Card, part: Box) = glide(0.3) { store.crop(c, part) }
    fun tidy(order: Order = Order.reading) {
        val some = chosen
        glide { store.tidyUp(wall, some, order) }
        if (some.isEmpty()) board?.fit()
        board?.feel(Feel.done)
    }
    fun undo() = back { store.undo() }
    fun redo() = back { store.redo() }
    private fun back(what: () -> Unit) {
        board?.finish()
        glide(change = what)
        board?.feel(Feel.tick)
    }
    fun makeTasks() { chosen.firstOrNull()?.let { select(store.makeTasks(it).toSet()) } }
    /** Takes what is chosen off the wall, to wait beside it. */
    fun putAside() {
        glide(0.26) { store.putAside(free) }
        select(emptySet())
        board?.feel(Feel.done)
        session.tell(R.string.waits_in_unsorted)
    }

    /** Gives a card that waits its place, in the middle of what one looks at. */
    fun putDown(id: String) {
        glide(0.26) { store.putDown(id, near) }
        select(setOf(id))
        board?.reveal(listOf(id))
        board?.feel(Feel.done)
    }

    /** The links chosen show their pages' pictures, or only their names again. */
    val pages: List<Card> get() = if (session.isDemo) emptyList() else free.filter { it.canShow }
    fun showPages() {
        val links = pages
        if (links.all { it.picture.isNotEmpty() }) glide(0.26) { store.hidePages(links) }
        else session.launch { session.showPages(links.filter { it.picture.isEmpty() }) { glide(0.26, it) } }
    }
    fun palette() {
        val id = chosen.firstOrNull()?.let(store::palette) ?: return
        select(setOf(id))
        board?.reveal(listOf(id))
    }
    fun move(to: String) {
        glide(0.26) { store.move(free, wall, to) }
        select(emptySet())
        board?.feel(Feel.done)
    }
    fun rename(c: Card, name: String) = store.edit { if (c.type == Kinds.wall) it.wall(c.to, "title" to name) else it.card(c.id, "text" to name) }
}

/** What the hand feels. */
enum class Feel { select, tick, lift, done }
