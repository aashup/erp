import Foundation
import Testing
@testable import ERPCore

nonisolated(unsafe) private let extra: [String: Any] = [
    "items": [
        ["id": "pen", "name": "Pen", "unit": "PCS", "purchase_price": "8.35", "selling_price": "10", "igst": "18.00", "reorder_level": 100, "is_active": true],
        ["id": "salt", "name": "Salt", "unit": "KG", "purchase_price": "20", "igst": "0.00", "reorder_level": 0, "is_batch_tracked": true, "is_active": true],
        ["id": "gone", "name": "Gone", "unit": "PCS", "igst": 5, "reorder_level": 3, "is_active": false],
    ],
    "item_alternate_units": [["id": "a", "item_id": "pen", "unit": "BOX", "conversion_factor": "12.0000", "is_default_purchase": true]],
    "units": [["id": "1", "value": "PCS", "label": "Pieces", "status": "active"], ["id": "2", "value": "OLD", "label": "Old", "status": "inactive"]],
    "godowns": [["id": "g2", "name": "A", "is_default": false, "is_active": true], ["id": "g1", "name": "Main", "is_default": true, "is_active": true]],
    "stock_balances": [["id": "1", "item_id": "pen", "godown_id": "g1", "quantity": 5], ["id": "2", "item_id": "pen", "godown_id": "g2", "quantity": 70],
                       ["id": "3", "item_id": "salt", "godown_id": "g1", "batch_id": "b1", "quantity": 2], ["id": "4", "item_id": "salt", "godown_id": "g1", "quantity": 1]],
    "batches": [["id": "b1", "item_id": "salt", "batch_number": "S1", "expiry_date": "2027-01-10T00:00:00.000000Z"]],
    "parties": [
        ["id": "far", "name": "Far", "type": "vendor", "state_code": "27", "is_active": true], ["id": "near", "name": "Near", "type": "both", "state_code": "09", "is_active": true],
        ["id": "blank", "name": "Blank", "type": "vendor", "is_active": true], ["id": "asha", "name": "Asha", "type": "customer", "is_active": true],
    ],
    "purchase_orders": [["id": "po", "po_number": "PO-1", "po_date": "2026-12-01T18:30:00.000000Z", "party_id": "far", "status": "confirmed", "grand_total": "118"]],
    "po_lines": [["id": "l1", "purchase_order_id": "po", "item_id": "pen", "quantity": "10.000", "received_quantity": "2.500"], ["id": "l2", "purchase_order_id": "po", "item_id": "salt", "quantity": "3", "received_quantity": "3"]],
]
private let all = ["purchase.view", "purchase.create", "purchase.edit", "inventory.view", "inventory.create", "inventory.edit", "inventory.delete", "party.create", "pos.create"]

/// `answer` gets every call that is not sign-in, download or settings.
private func serving(_ permissions: [String] = all, _ answer: @escaping FakeServer.Answer = accepted) -> FakeServer.Answer {
    { method, path, body in
        if path == "/login" {
            return (200, ["data": ["user": ["id": "u", "company_id": "c1", "name": "A", "email": "a@b.c", "company": ["id": "c1", "name": "Shop", "state_code": "09"]], "permissions": permissions, "token": "t"]])
        }
        if path.hasPrefix("/sync/pull") { return (200, ["data": path.contains("last_synced_at") ? [:] : extra, "synced_at": "2026-12-30T10:00:00.000000Z", "has_more": false, "next_cursor": NSNull()]) }
        if path == "/company-settings" { return (200, ["data": [:]]) }
        return try answer(method, path, body)
    }
}
nonisolated(unsafe) private let accepted: FakeServer.Answer = { _, path, body in
    switch path {
    case "/sync/push": (200, ["synced_count": 1, "failed": []])
    case "/purchase-invoices": (201, ["data": ["id": body["id"]!, "invoice_number": "PI-1", "invoice_date": "2026-12-29T18:30:00.000000Z", "party_id": body["party_id"]!, "status": "confirmed", "grand_total": "1.00",
                                               "lines": [["id": "x", "purchase_invoice_id": body["id"]!, "item_id": "pen", "quantity": "1"]], "party": ["id": body["party_id"]!, "name": "Far", "type": "vendor"]]])
    case "/purchase-invoices/bulk-cancel": (200, ["message": "ok", "cancelled": 1, "skipped": 0])
    default: (200, ["data": [:]])
    }
}

@MainActor private func open(_ server: FakeServer) async throws -> Engine {
    let engine = try await signedIn(server)
    try #require(engine.allItems.count == 3)
    return engine
}

@MainActor private func fill(_ engine: Engine, vendor: String = "far", item: String = "pen", quantity: String = "2") {
    engine.newPurchase(.invoice)
    engine.choose(vendor: engine.vendors.first { $0.id == vendor }!)
    engine.choose(item: engine.item(item)!, line: engine.purchaseForm!.lines[0].id)
    engine.purchaseForm!.lines[0].quantity = quantity
}

@Suite @MainActor struct Purchase {
    @Test func totalsMatchTheSharedCases() throws {
        struct Case: Decodable {
            struct Line: Decodable { var quantity, conversionFactor, rate, discountPercent, gstRate: Double }
            var name: String, interState: Bool, lines: [Line], taxable, cgst, sgst, igst, total: Double
        }
        let cases = try JSON.decoder.decode([Case].self, from: Data(contentsOf: shared.appending(path: "purchases.json")))
        #expect(cases.count > 5)
        for c in cases {
            var form = PurchaseForm(.invoice)
            form.isInterState = c.interState
            form.lines = c.lines.map { l in
                var line = PurchaseForm.Line()
                line.itemId = "x"
                line.factor = l.conversionFactor
                (line.quantity, line.rate, line.discount, line.gst) = (Input.text(l.quantity), Input.text(l.rate), Input.text(l.discountPercent), Input.text(l.gstRate))
                return line
            }
            let t = form.totals
            for (got, want) in [(t.taxable, c.taxable), (t.cgst, c.cgst), (t.sgst, c.sgst), (t.igst, c.igst), (t.total, c.total)] { #expect(abs(got - want) < 0.0001, "\(c.name): \(got) \(want)") }
        }
    }

    @Test func choosingFillsTheForm() async throws {
        let engine = try await open(FakeServer(serving()))
        #expect(engine.vendors.map(\.id) == ["blank", "far", "near"])
        fill(engine)
        #expect(engine.purchaseForm!.isInterState)
        let line = engine.purchaseForm!.lines[0]
        #expect(line.unit == "BOX" && line.factor == 12 && line.rate == "8.35" && line.gst == "18" && line.godownId == "g1")
        #expect(engine.units(of: "pen").map(\.unit) == ["PCS", "BOX"])
        for vendor in ["near", "blank"] {
            engine.choose(vendor: engine.vendors.first { $0.id == vendor }!)
            #expect(!engine.purchaseForm!.isInterState)
        }
        engine.choose(item: engine.item("salt")!, line: line.id)
        #expect(engine.purchaseForm!.lines[0].unit == "KG" && engine.purchaseForm!.lines[0].factor == 1 && engine.purchaseForm!.lines[0].gst == "0")
        engine.newPurchase(.order)
        engine.choose(item: engine.item("pen")!, line: engine.purchaseForm!.lines[0].id)
        #expect(engine.purchaseForm!.lines[0].unit == "PCS") // orders are in the item's own unit
    }

    @Test func wrongEntriesAreRefusedAndKeepTheForm() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        func problem(_ change: (inout PurchaseForm) -> Void) async -> String {
            fill(engine)
            change(&engine.purchaseForm!)
            do { try await engine.savePurchase(); return "saved" } catch { return (error as? Problem)?.text ?? "\(error)" }
        }
        #expect(await problem { $0.vendor = nil } == "Choose a vendor")
        #expect(await problem { $0.lines = [] } == "Add at least one line.")
        #expect(await problem { $0.lines[0].itemId = nil } == "Line 1: Choose an item")
        #expect(await problem { $0.lines[0].godownId = nil } == "Line 1: Choose a godown")
        #expect(await problem { $0.lines[0].quantity = "0" } == "Line 1: Quantity must be above 0.")
        #expect(await problem { $0.lines[0].quantity = "1,5" } == "Line 1: Quantity must be a number.")
        #expect(await problem { $0.lines[0].rate = "" } == "Line 1: Rate is required.")
        #expect(await problem { $0.lines[0].rate = "-1" } == "Line 1: Rate cannot be below 0.")
        #expect(await problem { $0.lines[0].discount = "101" } == "Line 1: Discount % must be between 0 and 100.")
        for bad in ["nan", "inf", "1e3", "0x10", "1 2", "."] { #expect(await problem { $0.lines[0].quantity = bad } == "Line 1: Quantity must be a number.") }
        #expect(engine.purchaseForm != nil && engine.waiting.isEmpty && !server.log.contains("POST /purchase-invoices"))
    }

    @Test func aPurchaseIsSentWithIndianDates() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        fill(engine)
        engine.purchaseForm!.date = Dates.parse("2026-12-30T19:00:00Z")! // already the 31st in India
        engine.purchaseForm!.otherDate = Dates.date(ymd: "2027-01-05")
        #expect(try await engine.savePurchase() == .sent)
        let body = try #require(server.bodies("POST /purchase-invoices").first), line = (body["lines"] as! [[String: Any]])[0]
        #expect(body["invoice_date"] as? String == "2026-12-30T18:30:00Z" && body["due_date"] as? String == "2027-01-05" && body["financial_year_id"] == nil)
        #expect(line["conversion_factor"] as? Double == 12 && line["quantity"] as? Double == 2 && line["unit"] as? String == "BOX")
        #expect(engine.purchaseForm == nil && engine.purchases.map(\.invoiceNumber) == ["PI-1"] && engine.purchases[0].party?.name == "Far")
        #expect(await engine.complete(engine.purchases[0]).lines?.count == 1)
    }

    @Test func aLostAnswerIsSentAgainWithTheSameId() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        fill(engine)
        server.now(serving(all) { _, _, _ in throw NoConnection() })
        #expect(try await engine.savePurchase() == .waiting)
        let id = try #require(server.bodies("POST /purchase-invoices").first?["id"] as? String)
        #expect(engine.stock["pen"] == 5 + 24 && engine.itemStock["pen"] == 75 + 24) // two boxes of 12
        #expect(engine.purchases[0].invoiceNumber.hasPrefix("OFFLINE-") && engine.purchases[0].grandTotal == 236.47)
        server.now(serving())
        await engine.sync()
        #expect(server.bodies("POST /purchase-invoices").map { $0["id"] as? String } == [id])
        #expect(engine.waiting.isEmpty && engine.purchases.count == 1 && engine.stock["pen"] == 5)
    }

    @Test func aRefusedPurchaseKeepsTheForm() async throws {
        let engine = try await open(FakeServer(serving(all) { _, _, _ in (422, ["message": "x", "errors": ["invoice_date": ["No financial year"]]]) }))
        fill(engine)
        await #expect(throws: Problem(text: "No financial year")) { try await engine.savePurchase() }
        #expect(engine.purchaseForm != nil && engine.waiting.isEmpty)
    }

    @Test func aPurchaseWaitsForItsVendorAndBatch() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        server.now(offline)
        await engine.sync()
        let vendor = try await engine.addVendor(name: " New ", phone: "", gstin: "27abcde1234f1z5")
        let batch = try await engine.saveBatch(itemId: "salt", number: "S2", made: nil, expires: nil, purchasePrice: "", sellingPrice: "")
        #expect(vendor.name == "New" && vendor.stateCode == "27" && engine.vendors.contains(vendor) && engine.batch(batch)?.batchNumber == "S2")
        fill(engine, vendor: vendor.id, item: "salt")
        engine.purchaseForm!.lines[0].batchId = batch
        #expect(try await engine.savePurchase() == .waiting)
        #expect(engine.batchStock[batch] == 2)

        // The server takes the vendor but not the batch: the purchase must not go
        server.now(serving(all) { method, path, body in
            path == "/sync/push" ? (200, ["synced_count": 1, "failed": [["id": batch, "error": "bad batch"]]]) : try accepted(method, path, body)
        })
        await engine.sync()
        #expect(engine.waiting.map(\.kind) == [.batch, .purchase] && engine.waiting[0].error == "bad batch")
        let tables = (server.bodies("POST /sync/push")[0]["changes"] as! [[String: Any]]).map { $0["table"] as! String }
        #expect(tables == ["parties", "batches"] && !server.log.contains("POST /purchase-invoices"))

        server.now(serving())
        #expect(try await engine.saveBatch(engine.batch(batch), itemId: "salt", number: "S3", made: nil, expires: nil, purchasePrice: "", sellingPrice: "") == batch)
        await engine.sync()
        await engine.settle()
        #expect(engine.waiting.isEmpty && server.log.contains("POST /purchase-invoices") && engine.batch(batch)?.batchNumber == "S3")
        #expect(server.bodies("POST /sync/push").count == 1)
    }

    @Test func oneBadPurchaseDoesNotHoldUpABill() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        server.now(offline)
        await engine.sync()
        fill(engine)
        try await engine.savePurchase()
        engine.addToCart(engine.item("pen")!)
        try await engine.checkout(.cash(tendered: 100))
        for status in [500, 422] {
            server.now(serving(all) { method, path, body in path == "/purchase-invoices" ? (status, ["message": "no"]) : try accept(method, path, body) })
            await engine.sync()
            #expect(engine.waiting.map(\.kind) == [.purchase] && engine.waiting[0].error == (status == 422 ? "no" : nil))
        }
    }

    @Test func theFormSurvivesTheEndOfASession() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        fill(engine)
        server.now(serving(all) { _, _, _ in (401, ["message": "Unauthenticated."]) })
        await #expect(throws: (any Error).self) { try await engine.savePurchase() }
        #expect(engine.user == nil && engine.purchaseForm != nil)
        server.now(serving())
        try await engine.signIn(email: "a@b.c", password: "x")
        #expect(engine.purchaseForm != nil)
        try await engine.signOut()
        #expect(engine.purchaseForm == nil)
    }

    @Test func receivingChecksWhatIsPending() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        let order = engine.orders[0], lines = await engine.lines(of: order)
        #expect(order.party?.name == "Far" && order.canReceive && lines.map(\.pending) == [7.5, 0])
        func receive(_ quantity: String) async throws { try await engine.receive(order, lines: lines, quantities: ["l1": quantity], on: Dates.parse("2026-12-30T10:00:00Z")!, notes: "") }
        await #expect(throws: Problem(text: "Not more than 7.5 is pending.")) { try await receive("8") }
        await #expect(throws: Problem(text: "Enter at least one quantity to receive.")) { try await receive("") }
        try await receive("7.5")
        let body = server.bodies("POST /purchase-orders/po/receive")[0]
        #expect((body["lines"] as! [[String: Any]]).count == 1 && body["receipt_date"] as? String == "2026-12-29T18:30:00Z")
    }

    @Test func permissionsAreChecked() async throws {
        let server = FakeServer(serving(["purchase.view", "inventory.view"]))
        let engine = try await open(server)
        fill(engine)
        let refused = Problem(text: "You don't have permission for this.")
        await #expect(throws: refused) { try await engine.savePurchase() }
        await #expect(throws: refused) { _ = try await engine.addVendor(name: "x", phone: "", gstin: "") }
        await #expect(throws: refused) { try await engine.setStatus("cancelled", of: engine.orders[0]) }
        await #expect(throws: refused) { try await engine.deleteBatch(engine.batches[0]) }
        await #expect(throws: refused) { try await engine.save(StockEntry()) }
        #expect(!server.log.contains { $0.hasPrefix("POST /purchase") || $0.hasPrefix("DELETE") })
    }
}

@Suite @MainActor struct Inventory {
    @Test func stockIsCountedPerGodown() async throws {
        let engine = try await open(FakeServer(serving()))
        #expect(engine.stockRows.map { "\($0.item.id) \($0.godown ?? "") \(Int($0.quantity))" } == ["pen A 70", "pen Main 5", "salt Main 3"])
        #expect(engine.level(of: engine.item("pen")!) == .low && engine.level(of: engine.item("salt")!) == .ok && engine.level(of: engine.item("gone")!) == .out)
        #expect(engine.batchStock["b1"] == 2 && engine.measures.map(\.value) == ["PCS"])
    }

    @Test func expiry() {
        func state(_ day: String?) -> Batch.Expiry { Batch(id: "", itemId: "", batchNumber: "", expiryDate: day, purchasePrice: 0, sellingPrice: 0).expiry(on: Dates.parse("2026-12-30T20:00:00Z")!) } // the 31st in India
        #expect(state("2026-12-30T00:00:00.000000Z") == .expired && state("2026-12-31") == .soon && state("2027-01-30") == .soon && state("2027-01-31") == .ok && state(nil) == .none)
        #expect(Dates.day(ymd: "2026-12-30T00:00:00.000000Z") == "30/12/2026" && Dates.ymd(Dates.date(ymd: "2026-12-30")!) == "2026-12-30")
    }

    /// The server cannot recognise these when they come twice.
    @Test func onlineOnlyWorkIsNeverKeptOrRepeated() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        var entry = StockEntry()
        (entry.item, entry.godownId, entry.toGodownId, entry.quantity, entry.rate, entry.narration) = (engine.item("pen"), "g1", "g2", "3", "8", "broken")
        var item = ItemForm()
        (item.name, item.unit) = ("New", "PCS")
        let order = engine.orders[0]
        let work: [@MainActor () async throws -> Void] = [
            { entry.kind = .opening; try await engine.save(entry) }, { entry.kind = .adjustment; try await engine.save(entry) }, { entry.kind = .transfer; try await engine.save(entry) },
            { try await engine.saveItem(item) }, { try await engine.saveGodown(nil, name: "G", code: "", address: "", isActive: true) }, { try await engine.saveCategory(nil, name: "C", parentId: nil, isActive: true) },
            { try await engine.setStatus("cancelled", of: order) }, { try await engine.deleteBatch(engine.batches[0]) },
            { fill(engine); engine.purchaseForm = PurchaseForm(.order); engine.choose(vendor: engine.vendors[0]); engine.choose(item: engine.item("pen")!, line: engine.purchaseForm!.lines[0].id); try await engine.savePurchase() },
        ]
        for (index, run) in work.enumerated() {
            server.now(serving())
            await engine.sync()
            server.now(serving(all) { _, _, _ in throw NoConnection() })
            await #expect(throws: Problem(text: "The server did not answer. It may already have saved this. Check the list before trying again."), "\(index)") { try await run() }
            #expect(server.log.count == 1 && !engine.isOnline)
            await #expect(throws: Problem(text: "Needs a connection."), "\(index)") { try await run() }
            #expect(server.log.count == 1 && engine.waiting.isEmpty, "\(index)")
        }
        #expect(engine.purchaseForm?.kind == .order && engine.batches.count == 1)
    }

    @Test func stockEntriesAreSentAsTheServerWantsThem() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        var entry = StockEntry()
        (entry.kind, entry.item, entry.godownId, entry.quantity, entry.rate, entry.isReduction) = (.adjustment, engine.item("pen"), "g1", "3", "8", true)
        await #expect(throws: Problem(text: "Give a reason of at least 3 characters.")) { try await engine.save(entry) }
        entry.narration = "broken"
        try await engine.save(entry)
        #expect(server.bodies("POST /stock-ledger/adjustment")[0]["quantity"] as? Double == -3)
        entry.kind = .transfer
        entry.toGodownId = "g1"
        await #expect(throws: Problem(text: "Choose two different godowns.")) { try await engine.save(entry) }
        entry.toGodownId = "g2"
        try await engine.save(entry)
        let body = server.bodies("POST /stock-ledger/transfer")[0]
        #expect(body["quantity"] as? Double == 3 && body["to_godown_id"] as? String == "g2" && body["godown_id"] == nil)
    }

    @Test func itemsSendEverythingIncludingEmptyFields() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        var form = ItemForm(engine.item("pen")!, units: engine.alternateUnits["pen"]!)
        #expect(form.gst == "18" && form.reorderLevel == "100" && form.units[0].factor == "12")
        form.reorderLevel = ""
        form.purchasePrice = ""
        form.gst = "5"
        try await engine.saveItem(form)
        let body = server.bodies("PUT /items/pen")[0]
        #expect(body["reorder_level"] as? Int == 0 && body["purchase_price"] is NSNull && body["cgst"] as? Double == 2.5 && body["is_active"] as? Bool == true)
        #expect((body["alternate_units"] as! [[String: Any]])[0]["is_default_purchase"] as? Bool == true)
        form.units.append(form.units[0])
        await #expect(throws: Problem(text: "A unit can be used only once.")) { try await engine.saveItem(form) }
        form.units = []
        form.reorderLevel = "1.5"
        await #expect(throws: Problem(text: "Reorder level must be a whole number.")) { try await engine.saveItem(form) }
    }

    @Test func aBatchIsPushedAndCanBeEmptied() async throws {
        let server = FakeServer(serving())
        let engine = try await open(server)
        await #expect(throws: Problem(text: "The expiry date cannot be before the manufacturing date.")) {
            try await engine.saveBatch(itemId: "salt", number: "x", made: Dates.date(ymd: "2027-01-02"), expires: Dates.date(ymd: "2027-01-01"), purchasePrice: "", sellingPrice: "")
        }
        try await engine.saveBatch(engine.batches[0], itemId: "salt", number: "S1", made: nil, expires: nil, purchasePrice: "", sellingPrice: "4")
        let record = ((server.bodies("POST /sync/push")[0]["changes"] as! [[String: Any]])[0]["records"] as! [[String: Any]])[0]
        #expect(record["id"] as? String == "b1" && record["expiry_date"] is NSNull && record["selling_price"] as? Double == 4)
        #expect(engine.batches[0].expiryDate == nil && engine.waiting.isEmpty)
        try await engine.deleteBatch(engine.batches[0])
        #expect(engine.batches.isEmpty)
    }
}
