import AppIntents

enum CaptureKind: String, AppEnum {
    case text, photo, camera, voice, file
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "What to add")
    static let caseDisplayRepresentations: [CaptureKind: DisplayRepresentation] = [
        .text: "Note", .photo: "Photo", .camera: "Camera", .voice: "Voice", .file: "File",
    ]
}

/// Opens Wall ready to add something.
struct CaptureIntent: AppIntent {
    static let title: LocalizedStringResource = "Add to Wall"
    static let description = IntentDescription("Opens Wall ready to add a note, a photo, your voice or a file.")
    static let openAppWhenRun = true

    @Parameter(title: "What", default: .text) var kind: CaptureKind

    init() {}
    init(_ kind: CaptureKind) { self.kind = kind }

    func perform() async throws -> some IntentResult {
        AppLink.ask(kind.rawValue)
        await MainActor.run { NotificationCenter.default.post(name: AppLink.cameAsk, object: nil) }
        return .result()
    }
}
