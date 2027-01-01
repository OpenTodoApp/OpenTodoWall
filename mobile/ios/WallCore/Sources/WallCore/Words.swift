import Foundation

// The words of a card, broken into lines here rather than by the system: so a card is as tall on every device, and its height
// is known without drawing it. The rules are those of web/src/board/text.ts, and mobile/contract/wall.json holds both to them.

public enum Style: String, Sendable { case text, heading, item, todo, done, small }

public struct TextLine: Equatable, Sendable {
    public var text: String
    /// The same words, in parts that look the same.
    public var runs: [Run]
    public var style: Style
    /// The first line of what the person wrote as one, where a bullet or a box goes; `source` is that line's number.
    public var first: Bool
    public var source: Int
    /// From the top of the text to the top of this line.
    public var y: Double
    public var height: Double
}

public struct Look: Hashable, Sendable {
    public var size: Double
    public var weight: Double
    public var height: Double
    public var indent = 0.0
    /// Room above, but not at the top.
    public var above = 0.0
    public var spacing = 0.0

    public init(size: Double, weight: Double, height: Double, indent: Double = 0, above: Double = 0, spacing: Double = 0) {
        (self.size, self.weight, self.height, self.indent, self.above, self.spacing) = (size, weight, height, indent, above, spacing)
    }

    /// The same look for words in bold.
    public var bold: Look {
        var b = self
        b.weight = weight < 600 ? 680 : min(900, weight + 170)
        return b
    }
}

public enum Looks {
    static let text = Look(size: 15, weight: 400, height: 22)
    /// `size` is that of a card, or "caption" for the words under a picture.
    public static func of(_ style: Style, size: String = "") -> Look {
        let big = size == "big"
        switch style {
        case .text:
            return big ? Look(size: 20, weight: 400, height: 30, above: 4) : size == "caption" ? Look(size: 13, weight: 400, height: 19) : text
        case .heading:
            return big
                ? Look(size: 72, weight: 720, height: 72, above: 12, spacing: -3.4)
                : Look(size: 19, weight: 650, height: 25, above: 6, spacing: -0.3)
        case .item: return Look(size: 15, weight: 400, height: 22, indent: 18)
        case .todo, .done: return Look(size: 15, weight: 400, height: 24, indent: 28, above: 2)
        case .small: return Look(size: 13, weight: 400, height: 20, indent: 28)
        }
    }
}

/// How wide some words are, without their spacing. The app sets it once, with its typeface.
public enum Measure {
    nonisolated(unsafe) public static var width: @Sendable (String, Look) -> Double = { s, l in
        Double(s.unicodeScalars.count) * l.size * 0.5
    }

    private static let lock = NSLock()
    nonisolated(unsafe) private static var known: [Look: [String: Double]] = [:]
    static func of(_ s: String, _ look: Look) -> Double {
        let letters = Double(s.utf16.count)
        lock.lock()
        defer { lock.unlock() }
        if let w = known[look]?[s] { return w + look.spacing * letters }
        let w = width(s, look)
        if (known[look]?.count ?? 0) > 20_000 { known[look] = [:] }
        known[look, default: [:]][s] = w
        return w + look.spacing * letters
    }
}

/// Before a line the app adds to what was written, such as the day of a task. Nobody types it.
let small = "\u{1f}"

let space: Set<Unicode.Scalar> = {
    var all: Set<Unicode.Scalar> = ["\t", "\n", "\u{b}", "\u{c}", "\r", " ", "\u{a0}", "\u{1680}", "\u{2028}", "\u{2029}", "\u{202f}", "\u{205f}", "\u{3000}", "\u{feff}"]
    for v in 0x2000...0x200a { all.insert(Unicode.Scalar(v)!) }
    return all
}()

/// The scripts that break between any two characters.
private func isAlone(_ c: Unicode.Scalar) -> Bool {
    switch c.value {
    case 0x3040...0x30ff, 0x3400...0x9fff, 0xac00...0xd7af, 0xff00...0xffef: return true
    default: return false
    }
}

/// Words, spaces, and single characters of the scripts above.
private func pieces(_ s: [Unicode.Scalar]) -> [Range<Int>] {
    var all: [Range<Int>] = []
    var i = 0
    while i < s.count {
        let start = i
        let blank = space.contains(s[i])
        let alone = !blank && isAlone(s[i])
        i += 1
        if !alone {
            while i < s.count, space.contains(s[i]) == blank, blank || !isAlone(s[i]) { i += 1 }
        }
        all.append(start..<i)
    }
    return all
}

func trimEnd(_ s: String) -> String {
    var u = Substring(s).unicodeScalars
    while let last = u.last, space.contains(last) { u.removeLast() }
    return String(u)
}
func trim(_ s: String) -> String { String(Substring(trimEnd(s)).unicodeScalars.drop { space.contains($0) }) }

/// The mark a line begins with: "# ", "- ", "* ", "[ ] " or "[x] ".
public func markOf(_ line: String) -> String? {
    for mark in ["# ", "- ", "* ", "[ ] ", "[x] ", "[X] "] where line.utf8.starts(with: mark.utf8) { return mark }
    return nil
}

public func styleOf(_ line: String) -> (style: Style, words: String) {
    if line.utf8.starts(with: small.utf8) { return (.small, String(line.unicodeScalars.dropFirst())) }
    guard let mark = markOf(line) else { return (.text, line) }
    let rest = String(Substring(line).unicodeScalars.dropFirst(mark.unicodeScalars.count))
    switch mark {
    case "# ": return (.heading, rest)
    case "[ ] ": return (.todo, rest)
    case "- ", "* ": return (.item, rest)
    default: return (.done, rest)
    }
}

/// The lines of what was written. By its scalars, as "\r\n" is one character in Swift.
func written(_ text: String) -> [String] {
    Substring(text).unicodeScalars.split(separator: "\n", omittingEmptySubsequences: false).map { String($0) }
}

func breakLines(_ text: String, _ width: Double, _ looks: (Style) -> Look) -> [TextLine] {
    var lines: [TextLine] = []
    var y = 0.0
    for (source, line) in written(text).enumerated() {
        let (style, words) = styleOf(line)
        let look = looks(style)
        let room = max(20, width - look.indent)
        let runs = style == .small ? [Run(words)] : runsOf(words)
        let parts = runs.map { Array($0.text.unicodeScalars) }
        let all = Array(parts.joined())
        let isPlain = runs.count == 1 && !runs[0].bold
        func part(_ r: ArraySlice<Unicode.Scalar>) -> String {
            var s = String.UnicodeScalarView()
            s.append(contentsOf: r)
            return String(s)
        }
        /// The runs from one letter to another.
        func cut(_ a: Int, _ b: Int) -> [Run] {
            if isPlain, a == 0, b == all.count { return runs }
            var at = 0
            var some: [Run] = []
            for (run, letters) in zip(runs, parts) {
                let (from, to) = (max(0, a - at), min(letters.count, b - at))
                at += letters.count
                guard from < to else { continue }
                var run = run
                run.text = part(letters[from..<to])
                some.append(run)
            }
            return some
        }
        func wide(_ a: Int, _ b: Int) -> Double {
            isPlain ? Measure.of(part(all[a..<b]), look) : cut(a, b).reduce(0) { $0 + Measure.of($1.text, $1.bold ? look.bold : look) }
        }
        var first = true
        // The line so far: its letters, and how wide they are.
        var (from, to, used) = (0, 0, 0.0)
        if !lines.isEmpty { y += look.above }
        func end() {
            var last = to
            while last > from, space.contains(all[last - 1]) { last -= 1 }
            lines.append(TextLine(
                text: part(all[from..<last]), runs: cut(from, last), style: style, first: first, source: source, y: y, height: look.height))
            y += look.height
            first = false
            from = to
            used = 0
        }
        for piece in pieces(all) {
            var at = piece.lowerBound
            let till = piece.upperBound
            let blank = space.contains(all[at])
            if blank, from == to, !first { // a line does not start with the space it was broken at
                (from, to) = (till, till)
                continue
            }
            var w = wide(at, till)
            if !blank, used + w > room, to > from { end() }
            // A word longer than a line breaks where the line ends.
            while !blank, w > room {
                var next = at + 1
                while next < till, wide(at, next + 1) <= room { next += 1 }
                if next >= till { break }
                to = next
                end()
                at = to
                w = wide(at, till)
            }
            to = till
            used += w
        }
        if to > from || first { end() }
    }
    return lines
}

/// Answers remembered, for what is asked again each time a wall is drawn. Asked from the screen and from the drawing thread.
final class Memory<Key: Hashable, Answer>: @unchecked Sendable {
    private let lock = NSLock()
    private var known: [Key: Answer] = [:]
    private let most: Int
    init(most: Int) { self.most = most }

    func of(_ key: Key, _ make: () -> Answer) -> Answer {
        lock.lock()
        let found = known[key]
        lock.unlock()
        if let found { return found }
        let made = make()
        lock.lock()
        if known.count > most { known = [:] }
        known[key] = made
        lock.unlock()
        return made
    }
}

private struct Asked: Hashable {
    var text: String
    var width: Double
    var size: String
}
private let laid = Memory<Asked, [TextLine]>(most: 5000)

/// The lines of a text in a width, remembered.
public func linesOf(_ text: String, _ width: Double, size: String = "") -> [TextLine] {
    laid.of(Asked(text: text, width: width, size: size)) { breakLines(text, width) { Looks.of($0, size: size) } }
}

func heightOf(_ lines: [TextLine]) -> Double { lines.last.map { $0.y + $0.height } ?? 0 }

/// The text with the box of one of its lines ticked, or cleared.
public func toggleLine(_ text: String, _ source: Int) -> String {
    written(text).enumerated().map { i, line in
        guard i == source, let mark = markOf(line), mark.hasPrefix("[") else { return line }
        return (mark == "[ ] " ? "[x] " : "[ ] ") + styleOf(line).words
    }.joined(separator: "\n")
}

/// The boxes of a note as tasks, and what the note says without them.
public func tasksIn(_ text: String) -> (tasks: [(text: String, done: Bool)], rest: String) {
    var tasks: [(String, Bool)] = []
    let rest = written(text).filter { line in
        let (style, words) = styleOf(line)
        guard style == .todo || style == .done else { return true }
        let said = trim(words)
        if !said.isEmpty { tasks.append((said, style == .done)) }
        return false
    }
    return (tasks, trim(rest.joined(separator: "\n")))
}

/// What Enter writes in a list: the next bullet or box, or the end of the list when the line has nothing in it. Places are
/// counted as UTF-16, as text fields do.
public func nextLine(_ text: String, _ at: Int) -> (text: String, at: Int) {
    let u = text as NSString
    let start = u.range(of: "\n", options: .backwards, range: NSRange(location: 0, length: at)).location
    let from = start == NSNotFound ? 0 : start + 1
    let line = u.substring(with: NSRange(location: from, length: at - from))
    let (before, after) = (u.substring(to: at), u.substring(from: at))
    guard let mark = markOf(line), mark != "# " else { return (before + "\n" + after, at + 1) }
    if line == mark { return (u.substring(to: from) + after, from) }
    let next = mark.hasPrefix("[") ? "[ ] " : mark
    return (before + "\n" + next + after, at + 1 + next.utf16.count)
}
