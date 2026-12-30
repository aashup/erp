import Foundation

public struct FinancialYear: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var label: String
    public var startDate: String
    public var endDate: String
    public var isCurrent: Bool?

    /// Years run on days in India, both ends included.
    func covers(_ day: String) -> Bool { startDate.prefix(10) <= day && day <= endDate.prefix(10) }
}

public struct AccountGroup: Codable, Sendable, Hashable, Identifiable {
    public static let types = ["asset", "liability", "equity", "income", "expense"]

    public var id: String
    public var parentId: String?
    public var code: String?
    public var name: String
    public var type: String
    public var systemKey: String?
    public var isSystem: Bool?
    public var isActive: Bool?
    public var balanceType: String?
}

public struct Ledger: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var alias: String?
    public var groupId: String?
    @Loose public var openingBalance: Double
    public var openingType: String?
    public var openingDate: String?
    public var isSystem: Bool?
    public var systemKey: String?
    /// The party or employee it belongs to.
    public var ledgerableId: String?

    /// The server finds or renames these itself, so their name and group stay as they are.
    public var isFixed: Bool { isSystem == true || ledgerableId != nil }
}

/// What the accounting pages show: a financial year, or the days from one to another.
public enum Period: Sendable, Hashable {
    case year(String)
    case days(Date, Date)
}

/// An answer of the server, or the one kept from last time.
public struct Fetched<Value: Sendable>: Sendable {
    public var value: Value
    /// Set when the server could not be reached.
    public var savedAt: Date?

    public func map<Other: Sendable>(_ change: (Value) -> Other) -> Fetched<Other> { Fetched<Other>(value: change(value), savedAt: savedAt) }
}

public struct Voucher: Decodable, Sendable, Identifiable {
    public struct Line: Decodable, Sendable, Identifiable {
        public struct Account: Decodable, Sendable {
            public struct Group: Decodable, Sendable { public var name: String }
            public var name: String
            public var group: Group?
        }
        public var id: String
        @Loose public var debit: Double
        @Loose public var credit: Double
        public var narration: String?
        public var ledger: Account?
    }

    public var id: String
    public var voucherNumber: String
    public var voucherDate: String
    public var voucherType: String
    public var narration: String?
    public var source: String?
    public var lines: [Line]?

    public var date: Date? { Dates.parse(voucherDate) }
    public var amount: Double { (lines ?? []).reduce(0) { $0 + $1.debit } }
}

public struct Paged<Row: Decodable & Sendable>: Decodable, Sendable {
    public var data: [Row]
    public var currentPage: Int
    public var lastPage: Int
    public static var empty: Self { .init(data: [], currentPage: 1, lastPage: 1) }
}

/// A payment to, or a receipt from, a customer or vendor.
public struct PartyPayment: Codable, Sendable, Identifiable, Equatable {
    public struct Name: Codable, Sendable, Equatable { public var name: String }

    public var id: String
    public var receiptNumber: String
    public var receiptDate: String
    public var type: String
    @Loose public var amount: Double
    public var paymentMode: String
    public var notes: String?
    public var party: Name?

    public var date: Date? { Dates.parse(receiptDate) }
}

/// The statement of one ledger: opening balance, entries, closing balance. Debit is positive.
public struct Book: Sendable {
    public struct Head: Decodable, Sendable {
        public var id: String
        public var name: String
        public var groupName: String?
        @Loose public var openingDebit: Double
        @Loose public var openingCredit: Double
    }

    public struct Entry: Decodable, Sendable, Identifiable {
        /// Its place in the statement: a voucher can have two lines for one ledger.
        public internal(set) var id = 0
        public var voucherId: String
        public var voucherNumber: String
        public var voucherDate: String
        public var voucherType: String
        public var narration: String?
        @Loose public var debit: Double
        @Loose public var credit: Double
        @Loose public var balance: Double

        public var date: Date? { Dates.parse(voucherDate) }
        private enum CodingKeys: CodingKey { case voucherId, voucherNumber, voucherDate, voucherType, narration, debit, credit, balance }
    }

    public struct Bank: Decodable, Sendable, Identifiable, Hashable { public var id: String; public var name: String }

    struct Answer: Decodable, Sendable {
        var ledger: Head?
        var selectedLedger: Head?
        var banks: [Bank]?
        var data: [Entry]
        @Loose var closingBalance: Double
    }

    public var head: Head?
    public var banks: [Bank]
    /// Oldest first.
    public var entries: [Entry]
    public var closing: Double

    public var opening: Double { (head?.openingDebit ?? 0) - (head?.openingCredit ?? 0) }
    public var debit: Double { entries.reduce(0) { $0 + $1.debit } }
    public var credit: Double { entries.reduce(0) { $0 + $1.credit } }

    init(_ answer: Answer, newestFirst: Bool) {
        head = answer.ledger ?? answer.selectedLedger
        banks = answer.banks ?? []
        entries = (newestFirst ? answer.data.reversed() : answer.data).enumerated().map { index, entry in
            var entry = entry
            entry.id = index
            return entry
        }
        closing = answer.closingBalance
    }
}

public struct DayBook: Decodable, Sendable {
    public struct Line: Decodable, Sendable { public var ledgerName: String; @Loose public var debit: Double; @Loose public var credit: Double }
    public struct Entry: Decodable, Sendable, Identifiable {
        public var voucherId: String
        public var voucherNumber: String
        public var voucherDate: String
        public var voucherType: String
        public var narration: String?
        public var lines: [Line]
        @Loose public var totalDebit: Double
        @Loose public var totalCredit: Double

        public var id: String { voucherId }
        public var date: Date? { Dates.parse(voucherDate) }
    }
    public struct Summary: Decodable, Sendable { @Loose public var totalDebit: Double; @Loose public var totalCredit: Double }

    public var data: [Entry]
    public var summary: Summary
}

/// The flat rows of a report. A row's `parentId` is the group above it.
public struct AccountReport: Decodable, Sendable {
    public struct Row: Decodable, Sendable {
        public var accountId: String
        public var name: String
        public var code: String?
        public var type: String
        public var parentId: String?
        public var isGroup: Bool
        @Loose public var openingDebit: Double
        @Loose public var openingCredit: Double
        @Loose public var txnDebit: Double
        @Loose public var txnCredit: Double
        @Loose public var closingDebit: Double
        @Loose public var closingCredit: Double
        /// Only in the profit and loss.
        @Loose public var amount: Double
    }

    /// Each report fills some of these; the others are 0.
    public struct Summary: Decodable, Sendable {
        @Loose public var totalDebit: Double
        @Loose public var totalCredit: Double
        @Loose public var difference: Double
        @Loose public var totalIncome: Double
        @Loose public var totalExpense: Double
        @Loose public var openingStock: Double
        @Loose public var closingStock: Double
        @Loose public var netProfitLoss: Double
        @Loose public var totalAssets: Double
        @Loose public var totalLiabilitiesEquity: Double
        @Loose public var netProfit: Double
        public var isProfit: Bool?

        /// Net profit, or net loss as a negative number, in the balance sheet.
        public var signedProfit: Double { isProfit == false ? -netProfit : netProfit }
    }

    public var data: [Row]
    public var summary: Summary
}

/// A type, group or ledger with everything below it.
public struct AccountNode: Sendable, Identifiable {
    public enum Kind: Sendable { case type, group, ledger }

    public struct Sums: Sendable, Equatable {
        public var openingDebit = 0.0, openingCredit = 0.0, debit = 0.0, credit = 0.0, closingDebit = 0.0, closingCredit = 0.0, amount = 0.0
        public var isZero: Bool { self == Sums() }

        init() {}

        init(_ row: AccountReport.Row) {
            (openingDebit, openingCredit, debit, credit) = (row.openingDebit, row.openingCredit, row.txnDebit, row.txnCredit)
            (closingDebit, closingCredit, amount) = (row.closingDebit, row.closingCredit, row.amount)
        }

        /// Rounded, so that sums that cancel out are exactly 0.
        init(of parts: [Sums]) {
            func sum(_ path: KeyPath<Sums, Double>) -> Double { (parts.reduce(0) { $0 + $1[keyPath: path] } * 100).rounded() / 100 + 0 }
            (openingDebit, openingCredit, debit, credit) = (sum(\.openingDebit), sum(\.openingCredit), sum(\.debit), sum(\.credit))
            (closingDebit, closingCredit, amount) = (sum(\.closingDebit), sum(\.closingCredit), sum(\.amount))
        }
    }

    public var id: String
    /// For a type, "asset" and so on.
    public var name: String
    public var code: String?
    public var kind: Kind
    public var sums: Sums
    public var children: [AccountNode]
    /// How deep it is shown.
    public var depth = 0

    /// The groups and ledgers of these types, groups first, then by name. One whose group is missing stands at the top.
    public static func tree(_ rows: [AccountReport.Row], types: [String]) -> [AccountNode] {
        let rows = rows.filter { types.contains($0.type) }
        let groups = Set(rows.filter(\.isGroup).map(\.accountId))
        let below = Dictionary(grouping: rows) { $0.parentId.flatMap { groups.contains($0) ? $0 : nil } }
        func nodes(_ parent: String?) -> [AccountNode] {
            (below[parent] ?? []).sorted { $0.isGroup == $1.isGroup ? $0.name.localizedStandardCompare($1.name) == .orderedAscending : $0.isGroup }.map { row in
                let children = row.isGroup ? nodes(row.accountId) : []
                return AccountNode(id: row.accountId, name: row.name, code: row.code, kind: row.isGroup ? .group : .ledger,
                                   sums: row.isGroup ? Sums(of: children.map(\.sums)) : Sums(row), children: children)
            }
        }
        return nodes(nil)
    }

    /// The same under the five types; a type with nothing in it is left out.
    public static func byType(_ rows: [AccountReport.Row]) -> [AccountNode] {
        AccountGroup.types.compactMap { type in
            let children = tree(rows, types: [type])
            return children.isEmpty ? nil : AccountNode(id: type, name: type, kind: .type, sums: Sums(of: children.map(\.sums)), children: children)
        }
    }

    /// The rows to show, each below its group when that is open.
    public static func flat(_ nodes: [AccountNode], open: Set<String>, showsZero: Bool = true, depth: Int = 0) -> [AccountNode] {
        nodes.filter { showsZero || !$0.sums.isZero }.flatMap { node -> [AccountNode] in
            var node = node
            node.depth = depth
            return [node] + (open.contains(node.id) ? flat(node.children, open: open, showsZero: showsZero, depth: depth + 1) : [])
        }
    }

    /// Everything that can be opened.
    public static func ids(_ nodes: [AccountNode]) -> Set<String> {
        nodes.reduce(into: []) { ids, node in
            guard node.kind != .ledger else { return }
            ids.insert(node.id)
            ids.formUnion(Self.ids(node.children))
        }
    }

    /// What has the text in its name or code, with the groups above it.
    public static func search(_ nodes: [AccountNode], _ text: String) -> [AccountNode] {
        nodes.compactMap { node in
            if node.kind != .type, node.name.localizedCaseInsensitiveContains(text) || (node.kind == .group && node.code?.localizedCaseInsensitiveContains(text) == true) { return node }
            var node = node
            node.children = search(node.children, text)
            return node.children.isEmpty ? nil : node
        }
    }
}

public struct AuditEntry: Decodable, Sendable, Identifiable {
    public struct Causer: Decodable, Sendable { public var name: String }

    public struct Change: Sendable, Identifiable, Equatable {
        public var field: String
        public var before: String
        public var after: String
        public var id: String { field }
    }

    struct Value: Decodable, Equatable, Sendable {
        var text: String

        init(from decoder: Decoder) throws {
            let value = try decoder.singleValueContainer()
            if value.decodeNil() { text = "" }
            else if let flag = try? value.decode(Bool.self) { text = flag ? "true" : "false" }
            else if let number = try? value.decode(Double.self) { text = Input.text(number) }
            else if let string = try? value.decode(String.self) { text = string }
            else { text = "…" }
        }
    }

    public var id: Int
    public var createdAt: String?
    public var event: String?
    public var subjectType: String?
    public var subjectLabel: String?
    public var causer: Causer?
    public var changes: [Change]

    public var date: Date? { createdAt.flatMap(Dates.parse) }

    private enum CodingKeys: CodingKey { case id, createdAt, event, subjectType, subjectLabel, causer, properties }
    private struct Properties: Decodable { var attributes: [String: Value]?; var old: [String: Value]? }
    private static let hidden = ["updated_at_local", "synced_at", "sync_status"]

    public init(from decoder: Decoder) throws {
        let entry = try decoder.container(keyedBy: CodingKeys.self)
        id = try entry.decode(Int.self, forKey: .id)
        createdAt = try entry.decodeIfPresent(String.self, forKey: .createdAt)
        event = try entry.decodeIfPresent(String.self, forKey: .event)
        subjectType = try entry.decodeIfPresent(String.self, forKey: .subjectType)
        subjectLabel = try entry.decodeIfPresent(String.self, forKey: .subjectLabel)
        causer = try entry.decodeIfPresent(Causer.self, forKey: .causer)
        // PHP writes an empty object as []
        let properties = try? entry.decode(Properties.self, forKey: .properties)
        let after = properties?.attributes ?? [:], before = properties?.old ?? [:]
        changes = Set(after.keys).union(before.keys).subtracting(Self.hidden).sorted().compactMap { field in
            let change = Change(field: field, before: before[field]?.text ?? "", after: after[field]?.text ?? "")
            return change.before == change.after ? nil : change
        }
    }
}

public struct AuditPage: Decodable, Sendable {
    public struct Meta: Decodable, Sendable { public var currentPage: Int; public var lastPage: Int }
    public var data: [AuditEntry]
    public var meta: Meta
}

public struct AuditModule: Decodable, Sendable, Hashable, Identifiable {
    public var key: String
    public var label: String
    public var id: String { key }
}

// MARK: Forms

public struct VoucherForm: Sendable, Equatable {
    public enum Kind: String, Sendable, CaseIterable { case payment, receipt, contra, journal }

    public struct Line: Sendable, Equatable, Identifiable {
        public let id = UUID()
        public var ledgerId: String?
        /// For a payment or receipt.
        public var amount = ""
        /// For a contra or journal.
        public var debit = "", credit = ""
        public var narration = ""
        public init() {}
    }

    public var kind: Kind
    public var date = Date()
    public var narration = ""
    /// The cash or bank ledger of a payment or receipt.
    public var mainId: String?
    public var lines: [Line]

    public init(_ kind: Kind) {
        self.kind = kind
        lines = kind.isDouble ? [Line(), Line()] : [Line()]
    }

    /// While typing, what is not a number counts as 0. Saving refuses it.
    public var totals: (debit: Double, credit: Double) {
        func sum(_ path: KeyPath<Line, String>) -> Double { Double(lines.reduce(0) { $0 + Money.paise(Input.parse($1[keyPath: path]) ?? 0) }) / 100 }
        if kind.isDouble { return (sum(\.debit), sum(\.credit)) }
        let total = sum(\.amount)
        return (total, total)
    }
}

extension VoucherForm.Kind {
    /// Debit and credit are typed per line.
    public var isDouble: Bool { self == .contra || self == .journal }
}

enum Money {
    static func paise(_ amount: Double) -> Int { abs(amount) < 1e14 ? Int((amount * 100).rounded()) : 0 }
}

/// An invoice with something left to pay.
public struct Unpaid: Sendable, Identifiable, Hashable {
    public var id: String
    public var number: String
    public var date: Date?
    public var due: Double

    public init(id: String, number: String, date: Date? = nil, due: Double) { (self.id, self.number, self.date, self.due) = (id, number, date, due) }
}

public struct PaymentForm: Sendable, Equatable {
    public static let modes = ["cash", "bank", "cheque", "upi", "other"]

    /// Made once, so that saving again cannot make a second payment.
    public let id = Cart.newId()
    public var isReceipt: Bool { didSet { if isReceipt != oldValue { invoice = nil } } }
    public var party: Party? { didSet { if party?.id != oldValue?.id { invoice = nil } } }
    public var invoice: Unpaid? { didSet { if let invoice, invoice != oldValue { amount = Input.text(invoice.due) } } }
    public var date = Date()
    public var amount = ""
    public var mode = "cash"
    public var reference = "", bankName = "", notes = ""

    public init(isReceipt: Bool, party: Party? = nil, invoice: Unpaid? = nil) {
        self.isReceipt = isReceipt
        self.party = party
        self.invoice = invoice
        if let invoice { amount = Input.text(invoice.due) }
    }
}

struct PaymentRequest: Codable, Sendable {
    var id: String
    var partyId: String
    var type: String
    var receiptNumber: String
    var receiptDate: String
    var amount: Double
    var paymentMode: String
    var referenceNumber: String?
    var bankName: String?
    var notes: String?
    var salesInvoiceId: String?
    var purchaseInvoiceId: String?
    var invoiceId: String? { salesInvoiceId ?? purchaseInvoiceId }
}

public struct LedgerForm: Sendable, Equatable {
    /// nil for a new one.
    public var ledger: Ledger?
    public var name = "", alias = ""
    public var groupId: String?
    public var opening = ""
    public var isCredit = false
    public var openingDate: Date?

    public init(_ ledger: Ledger? = nil) {
        guard let ledger else { return }
        self.ledger = ledger
        name = ledger.name
        alias = ledger.alias ?? ""
        groupId = ledger.groupId
        opening = ledger.openingBalance == 0 ? "" : Input.text(ledger.openingBalance)
        isCredit = ledger.openingType == "cr"
        openingDate = Dates.date(ymd: ledger.openingDate)
    }
}

extension Input {
    /// An amount in rupees with at most 2 decimals, as the server keeps it.
    static func money(_ text: String, _ field: String, emptyIs: Double? = nil) throws -> Double {
        let number = try amount(text, field, emptyIs: emptyIs)
        let parts = text.trimmingCharacters(in: .whitespaces).split(separator: ".", omittingEmptySubsequences: false)
        if parts.count == 2, parts[1].reversed().drop(while: { $0 == "0" }).count > 2 {
            throw Problem(text: tr("{field} can have at most 2 decimals.", ["field": field]))
        }
        return number
    }
}

// MARK: -

extension Engine {
    // MARK: Reading from the server

    /// The server's answer, which is kept, or the kept one when the server cannot be reached.
    func fetch<T: Decodable & Sendable>(_ type: T.Type, _ path: String, _ query: [String: String] = [:]) async throws -> Fetched<T> {
        try allow("accounting.view")
        return try await fetchAny(type, path, query)
    }

    private func fetch<T: Decodable & Sendable>(_ path: String, _ query: [String: String]) async throws -> Fetched<T> { try await fetch(T.self, path, query) }

    func fetchAny<T: Decodable & Sendable>(_ type: T.Type, _ path: String, _ query: [String: String]) async throws -> Fetched<T> {
        let key = path + "?" + query.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: "&")
        let account = user?.id
        do {
            // While offline do not wait for a timeout: the connection is watched elsewhere
            if !isOnline, let kept = try await kept(type, key) { return kept }
            let answer = try await reach { try await $0.get(path, query) }
            let value = try JSON.decoder.decode(type, from: answer)
            // After signing out in the meantime it must not stay on this computer
            guard account != nil, user?.id == account else { throw CancellationError() }
            try? await store.keep(key, String(decoding: answer, as: UTF8.self), at: Dates.now())
            return Fetched(value: value)
        } catch APIError.unreachable {
            if user?.id == account, let kept = try await kept(type, key) { return kept }
            throw problem(.unreachable)
        } catch let error as APIError {
            throw problem(error)
        }
    }

    private func kept<T: Decodable & Sendable>(_ type: T.Type, _ key: String) async throws -> Fetched<T>? {
        guard let (body, at) = try await store.kept(key), let value = JSON.read(type, body) else { return nil }
        return Fetched(value: value, savedAt: Dates.parse(at))
    }

    // MARK: Period

    func year(covering date: Date) -> FinancialYear? {
        let day = Dates.ymd(date)
        return years.first { $0.covers(day) }
    }

    /// The chosen one, else this year.
    public var shownPeriod: Period {
        if case .year(let id) = period, years.contains(where: { $0.id == id }) { return .year(id) }
        if case .days = period { return period! }
        guard let year = year(covering: Date()) ?? years.first(where: { $0.isCurrent == true }) ?? years.first else { return .days(Date(), Date()) }
        return .year(year.id)
    }

    /// The last day of the period.
    public var periodEnd: String {
        switch shownPeriod {
        case .year(let id): Dates.day(ymd: years.first { $0.id == id }?.endDate)
        case .days(_, let last): Dates.day(last)
        }
    }

    private func query(_ more: [String: String?] = [:]) throws -> [String: String] {
        var query = more.compactMapValues { $0?.isEmpty == true ? nil : $0 }
        switch shownPeriod {
        case .year(let id): query["financial_year_id"] = id
        case .days(let first, let last):
            guard Dates.ymd(first) <= Dates.ymd(last) else { throw Problem(text: tr("The first day cannot be after the last day.")) }
            query["date_from"] = Dates.midnight(first)
            query["date_to"] = Dates.lastSecond(last)
        }
        return query
    }

    // MARK: Vouchers

    public func isCashOrBank(_ ledger: Ledger) -> Bool {
        guard let group = accountGroups.first(where: { $0.id == ledger.groupId }) else { return false }
        return ["cash_account", "bank_account"].contains(group.systemKey)
    }

    public func vouchers(type: String?, search: String, page: Int) async throws -> Fetched<Paged<Voucher>> {
        try await fetch("/vouchers", query(["voucher_type": type, "search": Input.optional(search), "per_page": "50", "page": "\(page)"]))
    }

    public func voucher(_ id: String) async throws -> Fetched<Voucher> {
        struct Answer: Decodable, Sendable { var data: Voucher }
        let answer = try await fetch(Answer.self, "/vouchers/\(id)")
        return Fetched(value: answer.value.data, savedAt: answer.savedAt)
    }

    /// Debit is positive. Nil when the server does not say.
    public func balance(of ledgerId: String) async -> Double? {
        struct Answer: Decodable, Sendable {
            struct Data: Decodable, Sendable { @Loose var balance: Double; var balanceType: String }
            var data: Data
        }
        guard isOnline, let answer = try? await reach({ try JSON.decoder.decode(Answer.self, from: try await $0.get("/ledgers/\(ledgerId)/balance")).data }) else { return nil }
        return answer.balanceType == "cr" ? -answer.balance : answer.balance
    }

    private struct VoucherRequest: Encodable {
        struct Line: Encodable { var ledgerId: String; var debit: Double; var credit: Double; var narration: String? }
        var financialYearId: String
        var voucherDate: String
        var voucherType: String
        var narration: String?
        var lines: [Line]
    }

    private func request(_ form: VoucherForm) throws -> VoucherRequest {
        guard let year = year(covering: form.date) else { throw Problem(text: tr("No financial year covers this date.")) }
        let cashOrBank = Set(ledgers.filter(isCashOrBank).map(\.id))
        let lines = try form.lines.enumerated().map { index, line in
            do {
                guard let ledger = line.ledgerId else { throw Problem(text: tr("Choose a ledger")) }
                let narration = Input.optional(line.narration)
                guard form.kind.isDouble else {
                    let amount = try Input.money(line.amount, tr("Amount"))
                    guard amount > 0 else { throw Problem(text: tr("{field} must be above 0.", ["field": tr("Amount")])) }
                    return form.kind == .payment ? VoucherRequest.Line(ledgerId: ledger, debit: amount, credit: 0, narration: narration)
                        : VoucherRequest.Line(ledgerId: ledger, debit: 0, credit: amount, narration: narration)
                }
                guard form.kind == .journal || cashOrBank.contains(ledger) else { throw Problem(text: tr("Choose a cash or bank ledger.")) }
                let debit = try Input.money(line.debit, tr("Debit"), emptyIs: 0), credit = try Input.money(line.credit, tr("Credit"), emptyIs: 0)
                guard (debit > 0) != (credit > 0) else { throw Problem(text: tr("Enter a debit or a credit, not both.")) }
                return VoucherRequest.Line(ledgerId: ledger, debit: debit, credit: credit, narration: narration)
            } catch let problem as Problem {
                throw Problem(text: tr("Line {number}: {problem}", ["number": "\(index + 1)", "problem": problem.text]))
            }
        }
        var all = lines
        if form.kind.isDouble {
            guard lines.count >= 2 else { throw Problem(text: tr("Add at least two lines.")) }
        } else {
            guard let main = form.mainId, cashOrBank.contains(main) else { throw Problem(text: tr("Choose a cash or bank ledger.")) }
            guard !lines.isEmpty else { throw Problem(text: tr("Add at least one line.")) }
            let total = form.totals.debit
            all.insert(form.kind == .payment ? .init(ledgerId: main, debit: 0, credit: total) : .init(ledgerId: main, debit: total, credit: 0), at: 0)
        }
        guard Set(all.map(\.ledgerId)).count == all.count else { throw Problem(text: tr("A ledger can be used only once.")) }
        guard all.reduce(0, { $0 + Money.paise($1.debit) }) == all.reduce(0, { $0 + Money.paise($1.credit) }) else {
            throw Problem(text: tr("Total debit and total credit must be equal."))
        }
        return VoucherRequest(financialYearId: year.id, voucherDate: Dates.midnight(form.date), voucherType: form.kind.rawValue, narration: Input.optional(form.narration), lines: all)
    }

    /// Gives the number the server chose.
    @discardableResult
    public func save(_ form: VoucherForm) async throws -> String {
        struct Answer: Decodable, Sendable { var data: Voucher }
        try allow("accounting.create")
        let body = try JSON.encoder.encode(try request(form))
        return try await online { try JSON.decoder.decode(Answer.self, from: try await $0.post("/vouchers", body)).data.voucherNumber }
    }

    // MARK: Payments and receipts

    public func payments(type: String?, search: String, page: Int) async throws -> Fetched<Paged<PartyPayment>> {
        var query = try query(["type": type, "search": Input.optional(search), "per_page": "50", "page": "\(page)"])
        guard case .days(let first, let last) = shownPeriod else { return try await fetch("/payment-receipts", query) }
        // The server compares days in UTC, which begin 5½ hours later
        query["date_from"] = Dates.ymd(first.addingTimeInterval(-86400))
        query["date_to"] = Dates.ymd(last)
        var answer: Fetched<Paged<PartyPayment>> = try await fetch("/payment-receipts", query)
        answer.value.data.removeAll { payment in
            guard let day = payment.date.map(Dates.ymd) else { return false }
            return day < Dates.ymd(first) || day > Dates.ymd(last)
        }
        return answer
    }

    /// What is still to be paid on an invoice, less the payments that wait here.
    public func due(_ balance: Double, on invoiceId: String) -> Double {
        let paid = waiting.compactMap { $0.kind == .payment ? JSON.read(PaymentRequest.self, $0.body) : nil }.filter { $0.invoiceId == invoiceId }
        return Double(Money.paise(balance) - paid.reduce(0) { $0 + Money.paise($1.amount) }) / 100
    }

    /// Invoices of the party with something left to pay, oldest first.
    public func unpaid(by party: Party, isReceipt: Bool) async -> [Unpaid] {
        struct Row: Decodable, Sendable { var id: String; var invoiceNumber: String; var invoiceDate: String; var status: String?; @Loose var balanceDue: Double }
        let table = isReceipt ? "sales_invoices" : "purchase_invoices"
        var found = ((try? await store.lines(Row.self, in: table, where: "party_id", is: party.id)) ?? [])
            .filter { $0.status != "draft" && $0.status != "cancelled" }
            .map { Unpaid(id: $0.id, number: $0.invoiceNumber, date: Dates.parse($0.invoiceDate), due: $0.balanceDue) }
        found += waiting.compactMap { row in
            if isReceipt, let bill = row.invoice, bill.partyId == party.id { return Unpaid(id: bill.id, number: bill.invoiceNumber, date: bill.date, due: bill.balanceDue) }
            if !isReceipt, let bill = row.purchase, bill.partyId == party.id { return Unpaid(id: bill.id, number: bill.invoiceNumber, date: bill.date, due: bill.balanceDue) }
            return nil
        }
        return found.map { Unpaid(id: $0.id, number: $0.number, date: $0.date, due: due($0.due, on: $0.id)) }.filter { $0.due > 0 }
            .sorted { ($0.date ?? .distantPast, $0.number) < ($1.date ?? .distantPast, $1.number) }
    }

    @discardableResult
    public func save(_ form: PaymentForm) async throws -> Saved {
        try allow("accounting.create")
        await settle()
        guard let party = form.party else { throw Problem(text: tr("Choose a party")) }
        let amount = try Input.money(form.amount, tr("Amount"))
        guard amount > 0 else { throw Problem(text: tr("{field} must be above 0.", ["field": tr("Amount")])) }
        if let invoice = form.invoice {
            let due = await unpaid(by: party, isReceipt: form.isReceipt).first { $0.id == invoice.id }?.due ?? 0
            guard Money.paise(amount) <= Money.paise(due) else { throw Problem(text: tr("Not more than {amount} is due.", ["amount": rupees(due)])) }
        }
        let number = "\(form.isReceipt ? "REC" : "PAY")-\(Dates.ymd(form.date).replacing("-", with: ""))-\(form.id.prefix(6).uppercased())"
        let request = PaymentRequest(
            id: form.id, partyId: party.id, type: form.isReceipt ? "receipt" : "payment", receiptNumber: number, receiptDate: Dates.midnight(form.date), amount: amount,
            paymentMode: form.mode, referenceNumber: Input.optional(form.reference), bankName: form.mode == "cash" ? nil : Input.optional(form.bankName), notes: Input.optional(form.notes),
            salesInvoiceId: form.isReceipt ? form.invoice?.id : nil, purchaseInvoiceId: form.isReceipt ? nil : form.invoice?.id)
        let local = PartyPayment(id: form.id, receiptNumber: number, receiptDate: request.receiptDate, type: request.type, amount: amount, paymentMode: form.mode, notes: request.notes, party: .init(name: party.name))
        let row = Waiting(id: form.id, companyId: user!.companyId, kind: .payment, body: try JSON.text(request), local: try JSON.text(local), createdAt: Date().timeIntervalSince1970)
        do {
            guard isOnline, row.needs.isDisjoint(with: waiting.map(\.id)) else { throw APIError.unreachable }
            _ = try await reach { try await $0.post("/payment-receipts", Data(row.body.utf8)) }
        } catch APIError.unreachable {
            try await store.enqueue(row)
            try await reload()
            if isOnline { Task { await sync() } }
            return .waiting
        } catch let error as APIError {
            throw problem(error)
        }
        // Brings the invoice's new balance
        await sync()
        return .sent
    }

    public func delete(_ payment: PartyPayment) async throws {
        try allow("accounting.delete")
        try await online { _ = try await $0.send("DELETE", "/payment-receipts/\(payment.id)") }
    }

    // MARK: Ledgers and groups

    public func save(_ form: LedgerForm) async throws {
        try allow(form.ledger == nil ? "accounting.create" : "accounting.edit")
        guard let groupId = form.groupId else { throw Problem(text: tr("Choose a group")) }
        var ledger = form.ledger ?? Ledger(id: Cart.newId(), name: "", openingBalance: 0)
        ledger.name = try Input.required(form.name, tr("Name"))
        ledger.alias = Input.optional(form.alias)
        ledger.groupId = groupId
        ledger.openingBalance = try Input.money(form.opening, tr("Opening balance"), emptyIs: 0)
        ledger.openingType = form.isCredit ? "cr" : "dr"
        ledger.openingDate = form.openingDate.map(Dates.ymd)
        var fields: [String: Any?] = ["id": ledger.id, "name": ledger.name, "alias": ledger.alias, "group_id": groupId, "opening_balance": ledger.openingBalance,
                                      "opening_type": ledger.openingType, "opening_date": ledger.openingDate, "updated_by": user!.id]
        // An edit of one the server does not know yet replaces it
        if form.ledger == nil || waiting.contains(where: { $0.id == ledger.id && $0.body.contains("created_by") }) { fields["created_by"] = user!.id }
        try await save(.ledger, id: ledger.id, body: String(decoding: Self.json(fields), as: UTF8.self), local: JSON.text(ledger))
    }

    public func delete(_ ledger: Ledger) async throws {
        try allow("accounting.delete")
        try await online { _ = try await $0.send("DELETE", "/ledgers/\(ledger.id)") }
    }

    /// `group` nil makes a new one.
    public func saveGroup(_ group: AccountGroup?, name: String, code: String, type: String, parentId: String?, isCredit: Bool, isActive: Bool) async throws {
        try allow(group == nil ? "accounting.create" : "accounting.edit")
        let name = try Input.required(name, tr("Name")), nature = isCredit ? "cr" : "dr"
        if let group {
            let body = try Self.json(["name": name, "balance_type": nature, "is_active": isActive])
            try await online { _ = try await $0.send("PUT", "/accounting-groups/\(group.id)", body: body) }
        } else {
            let code = try Input.required(code, tr("Code"))
            guard code.count <= 20 else { throw Problem(text: tr("{field} can have at most {count} characters.", ["field": tr("Code"), "count": "20"])) }
            let type = accountGroups.first { $0.id == parentId }?.type ?? type
            let body = try Self.json(["name": name, "code": code, "type": type, "parent_id": parentId, "balance_type": nature])
            try await online { _ = try await $0.post("/accounting-groups", body) }
        }
    }

    /// The server would also delete one that is in use, and its ledgers would vanish from the reports.
    public func canDelete(_ group: AccountGroup) -> Bool {
        can("accounting.delete") && group.isSystem != true && !accountGroups.contains { $0.parentId == group.id } && !ledgers.contains { $0.groupId == group.id }
    }

    public func delete(_ group: AccountGroup) async throws {
        guard canDelete(group) else { throw Problem(text: tr("You don't have permission for this.")) }
        try await online { _ = try await $0.send("DELETE", "/accounting-groups/\(group.id)") }
    }

    /// The groups and ledgers here, by type.
    public func chart() -> [AccountNode] {
        func row(_ id: String, _ name: String, _ code: String?, _ type: String, _ parent: String?, isGroup: Bool) -> AccountReport.Row {
            .init(accountId: id, name: name, code: code, type: type, parentId: parent, isGroup: isGroup, openingDebit: 0, openingCredit: 0, txnDebit: 0, txnCredit: 0, closingDebit: 0, closingCredit: 0, amount: 0)
        }
        let types = Dictionary(accountGroups.map { ($0.id, $0.type) }, uniquingKeysWith: { first, _ in first })
        return AccountNode.byType(accountGroups.map { row($0.id, $0.name, $0.code, $0.type, $0.parentId, isGroup: true) }
            + ledgers.map { row($0.id, $0.name, nil, $0.groupId.flatMap { types[$0] } ?? "asset", $0.groupId, isGroup: false) })
    }

    // MARK: Reports

    private func book(_ path: String, _ query: [String: String], newestFirst: Bool = false) async throws -> Fetched<Book> {
        let answer = try await fetch(Book.Answer.self, path, query)
        return Fetched(value: Book(answer.value, newestFirst: newestFirst), savedAt: answer.savedAt)
    }

    public func statement(of ledgerId: String) async throws -> Fetched<Book> {
        try await book("/reports/ledger-transactions", query(["ledger_id": ledgerId]), newestFirst: true)
    }

    public func cashBook() async throws -> Fetched<Book> { try await book("/reports/cash-book", query()) }
    public func bankBook(_ ledgerId: String?) async throws -> Fetched<Book> { try await book("/reports/bank-book", query(["ledger_id": ledgerId])) }
    public func dayBook() async throws -> Fetched<DayBook> { try await fetch("/reports/day-book", query()) }
    public func trialBalance() async throws -> Fetched<AccountReport> { try await fetch("/reports/trial-balance", query()) }
    public func profitAndLoss() async throws -> Fetched<AccountReport> { try await fetch("/reports/profit-and-loss", query()) }
    public func balanceSheet() async throws -> Fetched<AccountReport> { try await fetch("/reports/balance-sheet", query()) }

    public func auditTrail(module: String?, event: String?, search: String, page: Int) async throws -> Fetched<AuditPage> {
        try allow("audit.view")
        return try await fetchAny(AuditPage.self, "/reports/audit-trail", query(["subject_type": module, "event": event, "search": Input.optional(search), "per_page": "50", "page": "\(page)"]))
    }

    public func auditModules() async throws -> [AuditModule] {
        struct Answer: Decodable, Sendable { var subjectTypes: [AuditModule] }
        try allow("audit.view")
        return try await fetchAny(Answer.self, "/reports/audit-trail/filters", [:]).value.subjectTypes
    }
}
