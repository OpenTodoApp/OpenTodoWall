import SwiftUI
import WallCore

/// A wall read from top to bottom, as wide as the phone.
struct PageView: View {
    let session: Session
    let desk: Desk
    let show: (Card) -> Void
    private var store: Store { session.store }

    var body: some View {
        GeometryReader { room in
            let width = min(room.size.width - 32, 620)
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 14) {
                    ForEach(partsOf(store.cardsOf(desk.wall))) { part in
                        if let zone = part.zone, !zone.text.isEmpty {
                            Text(zone.text).font(.title2.bold()).padding(.top, 24).accessibilityAddTraits(.isHeader)
                        }
                        ForEach(Array(part.blocks.enumerated()), id: \.offset) { _, cards in block(cards, width) }
                    }
                }
                .frame(width: width)
                .frame(maxWidth: .infinity)
                .padding(.top, 72)
                .padding(.bottom, 40)
            }
        }
        .background(Color.wall.ignoresSafeArea())
    }

    /// Pictures that follow one another stand side by side.
    @ViewBuilder private func block(_ cards: [Card], _ width: Double) -> some View {
        if cards.count > 1 {
            ForEach(Array(stride(from: 0, to: cards.count, by: 2)), id: \.self) { i in
                let pair = Array(cards[i..<min(i + 2, cards.count)])
                // As high as one another, so that both are seen whole.
                let shares = pair.map { $0.w / max(1, $0.h > 0 ? $0.h : $0.height) }, all = shares.reduce(0, +)
                let h = min((width - Double(pair.count - 1) * 8) / all, 420)
                HStack(alignment: .top, spacing: 8) { ForEach(Array(pair.enumerated()), id: \.element.id) { n, c in one(c, h * shares[n]) } }
            }
        } else if let c = cards.first {
            one(c, c.type == .image || c.type == .ink || c.type == .palette ? min(width, max(c.w, 200)) : width)
        }
    }

    private func one(_ c: Card, _ width: Double) -> some View {
        var wide = c
        wide.h = c.h > 0 ? c.h * width / c.w : 0
        wide.w = width
        (wide.x, wide.y) = (0, 0)
        return Drawn(session: session, card: wide) { at in tapped(c, wide, at) }
            .frame(width: width, height: wide.height)
            .contextMenu {
                Button("Show on the wall", systemImage: "square.on.square") { show(c) }
                Button("Comment", systemImage: "bubble") { desk.talking = c }
                if !c.text.isEmpty { Button("Copy the words", systemImage: "doc.on.doc") { UIPasteboard.general.string = bare(c.text) } }
            }
            .accessibilityElement()
            .accessibilityLabel(Words.spoken(c, store))
            .accessibilityAddTraits(.isButton)
            .accessibilityAction { tapped(c, wide, .zero) }
    }

    private func tapped(_ c: Card, _ wide: Card, _ at: CGPoint) {
        if let url = wide.link(at: Point(x: at.x, y: at.y)).flatMap(URL.init) { return UIApplication.shared.open(url) }
        switch c.type {
        case .wall: desk.went(c.to)
        case .image, .file: desk.open = c
        case .table: desk.table = c
        case .link: if let url = URL(string: c.url) { UIApplication.shared.open(url) }
        default:
            let lines = linesOf(wide.words(day: Day.short), wide.w - 2 * Metrics.pad.x, size: wide.size)
            let box = lines.first { $0.first && ($0.style == .todo || $0.style == .done) && abs(at.y - wide.wordsTop - $0.y - $0.height / 2) < 16 }
            if let box, at.x < 56, at != .zero {
                store.tick(c, box.source)
                Haptic.tick()
            } else {
                show(c)
            }
        }
    }
}

/// One card, drawn as the board draws it.
private struct Drawn: View {
    let session: Session
    let card: Card
    let tap: (CGPoint) -> Void
    @Environment(\.colorScheme) private var scheme
    @Environment(\.displayScale) private var scale

    var body: some View {
        let pictures = session.pictures, _ = pictures.come.times
        let sight = Sight(session.store, card.wall, only: card)
        Canvas { c, _ in
            c.withCGContext { g in
                let colours = Colours(UITraitCollection(userInterfaceStyle: scheme == .dark ? .dark : .light))
                Painter(g: g, scale: scale, colours: colours, pictures: pictures, scene: sight).card(card, card.box)
            }
        }
        .contentShape(.rect)
        .onTapGesture(perform: tap)
    }
}
