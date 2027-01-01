import SwiftUI
import WallCore

@main
struct Main: App {
    @UIApplicationDelegateAdaptor(Delegate.self) private var delegate
    @Environment(\.scenePhase) private var phase

    var body: some Scene {
        WindowGroup {
            Root()
                .environment(delegate.model)
                .tint(.accentText)
                .onOpenURL { delegate.model.open($0) }
                .onReceive(NotificationCenter.default.publisher(for: AppLink.cameAsk)) { _ in delegate.model.came(.active) }
        }
        .onChange(of: phase) { _, now in delegate.model.came(now) }
    }
}

final class Delegate: NSObject, UIApplicationDelegate {
    let model = AppModel()
    /// For the shortcuts, which run in the app.
    static private(set) var model: AppModel?

    func application(_ app: UIApplication, didFinishLaunchingWithOptions options: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        Typeface.begin()
        Delegate.model = model
        Incoming.clear()
        Trial.begin(model)
        Task { await model.start() }
        return true
    }

    /// The system woke the app, as it sent what was shared.
    func application(_ app: UIApplication, handleEventsForBackgroundURLSession name: String, completionHandler: @escaping () -> Void) {
        let outbox = name == Outbox.share ? model.shared : model.outbox
        outbox.onIdle = completionHandler
        outbox.wake()
    }
}

private struct Root: View {
    @Environment(AppModel.self) private var model

    var body: some View {
        switch model.phase {
        case .starting: Color.wall.ignoresSafeArea()
        case .setup: SetupView()
        case .walls(let session): HomeView(session: session).id(ObjectIdentifier(session))
        }
    }
}

/// For the tests that press the buttons: the app begins as new, or with the address already written, and the system offers no password
/// of its own over the field.
enum Trial {
    static let server = ProcessInfo.processInfo.environment["WALL_SERVER"]
    @MainActor static func begin(_ model: AppModel) {
        #if DEBUG
        if ProcessInfo.processInfo.arguments.contains("-afresh") { model.forget() }
        #endif
    }
}
