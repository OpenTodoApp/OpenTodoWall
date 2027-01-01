import Foundation

// A column is a section that keeps its cards one under the other, as wide as it is (web/src/board/columns.ts). Each card has
// its place as on the rest of the wall; after every step they are put in order here.

public enum Column {
    /// The `size` of such a section.
    public static let size = "column"
    public static let edge = 22.0
    public static let title = 66.0
    public static let gap = 12.0
    public static let width = 314.0
    static let least = 130.0
}

extension Card {
    /// What a column puts in order: a drawing lies over it, where it was drawn.
    public var inOrder: Bool { type != .zone && type != .ink }

    public var isColumn: Bool { type == .zone && size == Column.size }

    /// It as wide as given: what has a shape keeps it, a palette keeps its height, and words find their own.
    func wide(_ w: Double) -> Card {
        var c = self
        c.w = w
        if h != 0, type != .palette { c.h = rounded(h * w / self.w) }
        return c
    }
}

/// The cards of a column in order, each in its place, and the column as tall as they need.
func stacked(_ zone: Card, _ cards: [Card]) -> [Card] {
    var y = zone.y + Column.title
    let placed = cards.map { c in
        var next = c.wide(zone.w - 2 * Column.edge)
        (next.x, next.y) = (zone.x + Column.edge, y)
        y += next.height + Column.gap
        return next
    }
    var z = zone
    z.h = max(Column.least, rounded(y - Column.gap + Column.edge - zone.y))
    return [z] + placed
}

/// What the columns of a wall make of a step: `after` has the cards it touched as it leaves them, new ones too, and the answer
/// every card that then has another place. A card is in the column it was in, unless it was moved; one that was moved is where
/// its middle is.
public func settled(_ before: [Card], _ after: [Card]) -> [Card] {
    guard before.contains(where: \.isColumn) || after.contains(where: \.isColumn) else { return [] }
    let was = Dictionary(before.map { ($0.id, $0) }) { a, _ in a }
    let touchedNow = Dictionary(after.map { ($0.id, $0) }) { _, b in b }
    let now = before.map { touchedNow[$0.id] ?? $0 } + after.filter { was[$0.id] == nil }
    let all = now.filter { $0.inOrder && !$0.gone }
    var taken = Set<String>()
    var made: [Card] = []
    for zone in now where zone.isColumn && !zone.gone {
        let old = was[zone.id]
        let held = old?.box
        let box = zone.box
        var touched = touchedNow[zone.id] != nil
        var mine: [(card: Card, at: Point)] = []
        for c in all {
            let o = was[c.id]
            let stays = o.map { $0.x == c.x && $0.y == c.y } ?? false
            let wasIn = held.map { h in o.map { h.holds($0.box.middle) } ?? false } ?? false
            let isIn = !taken.contains(c.id) && (stays && held != nil ? wasIn : box.holds(c.box.middle))
            // One that left leaves a gap.
            if touchedNow[c.id] != nil, isIn || wasIn { touched = true }
            guard isIn else { continue }
            taken.insert(c.id)
            // One that grew is where it was among the others.
            mine.append((c, (stays ? o! : c).box.middle))
        }
        if let held, after.contains(where: { c in c.gone && c.inOrder && was[c.id].map { held.holds($0.box.middle) } ?? false }) { touched = true }
        guard touched else { continue }
        // What becomes a column is read as it stood: in rows.
        let isOne = old?.isColumn ?? true
        let order = mine.ordered { a, b in
            let slack = isOne ? 0.0 : 60
            return abs(a.at.y - b.at.y) > slack ? a.at.y - b.at.y : a.at.x - b.at.x
        }
        made += stacked(zone, order.map(\.card))
    }
    return made
}

/// The column at a point.
public func columnAt(_ cards: [Card], _ p: Point) -> Card? { cards.first { $0.isColumn && $0.box.holds(p) } }

/// The column a card is in, or is.
public func columnOf(_ cards: [Card], _ card: Card) -> Card? {
    switch card.type {
    case .zone: card.isColumn ? card : nil
    case .ink: nil
    default: columnAt(cards, card.box.middle)
    }
}
