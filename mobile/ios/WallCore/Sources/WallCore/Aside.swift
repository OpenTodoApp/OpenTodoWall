import Foundation

// What waits beside a wall, the walls others begin from, and links that show their page (web/src/board/Board.ts, room.ts and
// links.ts).

extension Store {
    /// Takes cards off the wall, to wait beside it. Sections and walls are places, and stay.
    public func putAside(_ cards: [Card]) {
        edit { d in for c in cards where c.type != .zone && c.type != .wall && !c.locked { d.card(c.id, ["aside": .bool(true)]) } }
    }

    /// The same with new ones.
    public func addAside(_ cards: [[String: Value]], to wall: String) {
        edit { d in
            for fields in cards {
                d.add(.card, ["w": .number(260), "x": .number(0), "y": .number(0), "z": .number(0), "gone": .bool(false)].merging(fields) { $1 }
                    .merging(["wall": .string(wall), "aside": .bool(true)]) { $1 })
            }
        }
    }

    /// Gives one of them its place, where there is room near a point.
    public func putDown(_ id: String, near: Point) {
        guard let c = card(id), c.aside else { return }
        let r = c.box
        bring([c], on: c.wall, at: freeSpot(r.w, max(r.h, 100), near: near, among: cardsOf(c.wall)))
    }

    /// A wall like this one, kept to begin others from.
    public func saveTemplate(_ wall: String) { edit { d in d.wall(copyWall(&d, wall), ["template": .bool(true)]) } }

    /// Puts all that is on a template on an empty wall, and gives it its look; its name too, when the wall has none of its own.
    public func begin(_ wall: String, from template: String, named: Bool) {
        guard let t = state.walls[template] else { return }
        edit { d in
            if named {
                var look: [String: Value] = ["title": .string(t.title)]
                if !t.icon.isEmpty { look["icon"] = .string(t.icon) }
                if !t.color.isEmpty { look["color"] = .string(t.color) }
                d.wall(wall, look)
            }
            copyOnto(&d, template, wall)
        }
    }

    /// Gives links what their pages say of themselves, in one step; the cards under those that grow make room.
    public func show(_ pages: [(id: String, fields: [String: Value])]) {
        edit { d in
            // One may have been deleted while its page was asked.
            let grown = pages.compactMap { page -> Card? in
                guard var c = card(page.id) else { return nil }
                d.card(page.id, page.fields)
                for (k, v) in page.fields { c.take(k, v) }
                return c
            }
            for wall in Set(grown.map(\.wall)).sorted() {
                for (id, place) in roomFor(cardsOf(wall), grown.filter { $0.wall == wall && !$0.aside }) {
                    if let y = place.y { d.card(id, ["y": .number(y)]) }
                    if let h = place.h { d.card(id, ["h": .number(h)]) }
                }
            }
        }
    }

    /// Links show only their names again.
    public func hidePages(_ links: [Card]) {
        edit { d in for c in links { d.card(c.id, ["picture": .string(""), "colors": .strings([])]) } }
    }
}

extension Card {
    /// What a link is called by its address alone.
    public static func name(of address: String) -> String {
        guard let u = URLComponents(string: address) else { return address }
        var last = u.percentEncodedPath.split(separator: "/").last.map(String.init) ?? ""
        last = last.removingPercentEncoding ?? last
        last = last.replacingOccurrences(of: #"\.[A-Za-z0-9_]{2,4}$"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: "[-_]+", with: " ", options: .regularExpression)
        return last.isEmpty ? host(of: u) : last
    }
    private static func host(of u: URLComponents) -> String {
        let host = u.host ?? ""
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    /// Whether nobody gave a link its name.
    public var isUnnamed: Bool {
        text.isEmpty || text == url || text == Card.name(of: url) || text == URLComponents(string: url).map(Card.host)
    }

    /// Whether a page can be asked for its picture.
    public var canShow: Bool {
        guard type == .link, let u = URLComponents(string: url), !(u.host ?? "").isEmpty else { return false }
        return ["http", "https"].contains(u.scheme?.lowercased() ?? "")
    }
}

/// Where the cards under some that grow go, so that none is covered: down, as little as it takes, and their sections grow with
/// them. What is in a column has its place from it.
public func roomFor(_ cards: [Card], _ grown: [Card]) -> [String: (y: Double?, h: Double?)] {
    let gap = 20.0
    let zones = cards.filter { $0.type == .zone }
    let settled = Set(zones.filter(\.isColumn).flatMap { inside($0, cards).map(\.id) })
    let was = Dictionary(cards.map { ($0.id, $0.box) }) { $1 }
    var now = was
    var pushed: [String: (y: Double?, h: Double?)] = [:]
    var waiting = grown.filter { !settled.contains($0.id) && was[$0.id] != nil }.sorted { $0.y < $1.y }
    for c in waiting { now[c.id]!.h = c.height }
    var i = 0
    while i < waiting.count {
        let c = waiting[i], old = was[c.id]!, next = now[c.id]!
        i += 1
        for o in cards {
            let r = now[o.id]!
            if o.id == c.id || was[o.id]!.y < old.bottom - 1 || o.type == .zone || o.locked || settled.contains(o.id) || !next.meets(r) { continue }
            let y = rounded(next.bottom + gap)
            now[o.id]!.y = y
            pushed[o.id] = (y, nil)
            waiting.append(o)
        }
    }
    for z in zones where !z.isColumn {
        let most = inside(z, cards).filter { now[$0.id] != was[$0.id] }.map { now[$0.id]!.bottom + gap }.max() ?? 0
        if most > z.y + z.h { pushed[z.id] = (nil, rounded(most - z.y)) }
    }
    return pushed
}
