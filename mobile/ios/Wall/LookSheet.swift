import SwiftUI
import WallCore

/// How a wall is known: its colour and its symbol, changed as they are tapped.
struct LookSheet: View {
    let store: Store
    let wall: String
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        let now = store.state.walls[wall]?.badge ?? .unknown
        NavigationStack {
            ScrollView {
                VStack(spacing: 20) {
                    BadgeMark(badge: now, size: 64)
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 44), spacing: 0)], spacing: 0) {
                        ForEach(Badge.colours, id: \.name) { c in
                            Button { choose("color", c.name) } label: {
                                Circle().fill(Color(UIColor(hex: c.bottom))).frame(width: 28, height: 28)
                                    .overlay { if c.name == now.colour { Circle().stroke(Color.ink, lineWidth: 2.5).frame(width: 37, height: 37) } }
                                    .frame(width: 44, height: 48).contentShape(.rect)
                            }
                            .accessibilityLabel(Self.colours[c.name] ?? "")
                            .accessibilityAddTraits(c.name == now.colour ? .isSelected : [])
                        }
                    }
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 52), spacing: 0)], spacing: 4) {
                        ForEach(Badge.signs, id: \.name) { s in
                            Button { choose("icon", s.name == "wall" ? "" : s.name) } label: {
                                BadgeMark(badge: Badge(sign: s.name, colour: now.colour), size: 40, alone: s.name == now.sign ? nil : Theme.text)
                                    .frame(width: 52, height: 52).contentShape(.rect)
                            }
                            .accessibilityLabel(Self.signs[s.name] ?? "")
                            .accessibilityAddTraits(s.name == now.sign ? .isSelected : [])
                        }
                    }
                }
                .buttonStyle(Pressed())
                .padding(20)
            }
            .background(Color.surface.ignoresSafeArea())
            .navigationTitle(Words.title(store.title(wall))).navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private func choose(_ field: String, _ name: String) {
        store.edit { $0.wall(wall, [field: .string(name)]) }
        Haptic.tick()
    }

    private static let colours: [String: LocalizedStringKey] = [
        "red": "Red",
        "orange": "Orange",
        "yellow": "Yellow",
        "green": "Green",
        "teal": "Teal",
        "blue": "Blue",
        "purple": "Purple",
        "pink": "Pink",
        "grey": "Grey",
    ]
    private static let signs: [String: LocalizedStringKey] = [
        "wall": "Wall",
        "home": "Home",
        "heart": "Heart",
        "star": "Star",
        "flag": "Flag",
        "bulb": "Idea",
        "camera": "Camera",
        "palette": "Colours",
        "film": "Film",
        "music": "Music",
        "book": "Book",
        "pen": "Pen",
        "code": "Code",
        "chart": "Chart",
        "task": "Finished",
        "plane": "Plane",
        "place": "Place",
        "leaf": "Leaf",
        "sun": "Sun",
        "coffee": "Coffee",
        "bag": "Bag",
        "gift": "Gift",
        "shirt": "Clothes",
        "person": "Person",
    ]
}
