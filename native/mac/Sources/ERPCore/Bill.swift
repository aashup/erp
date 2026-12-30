import Foundation

public struct Totals: Sendable, Equatable {
    public var taxable = 0.0
    public var discount = 0.0
    public var cgst = 0.0
    public var sgst = 0.0
    public var igst = 0.0
    public var total: Double { taxable + cgst + sgst + igst }

    /// What the customer pays: whole rupees, up only when the paise are above 60.
    public var net: Double {
        let fraction = ((total - total.rounded(.down)) * 100).rounded() / 100
        return total.rounded(fraction > 0.6 ? .up : .down)
    }

    public var roundOff: Double { ((net - total) * 100).rounded() / 100 }
}

public struct CartLine: Sendable, Equatable, Identifiable {
    public var itemId: String
    public var name: String
    public var unit: String?
    public var rate: Double
    public var gstRate: Double
    public var quantity: Double
    public var discount: Double

    public var id: String { itemId }
    public var taxable: Double { quantity * rate * (1 - discount / 100) }
    public var gst: Double { taxable * gstRate / 100 }

    public init(itemId: String, name: String, unit: String?, rate: Double, gstRate: Double, quantity: Double = 1, discount: Double = 0) {
        self.itemId = itemId
        self.name = name
        self.unit = unit
        self.rate = rate
        self.gstRate = gstRate
        self.quantity = quantity
        self.discount = discount
    }
}

public struct Cart: Sendable, Equatable {
    /// Id of the bill to be. The server saves an id once, so sending the same cart again cannot
    /// make a second bill.
    public private(set) var id = Cart.newId()
    public private(set) var lines: [CartLine] = []
    public var customer: Party?
    public var isInterState = false
    public var notes = ""

    public init() {}

    static func newId() -> String { UUID().uuidString.lowercased() }

    public func quantity(of itemId: String) -> Double { lines.first { $0.itemId == itemId }?.quantity ?? 0 }

    public mutating func add(_ line: CartLine) {
        if let index = lines.firstIndex(where: { $0.itemId == line.itemId }) {
            lines[index].quantity += line.quantity
        } else {
            lines.append(line)
        }
    }

    public mutating func setQuantity(_ quantity: Double, of itemId: String) {
        guard quantity > 0, quantity.isFinite else { return }
        change(itemId) { $0.quantity = quantity }
    }

    public mutating func setDiscount(_ discount: Double, of itemId: String) {
        guard discount.isFinite else { return }
        change(itemId) { $0.discount = min(max(discount, 0), 100) }
    }

    public mutating func remove(_ itemId: String) { lines.removeAll { $0.itemId == itemId } }

    private mutating func change(_ itemId: String, _ edit: (inout CartLine) -> Void) {
        if let index = lines.firstIndex(where: { $0.itemId == itemId }) { edit(&lines[index]) }
    }

    public var totals: Totals {
        lines.reduce(into: Totals()) { sum, line in
            sum.taxable += line.taxable
            sum.discount += line.quantity * line.rate - line.taxable
            if isInterState {
                sum.igst += line.gst
            } else {
                sum.cgst += line.gst / 2
                sum.sgst += line.gst / 2
            }
        }
    }
}

/// How a bill is paid.
public enum Settlement: Sendable, Equatable {
    case cash(tendered: Double)
    case upi(reference: String)
    case card(reference: String)
    case split([Payment])
    /// The whole amount goes to the customer's ledger.
    case credit

    public func isComplete(net: Double, customer: Party?) -> Bool {
        switch self {
        case .cash(let tendered): tendered >= net
        case .upi, .card: true
        case .split(let payments):
            abs(payments.reduce(0) { $0 + $1.amount } - net) < 0.01
                && payments.allSatisfy { $0.amount >= 0 && ($0.mode != .lend || customer != nil) }
        case .credit: customer != nil
        }
    }

    func apply(to request: inout SaleRequest, net: Double) {
        switch self {
        case .cash(let tendered): pay([Payment(.cash, net)], tendered, tendered - net)
        case .upi(let reference): pay([Payment(.upi, net, reference: reference)], net, 0)
        case .card(let reference): pay([Payment(.card, net, reference: reference)], net, 0)
        case .split(let rows):
            let payments = rows.filter { $0.amount > 0 }
            pay(payments, payments.filter { $0.mode == .cash }.reduce(0) { $0 + $1.amount }, 0)
        case .credit: request.postPayment = true
        }

        func pay(_ payments: [Payment], _ tendered: Double, _ change: Double) {
            request.payments = payments
            request.amountTendered = tendered
            request.changeAmount = change
        }
    }

    /// What the customer still owes after the sale.
    func due(net: Double) -> Double {
        switch self {
        case .cash, .upi, .card: 0
        case .split(let payments): max(0, net - payments.filter { $0.mode != .lend }.reduce(0) { $0 + $1.amount })
        case .credit: net
        }
    }
}
