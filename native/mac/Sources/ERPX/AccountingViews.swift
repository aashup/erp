import ERPCore
import SwiftUI

/// Shows something the server answers: loads it again when `key` or the period changes, the connection returns or a sync ends.
struct Remote<Key: Hashable, Value: Sendable, Bar: View, Content: View>: View {
    private struct Trigger: Hashable { var key: Key; var period: Period; var isOnline: Bool; var synced: Date?; var changes: Int }

    @Environment(Engine.self) private var engine
    let key: Key
    let load: @MainActor () async throws -> Fetched<Value>
    /// Shown below the reason when there is no answer.
    var fallback: Value?
    /// Filters that need the answer. They stay when there is none, so that a wrong period can be corrected.
    @ViewBuilder let bar: (Value?) -> Bar
    @ViewBuilder let content: (Value) -> Content
    @State private var answer: Fetched<Value>?
    @State private var problem: String?

    var body: some View {
        VStack(spacing: 0) {
            bar(answer?.value)
            if let saved = answer?.savedAt {
                Label(tr("Offline: saved {time}", ["time": saved.formatted(date: .numeric, time: .shortened)]), systemImage: "wifi.slash")
                    .font(.callout).foregroundStyle(.orange).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 6)
            }
            if let problem, let fallback {
                Label(problem, systemImage: "wifi.slash").font(.callout).foregroundStyle(.orange).frame(maxWidth: .infinity, alignment: .leading).padding(.horizontal, 16).padding(.vertical, 6)
                VStack(spacing: 0) { content(fallback) }.frame(maxHeight: .infinity)
            } else if let problem { ContentUnavailableView(problem, systemImage: "exclamationmark.triangle").frame(maxHeight: .infinity) }
            else if let answer { VStack(spacing: 0) { content(answer.value) }.frame(maxHeight: .infinity) }
            else { ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity) }
        }
        .task(id: Trigger(key: key, period: engine.shownPeriod, isOnline: engine.isOnline, synced: engine.lastSync, changes: engine.changes)) {
            do {
                let new = try await load()
                try Task.checkCancellation()
                (answer, problem) = (new, nil)
            } catch {
                guard !Task.isCancelled else { return }
                (answer, problem) = (nil, (error as? Problem)?.text ?? tr("Something went wrong. Please try again."))
            }
        }
    }
}

extension Remote where Bar == EmptyView {
    init(key: Key, load: @escaping @MainActor () async throws -> Fetched<Value>, fallback: Value? = nil, @ViewBuilder content: @escaping (Value) -> Content) {
        self.init(key: key, load: load, fallback: fallback, bar: { _ in EmptyView() }, content: content)
    }
}

struct PeriodPicker: View {
    @Environment(Engine.self) private var engine

    var body: some View {
        Picker(tr("Financial year"), selection: Binding(get: { yearId }, set: choose)) {
            ForEach(engine.years) { Text($0.label).tag(String?.some($0.id)) }
            Divider()
            Text(tr("Choose dates")).tag(String?.none)
        }
        .labelsHidden().frame(width: 140).help(tr("Financial year"))
        if case .days(let first, let last) = engine.shownPeriod {
            DayField(label: tr("From"), date: Binding(get: { first }, set: { engine.period = .days($0, last) })).fixedSize()
            DayField(label: tr("To"), date: Binding(get: { last }, set: { engine.period = .days(first, $0) })).fixedSize()
        }
    }

    private var yearId: String? { if case .year(let id) = engine.shownPeriod { id } else { nil } }
    private func choose(_ id: String?) { engine.period = id.map(Period.year) ?? .days(Date(), Date()) }
}

struct PageButtons: View {
    let page: Int
    let last: Int
    @Binding var number: Int

    var body: some View {
        if last > 1 {
            Divider()
            HStack {
                Button(tr("Previous")) { number = page - 1 }.disabled(page <= 1)
                Text(tr("Page {page} of {pages}", ["page": "\(page)", "pages": "\(last)"])).monospacedDigit()
                Button(tr("Next")) { number = page + 1 }.disabled(page >= last)
            }
            .padding(10).frame(maxWidth: .infinity).background(.bar)
        }
    }
}

@MainActor
enum Books {
    static let types = ["payment", "receipt", "contra", "journal", "sales", "purchase", "payroll"]

    static func type(_ type: String) -> String {
        switch type {
        case "payment": tr("Payment")
        case "receipt": tr("Receipt")
        case "contra": tr("Contra")
        case "journal": tr("Journal")
        case "sales": tr("Sales")
        case "purchase": tr("Purchase")
        case "payroll": tr("Payroll")
        default: type
        }
    }

    static func account(_ type: String) -> String {
        switch type {
        case "asset": tr("Assets")
        case "liability": tr("Liabilities")
        case "equity": tr("Equity")
        case "income": tr("Income")
        case "expense": tr("Expenses")
        default: type
        }
    }

    static func mode(_ mode: String) -> String {
        switch mode {
        case "cash": tr("Cash")
        case "bank": tr("Bank")
        case "cheque": tr("Cheque")
        case "upi": tr("UPI")
        case "other": tr("Other")
        default: mode
        }
    }

    /// Blank for 0.
    static func money(_ amount: Double) -> String { amount == 0 ? "" : rupees(amount) }
    /// ₹5.00 Dr; debit is positive.
    static func balance(_ amount: Double) -> String { amount == 0 ? rupees(0) : "\(rupees(abs(amount))) \(amount > 0 ? tr("Dr") : tr("Cr"))" }
}

struct Money: View {
    let text: String
    init(_ amount: Double) { text = Books.money(amount) }
    init(balance: Double) { text = Books.balance(balance) }
    var body: some View { Text(text).monospacedDigit().lineLimit(1).frame(maxWidth: .infinity, alignment: .trailing) }
}

struct VoucherId: Identifiable { let id: String }

// MARK: Vouchers

struct VouchersView: View {
    private struct Query: Hashable { var type: String?; var text: String; var page: Int }

    @Environment(Engine.self) private var engine
    @State private var type: String?
    @State private var text = ""
    @State private var number = 1
    @State private var shown: VoucherId?
    @State private var entering: Editing<VoucherForm>?

    var body: some View {
        VStack(spacing: 0) {
            FilterBar {
                PeriodPicker()
                Picker(tr("Type"), selection: Binding(get: { type }, set: { type = $0; number = 1 })) {
                    Text(tr("All types")).tag(String?.none)
                    ForEach(Books.types, id: \.self) { Text(Books.type($0)).tag(String?.some($0)) }
                }
                .labelsHidden().frame(width: 150)
            }
            Remote(key: Query(type: type, text: text, page: number), load: { try await engine.vouchers(type: type, search: text, page: number) }) { page in
                Table(page.data) {
                    TableColumn(tr("Number")) { voucher in Button(voucher.voucherNumber) { shown = VoucherId(id: voucher.id) }.buttonStyle(.link).monospacedDigit() }.width(95)
                    TableColumn(tr("Date")) { Text($0.date.map(Dates.day) ?? "") }.width(85)
                    TableColumn(tr("Type")) { Text(Books.type($0.voucherType)) }.width(80)
                    TableColumn(tr("Ledger")) { Text(($0.lines ?? []).compactMap(\.ledger?.name).joined(separator: ", ")).lineLimit(1) }
                    TableColumn(tr("Amount")) { Money($0.amount) }.width(120)
                    TableColumn(tr("Narration")) { Text($0.narration ?? "").lineLimit(1) }
                }
                .overlay { if page.data.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "book.closed") } }
                PageButtons(page: page.currentPage, last: page.lastPage, number: $number)
            }
        }
        .searchable(text: Binding(get: { text }, set: { if $0 != text { text = $0; number = 1 } }), prompt: tr("Search number"))
        .onChange(of: engine.period) { number = 1 }
        .navigationTitle(tr("Vouchers"))
        .toolbar {
            Menu(tr("New voucher"), systemImage: "plus") {
                ForEach(VoucherForm.Kind.allCases, id: \.self) { kind in Button(VoucherSheet.title(kind)) { entering = Editing(VoucherForm(kind)) } }
            }
            .labelStyle(.titleAndIcon).disabled(!engine.can("accounting.create"))
        }
        .sheet(item: $shown) { VoucherDetail(voucherId: $0.id) }
        .sheet(item: $entering) { VoucherSheet(form: $0.value) }
    }
}

struct VoucherDetail: View {
    @Environment(Engine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    let voucherId: String

    var body: some View {
        VStack(spacing: 0) {
            Remote(key: voucherId, load: { try await engine.voucher(voucherId) }) { voucher in
                VStack(alignment: .leading, spacing: 14) {
                    DetailHead(number: voucher.voucherNumber, party: nil, date: voucher.date, notes: voucher.narration) {
                        Text(Books.type(voucher.voucherType))
                        if voucher.source == "auto" { Text(tr("Made automatically")).foregroundStyle(.secondary) }
                    }
                    Table(voucher.lines ?? []) {
                        TableColumn(tr("Ledger")) { Text($0.ledger?.name ?? "") }
                        TableColumn(tr("Group")) { Text($0.ledger?.group?.name ?? "") }
                        TableColumn(tr("Narration")) { Text($0.narration ?? "") }
                        TableColumn(tr("Debit")) { Money($0.debit) }.width(110)
                        TableColumn(tr("Credit")) { Money($0.credit) }.width(110)
                    }
                    Amount(label: tr("Total"), value: voucher.amount, isStrong: true).frame(maxWidth: .infinity, alignment: .trailing)
                }
                .padding([.top, .horizontal], 20)
            }
            HStack { Spacer(); Button(tr("Close")) { dismiss() }.keyboardShortcut(.cancelAction) }.padding(20)
        }
        .frame(width: 760, height: 440)
        .countsAsSheet()
    }
}

struct VoucherSheet: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State var form: VoucherForm

    static func title(_ kind: VoucherForm.Kind) -> String {
        switch kind {
        case .payment: tr("New payment")
        case .receipt: tr("New receipt")
        case .contra: tr("New contra")
        case .journal: tr("New journal")
        }
    }

    var body: some View {
        let cashOrBank = engine.ledgers.filter(engine.isCashOrBank), others = engine.ledgers.filter { !engine.isCashOrBank($0) }
        FormSheet(title: Self.title(form.kind), width: 720) {
            let number = try await engine.save(form)
            ui.say(tr("Voucher {number} saved", ["number": number]))
        } fields: {
            Section {
                ConnectionNote()
                DayField(label: tr("Date"), date: $form.date)
                if !form.kind.isDouble {
                    LabeledContent(form.kind == .payment ? tr("Payment from") : tr("Received into")) { LedgerField(ledgers: cashOrBank, ledgerId: $form.mainId) }
                }
                TextField(tr("Narration"), text: $form.narration)
            }
            Section(form.kind == .payment ? tr("Pay to") : form.kind == .receipt ? tr("Received from") : tr("Entries")) {
                ForEach($form.lines) { $line in
                    HStack(alignment: .top) {
                        let used = Set(form.lines.filter { $0.id != line.id }.compactMap(\.ledgerId))
                        LedgerField(ledgers: (form.kind == .journal ? engine.ledgers : form.kind == .contra ? cashOrBank : others).filter { !used.contains($0.id) }, ledgerId: $line.ledgerId)
                        TextField(tr("Narration"), text: $line.narration, prompt: Text(tr("Narration"))).labelsHidden().frame(width: 130)
                        if form.kind.isDouble {
                            amount(tr("Debit"), $line.debit)
                            amount(tr("Credit"), $line.credit)
                        } else {
                            amount(tr("Amount"), $line.amount)
                        }
                        Button(tr("Delete"), systemImage: "trash", role: .destructive) { form.lines.removeAll { $0.id == line.id } }.labelStyle(.iconOnly).buttonStyle(.borderless)
                            .disabled(form.lines.count <= (form.kind.isDouble ? 2 : 1))
                    }
                    .textFieldStyle(.roundedBorder)
                }
                Button(tr("Add line"), systemImage: "plus") { form.lines.append(.init()) }
            }
            let (debit, credit) = form.totals
            if form.kind.isDouble {
                Section {
                    LabeledContent(tr("Total debit"), value: rupees(debit)).monospacedDigit()
                    LabeledContent(tr("Total credit"), value: rupees(credit)).monospacedDigit()
                    LabeledContent(tr("Difference")) {
                        if debit == credit { Text(debit == 0 ? rupees(0) : tr("Balanced")).foregroundStyle(debit == 0 ? Color.secondary : .green) }
                        else { Text(Books.balance(debit - credit)).monospacedDigit().foregroundStyle(.red) }
                    }
                }
            } else {
                LabeledContent(tr("Total"), value: rupees(debit)).monospacedDigit().fontWeight(.semibold)
            }
        }
    }

    private func amount(_ label: String, _ text: Binding<String>) -> some View {
        TextField(label, text: text, prompt: Text(label)).labelsHidden().multilineTextAlignment(.trailing).frame(width: 95)
    }
}

/// Opens a searchable list of ledgers and shows the balance of the chosen one.
struct LedgerField: View {
    private struct Key: Hashable { var id: String?; var isOnline: Bool }

    @Environment(Engine.self) private var engine
    let ledgers: [Ledger]
    @Binding var ledgerId: String?
    var showsBalance = true
    @State private var isChoosing = false
    @State private var text = ""
    @State private var balance: Double?

    var body: some View {
        VStack(alignment: .leading, spacing: 3) {
            Button { text = ""; isChoosing = true } label: {
                Text(engine.ledgers.first { $0.id == ledgerId }?.name ?? tr("Choose a ledger")).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            }
            .popover(isPresented: $isChoosing) {
                VStack {
                    TextField(tr("Search name or alias"), text: $text).onSubmit { if let first = found.first { pick(first) } }
                    if found.isEmpty { Text(tr("Nothing found")).foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 200) }
                    else { PickList(rows: found, name: \.name, detail: { ledger in engine.accountGroups.first { $0.id == ledger.groupId }?.name }, choose: pick) }
                }
                .padding(14).frame(width: 320)
            }
            if showsBalance, let balance { Text(verbatim: "\(tr("Balance")): \(Books.balance(balance))").font(.caption).foregroundStyle(.secondary) }
        }
        .task(id: Key(id: ledgerId, isOnline: engine.isOnline)) {
            balance = nil
            guard showsBalance, let ledgerId else { return }
            let answer = await engine.balance(of: ledgerId)
            if !Task.isCancelled { balance = answer }
        }
    }

    private var found: [Ledger] { Array(ledgers.lazy.filter { $0.name.has(text) || $0.alias?.has(text) == true }.prefix(100)) }

    private func pick(_ ledger: Ledger) {
        isChoosing = false
        ledgerId = ledger.id
    }
}

// MARK: Payments and receipts

struct PaymentsView: View {
    private struct Query: Hashable { var type: String?; var text: String; var page: Int }
    private struct Row: Identifiable { var payment: PartyPayment; var waiting: Waiting?; var id: String { payment.id } }

    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var type: String?
    @State private var text = ""
    @State private var number = 1
    @State private var entering: Editing<PaymentForm>?
    @State private var deleting: PartyPayment?

    var body: some View {
        VStack(spacing: 0) {
            FilterBar {
                PeriodPicker()
                Picker(tr("Type"), selection: Binding(get: { type }, set: { type = $0; number = 1 })) {
                    Text(tr("All types")).tag(String?.none)
                    Text(tr("Payment")).tag(String?.some("payment"))
                    Text(tr("Receipt")).tag(String?.some("receipt"))
                }
                .labelsHidden().frame(width: 150)
            }
            Remote(key: Query(type: type, text: text, page: number), load: { try await engine.payments(type: type, search: text, page: number) },
                   fallback: number == 1 && !engine.isOnline && engine.waiting.contains { $0.kind == .payment } ? .empty : nil) { page in
                let unsent = engine.waiting.compactMap { row in row.payment.map { Row(payment: $0, waiting: row) } }
                let ids = Set(unsent.map(\.id))
                let rows = (page.currentPage == 1 ? unsent.reversed() : []) + page.data.filter { !ids.contains($0.id) }.map { Row(payment: $0) }
                Table(rows) {
                    TableColumn(tr("Number")) { Text($0.payment.receiptNumber).monospacedDigit() }.width(min: 150)
                    TableColumn(tr("Date")) { Text($0.payment.date.map(Dates.day) ?? "") }.width(85)
                    TableColumn(tr("Party")) { Text($0.payment.party?.name ?? "") }.width(min: 120)
                    TableColumn(tr("Type")) { Text(Books.type($0.payment.type)) }.width(75)
                    TableColumn(tr("Payment mode")) { Text(Books.mode($0.payment.paymentMode)) }.width(90)
                    TableColumn(tr("Amount")) { Money($0.payment.amount) }.width(110)
                    TableColumn(tr("Notes")) { Text($0.payment.notes ?? "").lineLimit(1) }
                    TableColumn(tr("Status")) { row in
                        if let waiting = row.waiting { StatusText(status: nil, unsent: .some(waiting.error)) } else { Text(tr("Sent")).foregroundStyle(.secondary) }
                    }
                    TableColumn("") { row in
                        if row.waiting == nil, engine.can("accounting.delete") {
                            Button(tr("Delete"), systemImage: "trash", role: .destructive) { deleting = row.payment }.labelStyle(.iconOnly).buttonStyle(.borderless).needsConnection(engine)
                        }
                    }
                    .width(30)
                }
                .overlay { if rows.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "indianrupeesign") } }
                PageButtons(page: page.currentPage, last: page.lastPage, number: $number)
            }
        }
        .searchable(text: Binding(get: { text }, set: { if $0 != text { text = $0; number = 1 } }), prompt: tr("Search number"))
        .onChange(of: engine.period) { number = 1 }
        .navigationTitle(tr("Payments"))
        .toolbar {
            Button(tr("New receipt"), systemImage: "plus") { entering = Editing(PaymentForm(isReceipt: true)) }.labelStyle(.titleAndIcon).disabled(!engine.can("accounting.create"))
            Button(tr("New payment"), systemImage: "plus") { entering = Editing(PaymentForm(isReceipt: false)) }.labelStyle(.titleAndIcon).disabled(!engine.can("accounting.create"))
        }
        .sheet(item: $entering) { PartyPaymentSheet(form: $0.value) }
        .confirmationDialog(tr("Delete {number}? Its voucher is removed, and the invoice is due again.", ["number": deleting?.receiptNumber ?? ""]),
                            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { payment in
            Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.delete(payment) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }
}

struct PartyPaymentSheet: View {
    private struct Key: Hashable { var party: String?; var isReceipt: Bool; var synced: Date? }

    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State var form: PaymentForm
    @State private var unpaid: [Unpaid] = []
    @State private var isChoosing = false
    @State private var text = ""

    var body: some View {
        FormSheet(title: form.isReceipt ? tr("New receipt") : tr("New payment")) {
            ui.say(try await engine.save(form) == .sent ? tr("Saved") : tr("Saved offline. It is sent when the server can be reached."))
        } fields: {
            Picker(tr("Type"), selection: $form.isReceipt) {
                Text(tr("Receipt")).tag(true)
                Text(tr("Payment")).tag(false)
            }
            .pickerStyle(.segmented)
            LabeledContent(tr("Party")) {
                Button { text = ""; isChoosing = true } label: { Text(form.party?.name ?? tr("Choose a party")).lineLimit(1) }
                    .popover(isPresented: $isChoosing) {
                        VStack {
                            TextField(tr("Search name or phone"), text: $text)
                            let found = engine.find(text, in: engine.parties)
                            if found.isEmpty { Text(tr("Nothing found")).foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 200) }
                            else { PickList(rows: found, name: \.name, detail: { $0.phone }) { form.party = $0; isChoosing = false } }
                        }
                        .padding(14).frame(width: 300)
                    }
            }
            Picker(tr("Invoice"), selection: $form.invoice) {
                Text(tr("No invoice")).tag(Unpaid?.none)
                ForEach(choices) { Text(verbatim: "\($0.number) · \($0.date.map(Dates.day) ?? "") · \(rupees($0.due))").tag(Unpaid?.some($0)) }
            }
            .disabled(form.party == nil)
            DayField(label: tr("Date"), date: $form.date)
            TextField(tr("Amount"), text: $form.amount)
            Picker(tr("Payment mode"), selection: $form.mode) { ForEach(PaymentForm.modes, id: \.self) { Text(Books.mode($0)).tag($0) } }
            TextField(tr("Reference"), text: $form.reference)
            if form.mode != "cash" { TextField(tr("Bank name"), text: $form.bankName) }
            TextField(tr("Notes"), text: $form.notes)
        }
        .task(id: Key(party: form.party?.id, isReceipt: form.isReceipt, synced: engine.lastSync)) {
            guard let party = form.party else { return unpaid = [] }
            unpaid = await engine.unpaid(by: party, isReceipt: form.isReceipt)
        }
    }

    /// The chosen one stays in the list while the others load.
    private var choices: [Unpaid] {
        guard let chosen = form.invoice, !unpaid.contains(chosen) else { return unpaid }
        return [chosen] + unpaid.filter { $0.id != chosen.id }
    }
}

/// Pays or receives money for one invoice. Table cells do not get the environment, so the engine is given.
struct PayInvoiceButton: View {
    let engine: Engine
    let invoiceId: String
    let number: String
    let date: Date?
    let balance: Double
    let party: Party?
    let isReceipt: Bool
    @Binding var entering: Editing<PaymentForm>?

    var body: some View {
        let due = engine.due(balance, on: invoiceId), title = isReceipt ? tr("Record receipt") : tr("Record payment")
        if let party, !party.isWalkIn, due > 0, engine.can("accounting.create") {
            Button(title, systemImage: "indianrupeesign") {
                entering = Editing(PaymentForm(isReceipt: isReceipt, party: party, invoice: Unpaid(id: invoiceId, number: number, date: date, due: due)))
            }
            .help(title)
        }
    }
}

// MARK: Ledgers

struct LedgersView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var text = ""
    @State private var groupId: String?
    @State private var editing: Editing<LedgerForm>?
    @State private var deleting: Ledger?

    var body: some View {
        let groups = Dictionary(engine.accountGroups.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        let unsent = Dictionary(engine.waiting.map { ($0.id, $0.error) }, uniquingKeysWith: { first, _ in first })
        let found = engine.ledgers.filter { (groupId == nil || $0.groupId == groupId) && ($0.name.has(text) || $0.alias?.has(text) == true) }
        VStack(spacing: 0) {
            FilterBar {
                Picker(tr("Group"), selection: $groupId) {
                    Text(tr("All groups")).tag(String?.none)
                    ForEach(engine.accountGroups) { Text($0.name).tag(String?.some($0.id)) }
                }
                .labelsHidden().frame(width: 220)
            }
            Table(found) {
                TableColumn(tr("Name")) { ledger in Button(ledger.name) { ui.showStatement(of: ledger.id) }.buttonStyle(.link).lineLimit(1) }.width(min: 180)
                TableColumn(tr("Alias")) { Text($0.alias ?? "") }
                TableColumn(tr("Group")) { Text($0.groupId.flatMap { groups[$0] } ?? "") }
                TableColumn(tr("Opening balance")) { Money(balance: $0.openingBalance * ($0.openingType == "cr" ? -1 : 1)) }.width(130)
                TableColumn(tr("Status")) { ledger in
                    if let error = unsent[ledger.id] { StatusText(status: nil, unsent: .some(error)) }
                    else if ledger.isSystem == true { Text(tr("System")).foregroundStyle(.secondary) }
                }
                .width(130)
                TableColumn("") { ledger in
                    HStack {
                        if engine.can("accounting.edit") { Button(tr("Edit"), systemImage: "pencil") { editing = Editing(LedgerForm(ledger)) }.help(tr("Edit")) }
                        if engine.can("accounting.delete"), !ledger.isFixed, unsent[ledger.id] == nil {
                            Button(tr("Delete"), systemImage: "trash", role: .destructive) { deleting = ledger }.needsConnection(engine)
                        }
                    }
                    .labelStyle(.iconOnly).buttonStyle(.borderless)
                }
                .width(56)
            }
            .overlay { if found.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "book.closed") } }
        }
        .searchable(text: $text, prompt: tr("Search name or alias"))
        .navigationTitle(tr("Ledgers"))
        .toolbar { Button(tr("New ledger"), systemImage: "plus") { editing = Editing(LedgerForm()) }.labelStyle(.titleAndIcon).disabled(!engine.can("accounting.create")) }
        .sheet(item: $editing) { LedgerSheet(form: $0.value) }
        .confirmationDialog(tr("Delete ledger {name}?", ["name": deleting?.name ?? ""]), isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { ledger in
            Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.delete(ledger) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }
}

struct LedgerSheet: View {
    @Environment(Engine.self) private var engine
    @State var form: LedgerForm

    var body: some View {
        FormSheet(title: form.ledger == nil ? tr("New ledger") : tr("Edit ledger")) { try await engine.save(form) } fields: {
            Group {
                TextField(tr("Name"), text: $form.name)
                Picker(tr("Group"), selection: $form.groupId) {
                    Text(tr("Choose a group")).tag(String?.none)
                    ForEach(engine.accountGroups.filter { $0.isActive != false || $0.id == form.ledger?.groupId }) { Text($0.name).tag(String?.some($0.id)) }
                }
            }
            .disabled(form.ledger?.isFixed == true)
            TextField(tr("Alias"), text: $form.alias)
            TextField(tr("Opening balance"), text: $form.opening)
            NaturePicker(label: tr("Nature"), isCredit: $form.isCredit)
            OptionalDayField(label: tr("Opening date"), date: $form.openingDate)
        }
    }
}

struct NaturePicker: View {
    let label: String
    @Binding var isCredit: Bool

    var body: some View {
        Picker(label, selection: $isCredit) {
            Text(tr("Debit")).tag(false)
            Text(tr("Credit")).tag(true)
        }
        .pickerStyle(.segmented)
    }
}

// MARK: Chart of accounts

struct AccountsView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var text = ""
    @State private var open = Set(AccountGroup.types)
    @State private var editing: Editing<AccountGroup?>?
    @State private var deleting: AccountGroup?

    var body: some View {
        let chart = engine.chart(), found = text.isEmpty ? chart : AccountNode.search(chart, text)
        let rows = AccountNode.flat(found, open: text.isEmpty ? open : AccountNode.ids(found))
        let groups = Dictionary(engine.accountGroups.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        Table(rows) {
            TableColumn(tr("Name")) { node in NodeName(node: node, open: $open) { ui.showStatement(of: node.id) } }.width(min: 280)
            TableColumn(tr("Code")) { Text($0.code ?? "").monospacedDigit() }.width(90)
            TableColumn(tr("Nature")) { node in Text(groups[node.id].map { $0.balanceType == "cr" ? tr("Credit") : tr("Debit") } ?? "") }.width(80)
            TableColumn(tr("Status")) { node in
                if let group = groups[node.id] {
                    Text(group.isActive == false ? tr("Inactive") : group.isSystem == true ? tr("System") : "").foregroundStyle(.secondary)
                }
            }
            .width(80)
            TableColumn("") { node in
                if let group = groups[node.id] {
                    HStack {
                        if engine.can("accounting.edit") { Button(tr("Edit"), systemImage: "pencil") { editing = Editing(group) }.help(tr("Edit")) }
                        if engine.canDelete(group) { Button(tr("Delete"), systemImage: "trash", role: .destructive) { deleting = group }.needsConnection(engine) }
                    }
                    .labelStyle(.iconOnly).buttonStyle(.borderless)
                }
            }
            .width(56)
        }
        .overlay { if rows.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "folder") } }
        .searchable(text: $text, prompt: tr("Search name or code"))
        .navigationTitle(tr("Chart of Accounts"))
        .toolbar {
            OpenButtons(ids: AccountNode.ids(chart), closed: Set(AccountGroup.types), open: $open)
            Button(tr("New group"), systemImage: "plus") { editing = Editing(nil) }.labelStyle(.titleAndIcon).disabled(!engine.can("accounting.create"))
        }
        .sheet(item: $editing) { GroupSheet(group: $0.value) }
        .confirmationDialog(tr("Delete group {name}?", ["name": deleting?.name ?? ""]), isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { group in
            Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.delete(group) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }
}

struct OpenButtons: View {
    let ids: Set<String>
    /// What stays open when all are closed.
    let closed: Set<String>
    @Binding var open: Set<String>

    var body: some View {
        Button(tr("Expand all"), systemImage: "rectangle.expand.vertical") { open = ids }.help(tr("Expand all"))
        Button(tr("Collapse all"), systemImage: "rectangle.compress.vertical") { open = closed }.help(tr("Collapse all"))
    }
}

/// The name in a tree, indented, with an arrow to open a group.
struct NodeName: View {
    let node: AccountNode
    @Binding var open: Set<String>
    /// For a ledger.
    let show: () -> Void

    var body: some View {
        HStack(spacing: 5) {
            if node.kind == .ledger {
                Button(node.name, action: show).buttonStyle(.link).padding(.leading, 17)
            } else {
                Button { open.formSymmetricDifference([node.id]) } label: {
                    HStack(spacing: 5) {
                        Image(systemName: open.contains(node.id) ? "chevron.down" : "chevron.right").font(.caption.bold()).frame(width: 12).foregroundStyle(.secondary)
                            .opacity(node.children.isEmpty ? 0 : 1)
                        Text(node.kind == .type ? Books.account(node.name) : node.name).fontWeight(node.kind == .type ? .bold : .semibold)
                    }
                    .contentShape(.rect)
                }
                .buttonStyle(.plain)
            }
        }
        .lineLimit(1)
        .padding(.leading, CGFloat(node.depth) * 18)
    }
}

struct GroupSheet: View {
    @Environment(Engine.self) private var engine
    let group: AccountGroup?
    @State private var name = ""
    @State private var code = ""
    @State private var type = "asset"
    @State private var parentId: String?
    @State private var isCredit = false
    @State private var isActive = true

    var body: some View {
        FormSheet(title: group == nil ? tr("New group") : tr("Edit group")) {
            try await engine.saveGroup(group, name: name, code: code, type: type, parentId: parentId, isCredit: isCredit, isActive: isActive)
        } fields: {
            ConnectionNote()
            TextField(tr("Name"), text: $name).disabled(group?.isSystem == true)
            if group == nil {
                TextField(tr("Code"), text: $code)
                Picker(tr("Type"), selection: Binding(get: { type }, set: { type = $0; parentId = nil })) { ForEach(AccountGroup.types, id: \.self) { Text(Books.account($0)).tag($0) } }
                Picker(tr("Parent group"), selection: $parentId) {
                    Text(tr("None")).tag(String?.none)
                    ForEach(engine.accountGroups.filter { $0.type == type && $0.isActive != false }) { Text($0.name).tag(String?.some($0.id)) }
                }
            } else {
                Toggle(tr("Active"), isOn: $isActive)
            }
            NaturePicker(label: tr("Nature"), isCredit: $isCredit).disabled(group?.isSystem == true)
        }
        .onAppear {
            guard let group else { return }
            (name, isCredit, isActive) = (group.name, group.balanceType == "cr", group.isActive ?? true)
        }
    }
}

// MARK: Audit trail

struct AuditView: View {
    private struct Query: Hashable { var module: String?; var event: String?; var text: String; var page: Int }

    @Environment(Engine.self) private var engine
    @State private var modules: [AuditModule] = []
    @State private var module: String?
    @State private var event: String?
    @State private var text = ""
    @State private var number = 1
    @State private var shown: AuditEntry?

    var body: some View {
        VStack(spacing: 0) {
            FilterBar {
                PeriodPicker()
                Picker(tr("Module"), selection: Binding(get: { module }, set: { module = $0; number = 1 })) {
                    Text(tr("All modules")).tag(String?.none)
                    ForEach(modules) { Text($0.label).tag(String?.some($0.key)) }
                }
                .labelsHidden().frame(width: 170)
                Picker(tr("Action"), selection: Binding(get: { event }, set: { event = $0; number = 1 })) {
                    Text(tr("All actions")).tag(String?.none)
                    ForEach(["created", "updated", "deleted"], id: \.self) { Text(Self.action($0)).tag(String?.some($0)) }
                }
                .labelsHidden().frame(width: 130)
            }
            Remote(key: Query(module: module, event: event, text: text, page: number), load: { try await engine.auditTrail(module: module, event: event, search: text, page: number) }) { page in
                Table(page.data) {
                    TableColumn(tr("Time")) { Text($0.date?.formatted(date: .numeric, time: .shortened) ?? "") }.width(140)
                    TableColumn(tr("User")) { Text($0.causer?.name ?? tr("System")) }
                    TableColumn(tr("Action")) { Text(Self.action($0.event)) }.width(80)
                    TableColumn(tr("Module")) { entry in Text(modules.first { $0.key == entry.subjectType }?.label ?? entry.subjectType ?? "") }
                    TableColumn(tr("Record")) { Text($0.subjectLabel ?? "") }
                    TableColumn("") { entry in Button(tr("View"), systemImage: "eye") { shown = entry }.labelStyle(.iconOnly).buttonStyle(.borderless) }.width(30)
                }
                .overlay { if page.data.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "clock") } }
                PageButtons(page: page.meta.currentPage, last: page.meta.lastPage, number: $number)
            }
        }
        .searchable(text: Binding(get: { text }, set: { if $0 != text { text = $0; number = 1 } }), prompt: tr("Search changes"))
        .onChange(of: engine.period) { number = 1 }
        .navigationTitle(tr("Audit Trail"))
        .task(id: engine.isOnline) { if modules.isEmpty { modules = (try? await engine.auditModules()) ?? [] } }
        .sheet(item: $shown) { AuditDetail(entry: $0) }
    }

    static func action(_ event: String?) -> String {
        switch event {
        case "created": tr("Created")
        case "updated": tr("Updated")
        case "deleted": tr("Deleted")
        default: event ?? ""
        }
    }
}

struct AuditDetail: View {
    @Environment(\.dismiss) private var dismiss
    let entry: AuditEntry

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text(entry.subjectLabel ?? tr("Changes")).font(.title3.bold())
                Text(AuditView.action(entry.event)).foregroundStyle(.secondary)
                Spacer()
                Text(entry.causer?.name ?? tr("System")).foregroundStyle(.secondary)
            }
            Table(entry.changes) {
                TableColumn(tr("Field")) { Text($0.field) }
                TableColumn(tr("Before")) { Text($0.before).textSelection(.enabled) }
                TableColumn(tr("After")) { Text($0.after).textSelection(.enabled) }
            }
            HStack { Spacer(); Button(tr("Close")) { dismiss() }.keyboardShortcut(.cancelAction) }
        }
        .padding(20)
        .frame(width: 680, height: 420)
        .countsAsSheet()
    }
}
