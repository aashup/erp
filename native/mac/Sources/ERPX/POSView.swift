import ERPCore
import SwiftUI

struct POSView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var sale: FinishedSale?

    var body: some View {
        @Bindable var ui = ui
        if engine.can("pos.view") {
            HSplitView {
                ItemsPane().frame(minWidth: 380, maxWidth: .infinity, maxHeight: .infinity)
                CartPane().frame(minWidth: 330, idealWidth: 380, maxWidth: 480, maxHeight: .infinity)
            }
            .navigationTitle(tr("POS"))
            .toolbar {
                Button(tr("Held Bills"), systemImage: "pause.circle") { ui.isShowingHeld = true }.labelStyle(.titleAndIcon)
            }
            .sheet(isPresented: $ui.isPaying) { PaymentSheet { sale = $0 } }
            .sheet(isPresented: $ui.isShowingHeld) { HeldSheet() }
            .sheet(item: $sale, onDismiss: { ui.search() }) { SaleSheet(sale: $0) }
        } else {
            ContentUnavailableView(tr("You don't have permission to use POS."), systemImage: "lock")
        }
    }
}

struct ItemsPane: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var text = ""
    @State private var group: String?
    @State private var tooMany: Item?
    @FocusState private var isSearching: Bool

    var body: some View {
        let found = engine.findItems(text, group: group)
        VStack(spacing: 0) {
            HStack {
                Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
                TextField(tr("Search item or scan barcode"), text: $text).textFieldStyle(.plain).font(.title3).focused($isSearching).onSubmit(scan)
                if !text.isEmpty {
                    Button(tr("Clear"), systemImage: "xmark.circle.fill") { text = "" }.labelStyle(.iconOnly).buttonStyle(.plain).foregroundStyle(.secondary)
                }
            }
            .padding(10)
            .background(.quaternary.opacity(0.5), in: .rect(cornerRadius: 8))
            .padding(12)

            if engine.groups.count > 1 {
                ScrollView(.horizontal, showsIndicators: false) {
                    HStack {
                        chip(tr("All"), nil)
                        ForEach(engine.groups) { chip($0.name, $0.id) }
                    }
                    .padding(.horizontal, 12).padding(.bottom, 8)
                }
            }

            if !found.isEmpty {
                ScrollView {
                    LazyVGrid(columns: [GridItem(.adaptive(minimum: 170), spacing: 10)], spacing: 10) {
                        ForEach(found) { item in
                            Button { add(item) } label: { ItemCard(item: item, stock: engine.stock[item.id] ?? 0) }.buttonStyle(.plain)
                        }
                    }
                    .padding(12)
                }
            } else if engine.items.isEmpty && engine.isSyncing {
                ProgressView(tr("Downloading your data…")).frame(maxHeight: .infinity)
            } else {
                ContentUnavailableView(tr("No items found"), systemImage: "shippingbox").frame(maxHeight: .infinity)
            }
        }
        .onAppear { isSearching = true }
        .onChange(of: ui.searchRequests) { isSearching = true }
        .confirmationDialog(tr("Not enough stock"), isPresented: Binding(get: { tooMany != nil }, set: { if !$0 { tooMany = nil } }), presenting: tooMany) { item in
            Button(tr("Continue")) { engine.addToCart(item) }
            Button(tr("Cancel"), role: .cancel) {}
        } message: { item in
            Text(tr("{name}: {available} in stock, {requested} asked for. Continue?", [
                "name": item.name, "available": (engine.stock[item.id] ?? 0).formatted(), "requested": (engine.cart.quantity(of: item.id) + 1).formatted(),
            ]))
        }
    }

    private func chip(_ name: String, _ id: String?) -> some View {
        Toggle(name, isOn: Binding(get: { group == id }, set: { _ in group = id })).toggleStyle(.button)
    }

    private func scan() {
        guard !text.trimmingCharacters(in: .whitespaces).isEmpty else { return }
        if let item = engine.scan(text, group: group) {
            text = ""
            add(item)
        } else {
            NSSound.beep()
            ui.say(tr("No items found"))
        }
        isSearching = true
    }

    private func add(_ item: Item) {
        if engine.exceedsStock(engine.cart.quantity(of: item.id) + 1, of: item.id) {
            tooMany = item
        } else {
            engine.addToCart(item)
            NSSound(named: "Tink")?.play()
        }
        isSearching = true
    }
}

struct ItemCard: View {
    @Environment(Look.self) private var look
    let item: Item
    let stock: Double

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(item.name).fontWeight(.semibold).lineLimit(2)
            if let sku = item.sku { Text(sku).font(.caption.monospaced()).foregroundStyle(.secondary).lineLimit(1) }
            Spacer(minLength: 4)
            HStack {
                Text(rupees(item.sellingPrice)).fontWeight(.bold).foregroundStyle(look.accent.text)
                Spacer()
                Text(stock > 0 ? "\(stock.formatted()) \(item.unit ?? "")" : tr("Out of stock"))
                    .font(.caption.weight(.medium)).foregroundStyle(stock > 0 ? .green : .red).lineLimit(1)
            }
        }
        .padding(10)
        .frame(maxWidth: .infinity, minHeight: 88, alignment: .topLeading)
        .background(.background.secondary, in: .rect(cornerRadius: 10))
        .overlay { RoundedRectangle(cornerRadius: 10).strokeBorder(.separator) }
        .contentShape(.rect)
    }
}

struct CartPane: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var isClearing = false

    var body: some View {
        @Bindable var engine = engine
        let totals = engine.cart.totals
        VStack(spacing: 0) {
            CustomerBar().padding(12)
            Divider()
            if engine.cart.lines.isEmpty {
                ContentUnavailableView(tr("Cart is empty"), systemImage: "cart", description: Text(tr("Search or click a product to add"))).frame(maxHeight: .infinity)
            } else {
                List(engine.cart.lines) { CartRow(line: $0) }.listStyle(.inset)
            }
            Divider()
            VStack(spacing: 6) {
                TextField(tr("Notes"), text: $engine.cart.notes)
                Toggle(tr("Inter-state"), isOn: $engine.cart.isInterState).frame(maxWidth: .infinity, alignment: .leading)
                row(tr("Subtotal"), totals.taxable)
                if totals.discount > 0 { row(tr("Discount"), totals.discount) }
                if engine.cart.isInterState {
                    row(tr("IGST"), totals.igst)
                } else {
                    row(tr("CGST"), totals.cgst)
                    row(tr("SGST"), totals.sgst)
                }
                row(tr("Round Off"), totals.roundOff)
                HStack {
                    Text(tr("Net Payable")).font(.headline)
                    Spacer()
                    Text(rupees(totals.net)).font(.title2.bold().monospacedDigit())
                }
                HStack {
                    Button(tr("Clear"), role: .destructive) { isClearing = true }
                    Button(tr("Hold Bill")) { holdBill(engine, ui) }
                    Button { ui.isPaying = true } label: { Text(tr("Payment")).frame(maxWidth: .infinity) }.buttonStyle(.borderedProminent)
                }
                .controlSize(.large)
                .disabled(engine.cart.lines.isEmpty)
            }
            .padding(12)
        }
        .confirmationDialog(tr("Clear the cart?"), isPresented: $isClearing) {
            Button(tr("Clear"), role: .destructive) { engine.cart = Cart() }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }

    private func row(_ name: String, _ amount: Double) -> some View {
        HStack { Text(name); Spacer(); Text(rupees(amount)).monospacedDigit() }.foregroundStyle(.secondary)
    }
}

struct CartRow: View {
    @Environment(Engine.self) private var engine
    let line: CartLine

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                Text(line.name).fontWeight(.medium).lineLimit(2)
                Spacer()
                Text(rupees(line.taxable)).monospacedDigit()
                Button(tr("Delete"), systemImage: "trash") { engine.cart.remove(line.itemId) }.labelStyle(.iconOnly).buttonStyle(.borderless).foregroundStyle(.red)
            }
            HStack(spacing: 6) {
                NumberField(label: tr("Quantity"), value: line.quantity) { engine.cart.setQuantity($0, of: line.itemId) }
                Text(verbatim: "× \(rupees(line.rate))").foregroundStyle(.secondary).lineLimit(1)
                Spacer()
                Text(tr("Discount %")).foregroundStyle(.secondary).lineLimit(1)
                NumberField(label: tr("Discount %"), value: line.discount) { engine.cart.setDiscount($0, of: line.itemId) }
            }
            .font(.callout)
            HStack {
                Text(tr("GST {rate}%", ["rate": line.gstRate.formatted()])).foregroundStyle(.secondary)
                if engine.exceedsStock(line.quantity, of: line.itemId) {
                    Label(tr("Only {count} in stock", ["count": (engine.stock[line.itemId] ?? 0).formatted()]), systemImage: "exclamationmark.triangle").foregroundStyle(.orange)
                }
            }
            .font(.caption)
        }
        .padding(.vertical, 4)
    }
}

/// A number that counts while it is typed: a click on Payment does not end editing on a Mac, so
/// waiting for that would bill the old quantity.
struct NumberField: View {
    let label: String
    let value: Double
    let change: (Double) -> Void
    @State private var text = ""
    @FocusState private var isFocused: Bool

    var body: some View {
        TextField(label, text: $text)
            .labelsHidden()
            .textFieldStyle(.roundedBorder)
            .multilineTextAlignment(.trailing)
            .frame(width: 60)
            .focused($isFocused)
            .onAppear { text = plain(value) }
            .onChange(of: text) { if isFocused, let number = Double(text.replacing(",", with: ".")) { change(number) } }
            .onChange(of: value) { if Double(text) != value, !isFocused { text = plain(value) } }
            .onChange(of: isFocused) { text = plain(value) }
    }

    private func plain(_ number: Double) -> String { number.formatted(.number.grouping(.never).precision(.fractionLength(0...3)).locale(Locale(identifier: "en_IN"))) }
}

struct CustomerBar: View {
    @Environment(Engine.self) private var engine
    @State private var isChoosing = false

    var body: some View {
        HStack {
            Button { isChoosing = true } label: {
                Label(engine.cart.customer?.name ?? tr("Walk-in Customer"), systemImage: "person.crop.circle").lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
            }
            .controlSize(.large)
            .help(tr("Customer"))
            .popover(isPresented: $isChoosing, arrowEdge: .leading) { PartyPicker(isVendor: false) { engine.cart.customer = $0; isChoosing = false } }
            if engine.cart.customer != nil {
                Button(tr("Clear"), systemImage: "xmark") { engine.cart.customer = nil }.labelStyle(.iconOnly).controlSize(.large)
            }
        }
    }
}

struct PartyPicker: View {
    @Environment(Engine.self) private var engine
    let isVendor: Bool
    let choose: (Party) -> Void
    @State private var text = ""
    @State private var isAdding = false
    @State private var name = ""
    @State private var phone = ""
    @State private var gstin = ""
    @State private var problem: String?
    @State private var isBusy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            if isAdding {
                Text(isVendor ? tr("New vendor") : tr("New customer")).font(.headline)
                TextField(tr("Name"), text: $name)
                TextField(tr("Phone"), text: $phone)
                if isVendor { TextField(tr("GSTIN"), text: $gstin) }
                if let problem { Text(problem).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true) }
                HStack {
                    Button(tr("Cancel")) { isAdding = false }
                    Spacer()
                    Button(tr("Save"), action: add).keyboardShortcut(.defaultAction).disabled(isBusy || name.trimmingCharacters(in: .whitespaces).isEmpty)
                }
            } else {
                TextField(tr("Search name or phone"), text: $text)
                let found = engine.find(text, in: isVendor ? engine.vendors : engine.customers)
                if found.isEmpty {
                    Text(isVendor ? tr("No vendors found") : tr("No customers found")).foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 200)
                } else {
                    PickList(rows: found, name: \.name, detail: { $0.phone }, choose: choose)
                }
                Button(isVendor ? tr("New vendor") : tr("New customer"), systemImage: "person.badge.plus") { name = text; isAdding = true }
                    .disabled(!engine.can(isVendor ? "party.create" : "pos.create"))
            }
        }
        .padding(14)
        .frame(width: 300)
    }

    private func add() {
        isBusy = true
        Task {
            do { choose(isVendor ? try await engine.addVendor(name: name, phone: phone, gstin: gstin) : try await engine.addCustomer(name: name, phone: phone)) }
            catch { problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.") }
            isBusy = false
        }
    }
}
