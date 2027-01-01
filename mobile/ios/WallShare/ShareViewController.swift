import SwiftUI
import UIKit

/// The share menu: what another app hands over goes to a wall.
final class ShareViewController: UIViewController {
    override func viewDidLoad() {
        super.viewDidLoad()
        let items = (extensionContext?.inputItems as? [NSExtensionItem]) ?? []
        let providers = items.flatMap { $0.attachments ?? [] }
        let title = items.compactMap { $0.attributedTitle?.string ?? $0.attributedContentText?.string }.first { !$0.isEmpty }
        let view = ShareView(providers: providers, title: title) { [weak self] added in
            if added {
                self?.extensionContext?.completeRequest(returningItems: nil)
            } else {
                self?.extensionContext?.cancelRequest(withError: CocoaError(.userCancelled))
            }
        }
        let host = UIHostingController(rootView: view)
        addChild(host)
        host.view.frame = self.view.bounds
        host.view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        self.view.addSubview(host.view)
        host.didMove(toParent: self)
    }
}

struct ShareView: View {
    let providers: [NSItemProvider]
    let title: String?
    let end: (Bool) -> Void
    private let to = Destination.now
    @State private var pieces: [Outbox.Piece]?
    @State private var note = ""
    @State private var wall: String?
    @State private var problem: String?

    private var place: Destination.Place? { to?.walls.first { $0.id == wall } ?? to?.chosen }

    var body: some View {
        NavigationStack {
            List {
                if let problem { Text(problem).foregroundStyle(Color.danger) }
                if let to, !to.walls.isEmpty {
                    Section {
                        NavigationLink {
                            List(to.walls) { p in
                                Button { wall = p.id } label: { PlaceRow(place: p, isChosen: p.id == place?.id) }
                            }
                            .navigationTitle("Wall")
                        } label: {
                            LabeledContent("Wall", value: place?.name ?? "")
                        }
                    }
                    Section {
                        ForEach(Array((pieces ?? []).enumerated()), id: \.offset) { _, p in row(p) }
                        if pieces == nil { ProgressView().frame(maxWidth: .infinity) }
                    }
                    Section { TextField("Add a note", text: $note, axis: .vertical).lineLimit(2...6) }
                }
            }
            .navigationTitle("Add to Wall").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { end(false) } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add", action: add).fontWeight(.semibold).disabled(pieces?.isEmpty ?? true || place == nil)
                }
            }
        }
        .tint(.accentText)
        .task {
            if to == nil || to?.walls.isEmpty == true { problem = Outbox.Problem.notConnected.localizedDescription; return }
            let found = await Incoming.pieces(providers, title: title)
            pieces = found
            if found.isEmpty { problem = Outbox.Problem.unreadable.localizedDescription }
        }
    }

    private func row(_ p: Outbox.Piece) -> some View {
        HStack(spacing: 12) {
            switch p {
            case .text(let s): Label { Text(s).lineLimit(4) } icon: { Image(systemName: "note.text") }
            case .link(let url, let title): Label { Text(title ?? url.absoluteString).lineLimit(2) } icon: { Image(systemName: "link") }
            case .file(_, let name): Label { Text(name).lineLimit(2) } icon: { Image(systemName: "doc") }
            case .picture(let url):
                // Never the picture whole: an extension has little memory.
                if let source = CGImageSourceCreateWithURL(url as CFURL, nil), let small = PictureFile.reduced(source, to: 480) {
                    Image(decorative: small, scale: 1).resizable().scaledToFit().frame(maxHeight: 180).clipShape(.rect(cornerRadius: 10))
                } else {
                    Label(url.lastPathComponent, systemImage: "photo")
                }
            }
        }
    }

    private func add() {
        guard let place, let pieces else { return }
        do {
            let words: [Outbox.Piece] = note.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty ? [] : [.text(note)]
            try Outbox(Outbox.share).add(pieces + words, to: place.id)
            Destination.now?.last = place.id
            Incoming.clear()
            end(true)
        } catch {
            problem = error.localizedDescription
        }
    }
}
