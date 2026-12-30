import Foundation

/// Reads what was typed in a form. A wrong number is always an error, never 0 or a guess.
@MainActor
public enum Input {
    nonisolated static func parse(_ text: String) -> Double? {
        let text = text.trimmingCharacters(in: .whitespaces)
        guard text.wholeMatch(of: /-?([0-9]+\.?[0-9]*|\.[0-9]+)/) != nil else { return nil }
        return Double(text)
    }

    /// The number as it is typed: 12.5, 1000.
    public nonisolated static func text(_ number: Double) -> String {
        number.formatted(.number.grouping(.never).precision(.fractionLength(0...4)).locale(Locale(identifier: "en_IN")))
    }

    static func optional(_ text: String) -> String? {
        let text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        return text.isEmpty ? nil : text
    }

    static func required(_ text: String, _ field: String) throws -> String {
        guard let text = optional(text) else { throw Problem(text: tr("{field} is required.", ["field": field])) }
        return text
    }

    /// Nil when empty.
    static func optionalAmount(_ text: String, _ field: String) throws -> Double? {
        guard let text = optional(text) else { return nil }
        guard let number = parse(text) else { throw Problem(text: tr("{field} must be a number.", ["field": field])) }
        guard number >= 0 else { throw Problem(text: tr("{field} cannot be below 0.", ["field": field])) }
        return number
    }

    static func amount(_ text: String, _ field: String, emptyIs: Double? = nil) throws -> Double {
        guard let number = try optionalAmount(text, field) ?? emptyIs else { throw Problem(text: tr("{field} is required.", ["field": field])) }
        return number
    }

    /// At least 0.001, the smallest quantity the server keeps.
    static func positive(_ text: String, _ field: String) throws -> Double {
        let number = try amount(text, field)
        guard number >= 0.001 else { throw Problem(text: tr("{field} must be above 0.", ["field": field])) }
        return number
    }

    static func percent(_ text: String, _ field: String) throws -> Double {
        let number = try amount(text, field, emptyIs: 0)
        guard number <= 100 else { throw Problem(text: tr("{field} must be between {low} and {high}.", ["field": field, "low": "0", "high": "100"])) }
        return number
    }
}

/// An item in one godown, all batches together.
public struct StockRow: Sendable, Identifiable, Equatable {
    public struct Place: Sendable, Hashable { public var itemId: String; public var godownId: String? }
    public enum Level: Sendable { case out, low, ok }

    public var id: Place
    public var item: Item
    public var godown: String?
    public var quantity: Double
    public var level: Level
}

public struct Movement: Decodable, Sendable, Identifiable {
    public struct Name: Decodable, Sendable { public var name: String? ; public var batchNumber: String?; public var unit: String? }

    public var id: String
    public var date: String?
    public var type: String
    public var item: Name?
    public var godown: Name?
    public var batch: Name?
    public var narration: String?
    @Loose public var quantity: Double
    @Loose public var rate: Double

    public var day: Date? { date.flatMap(Dates.parse) }
}

public struct MovementPage: Decodable, Sendable {
    public var data: [Movement]
    public var currentPage: Int
    public var lastPage: Int
}

public struct ItemForm: Sendable, Equatable {
    public struct Unit: Sendable, Equatable, Identifiable {
        public let id = UUID()
        public var unit = ""
        public var factor = ""
        public var sellingPrice = ""
        public var isDefaultPurchase = false
        public var isDefaultSale = false
        public init() {}
    }

    /// nil for a new item.
    public var id: String?
    public var name = "", sku = "", hsn = "", unit = ""
    public var groupId: String?
    public var gst = "18", mrp = "", purchasePrice = "", sellingPrice = "", reorderLevel = ""
    public var isBatchTracked = false
    public var isActive = true
    public var units: [Unit] = []

    public init() {}

    public init(_ item: Item, units: [AlternateUnit]) {
        func text(_ number: Double) -> String { number == 0 ? "" : Input.text(number) }
        id = item.id
        name = item.name
        sku = item.sku ?? ""
        hsn = item.hsnCode ?? ""
        unit = item.unit ?? ""
        groupId = item.itemGroupId
        gst = Input.text(item.igst)
        mrp = text(item.mrp)
        purchasePrice = text(item.purchasePrice)
        sellingPrice = text(item.sellingPrice)
        reorderLevel = text(item.reorderLevel)
        isBatchTracked = item.isBatchTracked ?? false
        isActive = item.isActive ?? true
        self.units = units.map {
            var unit = Unit()
            unit.unit = $0.unit
            unit.factor = Input.text($0.conversionFactor)
            unit.sellingPrice = text($0.sellingPrice)
            unit.isDefaultPurchase = $0.isDefaultPurchase ?? false
            unit.isDefaultSale = $0.isDefaultSale ?? false
            return unit
        }
    }
}

public struct StockEntry: Sendable, Equatable {
    public enum Kind: Sendable, CaseIterable { case opening, adjustment, transfer }

    public var kind = Kind.opening
    public var item: Item?
    public var batchId: String?
    public var godownId: String?
    public var toGodownId: String?
    public var isReduction = false
    public var quantity = "", rate = "", narration = ""

    public init() {}
}

extension Engine {
    // MARK: The two ways of saving

    /// For what the server does not protect against being saved twice: only with a connection, never
    /// repeated, never kept for later.
    @discardableResult
    func online<T: Sendable>(_ work: (API) async throws -> T) async throws -> T {
        guard isOnline else { throw Problem(text: tr("Needs a connection.")) }
        let result: T
        // Also after a failure: it may have been saved
        defer { changes += 1 }
        do {
            result = try await reach(work)
        } catch APIError.unreachable {
            throw Problem(text: tr("The server did not answer. It may already have saved this. Check the list before trying again."))
        } catch let error as APIError {
            throw problem(error)
        }
        // A sync that is already running may have passed this table
        await settle()
        await sync()
        return result
    }

    /// Saves a vendor, batch or ledger by its own id, which can be repeated. Waits here if the server cannot be reached.
    /// `local` is the whole record when `body` has only some of its fields.
    func save(_ kind: Waiting.Kind, id: String, body: String, local: String? = nil) async throws {
        await settle()
        let older = waiting.first { $0.id == id }
        let row = Waiting(id: id, companyId: user!.companyId, kind: kind, body: body, local: local ?? body, createdAt: older?.createdAt ?? Date().timeIntervalSince1970)
        do {
            guard isOnline, older == nil else { throw APIError.unreachable }
            if let error = try await push([row])[id] { throw Problem(text: error) }
            try await store.save([PulledRow(table: row.table, id: id, body: row.local)])
        } catch APIError.unreachable {
            try await store.enqueue(row)
        } catch let error as APIError {
            throw problem(error)
        }
        try await reload()
        if older != nil, isOnline { Task { await sync() } }
    }

    /// For fields that must be sent as null when empty: a left-out field stays as it was.
    static func json(_ fields: [String: Any?]) throws -> Data {
        try JSONSerialization.data(withJSONObject: fields.mapValues { $0 ?? NSNull() })
    }

    // MARK: Batches

    /// `batch` nil makes a new one.
    @discardableResult
    public func saveBatch(_ batch: Batch? = nil, itemId: String?, number: String, made: Date?, expires: Date?, purchasePrice: String, sellingPrice: String) async throws -> String {
        try allow(batch == nil ? "inventory.create" : "inventory.edit")
        guard let itemId else { throw Problem(text: tr("Choose an item")) }
        let made = made.map(Dates.ymd), expires = expires.map(Dates.ymd), id = batch?.id ?? Cart.newId()
        if let made, let expires, expires < made { throw Problem(text: tr("The expiry date cannot be before the manufacturing date.")) }
        let body = try Self.json([
            "id": id, "item_id": itemId, "batch_number": try Input.required(number, tr("Batch number")), "manufacturing_date": made, "expiry_date": expires,
            "purchase_price": try Input.optionalAmount(purchasePrice, tr("Purchase price")), "selling_price": try Input.optionalAmount(sellingPrice, tr("Selling price")),
        ])
        try await save(.batch, id: id, body: String(decoding: body, as: UTF8.self))
        return id
    }

    public func deleteBatch(_ batch: Batch) async throws {
        try allow("inventory.delete")
        try await online { _ = try await $0.send("DELETE", "/batches/\(batch.id)") }
        // Deleted batches are not in the download
        try await store.save([PulledRow(table: "batches", id: batch.id)])
        try await reload()
    }

    // MARK: Items, godowns, categories

    public func saveItem(_ form: ItemForm) async throws {
        try allow(form.id == nil ? "inventory.create" : "inventory.edit")
        let gst = try Input.amount(form.gst, tr("GST %")), reorder = try Input.amount(form.reorderLevel, tr("Reorder level"), emptyIs: 0)
        guard reorder == reorder.rounded() else { throw Problem(text: tr("{field} must be a whole number.", ["field": tr("Reorder level")])) }
        let unit = try Input.required(form.unit, tr("Unit"))
        guard Set(form.units.map(\.unit) + [unit]).count == form.units.count + 1 else { throw Problem(text: tr("A unit can be used only once.")) }
        var fields: [String: Any?] = [
            "name": try Input.required(form.name, tr("Name")), "sku": Input.optional(form.sku), "hsn_code": Input.optional(form.hsn), "unit": unit,
            "item_group_id": form.groupId, "igst": gst, "cgst": gst / 2, "sgst": gst / 2, "mrp": try Input.optionalAmount(form.mrp, tr("MRP")),
            "purchase_price": try Input.optionalAmount(form.purchasePrice, tr("Purchase price")), "selling_price": try Input.optionalAmount(form.sellingPrice, tr("Selling price")),
            "reorder_level": Int(reorder), "is_batch_tracked": form.isBatchTracked,
        ]
        if form.id != nil { fields["is_active"] = form.isActive }
        fields["alternate_units"] = try form.units.map { other -> [String: Any] in
            let name = try Input.required(other.unit, tr("Unit"))
            return ["unit": name, "conversion_factor": try Input.positive(other.factor, name), "selling_price": try Input.optionalAmount(other.sellingPrice, tr("Selling price")) ?? NSNull(),
                    "is_default_purchase": other.isDefaultPurchase, "is_default_sale": other.isDefaultSale]
        }
        try await saveMaster("items", id: form.id, Self.json(fields))
    }

    public func saveGodown(_ godown: Godown?, name: String, code: String, address: String, isActive: Bool) async throws {
        try allow(godown == nil ? "inventory.create" : "inventory.edit")
        var fields: [String: Any?] = ["name": try Input.required(name, tr("Name")), "code": Input.optional(code), "address": Input.optional(address)]
        if godown != nil { fields["is_active"] = isActive }
        try await saveMaster("godowns", id: godown?.id, Self.json(fields))
    }

    public func saveCategory(_ group: ItemGroup?, name: String, parentId: String?, isActive: Bool) async throws {
        try allow(group == nil ? "inventory.create" : "inventory.edit")
        var fields: [String: Any?] = ["name": try Input.required(name, tr("Name")), "parent_id": parentId]
        if group != nil { fields["is_active"] = isActive }
        try await saveMaster("item-groups", id: group?.id, Self.json(fields))
    }

    private func saveMaster(_ path: String, id: String?, _ body: Data) async throws {
        try await online { _ = try await id == nil ? $0.post("/\(path)", body) : $0.send("PUT", "/\(path)/\(id!)", body: body) }
    }

    // MARK: Stock

    public func save(_ entry: StockEntry) async throws {
        try allow("inventory.create")
        guard let item = entry.item else { throw Problem(text: tr("Choose an item")) }
        guard let godown = entry.godownId else { throw Problem(text: tr("Choose a godown")) }
        let quantity = try Input.positive(entry.quantity, tr("Quantity")), narration = Input.optional(entry.narration)
        var fields: [String: Any?] = ["item_id": item.id, "batch_id": entry.batchId, "quantity": quantity, "rate": try Input.amount(entry.rate, tr("Rate")), "narration": narration]
        let path: String
        switch entry.kind {
        case .opening:
            path = "opening"
            fields["godown_id"] = godown
        case .adjustment:
            path = "adjustment"
            guard (narration ?? "").count >= 3 else { throw Problem(text: tr("Give a reason of at least 3 characters.")) }
            fields["godown_id"] = godown
            fields["quantity"] = entry.isReduction ? -quantity : quantity
        case .transfer:
            path = "transfer"
            guard let to = entry.toGodownId, to != godown else { throw Problem(text: tr("Choose two different godowns.")) }
            fields["from_godown_id"] = godown
            fields["to_godown_id"] = to
        }
        let body = try Self.json(fields)
        try await online { _ = try await $0.post("/stock-ledger/\(path)", body) }
    }

    /// Movements are not downloaded, so this needs a connection. It changes nothing on the server.
    public func movements(item: String?, type: String?, page: Int) async throws -> MovementPage {
        var query = ["per_page": "50", "page": "\(page)"]
        query["item_id"] = item
        query["type"] = type
        return try await call { [query] in try JSON.decoder.decode(MovementPage.self, from: try await $0.get("/stock-ledger", query)) }
    }
}
