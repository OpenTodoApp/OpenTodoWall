package app.opentodo.wall.core

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class StoreTest {
    private fun with(kept: Kept = MemoryKept(), run: suspend CoroutineScope.(Store) -> Unit) = runBlocking {
        run(Store.open(kept, this, Dispatchers.IO))
    }
    private fun Draft.newWall(title: String) = add(Kind.wall, mapOf("title" to title))
    private fun Draft.newOn(wall: String, vararg f: Pair<String, Any?>) = add(Kind.card, mapOf("wall" to wall) + f)

    @Test fun aStepIsUndoneAsOne() {
        val kept = MemoryKept()
        with(kept) { s ->
            var wall = ""
            var note = ""
            s.edit { wall = it.newWall("Kitchen") }
            s.edit { note = it.newOn(wall, "type" to "note", "text" to "") }
            s.edit(join = true) { it.card(note, "text" to "Lamps") }
            assertEquals(listOf("Lamps"), s.cardsOf(wall).map { it.text })
            s.undo()
            assertEquals(emptyList<Card>(), s.cardsOf(wall))
            assertEquals(listOf("Kitchen"), s.tops().map { it.title })
            s.redo()
            assertEquals(listOf("Lamps"), s.cardsOf(wall).map { it.text })
            // A card made and left empty leaves nothing to undo.
            var empty = ""
            s.edit { empty = it.newOn(wall) }
            s.edit(join = true) { it.card(empty, "gone" to true) }
            s.undo()
            assertEquals(emptyList<Card>(), s.cardsOf(wall))
            s.redo()
            s.settled()
            // Opened again, it is all there.
            val again = Store.open(kept, this, Dispatchers.IO)
            assertEquals(listOf("Lamps"), again.cardsOf(wall).map { it.text })
            assertFalse(again.canUndo)
        }
    }

    @Test fun aCopyIsWholeAndUndone() = with { s ->
        var outer = ""
        var copy = ""
        s.edit { d ->
            outer = d.newWall("Outer")
            val inner = d.newWall("Inner")
            val a = d.newOn(outer, "type" to "wall", "to" to inner)
            val b = d.newOn(outer, "text" to "b", "glow" to 3.0)
            d.add(Kind.line, mapOf("wall" to outer, "a" to a, "b" to b))
            d.newOn(inner, "text" to "deep")
        }
        s.edit { copy = s.copyWall(it, outer) }
        assertEquals(2, s.tops().size)
        val door = s.cardsOf(copy).first { it.type == Type.wall }
        assertEquals(listOf("deep"), s.cardsOf(door.to).map { it.text })
        assertEquals(1, s.linesOf(copy).size)
        // What a newer Wall wrote goes along.
        assertEquals(3.0, s.cardsOf(copy).first { it.text == "b" }.more["glow"])
        assertEquals(listOf(copy, door.to), s.trail(door.to))
        s.undo()
        assertEquals(1, s.tops().size)
    }

    @Test fun whatIsCaughtLandsInItsSection() = with { s ->
        var wall = ""
        s.edit {
            wall = it.newWall("Kitchen")
            it.newOn(wall, "text" to "there", "y" to 40.0)
        }
        s.land(listOf(mapOf("text" to "one"), mapOf("text" to "two"), mapOf("text" to "three")), wall, "Phone")
        s.land(listOf(mapOf("text" to "four")), wall, "phone ")
        val cards = s.cardsOf(wall)
        val zones = cards.filter { it.type == Type.zone }
        assertEquals(1, zones.size)
        assertEquals(setOf("one", "two", "three", "four"), inside(zones[0], cards).map { it.text }.toSet())
        apart(cards.filter { it.type == Type.note })
    }

    private fun apart(cards: List<Card>) { for (a in cards) for (b in cards) assertFalse(a.id != b.id && a.box.meets(b.box)) }

    @Test fun whatAPersonDoes() = with { s ->
        var wall = ""
        var other = ""
        s.edit { wall = it.newWall("K"); other = it.newWall("O") }
        val ids = s.place((0 until 5).map { mapOf("text" to "n $it") }, wall, Point(0.0, 0.0))
        fun all() = s.cardsOf(wall)
        apart(all())
        val zone = s.placeZone("Z", all().take(2), wall, Point(0.0, 0.0))
        assertEquals(3, s.carried(listOf(s.card(zone)!!), wall).size)
        s.connect(ids[0], ids[1], wall)
        s.connect(ids[0], ids[1], wall)
        assertEquals(1, s.linesOf(wall).size)
        s.move(listOf(s.card(zone)!!), wall, other)
        assertEquals(listOf(3, 3, 1), listOf(all().size, s.cardsOf(other).size, s.linesOf(other).size))
        s.undo()
        assertEquals(listOf(6, 1), listOf(all().size, s.linesOf(wall).size))
        // Let go on another card, it lies on top of it.
        val below = s.card(ids[4])!!
        val moved = s.card(ids[0])!!
        s.drop(s.held(listOf(moved), below.x - moved.x, below.y - moved.y, below.box.middle, wall), wall)
        assertTrue(s.card(ids[0])!!.z > below.z)
        s.wrote(ids[2], "To buy\n[ ] milk\n[x] eggs\n", s.card(ids[2])!!.text, fresh = false)
        val tasks = s.makeTasks(s.card(ids[2])!!)
        assertEquals(listOf("milk", "eggs"), tasks.map { s.card(it)?.text })
        assertEquals("To buy", s.card(ids[2])?.text)
        s.tick(s.card(tasks[0])!!, 0)
        assertEquals(true, s.card(tasks[0])?.done)
        s.wrote(ids[3], "- ", s.card(ids[3])!!.text, fresh = false)
        assertNull(s.card(ids[3]))
        val ink = s.draw(listOf(Point(5.0, 5.0), Point(30.0, 9.0), Point(60.0, 45.0)), wall)!!
        assertEquals("55 40", s.card(ink)?.size)
        assertEquals(80.0, resized(s.card(ink)!!, 55.0, 0.0).h, 0.0)
        val n = all().size
        s.duplicate(s.carried(listOf(s.card(zone)!!), wall), wall)
        assertEquals(n + 2, all().size) // the section, and the one still in it
        s.remove(listOf(s.card(ink)!!))
        assertEquals(n + 1, all().size)
    }

    @Test fun columns() = with { s ->
        var wall = ""
        s.edit { wall = it.newWall("K") }
        val note = mapOf("type" to "note", "text" to "one")
        val ids = s.place(listOf(note, note, note), wall, Point(0.0, 0.0))
        val column = s.placeColumn("To do", ids.mapNotNull(s::card), wall, Point(0.0, 0.0))
        fun order() = inside(s.card(column)!!, s.cardsOf(wall)).sortedBy { it.y }.map { it.id }
        assertEquals(ids, order())
        assertEquals(setOf(270.0), ids.map { s.card(it)!!.w }.toSet())
        // The last one goes up, between the others.
        val last = s.card(ids[2])!!
        val by = s.card(ids[1])!!.y - last.y - 5
        s.drop(s.held(listOf(last), 30.0, by, Point(last.x + 40, last.y + by + 10), wall), wall)
        assertEquals(listOf(ids[0], ids[2], ids[1]), order())
        s.undo()
        assertEquals(ids, order())
        // A new one goes after the first.
        val new = s.place(listOf(note), wall, Point(0.0, 0.0), column = s.card(column), after = s.card(ids[0]))[0]
        assertEquals(listOf(ids[0], new, ids[1], ids[2]), order())
        // One that is written longer makes room, and what someone else wrote meanwhile stays.
        val was = s.card(column)!!.h
        s.edit { it.card(ids[0], "text" to "one\nfour") }
        s.wrote(ids[0], "zero\none", "one", fresh = false)
        assertEquals("zero\none\nfour", s.card(ids[0])?.text)
        assertTrue(s.card(column)!!.h > was)
        // What is locked stays.
        s.lock(listOf(s.card(new)!!))
        s.remove(listOf(s.card(new)!!, s.card(ids[1])!!))
        assertEquals(listOf(ids[0], new, ids[2]), order())
        s.turn(s.card(column)!!)
        assertEquals(false, s.card(column)?.isColumn)
    }

    @Test fun finds() = with { s ->
        s.edit {
            val wall = it.newWall("K")
            val gone = it.newWall("G")
            it.newOn(wall, "text" to "Il Caffè della piazza")
            it.newOn(wall, "type" to "image", "h" to 10.0, "colors" to listOf("#054372"))
            it.newOn(gone, "text" to "caffè")
            it.wall(gone, "gone" to true)
        }
        assertEquals(listOf("Il Caffè della piazza"), s.find("piazza caffe").map { it.text })
        assertEquals(listOf(Type.image), s.find("blu").map { it.card.type })
        assertEquals(0, s.find(" ").size)
    }

    @Test fun manyCardsAtOnce() = with { s ->
        var wall = ""
        val start = System.nanoTime()
        s.edit { d ->
            wall = d.newWall("Big")
            repeat(1000) { d.newOn(wall, "type" to "note", "text" to "n $it", "x" to it % 40 * 300.0, "y" to it / 40 * 90.0) }
        }
        s.tidyUp(wall)
        s.undo()
        s.settled()
        assertTrue((System.nanoTime() - start) / 1e9 < 3)
    }

    @Test fun theClockGoesOn() {
        var now = 1_800_000_000_000
        val c = Clock("devA") { now }
        assertEquals("1800000000000-0000-devA", c.stamp())
        assertEquals("1800000000000-0001-devA", c.stamp())
        c.see("1800000000500-000a-devB")
        assertEquals("1800000000500-000b-devA", c.stamp())
        now += 1000
        assertEquals("1800000001000-0000-devA", c.stamp())
    }

    @Test fun valuesAsKept() {
        for (v in listOf("a \"b\"\n\\ è", "12", -3.5, 4.0, true, null, listOf("a", "b"), mapOf("a" to listOf(1.0)))) assertEquals(v, Json.read(Json.write(v)))
        assertEquals("4", Json.write(4.0))
    }

    @Test fun hashes() {
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", Hash.of("abc".toByteArray()))
    }

    @Test fun addresses() {
        assertEquals(ServerAddress.Result.Ok("https://wall.example.com", false), ServerAddress.parse("wall.example.com/"))
        assertEquals(ServerAddress.Result.Ok("http://192.168.1.4:8080", true), ServerAddress.parse("http://192.168.1.4:8080"))
    }

    @Test fun whatIsCopiedGoesAnywhere() = with { s ->
        var here = ""
        var there = ""
        var inner = ""
        var ids = emptyList<String>()
        s.edit { d ->
            here = d.newWall("Here")
            there = d.newWall("There")
            inner = d.newWall("Inner")
            val a = d.newOn(here, "type" to "note", "text" to "**a**", "locked" to true)
            val b = d.newOn(here, "type" to "task", "text" to "b", "x" to 400.0)
            val c = d.newOn(here, "type" to "wall", "to" to inner, "y" to 400.0)
            ids = listOf(a, b, c)
            d.add(Kind.line, mapOf("wall" to here, "a" to a, "b" to b, "text" to "so", "color" to "red", "style" to "dashed", "ends" to "both"))
        }
        fun cards() = ids.map { s.state.cards.getValue(it) }
        assertEquals("a\n\n[ ] b\n\nInner", s.wordsOf(cards()))
        val made = s.copies(cards(), there, Point(100.0, 50.0))
        assertEquals(listOf(100.0 to 50.0, 500.0 to 50.0, 100.0 to 450.0), made.map { s.card(it)!! }.sortedBy { it.y }.map { it.x to it.y })
        assertFalse(s.card(made[0])!!.locked)
        val line = s.linesOf(there).single()
        assertEquals(listOf("so", "red", "dashed", "both"), listOf(line.text, line.color, line.style, line.ends))
        s.turn(line)
        assertEquals(line.b to line.a, s.linesOf(there).single().let { it.a to it.b })
        // A wall goes neither on itself nor in one it holds.
        assertEquals(2, s.copies(cards(), inner, Point(0.0, 0.0)).size)
        s.undo()
        // Cut and pasted, they are the same cards.
        s.lock(listOf(cards()[0]))
        s.remove(cards())
        assertEquals(emptyList<Card>(), s.cardsOf(here))
        assertEquals(ids.toSet(), s.bring(cards(), there, Point(0.0, 900.0)).toSet())
        assertTrue(s.isOpen(inner))
        assertEquals(2, s.linesOf(there).size)
        s.undo()
        assertEquals(3, s.cardsOf(there).size)
    }

    @Test fun whatWaitsBesideAWall() = with { s ->
        var (wall, a, b, c) = listOf("", "", "", "")
        s.edit { d ->
            wall = d.newWall("Here")
            a = d.newOn(wall, "type" to "link", "url" to "https://example.com/a", "text" to "a", "w" to 300.0)
            b = d.newOn(wall, "type" to "note", "text" to "under", "y" to 100.0)
            c = d.newOn(wall, "type" to "zone", "x" to -20.0, "y" to -20.0, "w" to 400.0, "h" to 200.0)
            d.add(Kind.line, mapOf("wall" to wall, "a" to a, "b" to b))
        }
        // A link shows its page, and what is under it makes room; the name it had by its address goes.
        s.show(mapOf(a to mapOf("text" to "A page", "picture" to "p", "colors" to listOf("#112233"))))
        val link = s.card(a)!!
        assertEquals("A page", link.text)
        assertEquals(rounded(link.box.bottom + 20), s.card(b)!!.y, 0.0)
        assertTrue(s.card(c)!!.box.bottom > s.card(b)!!.box.bottom)
        s.hidePages(listOf(link))
        assertEquals(0.0, s.card(a)!!.shown, 0.0)
        // Off the wall it takes its lines along; sections stay.
        s.putAside(s.cardsOf(wall))
        assertEquals(listOf(c), s.cardsOf(wall).map { it.id })
        assertEquals(setOf(a, b), s.asideOf(wall).map { it.id }.toSet())
        assertEquals(0, s.linesOf(wall).size)
        s.addAside(listOf(mapOf("text" to "later")), wall)
        assertEquals("later", s.asideOf(wall).first().text)
        s.putDown(a, Point(900.0, 900.0))
        s.putDown(b, Point(900.0, 900.0))
        assertEquals(1, s.linesOf(wall).size)
        assertFalse(s.card(a)!!.box.meets(s.card(b)!!.box))
        s.undo()
        assertTrue(s.card(b)!!.aside)
    }

    @Test fun aTemplateBeginsAWall() = with { s ->
        var wall = ""
        var empty = ""
        s.edit { d ->
            wall = d.add(Kind.wall, mapOf("title" to "Trip", "icon" to "plane", "gone" to false))
            d.newOn(wall, "type" to "note", "text" to "Pack")
            d.newOn(wall, "type" to "note", "text" to "not yet", "aside" to true)
            empty = d.newWall("")
        }
        s.saveTemplate(wall)
        val t = s.templates().single()
        assertEquals(setOf(wall, empty), s.tops().map { it.id }.toSet())
        assertTrue(s.workedOn(t.id) > 0)
        s.begin(empty, t.id, named = true)
        assertEquals("Trip" to "plane", s.state.walls.getValue(empty).let { it.title to it.icon })
        assertEquals(listOf("Pack"), s.cardsOf(empty).map { it.text })
        s.undo()
        assertEquals("" to 0, s.title(empty) to s.cardsOf(empty).size)
    }

    @Test fun aDrawingStaysWhereItWasDrawn() = with { s ->
        var wall = ""
        var ink = ""
        s.edit { d ->
            wall = d.newWall("W")
            d.newOn(wall, "type" to "zone", "size" to "column", "w" to 314.0, "h" to 300.0)
            d.newOn(wall, "type" to "note", "text" to "a", "x" to 22.0, "y" to 66.0, "w" to 270.0)
            ink = d.newOn(wall, "type" to "ink", "x" to 30.0, "y" to 70.0, "w" to 100.0, "h" to 20.0)
        }
        fun at() = s.card(ink)!!.let { listOf(it.x, it.y, it.w) }
        assertEquals(listOf(30.0, 70.0, 100.0), at())
        s.tidyUp(wall)
        val zone = s.cardsOf(wall).first()
        assertEquals(listOf(zone.x + 30, zone.y + 70, 100.0), at())
        assertNull(s.columnUnder(listOf(s.card(ink)!!), Point(100.0, 100.0), wall))
    }
}
