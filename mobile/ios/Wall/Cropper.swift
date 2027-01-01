import SwiftUI
import WallCore

/// The whole picture of a card, with a frame around the part that stays.
struct Cropper: View {
    let pictures: Pictures
    let card: Card
    /// Told the part, as a box in the whole picture.
    let done: (Box) -> Void
    @Environment(\.dismiss) private var dismiss
    /// The part that stays, in parts of the whole.
    @State private var part: Box
    @State private var drag: (was: Box, x: Int, y: Int)?

    init(pictures: Pictures, card: Card, done: @escaping (Box) -> Void) {
        (self.pictures, self.card, self.done) = (pictures, card, done)
        _part = State(initialValue: card.part)
    }

    var body: some View {
        VStack(spacing: 0) {
            GeometryReader { room in
                let all = card.whole, free = CGSize(width: room.size.width - 48, height: room.size.height - 48)
                let k = min(free.width / all.w, free.height / all.h)
                picture(all.w * k, all.h * k).frame(maxWidth: .infinity, maxHeight: .infinity)
            }
            HStack {
                Button("Cancel") { dismiss() }
                Spacer()
                Button("Whole picture") { withAnimation(.snappy) { part = Box(x: 0, y: 0, w: 1, h: 1) } }
                Spacer()
                Button("Done") {
                    let all = card.whole
                    done(Box(x: part.x * all.w, y: part.y * all.h, w: part.w * all.w, h: part.h * all.h))
                    dismiss()
                }
                .fontWeight(.semibold)
            }
            .frame(height: 52)
            .padding(.horizontal, 24)
        }
        .background(Color.black.ignoresSafeArea())
        .tint(.white)
        .environment(\.colorScheme, .dark)
    }

    private func picture(_ w: Double, _ h: Double) -> some View {
        let _ = pictures.come.times
        let frame = CGRect(x: part.x * w, y: part.y * h, width: part.w * w, height: part.h * h)
        return ZStack(alignment: .topLeading) {
            if let image = pictures.image(card.picture, wide: 1600) { Image(decorative: image, scale: 1).resizable() }
            Path { p in
                p.addRect(CGRect(x: 0, y: 0, width: w, height: h))
                p.addRect(frame)
            }
            .fill(.black.opacity(0.55), style: FillStyle(eoFill: true))
            Path { p in
                for i in 1...2 {
                    let (x, y) = (frame.minX + frame.width * Double(i) / 3, frame.minY + frame.height * Double(i) / 3)
                    p.move(to: CGPoint(x: x, y: frame.minY)); p.addLine(to: CGPoint(x: x, y: frame.maxY))
                    p.move(to: CGPoint(x: frame.minX, y: y)); p.addLine(to: CGPoint(x: frame.maxX, y: y))
                }
            }
            .stroke(.white.opacity(drag == nil ? 0 : 0.5), lineWidth: 1)
            Rectangle().strokeBorder(.white, lineWidth: 2).frame(width: frame.width, height: frame.height).offset(x: frame.minX, y: frame.minY)
            ForEach(0..<4) { i in
                Circle().fill(.white).frame(width: 14, height: 14)
                    .position(x: i % 2 == 0 ? frame.minX : frame.maxX, y: i < 2 ? frame.minY : frame.maxY)
            }
        }
        .frame(width: w, height: h)
        // A finger beside an edge has it too.
        .padding(24)
        .contentShape(.rect)
        .gesture(DragGesture(minimumDistance: 0, coordinateSpace: .local).onChanged { g in
            if drag == nil { drag = taken(CGPoint(x: g.startLocation.x - 24, y: g.startLocation.y - 24), frame) }
            if let drag { part = moved(drag, g.translation.width / w, g.translation.height / h, least: CGSize(width: 40 / w, height: 40 / h)) }
        }.onEnded { _ in drag = nil })
        .padding(-24)
        .accessibilityLabel("The part that stays")
    }

    /// The edges under a finger: -1 and 1 for the first and the last, 0 for none.
    private func taken(_ p: CGPoint, _ r: CGRect) -> (was: Box, x: Int, y: Int) {
        func edge(_ v: Double, _ from: Double, _ to: Double) -> Int {
            let reach = min(32, (to - from) / 3 + 24)
            return abs(v - from) < reach && abs(v - from) <= abs(v - to) ? -1 : abs(v - to) < reach ? 1 : 0
        }
        return (part, edge(p.x, r.minX, r.maxX), edge(p.y, r.minY, r.maxY))
    }

    private func moved(_ drag: (was: Box, x: Int, y: Int), _ dx: Double, _ dy: Double, least: CGSize) -> Box {
        func along(_ at: Double, _ size: Double, _ edge: Int, _ by: Double, _ isFree: Bool, _ least: Double) -> (Double, Double) {
            let least = min(least, 1 / 3)
            switch edge {
            case -1:
                let from = clamp(at + by, 0, at + size - least)
                return (from, at + size - from)
            case 1: return (at, clamp(at + size + by, at + least, 1) - at)
            default: return isFree ? (clamp(at + by, 0, 1 - size), size) : (at, size)
            }
        }
        let isFree = drag.x == 0 && drag.y == 0, was = drag.was
        let (x, w) = along(was.x, was.w, drag.x, dx, isFree, least.width), (y, h) = along(was.y, was.h, drag.y, dy, isFree, least.height)
        return Box(x: x, y: y, w: w, h: h)
    }
}
