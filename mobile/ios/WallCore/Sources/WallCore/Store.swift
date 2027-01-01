import Foundation
import Observation

/// One field that a step writes.
public struct Write: Equatable, Sendable {
    var kind: Kind
    var entity: String
    var field: String
    var value: Value

    struct Place: Hashable { var entity: String, field: String }
    var place: Place { Place(entity: entity, field: field) }
}

/// Collects what one step writes.
public struct Draft {
    private(set) var writes: [Write] = []

    @discardableResult
    public mutating func add(_ kind: Kind, id: String = newID(), _ fields: [String: Value]) -> String {
        put(kind, id, fields)
        return id
    }
    public mutating func card(_ id: String, _ fields: [String: Value]) { put(.card, id, fields) }
    public mutating func line(_ id: String, _ fields: [String: Value]) { put(.line, id, fields) }
    public mutating func wall(_ id: String, _ fields: [String: Value]) { put(.wall, id, fields) }
    public mutating func comment(_ id: String, _ fields: [String: Value]) { put(.comment, id, fields) }

    private mutating func put(_ kind: Kind, _ id: String, _ fields: [String: Value]) {
        for (field, value) in fields.sorted(by: { $0.key < $1.key }) {
            writes.append(Write(kind: kind, entity: id, field: field, value: value))
        }
    }
}

/// The walls, as this device knows them (web/src/data/store.ts). Every write is a step: applied at once, kept on the device,
/// sent when there is a network, and undone as one.
@MainActor @Observable
public final class Store {
    @ObservationIgnored public let state = Merged()
    /// Goes up with every change; what shows the walls watches it.
    public private(set) var version = 0
    /// Set while the device cannot keep a change: its storage is full.
    public private(set) var broken = false
    public private(set) var canUndo = false
    public private(set) var canRedo = false
    /// What was done here and the device does not keep yet: for a moment, or for as long as it cannot.
    @ObservationIgnored private(set) var unkept: [Change] = []
    @ObservationIgnored private var retry: Task<Void, Never>?
    /// Told after this device wrote something.
    @ObservationIgnored var onWrite: () -> Void = {}
    @ObservationIgnored public let kept: Kept
    @ObservationIgnored let clock: Clock

    /// One thing a person did: what it wrote, and what was there before.
    private struct Step {
        var id: String
        var before: [Write]
        var after: [Write]
    }
    @ObservationIgnored private var undos: [Step] = []
    @ObservationIgnored private var redos: [Step] = []
    @ObservationIgnored private var saving = Task<Void, Never> {}

    init(kept: Kept, clock: Clock) {
        self.kept = kept
        self.clock = clock
    }

    public static func open(_ kept: Kept) async throws -> Store {
        var device = try await kept.about("device")
        if device == nil {
            device = newID()
            try await kept.setAbout("device", device!)
        }
        let store = Store(kept: kept, clock: Clock(device: device!))
        store.take(try await kept.held())
        return store
    }

    private func tell() {
        version += 1
        (canUndo, canRedo) = (!undos.isEmpty, !redos.isEmpty)
    }

    /// Takes in changes from elsewhere.
    func take(_ changes: [Change]) {
        var news = false
        for c in changes {
            clock.see(c.at)
            news = state.apply(c) || news
        }
        if news { tell() }
    }

    /// Does one step. Fields that would not change are left out; a step that changes nothing is none. With `join` it is part
    /// of the last step: a note and its first words are written, and undone, as one.
    public func edit(join: Bool = false, _ make: (inout Draft) -> Void) {
        var draft = Draft()
        make(&draft)
        settle(&draft)
        var last: [Write.Place: Int] = [:]
        for (i, w) in draft.writes.enumerated() { last[w.place] = i }
        var after = draft.writes.enumerated().filter { i, w in
            last[w.place] == i && state.value(w.kind, w.entity, w.field) != w.value
        }.map(\.element)
        guard !after.isEmpty else { return }
        var before: [Write] = []
        var fresh: [String: Kind] = [:]
        for w in after {
            var old = w
            if let was = state.value(w.kind, w.entity, w.field) { old.value = was }
            if state.value(w.kind, w.entity, "gone") == nil { fresh[w.entity] = w.kind }
            before.append(old)
        }
        // What did not exist before is gone after an undo; its other fields stay, for a redo.
        before.removeAll { $0.field == "gone" && fresh[$0.entity] != nil }
        let said = Set(after.filter { $0.field == "gone" }.map(\.entity))
        for (id, kind) in fresh.sorted(by: { $0.key < $1.key }) {
            before.append(Write(kind: kind, entity: id, field: "gone", value: .bool(true)))
            if !said.contains(id) { after.append(Write(kind: kind, entity: id, field: "gone", value: .bool(false))) }
        }
        redos = []
        let open = join ? undos.popLast() : nil
        let step = open.map { Store.joined($0, before, after) } ?? Step(id: newID(), before: before, after: after)
        // A card made and taken away in one step leaves nothing to undo.
        if open == nil || !Store.isNothing(step) { undos.append(step) }
        if undos.count > 200 { undos.removeFirst() }
        write(after, step: step.id)
    }

    /// Keeps the columns in order: adds to a step the places of what is in them.
    private func settle(_ d: inout Draft) {
        var after: [String: Card] = [:]
        for w in d.writes where w.kind == .card {
            after[w.entity, default: state.cards[w.entity] ?? Card(id: w.entity)].take(w.field, w.value)
        }
        guard !after.isEmpty else { return }
        let cards = after.values.sorted { $0.id < $1.id }
        for wall in Set(cards.flatMap { [$0.wall, state.cards[$0.id]?.wall ?? $0.wall] }).sorted() {
            let here = cards.compactMap { c -> Card? in
                if c.wall == wall, !c.aside { return c }
                guard state.cards[c.id]?.wall == wall else { return nil }
                var left = c
                left.gone = true
                return left
            }
            for c in WallCore.settled(cardsOf(wall), here) { d.card(c.id, ["x": .number(c.x), "y": .number(c.y), "w": .number(c.w), "h": .number(c.h)]) }
        }
    }

    public func undo() {
        guard let step = undos.popLast() else { return }
        redos.append(step)
        write(step.before)
    }

    public func redo() {
        guard let step = redos.popLast() else { return }
        undos.append(step)
        write(step.after)
    }

    private static func joined(_ step: Step, _ before: [Write], _ after: [Write]) -> Step {
        let (was, now) = (Set(step.before.map(\.place)), Set(after.map(\.place)))
        return Step(
            id: step.id, before: step.before + before.filter { !was.contains($0.place) },
            after: step.after.filter { !now.contains($0.place) } + after)
    }

    private static func isNothing(_ s: Step) -> Bool {
        func gone(_ list: [Write]) -> Set<String> {
            Set(list.filter { $0.field == "gone" && $0.value == .bool(true) }.map(\.entity))
        }
        let never = gone(s.before).intersection(gone(s.after))
        return s.after.allSatisfy { never.contains($0.entity) }
    }

    private func write(_ writes: [Write], step: String = newID()) {
        let changes = writes.map {
            Change(kind: $0.kind.rawValue, entity: $0.entity, field: $0.field, value: $0.value, at: clock.stamp(), step: step)
        }
        for c in changes { state.apply(c) }
        tell()
        unkept += changes
        keep()
    }

    private func keep() {
        retry?.cancel()
        let before = saving
        saving = Task {
            await before.value
            let now = unkept
            if now.isEmpty { return }
            do {
                try await kept.keep(now, mine: true)
                keeps(now)
            } catch {
                broken = true
                retry = Task {
                    try? await Task.sleep(nanoseconds: 10_000_000_000)
                    if !Task.isCancelled { self.keep() }
                }
            }
            onWrite()
        }
    }

    /// These changes are safe: on the device, or with the server when the device has no room (Sync).
    func keeps(_ changes: [Change]) {
        let ids = Set(changes.map(\.id))
        unkept.removeAll { ids.contains($0.id) }
        if unkept.isEmpty, broken { broken = false }
    }

    /// Ends once everything done so far is kept on the device.
    public func settled() async { await saving.value }

    /// A copy of a wall with all that is on it, the walls in it too; what was said about it stays with the first.
    public func copyWall(_ d: inout Draft, _ wall: String, title: String? = nil, seen: [String] = []) -> String {
        let was = state.walls[wall]
        var look: [String: Value] = ["title": .string(title ?? was?.title ?? ""), "gone": .bool(false)]
        if let was, !was.icon.isEmpty { look["icon"] = .string(was.icon) }
        if let was, !was.color.isEmpty { look["color"] = .string(was.color) }
        let copy = d.add(.wall, look)
        copyOnto(&d, wall, copy, seen: seen)
        return copy
    }

    /// Puts what is on a wall on another one too.
    public func copyOnto(_ d: inout Draft, _ wall: String, _ copy: String, seen: [String] = []) {
        var now: [String: String] = [:]
        for c in cardsOf(wall) {
            var fields = c.like
            if c.type == .wall {
                if seen.contains(c.to) || c.to == wall { continue }
                fields["to"] = .string(copyWall(&d, c.to, seen: seen + [wall]))
            }
            fields["wall"] = .string(copy)
            now[c.id] = d.add(.card, fields)
        }
        for l in linesOf(wall) {
            guard let a = now[l.a], let b = now[l.b] else { continue }
            d.add(.line, l.like.merging(["wall": .string(copy), "a": .string(a), "b": .string(b)]) { $1 })
        }
    }

    // MARK: What is on the walls

    @ObservationIgnored private var onAt = -1
    @ObservationIgnored private var onNow = OnWalls()
    @ObservationIgnored private var doorsNow: [String: Card] = [:]
    private func look() {
        guard onAt != version else { return }
        onAt = version
        onNow = OnWalls(state)
        doorsNow = [:]
        for c in state.cards.values where c.type == .wall && !c.to.isEmpty && !c.gone {
            if let other = doorsNow[c.to], other.id < c.id { continue } // the same one each time, should there be two
            doorsNow[c.to] = c
        }
    }

    public func cardsOf(_ wall: String) -> [Card] { look(); return onNow.cards[wall] ?? [] }
    /// What waits beside a wall, the last put there first.
    public func asideOf(_ wall: String) -> [Card] { look(); return onNow.aside[wall] ?? [] }
    public func linesOf(_ wall: String) -> [Line] { look(); return onNow.lines[wall] ?? [] }
    /// What was said about the cards of a wall that are there, the oldest first.
    public func commentsOf(_ wall: String) -> [Comment] { look(); return onNow.comments[wall] ?? [] }
    public func title(_ wall: String) -> String { _ = version; return state.walls[wall]?.title ?? "" }

    /// The card that opens a wall from another, if there is one that is not gone.
    public func door(_ wall: String) -> Card? { look(); return doorsNow[wall] }

    /// The walls from the outermost to this one.
    public func trail(_ wall: String) -> [String] {
        var trail = [wall]
        var up = door(wall)?.wall
        while let on = up, !trail.contains(on) {
            trail.insert(on, at: 0)
            up = door(on)?.wall
        }
        return trail
    }

    /// Whether a wall can be opened: it is there, and so are the walls it is in.
    public func isOpen(_ wall: String) -> Bool { trail(wall).allSatisfy { state.walls[$0]?.gone == false } }

    /// Whether a wall is a template, or is in one.
    public func isOfTemplate(_ wall: String) -> Bool { trail(wall).first.flatMap { state.walls[$0] }?.template ?? false }

    /// The templates the owner made, the oldest first.
    public func templates() -> [Wall] {
        _ = version
        return state.walls.values.filter { !$0.gone && $0.template }.sorted { age($0) < age($1) }
    }
    private func age(_ w: Wall) -> (String, String) { (state.at(w.id, "gone") ?? "", w.id) }

    /// The walls in no other wall: the pinned ones, then the oldest first.
    public func tops() -> [Wall] {
        look()
        return state.walls.values.filter { !$0.gone && !$0.template && doorsNow[$0.id] == nil }.sorted { a, b in
            if a.pinned != b.pinned { return a.pinned }
            return age(a) < age(b)
        }
    }

    @ObservationIgnored private var workedAt = -1
    @ObservationIgnored private var worked: [String: Int64] = [:]
    /// The walls in no other wall, or with `inner` all that can be opened: the pinned ones, then the last ones worked on, each
    /// with when that was. Work on a wall is work on the walls around it.
    public func recent(inner: Bool = false) -> [(wall: Wall, at: Int64)] {
        look()
        if workedAt != version {
            workedAt = version
            worked = [:]
            for (id, stamp) in state.latest() {
                let on = state.walls[id] != nil ? id : state.cards[id]?.wall ?? state.lines[id]?.wall ?? ""
                if !on.isEmpty { worked[on] = max(worked[on] ?? 0, timeOf(stamp)) }
            }
            for (id, at) in worked { for up in trail(id) { worked[up] = max(worked[up] ?? 0, at) } }
        }
        let all = inner ? state.walls.values.filter { isOpen($0.id) && !isOfTemplate($0.id) } : tops()
        return all.map { ($0, worked[$0.id] ?? 0) }.sorted { a, b in
            a.wall.pinned != b.wall.pinned ? a.wall.pinned : a.at != b.at ? a.at > b.at : a.wall.id < b.wall.id
        }
    }

    /// When a wall, or one in it, was last worked on.
    public func workedOn(_ wall: String) -> Int64 {
        _ = recent()
        return worked[wall] ?? 0
    }

    /// The walls that were deleted, the last one first.
    public func deleted() -> [Wall] {
        look()
        return state.walls.values.filter { $0.gone && !$0.title.isEmpty && doorsNow[$0.id] == nil }
            .sorted { (state.at($0.id, "gone") ?? "") > (state.at($1.id, "gone") ?? "") }
    }
}
