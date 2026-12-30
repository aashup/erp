import Foundation
import Observation

/// Why something the user asked for did not happen, in their language.
public struct Problem: Error, Equatable {
    public let text: String
}

extension Problem {
    /// For a form that could not load what it needs.
    @MainActor public init(loading reason: String?) { text = reason ?? tr("Something went wrong. Please try again.") }
}

public struct Held: Sendable, Identifiable {
    public var invoice: Invoice
    /// Held while offline, so it exists only on this computer.
    public var isLocal: Bool
    public var id: String { invoice.id }
}

/// The signed-in session, the downloaded data and everything that can be done with it.
@MainActor @Observable
public final class Engine {
    public private(set) var user: User?
    public private(set) var permissions: Set<String> = []
    public private(set) var server = ServerAddress.standard
    public private(set) var isOnline = true
    public private(set) var isSyncing = false
    public private(set) var lastSync: Date?
    /// Set when the server ended the session, to say so on the sign-in page.
    public private(set) var sessionEnded = false

    public private(set) var items: [Item] = []
    /// Also those that are not active.
    public private(set) var allItems: [Item] = []
    private(set) var itemsById: [String: Item] = [:]
    public private(set) var groups: [ItemGroup] = []
    public private(set) var customers: [Party] = []
    public private(set) var godown: Godown?
    public private(set) var godowns: [Godown] = []
    public private(set) var vendors: [Party] = []
    public private(set) var batches: [Batch] = []
    public private(set) var alternateUnits: [String: [AlternateUnit]] = [:]
    public private(set) var measures: [Measure] = []
    public private(set) var purchases: [PurchaseInvoice] = []
    public private(set) var orders: [PurchaseOrder] = []
    /// Stock per item in the default godown, which POS sells from.
    public private(set) var stock: [String: Double] = [:]
    public private(set) var stockRows: [StockRow] = []
    public private(set) var itemStock: [String: Double] = [:]
    public private(set) var batchStock: [String: Double] = [:]
    public private(set) var waiting: [Waiting] = []
    public private(set) var bills: [Invoice] = []
    /// Newest first.
    public private(set) var years: [FinancialYear] = []
    public private(set) var accountGroups: [AccountGroup] = []
    public private(set) var ledgers: [Ledger] = []
    /// All active customers and vendors but the walk-in one.
    public private(set) var parties: [Party] = []
    public private(set) var receiptWidth = 58
    public private(set) var lastBill: Invoice?
    public var cart = Cart()
    /// The purchase invoice or order being entered. Kept here so that it survives the end of a session, like the cart.
    public var purchaseForm: PurchaseForm?

    /// Counts what was changed on the server, so that pages read again.
    public internal(set) var changes = 0
    /// What the accounting pages show; nil for this year.
    public var period: Period?

    @ObservationIgnored let store: Store
    @ObservationIgnored private let transport: any Transport
    @ObservationIgnored private var token: String?
    @ObservationIgnored private var running: Task<Void, Never>?

    public init(store: Store, transport: any Transport = Network()) {
        self.store = store
        self.transport = transport
    }

    public func can(_ permission: String) -> Bool { permissions.contains(permission) }

    // MARK: Start, sign-in, sign-out

    /// Opens signed in with what is stored here; needs no connection.
    public func open() async throws {
        server = try await store.value("server") ?? ServerAddress.standard
        token = try await store.value("token")
        if token != nil, let saved = try await store.value("user") { user = JSON.read(User.self, saved) }
        permissions = Set(try await store.value("permissions")?.split(separator: ",").map(String.init) ?? [])
        try await reload()
    }

    public func setServer(_ address: String) async throws {
        guard let origin = ServerAddress.normalize(address) else {
            throw Problem(text: tr("Enter an address that starts with https://. Plain http:// works only inside your own network."))
        }
        guard await API.answers(origin, transport) else { throw Problem(text: tr("No ERP server answered at this address.")) }
        try await store.set("server", origin)
        server = origin
        isOnline = true
    }

    public func signIn(email: String, password: String) async throws {
        struct Answer: Decodable {
            struct Data: Decodable { var user: User; var permissions: [String]; var token: String }
            var data: Data
        }
        let device = "\(Host.current().localizedName ?? "Mac") (ERP X)"
        let body = try JSON.encoder.encode(["email": email, "password": password, "device_name": device])
        let answer = try await call { try JSON.decoder.decode(Answer.self, from: try await $0.post("/login", body)).data }

        // Data of another company, or of another server, must not mix with this one's
        let account = "\(server) \(answer.user.companyId)"
        if try await store.value("account") != account {
            try await store.clearDownloaded()
            cart = Cart()
            purchaseForm = nil
            period = nil
        }
        try await store.set("account", account)
        try await store.set("user", JSON.text(answer.user))
        try await store.set("permissions", answer.permissions.joined(separator: ","))
        try await store.set("token", answer.token)
        token = answer.token
        permissions = Set(answer.permissions)
        sessionEnded = false
        lastBill = nil
        try await reload(for: answer.user)
        user = answer.user
    }

    public func signOut() async throws {
        running?.cancel()
        await running?.value
        let api = api
        Task.detached { _ = try? await api.post("/logout", Data("{}".utf8)) }
        try await forget()
        try await store.clearDownloaded()
        cart = Cart()
        purchaseForm = nil
        period = nil
        lastBill = nil
        lastSync = nil
        sessionEnded = false
        try await reload()
    }

    /// Leaves the account but keeps the data and the open cart.
    private func forget() async throws {
        token = nil
        user = nil
        permissions = []
        for key in ["token", "user", "permissions"] { try await store.set(key, nil) }
    }

    // MARK: Server

    private var api: API { API(server: server, token: token, hindi: Texts.shared.language == .hi, transport: transport) }

    /// Runs a request, follows whether the server can be reached, and turns failures into a reason to show.
    func call<T: Sendable>(_ work: (API) async throws -> T) async throws -> T {
        do { return try await reach(work) } catch let error as APIError { throw problem(error) }
    }

    func reach<T: Sendable>(_ work: (API) async throws -> T) async throws -> T {
        let used = token
        do {
            let result = try await work(api)
            isOnline = true
            return result
        } catch let error as APIError {
            isOnline = error != .unreachable
            // An answer to an old token must not end a newer session
            if error == .signedOut, used != nil, used == token {
                try await forget()
                sessionEnded = true
            }
            throw error
        }
    }

    func problem(_ error: APIError) -> Problem {
        switch error {
        case .unreachable: Problem(text: tr("Cannot reach the server. You may be offline."))
        case .signedOut: Problem(text: tr("Your session has ended. Please sign in again."))
        case .refused(_, let message): Problem(text: message ?? tr("Something went wrong. Please try again."))
        }
    }

    /// Keeps data fresh and notices when the server can be reached again. Runs for as long as the app.
    public func keepInSync() async {
        await sync()
        while !Task.isCancelled {
            try? await Task.sleep(for: .seconds(15))
            guard user != nil else { continue }
            if !isOnline {
                if await API.answers(server, transport) {
                    isOnline = true
                    await sync()
                }
            } else if Date().timeIntervalSince(lastSync ?? .distantPast) > 300 {
                await sync()
            }
        }
    }

    // MARK: Sync

    /// Waits for a running sync, which may be sending or replacing what is about to change.
    func settle() async { await running?.value }

    /// Sends what waits, then downloads changes. A call during a sync waits for that one.
    public func sync() async {
        if let running { return await running.value }
        guard user != nil else { return }
        let task = Task { await syncNow() }
        running = task
        isSyncing = true
        await task.value
        running = nil
        isSyncing = false
    }

    private func syncNow() async {
        do {
            try await sendMasters()
            try await sendDocuments()
            try await pull()
            try await readSettings()
            lastSync = Date()
            try await store.set("last_sync", Dates.now())
        } catch {
            // Tried again later; what was not sent still waits
        }
        try? await reload()
    }

    /// What waits for this company and was not refused, oldest first.
    private func rows(_ kinds: Set<Waiting.Kind>) async throws -> [Waiting] {
        guard let company = user?.companyId else { return [] }
        return try await store.waiting(company: company).filter { kinds.contains($0.kind) && $0.error == nil }
    }

    /// Sends customers, vendors, ledgers and batches. Returns why the server refused some, by id.
    func push(_ rows: [Waiting]) async throws -> [String: String] {
        struct Answer: Decodable {
            struct Failure: Decodable { var id: String; var error: String }
            var failed: [Failure]?
        }
        let changes = [Waiting.Kind.party: "parties", .ledger: "ledgers", .batch: "batches"].sorted { $0.value > $1.value }.compactMap { kind, table in
            let records = rows.filter { $0.kind == kind }.map(\.body)
            return records.isEmpty ? nil : #"{"table":"\#(table)","records":[\#(records.joined(separator: ","))]}"#
        }
        let body = Data(#"{"changes":[\#(changes.joined(separator: ","))]}"#.utf8)
        let answer = try await reach { try JSON.decoder.decode(Answer.self, from: try await $0.post("/sync/push", body)) }
        return Dictionary((answer.failed ?? []).map { ($0.id, $0.error) }, uniquingKeysWith: { first, _ in first })
    }

    private func sendMasters() async throws {
        let rows = try await rows([.party, .ledger, .batch])
        guard !rows.isEmpty else { return }
        let failed: [String: String]
        do {
            failed = try await push(rows)
        } catch APIError.refused(let status, let message) {
            // As with bills: a refusal waits for the user, a server error is tried again
            guard (400..<500).contains(status), status != 408, status != 429 else { return }
            for row in rows { try await store.setError(message ?? tr("Something went wrong. Please try again."), of: row.id) }
            return
        }
        for row in rows {
            if let error = failed[row.id] { try await store.setError(error, of: row.id) }
            else { try await store.sent(row.id, saving: [PulledRow(table: row.table, id: row.id, body: row.local)]) }
        }
    }

    private func sendDocuments() async throws {
        // The server would refuse a document that names a customer, vendor, batch or invoice it does not know yet
        var unsent = Set(try await store.waiting(company: user?.companyId ?? "").map(\.id))
        for row in try await rows([.pos, .purchase, .payment]) where unsent.isDisjoint(with: row.needs) {
            do {
                let answer = try await reach { try await $0.post(row.path, Data(row.body.utf8)) }
                try await store.sent(row.id, saving: row.kind == .payment ? [] : Self.saved(answer, in: row.table))
                unsent.remove(row.id)
            } catch APIError.refused(let status, let message) {
                if status == 408 || status == 429 { return }
                // A server error is tried again next time and must not hold up the others
                guard (400..<500).contains(status) else { continue }
                // Sending it again would be refused again: the user decides
                try await store.setError(message ?? tr("Something went wrong. Please try again."), of: row.id)
            }
        }
    }

    /// The server's sales or purchase invoice as rows of the tables it belongs to.
    nonisolated static func saved(_ answer: Data, in table: String) -> [PulledRow] {
        guard let root = try? JSONSerialization.jsonObject(with: answer) as? [String: Any], var document = root["data"] as? [String: Any] else { return [] }
        let lines = document.removeValue(forKey: "lines") as? [[String: Any]] ?? []
        let party = document.removeValue(forKey: "party") as? [String: Any]
        return ([(table, document)] + (party.map { [("parties", $0)] } ?? []) + lines.map { line in
            var line = line
            line["item"] = nil
            return (table.dropLast() + "_lines", line)
        }).compactMap { row($0.0, $0.1) }
    }

    private nonisolated static func row(_ table: String, _ record: [String: Any]) -> PulledRow? {
        guard let id = record["id"] as? String else { return nil }
        if let deleted = record["deleted_at"], !(deleted is NSNull) { return PulledRow(table: table, id: id) }
        guard let body = try? JSONSerialization.data(withJSONObject: record) else { return nil }
        return PulledRow(table: table, id: id, body: String(decoding: body, as: UTF8.self))
    }

    private struct Page: Sendable {
        var rows: [PulledRow]
        var syncedAt: String
        var next: String?
    }

    private nonisolated static func page(_ answer: Data) async throws -> Page {
        guard let root = try JSONSerialization.jsonObject(with: answer) as? [String: Any], let syncedAt = root["synced_at"] as? String else { throw APIError.unreachable }
        // PHP writes an empty object as []
        let tables = root["data"] as? [String: [[String: Any]]] ?? [:]
        return Page(rows: tables.flatMap { table, records in records.compactMap { row(table, $0) } }, syncedAt: syncedAt,
                    next: root["has_more"] as? Bool == true ? root["next_cursor"] as? String : nil)
    }

    private func pull() async throws {
        var query = try await store.value("last_synced_at").map { ["last_synced_at": $0] } ?? [:]
        while true {
            try Task.checkCancellation()
            let answer = try await reach { [query] in try await $0.get("/sync/pull", query) }
            let page = try await Self.page(answer)
            try Task.checkCancellation()
            try await store.save(page.rows)
            guard let next = page.next else {
                // Only after the last page: an interrupted pull must start again, not skip the rest
                return try await store.set("last_synced_at", page.syncedAt)
            }
            query = ["cursor": next]
        }
    }

    private func readSettings() async throws {
        struct Answer: Decodable {
            struct Settings: Decodable { var thermalPrinterPaperSize: String? }
            var data: Settings
        }
        let answer = try await reach { try await $0.get("/company-settings") }
        // With no settings at all PHP sends [] here
        let paper = (try? JSON.decoder.decode(Answer.self, from: answer))?.data.thermalPrinterPaperSize
        try await store.set("paper", paper ?? "2inch")
    }

    /// Reads the local database again.
    func reload(for newUser: User? = nil) async throws {
        let company = (newUser ?? user)?.companyId ?? ""
        waiting = try await store.waiting(company: company)
        let byName: (String, String) -> Bool = { $0.localizedStandardCompare($1) == .orderedAscending }
        allItems = try await store.all(Item.self, in: "items").sorted { byName($0.name, $1.name) }
        items = allItems.filter { $0.isActive != false }
        itemsById = Dictionary(allItems.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        groups = try await store.all(ItemGroup.self, in: "item_groups").sorted { byName($0.name, $1.name) }
        let parties = (try await store.all(Party.self, in: "parties") + waiting.compactMap(\.party)).filter { $0.isActive != false }.sorted { byName($0.name, $1.name) }
        self.parties = parties.filter { !$0.isWalkIn }
        customers = self.parties.filter { ["customer", "both"].contains($0.type) }
        vendors = parties.filter { ["vendor", "both"].contains($0.type) }
        godowns = try await store.all(Godown.self, in: "godowns").sorted { byName($0.name, $1.name) }
        let active = godowns.filter { $0.isActive != false }
        godown = active.first { $0.isDefault == true } ?? active.first
        alternateUnits = Dictionary(grouping: try await store.all(AlternateUnit.self, in: "item_alternate_units"), by: \.itemId)
        measures = try await store.all(Measure.self, in: "units").filter { $0.status == "active" }.sorted { byName($0.label, $1.label) }
        // A waiting edit stands in for the downloaded batch
        let edited = waiting.compactMap(\.batch), editedIds = Set(edited.map(\.id))
        batches = (try await store.all(Batch.self, in: "batches").filter { !editedIds.contains($0.id) } + edited)
            .sorted { ($0.expiryDate ?? "9999", $0.batchNumber) < ($1.expiryDate ?? "9999", $1.batchNumber) }

        countStock(try await store.all(StockBalance.self, in: "stock_balances"))

        bills = (waiting.compactMap(\.invoice) + (try await store.bills(limit: 100))).sorted { $0.date ?? .distantPast > $1.date ?? .distantPast }
        purchases = (waiting.compactMap(\.purchase) + (try await store.latest(PurchaseInvoice.self, in: "purchase_invoices", by: "invoice_date")).map { purchase, party in
            var purchase = purchase
            purchase.party = party
            return purchase
        }).enumerated().sorted { // waiting ones first within a day, then the latest made
            let days = ($0.element.date.map(Dates.ymd) ?? "", $1.element.date.map(Dates.ymd) ?? "")
            return days.0 == days.1 ? $0.offset < $1.offset : days.0 > days.1
        }.map(\.element)
        orders = try await store.latest(PurchaseOrder.self, in: "purchase_orders", by: "po_date").map { order, party in
            var order = order
            order.party = party
            return order
        }
        years = try await store.all(FinancialYear.self, in: "financial_years").sorted { $0.startDate > $1.startDate }
        accountGroups = try await store.all(AccountGroup.self, in: "accounting_groups").sorted { byName($0.name, $1.name) }
        let changed = waiting.compactMap(\.ledger), changedIds = Set(changed.map(\.id))
        ledgers = (try await store.all(Ledger.self, in: "ledgers").filter { !changedIds.contains($0.id) } + changed).sorted { byName($0.name, $1.name) }
        receiptWidth = try await store.value("paper") == "3inch" ? 80 : 58
        lastSync = try await store.value("last_sync").flatMap(Dates.parse)
    }

    /// The downloaded stock, less what waiting bills sold and plus what waiting purchases brought.
    private func countStock(_ balances: [StockBalance]) {
        var changes = balances
        for row in waiting {
            if row.kind == .pos, let sale = JSON.read(SaleRequest.self, row.body) {
                changes += sale.lines.map { StockBalance(itemId: $0.itemId, godownId: sale.godownId, quantity: -$0.quantity) }
            } else if let purchase = row.purchase {
                changes += (purchase.lines ?? []).map { StockBalance(itemId: $0.itemId, godownId: $0.godownId, batchId: $0.batchId, quantity: $0.quantity * $0.factor) }
            }
        }
        var places: [StockRow.Place: Double] = [:]
        (stock, itemStock, batchStock) = ([:], [:], [:])
        for change in changes {
            places[.init(itemId: change.itemId, godownId: change.godownId), default: 0] += change.quantity
            itemStock[change.itemId, default: 0] += change.quantity
            if let batch = change.batchId { batchStock[batch, default: 0] += change.quantity }
            if change.godownId == godown?.id { stock[change.itemId, default: 0] += change.quantity }
        }
        let godownNames = Dictionary(godowns.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        let byItem = Dictionary(grouping: places, by: \.key.itemId)
        stockRows = allItems.flatMap { item in
            (byItem[item.id] ?? []).map { place, quantity in
                StockRow(id: place, item: item, godown: place.godownId.flatMap { godownNames[$0] }, quantity: quantity, level: level(of: item))
            }.sorted { ($0.godown ?? "") < ($1.godown ?? "") }
        }
    }

    /// Goes by the stock in all godowns.
    public func level(of item: Item) -> StockRow.Level {
        let stock = itemStock[item.id] ?? 0
        return stock <= 0 ? .out : stock < item.reorderLevel ? .low : .ok
    }

    // MARK: Items and customers

    public func findItems(_ text: String, group: String? = nil) -> [Item] {
        let text = text.trimmingCharacters(in: .whitespaces)
        return Array(items.lazy.filter {
            (group == nil || $0.itemGroupId == group)
                && (text.isEmpty || $0.name.localizedCaseInsensitiveContains(text) || $0.sku?.localizedCaseInsensitiveContains(text) == true)
        }.prefix(60))
    }

    /// What Enter in the search box adds: the item with exactly this barcode, else the first match.
    public func scan(_ text: String, group: String? = nil) -> Item? {
        let text = text.trimmingCharacters(in: .whitespaces)
        guard !text.isEmpty else { return nil }
        return items.first { $0.sku?.caseInsensitiveCompare(text) == .orderedSame } ?? findItems(text, group: group).first
    }

    public func find(_ text: String, in parties: [Party]) -> [Party] {
        let text = text.trimmingCharacters(in: .whitespaces)
        return Array(parties.lazy.filter {
            text.isEmpty || $0.name.localizedCaseInsensitiveContains(text) || $0.phone?.contains(text) == true
        }.prefix(50))
    }

    public func addToCart(_ item: Item) {
        cart.add(CartLine(itemId: item.id, name: item.name, unit: item.unit, rate: item.sellingPrice, gstRate: item.igst))
    }

    /// Whether to ask before selling this many: more than there is. Stock that is already negative is not asked about.
    public func exceedsStock(_ quantity: Double, of itemId: String) -> Bool {
        let available = stock[itemId] ?? 0
        return available >= 0 && quantity > available
    }

    public func addCustomer(name: String, phone: String) async throws -> Party {
        try allow("pos.create")
        struct Answer: Decodable { var data: Party }
        let name = name.trimmingCharacters(in: .whitespaces), phone = phone.trimmingCharacters(in: .whitespaces)
        do {
            var fields = ["name": name]
            if !phone.isEmpty { fields["phone"] = phone }
            let body = try JSON.encoder.encode(fields)
            let answer = try await reach { try await $0.post("/pos/quick-party", body) }
            let party = try JSON.decoder.decode(Answer.self, from: answer).data
            try await store.save([PulledRow(table: "parties", id: party.id, body: JSON.text(party))])
            try await reload()
            return party
        } catch APIError.unreachable where can("party.create") {
            // Sent later through /sync/push, which asks for party.create
            let party = Party(id: Cart.newId(), companyId: user!.companyId, type: "customer", name: name, phone: phone.isEmpty ? nil : phone, isActive: true)
            let body = try JSON.text(party)
            try await store.enqueue(Waiting(id: party.id, companyId: user!.companyId, kind: .party, body: body, local: body, createdAt: Date().timeIntervalSince1970))
            try await reload()
            return party
        } catch let error as APIError {
            throw problem(error)
        }
    }

    // MARK: Sale

    func allow(_ permission: String) throws {
        guard can(permission) else { throw Problem(text: tr("You don't have permission for this.")) }
    }

    private func request(at date: String) throws -> SaleRequest {
        guard let godown else { throw Problem(text: tr("No godown configured")) }
        return SaleRequest(partyId: cart.customer?.id, godownId: godown.id, isInterState: cart.isInterState, invoiceDate: date, notes: cart.notes,
                           lines: cart.lines.map { .init(itemId: $0.itemId, quantity: $0.quantity, unit: $0.unit, rate: $0.rate, discountPercent: $0.discount, gstRate: $0.gstRate) })
    }

    /// The cart as a bill, for this computer until the server has made the real one.
    private func localBill(id: String, number: String, at date: String, due: Double) -> Invoice {
        let totals = cart.totals
        return Invoice(id: id, invoiceNumber: number, invoiceDate: date, partyId: cart.customer?.id, party: cart.customer, isInterState: cart.isInterState,
                       notes: cart.notes, taxableAmount: totals.taxable, cgstTotal: totals.cgst, sgstTotal: totals.sgst, igstTotal: totals.igst,
                       roundOff: totals.roundOff, grandTotal: totals.net, balanceDue: due,
                       lines: cart.lines.map {
                           InvoiceLine(itemId: $0.itemId, item: .init(id: $0.itemId, name: $0.name, unit: $0.unit), unit: $0.unit, quantity: $0.quantity,
                                       rate: $0.rate, discountPercent: $0.discount, gstRate: $0.gstRate, lineTotal: $0.taxable + $0.gst)
                       })
    }

    public enum Saved: Equatable, Sendable { case sent, waiting }

    /// Saves the cart as a bill and empties it. If this throws, the cart is as it was.
    @discardableResult
    public func checkout(_ settlement: Settlement) async throws -> Saved {
        try allow("pos.create")
        let sold = cart, net = sold.totals.net, company = user!.companyId
        guard !sold.lines.isEmpty, settlement.isComplete(net: net, customer: sold.customer) else { throw Problem(text: tr("Something went wrong. Please try again.")) }
        let now = Date()
        var request = try request(at: Dates.now(now))
        request.id = sold.id
        request.roundOff = sold.totals.roundOff
        settlement.apply(to: &request, net: net)
        let body = try JSON.text(request)
        let local = localBill(id: sold.id, number: "OFFLINE-\(Int(now.timeIntervalSince1970 * 1000))", at: request.invoiceDate, due: settlement.due(net: net))

        // A new customer the server has not got yet would make it refuse the bill
        let customerWaits = waiting.contains { $0.id == sold.customer?.id }
        var saved = Saved.sent
        do {
            guard isOnline, !customerWaits else { throw APIError.unreachable }
            let answer = try await reach { try await $0.post("/pos/checkout", Data(body.utf8)) }
            struct Answer: Decodable { var data: Invoice }
            lastBill = try JSON.decoder.decode(Answer.self, from: answer).data
            try await store.save(Self.saved(answer, in: "sales_invoices"))
        } catch APIError.unreachable {
            isOnline = isOnline && customerWaits
            try await store.enqueue(Waiting(id: sold.id, companyId: company, kind: .pos, body: body, local: JSON.text(local), createdAt: now.timeIntervalSince1970))
            lastBill = local
            saved = .waiting
        } catch let error as APIError {
            throw problem(error)
        }
        cart = Cart()
        try? await reload()
        if isOnline { Task { await sync() } }
        return saved
    }

    // MARK: Held bills

    public func hold() async throws {
        try allow("pos.create")
        guard !cart.lines.isEmpty else { return }
        let date = Dates.now()
        let body = try JSON.encoder.encode(try request(at: date))
        let customerWaits = waiting.contains { $0.id == cart.customer?.id }
        do {
            guard isOnline, !customerWaits else { throw APIError.unreachable }
            _ = try await reach { try await $0.post("/pos/hold", body) }
        } catch APIError.unreachable {
            try await store.hold(localBill(id: cart.id, number: "HOLD-\(Int(Date().timeIntervalSince1970 * 1000))", at: date, due: 0), company: user!.companyId)
        } catch let error as APIError {
            throw problem(error)
        }
        cart = Cart()
    }

    public func heldBills() async throws -> [Held] {
        struct Answer: Decodable { var data: [Invoice] }
        guard let company = user?.companyId else { return [] }
        let local = try await store.held(company: company).map { Held(invoice: $0, isLocal: true) }
        guard let answer = try? await reach({ try await $0.get("/pos/held") }) else { return local }
        return local + ((try? JSON.decoder.decode(Answer.self, from: answer).data) ?? []).map { Held(invoice: $0, isLocal: false) }
    }

    public func deleteHeld(_ held: Held) async throws {
        if held.isLocal { try await store.deleteHeld(held.id) }
        else { _ = try await call { try await $0.send("DELETE", "/pos/held/\(held.id)") } }
    }

    /// Removes the held bill first, so it can never be both open and held.
    public func resume(_ held: Held) async throws {
        guard cart.lines.isEmpty else { throw Problem(text: tr("Finish or hold the current bill first.")) }
        try await deleteHeld(held)
        var cart = Cart()
        cart.customer = held.invoice.customer
        cart.isInterState = held.invoice.isInterState ?? false
        cart.notes = held.invoice.notes ?? ""
        for line in held.invoice.lines ?? [] {
            cart.add(CartLine(itemId: line.itemId, name: line.item?.name ?? line.itemId, unit: line.unit ?? line.item?.unit, rate: line.rate,
                              gstRate: line.gstRate, quantity: line.quantity, discount: line.discountPercent))
        }
        self.cart = cart
    }

    // MARK: Bills and waiting documents

    /// A bill of the list with its lines, for printing.
    public func complete(_ bill: Invoice) async -> Invoice {
        guard bill.lines == nil else { return bill }
        var bill = bill
        bill.lines = try? await store.lines(of: bill.id)
        return bill
    }

    public func retry(_ row: Waiting) async throws {
        await settle()
        try await store.setError(nil, of: row.id)
        try await reload()
        await sync()
    }

    /// Drops a document that exists only here. Always confirm first.
    public func discard(_ row: Waiting) async throws {
        await settle()
        try await store.discard(row.id)
        try await reload()
    }

    /// A WhatsApp message with the bill, to the customer's number if there is one.
    public func whatsApp(_ bill: Invoice) -> URL {
        var text = ["🧾 *Invoice \(bill.invoiceNumber)*"]
        if let customer = bill.customer { text.append("Customer: \(customer.name)") }
        text.append("Amount: \(rupees(bill.grandTotal))")
        if let date = bill.date { text.append("Date: \(Dates.day(date))") }
        if let token = bill.shareToken { text.append("\n📄 View & Download Invoice:\n\(server)/api/v1/public/invoices/\(token)") }
        text.append("\nThank you for your business! 🙏")

        let digits = (bill.customer?.phone ?? "").filter { ("0"..."9").contains($0) }
        let phone = switch (digits.count, digits.first) {
        case (10, _): "91" + digits
        case (11, "0"): "91" + digits.dropFirst()
        case (12, "9") where digits.hasPrefix("91"): digits
        default: ""
        }
        let message = text.joined(separator: "\n").addingPercentEncoding(withAllowedCharacters: .alphanumerics)!
        return URL(string: "https://wa.me/\(phone)?text=\(message)")!
    }
}
