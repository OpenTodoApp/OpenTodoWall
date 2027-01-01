import XCTest
@testable import WallCore

/// What the web app answers, in mobile/contract/wall.json (web/src/contract.test.ts): this must answer the same.
final class ContractTests: XCTestCase {
    static let all: [String: Any] = {
        let here = URL(fileURLWithPath: #filePath)
        let file = (0..<5).reduce(here) { at, _ in at.deletingLastPathComponent() }.appendingPathComponent("contract/wall.json")
        return try! JSONSerialization.jsonObject(with: Data(contentsOf: file)) as! [String: Any]
    }()
    var all: [String: Any] { Self.all }

    override class func setUp() {
        Measure.width = { s, look in
            s.unicodeScalars.reduce(0) { $0 + Double($1.value % 7 + 4) * look.size / 15 }
        }
    }

    func list(_ v: Any?) -> [[String: Any]] { v as! [[String: Any]] }
    func number(_ v: Any?) -> Double { (v as! NSNumber).doubleValue }
    func numbers(_ v: Any?) -> [Double] { (v as! [NSNumber]).map(\.doubleValue) }
    func box(_ v: Any?) -> Box { let n = numbers(v); return Box(x: n[0], y: n[1], w: n[2], h: n[3]) }
    func same(_ a: [Double], _ b: [Double], _ what: String = "", line: UInt = #line) {
        XCTAssertEqual(a.count, b.count, what, line: line)
        for (x, y) in zip(a, b) { XCTAssertEqual(x, y, accuracy: 0.0011, "\(what) \(a) \(b)", line: line) }
    }
    func card(_ fields: Any?) -> Card {
        let fields = fields as! [String: Any]
        var c = Card(id: fields["id"] as! String)
        let data = try! JSONSerialization.data(withJSONObject: fields)
        for (k, v) in try! JSONDecoder().decode([String: Value].self, from: data) where k != "id" { c.take(k, v) }
        return c
    }

    func runs(_ v: Any?) -> [Run] {
        (v as! [[String]]).map { Run($0[0], bold: $0[1].contains("b"), italic: $0[1].contains("i"), strike: $0[1].contains("s"), url: $0[2].isEmpty ? nil : $0[2]) }
    }
    func cards(_ v: Any?) -> [Card] { (v as! [Any]).map { card($0) } }
    func check(_ got: [Card], _ want: Any?, _ what: String, line: UInt = #line) {
        let want = want as! [[Any]]
        XCTAssertEqual(got.map(\.id), want.map { $0[0] as! String }, what, line: line)
        for (c, w) in zip(got, want) { same([c.x, c.y, c.w, c.h], w.dropFirst().map(number), "\(what) \(c.id)", line: line) }
    }

    func testWords() {
        for c in list(all["words"]) {
            let (text, width, size) = (c["text"] as! String, number(c["width"]), c["size"] as! String)
            let got = linesOf(text, width, size: size)
            let want = (c["lines"] as! [[Any]]).map {
                TextLine(text: $0[0] as! String, runs: runs($0[6]), style: Style(rawValue: $0[1] as! String)!, first: $0[2] as! Bool, source: $0[3] as! Int, y: number($0[4]), height: number($0[5]))
            }
            XCTAssertEqual(got, want, "\(text) in \(width) \(size)")
        }
    }

    func testWriting() {
        let w = all["writing"] as! [String: Any]
        for c in list(w["next"]) {
            let got = nextLine(c["text"] as! String, c["at"] as! Int)
            let want = c["next"] as! [String: Any]
            XCTAssertEqual(got.text, want["text"] as? String)
            XCTAssertEqual(got.at, want["at"] as? Int)
        }
        for c in list(w["ticked"]) { XCTAssertEqual(toggleLine(c["text"] as! String, c["line"] as! Int), c["ticked"] as? String) }
        for c in list(w["tasks"]) {
            let got = tasksIn(c["text"] as! String)
            XCTAssertEqual(got.rest, c["rest"] as? String)
            XCTAssertEqual(got.tasks.map { "\($0.text) \($0.done)" }, list(c["tasks"]).map { "\($0["text"]!) \($0["done"] as! Bool)" })
        }
    }

    func testMarks() {
        let m = all["marks"] as! [String: Any]
        for c in list(m["runs"]) {
            let line = c["line"] as! String
            XCTAssertEqual(runsOf(line), runs(c["runs"]), line)
            XCTAssertEqual(bare(line), c["bare"] as? String)
            XCTAssertEqual(literal(line), c["literal"] as? String)
        }
        for (name, act) in [
            ("marked", { $0.marked($1["mark"] as! String) }), ("links", { $0.linked($1["url"] as! String) }), ("begun", { $0.begun($1["as"] as! String) }),
        ] as [(String, (Selected, [String: Any]) -> Selected)] {
            for c in list(m[name]) {
                func read(_ c: [String: Any]) -> Selected { Selected(c["text"] as! String, c["from"] as! Int, c["to"] as! Int) }
                XCTAssertEqual(act(read(c), c), read(c["next"] as! [String: Any]), "\(name) \(c)")
            }
        }
    }

    func testColumns() {
        let c = all["columns"] as! [String: Any]
        for (i, step) in list(c["steps"]).enumerated() { check(settled(cards(c["cards"]), cards(step["after"])), step["settled"], "step \(i)") }
    }

    func testArranging() {
        let a = all["arranging"] as! [String: Any]
        let all = cards(a["cards"]), ids = a["chosen"] as! [String]
        for (how, want) in a["to"] as! [String: [[Any]]] {
            let got = aligned(all, all.filter { ids.contains($0.id) }, Align(rawValue: how)!)
            XCTAssertEqual(got.map(\.id).sorted(), want.map { $0[0] as! String }.sorted(), how)
            for w in want { same(got.first { $0.id == w[0] as! String }.map { [$0.at.x, $0.at.y] }!, [number(w[1]), number(w[2])], how) }
        }
    }

    func testDrawing() {
        let d = all["drawing"] as! [String: Any]
        let points = (0..<7).map { Point(x: Double($0 * $0), y: Double($0)) }
        XCTAssertEqual(thinned(points, apart: 6).map { [$0.x, $0.y] }, (d["thinned"] as! [Any]).map { numbers($0) })
        for c in list(d["passes"]) {
            let at = numbers(c["at"])
            XCTAssertEqual(card(d["card"]).passes(Point(x: at[0], y: at[1]), reach: at[2]), c["yes"] as? Bool, "\(at)")
        }
    }

    func testCrops() {
        let c = all["crops"] as! [String: Any]
        for o in list(c["of"]) {
            var c = Card()
            c.crop = o["crop"] as! String
            same([c.part.x, c.part.y, c.part.w, c.part.h], numbers(o["part"]), c.crop)
        }
        for o in list(c["to"]) {
            let got = Card().cropped(Box(x: 5, y: 6, w: 300, h: 200), box(o["part"])), want = o["card"] as! [String: Any]
            same([got.x, got.y, got.w, got.h], ["x", "y", "w", "h"].map { number(want[$0]) })
            XCTAssertEqual(got.crop, want["crop"] as? String)
        }
    }

    func testTogether() {
        for c in all["together"] as! [[String: String]] {
            XCTAssertEqual(merge(c["before"]!, mine: c["mine"]!, theirs: c["theirs"]!), c["both"], "\(c)")
        }
    }

    @MainActor func testRecent() throws {
        let r = all["recent"] as! [String: Any]
        let store = Store(kept: try Kept(":memory:"), clock: Clock(device: "dev"))
        store.take(try JSONDecoder().decode([Change].self, from: JSONSerialization.data(withJSONObject: r["changes"]!)))
        XCTAssertEqual(store.tops().map(\.id), r["tops"] as? [String])
        for (inner, want) in [(false, r["outer"]), (true, r["inner"])] {
            let want = want as! [[Any]], got = store.recent(inner: inner)
            XCTAssertEqual(got.map(\.wall.id), want.map { $0[0] as! String })
            XCTAssertEqual(got.map { Double($0.at) }, want.map { number($0[1]) })
        }
        XCTAssertEqual(Set(store.find("CAFFE").map { [$0.card.id, $0.text] }), Set(r["found"] as! [[String]]))
        XCTAssertEqual(store.templates().map(\.id), r["templates"] as? [String])
        let on = [store.cardsOf("w2").map(\.id), store.asideOf("w2").map(\.id), store.linesOf("w2").map(\.id), store.commentsOf("w2").map(\.id)]
        XCTAssertEqual(on, r["on"] as? [[String]])
    }

    func testRoom() {
        for w in list(all["room"]) {
            for g in list(w["grown"]) {
                let one = card(g["one"]), got = roomFor(cards(w["cards"]), [one])
                let want = Dictionary(uniqueKeysWithValues: (g["made"] as! [[Any]]).map { ($0[0] as! String, [$0[1] as? Double, $0[2] as? Double]) })
                XCTAssertEqual(got.mapValues { [$0.y, $0.h] }, want, one.id)
            }
        }
    }

    func testLinks() {
        for l in list(all["links"]) {
            var c = Card()
            (c.type, c.url, c.text) = (.link, l["url"] as! String, l["text"] as! String)
            XCTAssertEqual(Card.name(of: c.url), l["name"] as? String)
            XCTAssertEqual(c.isUnnamed, l["unnamed"] as? Bool, c.url)
        }
    }

    func testBadges() {
        let b = all["badges"] as! [String: Any]
        XCTAssertEqual(Badge.colours.map { [$0.name, $0.top, $0.bottom] }, b["colours"] as? [[String]])
        XCTAssertEqual(Badge.signs.map { [$0.name, $0.path] }, b["signs"] as? [[String]])
        for w in list(b["walls"]) {
            let want = w["badge"] as! [String: String]
            XCTAssertEqual(Badge(w["id"] as! String, icon: w["icon"] as! String, color: w["color"] as! String), Badge(sign: want["sign"]!, colour: want["colour"]!))
        }
    }

    func testTables() {
        let t = all["tables"] as! [String: Any]
        for c in list(t["laid"]) {
            let text = c["text"] as! String
            let got = TableText.layOut(text, number(c["width"]))
            XCTAssertEqual(got.height, number(c["height"]))
            for (g, w) in zip(got.columns, c["columns"] as! [[Any]]) {
                same([g.x, g.w], [number(w[0]), number(w[1])])
                XCTAssertEqual(g.number, w[2] as? Bool)
            }
            XCTAssertEqual(got.rows, list(c["rows"]).map { TableText.Row(y: number($0["y"]), h: number($0["h"]), cells: $0["cells"] as! [[String]]) })
            XCTAssertEqual(TableText.naturalWidth(text), number(t["natural"]))
            XCTAssertEqual(TableText.markdown(text), t["markdown"] as? String)
        }
        for c in list(t["kept"]) { XCTAssertEqual(TableText.textOf(TableText.rowsOf(c["text"] as! String)), c["kept"] as? String) }
        for c in list(t["pasted"]) { XCTAssertEqual(TableText.pasted(c["text"] as! String), c["table"] as? String, c["text"] as! String) }
    }

    func testCards() {
        for o in list(all["cards"]) {
            let c = card(o["card"])
            XCTAssertEqual(c.height, number(o["height"]), c.id)
            XCTAssertEqual(c.headline, o["head"] as? String, c.id)
            XCTAssertEqual(c.words(), o["words"] as? String, c.id)
            if c.type == .file { XCTAssertEqual(c.about.line, o["about"] as? String) }
        }
    }

    func testGeometry() {
        let g = all["geometry"] as! [String: Any]
        for c in list(g["curves"]) {
            let k = Curve(box(c["a"]), box(c["b"]))
            same([k.from, k.c1, k.c2, k.to, k.mid].flatMap { [$0.x, $0.y] } + [k.turn], numbers(c["at"]))
        }
        let boxes = [Box(x: 0, y: 0, w: 260, h: 90), Box(x: 400, y: 20, w: 200, h: 200), Box(x: -300, y: 400, w: 100, h: 50)]
        for c in list(g["snaps"]) {
            let s = snap(Box(x: 134, y: 215, w: 260, h: 90), boxes, reach: number(c["reach"]))
            same([s.dx, s.dy], numbers(c["by"]))
            XCTAssertEqual(s.guides, list(c["guides"]).map { Guide(upright: $0["axis"] as! String == "x", at: number($0["at"]), from: number($0["from"]), to: number($0["to"])) })
        }
        for c in list(g["lens"]) {
            let l = Lens(Box(x: 10, y: 20, w: 380, h: 270), box(c["content"]))
            same([l.m, l.x, l.y], numbers(c["to"]))
        }
        XCTAssertEqual(smooth((0..<5).map { Point(x: Double($0) * 10.04, y: Double(($0 * $0 * 7) % 11)) }), g["smooth"] as? String)
    }

    func testOrder() {
        for o in list((all["order"] as! [String: Any])["walls"]) {
            let cards = (o["cards"] as! [Any]).map { card($0) }
            XCTAssertEqual(cards.filter { $0.type == .zone }.map { inside($0, cards).map(\.id) }, o["inside"] as? [[String]])
            let tidied = o["tidied"] as! [String: [[Any]]]
            let n = cards.count
            for (name, got) in [
                ("reading", tidy(cards, chosen: [], .reading)), ("colour", tidy(cards, chosen: [], .colour)),
                ("some", tidy(cards, chosen: Array(cards[(n - 9)..<(n - 3)]), .reading)),
                ("first", tidy(cards, chosen: [cards[0]], .reading)),
            ] {
                XCTAssertEqual(got.map(\.id), tidied[name]!.map { $0[0] as! String }, name)
                for (c, w) in zip(got, tidied[name]!) { same([c.x, c.y, c.w, c.h], w.dropFirst().map(number), "\(name) \(c.id)") }
            }
            let page = partsOf(cards)
            XCTAssertEqual(page.map { $0.zone?.id }, list(o["page"]).map { $0["zone"] as? String })
            XCTAssertEqual(page.map { $0.blocks.map { $0.map(\.id) } }, list(o["page"]).map { $0["blocks"] as! [[String]] })
        }
    }

    func testColours() {
        let c = all["colours"] as! [String: Any]
        for h in c["hues"] as! [[Any]] { same([Colour.hueOf([h[0] as! String])], [number(h[1])]) }
        for n in c["near"] as! [[Any]] { XCTAssertEqual(Colour.isNear([n[1] as! String], n[0] as! String), n[2] as? Bool, "\(n)") }
        let p = c["pixels"] as! [String: Any]
        XCTAssertEqual(Colour.standOut(numbers(p["pixels"]).map { UInt8($0) }), p["found"] as? [String])
    }

    func testMerging() throws {
        let m = all["merging"] as! [String: Any]
        let s = Merged()
        let data = try JSONSerialization.data(withJSONObject: m["changes"]!)
        for c in try JSONDecoder().decode([Change].self, from: data) { s.apply(c) }
        let on = OnWalls(s)
        XCTAssertEqual(s.walls.values.map(\.title), list(m["walls"]).map { $0["title"] as! String })
        XCTAssertEqual(on.cards["wall1"], (m["cards"] as! [Any]).map { card($0) })
        XCTAssertEqual(on.lines["wall1"]?.map(\.id), m["lines"] as? [String])
        XCTAssertEqual(on.comments["wall1"]?.map(\.id), m["comments"] as? [String])
    }
}
