import QuickLook
import SwiftUI
import UniformTypeIdentifiers
import WallCore

/// A picture, a film or a file, close up, with the system's own viewer.
struct Viewer: View {
    let session: Session
    let card: Card
    @Environment(\.dismiss) private var dismiss
    @State private var url: URL?
    @State private var problem: String?

    var body: some View {
        ZStack {
            Color.surface.ignoresSafeArea()
            if let url {
                Look(url: url) { dismiss() }.ignoresSafeArea()
            } else {
                VStack(spacing: 20) {
                    if let problem { Text(problem).multilineTextAlignment(.center) } else { ProgressView() }
                    Button("Close") { dismiss() }.frame(minHeight: 44)
                }
                .padding(32)
            }
        }
        .task {
            do { url = try await bring() } catch {
                problem = (error as? Refusal)?.code == "offline" || !(error is Refusal)
                    ? String(localized: "It is not on this phone yet, and the server cannot be reached.") : Words.refusal(error)
            }
        }
    }

    /// The file under a name that says what it is.
    private func bring() async throws -> URL {
        let isPicture = card.type == .image
        let whole = try await session.files.whole(isPicture ? card.picture : card.file, isPicture: isPicture)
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

    private struct Look: UIViewControllerRepresentable {
        let url: URL
        let close: () -> Void

        func makeUIViewController(context: Context) -> UINavigationController {
            let c = QLPreviewController()
            c.dataSource = context.coordinator
            c.navigationItem.leftBarButtonItem = UIBarButtonItem(systemItem: .close, primaryAction: UIAction { _ in close() })
            return UINavigationController(rootViewController: c)
        }
        func updateUIViewController(_ c: UINavigationController, context: Context) {}
        func makeCoordinator() -> Coordinator { Coordinator(url) }

        final class Coordinator: NSObject, QLPreviewControllerDataSource {
            let url: URL
            init(_ url: URL) { self.url = url }
            func numberOfPreviewItems(in c: QLPreviewController) -> Int { 1 }
            func previewController(_ c: QLPreviewController, previewItemAt i: Int) -> QLPreviewItem { url as NSURL }
        }
    }
}
