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
    private fun cards(v: Any?) = (v as List<Any?>).map(::card)
    private fun runs(v: Any?) = (v as List<List<String>>).map { (t, l, u) -> Run(t, 'b' in l, 'i' in l, 's' in l, u.ifEmpty { null }) }
    private fun check(want: Any?, got: List<Card>, what: String) {
        want as List<List<Any?>>
        assertEquals(what, want.map { it[0] }, got.map { it.id })
        for ((c, w) in got.zip(want)) same(w.drop(1), listOf(c.x, c.y, c.w, c.h), "$what ${c.id}")
    }
    private fun same(want: Any?, got: List<Double>, what: String = "") {
        want as List<Double>
        assertEquals(what, want.size, got.size)
        for ((w, g) in want.zip(got)) assertEquals("$what $want $got", w, g, 0.0011)
    }

    @Test fun words() {
        for (c in list(all["words"])) {
            val want = (c["lines"] as List<List<Any?>>).map {
                TextLine(it[0] as String, emptyList(), Style.valueOf(it[1] as String), it[2] as Boolean, int(it[3]), number(it[4]), number(it[5])).copy(runs = runs(it[6]))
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

    @Test fun marks() {
        val m = map(all["marks"])
        for (c in list(m["runs"])) {
            val line = c["line"] as String
            assertEquals(line, runs(c["runs"]), runsOf(line))
            assertEquals(c["bare"], bare(line))
            assertEquals(c["literal"], literal(line))
        }
        fun read(c: Map<String, Any?>) = Selected(c["text"] as String, int(c["from"]), int(c["to"]))
        for ((name, act) in mapOf<String, (Selected, Map<String, Any?>) -> Selected>(
            "marked" to { s, c -> s.marked(c["mark"] as String) }, "links" to { s, c -> s.linked(c["url"] as String) },
            "begun" to { s, c -> s.begun(c["as"] as String) },
        )) for (c in list(m[name])) assertEquals("$name $c", read(map(c["next"])), act(read(c), c))
    }

    @Test fun columns() {
        val c = map(all["columns"])
        list(c["steps"]).forEachIndexed { i, step -> check(step["settled"], settled(cards(c["cards"]), cards(step["after"])), "step $i") }
    }

    @Test fun arranging() {
        val a = map(all["arranging"])
        val all = cards(a["cards"])
        for ((how, want) in map(a["to"])) {
            val got = aligned(all, all.filter { it.id in a["chosen"] as List<String> }, Align.valueOf(how))
            want as List<List<Any?>>
            assertEquals(how, want.map { it[0] }.toSet(), got.keys)
            for (w in want) same(w.drop(1), got[w[0]]!!.let { listOf(it.x, it.y) }, how)
        }
    }

    @Test fun drawing() {
        val d = map(all["drawing"])
        assertEquals(d["thinned"], thinned((0 until 7).map { Point((it * it).toDouble(), it.toDouble()) }, 6.0).map { listOf(it.x, it.y) })
        for (c in list(d["passes"])) {
            val (x, y, reach) = c["at"] as List<Double>
            assertEquals("${c["at"]}", c["yes"], card(d["card"]).passes(Point(x, y), reach))
        }
    }

    @Test fun crops() {
        val c = map(all["crops"])
        for (o in list(c["of"])) same(o["part"], Card("c", crop = o["crop"] as String).part.let { listOf(it.x, it.y, it.w, it.h) }, "${o["crop"]}")
        for (o in list(c["to"])) {
            val got = Card("c").cropped(Box(5.0, 6.0, 300.0, 200.0), box(o["part"]))
            val want = map(o["card"])
            same(listOf("x", "y", "w", "h").map { want[it] }, listOf(got.x, got.y, got.w, got.h))
            assertEquals(want["crop"], got.crop)
        }
    }

    @Test fun together() {
        for (c in list(all["together"])) {
            assertEquals("$c", c["both"], merge(c["before"] as String, c["mine"] as String, c["theirs"] as String))
        }
    }

    @Test fun recent() = kotlinx.coroutines.test.runTest {
        val r = map(all["recent"])
        val store = Store(MemoryKept(), Clock("dev"), this, kotlinx.coroutines.test.StandardTestDispatcher(testScheduler))
        store.take(list(r["changes"]).map(Change::of))
        assertEquals(r["tops"], store.tops().map { it.id })
        for ((inner, want) in mapOf(false to r["outer"], true to r["inner"])) {
            assertEquals(want, store.recent(inner).map { (w, at) -> listOf(w.id, at.toDouble()) })
        }
        assertEquals((r["found"] as List<Any?>).toSet(), store.find("CAFFE").map { listOf(it.card.id, it.text) }.toSet())
        assertEquals(r["templates"], store.templates().map { it.id })
        assertEquals(r["on"], listOf(store.cardsOf("w2").map { it.id }, store.asideOf("w2").map { it.id }, store.linesOf("w2").map { it.id }, store.commentsOf("w2").map { it.id }))
    }

    @Test fun room() {
        for (w in list(all["room"])) for (g in list(w["grown"])) {
            val want = (g["made"] as List<List<Any?>>).associate { (id, y, h) -> id to if (y != null) "y" to y else "h" to h }
            assertEquals(want, roomFor(cards(w["cards"]), listOf(card(g["one"]))))
        }
    }

    @Test fun links() {
        for (l in list(all["links"])) {
            val c = Card(type = Type.link, url = l["url"] as String, text = l["text"] as String)
            assertEquals(l["name"], nameOf(c.url))
            assertEquals(c.url, l["unnamed"], c.isUnnamed)
        }
    }

    @Test fun badges() {
        val b = map(all["badges"])
        assertEquals(b["colours"], Badge.colours.map { (name, ends) -> listOf(name, ends.first, ends.second) })
        assertEquals(b["signs"], Badge.signs.map { (name, path) -> listOf(name, path) })
        for (w in list(b["walls"])) {
            val want = map(w["badge"])
            assertEquals(Badge(want["sign"] as String, want["colour"] as String), Badge.of(w["id"] as String, w["icon"] as String, w["color"] as String))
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
                check(tidied[name], got, name)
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
