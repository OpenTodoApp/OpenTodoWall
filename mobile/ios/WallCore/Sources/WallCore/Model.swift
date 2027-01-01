import Foundation

// What a wall is made of. Every field is written and merged by itself; the web app's half is web/src/data/model.ts.

public enum Kind: String, Sendable { case wall, card, line, comment }

/// One field of one thing, as a device wrote it.
public struct Change: Codable, Equatable, Sendable {
    public var seq: Int64?
    public var id: String
    public var kind: String
    public var entity: String
    public var field: String
    public var value: Value
    public var at: String
    public var step: String

    public init(id: String = newID(), kind: String, entity: String, field: String, value: Value, at: String, step: String) {
        (self.id, self.kind, self.entity, self.field) = (id, kind, entity, field)
        (self.value, self.at, self.step) = (value, at, step)
    }
}

/// What a kind of card is. One from a newer version of Wall is kept and shown as such, never changed.
public struct CardType: RawRepresentable, Hashable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    private init(_ v: String) { rawValue = v }
    public static let note = CardType("note"), image = CardType("image"), palette = CardType("palette")
    public static let link = CardType("link"), zone = CardType("zone"), ink = CardType("ink")
    public static let wall = CardType("wall"), task = CardType("task"), file = CardType("file"), table = CardType("table")
    static let known: Set<CardType> = [note, image, palette, link, zone, ink, wall, task, file, table]
    public var isKnown: Bool { CardType.known.contains(self) }
}

/// A thing whose fields come one by one.
protocol Thing {
    init(id: String)
    var id: String { get }
    var gone: Bool { get }
    /// What a field holds; nil for one this app does not know, and that nobody wrote.
    subscript(field: String) -> Value? { get }
    /// Takes a value in, unless it has the wrong shape.
    mutating func take(_ field: String, _ value: Value)
}

public struct Wall: Thing, Equatable, Identifiable, Sendable {
    public let id: String
    public var title = ""
    /// Kept before the others.
    public var pinned = false
    /// Its symbol and its colour, by the names in Badge; "" for those it has by itself.
    public var icon = ""
    public var color = ""
    /// To begin others from: it is not among the walls one works on.
    public var template = false
    public var gone = false
    public internal(set) var more: [String: Value] = [:]

    init(id: String) { self.id = id }
    subscript(field: String) -> Value? {
        switch field {
        case "title": return .string(title)
        case "pinned": return .bool(pinned)
        case "icon": return .string(icon)
        case "color": return .string(color)
        case "template": return .bool(template)
        case "gone": return .bool(gone)
        default: return more[field]
        }
    }
    mutating func take(_ field: String, _ value: Value) {
        switch field {
        case "title": set(&title, value.string)
        case "pinned": set(&pinned, value.bool)
        case "icon": set(&icon, value.string)
        case "color": set(&color, value.string)
        case "template": set(&template, value.bool)
        case "gone": set(&gone, value.bool)
        default: more[field] = value
        }
    }
}

public struct Card: Thing, Equatable, Identifiable, Sendable {
    public let id: String
    public var wall = ""
    public var type = CardType.note
    public var x = 0.0
    public var y = 0.0
    public var w = 260.0
    /// 0 for a card as tall as its text.
    public var h = 0.0
    public var z = 0.0
    /// Stays where it is, and as it is.
    public var locked = false
    /// Beside its wall, with no place on it yet.
    public var aside = false
    public var gone = false
    public var text = ""
    /// The paper of a note: "", yellow, blue, green or pink. The colour of a drawing: Ink.colours.
    public var color = ""
    /// The hash of the picture's file.
    public var picture = ""
    /// The hash of the picture as it was before it was made light, where the owner keeps those. `size` is its.
    public var original = ""
    /// What stands out in a picture, or a palette: #rrggbb.
    public var colors: [String] = []
    /// The part of the picture that shows, as "x y w h" in parts of the whole, or "" for all of it. `h` is as tall as it.
    public var crop = ""
    /// The words under a picture.
    public var caption = ""
    public var url = ""
    /// The wall a wall's card opens.
    public var to = ""
    /// A drawing, as an SVG path in a box of `size`.
    public var path = ""
    /// What a drawing was made with: "", fine, broad or marker.
    public var stroke = ""
    /// The hash of a file that is not a picture. `text` is its name.
    public var file = ""
    /// "big" for a headline; the box of a drawing, as "w h"; the bytes and the kind of a file or an original, as "2400000 pdf".
    public var size = ""
    /// A task in OpenTodo, by its id there.
    public var task = ""
    public var done = false
    /// Its day, as 2027-01-31, or "".
    public var due = ""
    /// The fields a newer version of Wall wrote: a copy of the card has them too.
    public internal(set) var more: [String: Value] = [:]

    public init(id: String = "") { self.id = id }

    static let names = [
        "wall", "type", "x", "y", "w", "h", "z", "locked", "aside", "gone", "text", "color", "picture", "original", "colors", "crop", "caption", "url",
        "to", "path", "stroke", "file", "size", "task", "done", "due",
    ]

    subscript(field: String) -> Value? {
        switch field {
        case "wall": return .string(wall)
        case "type": return .string(type.rawValue)
        case "x": return .number(x)
        case "y": return .number(y)
        case "w": return .number(w)
        case "h": return .number(h)
        case "z": return .number(z)
        case "locked": return .bool(locked)
        case "aside": return .bool(aside)
        case "gone": return .bool(gone)
        case "text": return .string(text)
        case "color": return .string(color)
        case "picture": return .string(picture)
        case "original": return .string(original)
        case "colors": return .strings(colors)
        case "crop": return .string(crop)
        case "caption": return .string(caption)
        case "url": return .string(url)
        case "to": return .string(to)
        case "path": return .string(path)
        case "stroke": return .string(stroke)
        case "file": return .string(file)
        case "size": return .string(size)
        case "task": return .string(task)
        case "done": return .bool(done)
        case "due": return .string(due)
        default: return more[field]
        }
    }

    mutating func take(_ field: String, _ value: Value) {
        switch field {
        case "wall": set(&wall, value.string)
        case "type": if let v = value.string { type = CardType(rawValue: v) }
        case "x": set(&x, value.number)
        case "y": set(&y, value.number)
        case "w": if let v = value.number, v > 0 { w = v }
        case "h": set(&h, value.number)
        case "z": set(&z, value.number)
        case "locked": set(&locked, value.bool)
        case "aside": set(&aside, value.bool)
        case "gone": set(&gone, value.bool)
        case "text": set(&text, value.string)
        case "color": set(&color, value.string)
        case "picture": set(&picture, value.string)
        case "original": set(&original, value.string)
        case "colors": if let v = value.strings, v.allSatisfy(isColor) { colors = v }
        case "crop": set(&crop, value.string)
        case "caption": set(&caption, value.string)
        case "url": set(&url, value.string)
        case "to": set(&to, value.string)
        case "path": set(&path, value.string)
        case "stroke": set(&stroke, value.string)
        case "file": set(&file, value.string)
        case "size": set(&size, value.string)
        case "task": set(&task, value.string)
        case "done": set(&done, value.bool)
        case "due": set(&due, value.string)
        default: more[field] = value
        }
    }

    /// Everything it holds, to write it again as another card.
    public var fields: [String: Value] {
        var all = more
        for name in Card.names { all[name] = self[name] }
        return all
    }

    /// What a card like this one is made with: what it says, without what a card has anyway. It is not locked, and not aside.
    var like: [String: Value] {
        let plain = Card(id: "").fields, always: Set = ["type", "x", "y", "w", "h", "z", "gone"]
        return fields.filter { name, v in name != "locked" && name != "aside" && (always.contains(name) || v != plain[name]) }
    }
}

public struct Line: Thing, Equatable, Identifiable, Sendable {
    public let id: String
    public var wall = ""
    public var a = ""
    public var b = ""
    public var text = ""
    /// A colour of the pens, or "" for the one lines have.
    public var color = ""
    /// "dashed", or "" for a whole line.
    public var style = ""
    /// Where its arrows are: "" at the end, "both", or "none".
    public var ends = ""
    public var gone = false
    public internal(set) var more: [String: Value] = [:]

    public init(id: String) { self.id = id }
    subscript(field: String) -> Value? {
        switch field {
        case "wall": return .string(wall)
        case "a": return .string(a)
        case "b": return .string(b)
        case "text": return .string(text)
        case "color": return .string(color)
        case "style": return .string(style)
        case "ends": return .string(ends)
        case "gone": return .bool(gone)
        default: return more[field]
        }
    }
    mutating func take(_ field: String, _ value: Value) {
        switch field {
        case "wall": set(&wall, value.string)
        case "a": set(&a, value.string)
        case "b": set(&b, value.string)
        case "text": set(&text, value.string)
        case "color": set(&color, value.string)
        case "style": set(&style, value.string)
        case "ends": set(&ends, value.string)
        case "gone": set(&gone, value.bool)
        default: more[field] = value
        }
    }

    /// What a line like this one is made with, but for where it goes.
    var like: [String: Value] {
        var all: [String: Value] = ["text": .string(text), "gone": .bool(false)]
        for (name, v) in [("color", color), ("style", style), ("ends", ends)] where !v.isEmpty { all[name] = .string(v) }
        return all
    }
}

/// What someone said about a card.
public struct Comment: Thing, Equatable, Identifiable, Sendable {
    public let id: String
    public var wall = ""
    public var card = ""
    public var text = ""
    /// Who said it, as they called themselves, and when, in milliseconds.
    public var by = ""
    public var when = 0.0
    /// Whether they came with a link; only the server says so.
    public var guest = false
    /// Settled: nobody waits for an answer.
    public var done = false
    public var gone = false
    public internal(set) var more: [String: Value] = [:]

    init(id: String) { self.id = id }
    subscript(field: String) -> Value? {
        switch field {
        case "wall": return .string(wall)
        case "card": return .string(card)
        case "text": return .string(text)
        case "by": return .string(by)
        case "when": return .number(when)
        case "guest": return .bool(guest)
        case "done": return .bool(done)
        case "gone": return .bool(gone)
        default: return more[field]
        }
    }
    mutating func take(_ field: String, _ value: Value) {
        switch field {
        case "wall": set(&wall, value.string)
        case "card": set(&card, value.string)
        case "text": set(&text, value.string)
        case "by": set(&by, value.string)
        case "when": set(&when, value.number)
        case "guest": set(&guest, value.bool)
        case "done": set(&done, value.bool)
        case "gone": set(&gone, value.bool)
        default: more[field] = value
        }
    }
}

private func set<T>(_ place: inout T, _ value: T?) { if let value { place = value } }

func isColor(_ v: String) -> Bool {
    let u = Array(v.utf8)
    return u.count == 7 && u[0] == UInt8(ascii: "#") && u.dropFirst().allSatisfy {
        (UInt8(ascii: "0") ... UInt8(ascii: "9")).contains($0) || (UInt8(ascii: "a") ... UInt8(ascii: "f")).contains($0)
    }
}

/// The things of the walls, as some changes left them.
public final class Merged {
    public private(set) var walls: [String: Wall] = [:]
    public private(set) var cards: [String: Card] = [:]
    public private(set) var lines: [String: Line] = [:]
    public private(set) var comments: [String: Comment] = [:]
    private var stamps: [String: [String: String]] = [:]

    public init() {}

    /// Takes a change in, unless a later one holds, and says whether it did.
    @discardableResult
    public func apply(_ c: Change) -> Bool {
        if let held = stamps[c.entity]?[c.field], held >= c.at { return false }
        stamps[c.entity, default: [:]][c.field] = c.at
        switch Kind(rawValue: c.kind) {
        case .wall: walls[c.entity, default: Wall(id: c.entity)].take(c.field, c.value)
        case .card: cards[c.entity, default: Card(id: c.entity)].take(c.field, c.value)
        case .line: lines[c.entity, default: Line(id: c.entity)].take(c.field, c.value)
        case .comment: comments[c.entity, default: Comment(id: c.entity)].take(c.field, c.value)
        case nil: return false // a kind of thing from a newer version of Wall
        }
        return true
    }

    /// Gives changes that already hold a new stamp (Sync.restamp).
    func restamp(_ changes: [Change]) {
        for c in changes { stamps[c.entity, default: [:]][c.field] = c.at }
    }

    /// When each thing was last changed: the stamp. To pin a wall is no work on it.
    func latest() -> [String: String] {
        stamps.mapValues { fields in fields.reduce("") { $1.key == "pinned" ? $0 : max($0, $1.value) } }
    }

    public func at(_ entity: String, _ field: String) -> String? { stamps[entity]?[field] }

    /// The value a field has now.
    func value(_ kind: Kind, _ entity: String, _ field: String) -> Value? {
        switch kind {
        case .wall: return walls[entity]?[field]
        case .card: return cards[entity]?[field]
        case .line: return lines[entity]?[field]
        case .comment: return comments[entity]?[field]
        }
    }
}

/// The cards and lines of each wall that are not gone, the cards from the bottom to the top.
public struct OnWalls {
    public var cards: [String: [Card]] = [:]
    /// What waits beside each wall, the last put there first.
    public var aside: [String: [Card]] = [:]
    public var lines: [String: [Line]] = [:]
    public var comments: [String: [Comment]] = [:]

    public init() {}
    public init(_ state: Merged) {
        for c in state.cards.values where !c.gone {
            if c.aside { aside[c.wall, default: []].append(c) } else { cards[c.wall, default: []].append(c) }
        }
        func since(_ c: Card) -> String { state.at(c.id, "aside") ?? "" }
        for wall in aside.keys { aside[wall]!.sort { (since($0), $0.id) > (since($1), $1.id) } }
        for wall in cards.keys {
            cards[wall]!.sort { a, b in
                if (a.type == .zone) != (b.type == .zone) { return a.type == .zone }
                return a.z != b.z ? a.z < b.z : a.id < b.id
            }
        }
        func isOff(_ id: String) -> Bool { state.cards[id].map { $0.gone || $0.aside } ?? false }
        for l in state.lines.values where !l.gone && !isOff(l.a) && !isOff(l.b) {
            lines[l.wall, default: []].append(l)
        }
        for wall in lines.keys { lines[wall]!.sort { $0.id < $1.id } }
        for c in state.comments.values where !c.gone && !c.text.isEmpty {
            if let card = state.cards[c.card], !isOff(c.card) { comments[card.wall, default: []].append(c) }
        }
        for wall in comments.keys { comments[wall]!.sort { ($0.when, $0.id) < ($1.when, $1.id) } }
    }
}
