import CoreGraphics
import Foundation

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
        let commands = CharacterSet(charactersIn: "MmLlHhVvQqTtCcSsAaZz")
        var command: Character = "M"
        var (at, start, knob) = (CGPoint.zero, CGPoint.zero, CGPoint.zero)
        var before: Character = "M"
        func n() -> CGFloat? { scan.scanDouble().map { CGFloat($0) } }
        func point(_ relative: Bool) -> CGPoint? {
            guard let x = n(), let y = n() else { return nil }
            return relative ? CGPoint(x: at.x + x, y: at.y + y) : CGPoint(x: x, y: y)
        }
        while !scan.isAtEnd {
            let here = scan.currentIndex
            if let c = scan.scanCharacter(), c.unicodeScalars.allSatisfy(commands.contains) {
                command = c
                if c.lowercased() == "z" {
                    path.closeSubpath()
                    at = start
                    continue
                }
            } else {
                scan.currentIndex = here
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
            case "a":
                guard let rx = n(), let ry = n(), let turn = n(), let large = n(), let sweep = n(), let p = point(relative), !path.isEmpty else { return path }
                arc(path, from: at, to: p, rx, ry, turn * .pi / 180, large != 0, sweep != 0)
                at = p
            default: return path
            }
            before = command
        }
        return path
    }

    /// An arc as SVG says it, by its ends: https://www.w3.org/TR/SVG11/implnote.html#ArcConversionEndpointToCenter
    private static func arc(
        _ path: CGMutablePath, from a: CGPoint, to b: CGPoint, _ rx: CGFloat, _ ry: CGFloat, _ turn: CGFloat, _ large: Bool, _ sweep: Bool
    ) {
        var (rx, ry) = (abs(rx), abs(ry))
        guard rx > 0, ry > 0, a != b else { return path.addLine(to: b) }
        let (c, s) = (cos(turn), sin(turn)), dx = (a.x - b.x) / 2, dy = (a.y - b.y) / 2
        let x = c * dx + s * dy, y = c * dy - s * dx
        let grow = sqrt(x * x / (rx * rx) + y * y / (ry * ry))
        if grow > 1 { (rx, ry) = (rx * grow, ry * grow) }
        let below = rx * rx * y * y + ry * ry * x * x
        let k = (large == sweep ? -1 : 1) * sqrt(max(0, (rx * rx * ry * ry - below) / below))
        let (mx, my) = (k * rx * y / ry, -k * ry * x / rx)
        let first = atan2((y - my) / ry, (x - mx) / rx), last = atan2((-y - my) / ry, (-x - mx) / rx)
        // A circle of one, drawn larger, turned and moved.
        let place = CGAffineTransform(a: c * rx, b: s * rx, c: -s * ry, d: c * ry, tx: c * mx - s * my + (a.x + b.x) / 2, ty: s * mx + c * my + (a.y + b.y) / 2)
        path.addArc(center: .zero, radius: 1, startAngle: first, endAngle: last, clockwise: !sweep, transform: place)
    }
}
