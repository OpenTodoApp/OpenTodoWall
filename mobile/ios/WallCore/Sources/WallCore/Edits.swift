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

    /// Puts new cards on a wall where there is room, nearest to a point, and returns their ids. In a column they go to its end,
    /// or after one of its cards.
    @discardableResult
    public func place(
        _ cards: [[String: Value]], on wall: String, near: Point, exactly: Bool = false, in column: Card? = nil, after: Card? = nil
    ) -> [String] {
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
        if let column = column ?? (exactly ? columnAt(cardsOf(wall), near) : nil) {
            let end = exactly ? near.y : min(column.box.bottom, after?.box.bottom ?? .infinity) - 1
            edit { d in
                for (i, c) in made.enumerated() {
                    // Just above where they go: the column puts them in order.
                    let next = c.wide(column.w - 2 * Column.edge)
                    let y = end - next.height / 2 + Double(i - made.count) / 100
                    ids.append(d.add(.card, cards[i].merging([
                        "wall": .string(wall), "gone": .bool(false), "z": .number(z + 1 + Double(i)), "w": .number(next.w), "h": .number(next.h),
                        "x": .number(column.x + Column.edge), "y": .number(y),
                    ]) { _, b in b }))
                }
            }
            return ids
        }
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

    /// A column of some cards, or an empty one.
    public func placeColumn(_ title: String, of cards: [Card], on wall: String, near: Point) -> String {
        let cards = cards.filter(\.inOrder).ordered(reading(60))
        let r = bounds(cards.map(\.box))
        let at = cards.isEmpty ? freeSpot(Column.width, Column.least, near: near, among: cardsOf(wall))
            : Point(x: r.x - Column.edge, y: r.y - Column.title)
        var zone = Card(id: newID())
        (zone.type, zone.size, zone.wall, zone.text) = (.zone, Column.size, wall, title)
        (zone.x, zone.y, zone.w, zone.h) = (rounded(at.x), rounded(at.y), Column.width, Column.least)
        edit { d in
            d.add(.card, id: zone.id, zone.fields)
            for (i, c) in stacked(zone, cards).dropFirst().enumerated() {
                let y = zone.y + Column.title + Double(i) / 100 - c.height / 2
                d.card(c.id, ["x": .number(c.x), "w": .number(c.w), "h": .number(c.h), "y": .number(y)])
            }
        }
        return zone.id
    }

    /// Makes a column of a section, or a section of a column.
    public func turn(_ zone: Card) {
        edit { d in
            d.card(zone.id, zone.isColumn ? ["size": .string("")]
                : ["size": .string(Column.size), "w": .number(zone.w > 460 ? Column.width : zone.w)])
        }
    }

    /// The column that would take these cards at a point.
    public func column(under cards: [Card], at p: Point, on wall: String) -> Card? {
        cards.contains { $0.type == .zone } || !cards.contains(where: \.inOrder) ? nil : columnAt(cardsOf(wall), p)
    }

    /// Cards that are held, as they would be if they were let go: over a column they are as wide as it.
    public func held(_ cards: [Card], _ dx: Double, _ dy: Double, at p: Point, on wall: String) -> [Card] {
        let into = column(under: cards, at: p, on: wall)
        return cards.map { c in
            var next = c
            (next.x, next.y) = (c.x + dx, c.y + dy)
            guard let into, c.inOrder else { return next }
            let mid = clamp(next.box.middle.y, into.y + 1, into.y + into.h - 1)
            next = next.wide(into.w - 2 * Column.edge)
            (next.x, next.y) = (into.x + Column.edge, mid - next.height / 2)
            return next
        }
    }

    /// Leaves cards where they were let go. What is put on another card lies on top of it.
    public func drop(_ lands: [Card], on wall: String) {
        let ids = Set(lands.map(\.id))
        let rest = cardsOf(wall).filter { !ids.contains($0.id) && $0.type != .zone }
        let z = top(wall) + 1
        edit { d in
            for c in lands {
                let r = c.box
                var fields: [String: Value] = ["x": .number(rounded(r.x)), "y": .number(rounded(r.y)), "w": .number(c.w), "h": .number(c.h)]
                if c.type != .zone, rest.contains(where: { $0.z >= c.z && $0.box.meets(r) }) { fields["z"] = .number(z) }
                d.card(c.id, fields)
            }
        }
    }

    // MARK: Arranging

    /// Lines cards up, or spreads them evenly.
    public func align(_ cards: [Card], _ how: Align, on wall: String) {
        edit { d in for (id, p) in aligned(cardsOf(wall), cards, how) { d.card(id, ["x": .number(p.x), "y": .number(p.y)]) } }
    }

    /// Puts cards on top of the others, or under them.
    public func layer(_ cards: [Card], front: Bool, on wall: String) {
        let least = cardsOf(wall).reduce(0) { min($0, $1.z) } - Double(cards.count), z = front ? top(wall) + 1 : least
        edit { d in for (i, c) in cards.sorted(by: { $0.z < $1.z }).enumerated() { d.card(c.id, ["z": .number(z + Double(i))]) } }
    }

    /// Keeps cards where they are, or lets them go.
    public func lock(_ cards: [Card]) {
        let locked = !cards.allSatisfy(\.locked)
        edit { d in for c in cards { d.card(c.id, ["locked": .bool(locked)]) } }
    }

    /// The paper of notes, or the colour of drawings.
    public func colour(_ cards: [Card], _ type: CardType, _ color: String) {
        edit { d in for c in cards where c.type == type && !c.locked { d.card(c.id, ["color": .string(color)]) } }
    }

    /// How a card is when its corner is pulled: pictures and drawings keep their shape; text finds its own height.
    public static func resized(_ c: Card, _ dx: Double, _ dy: Double) -> Box {
        var r = c.box
        r.w = max(c.type == .ink ? 16 : 90, r.w + dx)
        if c.type == .image || c.type == .ink || c.hasPicture {
            var n = c
            (n.w, n.h) = (r.w, (c.h == 0 ? 120 : c.h) * r.w / c.w)
            r.h = n.height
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
            if c.h != 0 { d.card(c.id, ["h": .number(rounded(c.hasPicture ? c.h * r.w / c.w : r.h))]) }
        }
    }

    public func connect(_ a: String, _ b: String, on wall: String) {
        guard a != b, !linesOf(wall).contains(where: { $0.a == a && $0.b == b }) else { return }
        edit { $0.add(.line, ["wall": .string(wall), "a": .string(a), "b": .string(b), "gone": .bool(false)]) }
    }

    /// Takes cards and a line away; the wall behind a wall's card goes with it.
    public func remove(_ cards: [Card], line: String? = nil) {
        edit { d in
            for c in cards where !c.locked {
                d.card(c.id, ["gone": .bool(true)])
                if c.type == .wall { d.wall(c.to, ["gone": .bool(true)]) }
            }
            if let line { d.line(line, ["gone": .bool(true)]) }
        }
    }

    /// Copies of cards beside them.
    @discardableResult
    public func duplicate(_ cards: [Card], on wall: String) -> [String] {
        let r = bounds(cards.map(\.box))
        return copies(cards, on: wall, at: Point(x: r.x + 28, y: r.y + 28))
    }

    /// Those that may go on a wall, from the bottom to the top: a wall's card goes neither on its own nor on one inside it.
    private func going(_ cards: [Card], _ wall: String) -> [Card] {
        cards.filter { $0.type != .wall || !trail(wall).contains($0.to) }.sorted { $0.z < $1.z }
    }

    /// New cards like these on a wall, as they stand to one another, the first corner at a point, with the lines between them.
    @discardableResult
    public func copies(_ cards: [Card], on wall: String, at p: Point) -> [String] {
        let go = going(cards, wall), from = bounds(go.map(\.box)), z = top(wall) + 1
        guard !go.isEmpty else { return [] }
        var now: [String: String] = [:]
        edit { d in
            for (i, c) in go.enumerated() {
                var fields = c.like
                if c.type == .wall { fields["to"] = .string(copyWall(&d, c.to)) }
                (fields["wall"], fields["gone"], fields["z"]) = (.string(wall), .bool(false), .number(z + Double(i)))
                (fields["x"], fields["y"]) = (.number(rounded(p.x + c.x - from.x)), .number(rounded(p.y + c.y - from.y)))
                now[c.id] = d.add(.card, fields)
            }
            for l in state.lines.values where !l.gone {
                guard let a = now[l.a], let b = now[l.b] else { continue }
                d.add(.line, l.like.merging(["wall": .string(wall), "a": .string(a), "b": .string(b)]) { $1 })
            }
        }
        return go.compactMap { now[$0.id] }
    }

    /// Cards that were cut are back, on this wall: the same ones, with their history and what was said about them.
    @discardableResult
    public func bring(_ cards: [Card], on wall: String, at p: Point) -> [String] {
        let go = going(cards, wall), from = bounds(go.map(\.box)), z = top(wall) + 1
        guard !go.isEmpty else { return [] }
        let ids = Set(go.map(\.id))
        edit { d in
            for (i, c) in go.enumerated() {
                d.card(c.id, [
                    "wall": .string(wall), "gone": .bool(false), "aside": .bool(false), "z": .number(z + Double(i)),
                    "x": .number(rounded(p.x + c.x - from.x)), "y": .number(rounded(p.y + c.y - from.y)),
                ])
                if c.type == .wall { d.wall(c.to, ["gone": .bool(false)]) }
            }
            for l in state.lines.values where !l.gone && ids.contains(l.a) && ids.contains(l.b) { d.line(l.id, ["wall": .string(wall)]) }
        }
        return go.map(\.id)
    }

    /// Cards as words, for any other app. A table on its own goes as cells, which a spreadsheet takes.
    public func words(of cards: [Card]) -> String {
        let many = cards.count > 1
        return cards.ordered(reading(60)).map { c in
            switch c.type {
            case .table: many ? TableText.markdown(c.text) : c.text
            case .task: many ? "[\(c.done ? "x" : " ")] \(c.text)" : c.text
            case .link: many && !c.text.isEmpty ? "\(bare(c.text))\n\(c.url)" : c.url
            case .palette: c.colors.joined(separator: " ")
            case .wall: title(c.to)
            case .image: [c.caption.isEmpty ? c.text : c.caption, c.url].filter { !$0.isEmpty }.joined(separator: "\n")
            case .ink: ""
            default: bare(c.text)
            }
        }.filter { !$0.isEmpty }.joined(separator: "\n\n")
    }

    /// Turns a line the other way.
    public func turn(_ line: Line) { edit { $0.line(line.id, ["a": .string(line.b), "b": .string(line.a)]) } }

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
        let next = WallCore.tidy(cardsOf(wall).filter { !$0.locked }, chosen: chosen.filter { !$0.locked }, order)
        edit { d in
            for c in next { d.card(c.id, ["x": .number(c.x), "y": .number(c.y), "w": .number(c.w), "h": .number(c.h)]) }
        }
    }

    /// Shows another part of a picture: a box in the whole one, as large as that is on the wall.
    public func crop(_ c: Card, to part: Box) {
        let n = c.cropped(c.whole, part)
        edit { d in
            d.card(c.id, ["x": .number(n.x), "y": .number(n.y), "w": .number(n.w), "h": .number(n.h), "crop": .string(n.crop)])
        }
    }

    /// Draws a line of a pen, as a card of its own.
    @discardableResult
    public func draw(_ points: [Point], color: String = "", stroke: String = "", on wall: String) -> String? {
        guard points.count > 2 else { return nil }
        let r = bounds(points.map { Box(x: $0.x, y: $0.y, w: 0, h: 0) })
        let (w, h) = (max(8, rounded(r.w)), max(8, rounded(r.h)))
        let z = top(wall) + 1
        var id: String?
        edit { d in
            id = d.add(.card, [
                "type": .string("ink"), "color": .string(color), "stroke": .string(stroke), "wall": .string(wall), "gone": .bool(false), "x": .number(rounded(r.x)), "y": .number(rounded(r.y)),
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

    /// What is written on a card: its name, the words under a picture, or its words.
    public func words(of c: Card) -> String { c.type == .wall ? title(c.to) : c.hasPicture ? c.caption : c.text }

    /// Keeps what was written on a card, which said `before`; a note left empty goes away. What someone else wrote meanwhile
    /// stays. `fresh` when it was just made: one undo takes it back.
    public func wrote(_ id: String, _ text: String, before: String, fresh: Bool) {
        guard let card = card(id) else { return }
        let text = String(trimEnd(text).prefix(100_000))
        let isEmpty = trim(markOf(text).map { String(text.dropFirst($0.count)) } ?? (["-", "#", "*", "[ ]"].contains(text) ? "" : text)).isEmpty
        if text == trimEnd(before), !isEmpty { return }
        edit(join: fresh) { d in
            if card.hasPicture {
                d.card(id, ["caption": .string(String(trim(text).prefix(2000)))])
            } else if isEmpty {
                if card.type == .note || card.type == .table || (card.type == .task && card.task.isEmpty) { d.card(id, ["gone": .bool(true)]) }
            } else if card.type == .wall {
                d.wall(card.to, ["title": .string(trim(text))])
            } else if card.type == .task {
                let line = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
                d.card(id, ["text": .string(String(line.prefix(500)))])
            } else if card.type == .note || card.type == .table {
                d.card(id, ["text": .string(merge(trimEnd(before), mine: text, theirs: trimEnd(card.text)))])
            } else {
                d.card(id, ["text": .string(text)])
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
                "x": .number(c.x), "y": .number(c.y + c.height + 14), "w": .number(c.w), "h": .number(100),
            ])
        }
        return id
    }
}
