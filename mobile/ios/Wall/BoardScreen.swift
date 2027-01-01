import SwiftUI
import WallCore

private struct Board: UIViewRepresentable {
    let desk: Desk
    let room: UIEdgeInsets
    func makeUIView(context: Context) -> BoardView { BoardView(desk) }
    func updateUIView(_ v: BoardView, context: Context) { v.room = room }
    static func dismantleUIView(_ v: BoardView, coordinator: ()) { v.close() }
}

/// A wall, and what one does on it.
struct BoardScreen: View {
    let session: Session
    let place: HomeView.Place
    let home: () -> Void
    @State private var desk: Desk
    @State private var capture: Capture.Kind?
    @State private var isPage = false
    @State private var moving = false
    @State private var deletingWall = false
    @State private var finding = false
    @State private var query = ""
    @State private var said = false
    @State private var tray = false
    @Environment(\.horizontalSizeClass) private var across

    init(session: Session, place: HomeView.Place, home: @escaping () -> Void) {
        (self.session, self.place, self.home) = (session, place, home)
        _desk = State(initialValue: Desk(session, wall: place.wall))
    }
    private var store: Store { session.store }

    var body: some View {
        GeometryReader { room in
            ZStack {
                if isPage {
                    PageView(session: session, desk: desk) { card in
                        isPage = false
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { desk.board?.visit(desk.wall, card: card.id) }
                    }
                } else {
                    Board(desk: desk, room: UIEdgeInsets(
                        top: room.safeAreaInsets.top + 64, left: 16, bottom: room.safeAreaInsets.bottom + 76, right: 16))
                        .ignoresSafeArea()
                    if store.cardsOf(desk.wall).isEmpty, desk.writing == nil {
                        VStack(spacing: 20) {
                            Text("Add a note or a picture to begin.").foregroundStyle(Color.muted).allowsHitTesting(false)
                            own
                        }
                    }
                }
                VStack(spacing: 0) {
                    if finding { finder } else { top }
                    Spacer()
                    Told(session: session).padding(.bottom, 8)
                    if !isPage, desk.writing == nil, !finding { bottom }
                }
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
            }
        }
        .ignoresSafeArea(.keyboard)
        .onChange(of: store.version) { desk.board?.changed() }
        .onAppear {
            session.look(at: desk.wall)
            if let card = place.card, store.card(card)?.aside == true {
                tray = true
            } else if let card = place.card { DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { desk.board?.visit(desk.wall, card: card) } }
        }
        .onDisappear { session.look(at: "") }
        // Deleted on another device.
        .onChange(of: store.isOpen(desk.wall)) { _, open in if !open { home() } }
        .animation(.smooth(duration: 0.22), value: desk.selected.isEmpty)
        .animation(.smooth(duration: 0.22), value: desk.writing == nil)
        .animation(.smooth(duration: 0.22), value: desk.pen)
        .animation(.smooth(duration: 0.22), value: finding)
        .sheet(item: $capture) { kind in CaptureView(session: session, kind: kind, wall: desk.wall) { desk.put($0) } }
        .sheet(item: $desk.table) { c in TableEditor(card: c, store: store) }
        .sheet(item: $desk.talking) { c in TalkView(session: session, wall: desk.wall, card: c) }
        .sheet(isPresented: $said) { TalkView(session: session, wall: desk.wall, card: nil) { desk.board?.visit(desk.wall, card: $0) } }
        .sheet(isPresented: $tray) { TraySheet(session: session, desk: desk) { isPage = false } }
        .sheet(isPresented: $moving) { Chooser(store: store, not: desk.chosen) { desk.move(to: $0) } }
        .fullScreenCover(item: $desk.open) { c in Viewer(session: session, card: c, others: store.cardsOf(desk.wall)) }
        .fullScreenCover(item: $desk.cropping) { c in Cropper(pictures: session.pictures, card: c) { desk.crop(c, to: $0) } }
        .modifier(Asks(title: naming.title, name: Binding(get: { naming.name }, set: { if $0 == nil { desk.naming = nil } }), button: "Save", isAddress: desk.naming == .newLink, done: named))
        .confirmationDialog("Delete this wall?", isPresented: $deletingWall, titleVisibility: .visible) {
            Button("Delete", role: .destructive) {
                store.edit { $0.wall(desk.wall, ["gone": .bool(true)]) }
                home()
            }
        } message: { Text("It stays among the deleted walls in Account.") }
        .alert("Too large, or cannot be read", isPresented: Binding(get: { !session.refused.isEmpty }, set: { if !$0 { session.refused = [] } })) {
            Button("OK") {}
        } message: { Text(session.refused.joined(separator: "\n")) }
    }

    // MARK: Names

    private var naming: (title: LocalizedStringKey, name: String?) {
        switch desk.naming {
        case .card(let id):
            guard let c = store.card(id) else { return ("Name", nil) }
            return c.type == .wall ? ("Name of the wall", store.title(c.to)) : ("Name of the section", c.text)
        case .line(let id): return ("Words on the line", store.linesOf(desk.wall).first { $0.id == id }?.text)
        case .newWall: return ("New wall", "")
        case .newZone: return ("New section", "")
        case .newColumn: return ("New column", "")
        case .newLink: return ("Address of the page", UIPasteboard.general.hasURLs ? UIPasteboard.general.url?.absoluteString ?? "" : "")
        case nil: return ("Name", nil)
        }
    }
    private func named(_ name: String) {
        let asked = desk.naming, near = desk.board?.centre ?? Point(x: 0, y: 0)
        switch asked {
        case .card(let id):
            guard let c = store.card(id) else { return }
            store.edit { d in if c.type == .wall { d.wall(c.to, ["title": .string(name)]) } else { d.card(id, ["text": .string(name)]) } }
        case .line(let id): store.edit { $0.line(id, ["text": .string(name)]) }
        case .newWall: show(store.placeWall(name, on: desk.wall, near: near))
        case .newZone: show(store.placeZone(name, around: desk.chosen, on: desk.wall, near: near))
        case .newColumn: desk.newColumn(name)
        case .newLink:
            let address = name.contains("://") ? name : "https://\(name)"
            if !name.isEmpty, URL(string: address) != nil { desk.put([["type": .string("link"), "url": .string(address)]]) }
        case nil: break
        }
    }
    private func show(_ id: String) {
        desk.select([id])
        desk.board?.reveal([id])
    }

    // MARK: Above

    private var top: some View {
        HStack(spacing: 8) {
            Button {
                if isPage, let up = store.door(desk.wall)?.wall { desk.went(up) } else if isPage || desk.board?.leave() != true { home() }
            } label: {
                Image(systemName: "chevron.left").font(.body.weight(.semibold)).frame(width: 48, height: 48).contentShape(.rect)
            }
            .modifier(Glass(radius: 24))
            .accessibilityLabel("Back").accessibilityIdentifier("back")
            title
            Spacer(minLength: 0)
            People(all: session.sync.people.filter { $0.id != session.sync.window }, wall: desk.wall) { p in
                if store.isOpen(p.wall) { desk.board?.visit(p.wall) }
            }
            HStack(spacing: 0) {
                key("arrow.uturn.backward", "Undo") { desk.undo() }.disabled(!store.canUndo).opacity(store.canUndo ? 1 : 0.35)
                key("arrow.uturn.forward", "Redo") { desk.redo() }.disabled(!store.canRedo).opacity(store.canRedo ? 1 : 0.35)
            }
            .modifier(Glass(radius: 24))
        }
        .buttonStyle(Pressed())
        .foregroundStyle(Color.ink)
        .tint(.ink)
    }

    private var title: some View {
        Menu {
            let up = store.trail(desk.wall).dropLast()
            if !up.isEmpty {
                Section {
                    ForEach(Array(up), id: \.self) { id in
                        Button { isPage = false; desk.board?.visit(id) } label: {
                            Label { Text(Words.title(store.title(id))) } icon: { (store.state.walls[id]?.badge ?? .unknown).picture() }
                        }
                    }
                }
            }
            Section {
                Button(isPage ? "See as a wall" : "See as a page", systemImage: isPage ? "square.on.square" : "doc.plaintext") { isPage.toggle() }
                if !isPage {
                    Button("The whole wall", systemImage: "arrow.down.right.and.arrow.up.left") { desk.board?.fit() }
                    Button("Search", systemImage: "magnifyingglass") { finding = true }
                    Menu("Tidy up", systemImage: "square.grid.2x2") {
                        Button("In reading order") { desk.select([]); desk.tidy() }
                        Button("By colour") { desk.select([]); desk.tidy(.colour) }
                    }
                }
                Button("Comments", systemImage: "bubble") { said = true }
                let waiting = store.asideOf(desk.wall).count
                let unsorted = String(localized: "Unsorted")
                Button(waiting == 0 ? unsorted : "\(unsorted) (\(waiting))", systemImage: "tray") { tray = true }
            }
            Section {
                Button("Rename", systemImage: "pencil") { renaming = store.title(desk.wall) }
                Button("Colour and symbol", systemImage: "paintpalette") { looking = true }
                Button("Open in the browser", systemImage: "safari") {
                    if let url = URL(string: "\(session.api.origin)/w/\(desk.wall)") { UIApplication.shared.open(url) }
                }
                if store.door(desk.wall) == nil {
                    if store.state.walls[desk.wall]?.template == true {
                        Button("New wall from this", systemImage: "plus.square.on.square") { begin(desk.wall) }
                    } else {
                        Button("Save as a template", systemImage: "square.grid.3x1.folder.badge.plus") { session.saveTemplate(desk.wall) }
                    }
                }
                if store.door(desk.wall) == nil { Button("Delete this wall", systemImage: "trash", role: .destructive) { deletingWall = true } }
            }
            Section { Label(Words.sync(session.sync.state).words, systemImage: Words.sync(session.sync.state).symbol) }
        } label: {
            HStack(spacing: 8) {
                BadgeMark(badge: store.state.walls[desk.wall]?.badge ?? .unknown, size: 24)
                Text(Words.title(store.title(desk.wall))).font(.body.weight(.semibold)).lineLimit(1)
                if session.sync.state == .offline || session.sync.state == .signedOut {
                    Image(systemName: Words.sync(session.sync.state).symbol).font(.footnote).foregroundStyle(Color.muted)
                }
                Image(systemName: "chevron.down").font(.caption2.weight(.bold)).foregroundStyle(Color.muted)
            }
            .padding(.horizontal, 16)
            .frame(height: 48)
            .contentShape(.rect)
        }
        .modifier(Glass(radius: 24))
        .accessibilityIdentifier("wall menu")
        .sheet(isPresented: $looking) { LookSheet(store: store, wall: desk.wall) }
        .modifier(Asks(title: "Name of the wall", name: $renaming, button: "Save") { name in
            store.edit { $0.wall(desk.wall, ["title": .string(name)]) }
        })
    }
    @State private var renaming: String?
    @State private var looking = false

    /// The person's own templates, on an empty wall.
    @ViewBuilder private var own: some View {
        let all = store.templates().filter { $0.id != store.trail(desk.wall).first }
        if !all.isEmpty {
            let row = HStack(spacing: 12) { ForEach(all) { ready($0) } }.padding(.horizontal, 24)
            ViewThatFits(in: .horizontal) {
                row
                ScrollView(.horizontal) { row }.scrollIndicators(.hidden)
            }
        }
    }
    private func ready(_ t: WallCore.Wall) -> some View {
        Button {
            let title = store.title(desk.wall)
            store.begin(desk.wall, from: t.id, named: title.isEmpty || title == String(localized: "New wall"))
            desk.board?.fit()
            Haptic.done()
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                WallPicture(session: session, wall: t.id).frame(width: 148, height: 112).clipShape(.rect(cornerRadius: 12, style: .continuous))
                    .overlay { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.hairline) }
                HStack(spacing: 8) {
                    BadgeMark(badge: t.badge, size: 22)
                    Text(Words.title(t.title)).font(.subheadline.weight(.semibold)).lineLimit(1)
                }
            }
            .frame(width: 148).foregroundStyle(Color.ink).contentShape(.rect)
        }
        .buttonStyle(Pressed()).accessibilityLabel("Begin from \(Words.title(t.title))")
    }
    private func begin(_ template: String) {
        let id = session.copy(template)
        if let board = desk.board { board.visit(id) } else { desk.went(id) }
    }

    private var finder: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(Color.muted)
            TextField("A word, or a colour", text: $query).autocorrectionDisabled().submitLabel(.search)
                .onChange(of: query) { _, now in
                    desk.found = now.trimmingCharacters(in: .whitespaces).isEmpty ? nil : Set(store.find(now).map(\.card).filter { $0.wall == desk.wall && !$0.aside }.map(\.id))
                }
            if let n = desk.found?.count { Text("\(n)").foregroundStyle(Color.muted).monospacedDigit() }
            Button("Close", systemImage: "xmark") { (finding, query, desk.found) = (false, "", nil) }.labelStyle(.iconOnly).frame(width: 44, height: 48)
        }
        .foregroundStyle(Color.ink)
        .padding(.leading, 16)
        .modifier(Glass(radius: 24))
        .frame(maxWidth: 560)
    }

    // MARK: Below

    private func key(_ symbol: String, _ name: LocalizedStringKey, on: Bool = false, _ act: @escaping () -> Void) -> some View {
        Button(action: act) { icon(symbol, on: on) }.accessibilityLabel(name)
    }
    private func icon(_ symbol: String, on: Bool = false) -> some View {
        Image(systemName: symbol).font(.system(size: 19, weight: .medium)).frame(width: 48, height: 52)
            .foregroundStyle(on ? Color.accentText : .ink).contentShape(.rect)
    }

    @ViewBuilder private var bottom: some View {
        Group {
            if desk.pen {
                pens
            } else if let line = desk.line {
                let now = desk.lineNow
                HStack(spacing: 0) {
                    key("character.cursor.ibeam", "Words on the line") { desk.naming = .line(line) }
                    paints(Ink.colours.map { ($0, Names.ink($0)) }, Theme.inks, Theme.text) { desk.drawLine("color", $0) }
                    Button { desk.drawLine("style", now?.style == "dashed" ? "" : "dashed") } label: {
                        Path { p in p.move(to: CGPoint(x: 1, y: 10)); p.addLine(to: CGPoint(x: 21, y: 10)) }
                            .stroke(style: StrokeStyle(lineWidth: 2.4, lineCap: .round, dash: [4, 5])).frame(width: 22, height: 20)
                            .frame(width: 48, height: 52).contentShape(.rect)
                            .foregroundStyle(now?.style == "dashed" ? Color.accentText : .ink)
                    }
                    .accessibilityLabel("Dashed").accessibilityAddTraits(now?.style == "dashed" ? .isSelected : [])
                    switch now?.ends ?? "" {
                    case "both": key("arrow.left.and.right", "Two arrows") { desk.drawLine("ends", "none") }
                    case "none": key("minus", "No arrows") { desk.drawLine("ends", "") }
                    default: key("arrow.right", "One arrow") { desk.drawLine("ends", "both") }
                    }
                    key("arrow.left.arrow.right", "The other way") { desk.turnLine() }
                    key("trash", "Delete") { desk.remove() }
                }
            } else if !desk.selected.isEmpty {
                chosen
            } else {
                tools
            }
        }
        .buttonStyle(Pressed())
        .tint(.ink)
        .modifier(Glass())
        .transition(.opacity.combined(with: .offset(y: 8)))
    }

    /// The colours, the lines and the rubber.
    private var pens: some View {
        HStack(spacing: 0) {
            ForEach(Ink.colours, id: \.self) { color in
                let isOn = desk.ink.color == color && !desk.ink.rubs
                Button { (desk.ink.color, desk.ink.rubs) = (color, false) } label: {
                    Circle().fill(Color(Theme.inks[color] ?? Theme.text)).frame(width: 24, height: 24)
                        .padding(4).overlay { if isOn { Circle().strokeBorder(Color.ink, lineWidth: 2) } }
                        .frame(maxWidth: 40, minHeight: 52).contentShape(.rect)
                }
                .accessibilityLabel(Names.ink(color)).accessibilityAddTraits(isOn ? .isSelected : [])
            }
            Menu {
                Picker("Line", selection: $desk.ink.stroke) {
                    ForEach(Ink.strokes, id: \.self) { Text(Names.stroke($0)).tag($0) }
                }
            } label: { icon(desk.ink.stroke == "marker" ? "highlighter" : "pencil.tip", on: !desk.ink.rubs) }
            .accessibilityLabel("Line")
            key("eraser", "Eraser", on: desk.ink.rubs) { desk.ink.rubs.toggle() }.accessibilityAddTraits(desk.ink.rubs ? .isSelected : [])
            key("checkmark", "Done", on: true) { desk.pen = false }
        }
        .padding(.horizontal, 8)
    }

    private var tools: some View {
        HStack(spacing: 0) {
            key("note.text", "Note") { desk.write(.note) }.accessibilityIdentifier("note")
            key("checklist", "List") { desk.write(.todo) }
            key("photo", "Photo") { capture = .photo }
            key("scribble.variable", "Draw") { desk.pen = true }
            Menu {
                if UIPasteboard.general.numberOfItems > 0 {
                    Button("Paste", systemImage: "doc.on.clipboard") { desk.paste() }
                    Divider()
                }
                Button("Camera", systemImage: "camera") { capture = .camera }
                Button("Voice", systemImage: "mic") { capture = .voice }
                Button("File", systemImage: "paperclip") { capture = .file }
                Button("Link", systemImage: "link") { desk.naming = .newLink }
                Divider()
                Button("Headline", systemImage: "textformat.size") { desk.write(.heading) }
                Button("Table", systemImage: "tablecells") { desk.newTable() }
                Button("Task", systemImage: "circle") { desk.write(.task) }
                Divider()
                Button("Section", systemImage: "rectangle.dashed") { desk.naming = .newZone }
                Button("Column", systemImage: "rectangle.grid.1x2") { desk.naming = .newColumn }
                Button("Wall", systemImage: "square.on.square") { desk.naming = .newWall }
            } label: { icon("plus") }
            .accessibilityLabel("Add").accessibilityIdentifier("add")
        }
        .padding(.horizontal, 6)
    }

    private var chosen: some View {
        let cards = desk.chosen, one = cards.count == 1 ? cards.first : nil, isLocked = cards.allSatisfy(\.locked)
        return HStack(spacing: 0) {
            if let one {
                switch one.type {
                case .wall: key("arrow.up.right.square", "Open") { desk.enter(one) }
                case .image, .file: key("eye", "Open") { desk.enter(one) }
                case .link: if let url = URL(string: one.url) { key("safari", "Open its page") { UIApplication.shared.open(url) } }
                case .note, .task, .table, .zone: key("pencil", "Edit") { desk.enter(one) }.disabled(one.locked).opacity(one.locked ? 0.35 : 1)
                default: EmptyView()
                }
                if one.type != .zone { key("bubble", "Comment") { desk.talking = one } }
            } else {
                Text("\(cards.count)").font(.body.weight(.semibold)).monospacedDigit().padding(.leading, 18).padding(.trailing, 6)
                key("square.grid.2x2", "Tidy up") { desk.tidy() }
            }
            if cards.contains(where: { $0.type == .note && $0.size != "big" && !$0.locked }) {
                paints([("", "White"), ("yellow", "Yellow"), ("blue", "Blue"), ("green", "Green"), ("pink", "Pink")], Theme.papers, Theme.surface) { desk.colour(.note, $0) }
            } else if cards.contains(where: { $0.type == .ink && !$0.locked }) {
                paints(Ink.colours.map { ($0, Names.ink($0)) }, Theme.inks, Theme.text) { desk.colour(.ink, $0) }
            }
            if desk.column != nil {
                key("plus", "Add a note") { desk.write(.note) }.accessibilityIdentifier("add here")
            } else {
                key("plus.square.on.square", "Duplicate") { desk.duplicate() }
            }
            Menu {
                Section {
                    Button("Copy", systemImage: "doc.on.doc") { desk.clip(cut: false) }
                    if !isLocked { Button("Cut", systemImage: "scissors") { desk.clip(cut: true) } }
                    if desk.column != nil { Button("Duplicate", systemImage: "plus.square.on.square") { desk.duplicate() } }
                    if cards.count > 1 {
                        Menu("Arrange", systemImage: "align.horizontal.left") {
                            ForEach(Align.allCases, id: \.self) { how in
                                Button(Names.align(how).name, systemImage: Names.align(how).symbol) { desk.align(how) }
                            }
                        }
                    }
                    Button("To the front", systemImage: "square.3.layers.3d.top.filled") { desk.layer(front: true) }
                    Button("To the back", systemImage: "square.3.layers.3d.bottom.filled") { desk.layer(front: false) }
                    Button(isLocked ? "Unlock" : "Lock", systemImage: isLocked ? "lock.open" : "lock") { desk.lock() }
                }
                Button("To another wall", systemImage: "arrow.right.square") { moving = true }
                if desk.free.contains(where: { $0.type != .zone && $0.type != .wall }) {
                    Button("Put aside", systemImage: "tray.and.arrow.down") { desk.putAside() }
                }
                let pages = desk.pages
                if !pages.isEmpty {
                    let shown = pages.allSatisfy { !$0.picture.isEmpty }
                    Button(shown ? "Hide its picture" : "Show its picture", systemImage: "photo") { desk.showPages() }
                }
                if one?.type != .zone {
                    Button("Section around it", systemImage: "rectangle.dashed") { desk.naming = .newZone }
                    Button("Column of it", systemImage: "rectangle.grid.1x2") { desk.naming = .newColumn }
                }
                if let one {
                    if one.type == .wall { Button("Rename", systemImage: "pencil") { desk.naming = .card(one.id) } }
                    if one.type == .zone, !one.locked {
                        Button(one.isColumn ? "Make it a section" : "Make it a column", systemImage: one.isColumn ? "rectangle.dashed" : "rectangle.grid.1x2") { desk.turn() }
                    }
                    if one.hasPicture, !one.locked { Button("Caption", systemImage: "text.below.photo") { desk.begin(one.id, fresh: false) } }
                    if one.type == .image, !one.locked { Button("Crop", systemImage: "crop") { desk.cropping = one } }
                    ForEach(one.links.prefix(5), id: \.self) { link in
                        if let url = URL(string: link) { Button(url.host() ?? link, systemImage: "safari") { UIApplication.shared.open(url) } }
                    }
                    if one.type == .link { Button("Edit", systemImage: "pencil") { desk.enter(one) } }
                    if one.type == .image, !one.colors.isEmpty { Button("Take its colours", systemImage: "eyedropper") { desk.palette() } }
                    if one.type == .note, !tasksIn(one.text).tasks.isEmpty { Button("Make tasks", systemImage: "checklist") { desk.makeTasks() } }
                }
            } label: { icon("ellipsis") }
            .accessibilityLabel("More")
            key("trash", "Delete") { desk.remove() }.accessibilityIdentifier("delete")
        }
        .padding(.horizontal, 6)
    }

    private func paints(_ all: [(String, LocalizedStringKey)], _ paints: [String: UIColor], _ plain: UIColor, _ choose: @escaping (String) -> Void) -> some View {
        Menu {
            ForEach(all, id: \.0) { c, name in
                Button { choose(c) } label: { Label { Text(name) } icon: { Image(uiImage: Self.dot(paints[c] ?? plain)) } }
            }
        } label: { icon("paintpalette") }
        .accessibilityLabel("Colour")
    }

    private static func dot(_ color: UIColor) -> UIImage {
        UIGraphicsImageRenderer(size: CGSize(width: 22, height: 22)).image { c in
            color.setFill()
            let r = CGRect(x: 1, y: 1, width: 20, height: 20)
            c.cgContext.fillEllipse(in: r)
            Theme.muted.setStroke()
            c.cgContext.strokeEllipse(in: r)
        }.withRenderingMode(.alwaysOriginal)
    }
}

/// What the inks, the lines and the ways to arrange are called.
private enum Names {
    static func ink(_ color: String) -> LocalizedStringKey {
        switch color {
        case "red": "Red"
        case "orange": "Orange"
        case "green": "Green"
        case "blue": "Blue"
        case "purple": "Purple"
        default: "Ink"
        }
    }
    static func stroke(_ stroke: String) -> LocalizedStringKey {
        switch stroke {
        case "fine": "Fine"
        case "broad": "Broad"
        case "marker": "Highlighter"
        default: "Medium"
        }
    }
    static func align(_ how: Align) -> (name: LocalizedStringKey, symbol: String) {
        switch how {
        case .left: ("Align left", "align.horizontal.left")
        case .centre: ("Align centres", "align.horizontal.center")
        case .right: ("Align right", "align.horizontal.right")
        case .top: ("Align top", "align.vertical.top")
        case .middle: ("Align middles", "align.vertical.center")
        case .bottom: ("Align bottom", "align.vertical.bottom")
        case .across: ("Same room across", "distribute.horizontal.center")
        case .down: ("Same room down", "distribute.vertical.center")
        }
    }
}

/// Who else is here; the ones on another wall are paler.
private struct People: View {
    let all: [Onlooker]
    let wall: String
    let go: (Onlooker) -> Void

    var body: some View {
        HStack(spacing: -8) {
            ForEach(all.prefix(3)) { p in
                Button { go(p) } label: {
                    Text(p.name.prefix(1).uppercased()).font(.footnote.weight(.bold)).frame(width: 30, height: 30)
                        .background(Color.accentSoft, in: .circle).overlay { Circle().strokeBorder(Color.wall, lineWidth: 2) }
                        .frame(width: 34, height: 48)
                }
                .opacity(p.wall == wall ? 1 : 0.5)
                .accessibilityLabel(p.name)
            }
        }
    }
}

/// Another wall to put things on.
struct Chooser: View {
    let store: Store
    var not: [Card] = []
    let done: (String) -> Void
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List(places) { p in
                Button {
                    done(p.id)
                    dismiss()
                } label: { PlaceRow(place: p) }
            }
            .navigationTitle("To another wall").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
        .presentationDetents([.medium, .large])
    }

    private var places: [Destination.Place] {
        // Not into the walls that are moved themselves.
        var skip = Set(not.filter { $0.type == .wall }.map(\.to))
        if let here = not.first?.wall { skip.insert(here) }
        var all: [Destination.Place] = [], seen = Set<String>()
        let moved = Set(not.filter { $0.type == .wall }.map(\.to))
        func put(_ wall: String, _ path: [String]) {
            guard !moved.contains(wall), seen.insert(wall).inserted, store.state.walls[wall]?.gone == false else { return }
            let title = store.title(wall)
            if !skip.contains(wall) { all.append(.init(id: wall, title: title, path: path, icon: store.state.walls[wall]?.icon, color: store.state.walls[wall]?.color)) }
            for c in store.cardsOf(wall) where c.type == .wall { put(c.to, path + [title]) }
        }
        for w in store.recent() { put(w.wall.id, []) }
        return all
    }
}
