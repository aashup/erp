import ERPCore
import SwiftUI

struct FinishedSale: Identifiable {
    let bill: Invoice
    let change: Double
    let isWaiting: Bool
    var id: String { bill.id }
}

struct PaymentSheet: View {
    enum Way: CaseIterable { case cash, upi, card, split, credit }
    struct Row: Identifiable {
        let id = UUID()
        var mode: Payment.Mode
        var amount: String
        var reference = ""
    }

    @Environment(Engine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    let done: (FinishedSale) -> Void
    @State private var way = Way.cash
    @State private var tendered = ""
    @State private var reference = ""
    @State private var rows: [Row] = []
    @State private var problem: String?
    @State private var isBusy = false
    @FocusState private var isTendering: Bool

    private var net: Double { engine.cart.totals.net }

    private var settlement: Settlement {
        switch way {
        case .cash: .cash(tendered: number(tendered))
        case .upi: .upi(reference: reference)
        case .card: .card(reference: reference)
        case .split: .split(rows.map { Payment($0.mode, number($0.amount), reference: $0.reference) })
        case .credit: .credit
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .firstTextBaseline) {
                Text(tr("Net Payable")).font(.headline)
                Spacer()
                Text(rupees(net)).font(.largeTitle.bold().monospacedDigit())
            }
            Picker(tr("Payment"), selection: $way) {
                Text(tr("Cash")).tag(Way.cash)
                Text(tr("UPI")).tag(Way.upi)
                Text(tr("Card")).tag(Way.card)
                Text(tr("Split")).tag(Way.split)
                if engine.cart.customer != nil { Text(tr("Post")).tag(Way.credit) }
            }
            .pickerStyle(.segmented)
            .labelsHidden()

            switch way {
            case .cash: cash
            case .upi, .card: TextField(tr("Reference (optional)"), text: $reference)
            case .split: split
            case .credit: Text(tr("Full amount goes to the customer's ledger balance.")).foregroundStyle(.secondary)
            }

            if let problem { Text(problem).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true) }
            HStack {
                Spacer()
                Button(tr("Cancel"), role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(isBusy ? tr("Saving…") : tr("Confirm Payment"), action: confirm)
                    .buttonStyle(.borderedProminent)
                    .keyboardShortcut(.defaultAction)
                    .disabled(isBusy || !settlement.isComplete(net: net, customer: engine.cart.customer))
            }
            .controlSize(.large)
        }
        .padding(24)
        .frame(width: 480)
        .interactiveDismissDisabled(isBusy)
        .onAppear {
            tendered = plain(net)
            rows = [Row(mode: .cash, amount: plain(net)), Row(mode: .upi, amount: "0")]
            isTendering = true
        }
    }

    @ViewBuilder private var cash: some View {
        TextField(tr("Cash Tendered (₹)"), text: $tendered).font(.title2.monospacedDigit()).multilineTextAlignment(.trailing).focused($isTendering)
        HStack {
            ForEach(Array(Set([net] + [10, 50, 100, 500].map { (net / $0).rounded(.up) * $0 })).sorted(), id: \.self) { amount in
                Button(rupees(amount)) { tendered = plain(amount) }
            }
        }
        let change = number(tendered) - net
        LabeledContent(tr("Change to Return")) { Text(rupees(max(0, change))).font(.title3.bold().monospacedDigit()).foregroundStyle(change > 0 ? .green : .secondary) }
        if change < 0 { remaining(-change) }
    }

    @ViewBuilder private var split: some View {
        ForEach($rows) { $row in
            HStack {
                Picker(tr("Payment"), selection: $row.mode) {
                    Text(tr("Cash")).tag(Payment.Mode.cash)
                    Text(tr("UPI")).tag(Payment.Mode.upi)
                    Text(tr("Card")).tag(Payment.Mode.card)
                    if engine.cart.customer != nil { Text(tr("Lend")).tag(Payment.Mode.lend) }
                }
                .labelsHidden().frame(width: 100)
                TextField(tr("Amount"), text: $row.amount).multilineTextAlignment(.trailing).frame(width: 110)
                TextField(tr("Reference (optional)"), text: $row.reference)
                Button(tr("Delete"), systemImage: "minus.circle") { rows.removeAll { $0.id == row.id } }.labelStyle(.iconOnly).buttonStyle(.borderless).disabled(rows.count < 2)
            }
        }
        Button(tr("Add row"), systemImage: "plus") { rows.append(Row(mode: .card, amount: "0")) }
        let left = net - rows.reduce(0) { $0 + number($1.amount) }
        if abs(left) >= 0.01 { remaining(left) }
    }

    private func remaining(_ amount: Double) -> some View {
        Text(tr("{amount} still remaining", ["amount": rupees(amount)])).foregroundStyle(.orange)
    }

    private func number(_ text: String) -> Double { Double(text.replacing(",", with: "").trimmingCharacters(in: .whitespaces)) ?? 0 }
    private func plain(_ amount: Double) -> String { String(format: "%.0f", amount) }

    private func confirm() {
        let settlement = settlement
        let change = if case .cash(let tendered) = settlement { tendered - net } else { 0.0 }
        isBusy = true
        problem = nil
        Task {
            do {
                let saved = try await engine.checkout(settlement)
                dismiss()
                if let bill = engine.lastBill { done(FinishedSale(bill: bill, change: change, isWaiting: saved == .waiting)) }
            } catch {
                problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.")
            }
            isBusy = false
        }
    }
}

struct SaleSheet: View {
    @Environment(Engine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL
    let sale: FinishedSale

    var body: some View {
        VStack(spacing: 14) {
            Image(systemName: "checkmark.circle.fill").font(.system(size: 52)).foregroundStyle(.green)
            Text(tr("Sale Complete")).font(.title2.bold())
            Text(verbatim: "\(sale.bill.invoiceNumber)  ·  \(rupees(sale.bill.grandTotal))").monospacedDigit()
            if sale.change > 0 { Text(verbatim: "\(tr("Change to Return")): \(rupees(sale.change))").font(.title3.bold()).foregroundStyle(.green) }
            if sale.isWaiting { Label(tr("Offline — sale saved, will sync when connected"), systemImage: "wifi.slash").foregroundStyle(.orange) }
            HStack {
                Button(tr("Print"), systemImage: "printer") { Printing.print(sale.bill, engine) }
                Button(tr("WhatsApp"), systemImage: "message") { openURL(engine.whatsApp(sale.bill)) }
                Button(tr("New Sale")) { dismiss() }.buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
            }
            .controlSize(.large)
        }
        .padding(28)
        .frame(minWidth: 420)
    }
}

struct HeldSheet: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @Environment(\.dismiss) private var dismiss
    @State private var held: [Held]?
    @State private var removing: Held?
    @State private var problem: String?
    @State private var isBusy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text(tr("Held Bills")).font(.headline)
            Group {
                if let held, held.isEmpty { ContentUnavailableView(tr("No held bills"), systemImage: "pause.circle") }
                else if let held {
                    List(held) { bill in
                        HStack {
                            VStack(alignment: .leading) {
                                Text(bill.invoice.customer?.name ?? tr("Walk-in Customer")).fontWeight(.medium)
                                Text(bill.invoice.date?.formatted(date: .abbreviated, time: .shortened) ?? "").font(.caption).foregroundStyle(.secondary)
                            }
                            Spacer()
                            if bill.isLocal { Image(systemName: "wifi.slash").foregroundStyle(.orange).help(tr("Offline")) }
                            Text(rupees(bill.invoice.grandTotal)).monospacedDigit()
                            Button(tr("Resume")) { act { try await engine.resume(bill); dismiss() } }
                            Button(tr("Delete"), systemImage: "trash") { removing = bill }.labelStyle(.iconOnly)
                        }
                    }
                } else { ProgressView() }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            if let problem { Text(problem).foregroundStyle(.red) }
            HStack { Spacer(); Button(tr("Close")) { dismiss() }.keyboardShortcut(.cancelAction) }
        }
        .disabled(isBusy)
        .padding(20)
        .frame(width: 560, height: 420)
        .task { held = try? await engine.heldBills() }
        .confirmationDialog(tr("Remove this held bill?"), isPresented: Binding(get: { removing != nil }, set: { if !$0 { removing = nil } }), presenting: removing) { bill in
            Button(tr("Delete"), role: .destructive) { act { try await engine.deleteHeld(bill); held = try await engine.heldBills() } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }

    private func act(_ work: @escaping () async throws -> Void) {
        isBusy = true
        problem = nil
        Task {
            do { try await work() } catch { problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.") }
            isBusy = false
        }
    }
}
