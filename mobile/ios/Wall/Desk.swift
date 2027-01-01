import Foundation
import Observation
import WallCore

/// What is going on at a wall: where one is, what is chosen, what is being written. The board changes it, and what is around
/// the board shows it.
@MainActor @Observable
final class Desk {
    let session: Session
    var store: Store { session.store }
    private(set) var wall: String
    private(set) var selected: Set<String> = []
    private(set) var line: String?
    var pen = false { didSet { if pen { select([]) } } }
    /// The card being written in place, and whether it was just made.
    private(set) var writing: (id: String, was: String, fresh: Bool)?
    /// What is asked for in a dialog: the name of a section, a wall or a line, or a link.
    var naming: Naming?
    enum Naming: Equatable { case card(String), line(String), newWall, newZone, newLink }
    /// The table open to be written.
    var table: Card?
    /// The picture or file open.
    var open: Card?
    /// The card whose comments are read.
    var talking: Card?
    /// The cards found by a search; the others step back.
    var found: Set<String>? { didSet { if found != oldValue { board?.show(found) } } }

    @ObservationIgnored weak var board: BoardView?

    init(_ session: Session, wall: String) { (self.session, self.wall) = (session, wall) }

    var chosen: [Card] { selected.isEmpty ? [] : store.cardsOf(wall).filter { selected.contains($0.id) } }

    func select(_ ids: Set<String>, line: String? = nil) {
        guard ids != selected || line != self.line else { return }
        (selected, self.line) = (ids, line)
        board?.marked()
    }

    /// Another wall is shown.
    func went(_ to: String) {
        wall = to
        (selected, line, pen) = ([], nil, false)
        session.look(at: to)
    }

    /// What went away on another device is no longer chosen.
    func changed() {
        let here = Set(store.cardsOf(wall).map(\.id))
        if !selected.isSubset(of: here) { select(selected.intersection(here)) }
        if let line, !store.linesOf(wall).contains(where: { $0.id == line }) { select(selected) }
        if let w = writing, !here.contains(w.id) { board?.finish() }
    }

    private var near: Point { board?.centre ?? Point(x: 0, y: 0) }

    enum New { case note, todo, heading, task }
    func write(_ kind: New, at p: Point? = nil) {
        var card: [String: Value] = ["type": .string(kind == .task ? "task" : "note"), "w": .number(280)]
        if kind == .todo { card["text"] = .string("[ ] ") }
        if kind == .heading { (card["text"], card["size"], card["w"]) = (.string("# "), .string("big"), .number(640)) }
        let spot = p.map { Point(x: $0.x + 130, y: $0.y + 20) } ?? near
        if let id = store.place([card], on: wall, near: spot, exactly: p != nil).first { begin(id, fresh: true) }
    }

    func put(_ cards: [[String: Value]], at p: Point? = nil) {
        let ids = store.place(cards, on: wall, near: p ?? near, exactly: p != nil)
        select(Set(ids))
        board?.reveal(ids)
        Haptic.done()
    }

    func newTable() {
        let ids = store.place([["type": .string("table"), "text": .string("\t\t\n\t\t\n\t\t"), "w": .number(480)]], on: wall, near: near)
        select(Set(ids))
        table = ids.first.flatMap(store.card)
    }

    /// Opens a card: its words, the wall behind it, the picture up close.
    func enter(_ c: Card) {
        switch c.type {
        case .wall: board?.visit(c.to)
        case .image, .file: open = c
        case .zone: naming = .card(c.id)
        case .table: table = c
        case .note, .task, .link: begin(c.id, fresh: false)
        default: break
        }
    }

    func begin(_ id: String, fresh: Bool) {
        writing = (id, store.card(id)?.text ?? "", fresh)
        select([id])
        board?.write(id)
    }
    /// The board closed the field: these are the words in it.
    func wrote(_ text: String) {
        guard let w = writing else { return }
        writing = nil
        // Opened and left as it was, it takes back nothing another device wrote meanwhile.
        if let c = store.card(w.id), w.fresh || text != w.was { store.wrote(c, text, fresh: w.fresh) }
        changed()
    }

    func remove() {
        let cards = chosen
        store.remove(cards, line: line)
        select([])
        Haptic.tick()
    }
    func duplicate() {
        let ids = store.duplicate(store.carried(chosen, on: wall), on: wall)
        select(Set(ids))
        board?.reveal(ids)
    }
    func paper(_ color: String) { store.edit { d in for c in chosen where c.type == .note { d.card(c.id, ["color": .string(color)]) } } }
    func tidy(_ order: Order = .reading) {
        let some = chosen
        board?.glide { store.tidy(wall, chosen: some, order) }
        if some.isEmpty { board?.fit() }
        Haptic.done()
    }
    func undo() { board?.finish(); board?.glide { store.undo() }; Haptic.tick() }
    func redo() { board?.finish(); board?.glide { store.redo() }; Haptic.tick() }
    func makeTasks() { if let c = chosen.first { select(Set(store.makeTasks(c))) } }
    func palette() { if let c = chosen.first, let id = store.palette(c) { select([id]); board?.reveal([id]) } }
    func move(to other: String) {
        let cards = chosen
        store.take(cards, from: wall, to: other)
        select([])
        Haptic.done()
    }
}

extension Session {
    /// Tells the others which wall is looked at.
    func look(at wall: String, _ view: Box? = nil) { Task { await sync.here(wall, view) } }
}
