import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// What a person caught from the share menu, a widget or the camera, to be added to a wall by the server while the app is
/// closed (internal/server/phone.go). Sent twice, it is added once.
public struct Caught: Codable, Equatable, Sendable {
    public struct Item: Codable, Equatable, Sendable {
        public enum Kind: String, Codable, Sendable { case note, link, image, file }
        public var type: Kind
        public var text = ""
        public var url = ""
        public var picture = ""
        public var file = ""
        public var size = ""
        /// Only when there is one: an older server knows nothing of it.
        public var original: String?
        public init(_ type: Kind, text: String = "", url: String = "", picture: String = "", file: String = "", size: String = "", original: String? = nil) {
            (self.type, self.text, self.url) = (type, text, url)
            (self.picture, self.file, self.size, self.original) = (picture, file, size, original)
        }
    }
    public var id: String
    public var wall: String
    public var section: String
    public var cards: [Item]

    public init(id: String = newID(), wall: String, section: String, cards: [Item]) {
        (self.id, self.wall, self.section, self.cards) = (id, wall, section, cards)
    }

    /// A file that goes with it: `picture`, `small` or `file`, and its hash.
    public struct Part: Sendable {
        public var name: String
        public var file: URL
        public init(picture hash: String, _ file: URL) { (name, self.file) = ("picture \(hash)", file) }
        public init(small hash: String, _ file: URL) { (name, self.file) = ("small \(hash)", file) }
        public init(file hash: String, _ file: URL) { (name, self.file) = ("file \(hash)", file) }
    }

    /// Writes the whole request body into a file, as the system sends it by itself only from one.
    public func write(_ parts: [Part], to place: URL) throws {
        _ = FileManager.default.createFile(atPath: place.path, contents: nil)
        let out = try FileHandle(forWritingTo: place)
        defer { try? out.close() }
        func head(_ name: String) throws {
            try out.write(contentsOf: Data("--\(boundary)\r\nContent-Disposition: form-data; name=\"\(name)\"\r\n\r\n".utf8))
        }
        try head("cards")
        try out.write(contentsOf: try JSONEncoder().encode(self))
        for p in parts {
            try out.write(contentsOf: Data("\r\n".utf8))
            try head(p.name)
            let from = try FileHandle(forReadingFrom: p.file)
            defer { try? from.close() }
            while let some = try from.read(upToCount: 1 << 20), !some.isEmpty { try out.write(contentsOf: some) }
        }
        try out.write(contentsOf: Data("\r\n--\(boundary)--\r\n".utf8))
    }

    private var boundary: String { "wall-\(id)" }

    public func request(origin: String, key: String) -> URLRequest {
        var r = URLRequest(url: URL(string: "\(origin)/api/v1/phone/cards")!)
        r.httpMethod = "POST"
        r.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
        r.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        return r
    }
}

extension Store {
    /// Puts new cards in the section with a name on a wall, making it below everything when it is not there, as the server
    /// does with what a phone sends. Returns their ids.
    @discardableResult
    public func land(_ cards: [[String: Value]], on wall: String, section: String) -> [String] {
        let width = 260.0, gap = 20.0, edge = 22.0, title = 66.0
        let now = cardsOf(wall)
        let fresh = cards.map { fields in
            var c = Card()
            for (k, v) in fields { c.take(k, v) }
            return c
        }
        let zone = now.first { $0.type == .zone && trim($0.text).lowercased() == trim(section).lowercased() }
        let all = bounds(now.map(\.box))
        let n = zone.map { max(1, Int(($0.w - 2 * edge + gap) / (width + gap))) } ?? min(max(1, fresh.count), 2)
        let box = zone?.box ?? Box(x: now.isEmpty ? 0 : all.x, y: now.isEmpty ? 0 : all.bottom + 60, w: Double(n) * (width + gap) - gap + 2 * edge, h: 0)
        let start = (zone.map { inside($0, now) } ?? []).reduce(box.y + title) { max($0, $1.box.bottom + gap) }
        var ends = Array(repeating: start, count: n)
        var ids: [String] = []
        edit { d in
            let w = min(width, max(90, box.w - 2 * edge))
            let top = now.reduce(0) { max($0, $1.z) }
            for (i, c) in fresh.enumerated() {
                let k = ends.firstIndex(of: ends.min()!)!
                var made = c
                if c.h > 0 { made.h = rounded(c.h * w / c.w) }
                made.w = w
                var fields = cards[i]
                for (name, v) in [("x", box.x + edge + Double(k) * (w + gap)), ("y", ends[k]), ("w", w), ("z", top + 1 + Double(i))] {
                    fields[name] = .number(rounded(v))
                }
                if c.h > 0 { fields["h"] = .number(made.h) }
                fields["wall"] = .string(wall)
                fields["gone"] = .bool(false)
                ids.append(d.add(.card, fields))
                ends[k] += made.height + gap
            }
            let bottom = ends.max()! - gap + edge
            guard let zone else {
                d.add(.card, [
                    "type": .string("zone"), "wall": .string(wall), "text": .string(section), "gone": .bool(false),
                    "x": .number(rounded(box.x)), "y": .number(rounded(box.y)), "w": .number(box.w), "h": .number(rounded(bottom - box.y)),
                ])
                return
            }
            let more = bottom - box.bottom
            guard more > 0 else { return }
            d.card(zone.id, ["h": .number(rounded(box.h + more))])
            for c in now where c.id != zone.id && c.y >= box.bottom { d.card(c.id, ["y": .number(rounded(c.y + more))]) }
        }
        return ids
    }
}
