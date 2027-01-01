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
}
