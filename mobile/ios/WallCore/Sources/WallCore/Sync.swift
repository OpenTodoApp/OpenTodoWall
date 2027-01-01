import Foundation
import Observation

/// Sends what this device did and takes in what others did, whenever there is a network (web/src/data/sync.ts).
@MainActor @Observable
public final class Sync {
    public enum State: Sendable {
        case saved, saving, offline, signedOut
        /// For pictures and files: the words are saved.
        case noRoom
    }
    public private(set) var state = State.saving
    /// Who else is here.
    public private(set) var people: [Onlooker] = []
    /// The server does not take a picture or a file, by its hash.
    public private(set) var lost: Set<String> = []

    @ObservationIgnored public let api: API
    @ObservationIgnored private let store: Store
    @ObservationIgnored private let files: FileStore
    @ObservationIgnored private let name: String
    /// This window, among those of everyone who is here.
    @ObservationIgnored public let window = newID()
    @ObservationIgnored private var seq: Int64 = 0
    /// The change at that place, by which the server tells whether it is still the one this device knows.
    @ObservationIgnored private var last = ""
    @ObservationIgnored private var running: Task<Void, Never>?
    @ObservationIgnored private var again = false
    @ObservationIgnored private var retry: Task<Void, Never>?
    @ObservationIgnored private var wait = 2.0
    @ObservationIgnored private var news: Task<Void, Never>?
    @ObservationIgnored private var stopped = true

    static let batch = 400
    static let bytes = 2 << 20
    /// How many seconds a file waits that the server had no room for.
    static let roomAgain = 300.0
    /// The server's space is full: until this time what waits is not sent again.
    @ObservationIgnored private var noRoom: Date?

    public init(store: Store, api: API, files: FileStore, name: String) {
        (self.store, self.api, self.files, self.name) = (store, api, files, name)
    }

    /// Begins, or goes on after the app was away.
    public func start() async {
        guard stopped else { return await run() }
        stopped = false
        await files.use(api)
        seq = Int64(((try? await store.kept.about("seq")) ?? nil) ?? "") ?? 0
        last = ((try? await store.kept.about("last")) ?? nil) ?? ""
        store.onWrite = { [weak self] in Task { await self?.run() } }
        listen()
        await run()
    }

    public func stop() {
        stopped = true
        store.onWrite = {}
        retry?.cancel()
        news?.cancel()
        people = []
    }

    private func listen() {
        news?.cancel()
        news = Task { [weak self, api, window, name] in
            while !Task.isCancelled {
                for await told in api.news(me: window, name: name) {
                    guard let self else { return }
                    if case .people(let all) = told { self.people = all } else { Task { await self.run() } }
                }
                self?.people = []
                guard let self, !self.stopped, self.state != .signedOut else { return }
                try? await Task.sleep(nanoseconds: 5_000_000_000)
            }
        }
    }

    /// Tells the others which part of a wall is seen here.
    public func here(_ wall: String, _ view: Box?) async {
        try? await api.here(.init(me: window, wall: wall, view: view.map { [$0.x, $0.y, $0.w, $0.h] }))
    }

    /// One exchange at a time; one asked for meanwhile follows it.
    public func run() async {
        again = true
        if running == nil {
            running = Task {
                await loop()
                running = nil
            }
        }
        await running?.value
    }

    private func loop() async {
        retry?.cancel()
        do {
            while again, !stopped {
                again = false
                await store.settled()
                try await push()
                try await pull()
            }
            wait = 2
            state = noRoom == nil ? .saved : .noRoom
            if noRoom != nil { later(Sync.roomAgain) }
        } catch {
            if stopped { return }
            if let e = error as? Refusal, e.isSignedOut { state = .signedOut; return }
            state = .offline
            let pause = wait
            wait = min(wait * 2, 60)
            later(pause)
        }
    }

    private func later(_ seconds: Double) {
        retry = Task { [weak self] in
            try? await Task.sleep(nanoseconds: UInt64(seconds * 1e9))
            if !Task.isCancelled { await self?.run() }
        }
    }

    private func push() async throws {
        // Pictures first: a card must not arrive elsewhere before its picture can be asked for. Other files last: a long film
        // must not keep the words of a wall waiting.
        try await pushFiles(pictures: true)
        try await pushChanges()
        try await pushFiles(pictures: false)
    }

    private func pushFiles(pictures: Bool) async throws {
        if let until = noRoom, Date() < until { return }
        if pictures { noRoom = nil }
        for w in try await store.kept.waiting() where w.isPicture == pictures {
            state = .saving
            do {
                guard let whole = files.here(w.hash, small: false) else { throw Refusal("not_found") }
                try await api.put(w.isPicture ? "/pictures/\(w.hash)" : "/files/\(w.hash)", file: whole)
                if w.isPicture, let small = files.here(w.hash, small: true) { try await api.put("/pictures/\(w.hash)/small", file: small) }
            } catch let e as Refusal where e.code == "no_room" {
                // No room now is not no for ever: the file waits here, and the words go on.
                noRoom = Date().addingTimeInterval(Sync.roomAgain)
                return
            } catch let e as Refusal where e.isFinal {
                lost.insert(w.hash) // the server will never take it: the card stays without it
            }
            try await store.kept.fileSent(w.hash)
        }
    }

    private func pushChanges() async throws {
        // No room on the device: what was done goes straight to the server.
        while store.broken, !store.unkept.isEmpty {
            let batch = Array(store.unkept.prefix(Sync.batch))
            try await api.send(batch)
            store.keeps(batch)
        }
        var most = Sync.batch
        while true {
            var batch = try await store.kept.outbox(most)
            if batch.isEmpty { return }
            state = .saving
            var bytes = 0
            let fits = batch.prefix { bytes += $0.change.value.json.utf8.count + 250; return bytes < Sync.bytes }
            batch = Array(batch.prefix(max(1, fits.count)))
            do {
                try await api.send(batch.map(\.change))
                try await store.kept.sent(batch.map(\.n))
                most = min(Sync.batch, most * 2)
            } catch let e as Refusal {
                if e.code == "clock" { try await restamp() }
                else if !e.isFinal { throw e }
                // One change the server does not take must not hold back the others: it is looked for by halves.
                else if batch.count > 1 { most = (batch.count + 1) / 2 }
                else { try await store.kept.sent(batch.map(\.n)) }
            }
        }
    }

    private func pull() async throws {
        var more = true
        while more {
            let page = try await api.changes(after: seq, last: last)
            if page.again == true, seq > 0 {
                try await store.kept.again()
                (seq, last, again) = (0, "", true)
                continue
            }
            if let end = page.changes.last, let place = end.seq {
                try await store.kept.keep(page.changes, mine: false, seq: place)
                (seq, last) = (place, end.id)
                store.take(page.changes)
            }
            more = page.more
        }
    }

    /// This device's clock runs ahead, so its changes are stamped again with the server's time.
    private func restamp() async throws {
        store.clock.correct(try await api.status().now)
        let waiting = try await store.kept.outbox(1_000_000).map { n, c in
            var c = c
            c.at = store.clock.stamp()
            return (n: n, change: c)
        }
        try await store.kept.rewrite(waiting)
        store.state.restamp(waiting.map(\.change))
    }
}
