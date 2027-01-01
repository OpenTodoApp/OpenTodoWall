import Foundation

// What one draws with (web/src/board/ink.ts).

public enum Ink {
    /// The colours of a pen, "" for that of the words.
    public static let colours = ["", "red", "orange", "green", "blue", "purple"]
    public static let strokes = ["fine", "", "broad", "marker"]
    /// What is under a marker can still be read.
    public static let marker = 0.4

    public static func width(_ stroke: String) -> Double {
        switch stroke {
        case "fine": return 2
        case "broad": return 9
        case "marker": return 22
        default: return 4
        }
    }
}

/// Leaves out the points that say nothing: a hand gives hundreds, a line needs few.
public func thinned(_ points: [Point], apart: Double) -> [Point] {
    var out = Array(points.prefix(1))
    for p in points where p.distance(to: out.last!) >= apart { out.append(p) }
    if let end = points.last, out.last != end { out.append(end) }
    return out
}

private struct Drawn: Hashable { var path: String, size: String }
private let drawn = Memory<Drawn, [Point]>(most: 2000)

extension Card {
    /// Whether a drawing passes near a point of the wall.
    public func passes(_ p: Point, reach: Double) -> Bool {
        let all = drawn.of(Drawn(path: path, size: size)) {
            let n = path.split { !("0"..."9").contains($0) && $0 != "." && $0 != "-" }.compactMap { Double($0) }
            return stride(from: 0, to: n.count - 1, by: 2).map { Point(x: n[$0], y: n[$0 + 1]) }
        }
        let sides = size.split(separator: " ").compactMap { Double($0) }
        let tall = height
        let kx = sides.count == 2 && sides[0] > 0 ? w / sides[0] : 1
        let ky = sides.count == 2 && sides[1] > 0 ? tall / sides[1] : 1
        func at(_ q: Point) -> Point { Point(x: x + q.x * kx, y: y + q.y * ky) }
        let most = reach + Ink.width(stroke) / 2
        return all.indices.contains { i in
            let (a, b) = (at(all[i]), at(all[min(i + 1, all.count - 1)]))
            let (dx, dy) = (b.x - a.x, b.y - a.y)
            let long = dx * dx + dy * dy
            let k = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (long == 0 ? 1 : long), 0, 1)
            return hypot(a.x + k * dx - p.x, a.y + k * dy - p.y) <= most
        }
    }
}
