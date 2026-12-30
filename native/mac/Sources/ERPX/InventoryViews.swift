import ERPCore
import SwiftUI

struct ItemsView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var text = ""
    @State private var editing: Editing<ItemForm>?

    var body: some View {
        let groups = Dictionary(engine.groups.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        let found = engine.allItems.filter { $0.name.has(text) || $0.sku?.has(text) == true || $0.hsnCode?.has(text) == true }
        Table(found) {
            TableColumn(tr("Name")) { item in
                HStack {
                    Text(item.name).foregroundStyle(item.isActive == false ? .secondary : .primary)
                    if item.isActive == false { Text(tr("Inactive")).font(.caption).foregroundStyle(.secondary) }
                }
            }
            .width(min: 180)
            TableColumn(tr("SKU")) { Text($0.sku ?? "") }
            TableColumn(tr("HSN code")) { Text($0.hsnCode ?? "") }.width(80)
            TableColumn(tr("Unit")) { Text($0.unit ?? "") }.width(60)
            TableColumn(tr("Category")) { Text($0.itemGroupId.flatMap { groups[$0] } ?? "") }
            TableColumn(tr("GST %")) { Text(Input.text($0.igst)) }.width(50)
            TableColumn(tr("Purchase price")) { Text(rupees($0.purchasePrice)).monospacedDigit() }
            TableColumn(tr("Selling price")) { Text(rupees($0.sellingPrice)).monospacedDigit() }
            TableColumn(tr("Stock")) { Text(Input.text(engine.itemStock[$0.id] ?? 0)).monospacedDigit().foregroundStyle(engine.level(of: $0).color) }.width(70)
            TableColumn("") { item in
                HStack {
                    Button(tr("Movements"), systemImage: "arrow.left.arrow.right") { ui.movementsOf = item; ui.page = .movements }.help(tr("Movements"))
                    Button(tr("Edit"), systemImage: "pencil") { editing = Editing(ItemForm(item, units: engine.alternateUnits[item.id] ?? [])) }
                        .help(tr("Edit")).disabled(!engine.can("inventory.edit"))
                }
                .labelStyle(.iconOnly).buttonStyle(.borderless)
            }
            .width(56)
        }
        .overlay { if found.isEmpty { ContentUnavailableView(tr("No items found"), systemImage: "cube.box") } }
        .searchable(text: $text, prompt: tr("Search name, SKU or HSN"))
        .navigationTitle(tr("Items"))
        .toolbar { NewButton(title: tr("New item")) { editing = Editing(ItemForm()) } }
        .sheet(item: $editing) { ItemSheet(form: $0.value) }
    }
}

/// Something in an edit sheet; the same one opened again starts afresh.
struct Editing<Value>: Identifiable {
    let id = UUID()
    let value: Value
    init(_ value: Value) { self.value = value }
}

/// For what can only be made with a connection.
struct NewButton: View {
    @Environment(Engine.self) private var engine
    let title: String
    let action: () -> Void

    var body: some View {
        Button(title, systemImage: "plus", action: action).labelStyle(.titleAndIcon).disabled(!engine.can("inventory.create"))
    }
}

struct ItemSheet: View {
    @Environment(Engine.self) private var engine
    @State var form: ItemForm

    var body: some View {
        FormSheet(title: form.id == nil ? tr("New item") : tr("Edit item")) { try await engine.saveItem(form) } fields: {
            Section {
                ConnectionNote()
                TextField(tr("Name"), text: $form.name)
                TextField(tr("SKU"), text: $form.sku)
                TextField(tr("HSN code"), text: $form.hsn)
                MeasurePicker(value: $form.unit)
                Picker(tr("Category"), selection: $form.groupId) {
                    Text(tr("None")).tag(String?.none)
                    ForEach(engine.groups.filter { $0.isActive != false || $0.id == form.groupId }) { Text($0.name).tag(String?.some($0.id)) }
                }
            }
            Section {
                TextField(tr("GST %"), text: $form.gst)
                TextField(tr("MRP"), text: $form.mrp)
                TextField(tr("Purchase price"), text: $form.purchasePrice)
                TextField(tr("Selling price"), text: $form.sellingPrice)
                TextField(tr("Reorder level"), text: $form.reorderLevel)
                Toggle(tr("Track batches and expiry"), isOn: $form.isBatchTracked)
                if form.id != nil { Toggle(tr("Active"), isOn: $form.isActive) }
            }
            Section(tr("Other units")) {
                ForEach($form.units) { $unit in
                    MeasurePicker(value: $unit.unit)
                    TextField(text: $unit.factor) {
                        Text(tr("{unit} contains", ["unit": unit.unit.isEmpty ? tr("Unit") : unit.unit]))
                        if !form.unit.isEmpty { Text(form.unit) }
                    }
                    TextField(tr("Selling price"), text: $unit.sellingPrice)
                    Toggle(tr("Default for purchase"), isOn: only(\.isDefaultPurchase, unit.id))
                    Toggle(tr("Default for sale"), isOn: only(\.isDefaultSale, unit.id))
                    Button(tr("Delete"), role: .destructive) { form.units.removeAll { $0.id == unit.id } }
                }
                Button(tr("Add unit"), systemImage: "plus") { form.units.append(ItemForm.Unit()) }
            }
        }
    }

    /// Turning one unit's default on turns the others' off.
    private func only(_ path: WritableKeyPath<ItemForm.Unit, Bool>, _ id: UUID) -> Binding<Bool> {
        Binding(get: { form.units.first { $0.id == id }?[keyPath: path] ?? false }, set: { isOn in
            for index in form.units.indices { form.units[index][keyPath: path] = isOn && form.units[index].id == id }
        })
    }
}

struct MeasurePicker: View {
    @Environment(Engine.self) private var engine
    @Binding var value: String

    var body: some View {
        Picker(tr("Unit"), selection: $value) {
            if value.isEmpty { Text(verbatim: "–").tag("") }
            // An item's present unit may have been turned off, or be written differently
            else if !engine.measures.contains(where: { $0.value == value }) { Text(value).tag(value) }
            ForEach(engine.measures) { Text($0.label).tag($0.value) }
        }
    }
}

extension StockRow.Level {
    var color: Color {
        switch self {
        case .out: .red
        case .low: .orange
        case .ok: .primary
        }
    }

    @MainActor var name: String {
        switch self {
        case .out: tr("Out of stock")
        case .low: tr("Low")
        case .ok: tr("OK")
        }
    }
}

struct StockView: View {
    @Environment(Engine.self) private var engine
    @State private var text = ""
    @State private var godownId: String?
    @State private var isShortOnly = false

    var body: some View {
        let found = engine.stockRows.filter {
            ($0.item.name.has(text) || $0.item.sku?.has(text) == true) && (godownId == nil || $0.id.godownId == godownId) && (!isShortOnly || $0.level != .ok)
        }
        Table(found) {
            TableColumn(tr("Item")) { Text($0.item.name) }.width(min: 180)
            TableColumn(tr("SKU")) { Text($0.item.sku ?? "") }
            TableColumn(tr("Godown")) { Text($0.godown ?? tr("No godown")) }
            TableColumn(tr("Stock")) { Text(Input.text($0.quantity)).monospacedDigit() }.width(90)
            TableColumn(tr("Unit")) { Text($0.item.unit ?? "") }.width(70)
            TableColumn(tr("Reorder level")) { Text(Input.text($0.item.reorderLevel)).monospacedDigit() }.width(100)
            TableColumn(tr("Status")) { Text($0.level.name).foregroundStyle($0.level.color) }.width(110)
        }
        .overlay { if found.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "cube.box") } }
        .safeAreaInset(edge: .top, spacing: 0) {
            FilterBar {
                Picker(tr("Godown"), selection: $godownId) {
                    Text(tr("All godowns")).tag(String?.none)
                    ForEach(engine.godowns) { Text($0.name).tag(String?.some($0.id)) }
                }
                .labelsHidden().frame(width: 220)
                Toggle(tr("Low or out of stock only"), isOn: $isShortOnly)
            }
        }
        .searchable(text: $text, prompt: tr("Search item"))
        .navigationTitle(tr("Stock"))
    }
}

struct FilterBar<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        VStack(spacing: 0) {
            HStack(spacing: 16) { content; Spacer() }.padding(.horizontal, 16).padding(.vertical, 8)
            Divider()
        }
        .background(.bar)
    }
}

struct BatchesView: View {
    enum Filter: CaseIterable { case all, soon, expired }

    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var text = ""
    @State private var filter = Filter.all
    @State private var editing: Editing<Batch?>?
    @State private var deleting: Batch?

    var body: some View {
        let found = engine.batches.filter { batch in
            let expiry = batch.expiry()
            return (filter == .all || filter == .soon && expiry == .soon || filter == .expired && expiry == .expired)
                && (batch.batchNumber.has(text) || engine.item(batch.itemId)?.name.has(text) == true)
        }
        Table(found) {
            TableColumn(tr("Item")) { Text(engine.item($0.itemId)?.name ?? "") }.width(min: 160)
            TableColumn(tr("Batch number")) { Text($0.batchNumber) }
            TableColumn(tr("Manufacturing date")) { Text(Dates.day(ymd: $0.manufacturingDate)) }
            TableColumn(tr("Expiry date")) { Text(Dates.day(ymd: $0.expiryDate)) }
            TableColumn(tr("Stock")) { Text(Input.text(engine.batchStock[$0.id] ?? 0)).monospacedDigit() }.width(70)
            TableColumn(tr("Purchase price")) { Text(rupees($0.purchasePrice)).monospacedDigit() }
            TableColumn(tr("Selling price")) { Text(rupees($0.sellingPrice)).monospacedDigit() }
            TableColumn(tr("Status")) { batch in
                switch batch.expiry() {
                case .expired: Text(tr("Expired")).foregroundStyle(.red)
                case .soon: Text(tr("Expiring soon")).foregroundStyle(.orange)
                case .ok: Text(tr("OK")).foregroundStyle(.green)
                case .none: Text(tr("No expiry")).foregroundStyle(.secondary)
                }
            }
            TableColumn("") { batch in
                HStack {
                    Button(tr("Edit"), systemImage: "pencil") { editing = Editing(batch) }.help(tr("Edit")).disabled(!engine.can("inventory.edit"))
                    Button(tr("Delete"), systemImage: "trash") { deleting = batch }
                        .disabled(!engine.can("inventory.delete") || !engine.isOnline || engine.waiting.contains { $0.id == batch.id })
                        .help(engine.isOnline ? tr("Delete") : tr("Needs a connection."))
                }
                .labelStyle(.iconOnly).buttonStyle(.borderless)
            }
            .width(56)
        }
        .overlay { if found.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "calendar") } }
        .safeAreaInset(edge: .top, spacing: 0) {
            FilterBar {
                Picker(tr("Status"), selection: $filter) {
                    Text(tr("All")).tag(Filter.all)
                    Text(tr("Expiring soon")).tag(Filter.soon)
                    Text(tr("Expired")).tag(Filter.expired)
                }
                .pickerStyle(.segmented).labelsHidden().fixedSize()
            }
        }
        .searchable(text: $text, prompt: tr("Search item or batch"))
        .navigationTitle(tr("Batches"))
        .toolbar { NewButton(title: tr("New batch")) { editing = Editing(nil) } }
        .sheet(item: $editing) { BatchSheet(batch: $0.value) }
        .confirmationDialog(tr("Delete batch {name}? This cannot be undone.", ["name": deleting?.batchNumber ?? ""]),
                            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { batch in
            Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.deleteBatch(batch) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }
}

struct StockEntryView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var entry = StockEntry()
    @State private var isBusy = false

    var body: some View {
        Form {
            Picker(tr("Type"), selection: $entry.kind) {
                Text(tr("Opening stock")).tag(StockEntry.Kind.opening)
                Text(tr("Adjustment")).tag(StockEntry.Kind.adjustment)
                Text(tr("Transfer")).tag(StockEntry.Kind.transfer)
            }
            .pickerStyle(.segmented)
            Section {
                LabeledContent(tr("Item")) {
                    ItemField(itemId: entry.item?.id) {
                        entry.item = $0
                        entry.batchId = nil
                        entry.rate = Input.text($0.purchasePrice)
                    }
                }
                if let item = entry.item, item.isBatchTracked == true { BatchPicker(itemId: item.id, batchId: $entry.batchId) }
                GodownPicker(label: entry.kind == .transfer ? tr("From godown") : tr("Godown"), godownId: $entry.godownId)
                if entry.kind == .transfer { GodownPicker(label: tr("To godown"), godownId: $entry.toGodownId) }
                if let item = entry.item {
                    let quantity = engine.stockRows.first { $0.id.itemId == item.id && $0.id.godownId == entry.godownId }?.quantity ?? 0
                    LabeledContent(tr("Stock"), value: "\(Input.text(quantity)) \(item.unit ?? "")")
                }
            }
            Section {
                if entry.kind == .adjustment {
                    Picker(tr("Adjustment"), selection: $entry.isReduction) {
                        Text(tr("Add")).tag(false)
                        Text(tr("Reduce")).tag(true)
                    }
                    .pickerStyle(.segmented)
                }
                TextField(tr("Quantity"), text: $entry.quantity)
                TextField(entry.item?.unit.map { tr("Rate per {unit}", ["unit": $0]) } ?? tr("Rate"), text: $entry.rate)
                TextField(tr("Narration"), text: $entry.narration)
            }
            HStack {
                ConnectionNote()
                Spacer()
                Button(isBusy ? tr("Saving…") : tr("Save"), action: save).buttonStyle(.borderedProminent).keyboardShortcut("s")
                    .disabled(!engine.isOnline || isBusy || !engine.can("inventory.create"))
            }
        }
        .formStyle(.grouped)
        .frame(maxWidth: 640)
        .frame(maxWidth: .infinity)
        .disabled(isBusy)
        .navigationTitle(tr("Stock Entry"))
        .onAppear { if entry.godownId == nil { entry.godownId = engine.godown?.id } }
    }

    private func save() {
        isBusy = true
        ui.attempt {
            defer { isBusy = false }
            try await engine.save(entry)
            ui.say(tr("Saved"))
            var next = StockEntry()
            (next.kind, next.godownId) = (entry.kind, entry.godownId)
            entry = next
        }
    }
}

struct MovementsView: View {
    private struct Query: Hashable { var item: String?; var type: String?; var page = 1; var isOnline = true }
    private static let types = ["opening", "purchase", "purchase_reversal", "sale", "sale_reversal", "adjustment", "transfer_in", "transfer_out"]

    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var type: String?
    @State private var number = 1
    @State private var page: MovementPage?
    @State private var problem: String?

    var body: some View {
        @Bindable var ui = ui
        let rows = page?.data ?? []
        Table(rows) {
            TableColumn(tr("Date")) { Text($0.day.map(Dates.day) ?? "") }.width(85)
            TableColumn(tr("Item")) { Text($0.item?.name ?? "") }.width(min: 140)
            TableColumn(tr("Godown")) { Text($0.godown?.name ?? "") }
            TableColumn(tr("Batch")) { Text($0.batch?.batchNumber ?? "") }.width(80)
            TableColumn(tr("Type")) { Text(Self.name($0.type)) }
            TableColumn(tr("Quantity")) { Text(verbatim: "\(Input.text($0.quantity)) \($0.item?.unit ?? "")").monospacedDigit().foregroundStyle($0.quantity < 0 ? .red : .primary) }.width(90)
            TableColumn(tr("Rate")) { Text(rupees($0.rate)).monospacedDigit() }.width(90)
            TableColumn(tr("Narration")) { Text($0.narration ?? "") }
        }
        .overlay {
            if let problem { ContentUnavailableView(problem, systemImage: "wifi.slash") }
            else if page == nil { ProgressView() }
            else if rows.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "arrow.left.arrow.right") }
        }
        .safeAreaInset(edge: .top, spacing: 0) {
            FilterBar {
                ItemField(itemId: ui.movementsOf?.id) { ui.movementsOf = $0; number = 1 }.frame(width: 260)
                if ui.movementsOf != nil { Button(tr("Clear"), systemImage: "xmark") { ui.movementsOf = nil; number = 1 }.labelStyle(.iconOnly) }
                Picker(tr("Type"), selection: Binding(get: { type }, set: { type = $0; number = 1 })) {
                    Text(tr("All types")).tag(String?.none)
                    ForEach(Self.types, id: \.self) { Text(Self.name($0)).tag(String?.some($0)) }
                }
                .labelsHidden().frame(width: 180)
            }
        }
        .safeAreaInset(edge: .bottom, spacing: 0) {
            if let page, page.lastPage > 1 {
                HStack {
                    Button(tr("Previous")) { number -= 1 }.disabled(page.currentPage <= 1)
                    Text(tr("Page {page} of {pages}", ["page": "\(page.currentPage)", "pages": "\(page.lastPage)"])).monospacedDigit()
                    Button(tr("Next")) { number += 1 }.disabled(page.currentPage >= page.lastPage)
                }
                .padding(10).frame(maxWidth: .infinity).background(.bar)
            }
        }
        .navigationTitle(tr("Movements"))
        // Also loads when the connection comes back
        .task(id: Query(item: ui.movementsOf?.id, type: type, page: number, isOnline: engine.isOnline)) {
            do {
                let answer = try await engine.movements(item: ui.movementsOf?.id, type: type, page: number)
                try Task.checkCancellation()
                (page, problem) = (answer, nil)
            } catch {
                guard !Task.isCancelled else { return }
                (page, problem) = (nil, (error as? Problem)?.text ?? tr("Something went wrong. Please try again."))
            }
        }
    }

    private static func name(_ type: String) -> String {
        switch type {
        case "opening": tr("Opening stock")
        case "purchase": tr("Purchase")
        case "purchase_reversal": tr("Purchase cancelled")
        case "sale": tr("Sale")
        case "sale_reversal": tr("Sale cancelled")
        case "adjustment": tr("Adjustment")
        case "transfer_in": tr("Transfer in")
        case "transfer_out": tr("Transfer out")
        default: type
        }
    }
}

struct GodownsView: View {
    @Environment(Engine.self) private var engine
    @State private var editing: Editing<Godown?>?

    var body: some View {
        Table(engine.godowns) {
            TableColumn(tr("Name")) { Text($0.name) }
            TableColumn(tr("Code")) { Text($0.code ?? "") }
            TableColumn(tr("Address")) { Text($0.address ?? "").lineLimit(1) }
            TableColumn(tr("Default")) { if $0.isDefault == true { Image(systemName: "checkmark").accessibilityLabel(tr("Default")) } }.width(80)
            TableColumn(tr("Status")) { Text($0.isActive == false ? tr("Inactive") : tr("Active")).foregroundStyle($0.isActive == false ? .secondary : .primary) }.width(80)
            TableColumn("") { godown in EditButton { editing = Editing(godown) } }.width(30)
        }
        .overlay { if engine.godowns.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "building.2") } }
        .navigationTitle(tr("Godowns"))
        .toolbar { NewButton(title: tr("New godown")) { editing = Editing(nil) } }
        .sheet(item: $editing) { GodownSheet(godown: $0.value) }
    }
}

struct EditButton: View {
    @Environment(Engine.self) private var engine
    let action: () -> Void
    var body: some View { Button(tr("Edit"), systemImage: "pencil", action: action).labelStyle(.iconOnly).buttonStyle(.borderless).help(tr("Edit")).disabled(!engine.can("inventory.edit")) }
}

struct GodownSheet: View {
    @Environment(Engine.self) private var engine
    let godown: Godown?
    @State private var name = ""
    @State private var code = ""
    @State private var address = ""
    @State private var isActive = true

    var body: some View {
        FormSheet(title: godown == nil ? tr("New godown") : tr("Edit godown")) {
            try await engine.saveGodown(godown, name: name, code: code, address: address, isActive: isActive)
        } fields: {
            ConnectionNote()
            TextField(tr("Name"), text: $name)
            TextField(tr("Code"), text: $code)
            TextField(tr("Address"), text: $address, axis: .vertical)
            if godown != nil { Toggle(tr("Active"), isOn: $isActive) }
        }
        .onAppear {
            guard let godown else { return }
            (name, code, address, isActive) = (godown.name, godown.code ?? "", godown.address ?? "", godown.isActive ?? true)
        }
    }
}

struct CategoriesView: View {
    @Environment(Engine.self) private var engine
    @State private var editing: Editing<ItemGroup?>?

    var body: some View {
        Table(engine.groups) {
            TableColumn(tr("Name")) { Text($0.name) }
            TableColumn(tr("Parent category")) { group in Text(engine.groups.first { $0.id == group.parentId }?.name ?? "") }
            TableColumn(tr("Status")) { Text($0.isActive == false ? tr("Inactive") : tr("Active")).foregroundStyle($0.isActive == false ? .secondary : .primary) }.width(80)
            TableColumn("") { group in EditButton { editing = Editing(group) } }.width(30)
        }
        .overlay { if engine.groups.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "folder") } }
        .navigationTitle(tr("Categories"))
        .toolbar { NewButton(title: tr("New category")) { editing = Editing(nil) } }
        .sheet(item: $editing) { CategorySheet(group: $0.value) }
    }
}

struct CategorySheet: View {
    @Environment(Engine.self) private var engine
    let group: ItemGroup?
    @State private var name = ""
    @State private var parentId: String?
    @State private var isActive = true

    var body: some View {
        FormSheet(title: group == nil ? tr("New category") : tr("Edit category")) {
            try await engine.saveCategory(group, name: name, parentId: parentId, isActive: isActive)
        } fields: {
            ConnectionNote()
            TextField(tr("Name"), text: $name)
            Picker(tr("Parent category"), selection: $parentId) {
                Text(tr("None")).tag(String?.none)
                ForEach(engine.groups.filter { $0.id != group?.id }) { Text($0.name).tag(String?.some($0.id)) }
            }
            if group != nil { Toggle(tr("Active"), isOn: $isActive) }
        }
        .onAppear {
            guard let group else { return }
            (name, parentId, isActive) = (group.name, group.parentId, group.isActive ?? true)
        }
    }
}
