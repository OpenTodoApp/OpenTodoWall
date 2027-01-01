import SwiftUI
import WallCore

/// What was said about the cards of a wall, or about one.
struct TalkView: View {
    let session: Session
    let wall: String
    let card: Card?
    var go: ((String) -> Void)?
    @Environment(\.dismiss) private var dismiss
    @State private var text = ""
    @State private var showsSettled = false
    @FocusState private var writes: Bool
    private var store: Store { session.store }

    var body: some View {
        NavigationStack {
            let all = store.commentsOf(wall).filter { card == nil || $0.card == card?.id }
            let (open, settled) = (all.filter { !$0.done }, all.filter(\.done))
            List {
                if all.isEmpty { Text(card == nil ? "Select a card to talk about it." : "Nobody said anything yet.").foregroundStyle(Color.muted) }
                ForEach(threads(open), id: \.card.id) { th in
                    Section {
                        ForEach(th.all) { row($0) }
                    } header: {
                        if card == nil {
                            Button { dismiss(); go?(th.card.id) } label: { Text(Words.spoken(th.card, store)).lineLimit(1) }.textCase(nil)
                        }
                    }
                }
                if !settled.isEmpty {
                    Section {
                        Button(showsSettled ? "Hide what is settled" : "Settled (\(settled.count))") { withAnimation { showsSettled.toggle() } }
                        if showsSettled { ForEach(settled) { row($0) } }
                    }
                }
            }
            .navigationTitle("Comments").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } }
                if card != nil, !open.isEmpty {
                    ToolbarItem(placement: .topBarLeading) {
                        Button("Settle", systemImage: "checkmark.circle") { store.edit { d in for c in open { d.comment(c.id, ["done": .bool(true)]) } } }
                    }
                }
            }
            .safeAreaInset(edge: .bottom) { if card != nil { say } }
        }
        .presentationDetents([.medium, .large])
    }

    private func threads(_ all: [Comment]) -> [(card: Card, all: [Comment])] {
        Dictionary(grouping: all, by: \.card).compactMap { id, all in store.card(id).map { ($0, all) } }
            .sorted { ($0.all.last?.when ?? 0) > ($1.all.last?.when ?? 0) }
    }

    private func row(_ c: Comment) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(c.by.isEmpty ? String(localized: "Guest") : c.by).font(.subheadline.weight(.semibold))
                Text(Words.ago(c.when)).font(.caption).foregroundStyle(Color.muted)
            }
            Text(c.text)
        }
        .swipeActions {
            Button("Delete", systemImage: "trash", role: .destructive) { store.edit { $0.comment(c.id, ["gone": .bool(true)]) } }
            Button(c.done ? "Reopen" : "Settle", systemImage: "checkmark") { store.edit { $0.comment(c.id, ["done": .bool(!c.done)]) } }
        }
    }

    private var say: some View {
        HStack(alignment: .bottom, spacing: 8) {
            TextField("Say something", text: $text, axis: .vertical).lineLimit(1...5).focused($writes).padding(.vertical, 12)
            Button("Send", systemImage: "arrow.up.circle.fill", action: send).labelStyle(.iconOnly).font(.title).frame(width: 44, height: 46)
                .disabled(trimmed.isEmpty)
        }
        .padding(.leading, 18).padding(.trailing, 4)
        .modifier(Glass(radius: 24))
        .padding(.horizontal, 12).padding(.bottom, 8)
    }
    private var trimmed: String { text.trimmingCharacters(in: .whitespacesAndNewlines) }
    private func send() {
        guard let card, !trimmed.isEmpty else { return }
        store.edit { d in
            d.add(.comment, [
                "wall": .string(wall), "card": .string(card.id), "text": .string(trimmed), "by": .string(session.person.name),
                "when": .number((Date().timeIntervalSince1970 * 1000).rounded()), "done": .bool(false), "gone": .bool(false),
            ])
        }
        text = ""
        Haptic.tick()
    }
}

/// Writes a table, a cell after another.
struct TableEditor: View {
    let card: Card
    let store: Store
    @Environment(\.dismiss) private var dismiss
    @State private var rows: TableText.Rows
    private struct Spot: Hashable { var row: Int, column: Int }
    @FocusState private var at: Spot?

    init(card: Card, store: Store) {
        (self.card, self.store) = (card, store)
        let all = TableText.rowsOf(card.text)
        _rows = State(initialValue: all.isEmpty ? [["", ""], ["", ""]] : all)
    }
    private var columns: Int { rows.map(\.count).max() ?? 0 }

    var body: some View {
        NavigationStack {
            ScrollView([.horizontal, .vertical]) {
                Grid(alignment: .topLeading, horizontalSpacing: 1, verticalSpacing: 1) {
                    ForEach(rows.indices, id: \.self) { r in
                        GridRow {
                            ForEach(0..<columns, id: \.self) { c in
                                TextField("", text: cell(r, c), axis: .vertical)
                                    .font(r == 0 ? .body.weight(.semibold) : .body)
                                    .focused($at, equals: Spot(row: r, column: c))
                                    .padding(.horizontal, 12).padding(.vertical, 11)
                                    .frame(width: 150, alignment: .topLeading)
                                    .frame(minHeight: 44, maxHeight: .infinity, alignment: .topLeading)
                                    .background(Color.surface)
                                    .contentShape(.rect)
                                    .onTapGesture { at = Spot(row: r, column: c) }
                                    .accessibilityLabel("Row \(r + 1), column \(c + 1)")
                            }
                        }
                    }
                }
                .background(Color.hairline)
                .clipShape(.rect(cornerRadius: 12))
                .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(Color.hairline) }
                .padding(16)
            }
            .defaultScrollAnchor(.topLeading)
            .background(Color.wall.ignoresSafeArea())
            .navigationTitle("Table").navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) { Button("Done", action: keep) }
                ToolbarItemGroup(placement: .bottomBar) {
                    Button("Add a row", systemImage: "rectangle.split.1x2") {
                        rows.insert(Array(repeating: "", count: columns), at: min(rows.count, (at?.row ?? rows.count - 1) + 1))
                    }
                    .disabled(rows.count >= TableText.rows)
                    Button("Add a column", systemImage: "rectangle.split.2x1") {
                        let c = min(columns, (at?.column ?? columns - 1) + 1)
                        rows = rows.map { row in
                            var row = row + Array(repeating: "", count: columns - row.count)
                            row.insert("", at: c)
                            return row
                        }
                    }
                    .disabled(columns >= TableText.columns)
                    Spacer()
                    Menu("Delete", systemImage: "trash") {
                        Button("Delete the row", role: .destructive) { if let at, rows.count > 1 { rows.remove(at: at.row) } }
                        Button("Delete the column", role: .destructive) {
                            if let at, columns > 1 { rows = rows.map { $0.indices.contains(at.column) ? $0.without(at.column) : $0 } }
                        }
                    }
                    .disabled(at == nil)
                }
            }
        }
        .interactiveDismissDisabled(TableText.textOf(rows) != TableText.textOf(TableText.rowsOf(card.text)))
    }

    private func cell(_ r: Int, _ c: Int) -> Binding<String> {
        Binding {
            rows.indices.contains(r) && rows[r].indices.contains(c) ? rows[r][c] : ""
        } set: { new in
            guard rows.indices.contains(r) else { return }
            while rows[r].count <= c { rows[r].append("") }
            rows[r][c] = new.replacingOccurrences(of: "\n", with: " ").replacingOccurrences(of: "\t", with: " ")
        }
    }

    private func keep() {
        let text = TableText.textOf(rows)
        if text != card.text { store.edit { $0.card(card.id, ["text": .string(text)]) } }
        dismiss()
    }
}

extension Array {
    fileprivate func without(_ i: Int) -> Array {
        var a = self
        a.remove(at: i)
        return a
    }
}

/// The server, this phone, and what there is to know.
struct AccountView: View {
    let session: Session
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var unsent = 0
    @State private var leaving = false
    private var store: Store { session.store }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    LabeledContent(session.person.name) { Text(session.isDemo ? "Demo" : "") }.font(.headline)
                    LabeledContent("Server", value: URL(string: session.api.origin)?.host ?? session.api.origin)
                    Label(Words.sync(session.sync.state).words, systemImage: Words.sync(session.sync.state).symbol)
                    if unsent > 0 { Text("\(unsent) changes wait for the server").foregroundStyle(Color.muted) }
                }
                let deleted = store.deleted()
                if !deleted.isEmpty {
                    Section {
                        NavigationLink("Deleted walls") {
                            List(deleted) { w in
                                LabeledContent(Words.title(w.title)) {
                                    Button("Restore") { store.edit { $0.wall(w.id, ["gone": .bool(false)]) } }.buttonStyle(.borderless)
                                }
                            }
                            .navigationTitle("Deleted walls")
                        }
                    }
                }
                Section {
                    if let url = URL(string: session.api.origin) { Link("Open Wall in the browser", destination: url) }
                    Link("Guide", destination: URL(string: "https://wall.open-todo.app/docs/")!)
                    Link("Report a problem", destination: URL(string: "https://github.com/OpenTodoApp/OpenTodoWall/issues")!)
                    Link("Source code", destination: URL(string: "https://github.com/OpenTodoApp/OpenTodoWall")!)
                } footer: {
                    Text("OpenTodo Wall \(Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "") · AGPL-3.0")
                }
                Section {
                    Button("Sign out", role: .destructive) { leaving = true }
                } footer: {
                    Text("Signing out takes the walls off this phone. They stay on the server.")
                }
            }
            .navigationTitle("Account").navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
            .confirmationDialog("Sign out?", isPresented: $leaving, titleVisibility: .visible) {
                Button(unsent > 0 ? "Delete them and sign out" : "Sign out", role: .destructive) { Task { await model.leave() } }
            } message: {
                if unsent > 0 { Text("Some changes have not reached the server yet. Signing out deletes them from this device.") }
            }
            .task(id: store.version) { unsent = (try? await store.kept.waits()) ?? 0 }
        }
    }
}
