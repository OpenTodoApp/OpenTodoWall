import Foundation

// Lining cards up (web/src/board/arrange.ts), and the part of a picture that shows (crop.ts).

/// To an edge or the middle of all of them, or with as much room between them from side to side, or from top to bottom.
public enum Align: String, CaseIterable, Sendable { case left, centre, right, top, middle, bottom, across, down }

/// Where the cards chosen go. A section takes what is in it along.
public func aligned(_ all: [Card], _ chosen: [Card], _ how: Align) -> [(id: String, at: Point)] {
    let within = Dictionary(chosen.filter { $0.type == .zone }.map { ($0.id, inside($0, all)) }) { a, _ in a }
    let taken = Set(within.values.joined().map(\.id))
    var units = chosen.filter { !taken.contains($0.id) }
    let box = bounds(units.map(\.box))
    var to: [(id: String, at: Point)] = []
    func put(_ c: Card, _ dx: Double, _ dy: Double) {
        for o in [c] + (within[c.id] ?? []) { to.append((o.id, Point(x: rounded(o.x + dx), y: rounded(o.y + dy)))) }
    }
    if how == .across || how == .down {
        let along: (Box) -> (at: Double, size: Double) = how == .across ? { ($0.x, $0.w) } : { ($0.y, $0.h) }
        units = units.ordered { along($0.box).at - along($1.box).at }
        let full = units.reduce(0) { $0 + along($1.box).size }
        // Cards that do not fit beside each other get room.
        let room = units.count > 1 ? (along(box).size - full) / Double(units.count - 1) : 0
        let gap = room < 0 ? 20 : room
        var next = along(box).at
        for c in units {
            let by = next - along(c.box).at
            put(c, how == .across ? by : 0, how == .down ? by : 0)
            next += along(c.box).size + gap
        }
        return to
    }
    for c in units {
        let r = c.box
        switch how {
        case .left: put(c, box.x - r.x, 0)
        case .centre: put(c, box.x + box.w / 2 - r.x - r.w / 2, 0)
        case .right: put(c, box.right - r.x - r.w, 0)
        case .top: put(c, 0, box.y - r.y)
        case .middle: put(c, 0, box.y + box.h / 2 - r.y - r.h / 2)
        default: put(c, 0, box.bottom - r.y - r.h)
        }
    }
    return to
}

extension Card {
    /// The part of a picture that the card shows, in parts of the whole.
    public var part: Box {
        let whole = Box(x: 0, y: 0, w: 1, h: 1)
        let n = crop.split(separator: " ", omittingEmptySubsequences: false).map { Double($0) ?? .nan }
        guard n.count >= 4, n[0] >= 0, n[1] >= 0, n[2] >= 0.02, n[3] >= 0.02, n[0] + n[2] <= 1.001, n[1] + n[3] <= 1.001 else { return whole }
        return Box(x: n[0], y: n[1], w: n[2], h: n[3])
    }

    /// Where the whole picture would be on the wall, as large as the part that shows.
    public var whole: Box {
        let p = part
        let (w, h) = (w / p.w, h / p.h)
        return Box(x: x - p.x * w, y: y - p.y * h, w: w, h: h)
    }

    /// It when it shows a part of its picture: a box in the whole one, as large as that is on the wall.
    public func cropped(_ all: Box, _ part: Box) -> Card {
        let now = [part.x / all.w, part.y / all.h, part.w / all.w, part.h / all.h]
        let isWhole = now[2] > 0.995 && now[3] > 0.995
        let r = isWhole ? Box(x: 0, y: 0, w: all.w, h: all.h) : part
        var c = self
        (c.x, c.y, c.w, c.h) = (rounded(all.x + r.x), rounded(all.y + r.y), rounded(r.w), max(1, rounded(r.h)))
        c.crop = isWhole ? "" : now.map { short(rounded(clamp($0, 0, 1) * 1e4) / 1e4) }.joined(separator: " ")
        return c
    }
}

/// A number as JavaScript writes it: no ".0".
func short(_ v: Double) -> String { v == v.rounded() ? String(Int(v)) : String(v) }
