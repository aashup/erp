import Foundation
import Testing
@testable import ERPCore

let shared = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../../shared")

/// A pretend server. `answer` gets the method, the path with its query, and the body.
final class FakeServer: Transport, @unchecked Sendable {
    typealias Answer = (String, String, [String: Any]) throws -> (Int, Any)
    private let lock = NSLock()
    private var requests: [(String, [String: Any])] = []
    private var current: Answer

    init(_ answer: @escaping Answer) { current = answer }

    var log: [String] { lock.withLock { requests.map(\.0) } }
    func bodies(_ call: String) -> [[String: Any]] { lock.withLock { requests.filter { $0.0 == call }.map(\.1) } }
    func now(_ answer: @escaping Answer) { lock.withLock { current = answer; requests = [] } }

    func send(_ request: URLRequest) async throws -> (Data, Int) {
        let query = request.url!.query(percentEncoded: false).map { "?\($0)" } ?? ""
        let path = request.url!.path.replacingOccurrences(of: "/api/v1", with: "") + query
        let body = request.httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] } ?? [:]
        let answer = lock.withLock { requests.append(("\(request.httpMethod!) \(path)", body)); return current }
        let (status, json) = try answer(request.httpMethod!, path, body)
        if let text = json as? String { return (Data(text.utf8), status) }
        return (try JSONSerialization.data(withJSONObject: json), status)
    }
}

struct NoConnection: Error {}
nonisolated(unsafe) let offline: FakeServer.Answer = { _, _, _ in throw NoConnection() }

nonisolated(unsafe) private let tables: [String: Any] = [
    "items": [
        ["id": "pen", "name": "Pen", "sku": "890", "unit": "pcs", "selling_price": "10.00", "igst": "18.00", "is_active": true, "item_group_id": "g"],
        ["id": "ink", "name": "Ink 890", "sku": "12", "unit": "pcs", "selling_price": 99.5, "igst": 5, "is_active": true, "item_group_id": NSNull()],
        ["id": "old", "name": "Old", "sku": NSNull(), "unit": "pcs", "selling_price": NSNull(), "igst": "0", "is_active": false],
    ],
    "godowns": [["id": "g2", "name": "A", "is_default": false, "is_active": true], ["id": "g1", "name": "Main", "is_default": true, "is_active": true]],
    "stock_balances": [["id": "1", "item_id": "pen", "godown_id": "g1", "quantity": 5], ["id": "2", "item_id": "pen", "godown_id": "g2", "quantity": 70]],
    "parties": [
        ["id": "asha", "name": "Asha Stores", "type": "customer", "phone": "9812345670", "is_active": true],
        ["id": "walk", "name": "Walk-in Customer", "type": "customer", "is_active": true],
        ["id": "v", "name": "Vendor", "type": "vendor", "is_active": true],
    ],
]

func serve(company: String = "c1", permissions: [String] = ["pos.view", "pos.create", "party.create"], checkout: @escaping FakeServer.Answer = accept) -> FakeServer.Answer {
    { method, path, body in
        if path == "/login" {
            return (200, ["data": ["user": ["id": "u", "company_id": company, "name": "A", "email": "a@b.c", "role": "admin", "company": ["id": company, "name": "Shop"]],
                                   "permissions": permissions, "token": "t-\(company)"]])
        }
        if path.hasPrefix("/sync/pull") { return (200, ["data": path.contains("last_synced_at") ? [:] : tables, "synced_at": "2026-12-30T10:00:00.000000Z", "has_more": false, "next_cursor": NSNull()]) }
        if path == "/sync/push" { return (200, ["synced_count": 1, "failed": []]) }
        if path == "/company-settings" { return (200, ["data": ["thermal_printer_paper_size": "3inch"]]) }
        if path == "/pos/checkout" { return try checkout(method, path, body) }
        return (200, ["data": []])
    }
}

nonisolated(unsafe) let accept: FakeServer.Answer = { _, _, body in
    (201, ["data": ["id": body["id"]!, "invoice_number": "SI-00001", "invoice_date": body["invoice_date"]!, "status": "confirmed", "grand_total": "12.00", "lines": [], "party": NSNull()]])
}

@MainActor
func signedIn(_ server: FakeServer) async throws -> Engine {
    let engine = Engine(store: try Store(path: nil), transport: server)
    try await engine.open()
    try await engine.signIn(email: "a@b.c", password: "x")
    await engine.sync()
    return engine
}

@MainActor
private func fill(_ engine: Engine) { engine.addToCart(engine.findItems("Pen")[0]) }

@Suite @MainActor struct Bills {
    @Test func totalsMatchTheSharedCases() throws {
        struct Case: Decodable {
            struct Line: Decodable { var quantity, rate, discountPercent, gstRate: Double }
            var name: String, interState: Bool, lines: [Line], taxable, cgst, sgst, igst, roundOff, net: Double
        }
        let cases = try JSON.decoder.decode([Case].self, from: Data(contentsOf: shared.appending(path: "bills.json")))
        #expect(cases.count > 5)
        for c in cases {
            var cart = Cart()
            cart.isInterState = c.interState
            for (i, l) in c.lines.enumerated() { cart.add(CartLine(itemId: "\(i)", name: "", unit: nil, rate: l.rate, gstRate: l.gstRate, quantity: l.quantity, discount: l.discountPercent)) }
            let t = cart.totals
            for (got, want) in [(t.taxable, c.taxable), (t.cgst, c.cgst), (t.sgst, c.sgst), (t.igst, c.igst)] { #expect(abs(got - want) < 0.00001, "\(c.name)") }
            #expect(t.net == c.net && abs(t.roundOff - c.roundOff) < 0.001, "\(c.name)")
        }
    }

    @Test func paymentsMustCoverTheBill() {
        let asha = Party(id: "a", name: "Asha")
        #expect(!Settlement.cash(tendered: 99).isComplete(net: 100, customer: nil))
        #expect(Settlement.split([Payment(.cash, 40), Payment(.upi, 60)]).isComplete(net: 100, customer: nil))
        #expect(!Settlement.split([Payment(.cash, 40), Payment(.lend, 60)]).isComplete(net: 100, customer: nil))
        #expect(Settlement.split([Payment(.cash, 40), Payment(.lend, 60)]).isComplete(net: 100, customer: asha))
        #expect(!Settlement.split([Payment(.cash, 140), Payment(.upi, -40)]).isComplete(net: 100, customer: nil))
        #expect(!Settlement.credit.isComplete(net: 100, customer: nil))
    }

    @Test func serverAddresses() {
        #expect(ServerAddress.normalize(" api.xtrox.com ") == "https://api.xtrox.com")
        #expect(ServerAddress.normalize("https://ERP.example.com:443/login?x=1") == "https://erp.example.com")
        #expect(ServerAddress.normalize("http://192.168.1.5:8000/") == "http://192.168.1.5:8000")
        #expect(ServerAddress.normalize("http://shop.local") == "http://shop.local")
        for bad in ["", "http://erp.example.com", "http://8.8.8.8", "http://172.32.0.1", "http://a.b.local", "http://10.0.0.1.evil.com", "https://user:pw@erp.example.com", "ftp://localhost"] {
            #expect(ServerAddress.normalize(bad) == nil, "\(bad)")
        }
    }

    @Test func everyTextHasHindi() throws {
        let hindi = try JSONDecoder().decode([String: String].self, from: Data(contentsOf: shared.appending(path: "hi.json")))
        let sources = URL(filePath: #filePath).deletingLastPathComponent().appending(path: "../../Sources")
        var used = Set<String>()
        for file in FileManager.default.enumerator(at: sources, includingPropertiesForKeys: nil)! {
            guard let file = file as? URL, file.pathExtension == "swift" else { continue }
            for match in try String(contentsOf: file, encoding: .utf8).matches(of: /\btr\("((?:[^"\\]|\\.)*)"/) { used.insert(String(match.1)) }
        }
        #expect(used.count > 80)
        #expect(used.subtracting(hindi.keys).sorted() == [])
    }
}

@Suite @MainActor struct Offline {
    @Test func downloadsAndReadsLaravelNumbers() async throws {
        let engine = try await signedIn(FakeServer(serve()))
        #expect(engine.items.map(\.id) == ["ink", "pen"])
        #expect(engine.items[1].sellingPrice == 10 && engine.items[1].igst == 18)
        #expect(engine.godown?.id == "g1" && engine.stock["pen"] == 5)
        #expect(engine.customers.map(\.id) == ["asha"])
        #expect(engine.receiptWidth == 80)
        #expect(engine.scan("890")?.id == "pen") // the barcode wins over a name that contains it
        #expect(engine.scan("nothing") == nil)
        #expect(engine.exceedsStock(6, of: "pen") && !engine.exceedsStock(5, of: "pen"))
    }

    @Test func pagesDeletesAndRestartsAnInterruptedPull() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        server.now { _, path, _ in
            if path.contains("cursor") { throw NoConnection() }
            return (200, ["data": ["items": [["id": "ink", "name": "Ink", "deleted_at": "2026-12-30T10:00:00Z"]]], "synced_at": "2027-01-01T00:00:00Z", "has_more": true, "next_cursor": "a+b="])
        }
        await engine.sync()
        #expect(engine.items.map(\.id) == ["pen"] && !engine.isOnline)
        server.now(serve())
        await engine.sync()
        #expect(server.log.first == "GET /sync/pull?last_synced_at=2026-12-30T10:00:00.000000Z") // not the interrupted one's time
    }

    @Test func aSaleWithoutConnectionWaitsAndIsSentOnceWithTheSameId() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        fill(engine)
        let id = engine.cart.id
        server.now(offline)
        #expect(try await engine.checkout(.cash(tendered: 20)) == .waiting)
        #expect(engine.cart.lines.isEmpty && engine.cart.id != id)
        #expect(engine.waiting.map(\.id) == [id] && engine.stock["pen"] == 4)
        #expect(engine.bills.first?.invoiceNumber.hasPrefix("OFFLINE-") == true && engine.lastBill?.taxableAmount == 10)
        #expect(server.bodies("POST /pos/checkout").count == 1) // it was tried: the answer may have been lost

        server.now(serve())
        await engine.sync()
        #expect(server.bodies("POST /pos/checkout").compactMap { $0["id"] as? String } == [id])
        let sent = server.bodies("POST /pos/checkout")[0]
        #expect(sent["round_off"] as? Double == 0.2 && sent["change_amount"] as? Double == 8 && sent["godown_id"] as? String == "g1")
        #expect(engine.waiting.isEmpty && engine.bills.map(\.invoiceNumber) == ["SI-00001"])
        #expect(server.log.firstIndex(of: "POST /pos/checkout")! < server.log.firstIndex { $0.hasPrefix("GET /sync/pull") }!)
    }

    @Test func aWiFiLoginPageCountsAsNoAnswer() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        fill(engine)
        server.now { _, _, _ in (200, "<html>Welcome to Free Wi-Fi</html>") }
        #expect(try await engine.checkout(.cash(tendered: 12)) == .waiting)
        #expect(!engine.isOnline)
    }

    @Test func aRefusedSaleKeepsTheCart() async throws {
        let server = FakeServer(serve { _, _, _ in (422, ["message": "m", "errors": ["invoice_date": ["No financial year"]]]) })
        let engine = try await signedIn(server)
        fill(engine)
        let cart = engine.cart
        await #expect(throws: Problem(text: "No financial year")) { try await engine.checkout(.cash(tendered: 12)) }
        #expect(engine.cart == cart && engine.waiting.isEmpty)
    }

    @Test func oneBadBillDoesNotHoldUpTheOthers() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        server.now(offline)
        var ids: [String] = []
        for _ in 0..<3 { fill(engine); ids.append(engine.cart.id); try await engine.checkout(.cash(tendered: 12)) }
        let all = ids
        server.now(serve { method, path, body in
            if body["id"] as? String == all[0] { return (422, ["message": "Refused"]) }
            if body["id"] as? String == all[1] { return (500, ["message": "Server Error"]) }
            return try accept(method, path, body)
        })
        await engine.sync()
        #expect(engine.waiting.map(\.id) == [ids[0], ids[1]] && engine.waiting.map(\.error) == ["Refused", nil])
        await engine.sync()
        #expect(server.bodies("POST /pos/checkout").compactMap { $0["id"] as? String } == ids + [ids[1]]) // the refused one waits for the user
        server.now(serve())
        try await engine.retry(engine.waiting[0])
        #expect(engine.waiting.isEmpty)
    }

    @Test func aNewCustomerIsSentBeforeTheirBill() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        server.now(offline)
        fill(engine)
        engine.cart.customer = try await engine.addCustomer(name: " Ravi ", phone: "")
        #expect(engine.find("rav", in: engine.customers).count == 1)
        try await engine.checkout(.credit)
        #expect(engine.lastBill?.balanceDue == 12)
        server.now(serve())
        await engine.sync()
        let order = server.log.filter { $0.hasPrefix("POST") }
        #expect(order == ["POST /sync/push", "POST /pos/checkout"])
        #expect(server.bodies("POST /pos/checkout")[0]["party_id"] as? String == engine.find("Ravi", in: engine.customers).first?.id)
        #expect(server.bodies("POST /pos/checkout")[0]["post_payment"] as? Bool == true)
    }

    @Test func aBillWaitsForItsCustomer() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        server.now(offline)
        fill(engine)
        engine.cart.customer = try await engine.addCustomer(name: "Ravi", phone: "")
        try await engine.checkout(.credit)
        fill(engine)
        try await engine.checkout(.cash(tendered: 12))
        let walkIn = engine.lastBill!.id
        server.now { method, path, body in path == "/sync/push" ? (422, ["message": "Bad phone"]) : try serve()(method, path, body) }
        await engine.sync()
        #expect(server.bodies("POST /pos/checkout").compactMap { $0["id"] as? String } == [walkIn])
        #expect(engine.waiting.count == 2 && engine.waiting.first { $0.kind == .party }?.error == "Bad phone")
        server.now(serve())
        try await engine.retry(engine.waiting.first { $0.kind == .party }!)
        #expect(engine.waiting.isEmpty)
    }

    @Test func aSalesmanCannotAddACustomerOffline() async throws {
        let server = FakeServer(serve(permissions: ["pos.view", "pos.create"]))
        let engine = try await signedIn(server)
        server.now(offline)
        await #expect(throws: Problem.self) { try await engine.addCustomer(name: "Ravi", phone: "") }
        #expect(engine.waiting.isEmpty)
    }

    @Test func anEndedSessionKeepsCartAndWaitingBills() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        server.now(offline)
        fill(engine)
        try await engine.checkout(.cash(tendered: 12))
        fill(engine)
        let cart = engine.cart
        server.now { _, _, _ in (401, ["message": "Unauthenticated."]) }
        await engine.sync()
        #expect(engine.user == nil && engine.sessionEnded && engine.cart == cart)
        server.now(serve())
        try await engine.signIn(email: "a@b.c", password: "x")
        #expect(engine.cart == cart && engine.waiting.count == 1 && !engine.items.isEmpty)
    }

    @Test func anotherCompanySeesNothingOfTheFirst() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        server.now(offline)
        fill(engine)
        try await engine.checkout(.cash(tendered: 12))
        try await engine.signOut()
        #expect(engine.items.isEmpty && engine.waiting.isEmpty && engine.user == nil)

        server.now(serve(company: "c2"))
        try await engine.signIn(email: "a@b.c", password: "x")
        await engine.sync()
        #expect(engine.waiting.isEmpty && server.bodies("POST /pos/checkout").isEmpty)

        try await engine.signOut()
        server.now(serve())
        try await engine.signIn(email: "a@b.c", password: "x")
        #expect(engine.waiting.count == 1)
        await engine.sync()
        #expect(server.bodies("POST /pos/checkout").count == 1 && engine.waiting.isEmpty)
    }

    @Test func opensSignedInWithoutAConnection() async throws {
        let file = FileManager.default.temporaryDirectory.appending(path: "\(UUID())/erp.sqlite")
        defer { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        let first = Engine(store: try Store(path: file), transport: FakeServer(serve()))
        try await first.signIn(email: "a@b.c", password: "x")
        await first.sync()
        #expect(try FileManager.default.attributesOfItem(atPath: file.path)[.posixPermissions] as? Int == 0o600)

        let second = Engine(store: try Store(path: file), transport: FakeServer(offline))
        try await second.open()
        #expect(second.user?.company?.name == "Shop" && second.items.count == 2 && second.can("pos.create"))
    }

    @Test func holdsAndResumesOffline() async throws {
        let server = FakeServer(serve())
        let engine = try await signedIn(server)
        server.now(offline)
        fill(engine)
        engine.cart.customer = engine.find("asha", in: engine.customers)[0]
        engine.cart.setDiscount(10, of: "pen")
        let lines = engine.cart.lines
        try await engine.hold()
        #expect(engine.cart.lines.isEmpty)
        let held = try await engine.heldBills()
        fill(engine)
        await #expect(throws: Problem.self) { try await engine.resume(held[0]) }
        engine.cart = Cart()
        try await engine.resume(held[0])
        #expect(engine.cart.lines == lines && engine.cart.customer?.id == "asha")
        #expect(try await engine.heldBills().isEmpty)
    }

    @Test func whatsAppLink() async throws {
        let engine = try await signedIn(FakeServer(serve()))
        var bill = Invoice(id: "1", invoiceNumber: "SI & 1", invoiceDate: "2026-12-30T19:00:00.000000Z", taxableAmount: 0, cgstTotal: 0, sgstTotal: 0, igstTotal: 0, roundOff: 0, grandTotal: 1234567, balanceDue: 0)
        bill.party = Party(id: "a", name: "Asha", phone: "+91 98123-45670")
        bill.shareToken = "tok"
        let link = engine.whatsApp(bill)
        #expect(link.path == "/919812345670")
        let text = URLComponents(url: link, resolvingAgainstBaseURL: false)!.queryItems![0].value!
        #expect(text.contains("Invoice SI & 1") && text.contains("₹12,34,567.00") && text.contains("31/12/2026") && text.contains("/public/invoices/tok"))
    }
}
