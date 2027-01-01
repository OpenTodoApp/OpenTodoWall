import Foundation
import Observation
import SwiftUI
import UIKit
import UserNotifications
import WallCore
import WidgetKit

/// Who is signed in, and their walls.
@MainActor @Observable
final class AppModel {
    enum Phase { case starting, setup, walls(Session) }
    private(set) var phase = Phase.starting
    /// Where a link of a widget or a shortcut leads.
    var asked: Asked?
    enum Asked: Equatable { case capture(Capture.Kind), wall(String, card: String?) }
    /// What was shared to Wall and still waits for the server.
    private(set) var waiting = (coming: 0, refused: 0)

    @ObservationIgnored let outbox = Outbox(Outbox.app)
    @ObservationIgnored let shared = Outbox(Outbox.share)

    static let demo = "https://demo-wall.open-todo.app"
    static var agent: String {
        let version = Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "0"
        return "OpenTodoWall/\(version) (\(UIDevice.current.userInterfaceIdiom == .pad ? "iPad" : "iPhone"))"
    }

    private static let defaults = UserDefaults.standard
    private struct Kept: Codable {
        var origin: String
        var person: Person
        var demo: Bool
        /// The folder its walls are in.
        var folder: String
    }
    private var kept: Kept? {
        get { AppModel.defaults.data(forKey: "session").flatMap { try? JSONDecoder().decode(Kept.self, from: $0) } }
        set { AppModel.defaults.set(newValue.flatMap { try? JSONEncoder().encode($0) }, forKey: "session") }
    }
    /// The server used last, to offer it again.
    var lastOrigin: String? { AppModel.defaults.string(forKey: "origin") }

    private static var home: URL { FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0].appendingPathComponent("walls") }

    func start() async {
        Visits.credential = {
            let credential = ClientIdentity.credential(for: $0)
            if credential == nil { ClientIdentity.wasAsked = true }
            return credential
        }
        for box in [outbox, shared] { box.onChange = { [weak self] in self?.look() } }
        // The keychain outlives the app: what it holds is of no use without the walls it was for.
        if let kept, let cookie = Keychain[Keychain.session] {
            if await open(kept, cookie) { return }
        } else {
            Keychain[Keychain.session] = nil
            Keychain[Keychain.key] = nil
        }
        phase = .setup
    }

    #if DEBUG
    func forget() {
        (Keychain[Keychain.session], Keychain[Keychain.key], kept) = (nil, nil, nil)
        Destination.now = nil
        Outbox.clear()
        try? FileManager.default.removeItem(at: AppModel.home)
    }
    #endif

    @ObservationIgnored private var asking = false
    private func open(_ k: Kept, _ cookie: String) async -> Bool {
        let folder = AppModel.home.appendingPathComponent(k.folder)
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            var url = folder
            var values = URLResourceValues()
            values.isExcludedFromBackup = true // the server has them
            try? url.setResourceValues(values)
            let db = try WallCore.Kept(folder.appendingPathComponent("wall.db").path)
            let api = API(origin: k.origin, cookie: cookie, agent: AppModel.agent)
            let session = Session(
                store: try await Store.open(db), api: api, files: try FileStore(folder, kept: db), person: k.person, isDemo: k.demo)
            phase = .walls(session)
            session.begin()
            look()
            return true
        } catch {
            return false
        }
    }

    /// Someone signed in on a server.
    func enter(_ api: API, _ person: Person, demo: Bool) async {
        if case .walls(let old) = phase { old.end() }
        // The same person on the same server finds what the phone could not send yet.
        let same = kept.map { $0.origin == api.origin && $0.person.id == person.id && !demo } ?? false
        if !same {
            try? FileManager.default.removeItem(at: AppModel.home)
            Keychain[Keychain.key] = nil
        }
        let k = Kept(origin: api.origin, person: person, demo: demo, folder: same ? kept!.folder : newID())
        Keychain[Keychain.session] = api.cookie
        AppModel.defaults.set(api.origin, forKey: "origin")
        kept = k
        _ = await open(k, api.cookie ?? "")
        await key(api)
    }

    /// The key for what adds without the app; asked again until the server gives it.
    private func key(_ api: API) async {
        if Keychain[Keychain.key] != nil || asking { return }
        asking = true
        defer { asking = false }
        if let key = try? await api.phoneKey() { Keychain[Keychain.key] = key }
        again()
    }

    /// Signs out and takes everything off the phone.
    func leave() async {
        guard case .walls(let s) = phase else { return }
        s.end()
        phase = .setup
        try? await s.api.signOut()
        if let key = Keychain[Keychain.key] {
            var r = s.api.request("DELETE", "/phone/key")
            r.setValue(nil, forHTTPHeaderField: "Cookie")
            r.setValue("Bearer \(key)", forHTTPHeaderField: "Authorization")
            _ = try? await URLSession.shared.data(for: r)
        }
        Keychain[Keychain.session] = nil
        Keychain[Keychain.key] = nil
        kept = nil
        Destination.now = nil
        Outbox.clear()
        AppGroup.remove("previews")
        ClientIdentity.forget()
        try? FileManager.default.removeItem(at: AppModel.home)
        WidgetCenter.shared.reloadAllTimelines()
        look()
    }

    private func look() {
        waiting = Outbox.waiting()
        if case .walls(let s) = phase { Task { await s.sync.run() } }
    }

    func again() { outbox.again(besides: shared) }

    func came(_ active: ScenePhase) {
        guard case .walls(let s) = phase else { return }
        switch active {
        case .active:
            if let kind = AppLink.asked() { asked = .capture(Capture.Kind(rawValue: kind) ?? .text) }
            s.begin()
            Task { await key(s.api) }
            again()
            look()
        case .background: s.rest()
        default: break
        }
    }

    func open(_ url: URL) {
        guard url.scheme == AppLink.scheme else { return }
        let rest = url.lastPathComponent
        switch url.host {
        case "capture": asked = .capture(Capture.Kind(rawValue: rest) ?? .text)
        case "wall": asked = .wall(rest, card: nil)
        default: break
        }
    }
}

/// The walls of whoever is signed in.
@MainActor @Observable
final class Session {
    let store: Store
    let api: API
    let files: FileStore
    let sync: Sync
    let person: Person
    let isDemo: Bool
    @ObservationIgnored let pictures: Pictures
    @ObservationIgnored private var resting: UIBackgroundTaskIdentifier = .invalid
    @ObservationIgnored private var copying: Task<Void, Never>?
    @ObservationIgnored private var drawing: Task<Void, Never>?
    /// The cards copied last, to be pasted on any wall, and the turn of the system's clipboard they are at. Cut, they went from where
    /// they were.
    @ObservationIgnored var clip: (ids: [String], cut: Bool, turn: Int)?
    /// How much the server takes, as it said last.
    @ObservationIgnored private(set) var limits: Limits
    /// A word on what was done, for a moment.
    private(set) var told = ""
    @ObservationIgnored private var telling: Task<Void, Never>?
    /// The names of what was too large, or could not be read.
    var refused: [String] = []

    init(store: Store, api: API, files: FileStore, person: Person, isDemo: Bool) {
        (self.store, self.api, self.files, self.person, self.isDemo) = (store, api, files, person, isDemo)
        limits = person.limits ?? (isDemo ? Limits(file: Limits().picture) : Limits())
        sync = Sync(store: store, api: api, files: files, name: person.name)
        pictures = Pictures(files)
    }

    func tell(_ words: String, stays: Bool = false) {
        told = words
        telling?.cancel()
        if words.isEmpty { return }
        AccessibilityNotification.Announcement(words).post()
        if stays { return }
        telling = Task {
            try? await Task.sleep(for: .seconds(3.5))
            if !Task.isCancelled { told = "" }
        }
    }

    /// Has the server ask the pages of links for their names and pictures. Nobody is asked before the person says so.
    func showPages(_ links: [Card], _ change: (() -> Void) -> Void) async {
        tell(String(localized: "Asking the page…"), stays: true)
        let asked = links.map { c in Task { await about(c) } }
        var got: [(id: String, fields: [String: Value])] = []
        for (c, a) in zip(links, asked) { got.append((c.id, await a.value)) }
        change { store.show(got) }
        tell(got.contains { $0.fields.isEmpty } ? String(localized: "The page has nothing to show.") : "")
    }
    private func about(_ c: Card) async -> [String: Value] {
        guard let page = try? await api.page(c.url) else { return [:] }
        var fields: [String: Value] = !page.title.isEmpty && c.isUnnamed ? ["text": .string(page.title)] : [:]
        guard !page.picture.isEmpty, let data = try? await api.picture(at: page.picture),
            let p = await Task.detached(operation: { try? PictureFile(data) }).value, let card = try? await pictures.add(p)
        else { return fields }
        (fields["picture"], fields["colors"]) = (card["picture"], card["colors"])
        return fields
    }

    func begin() {
        Task {
            if let said = try? await store.kept.about("limits"), let l = try? JSONDecoder().decode(Limits.self, from: Data(said.utf8)) { limits = l }
            await sync.start()
            if let l = try? await api.status().me?.limits, l != limits {
                limits = l
                if let data = try? JSONEncoder().encode(l) { try? await store.kept.setAbout("limits", String(decoding: data, as: UTF8.self)) }
            }
            publish()
            copy()
        }
    }

    /// Brings the small pictures here while there is a network.
    private func copy() {
        guard copying == nil, sync.state == .saved || sync.state == .noRoom else { return }
        let all = Set(store.state.cards.values.filter { !$0.gone && !$0.picture.isEmpty }.map(\.picture))
        copying = Task.detached(priority: .utility) { [files, weak self] in
            await files.copy(all)
            await files.tidy()
            await MainActor.run { [weak self] in self?.copying = nil }
        }
    }

    /// The app goes to the background: what was written last is still sent, then it stops listening.
    func rest() {
        guard resting == .invalid else { return }
        let app = UIApplication.shared
        resting = app.beginBackgroundTask { [weak self] in self?.ended() }
        Task {
            await sync.run()
            publish()
            if app.applicationState == .background { sync.stop() }
            ended()
        }
    }
    private func ended() {
        guard resting != .invalid else { return }
        UIApplication.shared.endBackgroundTask(resting)
        resting = .invalid
    }

    func end() {
        copying?.cancel()
        sync.stop()
    }

    /// A new wall like another; from a template, it has its name.
    func copy(_ wall: String) -> String {
        let w = store.state.walls[wall], title = w?.title ?? ""
        var id = ""
        store.edit { d in id = store.copyWall(&d, wall, title: w?.template == true || title.isEmpty ? title : String(localized: "\(title), copy")) }
        return id
    }
    func saveTemplate(_ wall: String) {
        store.saveTemplate(wall)
        Haptic.done()
        tell(String(localized: "Saved among your templates."))
    }

    /// Tells the share extension and the widgets which walls there are, and how they look.
    func publish() {
        var all: [Destination.Place] = []
        func put(_ wall: String, _ path: [String]) {
            guard !all.contains(where: { $0.id == wall }), store.state.walls[wall]?.gone == false else { return }
            let title = store.title(wall)
            all.append(.init(id: wall, title: title, path: path, icon: store.state.walls[wall]?.icon, color: store.state.walls[wall]?.color))
            for c in store.cardsOf(wall) where c.type == .wall { put(c.to, path + [title]) }
        }
        for w in store.recent() { put(w.wall.id, []) }
        Destination.now = Destination(origin: api.origin, walls: all, last: Destination.now?.last, limits: limits)
        WidgetCenter.shared.reloadAllTimelines()
        drawPreviews(all.filter(\.path.isEmpty).prefix(12).map(\.id))
    }

    /// Draws the walls for the widgets, in light and dark.
    private func drawPreviews(_ walls: [String]) {
        let sights = walls.map { ($0, Sight(store, $0)) }
        let looks = [("light", UIUserInterfaceStyle.light), ("dark", .dark)].map { ($0, Colours(UITraitCollection(userInterfaceStyle: $1))) }
        let pictures = pictures
        drawing?.cancel()
        drawing = Task.detached(priority: .utility) {
            for round in 0..<2 {
                // The pictures are fetched while the walls are drawn the first time.
                if round > 0 { try? await Task.sleep(for: .seconds(2)) }
                for (id, sight) in sights {
                    for (name, colours) in looks {
                        for (shape, w, h) in [("small", 480, 480), ("wide", 960, 450)] {
                            if Task.isCancelled { return }
                            guard let image = Painter.preview(sight, id, width: w, height: h, pixels: 3, colours, pictures),
                                let data = PictureFile.encoded(image, .jpeg, 0.8)
                            else { continue }
                            AppGroup.write(data, "previews/\(id)-\(shape)-\(name).jpg")
                        }
                    }
                }
                await MainActor.run { WidgetCenter.shared.reloadAllTimelines() }
            }
        }
    }

    /// What was caught, as cards, with its pictures and files kept here. What cannot be read is told apart.
    func cards(of pieces: [Outbox.Piece]) async -> [[String: Value]] {
        var cards: [[String: Value]] = []
        refused = []
        let limits = limits
        func refuse(_ name: String) { refused.append(name) }
        for piece in pieces {
            switch piece {
            case .text(let words):
                let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
                if words.isEmpty { continue }
                if let url = URL(string: words), ["http", "https"].contains(url.scheme?.lowercased() ?? ""), url.host != nil {
                    cards.append(["type": .string("link"), "url": .string(words)])
                } else {
                    cards.append(["type": .string("note"), "text": .string(String(words.prefix(20_000)))])
                }
            case .link(let url, let title):
                cards.append(["type": .string("link"), "url": .string(url.absoluteString), "text": .string(title ?? "")])
            case .picture(let url):
                let p = await Task.detached { try? PictureFile(url, limits) }.value
                guard let p, let card = try? await pictures.add(p, name: url.lastPathComponent) else {
                    refuse(url.lastPathComponent)
                    continue
                }
                cards.append(card)
            case .file(let url, let name):
                let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
                guard bytes <= limits.file, let card = try? await pictures.add(file: url, name: name) else {
                    refuse(name)
                    continue
                }
                cards.append(card)
            }
        }
        return cards
    }
}

enum Haptic {
    @MainActor static func tick() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    @MainActor static func lift() { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
    @MainActor static func select() { UISelectionFeedbackGenerator().selectionChanged() }
    @MainActor static func done() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
}
