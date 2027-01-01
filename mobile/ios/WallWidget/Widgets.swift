import AppIntents
import SwiftUI
import WidgetKit

@main
struct Widgets: WidgetBundle {
    var body: some Widget {
        WallWidget()
        CaptureWidget()
        if #available(iOS 18, *) { CaptureControl() }
    }
}

// MARK: A wall on the Home Screen

struct PlaceEntity: AppEntity {
    static let typeDisplayRepresentation = TypeDisplayRepresentation(name: "Wall")
    static let defaultQuery = Places()
    var id: String
    var name: String
    var displayRepresentation: DisplayRepresentation { DisplayRepresentation(title: "\(name)") }

    struct Places: EntityQuery {
        private var all: [PlaceEntity] { (Destination.now?.walls ?? []).filter(\.path.isEmpty).map { PlaceEntity(id: $0.id, name: $0.name) } }
        func entities(for ids: [String]) async throws -> [PlaceEntity] { all.filter { ids.contains($0.id) } }
        func suggestedEntities() async throws -> [PlaceEntity] { all }
        func defaultResult() async -> PlaceEntity? { all.first }
    }
}

struct ChooseWall: WidgetConfigurationIntent {
    static let title: LocalizedStringResource = "Choose a wall"
    @Parameter(title: "Wall") var wall: PlaceEntity?
}

struct WallEntry: TimelineEntry {
    let date: Date
    var wall: PlaceEntity?
}

struct WallProvider: AppIntentTimelineProvider {
    func placeholder(in context: Context) -> WallEntry { WallEntry(date: .now) }
    func snapshot(for choice: ChooseWall, in context: Context) async -> WallEntry { await entry(choice) }
    func timeline(for choice: ChooseWall, in context: Context) async -> Timeline<WallEntry> {
        Timeline(entries: [await entry(choice)], policy: .never) // the app says when a wall changed
    }
    private func entry(_ choice: ChooseWall) async -> WallEntry {
        var wall = choice.wall
        if wall == nil { wall = await PlaceEntity.defaultQuery.defaultResult() }
        return WallEntry(date: .now, wall: wall)
    }
}

struct WallWidget: Widget {
    var body: some WidgetConfiguration {
        AppIntentConfiguration(kind: "wall", intent: ChooseWall.self, provider: WallProvider()) { WallWidgetView(entry: $0) }
            .configurationDisplayName("A wall")
            .description("How one of your walls looks now.")
            .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
            .contentMarginsDisabled()
    }
}

private struct WallWidgetView: View {
    let entry: WallEntry
    @Environment(\.colorScheme) private var scheme
    @Environment(\.widgetFamily) private var family

    var body: some View {
        ZStack(alignment: .bottomLeading) {
            Color.clear
            if let wall = entry.wall {
                Text(wall.name).font(.footnote.weight(.semibold)).lineLimit(1).foregroundStyle(Color.ink)
                    .padding(.horizontal, 10).padding(.vertical, 5)
                    .background(Color.surface.opacity(0.92), in: .capsule)
                    .padding(10)
            } else {
                Text("Open Wall first and connect it to your server.").font(.footnote).foregroundStyle(Color.muted).padding(16)
            }
        }
        .containerBackground(for: .widget) {
            ZStack {
                Color.wall
                if let image { Image(uiImage: image).resizable().scaledToFill() }
            }
        }
        .widgetURL(entry.wall.map { AppLink.wall($0.id) })
    }

    private var image: UIImage? {
        guard let id = entry.wall?.id else { return nil }
        let shape = family == .systemMedium ? "wide" : "small"
        return AppGroup.read("previews/\(id)-\(shape)-\(scheme == .dark ? "dark" : "light").jpg").flatMap(UIImage.init(data:))
    }
}

// MARK: Adding something

struct Once: TimelineEntry { let date = Date.now }
struct OnceProvider: TimelineProvider {
    func placeholder(in context: Context) -> Once { Once() }
    func getSnapshot(in context: Context, completion: @escaping (Once) -> Void) { completion(Once()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Once>) -> Void) { completion(Timeline(entries: [Once()], policy: .never)) }
}

struct CaptureWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "capture", provider: OnceProvider()) { _ in CaptureWidgetView() }
            .configurationDisplayName("Add to Wall")
            .description("Keep a note, a photo or your voice.")
            .supportedFamilies([.systemSmall, .systemMedium, .accessoryCircular])
    }
}

private struct CaptureWidgetView: View {
    @Environment(\.widgetFamily) private var family

    var body: some View {
        Group {
            switch family {
            case .accessoryCircular:
                ZStack {
                    AccessoryWidgetBackground()
                    Image(systemName: "plus").font(.title2.weight(.semibold))
                }
                .widgetURL(AppLink.capture("text"))
                .accessibilityLabel("Add to Wall")
            case .systemSmall:
                Grid(horizontalSpacing: 10, verticalSpacing: 10) {
                    GridRow { way("text", "note.text", "Note"); way("photo", "photo.on.rectangle", "Photo") }
                    GridRow { way("camera", "camera", "Camera"); way("voice", "mic", "Voice") }
                }
            default:
                VStack(spacing: 10) {
                    Link(destination: AppLink.capture("text")) {
                        Text("Keep something…").foregroundStyle(Color.muted).padding(.horizontal, 16)
                            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .leading)
                            .background(Color.surface, in: .rect(cornerRadius: 16, style: .continuous))
                    }
                    HStack(spacing: 10) {
                        way("photo", "photo.on.rectangle", "Photo")
                        way("camera", "camera", "Camera")
                        way("voice", "mic", "Voice")
                        way("file", "paperclip", "File")
                    }
                }
            }
        }
        .containerBackground(Color.wall, for: .widget)
    }

    private func way(_ kind: String, _ symbol: String, _ name: LocalizedStringKey) -> some View {
        Link(destination: AppLink.capture(kind)) {
            Image(systemName: symbol).font(.title3.weight(.medium)).foregroundStyle(Color.ink)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .background(Color.surface, in: .rect(cornerRadius: 16, style: .continuous))
        }
        .accessibilityLabel(name)
    }
}

/// For Control Center, the Lock Screen and the Action button.
@available(iOS 18, *)
struct CaptureControl: ControlWidget {
    var body: some ControlWidgetConfiguration {
        StaticControlConfiguration(kind: "capture.control") {
            ControlWidgetButton(action: CaptureIntent(.text)) { Label("Add to Wall", systemImage: "plus.square.on.square") }
        }
        .displayName("Add to Wall")
    }
}
