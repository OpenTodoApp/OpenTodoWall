import CoreGraphics
import CoreText
import UIKit
import WallCore

/// The typeface, with the weights and sizes of the web app, so that words break in the same places.
enum Typeface {
    private static let base: CTFontDescriptor = {
        let url = Bundle.main.url(forResource: "InterVariable-latin", withExtension: "ttf")!
        return (CTFontManagerCreateFontDescriptorsFromURL(url as CFURL) as! [CTFontDescriptor])[0]
    }()
    private static let lock = NSLock()
    private struct Face: Hashable { var look: Look, leans: Bool }
    nonisolated(unsafe) private static var known: [Face: CTFont] = [:]

    static func font(_ look: Look, leans: Bool = false) -> CTFont {
        lock.lock()
        defer { lock.unlock() }
        let face = Face(look: look, leans: leans)
        if let f = known[face] { return f }
        // 'opsz' and 'wght', the two axes of Inter.
        let axes: [NSNumber: NSNumber] = [1_869_640_570: NSNumber(value: clamp(look.size, 14, 32)), 2_003_265_652: NSNumber(value: look.weight)]
        let d = CTFontDescriptorCreateCopyWithAttributes(base, [kCTFontVariationAttribute: axes] as CFDictionary)
        // The typeface has no italics: its letters lean, and are as wide.
        var lean = CGAffineTransform(a: 1, b: 0, c: 0.2, d: 1, tx: 0, ty: 0)
        let f = CTFontCreateWithFontDescriptor(d, look.size, leans ? &lean : nil)
        known[face] = f
        return f
    }

    /// The engine measures words with it; asked once, when the app starts.
    static func begin() {
        Measure.width = { s, look in
            let a = NSAttributedString(string: s, attributes: [.init(kCTFontAttributeName as String): font(look)])
            return CTLineGetTypographicBounds(CTLineCreateWithAttributedString(a), nil, nil, nil)
        }
    }

    static func uiFont(_ look: Look, scale: Double = 1) -> UIFont {
        let f = font(look)
        return scale == 1 ? f as UIFont : (f as UIFont).withSize(look.size * scale)
    }
}

/// A wall and the walls in it at one moment, to be painted on any thread.
struct Sight: @unchecked Sendable {
    struct Sheet {
        var title: String
        var cards: [Card]
        /// Where each of the cards is, in the same order.
        var boxes: [Box]
        var lines: [Line]
        var content: Box

        init(title: String, cards: [Card], lines: [Line]) {
            (self.title, self.cards, self.lines) = (title, cards, lines)
            boxes = cards.map(\.box)
            content = bounds(boxes)
        }
    }
    var sheets: [String: Sheet] = [:]
    /// How many comments wait on each card.
    var said: [String: Int] = [:]

    /// The wall, and the walls seen inside its cards.
    @MainActor init(_ store: Store, _ wall: String) {
        func put(_ id: String, _ depth: Int) {
            guard sheets[id] == nil else { return }
            let cards = store.cardsOf(id)
            sheets[id] = Sheet(title: store.title(id), cards: cards, lines: store.linesOf(id))
            if depth < 3 { for c in cards where c.type == .wall { put(c.to, depth + 1) } }
        }
        put(wall, 0)
        for c in store.commentsOf(wall) where !c.done { said[c.card, default: 0] += 1 }
    }
    init() {}
    /// A card by itself: only a card of a wall shows something else.
    @MainActor init(_ store: Store, _ wall: String, only c: Card) {
        if c.type == .wall { self.init(store, c.to) } else { self.init() }
    }
}

struct Colours: @unchecked Sendable {
    let wall, dot, surface, zone, text, muted, line, accent, danger: CGColor
    let papers, inks: [String: CGColor]
    let isDark: Bool

    init(_ traits: UITraitCollection) {
        func c(_ v: UIColor) -> CGColor { v.resolvedColor(with: traits).cgColor }
        (wall, dot, surface, zone) = (c(Theme.wall), c(Theme.dot), c(Theme.surface), c(Theme.zone))
        (text, muted, line, accent, danger) = (c(Theme.text), c(Theme.muted), c(Theme.line), c(Theme.accentText), c(Theme.danger))
        (papers, inks) = (Theme.papers.mapValues(c), Theme.inks.mapValues(c))
        isDark = traits.userInterfaceStyle == .dark
    }

    /// What a pen leaves.
    func ink(_ color: String, _ stroke: String) -> CGColor {
        let c = inks[color] ?? text
        return stroke == "marker" ? c.copy(alpha: Ink.marker)! : c
    }
}

/// Draws walls with Core Graphics, as web/src/board/paint.ts does on a canvas. The context has its origin at the top left.
struct Painter {
    let g: CGContext
    /// How many pixels a unit of the wall is: words too small to read become bars.
    var scale: Double
    let colours: Colours
    let pictures: Pictures
    let scene: Sight

    // MARK: Words

    private struct Word: Hashable {
        var text: String
        var look: Look
        var leans: Bool
    }
    private static let words: NSCache<NSObject, CTLine> = {
        let c = NSCache<NSObject, CTLine>()
        c.countLimit = 6000
        return c
    }()
    private final class Key: NSObject {
        let word: Word
        init(_ word: Word) { self.word = word }
        override var hash: Int { word.hashValue }
        override func isEqual(_ o: Any?) -> Bool { (o as? Key)?.word == word }
    }

    private func line(_ text: String, _ look: Look, leans: Bool = false) -> CTLine {
        let key = Key(Word(text: text, look: look, leans: leans))
        if let l = Painter.words.object(forKey: key) { return l }
        var how: [NSAttributedString.Key: Any] = [
            .init(kCTFontAttributeName as String): Typeface.font(look, leans: leans), .init(kCTForegroundColorFromContextAttributeName as String): true,
        ]
        if look.spacing != 0 { how[.init(kCTKernAttributeName as String)] = look.spacing }
        let l = CTLineCreateWithAttributedString(NSAttributedString(string: text, attributes: how))
        Painter.words.setObject(l, forKey: key)
        return l
    }

    enum Side { case left, middle, right }
    /// Writes a line with its middle at y. Returns how wide it is.
    @discardableResult
    private func write(_ text: String, _ x: Double, _ y: Double, _ look: Look, _ color: CGColor, side: Side = .left, leans: Bool = false) -> Double {
        let l = line(text, look, leans: leans)
        let w = CTLineGetTypographicBounds(l, nil, nil, nil)
        g.setFillColor(color)
        g.textMatrix = CGAffineTransform(scaleX: 1, y: -1)
        // Half the height of a capital of Inter under the middle.
        g.textPosition = CGPoint(x: side == .left ? x : side == .right ? x - w : x - w / 2, y: y + look.size * 0.3638)
        CTLineDraw(l, g)
        return w
    }
    private func write(_ text: String, _ x: Double, _ y: Double, size: Double, _ color: CGColor, weight: Double = 400) {
        if size * scale < 4 {
            g.setFillColor(colours.line)
            g.fill(CGRect(x: x, y: y - size * 0.3, width: Double(text.utf16.count) * size * 0.5, height: size * 0.6))
        } else {
            write(text, x, y, Look(size: size, weight: weight, height: size), color)
        }
    }

    // MARK: Shapes

    func rounded(_ r: Box, _ radius: Double) -> CGPath {
        let k = min(radius, r.w / 2, r.h / 2)
        return CGPath(roundedRect: CGRect(r), cornerWidth: k, cornerHeight: k, transform: nil)
    }
    private func clipped(_ r: Box, _ radius: Double, _ draw: () -> Void) {
        g.saveGState()
        g.addPath(rounded(r, radius))
        g.clip()
        draw()
        g.restoreGState()
    }
    private func fill(_ r: Box, _ color: CGColor) {
        g.setFillColor(color)
        g.fill(CGRect(r))
    }

    /// The dots of the board: they spread as the wall gets smaller, so there are always about as many.
    func dots(_ seen: Box, zoom: Double) {
        let step = 26 * pow(2, max(0, log2(0.6 / zoom).rounded(.up)))
        let d = 2 / zoom
        g.setFillColor(colours.dot)
        var all: [CGRect] = []
        for x in stride(from: (seen.x / step).rounded(.up) * step, to: seen.right, by: step) {
            for y in stride(from: (seen.y / step).rounded(.up) * step, to: seen.bottom, by: step) {
                all.append(CGRect(x: x - d / 2, y: y - d / 2, width: d, height: d))
            }
        }
        g.fill(all)
    }

    func zone(_ c: Card, _ r: Box, title: Bool = true) {
        let path = rounded(r, 18)
        g.addPath(path)
        g.setFillColor(colours.zone)
        g.fillPath()
        g.addPath(path)
        g.setStrokeColor(colours.line)
        g.setLineWidth(1)
        g.strokePath()
        if title { clipped(r, 18) { write(c.text, r.x + 22, r.y + 33, size: 25, colours.text, weight: 680) } }
    }

    func line(_ l: Line, _ a: Box, _ b: Box, on: Bool = false) {
        let c = Curve(a, b), text = l.text
        let color = l.color.isEmpty ? (on ? colours.accent : colours.muted) : colours.ink(l.color, "")
        let (cs, sn) = (cos(c.turn), sin(c.turn))
        // An arrow takes the place of the end of the line.
        let back = l.ends == "both" ? 8.0 : 0, front = l.ends == "none" ? 0.0 : 8
        let path = CGMutablePath()
        path.move(to: CGPoint(x: c.from.x + cs * back, y: c.from.y + sn * back))
        path.addCurve(to: CGPoint(x: c.to.x - cs * front, y: c.to.y - sn * front), control1: CGPoint(c.c1), control2: CGPoint(c.c2))
        g.setLineCap(.round)
        if on {
            // Selected, it keeps its colour and shines.
            g.addPath(path)
            g.setStrokeColor(colours.accent.copy(alpha: 0.3) ?? colours.accent)
            g.setLineWidth(9)
            g.strokePath()
        }
        g.addPath(path)
        g.setStrokeColor(color)
        g.setLineWidth(on ? 3 : 2.2)
        if l.style == "dashed" { g.setLineDash(phase: 0, lengths: [7, 7]) }
        g.strokePath()
        g.setLineDash(phase: 0, lengths: [])
        g.setFillColor(color)
        func arrow(_ p: Point, _ k: Double) {
            g.move(to: CGPoint(p))
            g.addLine(to: CGPoint(x: p.x - k * (cs * 10 - sn * 6), y: p.y - k * (sn * 10 + cs * 6)))
            g.addLine(to: CGPoint(x: p.x - k * (cs * 10 + sn * 6), y: p.y - k * (sn * 10 - cs * 6)))
            g.fillPath()
        }
        if l.ends != "none" { arrow(c.to, 1) }
        if l.ends == "both" { arrow(c.from, -1) }
        guard !text.isEmpty, 13 * scale >= 4 else { return }
        let look = Look(size: 13, weight: 500, height: 18)
        g.saveGState()
        g.setTextDrawingMode(.stroke)
        g.setLineJoin(.round)
        g.setLineWidth(6)
        g.setStrokeColor(colours.wall)
        write(text, c.mid.x, c.mid.y, look, colours.wall, side: .middle)
        g.setTextDrawingMode(.fill)
        write(text, c.mid.x, c.mid.y, look, colours.text, side: .middle)
        g.restoreGState()
    }

    func card(_ c: Card, _ r: Box, depth: Int = 0) {
        if c.type == .zone { return zone(c, r) }
        if c.type == .ink { return ink(c, r) }
        let bare = c.size == "big"
        if !bare {
            g.addPath(rounded(r, 10))
            let paper = c.type == .image ? c.colors.first.map { UIColor(hex: $0).cgColor } ?? colours.line
                : c.type == .wall ? colours.wall : colours.papers[c.color] ?? colours.surface
            g.setFillColor(paper)
            g.fillPath()
        }
        if !c.picture.isEmpty, c.type == .image || c.type == .file { return picture(c, r) }
        if c.type == .palette { return palette(c, r) }
        if !bare {
            g.addPath(rounded(r, 10))
            g.setStrokeColor(colours.line)
            g.setLineWidth(1)
            g.strokePath()
        }
        if c.type == .wall { return door(c, r, depth) }
        if c.type == .table { return table(c, r) }
        if !c.type.isKnown {
            return write(String(localized: "Update Wall to see this card"), r.x + Metrics.pad.x, r.y + 24, size: 13, colours.muted)
        }
        if let head = c.headline { write(head, r.x + Metrics.pad.x, r.y + 20, size: 13, colours.muted) }
        text(c, r)
    }

    private func picture(_ c: Card, _ all: Box) {
        var r = all
        r.h -= c.captionHeight
        if !c.caption.isEmpty {
            g.addPath(rounded(all, 10))
            g.setFillColor(colours.surface)
            g.fillPath()
            runs(c.captionLines, "caption", all.x + Metrics.caption.x, r.bottom + Metrics.caption.y, c.w - 2 * Metrics.caption.x)
        }
        let part = c.part
        guard let image = pictures.image(c.picture, wide: r.w * scale / part.w) else { return }
        let (w, h) = (Double(image.width), Double(image.height))
        // The part that shows covers the card, and what is too much is cut off.
        let k = max(r.w / (w * part.w), r.h / (h * part.h))
        let m = Point(x: r.middle.x - (part.x + part.w / 2) * w * k, y: r.middle.y - (part.y + part.h / 2) * h * k)
        let to = Box(x: m.x, y: m.y, w: w * k, h: h * k)
        clipped(all, scale > 0.15 ? 10 : 0) {
            g.clip(to: CGRect(r))
            g.interpolationQuality = .medium
            g.translateBy(x: to.x, y: to.bottom)
            g.scaleBy(x: 1, y: -1)
            g.draw(image, in: CGRect(x: 0, y: 0, width: to.w, height: to.h))
        }
        guard c.type == .file else { return }
        let shade = CGColor(gray: 0, alpha: 0.55), white = CGColor(gray: 1, alpha: 1)
        if c.about.isFilm {
            let m = r.middle
            g.setFillColor(shade)
            g.fillEllipse(in: CGRect(x: m.x - 26, y: m.y - 26, width: 52, height: 52))
            g.setFillColor(white)
            g.move(to: CGPoint(x: m.x - 7, y: m.y - 11))
            g.addLine(to: CGPoint(x: m.x + 12, y: m.y))
            g.addLine(to: CGPoint(x: m.x - 7, y: m.y + 11))
            g.fillPath()
        } else if scale > 0.3 {
            let look = Look(size: 12, weight: 600, height: 16)
            let w = CTLineGetTypographicBounds(line(c.about.line, look), nil, nil, nil)
            g.addPath(rounded(Box(x: r.x + 8, y: r.bottom - 32, w: w + 16, h: 24), 7))
            g.setFillColor(shade)
            g.fillPath()
            write(c.about.line, r.x + 16, r.bottom - 20, look, white)
        }
    }

    private func palette(_ c: Card, _ r: Box) {
        clipped(r, 10) {
            // The main colour is wider, as on the page.
            let share = r.w / (Double(c.colors.count) + 0.8)
            var x = r.x
            for (i, color) in c.colors.enumerated() {
                let w = share * (i == 0 ? 1.8 : 1)
                fill(Box(x: x, y: r.y, w: w + 1, h: r.h), UIColor(hex: color).cgColor)
                if scale > 0.5 {
                    let words = CGColor(gray: Colour.isDark(color) ? 1 : 0.07, alpha: 1)
                    write(String(color.dropFirst()), x + w / 2, r.bottom - 14, Look(size: 11, weight: 500, height: 14), words, side: .middle)
                }
                x += w
            }
        }
    }

    private func ink(_ c: Card, _ r: Box) {
        let box = c.size.split(separator: " ").compactMap { Double($0) }
        g.saveGState()
        g.translateBy(x: r.x, y: r.y)
        if box.count == 2, box[0] > 0, box[1] > 0 { g.scaleBy(x: r.w / box[0], y: r.h / box[1]) }
        g.addPath(SVGPath.of(c.path))
        g.setStrokeColor(colours.ink(c.color, c.stroke))
        g.setLineWidth(Ink.width(c.stroke))
        g.setLineCap(.round)
        g.setLineJoin(.round)
        g.strokePath()
        g.restoreGState()
    }

    private func table(_ c: Card, _ r: Box) {
        let laid = TableText.layOut(c.text, c.w)
        for (n, row) in laid.rows.enumerated() {
            let look = TableText.look(row: n)
            if n > 0 { fill(Box(x: r.x, y: r.y + row.y, w: r.w, h: 1), colours.line) }
            for (i, lines) in row.cells.enumerated() {
                let column = laid.columns[i]
                if i > 0, scale > 0.15 { fill(Box(x: r.x + column.x, y: r.y + row.y, w: 1, h: row.h), colours.line) }
                for (k, text) in lines.enumerated() where !text.isEmpty {
                    let y = r.y + row.y + TableText.cell.y + (Double(k) + 0.5) * look.height
                    let x = r.x + column.x + TableText.cell.x, room = column.w - 2 * TableText.cell.x
                    if look.size * scale < 4 {
                        bar(x, y, min(room, Double(text.utf16.count) * 7.5), 6)
                    } else if column.number, n > 0 {
                        write(text, x + room, y, look, colours.text, side: .right)
                    } else {
                        write(text, x, y, look, colours.text)
                    }
                }
            }
        }
    }

    private func bar(_ x: Double, _ y: Double, _ w: Double, _ h: Double) {
        g.setFillColor(colours.muted.copy(alpha: 0.45)!)
        g.fill(CGRect(x: x, y: y - h / 2, width: w, height: h))
    }

    private func text(_ c: Card, _ r: Box) {
        let lines = linesOf(c.words(day: Day.short), c.w - 2 * Metrics.pad.x, size: c.size)
        runs(lines, c.size, r.x + Metrics.pad.x, r.y + c.wordsTop, c.w - 2 * Metrics.pad.x)
    }

    private func runs(_ lines: [TextLine], _ size: String, _ left: Double, _ top: Double, _ width: Double) {
        for l in lines {
            let look = Looks.of(l.style, size: size)
            let x = left + look.indent, y = top + l.y + l.height / 2
            if look.size * scale < 4 {
                if !l.text.isEmpty { bar(x, y, min(width - look.indent, Double(l.text.utf16.count) * look.size * 0.5), look.size * 0.44) }
                continue
            }
            let isPale = l.style == .done || l.style == .small || (size == "big" || size == "caption") && l.style == .text
            let color = isPale ? colours.muted : colours.text
            if l.first, l.style == .item {
                g.setFillColor(colours.text)
                g.fillEllipse(in: CGRect(x: left + 3.6, y: y - 2.4, width: 4.8, height: 4.8))
            }
            if l.first, l.style == .todo || l.style == .done { tick(left + 9, y, done: l.style == .done) }
            var at = x
            for run in l.runs {
                let color = run.url == nil ? color : colours.accent
                let w = write(run.text, at, y, run.bold ? look.bold : look, color, leans: run.italic)
                if run.strike || l.style == .done { fill(Box(x: at, y: y, w: w, h: 1.2), color) }
                at += w
            }
        }
    }

    private func tick(_ x: Double, _ y: Double, done: Bool) {
        let circle = CGRect(x: x - 8, y: y - 8, width: 16, height: 16)
        guard done else {
            g.setStrokeColor(colours.muted)
            g.setLineWidth(1.7)
            return g.strokeEllipse(in: circle)
        }
        g.setFillColor(colours.accent)
        g.fillEllipse(in: circle)
        g.setStrokeColor(colours.surface)
        g.setLineWidth(2)
        g.setLineCap(.round)
        g.setLineJoin(.round)
        g.move(to: CGPoint(x: x - 3.6, y: y + 0.2))
        g.addLine(to: CGPoint(x: x - 1, y: y + 3))
        g.addLine(to: CGPoint(x: x + 3.8, y: y - 2.6))
        g.strokePath()
    }

    /// The card of a wall: its name, and the wall itself, smaller.
    private func door(_ c: Card, _ r: Box, _ depth: Int) {
        guard let sheet = scene.sheets[c.to] else { return }
        clipped(r, 10) {
            fill(Box(x: r.x, y: r.y, w: r.w, h: Metrics.head), colours.surface)
            write(sheet.title, r.x + 14, r.y + Metrics.head / 2, size: 15, colours.text, weight: 620)
            fill(Box(x: r.x, y: r.y + Metrics.head, w: r.w, h: 1), colours.line)
            guard depth < 2, !sheet.cards.isEmpty else { return }
            let to = Lens(r, sheet.content)
            g.saveGState()
            g.translateBy(x: to.x, y: to.y)
            g.scaleBy(x: to.m, y: to.m)
            var inner = self
            inner.scale *= to.m
            inner.all(c.to, depth: depth + 1)
            g.restoreGState()
        }
    }

    /// A whole wall, in its own coordinates.
    func all(_ wall: String, depth: Int = 0) {
        guard let sheet = scene.sheets[wall] else { return }
        let boxes = Dictionary(zip(sheet.cards.map(\.id), sheet.boxes)) { a, _ in a }
        for (c, r) in zip(sheet.cards, sheet.boxes) where c.type == .zone { zone(c, r) }
        for l in sheet.lines { if let a = boxes[l.a], let b = boxes[l.b] { line(l, a, b) } }
        for (c, r) in zip(sheet.cards, sheet.boxes) where c.type != .zone { card(c, r, depth: depth) }
    }

    func said(_ n: Int, _ r: Box) {
        guard scale > 0.3 else { return }
        let text = String(n), look = Look(size: 12, weight: 650, height: 16)
        let w = max(22, CTLineGetTypographicBounds(line(text, look), nil, nil, nil) + 13)
        g.addPath(rounded(Box(x: r.right - w / 2 - 4, y: r.y - 11, w: w, h: 22), 11))
        g.setFillColor(colours.accent)
        g.fillPath()
        write(text, r.right - 4, r.y, look, colours.surface, side: .middle)
    }

    // MARK: Pictures of walls

    /// A bitmap to draw in, with its origin at the top left.
    static func canvas(_ w: Int, _ h: Int, opaque: Bool = true) -> CGContext? {
        let info = opaque ? CGImageAlphaInfo.noneSkipFirst : .premultipliedFirst
        guard w > 0, h > 0, let g = CGContext(
            data: nil, width: w, height: h, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!,
            bitmapInfo: info.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)
        else { return nil }
        g.translateBy(x: 0, y: Double(h))
        g.scaleBy(x: 1, y: -1)
        return g
    }

    /// A wall as it looks from afar, to fill a picture of this many pixels.
    static func preview(_ scene: Sight, _ wall: String, width: Int, height: Int, pixels: Double, _ colours: Colours, _ pictures: Pictures) -> CGImage? {
        guard let sheet = scene.sheets[wall], let g = canvas(width, height) else { return nil }
        g.setFillColor(colours.wall)
        g.fill(CGRect(x: 0, y: 0, width: width, height: height))
        guard !sheet.cards.isEmpty else { return g.makeImage() }
        let (w, h, pad) = (Double(width), Double(height), 12 * pixels)
        let c = sheet.content
        // A long wall shows its top, large enough to tell what it is.
        let whole = min((w - 2 * pad) / c.w, (h - 2 * pad) / c.h)
        let z = min(max(whole, min((w - 2 * pad) / c.w, whole * 1.8)), pixels)
        g.translateBy(x: (w - c.w * z) / 2 - c.x * z, y: c.h * z > h - 2 * pad ? pad - c.y * z : (h - c.h * z) / 2 - c.y * z)
        g.scaleBy(x: z, y: z)
        Painter(g: g, scale: z, colours: colours, pictures: pictures, scene: scene).all(wall)
        return g.makeImage()
    }
}

enum Day {
    /// A day such as "Thu, 31 Dec". Any other text comes back as it is.
    static func short(_ due: String) -> String {
        guard let day = date(due) else { return due }
        return day.formatted(Date.FormatStyle(timeZone: .gmt).weekday(.abbreviated).day().month(.abbreviated))
    }
    static func date(_ due: String) -> Date? { try? Date(due, strategy: .iso8601.year().month().day()) }
}

extension CGRect { init(_ b: Box) { self.init(x: b.x, y: b.y, width: b.w, height: b.h) } }
extension CGPoint { init(_ p: Point) { self.init(x: p.x, y: p.y) } }

/// The paths of drawings: M, L and Q, as the apps write them, and the other commands a drawing brought over may have.
enum SVGPath {
    private static let known: NSCache<NSString, CGPath> = {
        let c = NSCache<NSString, CGPath>()
        c.countLimit = 500
        return c
    }()

    static func of(_ d: String) -> CGPath {
        if let p = known.object(forKey: d as NSString) { return p }
        let p = read(d)
        known.setObject(p, forKey: d as NSString)
        return p
    }

    static func read(_ d: String) -> CGPath {
        let path = CGMutablePath()
        let scan = Scanner(string: d)
        scan.charactersToBeSkipped = CharacterSet(charactersIn: " ,\n\t\r")
        let commands = CharacterSet(charactersIn: "MmLlHhVvQqTtCcSsZz")
        var command: Character = "M"
        var (at, start, knob) = (CGPoint.zero, CGPoint.zero, CGPoint.zero)
        var before: Character = "M"
        func n() -> CGFloat? { scan.scanDouble().map { CGFloat($0) } }
        func point(_ relative: Bool) -> CGPoint? {
            guard let x = n(), let y = n() else { return nil }
            return relative ? CGPoint(x: at.x + x, y: at.y + y) : CGPoint(x: x, y: y)
        }
        while !scan.isAtEnd {
            if let c = scan.scanCharacters(from: commands) {
                command = c.last!
                if c.lowercased().hasSuffix("z") {
                    path.closeSubpath()
                    at = start
                    continue
                }
            }
            let relative = command.isLowercase
            let mirrored = CGPoint(x: 2 * at.x - knob.x, y: 2 * at.y - knob.y)
            switch command.lowercased() {
            case "m":
                guard let p = point(relative) else { return path }
                path.move(to: p)
                (at, start) = (p, p)
                command = relative ? "l" : "L"
            case "l":
                guard let p = point(relative), !path.isEmpty else { return path }
                path.addLine(to: p)
                at = p
            case "h", "v":
                guard let v = n(), !path.isEmpty else { return path }
                let p = command.lowercased() == "h" ? CGPoint(x: relative ? at.x + v : v, y: at.y) : CGPoint(x: at.x, y: relative ? at.y + v : v)
                path.addLine(to: p)
                at = p
            case "q":
                guard let c = point(relative), let p = point(relative), !path.isEmpty else { return path }
                path.addQuadCurve(to: p, control: c)
                (knob, at) = (c, p)
            case "t":
                guard let p = point(relative), !path.isEmpty else { return path }
                knob = "qt".contains(before.lowercased()) ? mirrored : at
                path.addQuadCurve(to: p, control: knob)
                at = p
            case "c":
                guard let a = point(relative), let b = point(relative), let p = point(relative), !path.isEmpty else { return path }
                path.addCurve(to: p, control1: a, control2: b)
                (knob, at) = (b, p)
            case "s":
                guard let b = point(relative), let p = point(relative), !path.isEmpty else { return path }
                path.addCurve(to: p, control1: "cs".contains(before.lowercased()) ? mirrored : at, control2: b)
                (knob, at) = (b, p)
            default: return path
            }
            before = command
        }
        return path
    }
}
