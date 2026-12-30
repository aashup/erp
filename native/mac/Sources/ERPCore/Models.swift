import Foundation

/// A number the API sends as 12, "12.00" or null.
@propertyWrapper
public struct Loose: Codable, Sendable, Hashable {
    public var wrappedValue: Double

    public init(wrappedValue: Double) { self.wrappedValue = wrappedValue }

    public init(from decoder: Decoder) throws {
        let value = try decoder.singleValueContainer()
        if let number = try? value.decode(Double.self) { wrappedValue = number }
        else if let text = try? value.decode(String.self) { wrappedValue = Double(text) ?? 0 }
        else { wrappedValue = 0 }
    }

    public func encode(to encoder: Encoder) throws {
        var value = encoder.singleValueContainer()
        try value.encode(wrappedValue)
    }
}

extension KeyedDecodingContainer {
    /// A missing number is 0.
    func decode(_: Loose.Type, forKey key: Key) throws -> Loose {
        try decodeIfPresent(Loose.self, forKey: key) ?? Loose(wrappedValue: 0)
    }
}

public struct Company: Codable, Sendable, Hashable {
    public var id: String
    public var name: String
    public var gstin: String?
    public var address: String?
    public var phone: String?
    public var stateCode: String?
}

public struct User: Codable, Sendable, Hashable {
    public var id: String
    public var companyId: String
    public var name: String
    public var email: String
    public var role: String?
    public var company: Company?
}

public struct Item: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var sku: String?
    public var unit: String?
    public var itemGroupId: String?
    public var isActive: Bool?
    public var hsnCode: String?
    public var isBatchTracked: Bool?
    @Loose public var sellingPrice: Double
    @Loose public var purchasePrice: Double
    @Loose public var mrp: Double
    @Loose public var reorderLevel: Double
    @Loose public var igst: Double
}

/// Another unit an item is bought or sold in: a box of 12.
public struct AlternateUnit: Codable, Sendable, Hashable {
    public var itemId: String
    public var unit: String
    public var isDefaultPurchase: Bool?
    public var isDefaultSale: Bool?
    @Loose public var conversionFactor: Double
    @Loose public var sellingPrice: Double
}

public struct Measure: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var value: String
    public var label: String
    public var status: String?
}

public struct Batch: Codable, Sendable, Hashable, Identifiable {
    public enum Expiry: Sendable { case expired, soon, ok, none }

    public var id: String
    public var itemId: String
    public var batchNumber: String
    public var manufacturingDate: String?
    public var expiryDate: String?
    @Loose public var purchasePrice: Double
    @Loose public var sellingPrice: Double

    public func expiry(on date: Date = Date()) -> Expiry {
        guard let day = expiryDate?.prefix(10) else { return .none }
        if day < Dates.ymd(date) { return .expired }
        return day <= Dates.ymd(date.addingTimeInterval(30 * 86400)) ? .soon : .ok
    }
}

public struct ItemGroup: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var parentId: String?
    public var isActive: Bool?
}

public struct Godown: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var code: String?
    public var address: String?
    public var isDefault: Bool?
    public var isActive: Bool?
}

struct StockBalance: Codable, Sendable {
    var itemId: String
    var godownId: String?
    var batchId: String?
    @Loose var quantity: Double
}

public struct Party: Codable, Sendable, Hashable, Identifiable {
    public static let walkIn = "Walk-in Customer"

    public var id: String
    public var companyId: String?
    public var type: String?
    public var name: String
    public var phone: String?
    public var gstin: String?
    public var stateCode: String?
    public var isActive: Bool?

    public var isWalkIn: Bool { name == Self.walkIn }
}

public struct InvoiceLine: Codable, Sendable, Hashable {
    public struct ItemName: Codable, Sendable, Hashable {
        public var id: String
        public var name: String
        public var unit: String?
    }

    public var itemId: String
    public var item: ItemName?
    public var unit: String?
    @Loose public var quantity: Double
    @Loose public var rate: Double
    @Loose public var discountPercent: Double
    @Loose public var gstRate: Double
    @Loose public var lineTotal: Double
}

public struct Invoice: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var invoiceNumber: String
    public var invoiceDate: String
    public var partyId: String?
    public var party: Party?
    public var isInterState: Bool?
    public var status: String?
    public var notes: String?
    public var shareToken: String?
    @Loose public var taxableAmount: Double
    @Loose public var cgstTotal: Double
    @Loose public var sgstTotal: Double
    @Loose public var igstTotal: Double
    @Loose public var roundOff: Double
    @Loose public var grandTotal: Double
    @Loose public var balanceDue: Double
    public var lines: [InvoiceLine]?

    public var date: Date? { Dates.parse(invoiceDate) }
    /// The customer, unless it is the one the server uses for sales without a customer.
    public var customer: Party? { party?.isWalkIn == false ? party : nil }
}

public struct Payment: Codable, Sendable, Hashable {
    public enum Mode: String, Codable, Sendable, CaseIterable { case cash, upi, card, lend }

    public var mode: Mode
    public var amount: Double
    public var reference: String?

    public init(_ mode: Mode, _ amount: Double, reference: String? = nil) {
        self.mode = mode
        self.amount = amount
        self.reference = reference?.isEmpty == false ? reference : nil
    }
}

/// The body of /pos/checkout, and without id and payment of /pos/hold.
struct SaleRequest: Codable, Sendable {
    struct Line: Codable, Sendable {
        var itemId: String
        var quantity: Double
        var unit: String?
        var rate: Double
        var discountPercent: Double
        var gstRate: Double
    }

    var id: String?
    var partyId: String?
    var godownId: String
    var isInterState: Bool
    var invoiceDate: String
    var notes: String
    var lines: [Line]
    var roundOff: Double?
    var payments: [Payment]?
    var amountTendered: Double?
    var changeAmount: Double?
    var postPayment: Bool?
}

enum JSON {
    static let decoder: JSONDecoder = {
        let decoder = JSONDecoder()
        decoder.keyDecodingStrategy = .convertFromSnakeCase
        return decoder
    }()

    static let encoder: JSONEncoder = {
        let encoder = JSONEncoder()
        encoder.keyEncodingStrategy = .convertToSnakeCase
        return encoder
    }()

    static func text(_ value: some Encodable) throws -> String {
        String(decoding: try encoder.encode(value), as: UTF8.self)
    }

    static func read<T: Decodable>(_ type: T.Type, _ text: String) -> T? {
        try? decoder.decode(type, from: Data(text.utf8))
    }
}

public enum Dates {
    public static let india = TimeZone(identifier: "Asia/Kolkata")!

    static func now(_ date: Date = Date()) -> String { date.formatted(.iso8601) }

    /// 2026-12-30T11:23:03.000000Z, with or without the fraction.
    static func parse(_ text: String) -> Date? {
        // Reports send 2026-12-30 11:23:03, also UTC
        let text = text.wholeMatch(of: /\d{4}-\d\d-\d\d \d\d:\d\d:\d\d/) == nil ? text : text.replacing(" ", with: "T") + "Z"
        return try? Date(text.replacing(/\.\d+/, with: ""), strategy: .iso8601)
    }

    private static func parts(_ date: Date) -> DateComponents { Calendar(identifier: .gregorian).dateComponents(in: india, from: date) }

    /// 2026-12-30, the day in India.
    public static func ymd(_ date: Date) -> String {
        let parts = parts(date)
        return String(format: "%04d-%02d-%02d", parts.year!, parts.month!, parts.day!)
    }

    /// The start of the day in India, as UTC: the server ignores an offset.
    static func midnight(_ date: Date) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = india
        return now(calendar.startOfDay(for: date))
    }

    /// The last second of the day in India, as UTC.
    static func lastSecond(_ date: Date) -> String {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = india
        return now(calendar.startOfDay(for: date).addingTimeInterval(86399))
    }

    /// 30/12/2026 for a date without a time, which the server sends as 2026-12-30T00:00:00.000000Z.
    public static func day(ymd text: String?) -> String {
        guard let parts = text?.prefix(10).split(separator: "-"), parts.count == 3 else { return "" }
        return parts.reversed().joined(separator: "/")
    }

    /// Noon in India on that date, for editing it.
    public static func date(ymd text: String?) -> Date? { text.flatMap { parse("\($0.prefix(10))T06:30:00Z") } }

    /// 30/12/2026, the day in India.
    public static func day(_ date: Date) -> String {
        let parts = parts(date)
        return String(format: "%02d/%02d/%04d", parts.day!, parts.month!, parts.year!)
    }
}

/// ₹1,23,456.00
public func rupees(_ amount: Double) -> String {
    amount.formatted(.currency(code: "INR").locale(Locale(identifier: "en_IN")).precision(.fractionLength(2)))
}
