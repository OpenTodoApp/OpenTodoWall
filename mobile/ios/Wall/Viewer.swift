import QuickLook
import SwiftUI
import UniformTypeIdentifiers
import WallCore

/// A picture, a film or a file, close up, with the system's own viewer. From one picture one goes to the others of the wall.
struct Viewer: View {
    let session: Session
    let card: Card
    /// What is on its wall.
    var others: [Card] = []
    @Environment(\.dismiss) private var dismiss
    @State private var first: URL?
    @State private var problem: String?

    var body: some View {
        ZStack {
            Color.surface.ignoresSafeArea()
            if let first {
                Look(cards: cards, at: cards.firstIndex { $0.id == card.id } ?? 0, first: first, bring: { try await bring($0) }, original: { try await bring($0, asItWas: true) }) { dismiss() }.ignoresSafeArea()
            } else {
                VStack(spacing: 20) {
                    if let problem { Text(problem).multilineTextAlignment(.center) } else { ProgressView() }
                    Button("Close") { dismiss() }.frame(minHeight: 44)
                }
                .padding(32)
            }
        }
        .task {
            do { first = try await bring(card) } catch {
                problem = (error as? Refusal)?.code == "offline" || !(error is Refusal)
                    ? String(localized: "It is not on this phone yet, and the server cannot be reached.") : Words.refusal(error)
            }
        }
    }

    /// The pictures of the wall as one reads it.
    private var cards: [Card] {
        guard card.type == .image else { return [card] }
        let all = partsOf(others).flatMap { $0.blocks.joined() }.filter { $0.type == .image && !$0.picture.isEmpty }
        return all.contains { $0.id == card.id } ? all : [card]
    }

    /// The file under a name that says what it is: a picture as the wall keeps it, or as it was.
    private func bring(_ card: Card, asItWas: Bool = false) async throws -> URL {
        let isPicture = card.type == .image
        let whole = try await session.files.whole(asItWas ? card.original : isPicture ? card.picture : card.file, isPicture: isPicture && !asItWas)
        var name = card.text.replacingOccurrences(of: "/", with: "-")
        if isPicture {
            let type = CGImageSourceCreateWithURL(whole as CFURL, nil).flatMap(CGImageSourceGetType).flatMap { UTType($0 as String) }
            name = Words.name(.image) + "." + (type?.preferredFilenameExtension ?? "jpg")
        } else if (name as NSString).pathExtension.isEmpty {
            name = (name.isEmpty ? Words.name(.file) : name) + (card.about.kind.isEmpty ? "" : ".\(card.about.kind)")
        }
        let place = Incoming.folder.appendingPathComponent(UUID().uuidString)
        try FileManager.default.createDirectory(at: place, withIntermediateDirectories: true)
        let to = place.appendingPathComponent(name)
        do { try FileManager.default.linkItem(at: whole, to: to) } catch { try FileManager.default.copyItem(at: whole, to: to) }
        return to
    }

    private final class Item: NSObject, QLPreviewItem {
        var previewItemURL: URL?
        let previewItemTitle: String?
        init(_ url: URL?, _ title: String?) { (previewItemURL, previewItemTitle) = (url, title) }
    }

    private struct Look: UIViewControllerRepresentable {
        let cards: [Card]
        let at: Int
        let first: URL
        let bring: (Card) async throws -> URL
        let original: (Card) async throws -> URL
        let close: () -> Void

        func makeUIViewController(context: Context) -> UINavigationController {
            let c = QLPreviewController(), all = context.coordinator
            c.dataSource = all
            c.navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { _ in close() })
            c.currentPreviewItemIndex = at
            all.follow(c)
            return UINavigationController(rootViewController: c)
        }
        func updateUIViewController(_ c: UINavigationController, context: Context) {}
        func makeCoordinator() -> Coordinator { Coordinator(self) }

        @MainActor final class Coordinator: NSObject, QLPreviewControllerDataSource {
            private let look: Look
            private let items: [Item]
            private var watch: NSKeyValueObservation?
            private var asked = Set<Int>()

            init(_ look: Look) {
                self.look = look
                items = look.cards.enumerated().map { i, c in Item(i == look.at ? look.first : nil, c.caption.isEmpty ? nil : bare(c.caption)) }
                asked = [look.at]
            }

            /// The pictures beside the one that is seen are brought before one goes there.
            func follow(_ c: QLPreviewController) {
                watch = c.observe(\.currentPreviewItemIndex, options: [.initial, .new]) { [weak self] c, _ in
                    MainActor.assumeIsolated { self?.near(c) }
                }
            }
            /// Beside the button that closes, the file as it was, when the owner keeps those.
            private func offer(_ card: Card, _ c: QLPreviewController) {
                let close = c.navigationItem.leftBarButtonItems?.first
                guard !card.original.isEmpty else { return c.navigationItem.leftBarButtonItems = [close].compactMap { $0 } }
                let button = UIBarButtonItem(title: nil, image: UIImage(systemName: "photo.badge.arrow.down"), primaryAction: nil, menu: nil)
                let words = String(localized: "Share the original (\(card.about.line))")
                button.accessibilityLabel = words
                button.menu = UIMenu(children: [UIAction(title: words, image: UIImage(systemName: "square.and.arrow.up")) { [look, weak c, weak button] _ in
                    Task {
                        let url = try? await look.original(card)
                        guard let c else { return }
                        guard let url else {
                            let no = UIAlertController(title: nil, message: String(localized: "It is not on this phone yet, and the server cannot be reached."), preferredStyle: .alert)
                            no.addAction(UIAlertAction(title: String(localized: "Close"), style: .cancel))
                            return c.present(no, animated: true)
                        }
                        let share = UIActivityViewController(activityItems: [url], applicationActivities: nil)
                        share.popoverPresentationController?.sourceItem = button
                        c.present(share, animated: true)
                    }
                }])
                c.navigationItem.leftBarButtonItems = [close, button].compactMap { $0 }
            }
            private func near(_ c: QLPreviewController) {
                let at = c.currentPreviewItemIndex
                if look.cards.indices.contains(at) { offer(look.cards[at], c) }
                for i in [at, at + 1, at - 1] where items.indices.contains(i) && asked.insert(i).inserted {
                    Task {
                        guard let url = try? await look.bring(look.cards[i]) else { return _ = asked.remove(i) }
                        items[i].previewItemURL = url
                        if c.currentPreviewItemIndex == i { c.refreshCurrentPreviewItem() }
                    }
                }
            }

            func numberOfPreviewItems(in c: QLPreviewController) -> Int { items.count }
            func previewController(_ c: QLPreviewController, previewItemAt i: Int) -> QLPreviewItem { items[i] }
        }
    }
}
