import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// The server said no, with a short code. "offline" when it did not answer, or something in front of it did.
public struct Refusal: Error, Equatable, Sendable {
    public var code: String
    public var message: String
    public init(_ code: String, _ message: String = "") { (self.code, self.message) = (code, message) }

    /// The server will never take this.
    var isFinal: Bool { ["unclear", "too_large", "picture", "hash", "not_found", "not_yours", "role", "full"].contains(code) }
    public var isSignedOut: Bool { code == "signed_out" }
}

public struct Person: Codable, Equatable, Sendable {
    public var id: String
    public var email: String
    public var name: String
    /// How much the server takes; missing from an older one.
    public var limits: Limits?
}

public struct Status: Codable, Sendable {
    public var version: String
    /// Nobody has made the owner's account yet.
    public var setup: Bool
    public var now: Int64
    public var demo: Bool
    public var me: Person?
}

public struct Page: Codable, Sendable {
    public var changes: [Change]
    public var more: Bool
    /// The server does not have the last change this device took from it: it went back to a backup.
    public var again: Bool?
}

/// Someone who looks at a wall right now.
public struct Onlooker: Codable, Equatable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var wall: String
    /// What they see, as x, y, w, h, and where they point, on the wall.
    public var view: [Double]?
    public var at: [Double]?
}

/// Follows no redirect, as another address is another server, and answers one that asks for the phone's certificate.
open class Visits: NSObject, URLSessionTaskDelegate, @unchecked Sendable {
    /// The certificate for a server that asks for one; the app sets it once.
    nonisolated(unsafe) public static var credential: @Sendable (URLProtectionSpace) -> URLCredential? = { _ in nil }

    public func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) { completionHandler(nil) }

    public func urlSession(
        _ session: URLSession, task: URLSessionTask, didReceive challenge: URLAuthenticationChallenge,
        completionHandler: @escaping (URLSession.AuthChallengeDisposition, URLCredential?) -> Void
    ) {
        #if os(Linux)
        completionHandler(.performDefaultHandling, nil)
        #else
        let asks = challenge.protectionSpace.authenticationMethod == NSURLAuthenticationMethodClientCertificate
        let credential = asks ? Visits.credential(challenge.protectionSpace) : nil
        completionHandler(credential == nil ? .performDefaultHandling : .useCredential, credential)
        #endif
    }
}

/// The server's API, as its owner.
public final class API: @unchecked Sendable {
    public let origin: String
    /// The cookie of the sign-in, as "name=value": the app keeps it in the keychain, not the system among those of websites.
    public let cookie: String?
    /// What the server calls this device in Account.
    public let agent: String
    private let session: URLSession

    public init(origin: String, cookie: String? = nil, agent: String) {
        (self.origin, self.cookie, self.agent) = (origin, cookie, agent)
        session = URLSession(configuration: API.settings(wait: 30), delegate: Visits(), delegateQueue: nil)
    }

    deinit { session.finishTasksAndInvalidate() }

    static func settings(wait: TimeInterval) -> URLSessionConfiguration {
        let c = URLSessionConfiguration.ephemeral
        c.timeoutIntervalForRequest = wait
        c.timeoutIntervalForResource = 24 * 3600
        c.httpShouldSetCookies = false
        c.httpCookieAcceptPolicy = .never
        c.requestCachePolicy = .reloadIgnoringLocalCacheData
        return c
    }

    public func request(_ method: String, _ path: String) -> URLRequest {
        var r = URLRequest(url: URL(string: "\(origin)/api/v1\(path)")!)
        r.httpMethod = method
        r.setValue(origin, forHTTPHeaderField: "Origin")
        r.setValue(agent, forHTTPHeaderField: "User-Agent")
        if let cookie { r.setValue(cookie, forHTTPHeaderField: "Cookie") }
        return r
    }

    /// What the server answered, or its refusal.
    static func read(_ answer: URLResponse, _ data: Data) throws -> HTTPURLResponse {
        guard let http = answer as? HTTPURLResponse else { throw Refusal("offline") }
        if (200..<300).contains(http.statusCode) { return http }
        // What is in front of the server takes less than the server does.
        if http.statusCode == 413 { throw Refusal("too_large") }
        struct Said: Codable {
            struct Problem: Codable { var code: String, message: String }
            var error: Problem
        }
        guard let said = try? JSONDecoder().decode(Said.self, from: data) else { throw Refusal("offline") }
        throw Refusal(said.error.code, said.error.message)
    }

    @discardableResult
    private func call(_ r: URLRequest, _ send: (URLSession) async throws -> (Data, URLResponse)) async throws -> (Data, HTTPURLResponse) {
        let data: Data, answer: URLResponse
        do { (data, answer) = try await send(session) } catch {
            try Task.checkCancellation()
            throw Refusal("offline", error.localizedDescription)
        }
        return (data, try API.read(answer, data))
    }

    public func get<T: Decodable>(_ path: String, as: T.Type = T.self) async throws -> T {
        let r = request("GET", path)
        let (data, _) = try await call(r) { try await $0.data(for: r) }
        // A page of something else at this address is no answer of Wall.
        guard let found = try? JSONDecoder().decode(T.self, from: data) else { throw Refusal("offline") }
        return found
    }

    @discardableResult
    public func post(_ path: String, _ body: some Encodable, method: String = "POST") async throws -> (Data, HTTPURLResponse) {
        var r = request(method, path)
        r.httpBody = try JSONEncoder().encode(body)
        r.setValue("application/json", forHTTPHeaderField: "Content-Type")
        return try await call(r) { [r] in try await $0.data(for: r) }
    }

    func put(_ path: String, file: URL) async throws {
        let r = request("PUT", path)
        try await call(r) { try await $0.upload(for: r, fromFile: file) }
    }

    public func data(_ path: String) async throws -> Data {
        let r = request("GET", path)
        return try await call(r) { try await $0.data(for: r) }.0
    }

    /// Brings a large file without holding it in memory.
    func download(_ path: String, to place: URL) async throws {
        #if os(Linux)
        try await data(path).write(to: place, options: .atomic)
        #else
        let r = request("GET", path)
        try await call(r) { session in
            let (file, answer) = try await session.download(for: r)
            defer { try? FileManager.default.removeItem(at: file) }
            guard (answer as? HTTPURLResponse)?.statusCode == 200 else {
                return ((try? Data(contentsOf: file)) ?? Data(), answer)
            }
            try? FileManager.default.removeItem(at: place)
            try FileManager.default.moveItem(at: file, to: place)
            return (Data(), answer)
        }
        #endif
    }

    // MARK: What there is to ask

    public func status() async throws -> Status { try await get("/status") }

    /// Signs in and returns the API for whoever is signed in.
    public func signIn(email: String, password: String) async throws -> (API, Person) {
        try await enter("/signin", ["email": email, "password": password])
    }
    public func setUp(code: String, name: String, email: String, password: String) async throws -> (API, Person) {
        try await enter("/setup", ["code": code, "name": name, "email": email, "password": password])
    }
    public func demo() async throws -> (API, Person) { try await enter("/demo", [:]) }

    private func enter(_ path: String, _ body: [String: String]) async throws -> (API, Person) {
        let (data, answer) = try await post(path, body)
        struct Said: Codable { var me: Person }
        guard let set = answer.value(forHTTPHeaderField: "Set-Cookie"), let cookie = set.split(separator: ";").first,
            let said = try? JSONDecoder().decode(Said.self, from: data)
        else { throw Refusal("offline") }
        return (API(origin: origin, cookie: String(cookie), agent: agent), said.me)
    }

    public func signOut() async throws { try await post("/signout", [String: String]()) }

    /// Makes the key with which the share menu and the widgets add things (internal/server/phone.go).
    public func phoneKey() async throws -> String {
        struct Said: Codable { var key: String }
        let (data, _) = try await post("/phone/key", [String: String]())
        guard let said = try? JSONDecoder().decode(Said.self, from: data) else { throw Refusal("offline") }
        return said.key
    }

    /// What a page says of itself: its name, and the address of its picture.
    public struct About: Codable, Sendable { public var title: String, picture: String }
    /// The server asks the page; the phone never does.
    public func page(_ url: String) async throws -> About {
        let (data, _) = try await post("/fetch-page", ["url": url])
        guard let said = try? JSONDecoder().decode(About.self, from: data) else { throw Refusal("offline") }
        return said
    }
    /// A picture of the web, brought by the server.
    public func picture(at url: String) async throws -> Data { try await post("/fetch-picture", ["url": url]).0 }

    func changes(after: Int64, last: String) async throws -> Page {
        try await get("/changes?after=\(after)" + (last.isEmpty ? "" : "&last=\(last)"))
    }
    func send(_ changes: [Change]) async throws { try await post("/changes", ["changes": changes]) }

    struct Here: Codable {
        var me: String
        var wall: String
        var view: [Double]?
    }
    func here(_ here: Here) async throws { try await post("/here", here) }

    /// The news, for as long as the server tells them.
    func news(me: String, name: String) -> AsyncStream<News> { NewsVisit.stream(self, me: me, name: name) }
}

enum News: Sendable {
    /// The server listens: what happened before is to be asked for.
    case opened
    case changed
    case people([Onlooker])
}

/// One long answer of the server, read as it comes.
private final class NewsVisit: Visits, URLSessionDataDelegate, @unchecked Sendable {
    private let tell: AsyncStream<News>.Continuation
    private var rest = Data()
    private var event = ""

    private init(_ tell: AsyncStream<News>.Continuation) { self.tell = tell }

    static func stream(_ api: API, me: String, name: String) -> AsyncStream<News> {
        AsyncStream { tell in
            var c = URLComponents()
            c.queryItems = [URLQueryItem(name: "me", value: me), URLQueryItem(name: "name", value: name)]
            let r = api.request("GET", "/news?\(c.percentEncodedQuery ?? "")")
            // The server says something every 25 seconds.
            let session = URLSession(configuration: API.settings(wait: 60), delegate: NewsVisit(tell), delegateQueue: nil)
            let task = session.dataTask(with: r)
            tell.onTermination = { _ in
                task.cancel()
                session.finishTasksAndInvalidate()
            }
            task.resume()
        }
    }

    func urlSession(
        _ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse,
        completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
    ) {
        let ok = (response as? HTTPURLResponse)?.statusCode == 200 && response.mimeType == "text/event-stream"
        if ok { tell.yield(.opened) }
        completionHandler(ok ? .allow : .cancel)
    }

    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
        rest.append(data)
        while let end = rest.firstIndex(of: UInt8(ascii: "\n")) {
            let line = String(decoding: rest[rest.startIndex..<end], as: UTF8.self)
            rest = Data(rest[rest.index(after: end)...])
            if line.isEmpty { event = "" }
            if line.hasPrefix("event: ") { event = String(line.dropFirst(7)) }
            guard line.hasPrefix("data: ") else { continue }
            if event == "people" {
                if let all = try? JSONDecoder().decode([Onlooker].self, from: Data(line.utf8.dropFirst(6))) { tell.yield(.people(all)) }
            } else {
                tell.yield(.changed)
            }
        }
    }

    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) { tell.finish() }
}
