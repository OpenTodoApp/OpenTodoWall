import Foundation

// Putting a wall in order, and reading it as a page (web/src/board/tidy.ts, web/src/Page.tsx).

public enum Order: Sendable { case reading, colour }

private let gap = 20.0
private let column = 270.0
/// Inside a zone: the sides, and the room for its title.
private let side = 22.0
private let title = 66.0

/// Puts cards into columns of equal width, each filled from the shortest one, and says how far down they go.
private func pack(_ cards: [Card], _ order: Order, _ x: Double, _ y: Double, _ width: Double) -> (cards: [Card], bottom: Double) {
    let n = clamp(rounded((width + gap) / (column + gap)), 1, Double(max(1, cards.count)))
    let w = rounded((width - gap * (n - 1)) / n)
    var columns = Array(repeating: y, count: Int(n))
    let read = reading(90)
    let hues = order == .colour ? Dictionary(cards.map { ($0.id, Colour.hueOf($0.colors)) }) { a, _ in a } : [:]
    let sorted = cards.ordered { a, b in
        let d = order == .colour ? hues[a.id]! - hues[b.id]! : 0
        return d != 0 ? d : read(a, b)
    }
    let placed = sorted.map { c in
        let k = columns.firstIndex(of: columns.min()!)!
        var next = c
        next.x = x + Double(k) * (w + gap)
        next.y = columns[k]
        next.w = c.size == "big" ? max(c.w, w) : w
        // Pictures, drawings and walls keep their shape; a palette keeps its height; text finds its own.
        if c.h != 0, c.type != .palette { next.h = rounded(c.h * w / c.w) }
        columns[k] += next.height + gap
        return next
    }
    return (placed, cards.isEmpty ? y : columns.max()! - gap)
}

private func areaOf(_ cards: [Card]) -> Double { cards.reduce(0) { $0 + ($1.w + gap) * ($1.height + gap) } }

/// The same cards, in order. With a selection only it moves: a zone keeps its place and tidies what is in it. Headlines and
/// drawings stay where the person put them, unless they are chosen.
public func tidy(_ all: [Card], chosen: [Card], _ order: Order) -> [Card] {
    func fill(_ zone: Card, _ cards: [Card], _ x: Double, _ y: Double, _ w: Double) -> [Card] {
        if zone.isColumn {
            // By colour the order is another; as one reads, it is the one it has.
            var z = zone
            (z.x, z.y) = (x, y)
            func moved(_ c: Card) -> Card {
                var c = c
                (c.x, c.y) = (c.x + x - zone.x, c.y + y - zone.y)
                return c
            }
            let its = cards.filter(\.inOrder), over = cards.filter { !$0.inOrder }
            return settled([], [z] + (order == .colour ? pack(its, order, x + side, y + title, column).cards : its.map(moved))) + over.map(moved)
        }
        let p = pack(cards, order, x + side, y + title, w - 2 * side)
        var z = zone
        (z.x, z.y, z.w, z.h) = (x, y, w, max(140, p.bottom - y + side))
        return [z] + p.cards
    }
    let zones = chosen.filter { $0.type == .zone }
    let loose = chosen.filter { $0.type != .zone }
    if !chosen.isEmpty, !zones.isEmpty || loose.count > 1 {
        let done = zones.flatMap { fill($0, inside($0, all), $0.x, $0.y, $0.w) }
        let taken = Set(done.map(\.id))
        let rest = loose.filter { !taken.contains($0.id) }
        if rest.count < 2 { return done }
        let b = bounds(rest.map(\.box))
        return done + pack(rest, order, b.x, b.y, clamp(sqrt(areaOf(rest) * 1.6), column, 2400)).cards
    }

    let rows = all.filter { $0.type == .zone }.ordered(reading(200))
    let lots = rows.map { inside($0, all) }
    let taken = Set(lots.joined().map(\.id))
    let free = all.filter { $0.type != .zone && $0.type != .ink && $0.size != "big" && !taken.contains($0.id) }
    if rows.isEmpty {
        if free.isEmpty { return [] }
        let b = bounds(free.map(\.box))
        return pack(free, order, b.x, b.y, clamp(sqrt(areaOf(free) * 1.5), 560, 6000)).cards
    }
    // The zones stand side by side, each as wide as what is in it asks for, in rows as long as the wall is wide.
    let at = bounds(rows.map(\.box))
    let wide = zip(rows, lots).map { zone, lot in
        if zone.isColumn { return zone.w }
        let n = clamp(Double(lot.count).squareRoot().rounded(.up), 1, 6)
        return n * column + (n - 1) * gap + 2 * side
    }
    let room = zip(lots, wide).reduce(0) { $0 + max($1.1 * 200, areaOf($1.0) * 1.3) }
    let most = max(wide.max()!, sqrt(room * 1.7))
    var done: [Card] = []
    var (x, y, deep) = (at.x, at.y, 0.0)
    for (i, zone) in rows.enumerated() {
        let w = wide[i]
        if x > at.x, x + w > at.x + most { (x, y, deep) = (at.x, y + deep + 40, 0) }
        let cards = fill(zone, lots[i], x, y, w)
        done += cards
        deep = max(deep, cards[0].h)
        x += w + 40
    }
    if !free.isEmpty {
        let w = clamp(Double(free.count) * (column + gap) - gap, column, max(most, column))
        done += pack(free, order, at.x, y + deep + 40, w).cards
    }
    return done
}

/// A section of a wall as it is read, or what is in none: blocks, where pictures that follow one another make one.
public struct Part: Identifiable {
    public var zone: Card?
    public var blocks: [[Card]]
    public var id: String { zone?.id ?? "" }
}

public func partsOf(_ cards: [Card]) -> [Part] {
    var taken = Set<String>()
    var parts = cards.filter { $0.type == .zone }.ordered(reading(200)).map { zone in
        let mine = inside(zone, cards).filter { taken.insert($0.id).inserted }
        return Part(zone: zone, blocks: blocksOf(mine.ordered(reading(60))))
    }
    let rest = cards.filter { $0.type != .zone && !taken.contains($0.id) }.ordered(reading(60))
    if !rest.isEmpty { parts.insert(Part(zone: nil, blocks: blocksOf(rest)), at: 0) }
    return parts
}

private func blocksOf(_ cards: [Card]) -> [[Card]] {
    var blocks: [[Card]] = []
    for c in cards {
        if c.type == .image, blocks.last?.first?.type == .image { blocks[blocks.count - 1].append(c) } else { blocks.append([c]) }
    }
    return blocks
}

public struct Found: Identifiable {
    public var card: Card
    public var text: String
    public var id: String { card.id }

    /// The words alone, without the marks of headings and lists.
    public var said: String { written(text).map { styleOf($0).words }.filter { !$0.isEmpty }.joined(separator: "\n") }
}

extension Store {
    /// The cards with all of some words in them, or of a colour, on every wall that can be opened (web/src/find.ts).
    public func find(_ query: String, color: String? = nil) -> [Found] {
        func plain(_ s: String) -> String { s.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil) }
        let words = plain(query).split(whereSeparator: \.isWhitespace)
        let wanted = color ?? Colour.names[trim(query).lowercased()]
        if words.isEmpty, wanted == nil { return [] }
        var open: [String: Bool] = [:]
        return state.cards.values.filter { !$0.gone }.sorted { ($0.wall, $0.y, $0.x, $0.id) < ($1.wall, $1.y, $1.x, $1.id) }.compactMap { card in
            let ok = open[card.wall] ?? (isOpen(card.wall) && !isOfTemplate(card.wall))
            open[card.wall] = ok
            guard ok else { return nil }
            let text = card.type == .wall ? title(card.to)
                : bare([card.text, card.caption].filter { !$0.isEmpty }.joined(separator: "\n")).replacingOccurrences(of: "\t", with: "  ")
            if let wanted, Colour.isNear(card.colors, wanted) { return Found(card: card, text: text) }
            guard color == nil, !words.isEmpty else { return nil }
            let all = plain("\(text) \(card.url) \(card.type == .palette ? card.colors.joined(separator: " ") : "")")
            return words.allSatisfy { all.contains($0) } ? Found(card: card, text: text) : nil
        }
    }
}
