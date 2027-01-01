import SwiftUI
import WallCore

/// The first start: the address of one's server, then signing in there. Or the demo, which needs nothing.
struct SetupView: View {
    @Environment(AppModel.self) private var model
    private enum Step: Equatable { case address, signIn, first }
    @State private var step = Step.address
    @State private var address = ""
    @State private var origin = ""
    @State private var email = ""
    @State private var password = ""
    @State private var name = ""
    @State private var code = ""
    @State private var problem = ""
    @State private var isPlain = false
    @State private var busy = false
    @State private var asksCertificate = false
    @State private var choosing = false
    private enum Field { case address, code, name, email, password }
    @FocusState private var field: Field?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Image("Mark").resizable().frame(width: 64, height: 64).accessibilityHidden(true)
                switch step {
                case .address: addressStep
                case .signIn: signInStep
                case .first: firstStep
                }
            }
            .padding(24)
            .frame(maxWidth: 440)
            .frame(maxWidth: .infinity)
            .animation(.smooth(duration: 0.25), value: step)
            .animation(.smooth(duration: 0.2), value: problem)
        }
        .scrollDismissesKeyboard(.interactively)
        .scrollBounceBehavior(.basedOnSize)
        .defaultScrollAnchor(.center)
        .background(Color.wall.ignoresSafeArea())
        .disabled(busy)
        .certificatePicker(isPresented: $choosing, origin: origin) { connect() }
        .onAppear { if address.isEmpty { address = Trial.server ?? model.lastOrigin ?? "" } }
    }

    @ViewBuilder private var addressStep: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("OpenTodo Wall").font(.largeTitle.bold())
            Text("Everything that belongs together, on one wall.").font(.title3).foregroundStyle(Color.muted)
        }
        VStack(alignment: .leading, spacing: 8) {
            Text("The address of your server").font(.subheadline.weight(.medium))
            TextField("wall.example.com", text: $address)
                .keyboardType(.URL)
                .textContentType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.go)
                .focused($field, equals: .address)
                .onSubmit(connect)
                .modifier(Typed())
                .accessibilityIdentifier("address")
                .accessibilityLabel("The address of your server")
        }
        said
        if asksCertificate { Button("Choose a certificate") { choosing = true }.buttonStyle(Wide(.second)) }
        Button("Continue", action: connect)
            .buttonStyle(Wide(.first, busy: busy))
            .disabled(address.trimmingCharacters(in: .whitespaces).isEmpty)
        VStack(spacing: 8) {
            Button("Try the demo", action: demo).buttonStyle(Wide(.second))
            Text("Walls of your own to play with, deleted after a day.").font(.footnote).foregroundStyle(Color.muted)
                .frame(maxWidth: .infinity)
        }
    }

    @ViewBuilder private var signInStep: some View {
        back
        Text("Sign in").font(.largeTitle.bold())
        emailField
        passwordField(.password)
        said
        Button("Sign in", action: signIn).buttonStyle(Wide(.first, busy: busy)).disabled(email.isEmpty || password.isEmpty)
    }

    @ViewBuilder private var firstStep: some View {
        back
        VStack(alignment: .leading, spacing: 8) {
            Text("Make your account").font(.largeTitle.bold())
            Text("The code is in the server’s log, on the line that says “code=”, or it is the one you chose when you installed it.")
                .foregroundStyle(Color.muted)
        }
        labelled("Code") {
            TextField("", text: $code).textInputAutocapitalization(.never).autocorrectionDisabled().focused($field, equals: .code)
                .submitLabel(.next).onSubmit { field = .name }.accessibilityIdentifier("code")
        }
        labelled("Your name") {
            TextField("", text: $name).textContentType(.name).focused($field, equals: .name)
                .submitLabel(.next).onSubmit { field = .email }.accessibilityIdentifier("name")
        }
        emailField
        passwordField(.newPassword)
        said
        Button("Create account", action: signIn).buttonStyle(Wide(.first, busy: busy)).disabled(code.isEmpty || email.isEmpty || password.isEmpty)
    }

    private var back: some View {
        Button {
            (step, problem) = (.address, "")
        } label: {
            Label(URL(string: origin)?.host ?? origin, systemImage: "chevron.left").font(.subheadline)
        }
        .frame(minHeight: 44)
        .accessibilityLabel("Another server")
    }
    private var emailField: some View {
        labelled("Email address") {
            TextField("", text: $email).keyboardType(.emailAddress).textContentType(.username).textInputAutocapitalization(.never)
                .autocorrectionDisabled().focused($field, equals: .email).submitLabel(.next).onSubmit { field = .password }
                .accessibilityIdentifier("email")
        }
    }
    private func passwordField(_ type: UITextContentType) -> some View {
        labelled(type == .newPassword ? "Password, at least 10 characters" : "Password") {
            SecureField("", text: $password).textContentType(Trial.server == nil ? type : nil).focused($field, equals: .password).submitLabel(.go).onSubmit(signIn)
                .accessibilityIdentifier("password")
        }
    }
    private func labelled(_ name: LocalizedStringKey, @ViewBuilder _ content: () -> some View) -> some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(name).font(.subheadline.weight(.medium))
            content().modifier(Typed()).accessibilityLabel(Text(name))
        }
    }

    @ViewBuilder private var said: some View {
        if !problem.isEmpty { Text(problem).font(.subheadline).foregroundStyle(Color.danger) }
        if isPlain, problem.isEmpty {
            Text("This address has no https: whoever is on this network can read along.").font(.subheadline).foregroundStyle(Color(Theme.warningText))
        }
    }

    private func say(_ s: String) {
        problem = s
        UIAccessibility.post(notification: .announcement, argument: s)
    }

    private func run(_ what: @escaping () async throws -> Void) {
        guard !busy else { return }
        (busy, problem, asksCertificate) = (true, "", false)
        Task {
            do { try await what() } catch { say(Words.refusal(error)) }
            busy = false
        }
    }

    private func connect() {
        switch ServerAddress.parse(address) {
        case .invalid: say(String(localized: "Write an address, such as wall.example.com."))
        case .needsHttps(let better): say(String(localized: "Over the internet, Wall needs https. Try \(better)"))
        case .ok(let found, let plain):
            (origin, isPlain) = (found, plain)
            ClientIdentity.wasAsked = false
            run {
                do {
                    let status = try await api.status()
                    if status.demo {
                        let (api, person) = try await api.demo()
                        return await model.enter(api, person, demo: true)
                    }
                    step = status.setup ? .first : .signIn
                    try? await Task.sleep(for: .seconds(0.35))
                    field = status.setup ? .code : .email
                } catch {
                    asksCertificate = ClientIdentity.wasAsked
                    say(asksCertificate
                        ? String(localized: "This server wants to see a certificate of this phone.")
                        : String(localized: "There is no Wall at this address, or it cannot be reached now."))
                }
            }
        }
    }

    private var api: API { API(origin: origin, agent: AppModel.agent) }

    private func signIn() {
        run {
            let (api, person) = step == .first
                ? try await api.setUp(code: code, name: name, email: email, password: password)
                : try await api.signIn(email: email, password: password)
            await model.enter(api, person, demo: false)
        }
    }

    private func demo() {
        run {
            let (api, person) = try await API(origin: Trial.server ?? AppModel.demo, agent: AppModel.agent).demo()
            await model.enter(api, person, demo: true)
        }
    }
}

/// A field to write in.
struct Typed: ViewModifier {
    func body(content: Content) -> some View {
        content
            .padding(.horizontal, 14)
            .frame(minHeight: 50)
            .background(Color.surface, in: .rect(cornerRadius: 12, style: .continuous))
            .overlay { RoundedRectangle(cornerRadius: 12, style: .continuous).strokeBorder(Color.hairline) }
    }
}

/// A button as wide as the page.
struct Wide: ButtonStyle {
    enum Rank { case first, second }
    let rank: Rank
    var busy = false
    @Environment(\.isEnabled) private var isEnabled
    init(_ rank: Rank, busy: Bool = false) { (self.rank, self.busy) = (rank, busy) }

    func makeBody(configuration c: Configuration) -> some View {
        ZStack {
            c.label.font(.body.weight(.semibold)).opacity(busy ? 0 : 1)
            if busy { ProgressView().tint(.white) }
        }
        .frame(maxWidth: .infinity, minHeight: 50)
        .foregroundStyle(rank == .first ? Color.white : .ink)
        .background(rank == .first ? Color.brandAccent : .surface, in: .rect(cornerRadius: 14, style: .continuous))
        .overlay { if rank == .second { RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(Color.hairline) } }
        .opacity(c.isPressed ? 0.7 : isEnabled || busy ? 1 : 0.45)
        .contentShape(.rect)
    }
}
