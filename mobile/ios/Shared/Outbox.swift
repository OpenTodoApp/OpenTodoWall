import Foundation
import UniformTypeIdentifiers
import WallCore

/// What was caught and the server does not have yet. Each is a folder with the whole request in it, which the system sends by
/// itself, also when the app is closed or there is no network for now.
final class Outbox: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    /// One thing to add, before it is known where.
    enum Piece {
        case text(String), link(URL, title: String?), picture(URL), file(URL, name: String)
    }
    enum Problem: LocalizedError {
        case notConnected, tooLarge(String), unreadable, empty
        var errorDescription: String? {
            switch self {
            case .notConnected: return String(localized: "Open Wall first and connect it to your server.")
            case .tooLarge(let name): return String(localized: "\(name) is too large for your server.")
            case .unreadable: return String(localized: "This cannot be read.")
            case .empty: return String(localized: "There is nothing to add.")
            }
        }
    }

    static let folder = AppGroup.folder.appendingPathComponent("outbox")
    /// The app and the extension send each with a session of its own; the system tells the app about both.
    static let app = "app.open-todo.wall.send", share = "app.open-todo.wall.send.share"

    /// Told on the main queue when something was sent, or could not be.
    var onChange: () -> Void = {}
    /// The system waits for this after it woke the app.
    var onIdle: (() -> Void)?
    private let name: String
    private lazy var session: URLSession = {
        let c = URLSessionConfiguration.background(withIdentifier: name)
        c.sharedContainerIdentifier = AppGroup.id
        c.sessionSendsLaunchEvents = true
        c.isDiscretionary = false
        c.httpShouldSetCookies = false
        c.timeoutIntervalForResource = 7 * 24 * 3600
        return URLSession(configuration: c, delegate: self, delegateQueue: nil)
    }()

    init(_ name: String) { self.name = name }

    /// Keeps the pieces and begins to send them.
    func add(_ pieces: [Piece], to wall: String) throws {
        guard let to = Destination.now, Keychain[Keychain.key] != nil else { throw Problem.notConnected }
        let id = newID()
        let work = FileManager.default.temporaryDirectory.appendingPathComponent(id)
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: work) }
        var (cards, parts): ([Caught.Item], [Caught.Part]) = ([], [])
        func keep(_ data: Data) throws -> (String, URL) {
            let hash = Hash.of(data), url = work.appendingPathComponent(newID())
            try data.write(to: url)
            return (hash, url)
        }
        for piece in pieces {
            switch piece {
            case .text(let words):
                let words = words.trimmingCharacters(in: .whitespacesAndNewlines)
                if words.isEmpty { continue }
                if let url = URL(string: words), ["http", "https"].contains(url.scheme?.lowercased()), url.host != nil {
                    cards.append(.init(.link, url: words))
                } else {
                    cards.append(.init(.note, text: String(words.prefix(20_000))))
                }
            case .link(let url, let title):
                cards.append(.init(.link, text: String((title ?? "").prefix(500)), url: url.absoluteString))
            case .picture(let url):
                let p: PictureFile
                do { p = try PictureFile(url, to.limits) } catch PictureFile.Problem.tooHeavy { throw Problem.tooLarge(url.lastPathComponent) } catch { throw Problem.unreadable }
                let (hash, whole) = try keep(p.data), (_, small) = try keep(p.small)
                if let whole = p.original {
                    let original = try Hash.of(file: whole), place = work.appendingPathComponent(newID())
                    try FileManager.default.moveItem(at: whole, to: place)
                    cards.append(.init(.image, picture: hash, size: Outbox.size(place, url.lastPathComponent), original: original))
                    parts.append(.init(file: original, place))
                } else {
                    cards.append(.init(.image, picture: hash))
                }
                parts += [.init(picture: hash, whole), .init(small: hash, small)]
            case .file(let url, let name):
                let bytes = (try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
                if bytes > to.limits.file { throw Problem.tooLarge(name) }
                let hash = try Hash.of(file: url)
                cards.append(.init(.file, text: String(name.prefix(500)), file: hash, size: Outbox.size(url, name)))
                parts.append(.init(file: hash, url))
            }
        }
        guard !cards.isEmpty else { throw Problem.empty }
        let place = Outbox.folder.appendingPathComponent(id)
        try FileManager.default.createDirectory(
            at: place, withIntermediateDirectories: true, attributes: [.protectionKey: FileProtectionType.completeUntilFirstUserAuthentication])
        do {
            let caught = Caught(id: id, wall: wall, section: Destination.section, cards: cards)
            try caught.write(parts, to: place.appendingPathComponent("body"))
            try JSONEncoder().encode(caught).write(to: place.appendingPathComponent("caught.json"))
        } catch {
            try? FileManager.default.removeItem(at: place)
            throw error
        }
        send(id)
    }

    /// The bytes of a file and its kind, as a card keeps them.
    static func size(_ file: URL, _ name: String) -> String {
        let bytes = (try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0
        let kind = (name as NSString).pathExtension.lowercased()
        let isPlain = !kind.isEmpty && kind.count <= 8 && kind.allSatisfy { $0.isASCII && ($0.isLetter || $0.isNumber) }
        return isPlain ? "\(bytes) \(kind)" : "\(bytes)"
    }

    private func send(_ id: String) {
        let place = Outbox.folder.appendingPathComponent(id)
        guard let to = Destination.now, let key = Keychain[Keychain.key],
            let data = try? Data(contentsOf: place.appendingPathComponent("caught.json")),
            let caught = try? JSONDecoder().decode(Caught.self, from: data)
        else { return }
        let task = session.uploadTask(with: caught.request(origin: to.origin, key: key), fromFile: place.appendingPathComponent("body"))
        task.taskDescription = id
        task.resume()
    }

    /// What still waits, the ones the server refused apart.
    static func waiting() -> (coming: Int, refused: Int) {
        let all = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        let refused = all.filter { FileManager.default.fileExists(atPath: $0.appendingPathComponent("refused").path) }.count
        return (all.count - refused, refused)
    }

    /// Sends again what nobody is sending: after a new sign-in, or when the system gave up.
    func again(besides other: Outbox? = nil) {
        session.getAllTasks { mine in
            let rest = { (theirs: [URLSessionTask]) in
                let busy = Set((mine + theirs).compactMap(\.taskDescription))
                let all = (try? FileManager.default.contentsOfDirectory(atPath: Outbox.folder.path)) ?? []
                for id in all where !busy.contains(id) && !id.hasPrefix(".") { self.send(id) }
            }
            if let other { other.session.getAllTasks(completionHandler: rest) } else { rest([]) }
        }
    }

    static func clear() { try? FileManager.default.removeItem(at: folder) }

    /// Makes the session, so that the system can tell how its sendings went.
    func wake() { _ = session }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
        guard let id = task.taskDescription else { return }
        let place = Outbox.folder.appendingPathComponent(id)
        let status = (task.response as? HTTPURLResponse)?.statusCode ?? 0
        if status == 204 {
            try? FileManager.default.removeItem(at: place)
        } else if [400, 413, 415].contains(status) {
            // The server will not take it: it stays, and the app says so.
            try? Data().write(to: place.appendingPathComponent("refused"))
        }
        DispatchQueue.main.async { self.onChange() }
    }

    func urlSessionDidFinishEvents(forBackgroundURLSession session: URLSession) {
        DispatchQueue.main.async {
            self.onIdle?()
            self.onIdle = nil
        }
    }

    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) { completionHandler(nil) }
}
