import ERPCore
import SwiftUI

// MARK: Ledger books

/// Opening balance, entries and closing balance of one ledger.
struct BookTable: View {
    let book: Book
    @State private var shown: VoucherId?

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text(book.head?.name ?? "").fontWeight(.semibold)
                if let group = book.head?.groupName { Text(group).foregroundStyle(.secondary) }
                Spacer()
                Text(verbatim: "\(tr("Opening balance")): \(Books.balance(book.opening))").monospacedDigit()
            }
            .padding(.horizontal, 16).padding(.vertical, 8)
            Table(book.entries) {
                TableColumn(tr("Date")) { Text($0.date.map(Dates.day) ?? "") }.width(85)
                TableColumn(tr("Voucher")) { entry in Button(entry.voucherNumber) { shown = VoucherId(id: entry.voucherId) }.buttonStyle(.link).monospacedDigit() }.width(95)
                TableColumn(tr("Type")) { Text(Books.type($0.voucherType)) }.width(80)
                TableColumn(tr("Narration")) { Text($0.narration ?? "").lineLimit(1) }
                TableColumn(tr("Debit")) { Money($0.debit) }.width(120)
                TableColumn(tr("Credit")) { Money($0.credit) }.width(120)
                TableColumn(tr("Balance")) { Money(balance: $0.balance) }.width(140)
            }
            .overlay { if book.entries.isEmpty { ContentUnavailableView(tr("No entries in this period."), systemImage: "book.closed") } }
            Totals {
                Amount(label: tr("Total debit"), value: book.debit)
                Amount(label: tr("Total credit"), value: book.credit)
                TextAmount(label: tr("Closing balance"), text: Books.balance(book.closing))
            }
        }
        .sheet(item: $shown) { VoucherDetail(voucherId: $0.id) }
    }
}

struct Totals<Content: View>: View {
    @ViewBuilder var content: Content
    var body: some View {
        Divider()
        HStack(spacing: 28) { Spacer(); content }.padding(.horizontal, 20).padding(.vertical, 10).background(.bar)
    }
}

struct TextAmount: View {
    let label: String
    let text: String
    var color = Color.primary

    var body: some View {
        VStack(alignment: .leading) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(text).monospacedDigit().bold().foregroundStyle(color).lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }
}

struct StatementView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui

    var body: some View {
        @Bindable var ui = ui
        VStack(spacing: 0) {
            FilterBar {
                PeriodPicker()
                LedgerField(ledgers: engine.ledgers, ledgerId: $ui.statementOf, showsBalance: false).frame(width: 300)
            }
            if let id = ui.statementOf {
                Remote(key: id, load: { try await engine.statement(of: id) }) { BookTable(book: $0) }
            } else {
                ContentUnavailableView(tr("Choose a ledger"), systemImage: "book.closed").frame(maxHeight: .infinity)
            }
        }
        .navigationTitle(tr("Ledger Statement"))
    }
}

struct CashBookView: View {
    @Environment(Engine.self) private var engine

    var body: some View {
        VStack(spacing: 0) {
            FilterBar { PeriodPicker() }
            Remote(key: 0, load: { try await engine.cashBook() }) { BookTable(book: $0) }
        }
        .navigationTitle(tr("Cash Book"))
    }
}

struct BankBookView: View {
    @Environment(Engine.self) private var engine
    @State private var bankId: String?

    var body: some View {
        VStack(spacing: 0) {
            Remote(key: bankId, load: { try await engine.bankBook(bankId) }) { book in
                FilterBar {
                    PeriodPicker()
                    if let book {
                        Picker(tr("Bank"), selection: Binding(get: { bankId ?? book.head?.id }, set: { bankId = $0 })) {
                            ForEach(book.banks) { Text($0.name).tag(String?.some($0.id)) }
                        }
                        .labelsHidden().frame(width: 220)
                    }
                }
            } content: { BookTable(book: $0) }
        }
        .navigationTitle(tr("Bank Book"))
    }
}

struct DayBookView: View {
    private struct Row: Identifiable {
        var id: String
        var entry: DayBook.Entry?
        var line: DayBook.Line?
    }

    @Environment(Engine.self) private var engine
    @State private var shown: VoucherId?

    var body: some View {
        VStack(spacing: 0) {
            FilterBar { PeriodPicker() }
            Remote(key: 0, load: { try await engine.dayBook() }) { book in
                let rows = book.data.flatMap { entry in
                    [Row(id: entry.id, entry: entry)] + entry.lines.enumerated().map { Row(id: "\(entry.id)-\($0.offset)", line: $0.element) }
                }
                Table(rows) {
                    TableColumn(tr("Voucher")) { row in
                        if let entry = row.entry { Button(entry.voucherNumber) { shown = VoucherId(id: entry.voucherId) }.buttonStyle(.link).monospacedDigit() }
                    }
                    .width(95)
                    TableColumn(tr("Date")) { Text($0.entry?.date.map(Dates.day) ?? "") }.width(85)
                    TableColumn(tr("Type")) { Text($0.entry.map { Books.type($0.voucherType) } ?? "") }.width(80)
                    TableColumn(tr("Particulars")) { row in
                        if let line = row.line { Text(line.ledgerName).foregroundStyle(.secondary).padding(.leading, 18) } else { Text(row.entry?.narration ?? "").lineLimit(1) }
                    }
                    TableColumn(tr("Debit")) { row in Money(row.entry?.totalDebit ?? row.line?.debit ?? 0).foregroundStyle(row.line == nil ? .primary : .secondary) }.width(120)
                    TableColumn(tr("Credit")) { row in Money(row.entry?.totalCredit ?? row.line?.credit ?? 0).foregroundStyle(row.line == nil ? .primary : .secondary) }.width(120)
                }
                .overlay { if rows.isEmpty { ContentUnavailableView(tr("No entries in this period."), systemImage: "book.closed") } }
                Totals {
                    Amount(label: tr("Total debit"), value: book.summary.totalDebit, isStrong: true)
                    Amount(label: tr("Total credit"), value: book.summary.totalCredit, isStrong: true)
                }
            }
        }
        .sheet(item: $shown) { VoucherDetail(voucherId: $0.id) }
        .navigationTitle(tr("Day Book"))
    }
}

// MARK: Trees

struct TrialBalanceView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var open = Set(AccountGroup.types)
    @State private var showsZero = false

    var body: some View {
        VStack(spacing: 0) {
            Remote(key: 0, load: { try await engine.trialBalance() }) { report in
                FilterBar {
                    PeriodPicker()
                    Toggle(tr("Show zero balances"), isOn: $showsZero)
                    OpenButtons(ids: AccountNode.ids(AccountNode.byType(report?.data ?? [])), closed: Set(AccountGroup.types), open: $open).labelStyle(.iconOnly)
                }
            } content: { report in
                let rows = AccountNode.flat(AccountNode.byType(report.data), open: open, showsZero: showsZero)
                Table(rows) {
                    TableColumn(tr("Particulars")) { node in NodeName(node: node, open: $open) { ui.showStatement(of: node.id) } }.width(min: 200, ideal: 260)
                    TableColumn("\(tr("Opening balance")) \(tr("Dr"))") { Money($0.sums.openingDebit) }.width(min: 90)
                    TableColumn("\(tr("Opening balance")) \(tr("Cr"))") { Money($0.sums.openingCredit) }.width(min: 90)
                    TableColumn(tr("Debit")) { Money($0.sums.debit) }.width(min: 90)
                    TableColumn(tr("Credit")) { Money($0.sums.credit) }.width(min: 90)
                    TableColumn("\(tr("Closing balance")) \(tr("Dr"))") { Money($0.sums.closingDebit).fontWeight(.medium) }.width(min: 90)
                    TableColumn("\(tr("Closing balance")) \(tr("Cr"))") { Money($0.sums.closingCredit).fontWeight(.medium) }.width(min: 90)
                }
                .overlay { if rows.isEmpty { ContentUnavailableView(tr("No entries in this period."), systemImage: "scalemass") } }
                Totals {
                    if report.summary.difference != 0 { TextAmount(label: tr("Difference"), text: Books.balance(report.summary.difference), color: .red) }
                    Amount(label: tr("Total debit"), value: report.summary.totalDebit, isStrong: true)
                    Amount(label: tr("Total credit"), value: report.summary.totalCredit, isStrong: true)
                }
            }
        }
        .navigationTitle(tr("Trial Balance"))
    }
}

/// One side of the profit and loss or the balance sheet.
struct ReportSide: View {
    struct Extra { var label: String; var amount: Double }

    @Environment(UI.self) private var ui
    let title: String
    let nodes: [AccountNode]
    let amount: (AccountNode.Sums) -> Double
    /// Shown above and below the accounts, when not 0.
    var before: Extra?
    var after: Extra?
    let total: Double
    let showsZero: Bool
    @Binding var open: Set<String>

    var body: some View {
        VStack(spacing: 0) {
            HStack { Text(title).font(.headline); Spacer(); Text(tr("Amount")).font(.caption).foregroundStyle(.secondary) }.padding(.horizontal, 16).padding(.vertical, 10)
            Divider()
            List {
                extra(before)
                ForEach(AccountNode.flat(nodes, open: open, showsZero: showsZero)) { node in
                    HStack {
                        NodeName(node: node, open: $open) { ui.showStatement(of: node.id) }
                        Spacer()
                        Text(Books.money(amount(node.sums))).monospacedDigit().fontWeight(node.kind == .ledger ? .regular : .semibold)
                    }
                }
                extra(after)
            }
            .listStyle(.plain)
            Divider()
            HStack { Text(tr("Total")); Spacer(); Text(rupees(total)).monospacedDigit() }.bold().padding(.horizontal, 16).padding(.vertical, 10)
        }
        .background(.background)
        .clipShape(.rect(cornerRadius: 8))
        .overlay { RoundedRectangle(cornerRadius: 8).strokeBorder(.separator) }
    }

    @ViewBuilder private func extra(_ extra: Extra?) -> some View {
        if let extra, extra.amount != 0 {
            HStack { Text(extra.label).padding(.leading, 17); Spacer(); Text(rupees(extra.amount)).monospacedDigit() }.fontWeight(.semibold).foregroundStyle(.tint)
        }
    }
}

struct ProfitLossView: View {
    @Environment(Engine.self) private var engine
    @State private var open: Set<String> = []
    @State private var showsZero = false

    var body: some View {
        Remote(key: 0, load: { try await engine.profitAndLoss() }) { report in
            FilterBar {
                PeriodPicker()
                Toggle(tr("Show zero balances"), isOn: $showsZero)
                OpenButtons(ids: AccountNode.ids(AccountNode.byType(report?.data ?? [])), closed: [], open: $open).labelStyle(.iconOnly)
            }
        } content: { report in
            let expenses = AccountNode.tree(report.data, types: ["expense"]), income = AccountNode.tree(report.data, types: ["income"]), sum = report.summary
            VStack(spacing: 0) {
                HStack(spacing: 16) {
                    ReportSide(title: tr("Expenses"), nodes: expenses, amount: \.amount, before: .init(label: tr("Opening stock"), amount: sum.openingStock),
                               total: sum.totalExpense + sum.openingStock, showsZero: showsZero, open: $open)
                    ReportSide(title: tr("Income"), nodes: income, amount: \.amount, after: .init(label: tr("Closing stock"), amount: sum.closingStock),
                               total: sum.totalIncome + sum.closingStock, showsZero: showsZero, open: $open)
                }
                .padding(16)
                Totals {
                    TextAmount(label: sum.netProfitLoss < 0 ? tr("Net loss") : tr("Net profit"), text: rupees(abs(sum.netProfitLoss)), color: sum.netProfitLoss < 0 ? .red : .green)
                }
            }
        }
        .navigationTitle(tr("Profit & Loss"))
    }
}

struct BalanceSheetView: View {
    @Environment(Engine.self) private var engine
    @State private var open: Set<String> = []
    @State private var showsZero = false

    var body: some View {
        Remote(key: 0, load: { try await engine.balanceSheet() }) { report in
            FilterBar {
                PeriodPicker()
                Toggle(tr("Show zero balances"), isOn: $showsZero)
                OpenButtons(ids: AccountNode.ids(AccountNode.byType(report?.data ?? [])), closed: [], open: $open).labelStyle(.iconOnly)
                Text(tr("Position on {date}", ["date": engine.periodEnd])).foregroundStyle(.secondary)
            }
        } content: { report in
            let owed = AccountNode.tree(report.data, types: ["liability", "equity"]), assets = AccountNode.tree(report.data, types: ["asset"]), sum = report.summary
            VStack(spacing: 0) {
                HStack(spacing: 16) {
                    ReportSide(title: tr("Liabilities and equity"), nodes: owed, amount: { $0.closingCredit - $0.closingDebit },
                               after: .init(label: sum.signedProfit < 0 ? tr("Net loss") : tr("Net profit"), amount: sum.signedProfit),
                               total: sum.totalLiabilitiesEquity + sum.signedProfit, showsZero: showsZero, open: $open)
                    ReportSide(title: tr("Assets"), nodes: assets, amount: { $0.closingDebit - $0.closingCredit }, after: .init(label: tr("Closing stock"), amount: sum.closingStock),
                               total: sum.totalAssets + sum.closingStock, showsZero: showsZero, open: $open)
                }
                .padding(16)
                if abs(sum.difference) >= 0.01 {
                    Totals { Label(tr("Out of balance: {amount}", ["amount": rupees(abs(sum.difference))]), systemImage: "exclamationmark.triangle").foregroundStyle(.red) }
                }
            }
        }
        .navigationTitle(tr("Balance Sheet"))
    }
}
