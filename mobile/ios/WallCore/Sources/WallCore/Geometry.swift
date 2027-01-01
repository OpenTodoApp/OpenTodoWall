import Foundation

// Where things are on a wall (web/src/board/geometry.ts).

public struct Point: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public init(x: Double, y: Double) { (self.x, self.y) = (x, y) }
    public func distance(to p: Point) -> Double { hypot(x - p.x, y - p.y) }
}

public struct Box: Equatable, Sendable {
    public var x: Double
    public var y: Double
    public var w: Double
    public var h: Double
    public init(x: Double, y: Double, w: Double, h: Double) { (self.x, self.y, self.w, self.h) = (x, y, w, h) }
    public var right: Double { x + w }
    public var bottom: Double { y + h }
    public var middle: Point { Point(x: x + w / 2, y: y + h / 2) }
    public func meets(_ b: Box) -> Bool { x < b.right && b.x < right && y < b.bottom && b.y < bottom }
    public func holds(_ p: Point) -> Bool { p.x >= x && p.x <= right && p.y >= y && p.y <= bottom }
    public func holds(_ b: Box) -> Bool { b.x >= x && b.right <= right && b.y >= y && b.bottom <= bottom }
    public func moved(_ dx: Double, _ dy: Double) -> Box { Box(x: x + dx, y: y + dy, w: w, h: h) }
    public func grown(_ by: Double) -> Box { Box(x: x - by, y: y - by, w: w + 2 * by, h: h + 2 * by) }
}

public func clamp(_ v: Double, _ from: Double, _ to: Double) -> Double { max(from, min(to, v)) }

public enum Metrics {
    public static let pad = (x: 15.0, y: 13.0)
    /// The name above what a wall's card shows.
    public static let head = 40.0
    /// From the top of a link's card to its title.
    public static let linkTop = 36.0
    /// A section is taken by this much of its top.
    public static let zoneTitle = 56.0
    /// Around the words under a picture.
    public static let caption = (x: 12.0, y: 9.0)
}

extension Card {
    /// Whether it is as tall as its words.
    public var isWords: Bool {
        type == .table || type == .note || type == .link || type == .task || (type == .file && picture.isEmpty) || !type.isKnown
    }

    /// The small line above its name: the site of a link, the kind and size of a file.
    public var headline: String? {
        if type == .file, picture.isEmpty { return about.line }
        guard type == .link else { return nil }
        guard let host = URLComponents(string: url)?.host, !host.isEmpty else { return url }
        return host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
    }

    /// What it says, as the lines of a note are written: a link has its name for a headline, a task is one box to tick.
    public func words(day: (String) -> String = { $0 }) -> String {
        switch type {
        case .link, .file: return "# " + (text.isEmpty ? url : text)
        case .task: return "[\(done ? "x" : " ")] \(text)" + (due.isEmpty ? "" : "\n\(small)\(day(due))")
        default: return text
        }
    }

    /// How tall it is: as it was made, or as its text needs.
    public var height: Double {
        if type == .table { return TableText.layOut(text, w).height }
        if !isWords { return (h == 0 ? 120 : h) + captionHeight }
        let lines = heightOf(linesOf(words(), w - 2 * Metrics.pad.x, size: size))
        return lines + 2 * Metrics.pad.y + (headline == nil ? 0 : Metrics.linkTop - Metrics.pad.y) + shown
    }

    /// How high the picture of a link's page is: as wide as the card, in the shape pages make them for.
    public var shown: Double { type == .link && !picture.isEmpty ? rounded(w * 0.525) : 0 }

    /// How much of its top is a picture, that stays in sight while the words under it are written.
    public var picturePart: Double { hasPicture ? h : shown }

    public var hasPicture: Bool { !picture.isEmpty && (type == .image || type == .file) }
    public var captionLines: [TextLine] { linesOf(caption, w - 2 * Metrics.caption.x, size: "caption") }
    /// How much taller a picture's card is than the picture.
    public var captionHeight: Double { caption.isEmpty || !hasPicture ? 0 : heightOf(captionLines) + 2 * Metrics.caption.y }

    public var box: Box { Box(x: x, y: y, w: w, h: height) }

    /// Where its words begin, from its top.
    public var wordsTop: Double { shown + (headline == nil ? Metrics.pad.y : Metrics.linkTop) }
}

public func bounds(_ boxes: [Box]) -> Box {
    guard let first = boxes.first else { return Box(x: 0, y: 0, w: 900, h: 600) }
    var (x, y, r, b) = (first.x, first.y, first.right, first.bottom)
    for o in boxes.dropFirst() { (x, y, r, b) = (min(x, o.x), min(y, o.y), max(r, o.right), max(b, o.bottom)) }
    return Box(x: x, y: y, w: r - x, h: b - y)
}

/// The cards whose middle is in a zone: they move with it, and are tidied inside it.
public func inside(_ zone: Card, _ cards: [Card]) -> [Card] {
    let z = zone.box
    return cards.filter { $0.type != .zone && z.holds($0.box.middle) }
}

/// The order a wall is read in: rows from the top, each from the left.
func reading(_ slack: Double) -> (Card, Card) -> Double {
    { a, b in abs(a.y - b.y) > slack ? a.y - b.y : a.x - b.x }
}

extension Array {
    /// Sorted as JavaScript sorts a short list, one put after the other: reading order is no strict order, as a row may lean,
    /// and two ways to sort may end differently.
    func ordered(_ compare: (Element, Element) -> Double) -> [Element] {
        var done: [Element] = []
        done.reserveCapacity(count)
        for e in self {
            var (from, to) = (0, done.count)
            while from < to {
                let mid = (from + to) / 2
                if compare(e, done[mid]) < 0 { to = mid } else { from = mid + 1 }
            }
            done.insert(e, at: from)
        }
        return done
    }
}

public struct Curve: Sendable {
    public var from: Point, c1: Point, c2: Point, to: Point
    /// The way the tip points, in radians.
    public var turn: Double

    /// The line between two cards, from the sides that face each other.
    public init(_ a: Box, _ b: Box) {
        let (ca, cb) = (a.middle, b.middle)
        let flat = max(b.x - a.x - a.w, a.x - b.x - b.w) >= max(b.y - a.y - a.h, a.y - b.y - b.h)
        let s = (flat ? cb.x - ca.x : cb.y - ca.y) < 0 ? -1.0 : 1.0
        from = flat ? Point(x: ca.x + s * a.w / 2, y: ca.y) : Point(x: ca.x, y: ca.y + s * a.h / 2)
        to = flat ? Point(x: cb.x - s * (b.w / 2 + 3), y: cb.y) : Point(x: cb.x, y: cb.y - s * (b.h / 2 + 3))
        let k = s * max(26, abs(flat ? to.x - from.x : to.y - from.y) / 2)
        c1 = flat ? Point(x: from.x + k, y: from.y) : Point(x: from.x, y: from.y + k)
        c2 = flat ? Point(x: to.x - k, y: to.y) : Point(x: to.x, y: to.y - k)
        turn = flat ? (s > 0 ? 0 : .pi) : s * .pi / 2
    }

    public var mid: Point { at(0.5) }

    public func at(_ t: Double) -> Point {
        let u = 1 - t
        let (a, b, c, d) = (u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t)
        return Point(x: a * from.x + b * c1.x + c * c2.x + d * to.x, y: a * from.y + b * c1.y + c * c2.y + d * to.y)
    }

    public func distance(to p: Point) -> Double {
        (0...24).reduce(.infinity) { min($0, at(Double($1) / 24).distance(to: p)) }
    }
}

public func lineAt(_ lines: [Line], _ box: (String) -> Box?, _ p: Point, within: Double) -> Line? {
    var (found, near): (Line?, Double) = (nil, within)
    for l in lines {
        guard let a = box(l.a), let b = box(l.b) else { continue }
        // The points are sampled, so the reach is at least half the way between two of them.
        let c = Curve(a, b)
        let d = c.distance(to: p)
        if d < max(near, c.to.distance(to: c.from) / 48) { (found, near) = (l, d) }
    }
    return found
}

public struct Guide: Equatable, Sendable {
    /// Whether it goes from top to bottom, at an x.
    public var upright: Bool
    public var at: Double
    public var from: Double
    public var to: Double
}

/// How far to move a box so that it lines up with others, and the lines to show for it.
public func snap(_ box: Box, _ others: [Box], reach: Double) -> (dx: Double, dy: Double, guides: [Guide]) {
    var guides: [Guide] = []
    func along(_ upright: Bool) -> Double {
        let (at, size) = upright ? (box.x, box.w) : (box.y, box.h)
        let (side, deep) = upright ? (box.y, box.h) : (box.x, box.w)
        var (best, by): (Double, Double) = (reach, 0)
        var guide: Guide?
        for o in others {
            let (start, length) = upright ? (o.x, o.w) : (o.y, o.h)
            let (other, across) = upright ? (o.y, o.h) : (o.x, o.w)
            for mine in [0, 0.5, 1] {
                for theirs in [0, 0.5, 1] {
                    let to = start + length * theirs
                    let d = to - (at + size * mine)
                    guard abs(d) < best else { continue }
                    (best, by) = (abs(d), d)
                    guide = Guide(upright: upright, at: to, from: min(other, side), to: max(other + across, side + deep))
                }
            }
        }
        if let guide { guides.append(guide) }
        return by
    }
    let dx = along(true)
    return (dx, along(false), guides)
}

/// Where a nested wall's own coordinates land inside its card: what the card shows is the wall itself, only smaller.
public struct Lens: Sendable {
    public var m: Double, x: Double, y: Double
    public init(_ card: Box, _ content: Box) {
        let pad = 14.0
        m = min((card.w - 2 * pad) / content.w, (card.h - Metrics.head - 2 * pad) / content.h, 1)
        x = card.x + (card.w - content.w * m) / 2 - content.x * m
        y = card.y + Metrics.head + (card.h - Metrics.head - content.h * m) / 2 - content.y * m
    }
}

/// A drawing's points as a smooth path.
public func smooth(_ points: [Point]) -> String {
    func n(_ v: Double) -> String {
        let r = rounded(v * 10) / 10
        return r == r.rounded() ? String(Int(r)) : String(r)
    }
    func at(_ p: Point) -> String { "\(n(p.x)) \(n(p.y))" }
    guard let first = points.first, let last = points.last else { return "" }
    if points.count < 3 { return "M\(at(first))L\(at(last))" }
    var d = "M\(at(first))"
    for (p, q) in zip(points.dropFirst(), points.dropFirst(2)) {
        d += "Q\(at(p)) \(at(Point(x: (p.x + q.x) / 2, y: (p.y + q.y) / 2)))"
    }
    return d + "L\(at(last))"
}

/// The place nearest to a point where a box lies on no other card, and across the edge of no section.
public func freeSpot(_ w: Double, _ h: Double, near: Point, among cards: [Card]) -> Point {
    let taken = cards.filter { $0.type != .zone }.map(\.box)
    let zones = cards.filter { $0.type == .zone }.map(\.box)
    func free(_ p: Box) -> Bool {
        !zones.contains { r in
            r.meets(p) && (p.x < r.x || p.y < r.y + Metrics.zoneTitle || p.right > r.right || p.bottom > r.bottom)
        } && !taken.contains { $0.meets(p) }
    }
    let start = Point(x: near.x - w / 2, y: near.y - h / 2)
    for ring in 0..<60 {
        var (best, far): (Point?, Double) = (nil, .infinity)
        for i in -ring...ring {
            for (dx, dy) in [(i, -ring), (i, ring), (-ring, i), (ring, i)] {
                let d = hypot(Double(dx), Double(dy))
                let p = Point(x: start.x + Double(dx) * 40, y: start.y + Double(dy) * 40)
                if d < far, free(Box(x: p.x, y: p.y, w: w, h: h).grown(16)) { (best, far) = (p, d) }
            }
        }
        if let best { return best }
    }
    return start
}

extension Card {
    /// The address of the words at a point, from the top left of the card.
    public func link(at p: Point) -> String? {
        let (lines, size, x, y) = hasPicture
            ? (captionLines, "caption", Metrics.caption.x, height - captionHeight + Metrics.caption.y)
            : type == .note ? (linesOf(text, w - 2 * Metrics.pad.x, size: size), size, Metrics.pad.x, wordsTop) : ([], "", 0, 0)
        guard let l = lines.first(where: { p.y >= y + $0.y && p.y < y + $0.y + $0.height }) else { return nil }
        let look = Looks.of(l.style, size: size)
        var at = x + look.indent
        for run in l.runs {
            let w = Measure.of(run.text, run.bold ? look.bold : look)
            if p.x >= at, p.x < at + w { return run.url }
            at += w
        }
        return nil
    }

    /// The addresses in its words.
    public var links: [String] {
        let all = written(hasPicture ? caption : type == .note ? text : "").flatMap { runsOf($0).compactMap(\.url) }
        return all.enumerated().filter { all.firstIndex(of: $0.element) == $0.offset }.map(\.element)
    }
}
