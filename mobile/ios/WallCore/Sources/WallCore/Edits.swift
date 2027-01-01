import Foundation

// What a person does to the cards of a wall, each as one step (web/src/board/Board.ts).

extension Store {
    public func card(_ id: String) -> Card? { _ = version; return state.cards[id].flatMap { $0.gone ? nil : $0 } }

    private func top(_ wall: String) -> Double { cardsOf(wall).reduce(0) { max($0, $1.z) } }

    /// Cards, with what is in the zones among them.
    public func carried(_ cards: [Card], on wall: String) -> [Card] {
        let all = cardsOf(wall)
        var ids = Set(cards.map(\.id))
        for z in cards where z.type == .zone { ids.formUnion(inside(z, all).map(\.id)) }
        return all.filter { ids.contains($0.id) }
    }

    /// Puts new cards on a wall where there is room, nearest to a point, and returns their ids.
    @discardableResult
    public func place(_ cards: [[String: Value]], on wall: String, near: Point, exactly: Bool = false) -> [String] {
        guard !cards.isEmpty else { return [] }
        let made = cards.map { fields in
            var c = Card()
            for (k, v) in fields { c.take(k, v) }
            return c
        }
        // A few come side by side; the person tidies them, or leaves them.
        let columns = Int(Double(made.count).squareRoot().rounded(.up))
        let wide = made.map(\.w).max()! + 20
        var ends = Array(repeating: 0.0, count: columns)
        let boxes = made.enumerated().map { i, c in
            let k = made.count < 4 ? i % columns : ends.firstIndex(of: ends.min()!)!
            let box = Box(x: Double(k) * wide, y: ends[k], w: c.w, h: max(c.height, 1))
            ends[k] += box.h + 20
            return box
        }
        let all = bounds(boxes)
        let corner = exactly
            ? Point(x: near.x - all.w / 2, y: near.y - min(all.h / 2, 200)) : freeSpot(all.w, max(all.h, 100), near: near, among: cardsOf(wall))
        let z = top(wall)
        var ids: [String] = []
        edit { d in
            for (i, fields) in cards.enumerated() {
                var fields = fields
                fields["wall"] = .string(wall)
                fields["gone"] = .bool(false)
                fields["z"] = .number(made[i].type == .zone ? 0 : z + 1 + Double(i))
                fields["x"] = .number(rounded(corner.x + boxes[i].x))
                fields["y"] = .number(rounded(corner.y + boxes[i].y))
                ids.append(d.add(.card, fields))
            }
        }
        return ids
    }

    /// A new wall, as a card on this one.
    public func placeWall(_ title: String, on wall: String, near: Point) -> String {
        let p = freeSpot(380, 270, near: near, among: cardsOf(wall))
        let z = top(wall) + 1
        var id = ""
        edit { d in
            let to = d.add(.wall, ["title": .string(title), "gone": .bool(false)])
            id = d.add(.card, [
                "type": .string("wall"), "wall": .string(wall), "to": .string(to), "gone": .bool(false), "z": .number(z),
                "w": .number(380), "h": .number(270), "x": .number(rounded(p.x)), "y": .number(rounded(p.y)),
            ])
        }
        return id
    }

    /// A section around some cards, or an empty one.
    public func placeZone(_ title: String, around cards: [Card], on wall: String, near: Point) -> String {
        let cards = cards.filter { $0.type != .zone }
        var r = bounds(cards.map(\.box))
        if cards.isEmpty {
            let p = freeSpot(624, 418, near: near, among: cardsOf(wall))
            r = Box(x: p.x + 22, y: p.y + 66, w: 580, h: 330)
        }
        var id = ""
        edit { d in
            id = d.add(.card, [
                "type": .string("zone"), "wall": .string(wall), "text": .string(title), "gone": .bool(false),
                "x": .number(rounded(r.x - 22)), "y": .number(rounded(r.y - 66)), "w": .number(rounded(r.w + 44)), "h": .number(rounded(r.h + 88)),
            ])
        }
        return id
    }

    /// Leaves cards where they were let go. What is put on another card lies on top of it.
    public func drop(_ moved: [String: Box], on wall: String) {
        let all = cardsOf(wall)
        let rest = all.filter { moved[$0.id] == nil && $0.type != .zone }
        let z = top(wall) + 1
        edit { d in
            for c in all {
                guard let r = moved[c.id] else { continue }
                var fields: [String: Value] = ["x": .number(rounded(r.x)), "y": .number(rounded(r.y))]
                if c.type != .zone, rest.contains(where: { $0.z >= c.z && $0.box.meets(r) }) { fields["z"] = .number(z) }
                d.card(c.id, fields)
            }
        }
    }

    /// How a card is when its corner is pulled: pictures and drawings keep their shape; text finds its own height.
    public static func resized(_ c: Card, _ dx: Double, _ dy: Double) -> Box {
        var r = c.box
        r.w = max(c.type == .ink ? 16 : 90, r.w + dx)
        if c.type == .image || c.type == .ink || (c.type == .file && !c.picture.isEmpty) {
            r.h = c.height * r.w / c.w
        } else if c.h == 0 || c.isWords {
            var n = c
            n.w = rounded(r.w)
            r.h = n.height
        } else {
            r.h = max(c.type == .wall ? Metrics.head + 60 : 70, r.h + dy)
        }
        return r
    }

    public func resize(_ c: Card, to r: Box) {
        edit { d in
            d.card(c.id, ["w": .number(rounded(r.w))])
            if c.h != 0 { d.card(c.id, ["h": .number(rounded(r.h))]) }
        }
    }

    public func connect(_ a: String, _ b: String, on wall: String) {
        guard a != b, !linesOf(wall).contains(where: { $0.a == a && $0.b == b }) else { return }
        edit { $0.add(.line, ["wall": .string(wall), "a": .string(a), "b": .string(b), "gone": .bool(false)]) }
    }

    /// Takes cards and a line away; the wall behind a wall's card goes with it.
    public func remove(_ cards: [Card], line: String? = nil) {
        edit { d in
            for c in cards {
                d.card(c.id, ["gone": .bool(true)])
                if c.type == .wall { d.wall(c.to, ["gone": .bool(true)]) }
            }
            if let line { d.line(line, ["gone": .bool(true)]) }
        }
    }

    @discardableResult
    public func duplicate(_ cards: [Card], on wall: String) -> [String] {
        let z = top(wall) + 1
        var now: [String: String] = [:]
        edit { d in
            for c in cards {
                var fields = c.fields
                if c.type == .wall { fields["to"] = .string(copyWall(&d, c.to)) }
                (fields["x"], fields["y"], fields["z"]) = (.number(c.x + 28), .number(c.y + 28), .number(z))
                now[c.id] = d.add(.card, fields)
            }
            for l in linesOf(wall) {
                guard let a = now[l.a], let b = now[l.b] else { continue }
                d.add(.line, ["wall": .string(wall), "a": .string(a), "b": .string(b), "text": .string(l.text), "gone": .bool(false)])
            }
        }
        return Array(now.values)
    }

    /// Takes cards to another wall, below what is there, keeping their places beside each other.
    public func take(_ cards: [Card], from: String, to: String) {
        let cards = carried(cards, on: from).filter { $0.type != .wall || !trail(to).contains($0.to) }
        guard !cards.isEmpty, from != to else { return }
        let (mine, there) = (bounds(cards.map(\.box)), cardsOf(to))
        let all = bounds(there.map(\.box))
        let corner = there.isEmpty ? Point(x: 0, y: 0) : Point(x: all.x, y: all.bottom + 60)
        let ids = Set(cards.map(\.id)), z = top(to) + 1
        edit { d in
            for (i, c) in cards.enumerated() {
                d.card(c.id, [
                    "wall": .string(to), "x": .number(rounded(corner.x + c.x - mine.x)), "y": .number(rounded(corner.y + c.y - mine.y)),
                    "z": .number(z + Double(i)),
                ])
            }
            for l in linesOf(from) {
                if ids.contains(l.a), ids.contains(l.b) { d.line(l.id, ["wall": .string(to)]) }
                else if ids.contains(l.a) || ids.contains(l.b) { d.line(l.id, ["gone": .bool(true)]) }
            }
        }
    }

    /// Puts a wall, or what is chosen on it, in order.
    public func tidy(_ wall: String, chosen: [Card] = [], _ order: Order = .reading) {
        let next = WallCore.tidy(cardsOf(wall), chosen: chosen, order)
        edit { d in
            for c in next { d.card(c.id, ["x": .number(c.x), "y": .number(c.y), "w": .number(c.w), "h": .number(c.h)]) }
        }
    }

    /// Draws a line of a pen, as a card of its own.
    @discardableResult
    public func draw(_ points: [Point], on wall: String) -> String? {
        guard points.count > 2 else { return nil }
        let r = bounds(points.map { Box(x: $0.x, y: $0.y, w: 0, h: 0) })
        let (w, h) = (max(8, rounded(r.w)), max(8, rounded(r.h)))
        let z = top(wall) + 1
        var id: String?
        edit { d in
            id = d.add(.card, [
                "type": .string("ink"), "wall": .string(wall), "gone": .bool(false), "x": .number(rounded(r.x)), "y": .number(rounded(r.y)),
                "w": .number(w), "h": .number(h), "size": .string("\(Int(w)) \(Int(h))"), "z": .number(z),
                "path": .string(smooth(points.map { Point(x: $0.x - r.x, y: $0.y - r.y) })),
            ])
        }
        return id
    }

    /// Ticks a box of a note, or a task.
    public func tick(_ card: Card, _ source: Int) {
        edit { d in d.card(card.id, card.type == .task ? ["done": .bool(!card.done)] : ["text": .string(toggleLine(card.text, source))]) }
    }

    /// Keeps what was written on a card; a note left empty goes away. `fresh` when it was just made: one undo takes it back.
    public func wrote(_ card: Card, _ text: String, fresh: Bool) {
        let text = String(trimEnd(text).prefix(100_000))
        let isEmpty = trim(markOf(text).map { String(text.dropFirst($0.count)) } ?? (["-", "#", "*", "[ ]"].contains(text) ? "" : text)).isEmpty
        edit(join: fresh) { d in
            if isEmpty {
                if card.type == .note || card.type == .table || (card.type == .task && card.task.isEmpty) { d.card(card.id, ["gone": .bool(true)]) }
            } else if card.type == .wall {
                d.wall(card.to, ["title": .string(trim(text))])
            } else if card.type == .task {
                let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
                d.card(card.id, ["text": .string(String(line.prefix(500)))])
            } else {
                d.card(card.id, ["text": .string(text)])
            }
        }
    }

    /// The boxes of a note, as tasks under what is left of it.
    @discardableResult
    public func makeTasks(_ c: Card) -> [String] {
        let (tasks, rest) = tasksIn(c.text)
        guard c.type == .note, !tasks.isEmpty else { return [] }
        var y = c.y
        if !rest.isEmpty {
            var left = c
            left.text = rest
            y += left.height + 10
        }
        let z = top(c.wall) + 1
        var ids: [String] = []
        edit { d in
            d.card(c.id, rest.isEmpty ? ["gone": .bool(true)] : ["text": .string(rest)])
            for (i, t) in tasks.enumerated() {
                var made = c
                (made.type, made.text, made.size) = (.task, t.text, "")
                ids.append(d.add(.card, [
                    "type": .string("task"), "wall": .string(c.wall), "text": .string(t.text), "done": .bool(t.done), "gone": .bool(false),
                    "w": .number(c.w), "x": .number(rounded(c.x)), "y": .number(rounded(y)), "z": .number(z + Double(i)),
                ]))
                y += made.height + 10
            }
        }
        return ids
    }

    /// The colours of a picture, as a card under it.
    @discardableResult
    public func palette(_ c: Card) -> String? {
        guard !c.colors.isEmpty else { return nil }
        let z = top(c.wall) + 1
        var id: String?
        edit { d in
            id = d.add(.card, [
                "type": .string("palette"), "wall": .string(c.wall), "colors": .strings(c.colors), "gone": .bool(false), "z": .number(z),
                "x": .number(c.x), "y": .number(c.y + c.h + 14), "w": .number(c.w), "h": .number(100),
            ])
        }
        return id
    }
}
