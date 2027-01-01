import SwiftUI
import UIKit

/// OpenTodo's colours, those of web/src/index.css, in light and dark.
enum Theme {
    static let wall = pair(0xfff2f3f6, 0xff080d1d), dot = pair(0xffcfd1d5, 0xff1e263a)
    static let surface = pair(0xffffffff, 0xff111628), side = pair(0xfff7f8fa, 0xff060917)
    static let zone = pair(0x8cffffff, 0x08ffffff), selected = pair(0xffe7e9ec, 0xff21283f)
    static let text = pair(0xff0e1116, 0xffeef1f7), muted = pair(0xff5c6169, 0xffa3abbf), line = pair(0xffdee0e3, 0xff232b42)
    static let accent = pair(0xff047857, 0xff047857), accentText = pair(0xff047857, 0xff41d69a), accentSoft = pair(0xffd7f3e5, 0xff103627)
    static let danger = pair(0xffbd2f2a, 0xfff0716d)
    static let warningSoft = pair(0xfffffbeb, 0xff451a03), warningText = pair(0xff92400e, 0xfffcd34d)
    static let papers = [
        "yellow": pair(0xfffcf0b6, 0xff4a3f1b), "blue": pair(0xffd3e5fa, 0xff213956),
        "green": pair(0xffd2efdb, 0xff204633), "pink": pair(0xfffddde0, 0xff59333a),
    ]
    /// The colours of a pen; that of the words is "".
    static let inks = [
        "red": pair(0xffd33b36, 0xfff66d67), "orange": pair(0xffe38305, 0xfff7a73b), "green": pair(0xff249057, 0xff44ca89),
        "blue": pair(0xff2570cc, 0xff64a9f3), "purple": pair(0xff8254c4, 0xffb692f2),
    ]
    /// The greens of the family's marks.
    static let brand = UIColor(argb: 0xff12b886)

    private static func pair(_ light: UInt32, _ dark: UInt32) -> UIColor {
        let (light, dark) = (UIColor(argb: light), UIColor(argb: dark))
        return UIColor { $0.userInterfaceStyle == .dark ? dark : light }
    }
}

extension UIColor {
    convenience init(argb: UInt32) {
        func part(_ n: UInt32) -> CGFloat { CGFloat(argb >> n & 255) / 255 }
        self.init(red: part(16), green: part(8), blue: part(0), alpha: part(24))
    }
    convenience init(hex: String) { self.init(argb: 0xff000000 | (UInt32(hex.dropFirst(), radix: 16) ?? 0)) }
}

extension Color {
    static let wall = Color(Theme.wall), surface = Color(Theme.surface), ink = Color(Theme.text), muted = Color(Theme.muted)
    static let hairline = Color(Theme.line), accentText = Color(Theme.accentText), accentSoft = Color(Theme.accentSoft)
    static let brandAccent = Color(Theme.accent), danger = Color(Theme.danger), zone = Color(Theme.zone)
}
