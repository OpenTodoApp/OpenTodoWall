import Foundation
import Security
import WallCore

/// What the app, its widgets and its share extension have in common, on this device only.
enum AppGroup {
    static let id = "group.app.open-todo.wall"
    static let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: id)
        ?? FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]

    static func write(_ data: Data, _ name: String) {
        let url = folder.appendingPathComponent(name)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url, options: [.atomic, .completeFileProtectionUntilFirstUserAuthentication])
    }
    static func read(_ name: String) -> Data? { try? Data(contentsOf: folder.appendingPathComponent(name)) }
    static func remove(_ name: String) { try? FileManager.default.removeItem(at: folder.appendingPathComponent(name)) }
}

/// Where what is caught goes: the walls to choose from, as the app last saw them.
struct Destination: Codable {
    struct Place: Codable, Identifiable, Hashable {
        var id: String
        var title: String
        /// The names of the walls it is in, the outermost first.
        var path: [String]
        /// How it is known, as its wall says it.
        var icon: String?
        var color: String?
        var badge: Badge { Badge(id, icon: icon ?? "", color: color ?? "") }
        var name: String { title.isEmpty ? String(localized: "Untitled") : title }
    }
    var origin: String
    var walls: [Place]
    /// The wall chosen last.
    var last: String?
    /// The most bytes of a file, and of a picture.
    var mostFile: Int
    var mostPicture: Int

    static var now: Destination? {
        get { AppGroup.read("destination.json").flatMap { try? JSONDecoder().decode(Destination.self, from: $0) } }
        set {
            if let data = newValue.flatMap({ try? JSONEncoder().encode($0) }) { AppGroup.write(data, "destination.json") }
            else { AppGroup.remove("destination.json") }
        }
    }

    var chosen: Place? { walls.first { $0.id == last } ?? walls.first }

    /// The section of a wall that what comes from the phone is put in.
    static var section: String { String(localized: "From the phone") }
}

/// Small secrets: the sign-in, for the app alone, and the key that only adds, for its extensions too. Never in a backup.
enum Keychain {
    static let session = "session", key = "phone"

    private static func query(_ name: String, shared: Bool) -> [CFString: Any] {
        var q: [CFString: Any] = [kSecClass: kSecClassGenericPassword, kSecAttrService: "app.open-todo.wall", kSecAttrAccount: name]
        if shared { q[kSecAttrAccessGroup] = AppGroup.id }
        return q
    }

    static subscript(name: String) -> String? {
        get {
            var q = query(name, shared: name == key)
            q[kSecReturnData] = true
            var out: CFTypeRef?
            guard SecItemCopyMatching(q as CFDictionary, &out) == errSecSuccess, let data = out as? Data else { return nil }
            return String(decoding: data, as: UTF8.self)
        }
        set {
            var q = query(name, shared: name == key)
            SecItemDelete(q as CFDictionary)
            guard let newValue else { return }
            q[kSecValueData] = Data(newValue.utf8)
            q[kSecAttrAccessible] = kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly
            SecItemAdd(q as CFDictionary, nil)
        }
    }
}

/// The app's own addresses, from the widgets and the share extension.
enum AppLink {
    static let scheme = "opentodowall"
    static let cameAsk = Notification.Name("asked")
    static func capture(_ kind: String) -> URL { URL(string: "\(scheme)://capture/\(kind)")! }
    static func wall(_ id: String) -> URL { URL(string: "\(scheme)://wall/\(id)")! }

    /// A control or a shortcut asks the app for a way to capture; the app takes it when it opens.
    static func ask(_ kind: String) { AppGroup.write(Data(kind.utf8), "asked") }
    static func asked() -> String? {
        defer { AppGroup.remove("asked") }
        return AppGroup.read("asked").map { String(decoding: $0, as: UTF8.self) }
    }
}
