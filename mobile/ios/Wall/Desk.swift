import Foundation
import Observation
import UIKit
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
    var pen = false {
        didSet {
            guard pen != oldValue else { return }
            ink.rubs = false
            // What was drawn is one thing to move.
            select(pen ? [] : Set(lately.filter { store.card($0) != nil }))
            lately = []
        }
    }
    /// What one draws with; `rubs` takes drawings away.
    struct Pen: Equatable { var color = "", stroke = "", rubs = false }
    var ink = Pen()
    @ObservationIgnored private var lately: [String] = []
    /// The card being written in place, and whether it was just made.
    private(set) var writing: (id: String, was: String, fresh: Bool)?
    /// What is asked for in a dialog: the name of a section, a wall or a line, or a link.
    var naming: Naming?
    enum Naming: Equatable { case card(String), line(String), newWall, newZone, newColumn, newLink }
    /// The table open to be written.
    var table: Card?
    /// The picture or file open.
    var open: Card?
    /// The picture of which a part is chosen.
    var cropping: Card?
    /// The card whose comments are read.
    var talking: Card?
    /// The cards found by a search; the others step back.
    var found: Set<String>? { didSet { if found != oldValue { board?.show(found) } } }

    @ObservationIgnored weak var board: BoardView?

    init(_ session: Session, wall: String) { (self.session, self.wall) = (session, wall) }

    var chosen: [Card] { selected.isEmpty ? [] : store.cardsOf(wall).filter { selected.contains($0.id) } }

    /// What of it may be moved and changed.
    var free: [Card] { chosen.filter { !$0.locked } }
    /// The column that what is added goes to: the one chosen, or that of the card chosen.
    var column: Card? { chosen.count == 1 ? columnOf(store.cardsOf(wall), chosen[0]) : nil }
    private var last: Card? { chosen.first { $0.type != .zone } }

    func drew(_ id: String) { lately.append(id) }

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

    /// Changes places as a movement, where there is a board to show it.
    private func glide(_ lasts: Double = 0.48, _ change: () -> Void) { if let board { board.glide(lasts, change) } else { change() } }

    private var near: Point { board?.centre ?? Point(x: 0, y: 0) }

    enum New { case note, todo, heading, task }
    func write(_ kind: New, at p: Point? = nil) {
        var card: [String: Value] = ["type": .string(kind == .task ? "task" : "note"), "w": .number(280)]
        if kind == .todo { card["text"] = .string("[ ] ") }
        if kind == .heading { (card["text"], card["size"], card["w"]) = (.string("# "), .string("big"), .number(640)) }
        let spot = p.map { Point(x: $0.x + 130, y: $0.y + 20) } ?? near
        if let id = store.place([card], on: wall, near: spot, exactly: p != nil, in: p == nil ? column : nil, after: last).first { begin(id, fresh: true) }
    }

    func put(_ cards: [[String: Value]], at p: Point? = nil) {
        var ids: [String] = []
        glide(0.26) { ids = store.place(cards, on: wall, near: p ?? near, exactly: p != nil, in: p == nil ? column : nil, after: last) }
        select(Set(ids))
        board?.reveal(ids)
        Haptic.done()
    }

    func newTable() {
        let ids = store.place([["type": .string("table"), "text": .string("\t\t\n\t\t\n\t\t"), "w": .number(480)]], on: wall, near: near, in: column, after: last)
        select(Set(ids))
        table = ids.first.flatMap(store.card)
    }

    /// Opens a card: its words, the wall behind it, the picture up close.
    func enter(_ c: Card) {
        switch c.type {
        case .wall: board?.visit(c.to)
        case .image, .file: open = c
        case _ where c.locked: break
        case .zone: naming = .card(c.id)
        case .table: table = c
        case .note, .task, .link: begin(c.id, fresh: false)
        default: break
        }
    }

    func begin(_ id: String, fresh: Bool) {
        writing = (id, store.card(id).map(store.words) ?? "", fresh)
        select([id])
        board?.write(id)
    }
    /// The board closed the field: these are the words in it.
    func wrote(_ text: String) {
        guard let w = writing else { return }
        writing = nil
        // Opened and left as it was, it takes back nothing another device wrote meanwhile.
        store.wrote(w.id, text, before: w.was, fresh: w.fresh)
        changed()
    }

    func remove() {
        let cards = free
        guard !cards.isEmpty || line != nil else { return }
        glide(0.26) { store.remove(cards, line: line) }
        select([])
        Haptic.tick()
    }
    func duplicate() {
        let ids = store.duplicate(store.carried(chosen, on: wall), on: wall)
        select(Set(ids))
        board?.reveal(ids)
    }

    /// Takes what is chosen along, to be pasted on any wall, and as words in any other app.
    func clip(cut: Bool) {
        let cards = store.carried(cut ? free : chosen, on: wall)
        UIPasteboard.general.string = store.words(of: cards)
        session.clip = (cards.map(\.id), cut, UIPasteboard.general.changeCount)
        if cut {
            glide(0.26) { store.remove(cards) }
            select([])
        }
        Haptic.tick()
    }

    /// Puts what was copied here, where there is room: cards, or what another app copied after them.
    func paste() {
        guard let clip = session.clip, clip.turn == UIPasteboard.general.changeCount else {
            let copied = UIPasteboard.general.itemProviders
            Task { put(await session.cards(of: await Incoming.pieces(copied))) }
            return
        }
        let cards = clip.ids.compactMap { store.state.cards[$0] }
        guard !cards.isEmpty else { return }
        let r = bounds(cards.map(\.box)), at = freeSpot(r.w, r.h, near: near, among: store.cardsOf(wall))
        var ids: [String] = []
        // Cut and not yet pasted, they are the cards themselves.
        glide(0.26) { ids = clip.cut && cards.allSatisfy(\.gone) ? store.bring(cards, on: wall, at: at) : store.copies(cards, on: wall, at: at) }
        select(Set(ids))
        board?.reveal(ids)
        Haptic.done()
    }

    /// The line chosen, and how it looks.
    var lineNow: WallCore.Line? { line.flatMap { id in store.linesOf(wall).first { $0.id == id } } }
    func drawLine(_ field: String, _ value: String) { if let line { store.edit { $0.line(line, [field: .string(value)]) } } }
    func turnLine() { if let l = lineNow { store.turn(l) } }

    func colour(_ type: CardType, _ color: String) { store.colour(chosen, type, color) }
    func align(_ how: Align) { glide(0.3) { store.align(free, how, on: wall) }; Haptic.tick() }
    func layer(front: Bool) { store.layer(free, front: front, on: wall); Haptic.tick() }
    func lock() { store.lock(chosen); Haptic.tick() }
    func turn() { if let c = free.first { glide { store.turn(c) } } }
    func newColumn(_ title: String) {
        var id = ""
        glide { id = store.placeColumn(title, of: free, on: wall, near: near) }
        select([id])
        board?.reveal([id])
    }
    func crop(_ c: Card, to part: Box) { glide(0.3) { store.crop(c, to: part) } }
    func tidy(_ order: Order = .reading) {
        let some = chosen
        glide { store.tidy(wall, chosen: some, order) }
        if some.isEmpty { board?.fit() }
        Haptic.done()
    }
    func undo() { board?.finish(); glide { store.undo() }; Haptic.tick() }
    func redo() { board?.finish(); glide { store.redo() }; Haptic.tick() }
    func makeTasks() { if let c = chosen.first { select(Set(store.makeTasks(c))) } }
    /// Takes what is chosen off the wall, to wait beside it.
    func putAside() {
        glide(0.26) { store.putAside(free) }
        select([])
        Haptic.done()
        session.tell(String(localized: "It waits in Unsorted, in the menu of this wall."))
    }
    /// Gives a card that waits its place, in the middle of what one looks at.
    func putDown(_ id: String) {
        glide(0.26) { store.putDown(id, near: near) }
        select([id])
        board?.reveal([id])
        Haptic.done()
    }
    /// The links chosen show their pages' pictures, or only their names again.
    var pages: [Card] { session.isDemo ? [] : free.filter(\.canShow) }
    func showPages() {
        let links = pages
        if links.allSatisfy({ !$0.picture.isEmpty }) { return glide(0.26) { store.hidePages(links) } }
        Task { await session.showPages(links.filter(\.picture.isEmpty)) { change in glide(0.26, change) } }
    }
    func palette() { if let c = chosen.first, let id = store.palette(c) { select([id]); board?.reveal([id]) } }
    func move(to other: String) {
        glide(0.26) { store.take(free, from: wall, to: other) }
        select([])
        Haptic.done()
    }
}

extension Session {
    /// Tells the others which wall is looked at.
    func look(at wall: String, _ view: Box? = nil) { Task { await sync.here(wall, view) } }
}
