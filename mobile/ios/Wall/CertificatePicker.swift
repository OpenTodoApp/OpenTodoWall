import SwiftUI
import UniformTypeIdentifiers

/// Choosing the certificate a server asks for: the `.p12` file, then its password.
struct CertificatePicker: ViewModifier {
    @Binding var isPresented: Bool
    let origin: String
    let done: () -> Void

    @State private var file: Data?
    @State private var asking = false
    @State private var failed = false
    @State private var password = ""
    @State private var message = ""

    func body(content: Content) -> some View {
        content
            .fileImporter(isPresented: $isPresented, allowedContentTypes: [.pkcs12]) { result in
                guard case .success(let url) = result else { return }
                file = read(url)
                password = ""
                message = String(localized: "The one of the .p12 file. Wall does not keep it.")
                if file == nil { failed = true } else { asking = true }
            }
            .alert(String(localized: "Certificate password"), isPresented: $asking) {
                SecureField(String(localized: "Certificate password"), text: $password)
                Button(String(localized: "Use certificate")) { use() }
                Button(String(localized: "Cancel"), role: .cancel) { file = nil }
            } message: {
                Text(message)
            }
            .alert(String(localized: "This file is not a certificate with its key."), isPresented: $failed) {
                Button(String(localized: "OK"), role: .cancel) {}
            }
    }

    private func read(_ url: URL) -> Data? {
        let scoped = url.startAccessingSecurityScopedResource()
        defer { if scoped { url.stopAccessingSecurityScopedResource() } }
        // A certificate is a few kilobytes: anything large is another file.
        guard let size = try? url.resourceValues(forKeys: [.fileSizeKey]).fileSize, size < 1_000_000 else { return nil }
        return try? Data(contentsOf: url)
    }

    private func use() {
        guard let file else { return }
        do {
            try ClientIdentity.keep(file, password: password, for: origin)
            self.file = nil
            password = ""
            done()
        } catch {
            password = ""
            let wrong = error as? ClientIdentity.Problem == .password
            if wrong { message = String(localized: "Wrong password, or a file made in a way iPhone cannot read.") } else { self.file = nil }
            // Once this alert has closed.
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { if wrong { asking = true } else { failed = true } }
        }
    }
}

extension View {
    func certificatePicker(isPresented: Binding<Bool>, origin: String, done: @escaping () -> Void) -> some View {
        modifier(CertificatePicker(isPresented: isPresented, origin: origin, done: done))
    }
}
