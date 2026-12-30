import ERPCore
import SwiftUI

struct PurchasesView: View {
    @Environment(Engine.self) private var engine
    @State private var text = ""
    @State private var shown: PurchaseInvoice?

    var body: some View {
        if engine.purchaseForm?.kind == .invoice {
            PurchaseEditor()
        } else {
            let unsent = Dictionary(engine.waiting.map { ($0.id, $0.error) }, uniquingKeysWith: { first, _ in first })
            let found = engine.purchases.filter { $0.invoiceNumber.has(text) || $0.vendorInvoiceNumber?.has(text) == true || $0.party?.name.has(text) == true }
            Table(found) {
                TableColumn(tr("Number")) { Text($0.invoiceNumber).monospacedDigit() }
                TableColumn(tr("Vendor invoice no.")) { Text($0.vendorInvoiceNumber ?? "") }
                TableColumn(tr("Vendor")) { Text($0.party?.name ?? "") }
                TableColumn(tr("Date")) { Text($0.date.map(Dates.day) ?? "") }
                TableColumn(tr("Total")) { Text(rupees($0.grandTotal)).monospacedDigit() }
                TableColumn(tr("Balance Due")) { Text($0.status == "cancelled" ? "" : rupees($0.balanceDue)).monospacedDigit().foregroundStyle($0.balanceDue > 0 ? .orange : .secondary) }
                TableColumn(tr("Status")) { StatusText(status: $0.status, unsent: unsent[$0.id]) }
                TableColumn("") { invoice in Button(tr("View"), systemImage: "eye") { shown = invoice }.labelStyle(.iconOnly).buttonStyle(.borderless) }.width(30)
            }
            .overlay { if found.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "shippingbox") } }
            .searchable(text: $text, prompt: tr("Search number or vendor"))
            .navigationTitle(tr("Purchase Invoices"))
            .toolbar { NewPurchaseButton(kind: .invoice) }
            .sheet(item: $shown) { PurchaseDetail(invoice: $0) }
        }
    }
}

struct OrdersView: View {
    @Environment(Engine.self) private var engine
    @State private var text = ""
    @State private var shown: PurchaseOrder?

    var body: some View {
        if engine.purchaseForm?.kind == .order {
            PurchaseEditor()
        } else {
            let found = engine.orders.filter { $0.poNumber.has(text) || $0.party?.name.has(text) == true }
            Table(found) {
                TableColumn(tr("Number")) { Text($0.poNumber).monospacedDigit() }
                TableColumn(tr("Vendor")) { Text($0.party?.name ?? "") }
                TableColumn(tr("Date")) { Text($0.date.map(Dates.day) ?? "") }
                TableColumn(tr("Expected delivery")) { Text(Dates.day(ymd: $0.expectedDeliveryDate)) }
                TableColumn(tr("Total")) { Text(rupees($0.grandTotal)).monospacedDigit() }
                TableColumn(tr("Status")) { StatusText(status: $0.status) }
                TableColumn("") { order in Button(tr("View"), systemImage: "eye") { shown = order }.labelStyle(.iconOnly).buttonStyle(.borderless) }.width(30)
            }
            .overlay { if found.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "list.clipboard") } }
            .searchable(text: $text, prompt: tr("Search number or vendor"))
            .navigationTitle(tr("Purchase Orders"))
            .toolbar { NewPurchaseButton(kind: .order) }
            .sheet(item: $shown) { OrderDetail(orderId: $0.id) }
        }
    }
}

struct NewPurchaseButton: View {
    @Environment(Engine.self) private var engine
    let kind: PurchaseForm.Kind
    @State private var isAsking = false

    var body: some View {
        Button(kind == .invoice ? tr("New purchase invoice") : tr("New purchase order"), systemImage: "plus") {
            // The other kind may still be open on its own page
            if engine.purchaseForm?.isEmpty == false { isAsking = true } else { engine.newPurchase(kind) }
        }
        .labelStyle(.titleAndIcon)
        .disabled(!engine.can("purchase.create"))
        .confirmationDialog(tr("Discard what you entered?"), isPresented: $isAsking) {
            Button(tr("Discard"), role: .destructive) { engine.newPurchase(kind) }
            Button(tr("Keep"), role: .cancel) {}
        }
    }
}

struct StatusText: View {
    let status: String?
    /// The error of a waiting document; nil inside when it was not refused.
    var unsent: String??

    var body: some View {
        switch unsent {
        case .some(.some): Text(tr("Refused by the server")).foregroundStyle(.red)
        case .some(.none): Text(tr("Waiting to be sent")).foregroundStyle(.orange)
        case .none:
            switch status {
            case "draft": Text(tr("Draft")).foregroundStyle(.secondary)
            case "confirmed": Text(tr("Confirmed"))
            case "partially_received": Text(tr("Partially received")).foregroundStyle(.orange)
            case "received": Text(tr("Received")).foregroundStyle(.green)
            case "cancelled": Text(tr("Cancelled")).foregroundStyle(.red)
            default: Text(status ?? "")
            }
        }
    }
}

// MARK: Entering

struct PurchaseEditor: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var isChoosingVendor = false
    @State private var newBatchLine: PurchaseForm.Line?
    @State private var isDiscarding = false
    @State private var isBusy = false

    var body: some View {
        if let form = engine.purchaseForm {
            let isInvoice = form.kind == .invoice
            VStack(spacing: 0) {
                ScrollView {
                    VStack(alignment: .leading, spacing: 18) {
                        head(form, isInvoice)
                        Divider()
                        ForEach(Array(form.lines.enumerated()), id: \.element.id) { index, line in
                            PurchaseLineEditor(number: index + 1, line: binding(line), isInvoice: isInvoice) { newBatchLine = line }
                            Divider()
                        }
                        Button(tr("Add line"), systemImage: "plus") { engine.addPurchaseLine() }
                    }
                    .padding(20)
                }
                Divider()
                foot(form, isInvoice)
            }
            .disabled(isBusy)
            .navigationTitle(isInvoice ? tr("New purchase invoice") : tr("New purchase order"))
            .sheet(item: $newBatchLine) { line in
                BatchSheet(saved: { batch in change(line.id) { $0.batchId = batch } }, itemId: line.itemId)
            }
            .confirmationDialog(tr("Discard what you entered?"), isPresented: $isDiscarding) {
                Button(tr("Discard"), role: .destructive) { engine.purchaseForm = nil }
                Button(tr("Keep"), role: .cancel) {}
            }
        }
    }

    private func head(_ form: PurchaseForm, _ isInvoice: Bool) -> some View {
        Grid(alignment: .leading, horizontalSpacing: 24, verticalSpacing: 12) {
            GridRow {
                LabeledContent(tr("Vendor")) {
                    Button { isChoosingVendor = true } label: { Text(form.vendor?.name ?? tr("Choose a vendor")).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading) }
                        .popover(isPresented: $isChoosingVendor, arrowEdge: .bottom) { PartyPicker(isVendor: true) { engine.choose(vendor: $0); isChoosingVendor = false } }
                }
                DayField(label: isInvoice ? tr("Invoice date") : tr("Order date"), date: field(\.date))
            }
            GridRow {
                if isInvoice { TextField(tr("Vendor invoice no."), text: field(\.vendorNumber)) } else { TextField(tr("Notes"), text: field(\.notes)) }
                OptionalDayField(label: isInvoice ? tr("Due date") : tr("Expected delivery"), date: field(\.otherDate))
            }
            if isInvoice {
                GridRow {
                    TextField(tr("Notes"), text: field(\.notes))
                    Toggle(tr("Inter-state"), isOn: field(\.isInterState))
                }
            }
        }
        .formStyle(.columns)
    }

    private func foot(_ form: PurchaseForm, _ isInvoice: Bool) -> some View {
        let totals = form.totals
        return HStack(spacing: 20) {
            Amount(label: tr("Taxable"), value: totals.taxable)
            if isInvoice, form.isInterState { Amount(label: tr("IGST"), value: totals.igst) }
            else {
                Amount(label: tr("CGST"), value: totals.cgst)
                Amount(label: tr("SGST"), value: totals.sgst)
            }
            Amount(label: tr("Total"), value: totals.total, isStrong: true)
            Spacer()
            if !isInvoice { ConnectionNote() }
            Button(tr("Cancel"), role: .cancel) { if form.isEmpty { engine.purchaseForm = nil } else { isDiscarding = true } }
            Button(isBusy ? tr("Saving…") : tr("Save"), action: save).buttonStyle(.borderedProminent).keyboardShortcut("s").disabled(!isInvoice && !engine.isOnline)
        }
        .padding(16)
    }

    private func save() {
        isBusy = true
        Task {
            do { ui.say(try await engine.savePurchase() == .sent ? tr("Saved") : tr("Saved offline. It is sent when the server can be reached.")) }
            catch { ui.show(error) }
            isBusy = false
        }
    }

    private func field<T>(_ path: WritableKeyPath<PurchaseForm, T>) -> Binding<T> {
        // The form is gone for a moment while the page closes
        Binding(get: { (engine.purchaseForm ?? PurchaseForm(.invoice))[keyPath: path] }, set: { engine.purchaseForm?[keyPath: path] = $0 })
    }

    private func binding(_ line: PurchaseForm.Line) -> Binding<PurchaseForm.Line> {
        Binding(get: { engine.purchaseForm?.lines.first { $0.id == line.id } ?? line }, set: { new in change(line.id) { $0 = new } })
    }

    private func change(_ id: UUID, _ edit: (inout PurchaseForm.Line) -> Void) {
        guard let index = engine.purchaseForm?.lines.firstIndex(where: { $0.id == id }) else { return }
        edit(&engine.purchaseForm!.lines[index])
    }
}

struct Amount: View {
    let label: String
    let value: Double
    var isStrong = false

    var body: some View {
        VStack(alignment: .leading) {
            Text(label).font(.caption).foregroundStyle(.secondary)
            Text(rupees(value)).monospacedDigit().fontWeight(isStrong ? .bold : .regular).lineLimit(1)
        }
        .accessibilityElement(children: .combine)
    }
}

struct PurchaseLineEditor: View {
    @Environment(Engine.self) private var engine
    let number: Int
    @Binding var line: PurchaseForm.Line
    let isInvoice: Bool
    let newBatch: () -> Void

    var body: some View {
        let item = line.itemId.flatMap(engine.item)
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Text(verbatim: "\(number)").monospacedDigit().foregroundStyle(.secondary).frame(width: 22, alignment: .trailing)
                ItemField(itemId: line.itemId) { engine.choose(item: $0, line: line.id) }
                if isInvoice {
                    GodownPicker(label: tr("Godown"), godownId: $line.godownId).labelsHidden().frame(width: 190)
                    if let item, item.isBatchTracked == true {
                        BatchPicker(itemId: item.id, batchId: $line.batchId).labelsHidden().frame(width: 190)
                        Button(tr("New batch"), systemImage: "plus", action: newBatch).labelStyle(.iconOnly).help(tr("New batch")).disabled(!engine.can("inventory.create"))
                    }
                }
                Button(tr("Delete"), systemImage: "trash", role: .destructive) { engine.purchaseForm?.lines.removeAll { $0.id == line.id } }.labelStyle(.iconOnly).buttonStyle(.borderless)
            }
            HStack(alignment: .bottom, spacing: 12) {
                small(tr("Quantity"), $line.quantity)
                VStack(alignment: .leading, spacing: 3) {
                    Text(tr("Unit")).font(.caption).foregroundStyle(.secondary)
                    if isInvoice {
                        Picker(tr("Unit"), selection: Binding(get: { line.unit }, set: { unit in
                            line.unit = unit
                            line.factor = engine.units(of: line.itemId).first { $0.unit == unit }?.factor ?? 1
                        })) {
                            ForEach(engine.units(of: line.itemId), id: \.unit) { unit, factor in Text(verbatim: factor == 1 ? unit : "\(unit) (\(Input.text(factor)))").tag(unit) }
                        }
                        .labelsHidden().frame(width: 130, alignment: .leading)
                    } else {
                        Text(line.unit).frame(width: 60, height: 22, alignment: .leading)
                    }
                }
                small(item?.unit.map { tr("Rate per {unit}", ["unit": $0]) } ?? tr("Rate"), $line.rate, width: 110)
                small(tr("Discount %"), $line.discount)
                small(tr("GST %"), $line.gst)
                Spacer()
                var alone = PurchaseForm(.order)
                let _ = alone.lines = [line]
                Amount(label: tr("Total"), value: alone.totals.total, isStrong: true)
            }
            .padding(.leading, 34)
        }
    }

    private func small(_ label: String, _ text: Binding<String>, width: CGFloat = 84) -> some View {
        VStack(alignment: .leading, spacing: 3) {
            Text(label).font(.caption).foregroundStyle(.secondary).lineLimit(1)
            TextField(label, text: text).labelsHidden().textFieldStyle(.roundedBorder).multilineTextAlignment(.trailing).frame(width: width)
        }
    }
}

// MARK: Looking

struct PurchaseDetail: View {
    @Environment(Engine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    @State var invoice: PurchaseInvoice
    @State private var entering: Editing<PaymentForm>?
    @State private var isCancelling = false
    @State private var isBusy = false
    @State private var problem: String?

    var body: some View {
        let isWaiting = engine.waiting.contains { $0.id == invoice.id }
        // A payment changes it while this is open
        let current = engine.purchases.first { $0.id == invoice.id } ?? invoice
        VStack(alignment: .leading, spacing: 14) {
            DetailHead(number: invoice.invoiceNumber, party: invoice.party?.name, date: invoice.date, notes: invoice.notes) {
                StatusText(status: invoice.status, unsent: engine.waiting.first { $0.id == invoice.id }.map(\.error))
            }
            if let number = invoice.vendorInvoiceNumber { Text(verbatim: "\(tr("Vendor invoice no.")): \(number)") }
            if invoice.dueDate != nil { Text(verbatim: "\(tr("Due date")): \(Dates.day(ymd: invoice.dueDate))") }
            Table(invoice.lines ?? []) {
                TableColumn(tr("Item")) { Text(engine.item($0.itemId)?.name ?? $0.itemId) }
                TableColumn(tr("Batch")) { Text(engine.batch($0.batchId)?.batchNumber ?? "") }.width(80)
                TableColumn(tr("Godown")) { Text(engine.godownName($0.godownId) ?? "") }.width(100)
                TableColumn(tr("Quantity")) { Text(verbatim: "\(Input.text($0.quantity)) \($0.unit ?? engine.item($0.itemId)?.unit ?? "")") }.width(80)
                TableColumn(tr("Rate")) { Text(rupees($0.rate)).monospacedDigit() }.width(80)
                TableColumn(tr("Discount %")) { Text(Input.text($0.discountPercent)) }.width(70)
                TableColumn(tr("GST %")) { Text(Input.text($0.gstRate)) }.width(50)
                TableColumn(tr("Total")) { Text(rupees($0.lineTotal)).monospacedDigit() }.width(95)
            }
            HStack(spacing: 20) {
                Amount(label: tr("Taxable"), value: invoice.taxableAmount)
                if invoice.igstTotal > 0 { Amount(label: tr("IGST"), value: invoice.igstTotal) }
                else {
                    Amount(label: tr("CGST"), value: invoice.cgstTotal)
                    Amount(label: tr("SGST"), value: invoice.sgstTotal)
                }
                Amount(label: tr("Total"), value: invoice.grandTotal, isStrong: true)
                if invoice.status != "cancelled" { Amount(label: tr("Balance Due"), value: current.balanceDue) }
            }
            if let problem { Text(problem).foregroundStyle(.red) }
            HStack {
                if invoice.status == "confirmed", !isWaiting, engine.can("purchase.edit") {
                    Button(tr("Cancel invoice"), role: .destructive) { isCancelling = true }.needsConnection(engine)
                    ConnectionNote()
                }
                Spacer()
                PayInvoiceButton(engine: engine, invoiceId: invoice.id, number: invoice.invoiceNumber, date: invoice.date, balance: invoice.status == "cancelled" ? 0 : current.balanceDue, party: invoice.party, isReceipt: false, entering: $entering)
                Button(tr("Close")) { dismiss() }.keyboardShortcut(.cancelAction)
            }
            .disabled(isBusy)
        }
        .padding(20)
        .frame(width: 860, height: 560)
        .sheet(item: $entering) { PartyPaymentSheet(form: $0.value) }
        .countsAsSheet()
        .task { invoice = await engine.complete(invoice) }
        .confirmationDialog(tr("Cancel invoice {number}? Its stock is taken out again and its accounting entry is removed.", ["number": invoice.invoiceNumber]), isPresented: $isCancelling) {
            Button(tr("Cancel invoice"), role: .destructive, action: cancel)
            Button(tr("Keep"), role: .cancel) {}
        }
    }

    private func cancel() {
        isBusy = true
        Task {
            do {
                try await engine.cancel(invoice)
                dismiss()
            } catch { problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.") }
            isBusy = false
        }
    }
}

struct DetailHead<Status: View>: View {
    let number: String
    let party: String?
    let date: Date?
    let notes: String?
    @ViewBuilder var status: Status

    var body: some View {
        HStack(alignment: .firstTextBaseline) {
            Text(number).font(.title3.bold())
            status
            Spacer()
            Text(date.map(Dates.day) ?? "").foregroundStyle(.secondary)
        }
        if let party { Text(party).font(.headline) }
        if let notes, !notes.isEmpty { Text(notes).foregroundStyle(.secondary) }
    }
}

struct OrderDetail: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @Environment(\.dismiss) private var dismiss
    let orderId: String
    @State private var lines: [PurchaseOrderLine] = []
    @State private var isCancelling = false
    @State private var isReceiving = false
    @State private var isBusy = false
    @State private var problem: String?

    var body: some View {
        if let order = engine.orders.first(where: { $0.id == orderId }) {
            VStack(alignment: .leading, spacing: 14) {
                DetailHead(number: order.poNumber, party: order.party?.name, date: order.date, notes: order.notes) { StatusText(status: order.status) }
                if order.expectedDeliveryDate != nil { Text(verbatim: "\(tr("Expected delivery")): \(Dates.day(ymd: order.expectedDeliveryDate))") }
                Table(lines) {
                    TableColumn(tr("Item")) { Text(engine.item($0.itemId)?.name ?? $0.itemId) }
                    TableColumn(tr("Unit")) { Text(engine.item($0.itemId)?.unit ?? "") }.width(60)
                    TableColumn(tr("Ordered")) { Text(Input.text($0.quantity)) }.width(80)
                    TableColumn(tr("Received")) { Text(Input.text($0.receivedQuantity)) }.width(80)
                    TableColumn(tr("Rate")) { Text(rupees($0.rate)).monospacedDigit() }.width(90)
                    TableColumn(tr("GST %")) { Text(Input.text($0.gstRate)) }.width(50)
                    TableColumn(tr("Total")) { Text(rupees($0.lineTotal)).monospacedDigit() }.width(100)
                }
                HStack(spacing: 20) {
                    Amount(label: tr("Taxable"), value: order.totalAmount)
                    Amount(label: tr("CGST"), value: order.gstAmount / 2)
                    Amount(label: tr("SGST"), value: order.gstAmount / 2)
                    Amount(label: tr("Total"), value: order.grandTotal, isStrong: true)
                }
                if let problem { Text(problem).foregroundStyle(.red) }
                HStack {
                    if engine.can("purchase.edit"), order.canCancel {
                        Button(tr("Cancel order"), role: .destructive) { isCancelling = true }.needsConnection(engine)
                        if order.status == "draft" { Button(tr("Confirm order")) { set("confirmed", order) }.needsConnection(engine) }
                        if order.canReceive { Button(tr("Receive items")) { isReceiving = true }.needsConnection(engine) }
                        ConnectionNote()
                    }
                    Spacer()
                    Button(tr("Close")) { dismiss() }.keyboardShortcut(.cancelAction)
                }
                .disabled(isBusy)
            }
            .padding(20)
            .frame(width: 780, height: 520)
            .countsAsSheet()
            .task(id: engine.lastSync) { lines = await engine.lines(of: order) }
            .sheet(isPresented: $isReceiving) { ReceiveSheet(order: order, lines: lines) }
            .confirmationDialog(tr("Cancel order {number}?", ["number": order.poNumber]), isPresented: $isCancelling) {
                Button(tr("Cancel order"), role: .destructive) { set("cancelled", order) }
                Button(tr("Keep"), role: .cancel) {}
            }
        }
    }

    private func set(_ status: String, _ order: PurchaseOrder) {
        isBusy = true
        problem = nil
        Task {
            do { try await engine.setStatus(status, of: order) }
            catch { problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.") }
            isBusy = false
        }
    }
}

struct ReceiveSheet: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    let order: PurchaseOrder
    let lines: [PurchaseOrderLine]
    @State private var date = Date()
    @State private var notes = ""
    @State private var quantities: [String: String] = [:]

    var body: some View {
        FormSheet(title: "\(tr("Receive items")) · \(order.poNumber)", action: tr("Receive")) {
            try await engine.receive(order, lines: lines, quantities: quantities, on: date, notes: notes)
            ui.say(tr("Items received. The purchase invoice has been made."))
        } fields: {
            DayField(label: tr("Receipt date"), date: $date)
            TextField(tr("Notes"), text: $notes)
            Section(tr("Quantity")) {
                ForEach(lines.filter { $0.pending > 0 }) { line in
                    TextField(text: Binding(get: { quantities[line.id] ?? "" }, set: { quantities[line.id] = $0 })) {
                        Text(engine.item(line.itemId)?.name ?? line.itemId)
                        Text(verbatim: "\(tr("Pending")): \(Input.text(line.pending))")
                    }
                }
            }
        }
        .onAppear { quantities = Dictionary(uniqueKeysWithValues: lines.map { ($0.id, Input.text($0.pending)) }) }
    }
}
