import SwiftUI
import WallCore

/// All the walls.
struct HomeView: View {
    let session: Session
    @Environment(AppModel.self) private var model
    @State private var path: [Place] = []
    @State private var query = ""
    @State private var color: String?
    @State private var showsAccount = false
    @State private var capture: Capture.Kind?
    @State private var renaming: Wall?
    @State private var looking: Wall?
    @State private var deleting: Wall?
    @State private var newName: String?
    @Namespace private var space
    private var store: Store { session.store }

    /// A wall to open, and a card on it to go to.
    struct Place: Hashable { var wall: String, card: String? }

    var body: some View {
        NavigationStack(path: $path) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Notices(session: session)
                    if isSearching { results } else { grid }
                }
                .padding(.horizontal, 16)
                .padding(.bottom, 24)
            }
            .background(Color.wall.ignoresSafeArea())
            .navigationTitle("Walls")
            .toolbar {
                ToolbarItem(placement: .topBarLeading) {
                    Button { showsAccount = true } label: { Image(systemName: "person.crop.circle") }.accessibilityLabel("Account")
                }
                ToolbarItem(placement: .topBarTrailing) {
                    Button { newName = "" } label: { Image(systemName: "plus") }
                        .accessibilityLabel("New wall").accessibilityIdentifier("new wall")
                }
            }
            .searchable(text: $query, prompt: "A word, or a colour")
            .refreshable { await session.sync.run() }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 8) {
                    Told(session: session)
                    if !isSearching { catcher }
                }
            }
            .navigationDestination(for: Place.self) { place in
                BoardScreen(session: session, place: place) { path = [] }
                    .navigationBarBackButtonHidden()
                    .toolbar(.hidden, for: .navigationBar)
                    .modifier(Zoomed(id: place.wall, space: space))
            }
        }
        .sheet(item: $looking) { LookSheet(store: store, wall: $0.id) }
        .sheet(isPresented: $showsAccount) { AccountView(session: session) }
        .sheet(item: $capture) { kind in CaptureView(session: session, kind: kind, wall: path.last?.wall) }
        .modifier(Asks(title: "New wall", name: $newName, button: "Create") { make($0) })
        .modifier(Asks(title: "Name of the wall", name: Binding(get: { renaming?.title }, set: { if $0 == nil { renaming = nil } }), button: "Save") { name in
            if let w = renaming { store.edit { $0.wall(w.id, ["title": .string(name)]) } }
        })
        .confirmationDialog(
            "Delete this wall?", isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), titleVisibility: .visible,
            presenting: deleting
        ) { w in
            Button("Delete", role: .destructive) { store.edit { $0.wall(w.id, ["gone": .bool(true)]) } }
        } message: { _ in Text("It stays among the deleted walls in Account.") }
        .onChange(of: model.asked, initial: true) { _, asked in
            switch asked {
            case .capture(let kind): capture = kind
            case .wall(let id, let card): if store.isOpen(id) { path = [Place(wall: id, card: card)] }
            case nil: return
            }
            model.asked = nil
        }
    }

    private var isSearching: Bool { !query.isEmpty || color != nil }

    private func make(_ name: String) {
        var id = ""
        store.edit { d in id = d.add(.wall, ["title": .string(name), "gone": .bool(false)]) }
        path = [Place(wall: id, card: nil)]
    }

    @ViewBuilder private var grid: some View {
        let walls = store.recent()
        if walls.isEmpty {
            ContentUnavailableView {
                Label("No walls yet", systemImage: "square.on.square.dashed")
            } actions: {
                Button("New wall") { newName = "" }.buttonStyle(.borderedProminent)
            }
            .padding(.top, 60)
        }
        LazyVGrid(columns: [GridItem(.adaptive(minimum: 158, maximum: 320), spacing: 16)], spacing: 20) {
            ForEach(walls, id: \.wall.id) { w, at in entry(w, at) }
        }
        let own = store.templates()
        if !own.isEmpty {
            Text("Your templates").font(.title3.bold()).padding(.top, 16).accessibilityAddTraits(.isHeader)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 158, maximum: 320), spacing: 16)], spacing: 20) {
                ForEach(own) { w in entry(w, store.workedOn(w.id)) }
            }
        }
    }

    private func entry(_ w: Wall, _ at: Int64) -> some View {
        NavigationLink(value: Place(wall: w.id, card: nil)) { tile(w, at) }
            .buttonStyle(Pressed())
            .contextMenu {
                if w.template {
                    Button("New wall from this", systemImage: "plus.square.on.square") { path = [Place(wall: session.copy(w.id), card: nil)] }
                } else {
                    Button(w.pinned ? "Unpin" : "Pin", systemImage: w.pinned ? "pin.slash" : "pin") {
                        withAnimation { store.edit { $0.wall(w.id, ["pinned": .bool(!w.pinned)]) } }
                    }
                }
                Button("Rename", systemImage: "pencil") { renaming = w }
                Button("Colour and symbol", systemImage: "paintpalette") { looking = w }
                if !w.template {
                    Button("Duplicate", systemImage: "plus.square.on.square") { _ = session.copy(w.id) }
                    Button("Save as a template", systemImage: "square.grid.3x1.folder.badge.plus") { withAnimation { session.saveTemplate(w.id) } }
                }
                Button("Delete", systemImage: "trash", role: .destructive) { deleting = w }
            }
    }

    private func tile(_ w: Wall, _ at: Int64) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            WallPicture(session: session, wall: w.id, isShown: path.isEmpty)
                .aspectRatio(1.18, contentMode: .fit)
                .clipShape(.rect(cornerRadius: 16, style: .continuous))
                .overlay { RoundedRectangle(cornerRadius: 16, style: .continuous).strokeBorder(Color.hairline) }
                .overlay { if store.cardsOf(w.id).isEmpty { BadgeMark(badge: w.badge, size: 48) } }
                .modifier(ZoomSource(id: w.id, space: space))
            HStack(spacing: 10) {
                BadgeMark(badge: w.badge, size: 28)
                VStack(alignment: .leading, spacing: 2) {
                    Text(Words.title(w.title)).font(.subheadline.weight(.semibold)).lineLimit(1)
                    HStack(spacing: 4) {
                        if w.pinned { Image(systemName: "pin.fill").font(.caption2).accessibilityLabel("Pinned") }
                        Text(Words.ago(Double(at))).font(.caption).lineLimit(1)
                    }
                    .foregroundStyle(Color.muted)
                }
            }
            .padding(.horizontal, 4)
        }
        .foregroundStyle(Color.ink)
        .accessibilityElement(children: .combine)
    }

    private var results: some View {
        VStack(alignment: .leading, spacing: 12) {
            ScrollView(.horizontal) {
                HStack(spacing: 4) {
                    ForEach(Colour.dots, id: \.self) { dot in
                        Button { color = color == dot ? nil : dot } label: {
                            Circle().fill(Color(UIColor(hex: dot))).frame(width: 26, height: 26)
                                .overlay { Circle().strokeBorder(Color.hairline) }
                                .padding(4)
                                .overlay { if color == dot { Circle().strokeBorder(Color.ink, lineWidth: 2) } }
                        }
                        .frame(minWidth: 40, minHeight: 44)
                        .accessibilityLabel("Colour \(dot)")
                        .accessibilityAddTraits(color == dot ? .isSelected : [])
                    }
                }
            }
            .scrollIndicators(.hidden)
            let found = store.find(query, color: color)
            if found.isEmpty { Text("Nothing on any wall.").foregroundStyle(Color.muted).frame(maxWidth: .infinity).padding(.top, 40) }
            LazyVStack(spacing: 8) {
                ForEach(found.prefix(200)) { f in
                    Button {
                        path = [f.card.type == .wall ? Place(wall: f.card.to, card: nil) : Place(wall: f.card.wall, card: f.card.id)]
                    } label: {
                        HStack(spacing: 12) {
                            CardPicture(session: session, card: f.card).frame(width: 56, height: 56).clipShape(.rect(cornerRadius: 10))
                            VStack(alignment: .leading, spacing: 2) {
                                Text(f.said.isEmpty ? Words.name(f.card.type) : f.said).lineLimit(2).multilineTextAlignment(.leading)
                                Text(store.trail(f.card.wall).map { Words.title(store.title($0)) }.joined(separator: " › "))
                                    .font(.caption).foregroundStyle(Color.muted).lineLimit(1)
                            }
                            Spacer(minLength: 0)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity)
                        .background(Color.surface, in: .rect(cornerRadius: 14, style: .continuous))
                        .contentShape(.rect)
                    }
                    .buttonStyle(Pressed())
                }
            }
        }
    }

    /// Something to keep, before one knows where: always under the thumb.
    private var catcher: some View {
        HStack(spacing: 0) {
            Button { capture = .text } label: {
                Text("Keep something…").foregroundStyle(Color.muted).frame(maxWidth: .infinity, minHeight: 52, alignment: .leading).padding(.leading, 20)
                    .contentShape(.rect)
            }
            .accessibilityIdentifier("capture")
            ForEach([Capture.Kind.photo, .camera, .voice]) { kind in
                Button { capture = kind } label: { Image(systemName: kind.symbol).font(.title3).frame(width: 48, height: 52).contentShape(.rect) }
                    .accessibilityLabel(kind.name)
            }
        }
        .padding(.trailing, 8)
        .buttonStyle(Pressed())
        .foregroundStyle(Color.ink)
        .modifier(Glass())
        .frame(maxWidth: 560)
        .padding(.horizontal, 16)
        .padding(.bottom, 8)
    }
}

/// What keeps the walls from being saved, and what one can do about it.
private struct Notices: View {
    let session: Session
    @Environment(AppModel.self) private var model

    var body: some View {
        if session.store.broken { line("This device has no room left: what you change now may be lost.", "externaldrive.badge.exclamationmark") }
        if session.sync.state == .signedOut { line("Signed out. Sign in again in Account to save what is on this device.", "exclamationmark.icloud") }
        if session.sync.state == .noRoom { line("Your server has no space left for pictures and files. New ones wait on this device.", "exclamationmark.icloud") }
        if session.sync.state == .offline { line("Offline. Changes are kept on this device.", "icloud.slash") }
        if model.waiting.refused > 0 { line("The server did not take \(model.waiting.refused) of the things you added.", "exclamationmark.triangle") }
        if model.waiting.coming > 0 { line("\(model.waiting.coming) still on their way to the server", "arrow.up.circle") }
    }

    private func line(_ words: LocalizedStringKey, _ symbol: String) -> some View {
        Label(words, systemImage: symbol)
            .font(.subheadline)
            .padding(.horizontal, 14).padding(.vertical, 10)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(Color.surface, in: .rect(cornerRadius: 12, style: .continuous))
    }
}

/// A wall as it looks from afar.
struct WallPicture: View {
    let session: Session
    let wall: String
    var isShown = true
    @Environment(\.colorScheme) private var scheme
    @Environment(\.displayScale) private var scale
    @State private var image: CGImage?
    private struct Key: Equatable { var version: Int, times: Int, scheme: ColorScheme, size: CGSize, isShown: Bool }

    var body: some View {
        GeometryReader { room in
            ZStack {
                Color.wall
                if let image { Image(decorative: image, scale: scale).resizable().scaledToFill() }
            }
            .frame(width: room.size.width, height: room.size.height)
            .task(id: Key(version: session.store.version, times: session.pictures.come.times, scheme: scheme, size: room.size, isShown: isShown)) {
                guard isShown, room.size.width > 0 else { return }
                if image != nil { try? await Task.sleep(for: .milliseconds(120)) }
                if Task.isCancelled { return }
                let sight = Sight(session.store, wall), colours = Colours(UITraitCollection(userInterfaceStyle: scheme == .dark ? .dark : .light))
                let (w, h) = (Int(room.size.width * scale), Int(room.size.height * scale))
                let (pictures, wall, scale) = (session.pictures, wall, scale)
                let made = await Task.detached(priority: .userInitiated) {
                    Painter.preview(sight, wall, width: w, height: h, pixels: scale, colours, pictures)
                }.value
                if let made, !Task.isCancelled { image = made }
            }
        }
        .accessibilityHidden(true)
    }
}

/// A card made to fit a small square.
struct CardPicture: View {
    let session: Session
    let card: Card
    @Environment(\.colorScheme) private var scheme

    var body: some View {
        let pictures = session.pictures, _ = pictures.come.times
        Canvas { c, size in
            // A short card of words is a little taller here, so that its words are small enough to be read.
            let b = card.box, r = card.picturePart == 0 ? Box(x: b.x, y: b.y, w: b.w, h: max(b.h, b.w * 0.6)) : b
            let z = max(size.width / r.w, size.height / min(r.h, r.w))
            c.withCGContext { g in
                g.scaleBy(x: z, y: z)
                g.translateBy(x: -r.x, y: -r.y)
                let colours = Colours(UITraitCollection(userInterfaceStyle: scheme == .dark ? .dark : .light))
                Painter(g: g, scale: z * 3, colours: colours, pictures: pictures, scene: Sight(session.store, card.wall, only: card)).card(card, r)
            }
        }
        .accessibilityHidden(true)
    }
}

/// Asks for a name.
struct Asks: ViewModifier {
    let title: LocalizedStringKey
    @Binding var name: String?
    let button: LocalizedStringKey
    var isAddress = false
    let done: (String) -> Void
    @State private var text = ""

    func body(content: Content) -> some View {
        content.alert(title, isPresented: Binding(get: { name != nil }, set: { if !$0 { name = nil } })) {
            TextField(isAddress ? "https://" : "Name", text: $text)
                .keyboardType(isAddress ? .URL : .default)
                .textInputAutocapitalization(isAddress ? .never : .sentences)
                .autocorrectionDisabled(isAddress)
            Button(button) { done(text.trimmingCharacters(in: .whitespacesAndNewlines)) }
            Button("Cancel", role: .cancel) {}
        }
        .onChange(of: name) { _, now in if let now { text = now } }
    }
}

/// The bars that float over the walls.
struct Glass: ViewModifier {
    var radius: CGFloat = 26
    func body(content: Content) -> some View {
        #if compiler(>=6.2)
        if #available(iOS 26, *) {
            content.glassEffect(.regular.interactive(), in: .rect(cornerRadius: radius, style: .continuous))
        } else {
            old(content)
        }
        #else
        old(content)
        #endif
    }
    private func old(_ content: Content) -> some View {
        content
            .background(.regularMaterial, in: .rect(cornerRadius: radius, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: radius, style: .continuous).strokeBorder(Color.hairline.opacity(0.7), lineWidth: 0.5) }
            .shadow(color: .black.opacity(0.08), radius: 12, y: 4)
    }
}

struct Pressed: ButtonStyle {
    func makeBody(configuration c: Configuration) -> some View {
        c.label.opacity(c.isPressed ? 0.6 : 1).animation(.easeOut(duration: 0.15), value: c.isPressed)
    }
}

/// A wall opens out of its tile.
private struct Zoomed: ViewModifier {
    let id: String
    let space: Namespace.ID
    func body(content: Content) -> some View {
        if #available(iOS 18, *) { content.navigationTransition(.zoom(sourceID: id, in: space)) } else { content }
    }
}
private struct ZoomSource: ViewModifier {
    let id: String
    let space: Namespace.ID
    func body(content: Content) -> some View {
        if #available(iOS 18, *) { content.matchedTransitionSource(id: id, in: space) } else { content }
    }
}
