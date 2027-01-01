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

    func testWords() {
        for c in list(all["words"]) {
            let (text, width, size) = (c["text"] as! String, number(c["width"]), c["size"] as! String)
            let got = linesOf(text, width, size: size)
            let want = (c["lines"] as! [[Any]]).map {
                TextLine(text: $0[0] as! String, style: Style(rawValue: $0[1] as! String)!, first: $0[2] as! Bool, source: $0[3] as! Int, y: number($0[4]), height: number($0[5]))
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
