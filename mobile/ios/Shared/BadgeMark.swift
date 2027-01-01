import SwiftUI
import WallCore

extension Badge {
    /// Draws it with its corner at a point. `alone` is the symbol without its ground, in a colour.
    func paint(_ g: CGContext, _ x: CGFloat, _ y: CGFloat, _ size: CGFloat, alone: CGColor? = nil) {
        guard let sign = Badge.signs.first(where: { $0.name == sign }), let colour = Badge.colours.first(where: { $0.name == colour }) else { return }
        g.saveGState()
        defer { g.restoreGState() }
        g.translateBy(x: x, y: y)
        g.scaleBy(x: size / 24, y: size / 24)
        if alone == nil {
            g.saveGState()
            g.addPath(CGPath(roundedRect: CGRect(x: 0, y: 0, width: 24, height: 24), cornerWidth: 7, cornerHeight: 7, transform: nil))
            g.clip()
            let ends = [UIColor(hex: colour.top).cgColor, UIColor(hex: colour.bottom).cgColor] as CFArray
            if let light = CGGradient(colorsSpace: CGColorSpace(name: CGColorSpace.sRGB), colors: ends, locations: nil) {
                g.drawLinearGradient(light, start: .zero, end: CGPoint(x: 0, y: 24), options: [])
            }
            g.restoreGState()
        }
        g.translateBy(x: 4.8, y: 4.8)
        g.scaleBy(x: 0.6, y: 0.6)
        g.addPath(SVGPath.of(sign.path))
        g.setStrokeColor(alone ?? CGColor(gray: 1, alpha: 1))
        g.setLineWidth(2.4)
        g.setLineCap(.round)
        g.setLineJoin(.round)
        g.strokePath()
    }

    /// For a menu, which shows only pictures.
    func picture(_ size: CGFloat = 24) -> Image {
        Image(uiImage: UIGraphicsImageRenderer(size: CGSize(width: size, height: size)).image { paint($0.cgContext, 0, 0, size) })
    }
}

/// The symbol of a wall on its colour.
struct BadgeMark: View {
    let badge: Badge
    var size: CGFloat = 20
    var alone: UIColor?
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        Canvas { c, _ in
            let color = alone?.resolvedColor(with: UITraitCollection(userInterfaceStyle: scheme == .dark ? .dark : .light)).cgColor
            c.withCGContext { badge.paint($0, 0, 0, size, alone: color) }
        }
        .frame(width: size, height: size)
        .accessibilityHidden(true)
    }
}
