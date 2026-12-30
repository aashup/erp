import Foundation
import Testing
@testable import ERPCore

nonisolated(unsafe) private let extra: [String: Any] = [
    "financial_years": [
        ["id": "y25", "label": "2025-26", "start_date": "2025-04-01T00:00:00.000000Z", "end_date": "2026-03-31T00:00:00.000000Z", "is_current": false],
        ["id": "y26", "label": "2026-27", "start_date": "2026-04-01T00:00:00.000000Z", "end_date": "2027-03-31T00:00:00.000000Z", "is_current": true],
    ],
    "accounting_groups": [
        ["id": "assets", "code": "1200", "name": "Current Assets", "type": "asset", "is_system": true, "is_active": true],
        ["id": "cashg", "code": "1220", "name": "Cash-in-hand", "type": "asset", "parent_id": "assets", "system_key": "cash_account", "is_system": true, "is_active": true],
        ["id": "bankg", "code": "1210", "name": "Bank Accounts", "type": "asset", "parent_id": "assets", "system_key": "bank_account", "is_system": true, "is_active": true],
        ["id": "exp", "code": "5200", "name": "Indirect Expenses", "type": "expense", "is_system": true, "is_active": true],
        ["id": "own", "code": "X", "name": "Own", "type": "expense", "parent_id": "exp", "is_system": false, "is_active": true],
    ],
    "ledgers": [
        ["id": "cash", "name": "Cash", "group_id": "cashg", "opening_balance": "0.00", "opening_type": "dr", "is_system": true, "system_key": "cash"],
        ["id": "bank", "name": "Bank", "group_id": "bankg", "opening_balance": "100.00", "opening_type": "dr", "is_system": false],
        ["id": "rent", "name": "Rent", "alias": "Shop", "group_id": "exp", "opening_balance": "0.00", "opening_type": "dr", "is_system": false],
    ],
    "parties": [["id": "asha", "name": "Asha", "type": "customer", "is_active": true], ["id": "walk", "name": "Walk-in Customer", "type": "customer", "is_active": true]],
    "sales_invoices": [
        ["id": "s1", "invoice_number": "SI-1", "invoice_date": "2026-12-01T10:00:00.000000Z", "party_id": "asha", "status": "confirmed", "grand_total": "100", "balance_due": "60.50"],
        ["id": "s0", "invoice_number": "SI-0", "invoice_date": "2026-11-01T10:00:00.000000Z", "party_id": "asha", "status": "confirmed", "grand_total": "10", "balance_due": "10.00"],
        ["id": "s2", "invoice_number": "SI-2", "invoice_date": "2026-12-01T10:00:00.000000Z", "party_id": "asha", "status": "cancelled", "grand_total": "100", "balance_due": "100"],
    ],
    "items": [["id": "pen", "name": "Pen", "unit": "PCS", "selling_price": "10", "igst": "0", "is_active": true]],
    "godowns": [["id": "g1", "name": "Main", "is_default": true, "is_active": true]],
]
private let all = ["pos.create", "accounting.view", "accounting.create", "accounting.edit", "accounting.delete", "audit.view"]

private func serving(_ permissions: [String] = all, _ answer: @escaping FakeServer.Answer = accepted) -> FakeServer.Answer {
    { method, path, body in
        if path == "/login" { return (200, ["data": ["user": ["id": "u", "company_id": "c1", "name": "A", "email": "a@b.c"], "permissions": permissions, "token": "t"]]) }
        if path.hasPrefix("/sync/pull") { return (200, ["data": path.contains("last_synced_at") ? [:] : extra, "synced_at": "2026-12-30T10:00:00.000000Z", "has_more": false, "next_cursor": NSNull()]) }
        if path == "/company-settings" { return (200, ["data": [:]]) }
        return try answer(method, path, body)
    }
}
nonisolated(unsafe) private let accepted: FakeServer.Answer = { method, path, body in
    if path == "/sync/push" { return (200, ["synced_count": 1, "failed": []]) }
    if path == "/vouchers" { return (201, ["data": ["id": "v", "voucher_number": "PAY-00001", "voucher_date": body["voucher_date"]!, "voucher_type": body["voucher_type"]!]]) }
    if path == "/pos/checkout" { return (201, ["data": ["id": body["id"]!, "invoice_number": "SI-9", "invoice_date": body["invoice_date"]!, "party_id": "asha", "status": "confirmed", "grand_total": "10", "balance_due": "10"]]) }
    return (method == "POST" ? 201 : 200, ["data": [:]])
}

private func day(_ ymd: String) -> Date { Dates.date(ymd: ymd)! }

@MainActor private func problem(_ work: () async throws -> Void) async -> String? {
    do { try await work(); return nil } catch { return (error as? Problem)?.text ?? "\(error)" }
}

private func row(_ id: String, _ type: String, _ parent: String?, group: Bool = false, debit: Double = 0, credit: Double = 0) -> [String: Any] {
    ["account_id": id, "name": id, "type": type, "parent_id": parent ?? NSNull(), "is_group": group, "closing_debit": debit, "closing_credit": credit, "amount": debit]
}

@Suite @MainActor struct Accounting {
    @Test func aPaymentIsBalancedAndInTheYearOfItsDate() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        var form = VoucherForm(.payment)
        (form.date, form.mainId, form.narration) = (day("2026-03-31"), "cash", " ")
        form.lines = [.init(), .init()]
        (form.lines[0].ledgerId, form.lines[0].amount, form.lines[1].ledgerId, form.lines[1].amount) = ("rent", "0.1", "bank", "0.2")
        #expect(try await engine.save(form) == "PAY-00001")
        form.date = day("2026-04-01")
        form.kind = .receipt
        try await engine.save(form)
        let sent = server.bodies("POST /vouchers")
        #expect(sent.map { $0["financial_year_id"] as? String } == ["y25", "y26"])
        #expect(sent.map { $0["voucher_date"] as? String } == ["2026-03-30T18:30:00Z", "2026-03-31T18:30:00Z"])
        let lines = sent.map { $0["lines"] as! [[String: Any]] }
        #expect(lines[0].map { $0["ledger_id"] as? String } == ["cash", "rent", "bank"])
        #expect(lines[0][0]["credit"] as? Double == 0.3 && lines[0][0]["debit"] as? Double == 0 && lines[0][1]["debit"] as? Double == 0.1)
        #expect(lines[1][0]["debit"] as? Double == 0.3 && lines[1][2]["credit"] as? Double == 0.2)
    }

    @Test func wrongVouchersAreNotSent() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        func journal(_ lines: [(String?, String, String)], kind: VoucherForm.Kind = .journal, on date: String = "2026-12-30") async -> String? {
            var form = VoucherForm(kind)
            form.date = day(date)
            form.lines = lines.map { var line = VoucherForm.Line(); (line.ledgerId, line.debit, line.credit) = $0; return line }
            return await problem { try await engine.save(form) }
        }
        #expect(await journal([("rent", "10", ""), ("cash", "", "9.99")]) == "Total debit and total credit must be equal.")
        #expect(await journal([("rent", "10", "10"), ("cash", "", "")]) == "Line 1: Enter a debit or a credit, not both.")
        #expect(await journal([("rent", "10.005", ""), ("cash", "", "10.005")]) == "Line 1: Debit can have at most 2 decimals.")
        #expect(await journal([("rent", "1,000", ""), ("cash", "", "1000")]) == "Line 1: Debit must be a number.")
        #expect(await journal([("rent", "10", ""), ("rent", "", "10")]) == "A ledger can be used only once.")
        #expect(await journal([("rent", "10", "")]) == "Add at least two lines.")
        #expect(await journal([("rent", "10", ""), (nil, "", "10")]) == "Line 2: Choose a ledger")
        #expect(await journal([("rent", "10", ""), ("cash", "", "10")], on: "2030-01-01") == "No financial year covers this date.")
        #expect(await journal([("rent", "10", ""), ("cash", "", "10")], kind: .contra) == "Line 1: Choose a cash or bank ledger.")
        #expect(server.bodies("POST /vouchers").isEmpty)
        #expect(await journal([("bank", "10.500", ""), ("cash", "", "10.5")], kind: .contra) == nil)

        // Not safe to repeat, so never kept for later
        server.now(serving { _, path, _ in if path == "/vouchers" { throw NoConnection() }; return (200, ["data": [:]]) })
        #expect(await journal([("rent", "10", ""), ("cash", "", "10")])?.contains("may already have saved") == true)
        #expect(await journal([("rent", "10", ""), ("cash", "", "10")]) == "Needs a connection.")
        #expect(engine.waiting.isEmpty)
    }

    @Test func aReceiptWaitsForItsInvoiceAndIsSentOnce() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        let asha = try #require(engine.parties.first)
        #expect(engine.parties.count == 1)
        #expect(await engine.unpaid(by: asha, isReceipt: true).map(\.number) == ["SI-0", "SI-1"])
        #expect(await engine.unpaid(by: asha, isReceipt: false).isEmpty)

        server.now(offline)
        engine.addToCart(engine.items[0])
        engine.cart.customer = asha
        try await engine.checkout(.credit)
        let unpaid = await engine.unpaid(by: asha, isReceipt: true)
        #expect(unpaid.map(\.due) == [10, 60.5, 10])
        var form = PaymentForm(isReceipt: true, party: asha)
        form.date = day("2026-12-30")
        form.invoice = unpaid[2]
        #expect(form.amount == "10")
        form.amount = "10.01"
        #expect(await problem { try await engine.save(form) } == "Not more than ₹10.00 is due.")
        form.amount = "4"
        #expect(try await engine.save(form) == .waiting)
        #expect(await engine.unpaid(by: asha, isReceipt: true).last?.due == 6)
        let number = "REC-20261230-\(form.id.prefix(6).uppercased())"
        #expect(engine.waiting.last?.payment?.receiptNumber == number)

        // A refused bill holds its receipt back
        server.now(serving { method, path, body in path == "/pos/checkout" ? (422, ["message": "no"]) : try accepted(method, path, body) })
        await engine.sync()
        #expect(server.bodies("POST /payment-receipts").isEmpty && engine.waiting.map(\.error) == ["no", nil])

        server.now(serving())
        try await engine.retry(engine.waiting[0])
        #expect(engine.waiting.isEmpty)
        let sent = server.bodies("POST /payment-receipts")
        #expect(sent.count == 1 && sent[0]["id"] as? String == form.id && sent[0]["receipt_number"] as? String == number)
        #expect(sent[0]["sales_invoice_id"] as? String == unpaid[2].id && sent[0]["receipt_date"] as? String == "2026-12-29T18:30:00Z")
        #expect(server.log.firstIndex(of: "POST /pos/checkout")! < server.log.firstIndex(of: "POST /payment-receipts")!)
    }

    @Test func aFormForgetsTheInvoiceOfAnotherParty() {
        let invoice = Unpaid(id: "s", number: "S", due: 5)
        var form = PaymentForm(isReceipt: true, party: Party(id: "a", name: "A"), invoice: invoice)
        form.party = Party(id: "b", name: "B")
        #expect(form.invoice == nil)
        form.invoice = invoice
        form.isReceipt = false
        #expect(form.invoice == nil)
    }

    @Test func ledgersAreSavedOffline() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        server.now(offline)
        var form = LedgerForm()
        (form.name, form.groupId, form.opening, form.isCredit) = ("Loan", "assets", "12.50", true)
        try await engine.save(form)
        var cash = LedgerForm(engine.ledgers.first { $0.id == "cash" }!)
        cash.opening = "5"
        try await engine.save(cash)
        #expect(engine.ledgers.count == 4 && engine.ledgers.first { $0.id == "cash" }?.isFixed == true)
        server.now(serving())
        await engine.sync()
        let change = try #require((server.bodies("POST /sync/push").first?["changes"] as? [[String: Any]])?.first)
        let records = change["records"] as! [[String: Any]]
        #expect(change["table"] as? String == "ledgers" && records.count == 2)
        #expect(records[0]["opening_type"] as? String == "cr" && records[0]["created_by"] as? String == "u" && records[0]["alias"] is NSNull)
        #expect(records[1]["created_by"] == nil && records[1]["system_key"] == nil)
        // Still known as a system ledger after sending
        #expect(engine.waiting.isEmpty && engine.ledgers.first { $0.id == "cash" }?.systemKey == "cash")
    }

    @Test func answersAreKeptForWhenThereIsNoConnection() async throws {
        let book: [String: Any] = ["ledger": ["id": "cash", "name": "Cash", "opening_debit": 100, "opening_credit": 0], "closing_balance": 130,
                                   "data": [["voucher_id": "b", "voucher_number": "2", "voucher_date": "2026-12-29 18:30:00", "voucher_type": "receipt", "debit": 50, "credit": 0, "balance": 130],
                                            ["voucher_id": "a", "voucher_number": "1", "voucher_date": "2026-12-28 18:29:59", "voucher_type": "payment", "debit": 0, "credit": "20.00", "balance": 80]]]
        let server = FakeServer(serving { _, _, _ in (200, book) }), engine = try await signedIn(server)
        engine.period = .year("y26")
        let fresh = try await engine.statement(of: "cash")
        #expect(fresh.savedAt == nil && fresh.value.entries.map(\.voucherNumber) == ["1", "2"])
        #expect(fresh.value.entries.map { $0.date.map(Dates.ymd) } == ["2026-12-28", "2026-12-30"])
        #expect(fresh.value.opening == 100 && fresh.value.debit == 50 && fresh.value.credit == 20 && fresh.value.closing == 130)
        #expect(server.log.last == "GET /reports/ledger-transactions?financial_year_id=y26&ledger_id=cash")

        server.now { _, _, _ in (500, ["message": "broken"]) }
        #expect(await problem { _ = try await engine.statement(of: "cash") } == "broken")
        server.now(offline)
        for _ in 0..<2 { #expect(try await engine.statement(of: "cash").savedAt != nil) } // seen as offline only after the first
        #expect(await problem { _ = try await engine.statement(of: "bank") } == "Cannot reach the server. You may be offline.")
        try await engine.signOut()
        #expect(try await engine.store.kept("/reports/ledger-transactions?financial_year_id=y26&ledger_id=cash") == nil)
    }

    @Test func anAnswerAfterSigningOutIsNotKept() async throws {
        final class Slow: Transport, @unchecked Sendable {
            let server = FakeServer(serving { _, _, _ in (200, ["data": [], "summary": [:]]) })
            func send(_ request: URLRequest) async throws -> (Data, Int) {
                if request.url!.path.hasSuffix("trial-balance") { try await Task.sleep(for: .milliseconds(300)) }
                return try await server.send(request)
            }
        }
        let engine = Engine(store: try Store(path: nil), transport: Slow())
        try await engine.open()
        try await engine.signIn(email: "a@b.c", password: "x")
        await engine.sync()
        let answer = Task { try await engine.trialBalance() }
        try await Task.sleep(for: .milliseconds(100))
        try await engine.signOut()
        await #expect(throws: (any Error).self) { try await answer.value }
        #expect(try await engine.store.kept("/reports/trial-balance?financial_year_id=y26") == nil)
    }

    @Test func aPeriodIsWholeDaysInIndia() async throws {
        let rows = ["2026-12-08T18:29:59.000000Z", "2026-12-08T18:30:00.000000Z", "2026-12-10T18:29:59.000000Z", "2026-12-10T18:30:00.000000Z"].enumerated().map {
            ["id": "\($0.offset)", "receipt_number": "R", "receipt_date": $0.element, "type": "receipt", "amount": "1.00", "payment_mode": "cash"]
        }
        let server = FakeServer(serving { _, _, _ in (200, ["data": rows, "current_page": 1, "last_page": 1, "summary": [:]]) }), engine = try await signedIn(server)
        #expect(engine.shownPeriod == .year("y26"))
        engine.period = .days(day("2026-12-09"), day("2026-12-10"))
        #expect(try await engine.payments(type: nil, search: "", page: 1).value.data.map(\.id) == ["1", "2"])
        #expect(server.log.last == "GET /payment-receipts?date_from=2026-12-08&date_to=2026-12-10&page=1&per_page=50")
        _ = try? await engine.trialBalance()
        #expect(server.log.last == "GET /reports/trial-balance?date_from=2026-12-08T18:30:00Z&date_to=2026-12-10T18:29:59Z")
        engine.period = .days(day("2026-12-10"), day("2026-12-09"))
        #expect(await problem { _ = try await engine.cashBook() } == "The first day cannot be after the last day.")
    }

    @Test func groupsAddUpWhatIsBelowThem() throws {
        let rows = [row("A", "asset", nil, group: true), row("B", "asset", "A", group: true), row("x", "asset", "B", debit: 0.1), row("y", "asset", "A", debit: 0.2),
                    row("z", "asset", "A", credit: 0), row("lost", "asset", "gone", credit: 5), row("L", "liability", nil, group: true), row("c", "liability", "L", credit: 7)]
        let report = try JSON.decoder.decode(AccountReport.self, from: JSONSerialization.data(withJSONObject: ["data": rows, "summary": [:]]))
        let types = AccountNode.byType(report.data)
        #expect(types.map(\.id) == ["asset", "liability"])
        #expect(types[0].sums.closingDebit == 0.3 && types[0].sums.closingCredit == 5 && types[1].sums.closingCredit == 7)
        #expect(types[0].children.map(\.name) == ["A", "lost"])
        #expect(AccountNode.flat(types, open: ["asset", "A"], showsZero: false).map { "\($0.depth)\($0.id)" } == ["0asset", "1A", "2B", "2y", "1lost", "0liability"])
        #expect(AccountNode.flat(types, open: AccountNode.ids(types)).count == 10)
        #expect(AccountNode.flat(AccountNode.search(types, "x"), open: ["asset", "A", "B"]).map(\.id) == ["asset", "A", "B", "x"])
    }

    @Test func onlyUnusedOwnGroupsCanBeDeleted() async throws {
        let engine = try await signedIn(FakeServer(serving()))
        #expect(engine.accountGroups.filter(engine.canDelete).map(\.id) == ["own"])
        let chart = engine.chart()
        #expect(chart.map(\.id) == ["asset", "expense"])
        #expect(chart[0].children[0].children.map(\.name) == ["Bank Accounts", "Cash-in-hand"])
    }

    @Test func theAuditTrailShowsWhatDiffers() throws {
        let json = #"{"id": 4, "created_at": "2026-12-30T12:53:07+00:00", "event": "updated", "causer": null, "properties": {"attributes": {"is_active": true, "name": "B", "gst_rate": 18, "synced_at": "x"}, "old": {"is_active": false, "name": "B", "gst_rate": null}}}"#
        let entry = try #require(JSON.read(AuditEntry.self, json))
        #expect(entry.changes == [.init(field: "gst_rate", before: "", after: "18"), .init(field: "is_active", before: "false", after: "true")])
        #expect(entry.date.map { Dates.now($0) } == "2026-12-30T12:53:07Z")
        #expect(JSON.read(AuditEntry.self, #"{"id": 4, "properties": []}"#)?.changes == [])
    }

    @Test func eachActionNeedsItsPermission() async throws {
        let engine = try await signedIn(FakeServer(serving(["accounting.view"])))
        let refused = "You don't have permission for this."
        #expect(await problem { try await engine.save(VoucherForm(.journal)) } == refused)
        #expect(await problem { try await engine.save(PaymentForm(isReceipt: true)) } == refused)
        #expect(await problem { try await engine.save(LedgerForm()) } == refused)
        #expect(await problem { try await engine.delete(engine.ledgers[0]) } == refused)
        #expect(await problem { _ = try await engine.auditModules() } == refused)
    }
}
