import AppIntents

/// Puts words on a wall without opening the app, from Shortcuts or by voice.
struct KeepIntent: AppIntent {
    static let title: LocalizedStringResource = "Keep words on a wall"
    static let description = IntentDescription("Adds a note, or a link, to the section “From the phone” of a wall.")

    @Parameter(title: "Words", requestValueDialog: "What do you want to keep?") var words: String
    static var parameterSummary: some ParameterSummary { Summary("Keep \(\.$words)") }

    func perform() async throws -> some IntentResult & ProvidesDialog {
        guard let wall = Destination.now?.chosen else { throw Outbox.Problem.notConnected }
        try await MainActor.run {
            guard let outbox = Delegate.model?.outbox else { throw Outbox.Problem.notConnected }
            try outbox.add([.text(words)], to: wall.id)
        }
        return .result(dialog: "Kept on \(wall.name).")
    }
}

struct WallShortcuts: AppShortcutsProvider {
    static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CaptureIntent(), phrases: ["Add to \(.applicationName)", "New note in \(.applicationName)"], shortTitle: "Add to Wall",
            systemImageName: "plus.square.on.square")
        AppShortcut(
            intent: KeepIntent(), phrases: ["Keep something on \(.applicationName)"], shortTitle: "Keep words on a wall",
            systemImageName: "text.badge.plus")
    }
}
