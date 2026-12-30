import ERPCore
import PDFKit
import SwiftUI

/// What the customer gets, so always in English.
struct ReceiptView: View {
    let bill: Invoice
    let company: Company?
    let width: CGFloat

    var body: some View {
        VStack(spacing: 3) {
            Text(company?.name ?? "").font(.system(size: 11, weight: .bold)).multilineTextAlignment(.center)
            Text("TAX INVOICE")
            if let gstin = company?.gstin, !gstin.isEmpty { Text("GSTIN: \(gstin)") }
            if let phone = company?.phone, !phone.isEmpty { Text("Ph: \(phone)") }
            rule
            pair("No.", bill.invoiceNumber, bold: true)
            if let date = bill.date { pair("Date", Dates.day(date)) }
            if let customer = bill.customer {
                rule
                Text(customer.name).bold().frame(maxWidth: .infinity, alignment: .leading)
                if let gstin = customer.gstin, !gstin.isEmpty { pair("GSTIN", gstin) }
                if let phone = customer.phone, !phone.isEmpty { pair("Ph", phone) }
            }
            rule
            ForEach(Array((bill.lines ?? []).enumerated()), id: \.offset) { _, line in
                VStack(alignment: .leading, spacing: 1) {
                    Text(line.item?.name ?? "Item").bold()
                    pair("\(line.quantity.formatted(.number.locale(Locale(identifier: "en_IN")))) \(line.unit ?? "") x \(money(line.rate))\(line.discountPercent > 0 ? " -\(line.discountPercent.formatted())%" : "")", money(line.lineTotal))
                }
            }
            rule
            pair("Subtotal", money(bill.taxableAmount))
            if bill.cgstTotal > 0 { pair("CGST", money(bill.cgstTotal)) }
            if bill.sgstTotal > 0 { pair("SGST", money(bill.sgstTotal)) }
            if bill.igstTotal > 0 { pair("IGST", money(bill.igstTotal)) }
            if bill.roundOff != 0 { pair("Round Off", money(bill.roundOff)) }
            rule
            pair("NET PAYABLE", rupees(bill.grandTotal), bold: true).font(.system(size: 10))
            if bill.balanceDue > 0 { pair("Balance Due", rupees(bill.balanceDue), bold: true) }
            rule
            Text("Thank you for your business!")
        }
        .font(.system(size: 8))
        .foregroundStyle(.black)
        // Receipt printers leave about 5 mm on each side blank
        .padding(.horizontal, 14).padding(.vertical, 8)
        .frame(width: width)
        .background(.white)
        .environment(\.colorScheme, .light)
    }

    private var rule: some View { Rectangle().fill(.black).frame(height: 0.5).padding(.vertical, 2) }

    private func pair(_ name: String, _ value: String, bold: Bool = false) -> some View {
        HStack(alignment: .firstTextBaseline) { Text(name); Spacer(minLength: 4); Text(value).monospacedDigit().layoutPriority(1) }.fontWeight(bold ? .bold : .regular)
    }

    private func money(_ amount: Double) -> String { amount.formatted(.number.precision(.fractionLength(2)).locale(Locale(identifier: "en_IN"))) }
}

@MainActor
enum Printing {
    static func print(_ bill: Invoice, _ engine: Engine) {
        Task {
            let bill = await engine.complete(bill)
            guard let document = pdf(bill, engine.user?.company, millimetres: engine.receiptWidth), let page = document.page(at: 0) else { return NSSound.beep() }
            let info = NSPrintInfo()
            info.paperSize = page.bounds(for: .mediaBox).size
            info.topMargin = 0
            info.bottomMargin = 0
            info.leftMargin = 0
            info.rightMargin = 0
            guard let job = document.printOperation(for: info, scalingMode: .pageScaleNone, autoRotate: false) else { return NSSound.beep() }
            job.jobTitle = bill.invoiceNumber
            if let window = NSApp.keyWindow { job.runModal(for: window, delegate: nil, didRun: nil, contextInfo: nil) } else { job.run() }
        }
    }

    /// One page exactly as long as the receipt.
    static func pdf(_ bill: Invoice, _ company: Company?, millimetres: Int) -> PDFDocument? {
        let data = NSMutableData()
        ImageRenderer(content: ReceiptView(bill: bill, company: company, width: CGFloat(millimetres) / 25.4 * 72)).render { size, draw in
            var box = CGRect(origin: .zero, size: size)
            guard let consumer = CGDataConsumer(data: data), let context = CGContext(consumer: consumer, mediaBox: &box, nil) else { return }
            context.beginPDFPage(nil)
            draw(context)
            context.endPDFPage()
            context.closePDF()
        }
        return PDFDocument(data: data as Data)
    }
}
