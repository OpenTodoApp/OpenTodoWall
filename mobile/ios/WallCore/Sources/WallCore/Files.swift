import Foundation

/// What a file's card says about it: it keeps its bytes and its kind in `size`, as "2400000 pdf" (web/src/data/files.ts).
public struct About: Sendable {
    public enum Plays: Sendable { case video, audio, pdf, nothing }
    public var bytes: Double
    public var kind: String
    public var plays: Plays
    public var name: String

    /// The line above a file's name: "PDF, 2.4 MB".
    public var line: String {
        let (n, unit) = bytes < 1000 ? (bytes, "B") : bytes < 1e6 ? (bytes / 1e3, "KB") : (bytes / 1e6, "MB")
        let size = n < 10 && unit == "MB" ? String(format: "%.1f", n) : String(Int(rounded(n)))
        return (kind.isEmpty ? "" : kind.uppercased() + ", ") + "\(size) \(unit)"
    }
    /// Shown with the sign to play it.
    public var isFilm: Bool { plays == .video || plays == .audio }
}

extension Card {
    public var about: About {
        let parts = size.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
        let kind = parts.count > 1 ? parts[1] : ""
        let plays: About.Plays
        switch kind {
        case "pdf": plays = .pdf
        case "mp4", "m4v", "mov", "webm": plays = .video
        case "mp3", "m4a", "wav", "ogg", "oga", "opus": plays = .audio
        default: plays = .nothing
        }
        let name = text.isEmpty ? "file" : text
        return About(
            bytes: Double(parts.first ?? "") ?? 0, kind: kind, plays: plays,
            name: kind.isEmpty || name.lowercased().hasSuffix(".\(kind)") ? name : "\(name).\(kind)")
    }
}

/// What the server takes.
public enum Most {
    public static let picture = 40 << 20
    public static let file = 200 << 20
    public static let inDemo = 10 << 20
    /// The long side of a small picture.
    public static let small = 640.0
}
