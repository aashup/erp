import Foundation

public struct PurchaseInvoiceLine: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var itemId: String
    public var batchId: String?
    public var godownId: String?
    public var unit: String?
    /// nil in lines the server made from an order: the item's own unit.
    public var conversionFactor: Loose?
    @Loose public var quantity: Double
    @Loose public var rate: Double
    @Loose public var discountPercent: Double
    @Loose public var gstRate: Double
    @Loose public var lineTotal: Double

    var factor: Double { conversionFactor?.wrappedValue ?? 1 }
}

public struct PurchaseInvoice: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var invoiceNumber: String
    public var vendorInvoiceNumber: String?
    public var invoiceDate: String
    public var dueDate: String?
    public var partyId: String?
    public var party: Party?
    public var isInterState: Bool?
    public var status: String?
    public var notes: String?
    @Loose public var taxableAmount: Double
    @Loose public var cgstTotal: Double
    @Loose public var sgstTotal: Double
    @Loose public var igstTotal: Double
    @Loose public var grandTotal: Double
    @Loose public var balanceDue: Double
    public var lines: [PurchaseInvoiceLine]?

    public var date: Date? { Dates.parse(invoiceDate) }
}

public struct PurchaseOrderLine: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var itemId: String
    @Loose public var quantity: Double
    @Loose public var receivedQuantity: Double
    @Loose public var rate: Double
    @Loose public var discountPercent: Double
    @Loose public var gstRate: Double
    @Loose public var lineTotal: Double

    public var pending: Double { max(0, ((quantity - receivedQuantity) * 1000).rounded() / 1000) }
}

public struct PurchaseOrder: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var poNumber: String
    public var poDate: String
    public var expectedDeliveryDate: String?
    public var partyId: String?
    public var party: Party?
    public var status: String?
    public var notes: String?
    @Loose public var totalAmount: Double
    @Loose public var gstAmount: Double
    @Loose public var grandTotal: Double

    public var date: Date? { Dates.parse(poDate) }
    public var canReceive: Bool { ["confirmed", "partially_received"].contains(status) }
    public var canCancel: Bool { canReceive || status == "draft" }
}

/// Amounts as the server stores them: every line rounded to paise, then added up.
public struct PurchaseTotals: Sendable, Equatable {
    public var taxable = 0.0
    public var cgst = 0.0
    public var sgst = 0.0
    public var igst = 0.0
    public var total = 0.0

    mutating func add(base: Double, rate: Double, discount: Double, gstRate: Double, isInterState: Bool) {
        let amount = base * rate * (1 - discount / 100), gst = amount * gstRate / 100
        taxable += Self.paise(amount)
        if isInterState {
            igst += Self.paise(gst)
        } else {
            cgst += Self.paise(gst / 2)
            sgst += Self.paise(gst / 2)
        }
        total += Self.paise(amount + gst)
    }

    /// Rounds the number as PHP writes it, with 14 digits, like the server: 1.00499999999999 is 1.005 and so 1.01.
    static func paise(_ amount: Double) -> Double {
        guard var exact = Decimal(string: String(format: "%.14g", amount)) else { return 0 }
        var rounded = Decimal()
        NSDecimalRound(&rounded, &exact, 2, .plain)
        return Double("\(rounded)") ?? 0 // not doubleValue, which is off in the last digit
    }
}

/// A purchase invoice or order as it is typed. Numbers are texts, so that a wrong one can be reported.
public struct PurchaseForm: Sendable, Equatable, Identifiable {
    public enum Kind: Sendable { case invoice, order }

    public struct Line: Sendable, Equatable, Identifiable {
        public let id = UUID()
        public var itemId: String?
        public var batchId: String?
        public var godownId: String?
        public var unit = ""
        public var factor = 1.0
        public var quantity = "1"
        public var rate = ""
        public var discount = "0"
        public var gst = "18"

        public static func == (a: Line, b: Line) -> Bool {
            (a.itemId, a.batchId, a.godownId, a.unit, a.factor) == (b.itemId, b.batchId, b.godownId, b.unit, b.factor)
                && (a.quantity, a.rate, a.discount, a.gst) == (b.quantity, b.rate, b.discount, b.gst)
        }
    }

    /// The id of the invoice to be. The server saves an id once, so saving again after a lost
    /// answer cannot make a second one.
    public let id = Cart.newId()
    public let kind: Kind
    public var vendor: Party?
    public var date = Date()
    public var vendorNumber = ""
    /// The due date of an invoice, the expected delivery of an order.
    public var otherDate: Date?
    public var isInterState = false
    public var notes = ""
    public var lines = [Line()]

    public init(_ kind: Kind) { self.kind = kind }

    public var isEmpty: Bool { vendor == nil && notes.isEmpty && vendorNumber.isEmpty && lines.allSatisfy { $0.itemId == nil } }

    /// While typing, what is not a number counts as 0. Saving refuses it.
    public var totals: PurchaseTotals {
        lines.reduce(into: PurchaseTotals()) { sum, line in
            guard line.itemId != nil else { return }
            let number = { (text: String) in Input.parse(text) ?? 0 }
            sum.add(base: number(line.quantity) * line.factor, rate: number(line.rate), discount: number(line.discount), gstRate: number(line.gst),
                    isInterState: isInterState && kind == .invoice)
        }
    }
}

struct PurchaseRequest: Codable, Sendable {
    struct Line: Codable, Sendable {
        var itemId: String
        var batchId: String?
        var godownId: String?
        var quantity: Double
        var unit: String?
        var conversionFactor: Double?
        var rate: Double
        var discountPercent: Double
        var gstRate: Double
    }

    var id: String?
    var partyId: String
    var invoiceDate: String?
    var vendorInvoiceNumber: String?
    var dueDate: String?
    var isInterState: Bool?
    var poDate: String?
    var expectedDeliveryDate: String?
    var notes: String?
    var lines: [Line]
}

extension Waiting {
    var table: String {
        switch kind {
        case .party: "parties"
        case .batch: "batches"
        case .pos: "sales_invoices"
        case .purchase: "purchase_invoices"
        case .ledger: "ledgers"
        case .payment: "payment_receipts"
        }
    }

    /// Where a document is sent.
    var path: String {
        switch kind {
        case .pos: "/pos/checkout"
        case .payment: "/payment-receipts"
        default: "/purchase-invoices"
        }
    }

    /// Ids of what the server must know before it accepts this.
    var needs: Set<String> {
        switch kind {
        case .party, .batch, .ledger: []
        case .payment: JSON.read(PaymentRequest.self, body).map { Set([$0.partyId, $0.invoiceId].compactMap(\.self)) } ?? []
        case .pos: Set([JSON.read(SaleRequest.self, body)?.partyId].compactMap(\.self))
        case .purchase: JSON.read(PurchaseRequest.self, body).map { Set([$0.partyId] + $0.lines.compactMap(\.batchId)) } ?? []
        }
    }
}

extension Engine {
    // MARK: Filling in the form

    public func newPurchase(_ kind: PurchaseForm.Kind) {
        purchaseForm = PurchaseForm(kind)
        purchaseForm!.lines[0].godownId = godown?.id
    }

    public func addPurchaseLine() {
        var line = PurchaseForm.Line()
        line.godownId = purchaseForm?.lines.last?.godownId ?? godown?.id
        purchaseForm?.lines.append(line)
    }

    public func choose(vendor: Party) {
        purchaseForm?.vendor = vendor
        purchaseForm?.isInterState = vendor.stateCode?.isEmpty == false && vendor.stateCode != user?.company?.stateCode
    }

    public func choose(item: Item, line id: UUID) {
        guard let index = purchaseForm?.lines.firstIndex(where: { $0.id == id }) else { return }
        let other = purchaseForm!.kind == .invoice ? alternateUnits[item.id]?.first { $0.isDefaultPurchase == true } : nil
        purchaseForm!.lines[index].itemId = item.id
        purchaseForm!.lines[index].batchId = nil
        purchaseForm!.lines[index].unit = other?.unit ?? item.unit ?? ""
        purchaseForm!.lines[index].factor = other?.conversionFactor ?? 1
        purchaseForm!.lines[index].rate = Input.text(item.purchasePrice)
        purchaseForm!.lines[index].gst = Input.text(item.igst)
    }

    /// The units an item can be bought in, its own first.
    public func units(of itemId: String?) -> [(unit: String, factor: Double)] {
        guard let itemId, let item = item(itemId) else { return [] }
        return [(item.unit ?? "", 1)] + (alternateUnits[itemId] ?? []).map { ($0.unit, $0.conversionFactor) }
    }

    public func item(_ id: String) -> Item? { itemsById[id] }
    public func batch(_ id: String?) -> Batch? { id.flatMap { id in batches.first { $0.id == id } } }
    public func godownName(_ id: String?) -> String? { id.flatMap { id in godowns.first { $0.id == id }?.name } }

    // MARK: Saving

    private func request(_ form: PurchaseForm) throws -> PurchaseRequest {
        guard let vendor = form.vendor else { throw Problem(text: tr("Choose a vendor")) }
        guard !form.lines.isEmpty else { throw Problem(text: tr("Add at least one line.")) }
        let isInvoice = form.kind == .invoice
        let lines = try form.lines.enumerated().map { index, line in
            do {
                guard let item = line.itemId else { throw Problem(text: tr("Choose an item")) }
                guard !isInvoice || line.godownId != nil else { throw Problem(text: tr("Choose a godown")) }
                return PurchaseRequest.Line(
                    itemId: item, batchId: isInvoice ? line.batchId : nil, godownId: isInvoice ? line.godownId : nil,
                    quantity: try Input.positive(line.quantity, tr("Quantity")), unit: isInvoice && !line.unit.isEmpty ? line.unit : nil, conversionFactor: isInvoice ? line.factor : nil,
                    rate: try Input.amount(line.rate, tr("Rate")), discountPercent: try Input.percent(line.discount, tr("Discount %")), gstRate: try Input.amount(line.gst, tr("GST %")))
            } catch let problem as Problem {
                throw Problem(text: tr("Line {number}: {problem}", ["number": "\(index + 1)", "problem": problem.text]))
            }
        }
        var request = PurchaseRequest(partyId: vendor.id, notes: Input.optional(form.notes), lines: lines)
        let day = Dates.midnight(form.date), other = form.otherDate.map(Dates.ymd)
        if isInvoice {
            request.id = form.id
            request.invoiceDate = day
            request.vendorInvoiceNumber = Input.optional(form.vendorNumber)
            request.dueDate = other
            request.isInterState = form.isInterState
        } else {
            if let other, other < Dates.ymd(form.date) { throw Problem(text: tr("The expected delivery cannot be before the order date.")) }
            request.poDate = day
            request.expectedDeliveryDate = other
        }
        return request
    }

    /// Saves the open form and closes it. If this throws, the form is as it was.
    @discardableResult
    public func savePurchase() async throws -> Saved {
        try allow("purchase.create")
        guard let form = purchaseForm else { return .sent }
        let request = try request(form)
        let body = Data(try JSON.text(request).utf8)
        guard form.kind == .invoice else {
            try await online { _ = try await $0.post("/purchase-orders", body) }
            purchaseForm = nil
            return .sent
        }

        await settle()
        let company = user!.companyId, now = Date().timeIntervalSince1970, totals = form.totals
        var row = Waiting(id: form.id, companyId: company, kind: .purchase, body: String(decoding: body, as: UTF8.self), local: "", createdAt: now)
        row.local = try JSON.text(PurchaseInvoice(
            id: form.id, invoiceNumber: "OFFLINE-\(Int(now * 1000))", vendorInvoiceNumber: request.vendorInvoiceNumber, invoiceDate: request.invoiceDate!, dueDate: request.dueDate,
            partyId: request.partyId, party: form.vendor, isInterState: form.isInterState, status: "confirmed", notes: request.notes,
            taxableAmount: totals.taxable, cgstTotal: totals.cgst, sgstTotal: totals.sgst, igstTotal: totals.igst, grandTotal: totals.total, balanceDue: totals.total,
            lines: request.lines.map { line in
                var sum = PurchaseTotals()
                sum.add(base: line.quantity * (line.conversionFactor ?? 1), rate: line.rate, discount: line.discountPercent, gstRate: line.gstRate, isInterState: form.isInterState)
                return PurchaseInvoiceLine(id: Cart.newId(), itemId: line.itemId, batchId: line.batchId, godownId: line.godownId, unit: line.unit,
                                           conversionFactor: Loose(wrappedValue: line.conversionFactor ?? 1), quantity: line.quantity, rate: line.rate,
                                           discountPercent: line.discountPercent, gstRate: line.gstRate, lineTotal: sum.total)
            }))

        let mustWait = !row.needs.isDisjoint(with: waiting.map(\.id))
        var saved = Saved.sent
        do {
            guard isOnline, !mustWait else { throw APIError.unreachable }
            let answer = try await reach { try await $0.post("/purchase-invoices", body) }
            try await store.save(Self.saved(answer, in: row.table))
        } catch APIError.unreachable {
            try await store.enqueue(row)
            saved = .waiting
        } catch let error as APIError {
            throw problem(error)
        }
        purchaseForm = nil
        try? await reload()
        if isOnline { Task { await sync() } }
        return saved
    }

    public func addVendor(name: String, phone: String, gstin: String) async throws -> Party {
        try allow("party.create")
        let gstin = Input.optional(gstin.uppercased())
        guard gstin == nil || gstin!.count == 15 else { throw Problem(text: tr("A GSTIN has 15 characters.")) }
        let vendor = Party(id: Cart.newId(), companyId: user!.companyId, type: "vendor", name: try Input.required(name, tr("Name")), phone: Input.optional(phone),
                           gstin: gstin, stateCode: gstin.map { String($0.prefix(2)) }, isActive: true)
        try await save(.party, id: vendor.id, body: JSON.text(vendor))
        return vendor
    }

    // MARK: Reading

    public func complete(_ invoice: PurchaseInvoice) async -> PurchaseInvoice {
        guard invoice.lines == nil else { return invoice }
        var invoice = invoice
        invoice.lines = try? await store.lines(PurchaseInvoiceLine.self, in: "purchase_invoice_lines", where: "purchase_invoice_id", is: invoice.id)
        return invoice
    }

    public func lines(of order: PurchaseOrder) async -> [PurchaseOrderLine] {
        (try? await store.lines(PurchaseOrderLine.self, in: "po_lines", where: "purchase_order_id", is: order.id)) ?? []
    }

    // MARK: With a connection only

    public func cancel(_ invoice: PurchaseInvoice) async throws {
        struct Answer: Decodable { var cancelled: Int; var message: String }
        try allow("purchase.edit")
        let body = try JSON.encoder.encode(["ids": [invoice.id]])
        let answer = try await online { try JSON.decoder.decode(Answer.self, from: try await $0.post("/purchase-invoices/bulk-cancel", body)) }
        if answer.cancelled == 0 { throw Problem(text: answer.message) }
    }

    public func setStatus(_ status: String, of order: PurchaseOrder) async throws {
        try allow("purchase.edit")
        let body = try JSON.encoder.encode(["status": status])
        try await online { _ = try await $0.send("PATCH", "/purchase-orders/\(order.id)/status", body: body) }
    }

    /// `quantities` are the typed texts by line id.
    public func receive(_ order: PurchaseOrder, lines: [PurchaseOrderLine], quantities: [String: String], on date: Date, notes: String) async throws {
        struct Line: Encodable { var poLineId: String; var quantity: Double }
        struct Request: Encodable { var receiptDate: String; var notes: String?; var lines: [Line] }
        try allow("purchase.edit")
        let received = try lines.compactMap { line -> Line? in
            let quantity = try Input.amount(quantities[line.id] ?? "", tr("Quantity"), emptyIs: 0)
            guard quantity <= line.pending else { throw Problem(text: tr("Not more than {pending} is pending.", ["pending": Input.text(line.pending)])) }
            return quantity > 0 ? Line(poLineId: line.id, quantity: quantity) : nil
        }
        guard !received.isEmpty else { throw Problem(text: tr("Enter at least one quantity to receive.")) }
        let body = try JSON.encoder.encode(Request(receiptDate: Dates.midnight(date), notes: Input.optional(notes), lines: received))
        try await online { _ = try await $0.post("/purchase-orders/\(order.id)/receive", body) }
    }
}
