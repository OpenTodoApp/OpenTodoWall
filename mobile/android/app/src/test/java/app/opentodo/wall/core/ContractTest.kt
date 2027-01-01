package app.opentodo.wall.core

import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

/** What the web app answers, in mobile/contract/wall.json (web/src/contract.test.ts): this must answer the same. */
@Suppress("UNCHECKED_CAST")
class ContractTest {
    companion object { val all: Map<String, Any?> = Json.map(File("../../contract/wall.json").readText()) }

    @Before fun letters() {
        Measure.width = { s, look -> s.codePoints().mapToObj { (it % 7 + 4) * look.size / 15 }.toList().fold(0.0, Double::plus) }
    }

    private fun map(v: Any?) = v as Map<String, Any?>
    private fun list(v: Any?) = v as List<Map<String, Any?>>
    private fun number(v: Any?) = v as Double
    private fun int(v: Any?) = (v as Double).toInt()
    private fun box(v: Any?) = (v as List<Double>).let { Box(it[0], it[1], it[2], it[3]) }
    private fun card(v: Any?) = map(v).let { Card.of(it - "id", it["id"] as String) }
    private fun same(want: Any?, got: List<Double>, what: String = "") {
        want as List<Double>
        assertEquals(what, want.size, got.size)
        for ((w, g) in want.zip(got)) assertEquals("$what $want $got", w, g, 0.0011)
    }

    @Test fun words() {
        for (c in list(all["words"])) {
            val want = (c["lines"] as List<List<Any?>>).map {
                TextLine(it[0] as String, Style.valueOf(it[1] as String), it[2] as Boolean, int(it[3]), number(it[4]), number(it[5]))
            }
            assertEquals("${c["text"]}", want, linesOf(c["text"] as String, number(c["width"]), c["size"] as String))
        }
    }

    @Test fun writing() {
        val w = map(all["writing"])
        for (c in list(w["next"])) {
            val (text, at) = nextLine(c["text"] as String, int(c["at"]))
            assertEquals(map(c["next"])["text"], text)
            assertEquals(int(map(c["next"])["at"]), at)
        }
        for (c in list(w["ticked"])) assertEquals(c["ticked"], toggleLine(c["text"] as String, int(c["line"])))
        for (c in list(w["tasks"])) {
            val (tasks, rest) = tasksIn(c["text"] as String)
            assertEquals(c["rest"], rest)
            assertEquals(list(c["tasks"]).map { it["text"] to it["done"] }, tasks)
        }
    }

    @Test fun tables() {
        val t = map(all["tables"])
        for (c in list(t["laid"])) {
            val text = c["text"] as String
            val got = TableText.layOut(text, number(c["width"]))
            assertEquals(number(c["height"]), got.height, 0.0)
            for ((g, w) in got.columns.zip(c["columns"] as List<List<Any?>>)) {
                same(w.take(2), listOf(g.x, g.w))
                assertEquals(w[2], g.number)
            }
            assertEquals(list(c["rows"]).map { Triple(it["y"], it["h"], it["cells"]) }, got.rows.map { Triple(it.y, it.h, it.cells) })
            assertEquals(number(t["natural"]), TableText.naturalWidth(text), 0.0)
            assertEquals(t["markdown"], TableText.markdown(text))
        }
        for (c in list(t["kept"])) assertEquals(c["kept"], TableText.textOf(TableText.rowsOf(c["text"] as String)))
        for (c in list(t["pasted"])) assertEquals(c["text"] as String, c["table"], TableText.pasted(c["text"] as String))
    }

    @Test fun cards() {
        for (o in list(all["cards"])) {
            val c = card(o["card"])
            assertEquals(c.id, number(o["height"]), c.height, 0.0)
            assertEquals(c.id, o["head"], c.headline)
            assertEquals(c.id, o["words"], c.words())
            if (c.type == Type.file) assertEquals(o["about"], c.about.line)
        }
    }

    @Test fun geometry() {
        val g = map(all["geometry"])
        for (c in list(g["curves"])) {
            val k = Curve(box(c["a"]), box(c["b"]))
            same(c["at"], listOf(k.from, k.c1, k.c2, k.to, k.mid).flatMap { listOf(it.x, it.y) } + k.turn)
        }
        val boxes = listOf(Box(0.0, 0.0, 260.0, 90.0), Box(400.0, 20.0, 200.0, 200.0), Box(-300.0, 400.0, 100.0, 50.0))
        for (c in list(g["snaps"])) {
            val s = snap(Box(134.0, 215.0, 260.0, 90.0), boxes, number(c["reach"]))
            same(c["by"], listOf(s.dx, s.dy))
            assertEquals(list(c["guides"]).map { Guide(it["axis"] == "x", number(it["at"]), number(it["from"]), number(it["to"])) }, s.guides)
        }
        for (c in list(g["lens"])) same(c["to"], Lens(Box(10.0, 20.0, 380.0, 270.0), box(c["content"])).let { listOf(it.m, it.x, it.y) })
        assertEquals(g["smooth"], smooth((0 until 5).map { Point(it * 10.04, ((it * it * 7) % 11).toDouble()) }))
    }

    @Test fun order() {
        for (o in list(map(all["order"])["walls"])) {
            val cards = (o["cards"] as List<Any?>).map(::card)
            assertEquals(o["inside"], cards.filter { it.type == Type.zone }.map { z -> inside(z, cards).map { it.id } })
            val tidied = map(o["tidied"])
            val n = cards.size
            for ((name, got) in mapOf(
                "reading" to tidy(cards, emptyList(), Order.reading), "colour" to tidy(cards, emptyList(), Order.colour),
                "some" to tidy(cards, cards.subList(n - 9, n - 3), Order.reading), "first" to tidy(cards, listOf(cards[0]), Order.reading),
            )) {
                val want = tidied[name] as List<List<Any?>>
                assertEquals(name, want.map { it[0] }, got.map { it.id })
                for ((c, w) in got.zip(want)) same(w.drop(1), listOf(c.x, c.y, c.w, c.h), "$name ${c.id}")
            }
            val page = partsOf(cards)
            assertEquals(list(o["page"]).map { it["zone"] }, page.map { it.zone?.id })
            assertEquals(list(o["page"]).map { it["blocks"] }, page.map { p -> p.blocks.map { b -> b.map { it.id } } })
        }
    }

    @Test fun colours() {
        val c = map(all["colours"])
        for (h in c["hues"] as List<List<Any?>>) assertEquals(number(h[1]), Colour.hueOf(listOf(h[0] as String)), 0.0011)
        for (n in c["near"] as List<List<Any?>>) assertEquals("$n", n[2], Colour.isNear(listOf(n[1] as String), n[0] as String))
        val p = (map(c["pixels"])["pixels"] as List<Double>).map { it.toInt() }.chunked(4)
        assertEquals(map(c["pixels"])["found"], Colour.standOut(IntArray(p.size) { i -> p[i].let { (it[3] shl 24) or (it[0] shl 16) or (it[1] shl 8) or it[2] } }))
    }

    @Test fun merging() {
        val m = map(all["merging"])
        val s = Merged()
        for (c in list(m["changes"])) s.apply(Change.of(c))
        val on = OnWalls(s)
        assertEquals(list(m["walls"]).map { it["title"] }, s.walls.values.map { it.title })
        assertEquals((m["cards"] as List<Any?>).map(::card), on.cards["wall1"])
        assertEquals(m["lines"], on.lines["wall1"]?.map { it.id })
        assertEquals(m["comments"], on.comments["wall1"]?.map { it.id })
    }
}
