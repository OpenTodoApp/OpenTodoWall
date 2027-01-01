import Foundation

/// Colours as people see them: OKLCH, for finding and ordering by colour (web/src/board/colour.ts).
public enum Colour {
    public static func rgb(_ hex: String) -> (r: Double, g: Double, b: Double) {
        let n = Int(hex.dropFirst(), radix: 16) ?? 0
        return (Double(n >> 16 & 255), Double(n >> 8 & 255), Double(n & 255))
    }

    static func lch(_ hex: String) -> (l: Double, c: Double, h: Double) {
        func line(_ v: Double) -> Double { v / 255 > 0.04045 ? pow((v / 255 + 0.055) / 1.055, 2.4) : v / 255 / 12.92 }
        let c = rgb(hex)
        let (r, g, b) = (line(c.r), line(c.g), line(c.b))
        let l = cbrt(0.4122 * r + 0.5363 * g + 0.0815 * b)
        let m = cbrt(0.2119 * r + 0.6807 * g + 0.1074 * b)
        let s = cbrt(0.0883 * r + 0.2817 * g + 0.63 * b)
        let x = 1.978 * l - 2.4286 * m + 0.4506 * s
        let y = 0.0259 * l + 0.7828 * m - 0.8087 * s
        return (
            0.2105 * l + 0.7936 * m - 0.0041 * s, hypot(x, y),
            (atan2(y, x) * 180 / .pi + 360).truncatingRemainder(dividingBy: 360)
        )
    }

    public static func isDark(_ hex: String) -> Bool {
        let c = rgb(hex)
        return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 < 140
    }

    /// Whether a picture or palette with these colours, the main one first, is of the colour looked for.
    public static func isNear(_ colors: [String], _ wanted: String) -> Bool {
        let a = lch(wanted)
        return colors.prefix(3).contains { color in
            let b = lch(color)
            let turn = abs((a.h - b.h + 540).truncatingRemainder(dividingBy: 360) - 180)
            return a.c < 0.035
                ? b.c < 0.045 && abs(a.l - b.l) < 0.15
                : turn < 26 && b.c > a.c * 0.45 && abs(a.l - b.l) < 0.2
        }
    }

    /// Where something belongs in a row of all colours: the hues from red on, then the greys, then what has none.
    static func hueOf(_ colors: [String]) -> Double {
        guard let first = colors.first else { return 999 }
        let c = lch(first)
        return c.c < 0.03 ? 400 + c.l : (c.h + 350).truncatingRemainder(dividingBy: 360)
    }

    /// The up to five colours that stand out in a picture, from its pixels (RGBA).
    public static func standOut(_ pixels: [UInt8]) -> [String] {
        typealias Bin = (n: Double, r: Double, g: Double, b: Double)
        var (bins, keys): ([Int: Bin], [Int]) = ([:], [])
        for i in stride(from: 0, to: pixels.count - 3, by: 4) where pixels[i + 3] >= 128 {
            let (r, g, b) = (Int(pixels[i]), Int(pixels[i + 1]), Int(pixels[i + 2]))
            let key = (r >> 5) << 6 | (g >> 5) << 3 | b >> 5
            if bins[key] == nil { keys.append(key) }
            let bin = bins[key] ?? (0, 0, 0, 0)
            bins[key] = (bin.n + 1, bin.r + Double(r), bin.g + Double(g), bin.b + Double(b))
        }
        func weigh(_ key: Int) -> Double {
            let c = bins[key]!
            return sqrt(c.n) * (0.25 + (max(c.r, c.g, c.b) - min(c.r, c.g, c.b)) / c.n / 255)
        }
        let order = keys.enumerated().sorted { (weigh($0.element), -$0.offset) > (weigh($1.element), -$1.offset) }
        var found: [[Double]] = []
        for (_, key) in order {
            let b = bins[key]!
            let c = [b.r, b.g, b.b].map { rounded($0 / b.n) }
            if found.allSatisfy({ o in zip(o, c).reduce(0) { $0 + ($1.0 - $1.1) * ($1.0 - $1.1) } > 2600 }) { found.append(c) }
            if found.count == 5 { break }
        }
        return found.map { "#" + $0.map { String(format: "%02x", Int($0)) }.joined() }
    }

    /// The colours to look for, and the words for them (web/src/find.ts).
    public static let dots = [
        "#8c3422", "#b0713a", "#c9a43c", "#5a6a35", "#4b8f82", "#6fa3c4", "#054372", "#6b4a8c", "#c76b8f", "#e0c9a8",
        "#8a8f98", "#1f1613",
    ]
    static let names: [String: String] = {
        let words = [
            ["red", "rosso"], ["orange", "arancione", "brown", "marrone"], ["yellow", "giallo", "gold", "oro"],
            ["green", "verde"], ["teal"], ["azzurro", "celeste"], ["blue", "blu"], ["purple", "viola"], ["pink", "rosa"],
            ["beige", "sand", "sabbia"], ["grey", "gray", "grigio"], ["black", "nero"],
        ]
        return Dictionary(uniqueKeysWithValues: zip(dots, words).flatMap { dot, all in all.map { ($0, dot) } })
    }()
}
