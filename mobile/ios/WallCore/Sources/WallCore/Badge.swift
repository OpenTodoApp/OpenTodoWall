/// What a wall is known by at a glance: a symbol on a colour (web/src/ui/badge.ts). Both are kept by name; the names stay what they
/// are.
public struct Badge: Hashable, Sendable {
    public var sign: String
    public var colour: String

    /// Each colour from the top to the bottom.
    public static let colours: [(name: String, top: String, bottom: String)] = [
        ("red", "#f2686c", "#dc3f45"),
        ("orange", "#f79b57", "#e5762a"),
        ("yellow", "#eebd3d", "#cf9412"),
        ("green", "#2fb984", "#0c9463"),
        ("teal", "#2bb3c0", "#0b8b9a"),
        ("blue", "#5c96f4", "#2f6fe0"),
        ("purple", "#987bef", "#7150d8"),
        ("pink", "#e673b5", "#cb4493"),
        ("grey", "#8692a6", "#616d82"),
    ]

    /// The paths of the symbols, in a square of 24.
    public static let signs: [(name: String, path: String)] = [
        ("wall", "M4.5 4h5A1.5 1.5 0 0 1 11 5.5v13A1.5 1.5 0 0 1 9.5 20h-5A1.5 1.5 0 0 1 3 18.5v-13A1.5 1.5 0 0 1 4.5 4zM15.5 4h4A1.5 1.5 0 0 1 21 5.5v3a1.5 1.5 0 0 1-1.5 1.5h-4A1.5 1.5 0 0 1 14 8.5v-3A1.5 1.5 0 0 1 15.5 4zM15.5 13h4a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h-4a1.5 1.5 0 0 1-1.5-1.5v-4a1.5 1.5 0 0 1 1.5-1.5z"),
        ("home", "M4 11l8-7 8 7M6 9.500V20h12V9.500M10 20v-6h4v6"),
        ("heart", "M12 20l-7.5-7.4a4.6 4.6 0 0 1 6.6-6.5l.9.9.9-.9a4.6 4.6 0 0 1 6.6 6.5z"),
        ("star", "M12 4l2.5 5 5.5.8-4 3.9.95 5.5L12 16.6l-4.95 2.6.95-5.5-4-3.9 5.5-.8z"),
        ("flag", "M6 21V4M6 5c4-2 7 2 12 0v9c-5 2-8-2-12 0"),
        ("bulb", "M9.500 17.500h5M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.6.5 1 1.200 1 2v1.600h5v-1.600c0-.8.4-1.500 1-2A6 6 0 0 0 12 3z"),
        ("camera", "M4.500 7.500H8L9.500 5h5L16 7.500h3.500A1.500 1.500 0 0 1 21 9v9a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18V9a1.500 1.500 0 0 1 1.500-1.500zM15.500 13a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0z"),
        ("palette", "M12 3.500a8.500 8.500 0 1 0 0 17c1.500 0 2-1 1.500-2.200-.6-1.500.3-2.800 1.900-2.800h1.800c2 0 3.300-1.400 3.300-3.500 0-4.700-3.800-8.500-8.500-8.500zM7.500 12h.01M9.500 8h.01M14 7.500h.01M17 10.500h.01"),
        ("film", "M4.500 4h15A1.500 1.500 0 0 1 21 5.500v13a1.500 1.500 0 0 1-1.500 1.500h-15A1.500 1.500 0 0 1 3 18.500v-13A1.500 1.500 0 0 1 4.500 4zM8 4v16M16 4v16M3 12h5M16 12h5M3 8h5M3 16h5M16 8h5M16 16h5"),
        ("music", "M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z"),
        ("book", "M12 6.500C10 5 7 4.500 3.500 5v13c3.500-.5 6.500 0 8.500 1.500 2-1.500 5-2 8.500-1.500V5C17 4.500 14 5 12 6.500zM12 6.500v13"),
        ("pen", "M4 20l1-5L16 4l4 4L9 19zM14 6l4 4"),
        ("code", "M9 8l-5 4 5 4M15 8l5 4-5 4"),
        ("chart", "M4 20v-9h4v9zM10 20V4h4v16zM16 20v-6h4v6z"),
        ("task", "M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 0 1 17 0zM8.5 12l2.5 2.5 4.5-5"),
        ("plane", "M21 3 3 10.500l7 3 3 7.500zM21 3 10 13.500"),
        ("place", "M12 21c-4.500-4.500-7-8-7-11a7 7 0 0 1 14 0c0 3-2.500 6.500-7 11zM14.500 10a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0z"),
        ("leaf", "M5 19C4 10 9 4 20 4c0 11-5 16-13 14M5 21c1-5 4-8 9-10.500"),
        ("sun", "M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM12 3v1.500M12 19.500V21M3 12h1.500M19.500 12H21M5.600 5.600l1.100 1.100M17.300 17.300l1.100 1.100M5.600 18.400l1.100-1.100M17.300 6.700l1.100-1.100"),
        ("coffee", "M5 9h12v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM17 10h1.5a2.5 2.5 0 0 1 0 6H17M8.5 3v3M13.5 3v3"),
        ("bag", "M5 8h14l1 12H4zM8.500 11V7a3.500 3.500 0 0 1 7 0v4"),
        ("gift", "M4 8.500h16v4H4zM5.500 12.500V20h13v-7.500M12 8.500V20M12 8.500c-5 0-5.500-5-2.500-5 2 0 2.500 3 2.500 5zM12 8.500c5 0 5.500-5 2.500-5-2 0-2.500 3-2.500 5z"),
        ("shirt", "M8.500 4 3 7l2 4 2-1v10h10V10l2 1 2-4-5.500-3a3.500 3.500 0 0 1-7 0z"),
        ("person", "M16 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM4 21c1-4 4-6 8-6s7 2 8 6"),
    ]

    /// The badge of a wall that is not here.
    public static let unknown = Badge(sign: "wall", colour: "grey")

    public init(sign: String, colour: String) { (self.sign, self.colour) = (sign, colour) }

    /// The badge of a wall. One that nobody chose a colour for has its own all the same, the same on every device.
    public init(_ id: String, icon: String, color: String) {
        let n = id.utf16.reduce(UInt32(0)) { $0 &* 31 &+ UInt32($1) }
        sign = Self.signs.contains { $0.name == icon } ? icon : "wall"
        colour = Self.colours.contains { $0.name == color } ? color : Self.colours[Int(n % 8)].name
    }
}

extension Wall {
    public var badge: Badge { Badge(id, icon: icon, color: color) }
}
