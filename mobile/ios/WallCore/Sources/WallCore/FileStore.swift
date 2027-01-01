import Foundation

/// The pictures and files on this device: those made here, until the server has them and after, and those asked for.
public actor FileStore {
    private let folder: URL
    private let kept: Kept
    private var api: API?
    private var coming: [String: Task<URL, Error>] = [:]

    public init(_ folder: URL, kept: Kept) throws {
        (self.folder, self.kept) = (folder, kept)
        for name in ["small", "whole"] {
            try FileManager.default.createDirectory(at: folder.appendingPathComponent(name), withIntermediateDirectories: true)
        }
    }

    func use(_ api: API) { self.api = api }

    private nonisolated func place(_ hash: String, small: Bool) -> URL {
        folder.appendingPathComponent(small ? "small" : "whole").appendingPathComponent(hash)
    }

    /// Where a file is, if it is here.
    public nonisolated func here(_ hash: String, small: Bool) -> URL? {
        let url = place(hash, small: small)
        return FileManager.default.fileExists(atPath: url.path) ? url : nil
    }

    /// Takes a picture in, with its small version, and sends it when it can.
    public func add(picture: Data, small: Data) async throws -> String {
        let hash = Hash.of(picture)
        try picture.write(to: place(hash, small: false), options: .atomic)
        try small.write(to: place(hash, small: true), options: .atomic)
        try await kept.wait(Waiting(hash: hash, isPicture: true))
        return hash
    }

    /// Takes a copy of any other file in.
    public func add(file: URL) async throws -> String {
        let hash = try Hash.of(file: file)
        let to = place(hash, small: false)
        if !FileManager.default.fileExists(atPath: to.path) { try FileManager.default.copyItem(at: file, to: to) }
        try await kept.wait(Waiting(hash: hash, isPicture: false))
        return hash
    }

    /// A picture's small version, from here or from the server.
    public func small(_ hash: String) async throws -> URL {
        try await bring(hash, small: true) { api, to in try await api.data("/pictures/\(hash)?small").write(to: to, options: .atomic) }
    }

    /// A picture or a file whole.
    public func whole(_ hash: String, isPicture: Bool) async throws -> URL {
        try await bring(hash, small: false) { api, to in
            try await api.download(isPicture ? "/pictures/\(hash)" : "/files/\(hash)", to: to)
        }
    }

    private func bring(_ hash: String, small: Bool, _ get: @escaping @Sendable (API, URL) async throws -> Void) async throws -> URL {
        if let url = here(hash, small: small) { return url }
        let key = "\(small) \(hash)"
        if let other = coming[key] { return try await other.value }
        guard let api else { throw Refusal("offline") }
        let to = place(hash, small: small)
        let task = Task<URL, Error> {
            try await get(api, to)
            return to
        }
        coming[key] = task
        defer { coming[key] = nil }
        return try await task.value
    }

    /// Brings the small pictures of the walls here, for when there is no network.
    public func copy(_ hashes: Set<String>) async {
        for hash in hashes.sorted() where here(hash, small: true) == nil {
            if Task.isCancelled { return }
            do { _ = try await small(hash) } catch let e as Refusal where e.code == "offline" { return } catch {}
        }
    }

    /// Makes room: whole files not opened for the longest go first, never one that waits for the server.
    public func tidy(most: Int = 600 << 20) async {
        let waiting = Set(((try? await kept.waiting()) ?? []).map(\.hash))
        let keys: [URLResourceKey] = [.fileSizeKey, .contentModificationDateKey]
        let all = (try? FileManager.default.contentsOfDirectory(at: folder.appendingPathComponent("whole"), includingPropertiesForKeys: keys)) ?? []
        let files = all.compactMap { url -> (URL, Int, Date)? in
            guard !waiting.contains(url.lastPathComponent), let v = try? url.resourceValues(forKeys: Set(keys)) else { return nil }
            return (url, v.fileSize ?? 0, v.contentModificationDate ?? .distantPast)
        }.sorted { $0.2 > $1.2 }
        var room = most
        for (url, size, _) in files {
            room -= size
            if room < 0 { try? FileManager.default.removeItem(at: url) }
        }
    }
}
