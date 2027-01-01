import XCTest
@testable import WallCore
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// Two phones and a real server: run by scripts/try-phones.sh, which starts one that nobody has set up.
@MainActor
final class LiveTests: XCTestCase {
    struct Phone {
        let store: Store, sync: Sync, files: FileStore, api: API
    }

    func phone(_ api: API, clock: ((String) -> Clock)? = nil) async throws -> Phone {
        let place = folder()
        let kept = try Kept(place.appendingPathComponent("wall.db").path)
        let store: Store
        if let clock { store = Store(kept: kept, clock: clock(newID())) } else { store = try await Store.open(kept) }
        let files = try FileStore(place, kept: kept)
        return Phone(store: store, sync: Sync(store: store, api: api, files: files, name: "Ada"), files: files, api: api)
    }

    func until(_ what: String, _ ok: () async throws -> Bool) async throws {
        for _ in 0..<100 {
            if try await ok() { return }
            try await Task.sleep(nanoseconds: 50_000_000)
        }
        XCTFail("not yet: \(what)")
    }

    func testTwoPhones() async throws {
        let env = ProcessInfo.processInfo.environment
        guard let origin = env["WALL_TEST_SERVER"], let code = env["WALL_TEST_CODE"] else { throw XCTSkip("no server") }
        let door = API(origin: origin, agent: "OpenTodoWall/test (iPhone)")
        let status = try await door.status()
        XCTAssertTrue(status.setup)
        do { _ = try await door.setUp(code: "wrong", name: "Ada", email: "ada@example.com", password: "correct horse"); XCTFail() } catch let e as Refusal { XCTAssertEqual(e.code, "wrong_code") }
        let (api, ada) = try await door.setUp(code: code, name: "Ada", email: "ada@example.com", password: "correct horse")
        XCTAssertEqual(ada.name, "Ada")
        let (other, _) = try await door.signIn(email: "ada@example.com", password: "correct horse")

        let a = try await phone(api), b = try await phone(other)
        await b.sync.start()
        XCTAssertEqual(b.sync.state, .saved)

        // Written before there was a network, it arrives by itself where the other looks.
        var (wall, note) = ("", "")
        a.store.edit { d in
            wall = d.add(.wall, ["title": .string("Città")])
            note = d.add(.card, ["wall": .string(wall), "text": .string("one"), "x": .number(1.5)])
        }
        await a.sync.start()
        try await until("the note at b") { b.store.cardsOf(wall).map(\.text) == ["one"] }

        // Each changes another field of the same card, and both end with the same.
        a.store.edit { $0.card(note, ["x": .number(300)]) }
        b.store.edit { $0.card(note, ["text": .string("two")]) }
        try await until("the same card") {
            a.store.cardsOf(wall) == b.store.cardsOf(wall) && a.store.cardsOf(wall).first?.text == "two" && a.store.cardsOf(wall).first?.x == 300
        }

        // A picture goes before the card that shows it.
        let png = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==")!
        let hash = try await a.files.add(picture: png, small: png)
        a.store.edit { $0.add(.card, ["wall": .string(wall), "type": .string("image"), "picture": .string(hash), "h": .number(50)]) }
        try await until("the picture at b") { b.store.cardsOf(wall).contains { $0.picture == hash } }
        let small = try await b.files.small(hash), whole = try await b.files.whole(hash, isPicture: true)
        XCTAssertEqual(try Data(contentsOf: small), png)
        XCTAssertEqual(try Data(contentsOf: whole), png)
        let plan = folder().appendingPathComponent("plan.pdf")
        try Data("%PDF-1.7 a plan".utf8).write(to: plan)
        let file = try await a.files.add(file: plan)
        await a.sync.run()
        let came = try await b.files.whole(file, isPicture: false)
        XCTAssertEqual(try Data(contentsOf: came), try Data(contentsOf: plan))

        // One that the server cannot read holds back nothing.
        let long = String(repeating: "a", count: 200_000)
        a.store.edit { $0.card(note, ["text": .string(long)]) }
        a.store.edit { $0.card(note, ["y": .number(77)]) }
        try await until("what came after") { b.store.cardsOf(wall).first { $0.id == note }?.y == 77 }
        var waits = try await a.store.kept.waits()
        XCTAssertEqual(waits, 0)

        // Who looks at the same wall.
        await a.sync.here(wall, Box(x: 0, y: 0, w: 100, h: 50))
        try await until("a at b") { b.sync.people.first?.view == [0, 0, 100, 50] }

        // Caught while the app was closed, and sent twice.
        let key = try await api.phoneKey()
        let caught = Caught(wall: wall, section: "Phone", cards: [.init(.note, text: "Ciao è"), .init(.image, picture: hash), .init(.file, text: "Plan", file: file, size: "15 pdf")])
        let body = folder().appendingPathComponent("body")
        try caught.write([.init(picture: hash, whole), .init(small: hash, small), .init(file: file, plan)], to: body)
        for _ in 0..<2 {
            let (said, answer) = try await URLSession.shared.upload(for: caught.request(origin: origin, key: key), fromFile: body)
            XCTAssertEqual((answer as? HTTPURLResponse)?.statusCode, 204, String(decoding: said, as: UTF8.self))
        }
        try await until("what was caught") { a.store.cardsOf(wall).contains { $0.text == "Ciao è" } }

        // With the file as it was beside the picture, from a server that says how much it takes.
        if try await api.status().me?.limits != nil {
            let more = Caught(wall: wall, section: "Phone", cards: [.init(.image, picture: hash, size: "15 jpg", original: file)])
            try more.write([.init(picture: hash, whole), .init(file: file, plan)], to: body)
            _ = try await URLSession.shared.upload(for: more.request(origin: origin, key: key), fromFile: body)
            try await until("the original") { a.store.cardsOf(wall).contains { $0.original == file && $0.about.kind == "jpg" } }
        }
        XCTAssertEqual(a.store.cardsOf(wall).filter { $0.type == .zone }.count, 1)
        XCTAssertEqual(a.store.cardsOf(wall).filter { $0.type == .file }.count, 1)

        // A phone whose clock is a day ahead.
        let c = try await phone(other) { Clock(device: $0, now: { Int64(Date().timeIntervalSince1970 * 1000) + 86_400_000 }) }
        c.store.edit { $0.add(.card, ["wall": .string(wall), "text": .string("from tomorrow")]) }
        await c.sync.start()
        XCTAssertEqual(c.sync.state, .saved)
        try await until("what the early phone wrote") { a.store.cardsOf(wall).contains { $0.text == "from tomorrow" } }

        // Signed out: it says so, and keeps what was not sent.
        try await other.signOut()
        b.store.edit { $0.card(note, ["text": .string("later")]) }
        try await until("signed out") { b.sync.state == .signedOut }
        waits = try await b.store.kept.waits()
        XCTAssertEqual(waits, 1)
        for p in [a, b, c] { p.sync.stop() }

        // Nobody there.
        let d = try await phone(API(origin: "http://127.0.0.1:9", agent: "test"))
        await d.sync.start()
        XCTAssertEqual(d.sync.state, .offline)
        d.sync.stop()
    }
}
