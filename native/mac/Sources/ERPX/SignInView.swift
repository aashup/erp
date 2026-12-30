import ERPCore
import SwiftUI

struct SignInView: View {
    @Environment(Engine.self) private var engine
    @State private var email = ""
    @State private var password = ""
    @State private var problem: String?
    @State private var isBusy = false
    @State private var isChangingServer = false
    @FocusState private var isEmailFocused: Bool

    var body: some View {
        VStack(spacing: 20) {
            Image(nsImage: NSApp.applicationIconImage).resizable().frame(width: 84, height: 84).accessibilityHidden(true)
            Text(verbatim: "ERP X").font(.largeTitle.bold())
            Text(tr("Works offline. Sales are sent when the server can be reached.")).foregroundStyle(.secondary)

            Form {
                TextField(tr("Email"), text: $email).textContentType(.username).focused($isEmailFocused)
                SecureField(tr("Password"), text: $password).textContentType(.password)
                LabeledContent(tr("Server address")) {
                    HStack {
                        Text(engine.server).textSelection(.enabled)
                        Button(tr("Change")) { isChangingServer = true }
                    }
                }
                LanguagePicker()
                AppearancePicker()
            }
            .formStyle(.grouped)
            .scrollDisabled(true)
            .fixedSize(horizontal: false, vertical: true)

            if let text = problem ?? (engine.sessionEnded ? tr("Your session has ended. Please sign in again.") : nil) {
                Label(text, systemImage: "exclamationmark.triangle.fill").foregroundStyle(.red)
            }
            Button(action: signIn) {
                Text(isBusy ? tr("Signing in…") : tr("Sign In")).frame(maxWidth: .infinity)
            }
            .buttonStyle(.borderedProminent)
            .controlSize(.large)
            .keyboardShortcut(.defaultAction)
            .disabled(isBusy || email.isEmpty || password.isEmpty)
            .padding(.horizontal, 20)
        }
        .frame(width: 460)
        .padding(32)
        .onAppear { isEmailFocused = true }
        .sheet(isPresented: $isChangingServer) { ServerSheet() }
    }

    private func signIn() {
        isBusy = true
        problem = nil
        Task {
            do {
                try await engine.signIn(email: email.trimmingCharacters(in: .whitespaces), password: password)
                Task { await engine.sync() }
            } catch {
                problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.")
            }
            isBusy = false
        }
    }
}

struct ServerSheet: View {
    @Environment(Engine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    @State private var address = ""
    @State private var problem: String?
    @State private var isBusy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(tr("Server address")).font(.headline)
            TextField(tr("Server address"), text: $address, prompt: Text(verbatim: ServerAddress.standard)).labelsHidden()
            if let problem { Text(problem).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true) }
            HStack {
                Button(tr("Default")) { address = ServerAddress.standard }
                Spacer()
                Button(tr("Cancel"), role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(isBusy ? tr("Checking…") : tr("Save"), action: save).keyboardShortcut(.defaultAction).disabled(isBusy || address.isEmpty)
            }
        }
        .padding(20)
        .frame(width: 440)
        .onAppear { address = engine.server }
    }

    private func save() {
        isBusy = true
        Task {
            do {
                try await engine.setServer(address)
                dismiss()
            } catch { problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.") }
            isBusy = false
        }
    }
}
