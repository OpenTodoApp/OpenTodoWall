import Foundation
import WallCore

/// What is said in more than one place.
@MainActor
enum Words {
    static func title(_ title: String) -> String { title.isEmpty ? String(localized: "Untitled") : title }

    static func name(_ t: CardType) -> String {
        switch t {
        case .note: String(localized: "Note")
        case .task: String(localized: "Task")
        case .link: String(localized: "Link")
        case .image: String(localized: "Picture")
        case .palette: String(localized: "Palette")
        case .ink: String(localized: "Drawing")
        case .wall: String(localized: "Wall")
        case .zone: String(localized: "Section")
        case .table: String(localized: "Table")
        case .file: String(localized: "File")
        default: String(localized: "Card")
        }
    }

    /// A card, for somebody who listens.
    static func spoken(_ c: Card, _ store: Store) -> String {
        let words = c.type == .wall ? title(store.title(c.to)) : c.type == .link ? "\(c.text) \(c.headline ?? "")" : bare([c.text, c.caption].filter { !$0.isEmpty }.joined(separator: ", "))
        let done = c.type == .task && c.done ? String(localized: "Done") : ""
        return [name(c.type), done, String(words.replacingOccurrences(of: "\t", with: ", ").prefix(400))].filter { !$0.isEmpty }.joined(separator: ", ")
    }

    static func refusal(_ e: Error) -> String {
        switch (e as? Refusal)?.code {
        case "wrong_code": String(localized: "That is not the code in the server’s log.")
        case "set_up": String(localized: "This server already has an owner. Sign in.")
        case "wrong_sign_in": String(localized: "The email address or the password is wrong.")
        case "email": String(localized: "Write an email address, such as ada@example.com.")
        case "name": String(localized: "Write a name of 1 to 60 characters.")
        case "password": String(localized: "Choose a password of at least 10 characters.")
        case "slow_down": String(localized: "Too many attempts. Wait a minute.")
        case "demo_many": String(localized: "Several demos are open from your address already. Come back later.")
        case "demo_full": String(localized: "Many people are trying the demo right now. Try again in a few minutes.")
        case "signed_out": String(localized: "Signed out. Sign in to save what is on this device.")
        default: String(localized: "The server cannot be reached. Check the connection and try again.")
        }
    }

    static func sync(_ s: Sync.State) -> (words: String, symbol: String) {
        switch s {
        case .saved: (String(localized: "Saved"), "checkmark.icloud")
        case .saving: (String(localized: "Saving…"), "arrow.triangle.2.circlepath.icloud")
        case .offline: (String(localized: "Offline. Changes are kept on this device."), "icloud.slash")
        case .noRoom: (String(localized: "Your server has no space left for pictures and files. New ones wait on this device."), "exclamationmark.icloud")
        case .signedOut: (String(localized: "Signed out. Sign in to save what is on this device."), "exclamationmark.icloud")
        }
    }

    static func ago(_ ms: Double) -> String {
        guard ms > 0 else { return "" }
        return Date(timeIntervalSince1970: ms / 1000).formatted(.relative(presentation: .named))
    }
}
