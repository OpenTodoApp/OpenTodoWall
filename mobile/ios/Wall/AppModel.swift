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
    enum Asked: Equatable { case capture(Capture.Kind), wall(String) }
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
        Visits.credential = { ClientIdentity.credential(for: $0) }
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
        if !same { try? FileManager.default.removeItem(at: AppModel.home) }
        let k = Kept(origin: api.origin, person: person, demo: demo, folder: same ? kept!.folder : newID())
        Keychain[Keychain.session] = api.cookie
        AppModel.defaults.set(api.origin, forKey: "origin")
        kept = k
        _ = await open(k, api.cookie ?? "")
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
            s.begin()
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
        case "wall": asked = .wall(rest)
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

    init(store: Store, api: API, files: FileStore, person: Person, isDemo: Bool) {
        (self.store, self.api, self.files, self.person, self.isDemo) = (store, api, files, person, isDemo)
        sync = Sync(store: store, api: api, files: files, name: person.name)
        pictures = Pictures(files)
    }

    func begin() {
        Task {
            await sync.start()
            publish()
            copy()
        }
    }

    /// Brings the small pictures here while there is a network.
    private func copy() {
        guard copying == nil, sync.state == .saved else { return }
        let all = Set(store.state.cards.values.filter { !$0.gone && !$0.picture.isEmpty }.map(\.picture))
        copying = Task.detached(priority: .utility) { [files, weak self] in
            await files.copy(all)
            await files.tidy()
            await MainActor.run { self?.copying = nil }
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

    /// Tells the share extension and the widgets which walls there are, and how they look.
    func publish() {
        var all: [Destination.Place] = []
        func put(_ wall: String, _ path: [String]) {
            guard !all.contains(where: { $0.id == wall }), store.state.walls[wall]?.gone == false else { return }
            let title = store.title(wall)
            all.append(.init(id: wall, title: title, path: path))
            for c in store.cardsOf(wall) where c.type == .wall { put(c.to, path + [title]) }
        }
        for w in store.tops() { put(w.id, []) }
        let most = isDemo ? Most.inDemo : Most.file
        Destination.now = Destination(
            origin: api.origin, walls: all, last: Destination.now?.last, mostFile: most, mostPicture: min(most, Most.picture))
        WidgetCenter.shared.reloadAllTimelines()
    }
}

enum Haptic {
    @MainActor static func tick() { UIImpactFeedbackGenerator(style: .light).impactOccurred() }
    @MainActor static func lift() { UIImpactFeedbackGenerator(style: .medium).impactOccurred() }
    @MainActor static func select() { UISelectionFeedbackGenerator().selectionChanged() }
    @MainActor static func done() { UINotificationFeedbackGenerator().notificationOccurred(.success) }
}
