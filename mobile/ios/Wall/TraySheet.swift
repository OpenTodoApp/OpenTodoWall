import SwiftUI
import WallCore

/// Beside the wall: what has no place on it yet, the last first. One that is pressed goes on the wall.
struct TraySheet: View {
    let session: Session
    let desk: Desk
    /// Told before a card goes on the wall, which has to be seen.
    let show: () -> Void
    @State private var capture: Capture.Kind?
    @Environment(\.dismiss) private var dismiss
    private var store: Store { session.store }

    var body: some View {
        let cards = store.asideOf(desk.wall)
        NavigationStack {
            List {
                ForEach(cards) { c in
                    Button { place(c) } label: { row(c) }
                        .listRowBackground(Color.surface)
                        .accessibilityHint("Puts it on the wall")
                        .swipeActions { Button("Delete", systemImage: "trash", role: .destructive) { store.remove([c]) } }
                }
            }
            .scrollContentBackground(.hidden)
            .background(Color.wall.ignoresSafeArea())
            .overlay {
                if cards.isEmpty {
                    ContentUnavailableView {
                        Label("Nothing waits here", systemImage: "tray")
                    } description: {
                        Text("Keep here what has no place on the wall yet.")
                    } actions: {
                        Button("Add") { capture = .text }.buttonStyle(.borderedProminent)
                    }
                }
            }
            .navigationTitle("Unsorted").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Add", systemImage: "plus") { capture = .text }.labelStyle(.iconOnly).accessibilityIdentifier("keep aside")
                }
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
            }
        }
        .presentationDetents([.medium, .large])
        .sheet(item: $capture) { kind in CaptureView(session: session, kind: kind, wall: desk.wall) { store.addAside($0, to: desk.wall) } }
    }

    private func row(_ c: Card) -> some View {
        HStack(spacing: 12) {
            CardPicture(session: session, card: c).frame(width: 56, height: 56).clipShape(.rect(cornerRadius: 10))
            VStack(alignment: .leading, spacing: 2) {
                let lines = [c.text, c.caption].flatMap { $0.components(separatedBy: "\n") }.map { styleOf($0).words }
                let words = bare(lines.filter { !$0.isEmpty }.joined(separator: "\n")).replacingOccurrences(of: "\t", with: "  ")
                Text(words.isEmpty ? c.url.isEmpty ? Words.name(c.type) : c.url : words).lineLimit(2).multilineTextAlignment(.leading)
                if let head = c.headline { Text(head).font(.caption).foregroundStyle(Color.muted).lineLimit(1) }
            }
            Spacer(minLength: 0)
            Image(systemName: "arrow.up.forward.square").foregroundStyle(Color.muted)
        }
        .foregroundStyle(Color.ink)
        .contentShape(.rect)
    }

    private func place(_ c: Card) {
        show()
        dismiss()
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.35) { desk.putDown(c.id) }
    }
}

/// A word on what was done, for a moment.
struct Told: View {
    let session: Session
    var body: some View {
        ZStack {
            if !session.told.isEmpty {
                Text(session.told).font(.subheadline.weight(.medium)).multilineTextAlignment(.center).foregroundStyle(Color.ink)
                    .padding(.horizontal, 18).padding(.vertical, 12).modifier(Glass(radius: 22)).transition(.opacity.combined(with: .offset(y: 8)))
            }
        }
        .animation(.smooth(duration: 0.22), value: session.told)
        .allowsHitTesting(false)
    }
}
