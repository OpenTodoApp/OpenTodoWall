import Foundation

// The marks in the words of a card: **bold**, *italic*, ~~struck~~ and [a name](its address), and the addresses themselves
// (web/src/board/inline.ts). By UTF-16, as the web app and the text fields count.

/// Words that look the same.
public struct Run: Hashable, Sendable {
    public var text = ""
    public var bold = false
    public var italic = false
    public var strike = false
    public var url: String?

    public init(_ text: String = "", bold: Bool = false, italic: Bool = false, strike: Bool = false, url: String? = nil) {
        (self.text, self.bold, self.italic, self.strike, self.url) = (text, bold, italic, strike, url)
    }
    func looks(as o: Run) -> Bool { bold == o.bold && italic == o.italic && strike == o.strike && url == o.url }
    var isPlain: Bool { !bold && !italic && !strike && (url == nil || url == text) }
}

public enum Mark {
    public static let bold = "**", italic = "*", strike = "~~"
    /// Longer lines are shown as they are: looking for marks in them would take too long.
    static let longest = 5000
}

private typealias Units = [UInt16]
private func u(_ c: Unicode.Scalar) -> UInt16 { UInt16(c.value) }
private func isOneOf(_ c: UInt16, _ set: StaticString) -> Bool {
    set.withUTF8Buffer { $0.contains { UInt16($0) == c } }
}
private func isSpace(_ c: UInt16) -> Bool { Unicode.Scalar(c).map { space.contains($0) } ?? false }
private func isLetter(_ c: UInt16) -> Bool {
    guard let c = Unicode.Scalar(c) else { return false }
    if c.isASCII { return ("a"..."z").contains(c) || ("A"..."Z").contains(c) || ("0"..."9").contains(c) }
    switch c.properties.generalCategory {
    case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter, .decimalNumber, .letterNumber, .otherNumber:
        return true
    default: return false
    }
}
private func has(_ s: Units, _ i: Int, _ words: StaticString) -> Bool {
    words.withUTF8Buffer { w in
        i >= 0 && i + w.count <= s.count && !w.indices.contains { s[i + $0] != UInt16(w[$0]) }
    }
}
private func said(_ s: ArraySlice<UInt16>) -> String { String(decoding: s, as: UTF16.self) }

private let escaped: StaticString = "\\*_~[]"

/// Where the mark opened at `i` ends. A mark that stands in a word, or before a space, is a letter.
private func end(_ s: Units, _ mark: Units, _ i: Int) -> Int? {
    let n = mark.count
    let from = i + n
    let tight = !(n == 2 && mark[0] != u("_"))
    if from >= s.count || isSpace(s[from]) || (tight && i > 0 && isLetter(s[i - 1])) { return nil }
    var j = from + 1
    while j + n <= s.count {
        guard s[j] == mark[0], n == 1 || s[j + 1] == mark[1] else {
            j += 1
            continue
        }
        if n == 1, j + 1 < s.count, s[j + 1] == mark[0] { // two of them are another mark
            j += 2
            continue
        }
        if n == 2, j + 2 < s.count, s[j + 2] == mark[0] { j += 1 } // the last two of three
        if isSpace(s[j - 1]) || s[j - 1] == u("\\") || (tight && j + n < s.count && isLetter(s[j + n])) {
            j += 1
            continue
        }
        return j
    }
    return nil
}

/// A name and its address, at `i`: the parts of the line they are, and where it goes on.
private func named(_ s: Units, _ i: Int) -> (name: Range<Int>, url: Range<Int>, next: Int)? {
    var j = i + 1
    while j < s.count, s[j] != u("]") { j += s[j] == u("\\") ? 2 : 1 }
    guard j > i + 1, j + 1 < s.count, s[j + 1] == u("(") else { return nil }
    let from = j + 2
    let web = has(s, from, "https://") ? 8 : has(s, from, "http://") ? 7 : 0
    var k = from + (web > 0 ? web : 7)
    guard web > 0 || has(s, from, "mailto:") else { return nil }
    let least = k
    while k < s.count, !isSpace(s[k]), s[k] != u(")") {
        if s[k] == u("(") {
            guard web > 0, let close = s[(k + 1)...].firstIndex(where: { isSpace($0) || $0 == u("(") || $0 == u(")") }), s[close] == u(")") else { return nil }
            k = close
        }
        k += 1
    }
    guard k > least, k < s.count, s[k] == u(")") else { return nil }
    return (i + 1..<j, from..<k, k + 1)
}

/// Where the address written at `i` ends.
private func address(_ s: Units, _ i: Int) -> Int? {
    let from = i + (has(s, i, "https://") ? 8 : has(s, i, "http://") ? 7 : 0)
    guard from > i else { return nil }
    var j = from
    while j < s.count, !isSpace(s[j]), !isOneOf(s[j], "<>\"") { j += 1 }
    while j > from, isOneOf(s[j - 1], ".,;:!?)]'*_~") { j -= 1 }
    return j > from ? j : nil
}

/// The words of a line, in runs that look the same.
public func runsOf(_ line: String) -> [Run] {
    if line.isEmpty { return [] }
    let all = Units(line.utf16)
    let any = all.contains { isOneOf($0, "*_~[\\") } || all.indices.contains { all[$0] == u(":") && (has(all, $0 - 4, "http") || has(all, $0 - 5, "https")) }
    if all.count > Mark.longest || !any { return [Run(line)] }
    var runs: [(look: Run, words: Units)] = []
    func add(_ words: ArraySlice<UInt16>, _ look: Run) {
        if let last = runs.last, last.look.looks(as: look) { runs[runs.count - 1].words += words }
        else if !words.isEmpty { runs.append((look, Units(words))) }
    }
    func read(_ s: Units, _ look: Run) {
        var i = 0
        while i < s.count {
            if s[i] == u("\\"), i + 1 < s.count, isOneOf(s[i + 1], escaped) {
                add(s[i + 1...i + 1], look)
                i += 2
            } else if s[i] == u("["), look.url == nil, let (name, url, next) = named(s, i) {
                var look = look
                look.url = said(s[url])
                read(Units(s[name]), look)
                i = next
            } else if s[i] == u("h"), look.url == nil, i == 0 || !isLetter(s[i - 1]), let to = address(s, i) {
                var look = look
                look.url = said(s[i..<to])
                add(s[i..<to], look)
                i = to
            } else if isOneOf(s[i], "*_~"), !(s[i] == u("~") && !has(s, i, "~~")) {
                let mark = i + 1 < s.count && s[i + 1] == s[i] ? [s[i], s[i]] : [s[i]]
                if let to = end(s, mark, i) {
                    var look = look
                    if s[i] == u("~") { look.strike = true } else if mark.count == 2 { look.bold = true } else { look.italic = true }
                    read(Units(s[(i + mark.count)..<to]), look)
                    i = to + mark.count
                } else {
                    add(mark[...], look)
                    i += mark.count
                }
            } else {
                add(s[i...i], look)
                i += 1
            }
        }
    }
    read(all, Run())
    return runs.map { r in
        var run = r.look
        run.text = said(r.words[...])
        return run
    }
}

/// The words without their marks.
public func bare(_ text: String) -> String {
    written(text).map { runsOf($0).map(\.text).joined() }.joined(separator: "\n")
}

/// Words of elsewhere, written so that nothing in them is taken for a mark.
public func literal(_ text: String) -> String {
    written(text).map { line in
        let s = Units(line.utf16)
        let isMarked = s.indices.dropLast().contains { s[$0] == u("\\") && isOneOf(s[$0 + 1], escaped) }
        guard isMarked || runsOf(line).contains(where: { !$0.isPlain }) else { return line }
        return said(s.flatMap { isOneOf($0, escaped) ? [u("\\"), $0] : [$0] }[...])
    }.joined(separator: "\n")
}

// MARK: Writing them

/// What a field says, and what of it is selected, counted as UTF-16.
public struct Selected: Equatable, Sendable {
    public var text: String
    public var from: Int
    public var to: Int
    public init(_ text: String, _ from: Int, _ to: Int) { (self.text, self.from, self.to) = (text, from, to) }

    private func part(_ a: Int, _ b: Int) -> String { said(Units(text.utf16)[a..<b]) }
    private func put(_ a: Int, _ b: Int, _ words: String, _ at: Int, _ length: Int) -> Selected {
        Selected(part(0, a) + words + part(b, text.utf16.count), at, at + length)
    }

    /// Whether a text starts with a mark: one star is not the half of two.
    private static func starts(_ s: some Collection<UInt16>, _ m: Units) -> Bool {
        let stars = s.prefix(4).prefix { $0 == u("*") }.count
        return m[0] == u("*") ? stars == m.count || stars == 3 : s.starts(with: m)
    }

    /// Puts a mark around what is selected, or around the word one is in, or takes it away.
    public func marked(_ mark: String) -> Selected {
        let s = Units(text.utf16)
        let m = Units(mark.utf16)
        let n = m.count
        var (from, to) = (from, to)
        func isWord(_ c: UInt16) -> Bool { !isSpace(c) && !isOneOf(c, "*_~") }
        if from == to {
            // At the end of marked words, it ends them.
            if Selected.starts(s[to...], m), from > 0, isWord(s[from - 1]) { return Selected(text, from + n, to + n) }
            while from > 0, isWord(s[from - 1]) { from -= 1 }
            while to < s.count, isWord(s[to]) { to += 1 }
        }
        while from < to, isSpace(s[from]) { from += 1 }
        while to > from, isSpace(s[to - 1]) { to -= 1 }
        let chosen = said(s[from..<to])
        if s[from..<to].contains(u("\n")) {
            let lines = written(chosen).map { l in
                let start = markOf(l) ?? ""
                return (start, trim(String(Substring(l).unicodeScalars.dropFirst(start.unicodeScalars.count))))
            }
            let all = !lines.contains { !$0.1.isEmpty && !($0.1.hasPrefix(mark) && $0.1.hasSuffix(mark) && $0.1.utf16.count > 2 * n) }
            let words = lines.map { start, l in
                start + (l.isEmpty ? "" : all ? String(l.dropFirst(n).dropLast(n)) : mark + l + mark)
            }.joined(separator: "\n")
            return put(from, to, words, from, words.utf16.count)
        }
        if Selected.starts(s[..<from].reversed(), m), Selected.starts(s[to...], m) { return put(from - n, to + n, chosen, from - n, to - from) }
        if to - from > 2 * n, Selected.starts(s[from..<to], m), Selected.starts(s[from..<to].reversed(), m) {
            return put(from, to, said(s[(from + n)..<(to - n)]), from, to - from - 2 * n)
        }
        let skip = from == 0 || s[from - 1] == u("\n") ? markOf(chosen)?.utf16.count ?? 0 : 0
        return put(from + skip, to, mark + said(s[(from + skip)..<to]) + mark, from + skip + n, to - from - skip)
    }

    /// Makes what is selected a link: to an address, or to one that is written next.
    public func linked(_ url: String = "") -> Selected {
        let chosen = part(from, to)
        let s = Units(chosen.utf16)
        let isAddress = url.isEmpty && (has(s, 0, "https://") && s.count > 8 || has(s, 0, "http://") && s.count > 7) && !s.contains(where: isSpace)
        let words = isAddress ? "[](\(chosen))" : "[\(chosen)](\(url))"
        let at = from + (isAddress || chosen.isEmpty ? 1 : url.isEmpty ? words.utf16.count - 1 : words.utf16.count)
        return put(from, to, words, at, 0)
    }

    /// Gives the lines selected a mark at their start, or takes it away: a headline, a bullet, a box.
    public func begun(_ mark: String) -> Selected {
        let s = Units(text.utf16)
        let a = (s[..<from].lastIndex(of: u("\n")) ?? -1) + 1
        let b = s[to...].firstIndex(of: u("\n")) ?? s.count
        let lines = written(said(s[a..<b]))
        func has(_ l: String) -> Bool { mark == "[ ] " ? markOf(l)?.hasPrefix("[") == true : l.hasPrefix(mark) }
        let off = lines.allSatisfy(has)
        let words = lines.map { l in
            let was = markOf(l) ?? ""
            return (off ? "" : has(l) ? was : mark) + String(Substring(l).unicodeScalars.dropFirst(was.unicodeScalars.count))
        }.joined(separator: "\n")
        let more = words.utf16.count - (b - a)
        let at = max(a, from + (lines.count == 1 ? more : 0))
        return Selected(said(s[..<a]) + words + said(s[b...]), lines.count == 1 ? at : a, max(at, to + more))
    }
}
