import AVFoundation
import PhotosUI
import SwiftUI
import UniformTypeIdentifiers
import WallCore

enum Capture {
    enum Kind: String, Identifiable, Hashable {
        case text, photo, camera, voice, file
        var id: String { rawValue }
        var symbol: String {
            switch self {
            case .text: "note.text"
            case .photo: "photo.on.rectangle"
            case .camera: "camera"
            case .voice: "mic"
            case .file: "paperclip"
            }
        }
        var name: LocalizedStringKey {
            switch self {
            case .text: "Note"
            case .photo: "Photo"
            case .camera: "Camera"
            case .voice: "Voice"
            case .file: "File"
            }
        }
    }
    /// Something caught, before it is added.
    struct Piece: Identifiable {
        let id = UUID()
        var piece: Outbox.Piece
        var name: String
        var url: URL
        var isPicture: Bool
    }
}

/// Takes something in, at once: words, photos, the voice, files. It goes to the section "From the phone" of a wall, or, opened
/// from a wall, beside what one looks at.
struct CaptureView: View {
    let session: Session
    let kind: Capture.Kind
    /// The wall it was opened from.
    var wall: String?
    /// Takes the cards, in place of the section for what comes from the phone.
    var put: (([[String: Value]]) -> Void)?

    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var caught: [Capture.Piece] = []
    @State private var chosen: String?
    @State private var picking = false
    @State private var picks: [PhotosPickerItem] = []
    @State private var filming = false
    @State private var opening = false
    @State private var choosing = false
    @State private var adding = false
    @State private var coming = 0
    @State private var voice = Voice()
    @FocusState private var writes: Bool

    private var store: Store { session.store }
    private var to: String? { chosen ?? wall ?? Destination.now.flatMap { d in d.last.flatMap { store.isOpen($0) ? $0 : nil } } ?? store.recent().first?.wall.id }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 16) {
                        TextField("Write something, or paste a link", text: $text, axis: .vertical)
                            .font(.title3).lineLimit(3...).focused($writes).accessibilityIdentifier("capture text")
                        if voice.isOn { VoiceBar(voice: voice, done: recorded) }
                        if !caught.isEmpty || coming > 0 { strip }
                    }
                    .padding(20)
                }
                .scrollDismissesKeyboard(.interactively)
                ways
            }
            .background(Color.surface.ignoresSafeArea())
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { voice.drop(); dismiss() } }
                if put == nil {
                    ToolbarItem(placement: .principal) {
                        Button { choosing = true } label: {
                            HStack(spacing: 6) {
                                if let badge = to.flatMap({ store.state.walls[$0]?.badge }) { BadgeMark(badge: badge, size: 22) }
                                Text(to.map { Words.title(store.title($0)) } ?? String(localized: "My wall")).fontWeight(.semibold).lineLimit(1)
                                Image(systemName: "chevron.down").font(.caption2.weight(.bold))
                            }
                            .foregroundStyle(Color.ink).frame(minHeight: 44)
                        }
                        .accessibilityHint("Chooses another wall")
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add", action: add).fontWeight(.semibold).disabled(isEmpty || adding || coming > 0 || voice.isOn)
                }
            }
        }
        .presentationDetents([.medium, .large])
        .presentationDragIndicator(.visible)
        .interactiveDismissDisabled(!isEmpty || voice.isOn)
        .photosPicker(isPresented: $picking, selection: $picks, maxSelectionCount: 50, matching: .any(of: [.images, .videos]))
        .onChange(of: picks) { _, now in take(now) }
        .fullScreenCover(isPresented: $filming) { FilmCamera { if let url = $0 { keep(url) } }.ignoresSafeArea() }
        .fileImporter(isPresented: $opening, allowedContentTypes: [.item], allowsMultipleSelection: true) { result in
            for url in (try? result.get()) ?? [] {
                let scoped = url.startAccessingSecurityScopedResource()
                if let copy = Incoming.keep(url) { keep(copy) }
                if scoped { url.stopAccessingSecurityScopedResource() }
            }
        }
        .sheet(isPresented: $choosing) { Chooser(store: store) { chosen = $0 } }
        .task {
            // Once the sheet is up.
            try? await Task.sleep(for: .milliseconds(350))
            start(kind)
        }
    }

    private var isEmpty: Bool { caught.isEmpty && text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }

    private func start(_ kind: Capture.Kind) {
        switch kind {
        case .text: writes = true
        case .photo: picking = true
        case .camera: if UIImagePickerController.isSourceTypeAvailable(.camera) { filming = true }
        case .voice: Task { await voice.begin() }
        case .file: opening = true
        }
    }

    private var ways: some View {
        HStack(spacing: 0) {
            ForEach([Capture.Kind.photo, .camera, .voice, .file]) { k in
                Button { start(k) } label: { Image(systemName: k.symbol).font(.title3).frame(maxWidth: .infinity, minHeight: 52).contentShape(.rect) }
                    .accessibilityLabel(k.name)
                    .disabled(k == .voice && voice.isOn)
            }
        }
        .buttonStyle(Pressed())
        .foregroundStyle(Color.ink)
        .overlay(alignment: .top) { Color.hairline.frame(height: 0.5) }
    }

    private var strip: some View {
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 92), spacing: 10)], spacing: 10) {
            ForEach(caught) { c in
                Thumb(piece: c)
                    .overlay(alignment: .topTrailing) {
                        Button { withAnimation { caught.removeAll { $0.id == c.id } } } label: {
                            Image(systemName: "xmark.circle.fill").symbolRenderingMode(.palette).foregroundStyle(.white, .black.opacity(0.55)).font(.title3)
                                .frame(width: 44, height: 44, alignment: .topTrailing).padding([.top, .trailing], 5)
                        }
                        .accessibilityLabel("Remove \(c.name)")
                    }
            }
            ForEach(0..<coming, id: \.self) { _ in
                ProgressView().frame(maxWidth: .infinity).frame(height: 92).background(Color.wall, in: .rect(cornerRadius: 12))
            }
        }
    }

    private func keep(_ url: URL, isPicture: Bool? = nil) {
        let isPicture = isPicture ?? (UTType(filenameExtension: url.pathExtension)?.conforms(to: .image) ?? false)
        let name = url.lastPathComponent
        withAnimation { caught.append(.init(piece: isPicture ? .picture(url) : .file(url, name: name), name: name, url: url, isPicture: isPicture)) }
    }

    private func take(_ items: [PhotosPickerItem]) {
        guard !items.isEmpty else { return }
        picks = []
        coming += items.count
        Task {
            for item in items {
                let picked = try? await item.loadTransferable(type: Picked.self)
                coming -= 1
                if let picked { keep(picked.url, isPicture: picked.isPicture) } else { session.refused.append(String(localized: "Photo")) }
            }
        }
    }

    private func recorded(_ url: URL, _ words: String) {
        keep(url, isPicture: false)
        if !words.isEmpty { text += text.isEmpty ? words : "\n" + words }
    }

    private func add() {
        adding = true
        Task {
            let cards = await session.cards(of: (text.isEmpty ? [] : [.text(text)]) + caught.map(\.piece))
            if let put {
                put(cards)
            } else if let wall = to ?? firstWall() {
                store.land(cards, on: wall, section: Destination.section)
                Destination.now?.last = wall
                Haptic.done()
            }
            await store.settled()
            dismiss()
        }
    }

    private func firstWall() -> String? {
        var id: String?
        store.edit { d in id = d.add(.wall, ["title": .string(String(localized: "My wall")), "gone": .bool(false)]) }
        return id
    }
}

/// A photo or a film out of the library, copied as it is.
private struct Picked: Transferable {
    var url: URL
    var isPicture: Bool
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(importedContentType: .movie) { got in Picked(url: try kept(got.file), isPicture: false) }
        FileRepresentation(importedContentType: .image) { got in Picked(url: try kept(got.file), isPicture: true) }
    }
    private static func kept(_ url: URL) throws -> URL {
        guard let copy = Incoming.keep(url) else { throw CocoaError(.fileReadUnknown) }
        return copy
    }
}

private struct Thumb: View {
    let piece: Capture.Piece
    @State private var image: CGImage?
    var body: some View {
        ZStack {
            Color.wall
            if let image {
                Image(decorative: image, scale: 1).resizable().scaledToFill()
            } else {
                VStack(spacing: 6) {
                    Image(systemName: piece.name.hasSuffix(".m4a") ? "waveform" : "doc").font(.title2)
                    Text(piece.name).font(.caption2).lineLimit(2).multilineTextAlignment(.center)
                }
                .padding(8)
            }
        }
        .frame(height: 92)
        .clipShape(.rect(cornerRadius: 12, style: .continuous))
        .task {
            let url = piece.url
            image = await Task.detached {
                if let source = CGImageSourceCreateWithURL(url as CFURL, nil), let small = PictureFile.reduced(source, to: 320) { return small }
                guard let still = await Still.of(url), let source = CGImageSourceCreateWithData(still as CFData, nil) else { return nil }
                return PictureFile.reduced(source, to: 320)
            }.value
        }
        .accessibilityLabel(piece.name)
    }
}

/// The phone's camera, for photos and films.
private struct FilmCamera: UIViewControllerRepresentable {
    let done: (URL?) -> Void
    @Environment(\.dismiss) private var dismiss

    func makeUIViewController(context: Context) -> UIImagePickerController {
        let c = UIImagePickerController()
        c.sourceType = .camera
        c.mediaTypes = [UTType.image.identifier, UTType.movie.identifier]
        c.videoQuality = .typeHigh
        c.delegate = context.coordinator
        return c
    }
    func updateUIViewController(_ c: UIImagePickerController, context: Context) {}
    func makeCoordinator() -> Coordinator { Coordinator(self) }

    final class Coordinator: NSObject, UIImagePickerControllerDelegate, UINavigationControllerDelegate {
        let camera: FilmCamera
        init(_ camera: FilmCamera) { self.camera = camera }
        func imagePickerController(_ c: UIImagePickerController, didFinishPickingMediaWithInfo info: [UIImagePickerController.InfoKey: Any]) {
            if let film = info[.mediaURL] as? URL {
                camera.done(Incoming.keep(film))
            } else if let image = info[.originalImage] as? UIImage, let data = image.jpegData(compressionQuality: 0.9) {
                let url = FileManager.default.temporaryDirectory.appendingPathComponent("\(UUID().uuidString).jpg")
                try? data.write(to: url)
                camera.done(url)
            }
            camera.dismiss()
        }
        func imagePickerControllerDidCancel(_ c: UIImagePickerController) { camera.dismiss() }
    }
}
