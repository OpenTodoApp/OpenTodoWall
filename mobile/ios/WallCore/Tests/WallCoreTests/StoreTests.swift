import XCTest
@testable import WallCore

func folder() -> URL {
    let url = FileManager.default.temporaryDirectory.appendingPathComponent(newID())
    try! FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
    return url
}

@MainActor
final class StoreTests: XCTestCase {
    func testAStepIsUndoneAsOne() async throws {
        let at = folder().appendingPathComponent("a.db").path
        let s = try await Store.open(try Kept(at))
        var (wall, note) = ("", "")
        s.edit { d in wall = d.add(.wall, ["title": .string("Kitchen")]) }
        s.edit { d in note = d.add(.card, ["wall": .string(wall), "type": .string("note"), "text": .string("")]) }
        s.edit(join: true) { d in d.card(note, ["text": .string("Lamps")]) }
        XCTAssertEqual(s.cardsOf(wall).map(\.text), ["Lamps"])
        s.undo()
        XCTAssertEqual(s.cardsOf(wall), [])
        XCTAssertEqual(s.tops().map(\.title), ["Kitchen"])
        s.redo()
        XCTAssertEqual(s.cardsOf(wall).map(\.text), ["Lamps"])
        // A card made and left empty leaves nothing to undo.
        var empty = ""
        s.edit { d in empty = d.add(.card, ["wall": .string(wall)]) }
        s.edit(join: true) { d in d.card(empty, ["gone": .bool(true)]) }
        s.undo()
        XCTAssertEqual(s.cardsOf(wall), [])
        s.redo()
        await s.settled()
        // Opened again, it is all there.
        let again = try await Store.open(try Kept(at))
        XCTAssertEqual(again.cardsOf(wall).map(\.text), ["Lamps"])
        XCTAssertFalse(again.canUndo)
    }

    func testACopyIsWholeAndUndone() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var (outer, copy) = ("", "")
        s.edit { d in
            outer = d.add(.wall, ["title": .string("Outer")])
            let inner = d.add(.wall, ["title": .string("Inner")])
            let a = d.add(.card, ["wall": .string(outer), "type": .string("wall"), "to": .string(inner)])
            let b = d.add(.card, ["wall": .string(outer), "text": .string("b"), "glow": .number(3)])
            d.add(.line, ["wall": .string(outer), "a": .string(a), "b": .string(b)])
            d.add(.card, ["wall": .string(inner), "text": .string("deep")])
        }
        s.edit { d in copy = s.copyWall(&d, outer) }
        XCTAssertEqual(s.tops().count, 2)
        let door = s.cardsOf(copy).first { $0.type == .wall }!
        XCTAssertEqual(s.cardsOf(door.to).map(\.text), ["deep"])
        XCTAssertEqual(s.linesOf(copy).count, 1)
        // What a newer Wall wrote goes along.
        XCTAssertEqual(s.cardsOf(copy).first { $0.text == "b" }?.more["glow"], .number(3))
        XCTAssertEqual(s.trail(door.to), [copy, door.to])
        s.undo()
        XCTAssertEqual(s.tops().count, 1)
    }

    func testWhatIsCaughtLandsInItsSection() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var wall = ""
        s.edit { d in
            wall = d.add(.wall, ["title": .string("Kitchen")])
            d.add(.card, ["wall": .string(wall), "text": .string("there"), "y": .number(40)])
        }
        s.land([["text": .string("one")], ["text": .string("two")], ["text": .string("three")]], on: wall, section: "Phone")
        s.land([["text": .string("four")]], on: wall, section: "phone ")
        let cards = s.cardsOf(wall)
        let zones = cards.filter { $0.type == .zone }
        XCTAssertEqual(zones.count, 1)
        XCTAssertEqual(Set(inside(zones[0], cards).map(\.text)), ["one", "two", "three", "four"])
        let notes = cards.filter { $0.type == .note }
        for a in notes { for b in notes where a.id != b.id { XCTAssertFalse(a.box.meets(b.box)) } }
    }

    func testWhatAPersonDoes() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var (wall, other) = ("", "")
        s.edit { d in (wall, other) = (d.add(.wall, ["title": .string("K")]), d.add(.wall, ["title": .string("O")])) }
        let ids = s.place((0..<5).map { ["text": .string("n \($0)")] }, on: wall, near: Point(x: 0, y: 0))
        func all() -> [Card] { s.cardsOf(wall) }
        for a in all() { for b in all() where a.id != b.id { XCTAssertFalse(a.box.meets(b.box)) } }
        let zone = s.placeZone("Z", around: Array(all().prefix(2)), on: wall, near: Point(x: 0, y: 0))
        XCTAssertEqual(s.carried([s.card(zone)!], on: wall).count, 3)
        s.connect(ids[0], ids[1], on: wall)
        s.connect(ids[0], ids[1], on: wall)
        XCTAssertEqual(s.linesOf(wall).count, 1)
        s.take([s.card(zone)!], from: wall, to: other)
        XCTAssertEqual([all().count, s.cardsOf(other).count, s.linesOf(other).count], [3, 3, 1])
        s.undo()
        XCTAssertEqual([all().count, s.linesOf(wall).count], [6, 1])
        // Let go on another card, it lies on top of it.
        let below = s.card(ids[4])!
        let moved = s.card(ids[0])!
        s.drop(s.held([moved], below.x - moved.x, below.y - moved.y, at: below.box.middle, on: wall), on: wall)
        XCTAssertGreaterThan(s.card(ids[0])!.z, below.z)
        s.wrote(ids[2], "To buy\n[ ] milk\n[x] eggs\n", before: s.card(ids[2])!.text, fresh: false)
        let tasks = s.makeTasks(s.card(ids[2])!)
        XCTAssertEqual(tasks.compactMap { s.card($0)?.text }, ["milk", "eggs"])
        XCTAssertEqual(s.card(ids[2])?.text, "To buy")
        s.tick(s.card(tasks[0])!, 0)
        XCTAssertEqual(s.card(tasks[0])?.done, true)
        s.wrote(ids[3], "- ", before: s.card(ids[3])!.text, fresh: false)
        XCTAssertNil(s.card(ids[3]))
        let ink = s.draw([Point(x: 5, y: 5), Point(x: 30, y: 9), Point(x: 60, y: 45)], on: wall)!
        XCTAssertEqual(s.card(ink)?.size, "55 40")
        XCTAssertEqual(Store.resized(s.card(ink)!, 55, 0).h, 80)
        let n = all().count
        s.duplicate(s.carried([s.card(zone)!], on: wall), on: wall)
        XCTAssertEqual(all().count, n + 2) // the section, and the one still in it
        s.remove([s.card(ink)!])
        XCTAssertEqual(all().count, n + 1)
    }

    func testColumns() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var wall = ""
        s.edit { d in wall = d.add(.wall, ["title": .string("K"), "gone": .bool(false)]) }
        let note: [String: Value] = ["type": .string("note"), "text": .string("one")]
        let ids = s.place([note, note, note], on: wall, near: Point(x: 0, y: 0))
        let column = s.placeColumn("To do", of: ids.compactMap { s.card($0) }, on: wall, near: Point(x: 0, y: 0))
        func order() -> [String] { inside(s.card(column)!, s.cardsOf(wall)).sorted { $0.y < $1.y }.map(\.id) }
        XCTAssertEqual(order(), ids)
        XCTAssertEqual(Set(ids.map { s.card($0)!.w }), [270])
        // The last one goes up, between the others.
        let last = s.card(ids[2])!, second = s.card(ids[1])!
        let by = second.y - last.y - 5
        s.drop(s.held([last], 30, by, at: Point(x: last.x + 40, y: last.y + by + 10), on: wall), on: wall)
        XCTAssertEqual(order(), [ids[0], ids[2], ids[1]])
        s.undo()
        XCTAssertEqual(order(), ids)
        // A new one goes after the first.
        let new = s.place([note], on: wall, near: Point(x: 0, y: 0), in: s.card(column), after: s.card(ids[0]))[0]
        XCTAssertEqual(order(), [ids[0], new, ids[1], ids[2]])
        // One that is written longer makes room, and what someone else wrote meanwhile stays.
        let was = s.card(column)!.h
        s.edit { $0.card(ids[0], ["text": .string("one\nfour")]) }
        s.wrote(ids[0], "zero\none", before: "one", fresh: false)
        XCTAssertEqual(s.card(ids[0])?.text, "zero\none\nfour")
        XCTAssertGreaterThan(s.card(column)!.h, was)
        // What is locked stays.
        s.lock([s.card(new)!])
        s.remove([s.card(new)!, s.card(ids[1])!])
        XCTAssertEqual(order(), [ids[0], new, ids[2]])
        s.turn(s.card(column)!)
        XCTAssertEqual(s.card(column)?.isColumn, false)
    }

    func testFinds() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        s.edit { d in
            let wall = d.add(.wall, ["title": .string("K")]), gone = d.add(.wall, ["title": .string("G")])
            d.add(.card, ["wall": .string(wall), "text": .string("Il Caffè della piazza")])
            d.add(.card, ["wall": .string(wall), "type": .string("image"), "h": .number(10), "colors": .strings(["#054372"])])
            d.add(.card, ["wall": .string(gone), "text": .string("caffè")])
            d.wall(gone, ["gone": .bool(true)])
        }
        XCTAssertEqual(s.find("piazza caffe").map(\.text), ["Il Caffè della piazza"])
        XCTAssertEqual(s.find("blu").map(\.card.type), [.image])
        XCTAssertEqual(s.find(" ").count, 0)
    }

    func testManyCardsAtOnce() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var wall = ""
        let start = Date()
        s.edit { d in
            wall = d.add(.wall, ["title": .string("Big")])
            for i in 0..<1000 { d.add(.card, ["wall": .string(wall), "type": .string("note"), "text": .string("n \(i)"), "x": .number(Double(i % 40) * 300), "y": .number(Double(i / 40) * 90)]) }
        }
        let next = tidy(s.cardsOf(wall), chosen: [], .reading)
        s.edit { d in for c in next { d.card(c.id, ["x": .number(c.x), "y": .number(c.y), "w": .number(c.w), "h": .number(c.h)]) } }
        s.undo()
        await s.settled()
        XCTAssertLessThan(Date().timeIntervalSince(start), 6) // not optimised here; a fraction on a phone
    }

    func testTheClockGoesOn() {
        var now: Int64 = 1_800_000_000_000
        let c = Clock(device: "devA", now: { now })
        XCTAssertEqual(c.stamp(), "1800000000000-0000-devA")
        XCTAssertEqual(c.stamp(), "1800000000000-0001-devA")
        c.see("1800000000500-000a-devB")
        XCTAssertEqual(c.stamp(), "1800000000500-000b-devA")
        now += 1000
        XCTAssertEqual(c.stamp(), "1800000001000-0000-devA")
    }

    func testValuesAsKept() {
        for v: Value in [.string("a \"b\"\n\\ è"), .string("12"), .number(-3.5), .number(4), .bool(true), .null, .strings(["a", "b"]), .object(["a": .list([.number(1)])])] {
            XCTAssertEqual(Value(json: v.json), v)
        }
        XCTAssertEqual(Value.number(4).json, "4")
    }

    func testWhatIsCopiedGoesAnywhere() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var (here, there, inner, ids) = ("", "", "", [String]())
        s.edit { d in
            here = d.add(.wall, ["title": .string("Here")])
            there = d.add(.wall, ["title": .string("There")])
            inner = d.add(.wall, ["title": .string("Inner"), "parent": .string(here)])
            func card(_ type: String, _ x: Double, _ y: Double, _ more: [String: Value]) -> String {
                d.add(.card, ["wall": .string(here), "type": .string(type), "x": .number(x), "y": .number(y), "w": .number(200), "h": .number(60)].merging(more) { $1 })
            }
            let a = card("note", 0, 0, ["text": .string("**a**"), "locked": .bool(true)])
            let b = card("task", 400, 0, ["text": .string("b")])
            ids = [a, b, card("wall", 0, 400, ["to": .string(inner)])]
            d.add(.line, [
                "wall": .string(here), "a": .string(a), "b": .string(b), "text": .string("so"),
                "color": .string("red"), "style": .string("dashed"), "ends": .string("both"),
            ])
        }
        func cards() -> [Card] { ids.compactMap { s.state.cards[$0] } }
        XCTAssertEqual(s.words(of: cards()), "a\n\n[ ] b\n\nInner")
        let made = s.copies(cards(), on: there, at: Point(x: 100, y: 50)).compactMap { s.card($0) }
        XCTAssertEqual(Set(made.map { [$0.x, $0.y] }), [[100, 50], [500, 50], [100, 450]])
        XCTAssertFalse(made.contains(where: \.locked))
        let line = try XCTUnwrap(s.linesOf(there).first)
        XCTAssertEqual([line.text, line.color, line.style, line.ends], ["so", "red", "dashed", "both"])
        s.turn(line)
        XCTAssertEqual(s.linesOf(there).map { [$0.a, $0.b] }, [[line.b, line.a]])
        // A wall goes neither on itself nor in one it holds.
        XCTAssertEqual(s.copies(cards(), on: inner, at: Point(x: 0, y: 0)).count, 2)
        s.undo()
        // Cut and pasted, they are the same cards.
        s.lock([cards()[0]])
        s.remove(cards())
        XCTAssertEqual(s.cardsOf(here), [])
        XCTAssertEqual(Set(s.bring(cards(), on: there, at: Point(x: 0, y: 900))), Set(ids))
        XCTAssertTrue(s.isOpen(inner))
        XCTAssertEqual(s.linesOf(there).count, 2)
        s.undo()
        XCTAssertEqual(s.cardsOf(there).count, 3)
    }

    func testWhatWaitsBesideAWall() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var (wall, a, b, c) = ("", "", "", "")
        s.edit { d in
            wall = d.add(.wall, ["title": .string("Here")])
            a = d.add(.card, ["wall": .string(wall), "type": .string("link"), "url": .string("https://example.com/a"), "text": .string("a"), "w": .number(300)])
            b = d.add(.card, ["wall": .string(wall), "text": .string("under"), "y": .number(100)])
            c = d.add(.card, ["wall": .string(wall), "type": .string("zone"), "x": .number(-20), "y": .number(-20), "w": .number(400), "h": .number(200)])
            d.add(.line, ["wall": .string(wall), "a": .string(a), "b": .string(b)])
        }
        // A link shows its page, and what is under it makes room.
        s.show([(a, ["text": .string("A page"), "picture": .string("p"), "colors": .strings(["#112233"])])])
        let link = s.card(a)!
        XCTAssertEqual(link.text, "A page")
        XCTAssertEqual(s.card(b)!.y, rounded(link.box.bottom + 20))
        XCTAssertGreaterThan(s.card(c)!.box.bottom, s.card(b)!.box.bottom)
        s.hidePages([link])
        XCTAssertEqual(s.card(a)!.shown, 0)
        // Off the wall it takes its lines along; sections stay.
        s.putAside(s.cardsOf(wall))
        XCTAssertEqual(s.cardsOf(wall).map(\.id), [c])
        XCTAssertEqual(Set(s.asideOf(wall).map(\.id)), [a, b])
        XCTAssertEqual(s.linesOf(wall).count, 0)
        s.addAside([["text": .string("later")]], to: wall)
        XCTAssertEqual(s.asideOf(wall).first?.text, "later")
        s.putDown(a, near: Point(x: 900, y: 900))
        s.putDown(b, near: Point(x: 900, y: 900))
        XCTAssertEqual(s.linesOf(wall).count, 1)
        XCTAssertFalse(s.card(a)!.box.meets(s.card(b)!.box))
        s.undo()
        XCTAssertTrue(s.card(b)!.aside)
    }

    func testATemplateBeginsAWall() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var (wall, empty) = ("", "")
        s.edit { d in
            wall = d.add(.wall, ["title": .string("Trip"), "icon": .string("plane")])
            d.add(.card, ["wall": .string(wall), "text": .string("Pack")])
            d.add(.card, ["wall": .string(wall), "text": .string("not yet"), "aside": .bool(true)])
            empty = d.add(.wall, ["title": .string("")])
        }
        s.saveTemplate(wall)
        let t = s.templates()[0]
        XCTAssertEqual(Set(s.tops().map(\.id)), [wall, empty])
        XCTAssertGreaterThan(s.workedOn(t.id), 0)
        s.begin(empty, from: t.id, named: true)
        XCTAssertEqual(s.title(empty), "Trip")
        XCTAssertEqual(s.state.walls[empty]?.icon, "plane")
        XCTAssertEqual(s.cardsOf(empty).map(\.text), ["Pack"])
        s.undo()
        XCTAssertEqual(s.title(empty), "")
        XCTAssertEqual(s.cardsOf(empty).count, 0)
    }

    func testADrawingStaysWhereItWasDrawn() async throws {
        let s = try await Store.open(try Kept(":memory:"))
        var (wall, ink) = ("", "")
        s.edit { d in
            wall = d.add(.wall, ["title": .string("W")])
            func card(_ type: String, _ b: Box, _ more: [String: Value] = [:]) -> String {
                d.add(.card, ["wall": .string(wall), "type": .string(type), "x": .number(b.x), "y": .number(b.y), "w": .number(b.w), "h": .number(b.h)].merging(more) { $1 })
            }
            _ = card("zone", Box(x: 0, y: 0, w: 314, h: 300), ["size": .string("column")])
            _ = card("note", Box(x: 22, y: 66, w: 270, h: 60), ["text": .string("a")])
            ink = card("ink", Box(x: 30, y: 70, w: 100, h: 20))
        }
        func at() -> [Double] { s.card(ink).map { [$0.x, $0.y, $0.w] } ?? [] }
        XCTAssertEqual(at(), [30, 70, 100])
        s.tidy(wall)
        let zone = try XCTUnwrap(s.cardsOf(wall).first { $0.type == .zone })
        XCTAssertEqual(at(), [zone.x + 30, zone.y + 70, 100])
        XCTAssertNil(s.column(under: [try XCTUnwrap(s.card(ink))], at: Point(x: 100, y: 100), on: wall))
    }

    func testHashes() throws {
        XCTAssertEqual(Hash.of(Data("abc".utf8)), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
        XCTAssertEqual(Hash.of(Data()), "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855")
    }

    func testAddresses() {
        XCTAssertEqual(ServerAddress.parse("wall.example.com/"), .ok(origin: "https://wall.example.com", insecure: false))
        XCTAssertEqual(ServerAddress.parse("http://192.168.1.4:8080"), .ok(origin: "http://192.168.1.4:8080", insecure: true))
        XCTAssertEqual(ServerAddress.parse("http://example.com"), .needsHttps(suggestion: "https://example.com"))
        XCTAssertEqual(ServerAddress.parse("a b"), .invalid)
    }

    /// After the server went back to a backup, all that holds here waits for it again, under the same ids.
    func testSendsAgain() async throws {
        let kept = try Kept(":memory:")
        let a = Change(id: "one", kind: "wall", entity: "w", field: "title", value: .string("A"), at: "0000000000001-0000-x", step: "s")
        var b = a
        (b.id, b.at, b.value) = ("two", "0000000000002-0000-x", .string("B"))
        try await kept.keep([a, b], mine: false, seq: 7)
        let last = try await kept.about("last")
        XCTAssertEqual(last, "two")
        try await kept.again()
        let waits = try await kept.outbox(10).map(\.change)
        XCTAssertEqual(waits, [b])
        let seq = try await kept.about("seq")
        XCTAssertEqual(seq, "0")
    }
}
