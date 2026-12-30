import ERPCore
import SwiftUI

struct BillsView: View {
    @Environment(Engine.self) private var engine
    @Environment(\.openURL) private var openURL
    @State private var entering: Editing<PaymentForm>?
    @State private var text = ""

    var body: some View {
        let unsent = Dictionary(engine.waiting.map { ($0.id, $0.error) }, uniquingKeysWith: { first, _ in first })
        let found = engine.bills.filter {
            text.isEmpty || $0.invoiceNumber.localizedCaseInsensitiveContains(text) || $0.party?.name.localizedCaseInsensitiveContains(text) == true
        }
        Table(found) {
            TableColumn(tr("Bill")) { Text($0.invoiceNumber).monospacedDigit() }
            TableColumn(tr("Date")) { Text($0.date?.formatted(date: .numeric, time: .shortened) ?? "") }
            TableColumn(tr("Customer")) { Text($0.customer?.name ?? tr("Walk-in Customer")) }
            TableColumn(tr("Amount")) { Text(rupees($0.grandTotal)).monospacedDigit() }
            TableColumn(tr("Balance Due")) { Text(rupees($0.balanceDue)).monospacedDigit().foregroundStyle($0.balanceDue > 0 ? .orange : .secondary) }
            TableColumn(tr("Status")) { bill in
                switch unsent[bill.id] {
                case .none: Text(tr("Sent")).foregroundStyle(.secondary)
                case .some(.none): Text(tr("Waiting to be sent")).foregroundStyle(.orange)
                case .some(.some): Text(tr("Refused by the server")).foregroundStyle(.red)
                }
            }
            TableColumn("") { bill in
                HStack {
                    PayInvoiceButton(engine: engine, invoiceId: bill.id, number: bill.invoiceNumber, date: bill.date, balance: bill.status == "cancelled" ? 0 : bill.balanceDue, party: bill.customer, isReceipt: true, entering: $entering)
                    Button(tr("Print"), systemImage: "printer") { Printing.print(bill, engine) }
                    Button(tr("WhatsApp"), systemImage: "message") { openURL(engine.whatsApp(bill)) }
                }
                .labelStyle(.iconOnly).buttonStyle(.borderless)
            }
            .width(84)
        }
        .overlay { if found.isEmpty { ContentUnavailableView(tr("No bills found"), systemImage: "doc.text") } }
        .searchable(text: $text, prompt: tr("Search bill or customer"))
        .sheet(item: $entering) { PartyPaymentSheet(form: $0.value) }
        .navigationTitle(tr("Bills"))
    }
}

struct WaitingView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var discarding: Waiting?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(tr("Documents, customers, vendors, batches and ledgers saved offline are sent when the server can be reached.")).foregroundStyle(.secondary).padding(16)
            if engine.waiting.isEmpty {
                ContentUnavailableView(tr("Everything is sent."), systemImage: "checkmark.circle").frame(maxHeight: .infinity)
            } else {
                List(engine.waiting) { row in
                    HStack(alignment: .firstTextBaseline) {
                        Image(systemName: icon(row.kind)).frame(width: 20)
                        VStack(alignment: .leading, spacing: 2) {
                            Text(row.name).fontWeight(.medium)
                            if let error = row.error { Text(verbatim: "\(tr("Refused by the server")): \(error)").foregroundStyle(.red) }
                            else { Text(tr("Waiting to be sent")).foregroundStyle(.secondary) }
                        }
                        Spacer()
                        if let total = row.invoice?.grandTotal ?? row.purchase?.grandTotal ?? row.payment?.amount { Text(rupees(total)).monospacedDigit() }
                        if row.error != nil { Button(tr("Retry")) { ui.attempt { try await engine.retry(row) } } }
                        Button(tr("Discard"), role: .destructive) { discarding = row }
                    }
                    .padding(.vertical, 4)
                }
            }
        }
        .navigationTitle(tr("Waiting"))
        .confirmationDialog(tr("Discard {name}? It exists only on this computer and cannot be brought back.", ["name": discarding?.name ?? ""]),
                            isPresented: Binding(get: { discarding != nil }, set: { if !$0 { discarding = nil } }), presenting: discarding) { row in
            Button(tr("Discard"), role: .destructive) { ui.attempt { try await engine.discard(row) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }

    private func icon(_ kind: Waiting.Kind) -> String {
        switch kind {
        case .pos: "doc.text"
        case .purchase: "shippingbox"
        case .party: "person"
        case .batch: "calendar"
        case .ledger: "books.vertical"
        case .payment: "indianrupeesign"
        }
    }
}

struct SettingsView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @Environment(Look.self) private var look
    @State private var isSigningOut = false

    var body: some View {
        Form {
            Section(tr("Theme")) {
                AppearancePicker().pickerStyle(.segmented)
                LabeledContent(tr("Accent colour")) {
                    HStack(spacing: 8) {
                        ForEach(Accent.allCases, id: \.self) { accent in
                            Button { look.accent = accent } label: {
                                Circle().fill(accent.color).frame(width: 22, height: 22)
                                    .overlay { if look.accent == accent { Image(systemName: "checkmark").font(.caption.bold()).foregroundStyle(.white) } }
                            }
                            .buttonStyle(.plain)
                            .help(accent.name)
                            .accessibilityLabel(accent.name)
                            .accessibilityAddTraits(look.accent == accent ? .isSelected : [])
                        }
                    }
                }
                LanguagePicker()
            }
            Section(tr("Account")) {
                LabeledContent(tr("Name"), value: engine.user?.name ?? "")
                LabeledContent(tr("Email"), value: engine.user?.email ?? "")
                LabeledContent(tr("Role"), value: engine.user?.role ?? "")
                LabeledContent(tr("Company"), value: engine.user?.company?.name ?? "")
                LabeledContent(tr("Server address"), value: engine.server)
                LabeledContent(tr("Receipt paper"), value: engine.receiptWidth == 80 ? tr("3 inch (80 mm)") : tr("2 inch (58 mm)"))
                Button(tr("Sign Out"), role: .destructive) { isSigningOut = true }
            }
        }
        .formStyle(.grouped)
        .navigationTitle(tr("Settings"))
        .confirmationDialog(tr("Sign out?"), isPresented: $isSigningOut) {
            Button(tr("Sign Out"), role: .destructive) { ui.attempt { try await engine.signOut(); ui.page = .pos } }
            Button(tr("Cancel"), role: .cancel) {}
        } message: {
            Text(engine.waiting.isEmpty ? tr("Your downloaded data will be removed from this computer.")
                : tr("{count} not sent yet. They stay on this computer and are sent when someone from this company signs in here again.", ["count": engine.waiting.count.formatted()]))
        }
    }
}
