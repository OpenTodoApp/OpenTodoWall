import CoreGraphics
import ImageIO
import Observation
import UIKit
import WallCore

/// The pictures as the board draws them: asked for from any thread, and brought when they are not here yet.
final class Pictures: @unchecked Sendable {
    private let files: FileStore
    private let cache = NSCache<NSString, CGImage>()
    private let lock = NSLock()
    private var asked = Set<String>()
    private let queue = DispatchQueue(label: "pictures", qos: .userInitiated, attributes: .concurrent)
    private let few = DispatchSemaphore(value: 4)
    /// Told on the main queue when a picture asked for has come, some at a time.
    @MainActor var onLoad: [ObjectIdentifier: () -> Void] = [:]
    @MainActor private var telling = false
    /// Goes up with them, for the screens that draw walls.
    @MainActor let come = Come()
    @MainActor @Observable final class Come {
        fileprivate(set) var times = 0
        nonisolated init() {}
    }

    init(_ files: FileStore) {
        self.files = files
        cache.totalCostLimit = 220 << 20
    }

    private enum Level: Int { case tiny = 96, small = 640, large = 2048 }

    /// The best picture there is for one shown this many pixels wide, asking for a better one when it is not enough.
    func image(_ hash: String, wide: Double) -> CGImage? {
        let want: Level = wide < 130 ? .tiny : wide < 900 ? .small : .large
        if let found = cache.object(forKey: key(hash, want)) { return found }
        ask(hash, want)
        for level in [Level.small, .tiny, .large] { if let found = cache.object(forKey: key(hash, level)) { return found } }
        return nil
    }

    private func key(_ hash: String, _ level: Level) -> NSString { "\(level.rawValue) \(hash)" as NSString }

    private func ask(_ hash: String, _ level: Level) {
        let key = self.key(hash, level) as String
        lock.lock()
        let isNew = asked.insert(key).inserted
        lock.unlock()
        guard isNew else { return }
        Task.detached(priority: .userInitiated) { [self] in
            let url = try? await (level == .large ? files.whole(hash, isPicture: true) : files.small(hash))
            guard let url else {
                // Not here, and no network: asked for again in a while.
                try? await Task.sleep(nanoseconds: 10_000_000_000)
                return forget(key)
            }
            queue.async { [self] in
                few.wait()
                defer { few.signal() }
                if let source = CGImageSourceCreateWithURL(url as CFURL, nil), let image = PictureFile.reduced(source, to: level.rawValue) {
                    cache.setObject(image, forKey: key as NSString, cost: image.bytesPerRow * image.height)
                }
                forget(key)
                DispatchQueue.main.async { self.tell() }
            }
        }
    }

    private func forget(_ key: String) {
        lock.lock()
        asked.remove(key)
        lock.unlock()
    }

    @MainActor private func tell() {
        guard !telling else { return }
        telling = true
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.05) { [self] in
            telling = false
            come.times += 1
            for told in onLoad.values { told() }
        }
    }

    /// Takes a picture in, as a card of it. `name` is its file's.
    func add(_ p: PictureFile, wide: Double = 300, name: String = "") async throws -> [String: Value] {
        let hash = try await files.add(picture: p.data, small: p.small)
        let w = min(wide, p.width)
        var more: [String: Value] = [:]
        if let whole = p.original {
            more = ["original": .string(try await files.add(file: whole)), "size": .string(Outbox.size(whole, name))]
            try? FileManager.default.removeItem(at: whole)
        }
        return [
            "type": .string("image"), "picture": .string(hash), "colors": .strings(p.colors), "w": .number(w.rounded()),
            "h": .number(max(1, (p.height * w / p.width).rounded())),
        ].merging(more) { _, new in new }
    }

    /// Takes any other file in, with a picture of it when it is a film.
    func add(file: URL, name: String) async throws -> [String: Value] {
        let hash = try await files.add(file: file)
        var card: [String: Value] = [
            "type": .string("file"), "file": .string(hash), "size": .string(Outbox.size(file, name)),
            "text": .string(String(name.prefix(500))), "w": .number(300),
        ]
        if let still = await Still.of(file), let p = try? PictureFile(still) {
            card.merge(try await add(p, wide: 420)) { old, _ in old }
            let w = min(420, p.width)
            (card["w"], card["h"]) = (.number(w.rounded()), .number((p.height * w / p.width).rounded()))
        }
        return card
    }
}
