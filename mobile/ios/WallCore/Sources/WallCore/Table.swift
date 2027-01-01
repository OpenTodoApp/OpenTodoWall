import Foundation

/// A table is text: a row on each line, its cells set apart by tabs, the first row their names (web/src/board/table.ts).
public enum TableText {
    public typealias Rows = [[String]]
    public static let rows = 200
    public static let columns = 30
    public static let cell = (x: 12.0, y: 8.0)
    public static func look(row: Int) -> Look {
        var look = Looks.text
        if row == 0 { look.weight = 650 }
        return look
    }

    private static func clean(_ cell: String) -> String {
        trim(cell).replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
    }

    /// The cells of a card, every row as long as the longest.
    public static func rowsOf(_ text: String) -> Rows {
        even(written(text).map { Substring($0).unicodeScalars.split(separator: "\t", omittingEmptySubsequences: false).map { String($0) } })
    }

    private static func even(_ rows: Rows) -> Rows {
        let wide = rows.map(\.count).max() ?? 0
        return rows.map { $0 + Array(repeating: "", count: wide - $0.count) }
    }

    /// Rows as a card keeps them, without the rows and columns nobody wrote in.
    public static func textOf(_ all: Rows) -> String {
        let full = all.map { $0.map(clean) }.filter { $0.contains { !$0.isEmpty } }
        let used = (full.first ?? []).indices.map { i in full.contains { !$0[i].isEmpty } }
        return full.prefix(rows).map { r in
            r.indices.filter { used[$0] }.prefix(columns).map { r[$0] }.joined(separator: "\t")
        }.joined(separator: "\n")
    }

    public struct Column: Equatable, Sendable {
        /// From the left edge of the card.
        public var x: Double
        public var w: Double
        public var number: Bool
    }
    public struct Row: Equatable, Sendable {
        public var y: Double
        public var h: Double
        public var cells: [[String]]
    }
    public struct Laid: Sendable {
        public var columns: [Column]
        public var rows: [Row]
        public var height: Double
    }

    private static let number = try! NSRegularExpression(
        pattern: "^[-+(]?\\s?[€$£¥]?\\s?[0-9][0-9.,'\\s]*\\s?([€$£¥%]|[A-Z]{3})?\\)?$")
    private static func isNumber(_ s: String) -> Bool {
        number.firstMatch(in: s, range: NSRange(location: 0, length: s.utf16.count)) != nil
    }

    private struct Asked: Hashable { var text: String, width: Double }
    private static let known = Memory<Asked, Laid>(most: 500)

    /// Where every cell and line of a table is, in a width.
    public static func layOut(_ text: String, _ width: Double) -> Laid { known.of(Asked(text: text, width: width)) { made(text, width) } }

    private static func made(_ text: String, _ width: Double) -> Laid {
        let rows = rowsOf(text)
        // A column takes the room its words want, and all of them share what there is.
        let wants = rows[0].indices.map { i in
            2 * cell.x + rows.enumerated().reduce(36) { max($0, min(280, Measure.of($1.element[i], look(row: $1.offset)))) }
        }
        let all = wants.reduce(0, +)
        var x = 0.0
        let columns = wants.enumerated().map { i, want in
            let body = rows.dropFirst().map { $0[i] }.filter { !$0.isEmpty }
            let column = Column(x: x, w: want * width / all, number: !body.isEmpty && body.allSatisfy(isNumber))
            x += column.w
            return column
        }
        var y = 0.0
        let laid = rows.enumerated().map { n, r in
            let look = look(row: n)
            let cells = r.enumerated().map { i, s in
                breakLines(small + s, columns[i].w - 2 * cell.x) { _ in look }.map(\.text)
            }
            let row = Row(y: y, h: Double(cells.map(\.count).max() ?? 1) * look.height + 2 * cell.y, cells: cells)
            y += row.h
            return row
        }
        return Laid(columns: columns, rows: laid, height: y)
    }

    /// The width a table looks best in.
    public static func naturalWidth(_ text: String) -> Double {
        let rows = rowsOf(text)
        let wants = rows[0].indices.map { i in
            rows.enumerated().reduce(60) { max($0, min(280, Measure.of($1.element[i], look(row: $1.offset))) + 2 * cell.x + 8) }
        }
        return rounded(max(200, min(900, wants.reduce(0, +))))
    }

    private static func cells(_ text: String, _ sign: Unicode.Scalar) -> Rows {
        var rows: Rows = [[]]
        var cell = String.UnicodeScalarView()
        var quoted = false
        let all = Array(text.unicodeScalars)
        var i = 0
        func end() {
            if cell.last == "\r" { cell.removeLast() }
            rows[rows.count - 1].append(String(cell))
            cell = String.UnicodeScalarView()
        }
        while i < all.count {
            let c = all[i]
            if quoted {
                if c != "\"" { cell.append(c) }
                else if i + 1 < all.count, all[i + 1] == "\"" { cell.append(c); i += 1 }
                else { quoted = false }
            } else if c == "\"", cell.isEmpty { quoted = true }
            else if c == sign || c == "\n" {
                end()
                if c == "\n" { rows.append([]) }
            } else { cell.append(c) }
            i += 1
        }
        end()
        return rows
    }

    private static func fits(_ rows: Rows) -> Bool { rows.count <= TableText.rows + 1 && (rows.first?.count ?? 0) <= columns }

    private static let rule = try! NSRegularExpression(pattern: "^\\s*\\|?\\s*:?-{2,}:?\\s*(\\|\\s*:?-{2,}:?\\s*)*\\|?\\s*$")

    /// What was pasted as a table: from a spreadsheet, or written in Markdown.
    public static func pasted(_ text: String) -> String? {
        let lines = written(trim(text.replacingOccurrences(of: "\r\n", with: "\n")))
        if lines.count > 1, lines.allSatisfy({ $0.contains("|") }),
            rule.firstMatch(in: lines[1], range: NSRange(location: 0, length: lines[1].utf16.count)) != nil {
            let rows = ([lines[0]] + lines.dropFirst(2)).map { line in
                var s = Substring(trim(line)).replacingOccurrences(of: "\\|", with: "\u{0}")
                if s.hasPrefix("|") { s.removeFirst() }
                if s.hasSuffix("|") { s.removeLast() }
                return s.components(separatedBy: "|").map {
                    $0.replacingOccurrences(of: "\u{0}", with: "|").replacingOccurrences(of: "<br\\s*/?>", with: " ", options: .regularExpression)
                }
            }
            return fits(rows) ? textOf(even(rows)) : nil
        }
        guard text.contains("\t") else { return nil }
        let rows = cells(text.trimmingCharacters(in: CharacterSet(charactersIn: "\r\n")), "\t")
        // Rows of a spreadsheet are all as long. Code and words with a tab here and there are not, or have one thing in a row.
        guard fits(rows), rows.allSatisfy({ $0.count == rows[0].count }),
            rows.contains(where: { $0.filter { !trim($0).isEmpty }.count > 1 })
        else { return nil }
        return textOf(rows)
    }

    public static func markdown(_ text: String) -> String {
        let all = rowsOf(text)
        func row(_ r: [String]) -> String { "| " + r.map { $0.replacingOccurrences(of: "|", with: "\\|") }.joined(separator: " | ") + " |" }
        return ([row(all[0]), row(all[0].map { _ in "---" })] + all.dropFirst().map(row)).joined(separator: "\n")
    }
}

/// As JavaScript rounds: a half goes up, below zero too.
func rounded(_ v: Double) -> Double { (v + 0.5).rounded(.down) }
