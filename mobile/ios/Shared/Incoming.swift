import Foundation
import UniformTypeIdentifiers

/// What another app hands over: pictures and files are copied out of it at once, as they are gone a moment later.
enum Incoming {
    static let folder = FileManager.default.temporaryDirectory.appendingPathComponent("incoming")

    static func pieces(_ providers: [NSItemProvider], title: String? = nil) async -> [Outbox.Piece] {
        var pieces: [Outbox.Piece] = []
        for p in providers { if let piece = await piece(p, title) { pieces.append(piece) } }
        return pieces
    }

    private static func piece(_ p: NSItemProvider, _ title: String?) async -> Outbox.Piece? {
        func has(_ t: UTType) -> Bool { p.hasItemConformingToTypeIdentifier(t.identifier) }
        if has(.image), let url = await file(p, .image) { return .picture(url) }
        let isFile = has(.fileURL) || has(.movie) || has(.audio) || has(.pdf)
        if !isFile, has(.url), let url = await object(p, .url) as? URL, url.scheme?.hasPrefix("http") == true { return .link(url, title: title) }
        if !isFile, has(.plainText), let text = await object(p, .plainText) as? String { return .text(text) }
        for type in [UTType.movie, .audio, .pdf, .data, .item] where has(type) {
            guard let url = await file(p, type) else { continue }
            let name = p.suggestedName.map { ($0 as NSString).pathExtension.isEmpty ? "\($0).\(url.pathExtension)" : $0 }
            // A picture shared as a file is a picture all the same.
            if UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) == true { return .picture(url) }
            return .file(url, name: name ?? url.lastPathComponent)
        }
        return nil
    }

    private static func object(_ p: NSItemProvider, _ type: UTType) async -> Any? {
        await withCheckedContinuation { done in
            p.loadItem(forTypeIdentifier: type.identifier) { item, _ in
                if let data = item as? Data {
                    done.resume(returning: type == .url ? URL(dataRepresentation: data, relativeTo: nil) as Any? : String(data: data, encoding: .utf8))
                } else {
                    done.resume(returning: item)
                }
            }
        }
    }

    private static func file(_ p: NSItemProvider, _ type: UTType) async -> URL? {
        await withCheckedContinuation { done in
            p.loadFileRepresentation(forTypeIdentifier: type.identifier) { url, _ in done.resume(returning: url.flatMap(keep)) }
        }
    }

    /// A copy of a file that will not stay, under its own name.
    static func keep(_ url: URL) -> URL? {
        let place = folder.appendingPathComponent(UUID().uuidString)
        try? FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        let to = place.appendingPathComponent(url.lastPathComponent)
        do { try FileManager.default.copyItem(at: url, to: to) } catch { return nil }
        return to
    }
    static func clear() { try? FileManager.default.removeItem(at: folder) }
}
