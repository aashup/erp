import ERPCore
import SwiftUI

/// A form in a sheet. Stays open and says why when saving fails.
struct FormSheet<Fields: View>: View {
    @Environment(UI.self) private var ui
    @Environment(\.dismiss) private var dismiss
    let title: String
    var action: String?
    var width: CGFloat = 520
    let save: @MainActor () async throws -> Void
    @ViewBuilder var fields: Fields
    @State private var problem: String?
    @State private var isBusy = false

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(title).font(.title3.bold()).padding([.top, .horizontal], 20)
            Form { fields }.formStyle(.grouped)
            if let problem { Text(problem).foregroundStyle(.red).fixedSize(horizontal: false, vertical: true).padding(.horizontal, 20).padding(.bottom, 8) }
            HStack {
                Spacer()
                Button(tr("Cancel"), role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
                Button(isBusy ? tr("Saving…") : action ?? tr("Save"), action: run).keyboardShortcut(.defaultAction)
            }
            .disabled(isBusy)
            .padding([.horizontal, .bottom], 20)
        }
        .frame(width: width)
        .frame(minHeight: 260, maxHeight: 640)
        .interactiveDismissDisabled()
        .countsAsSheet()
    }

    private func run() {
        isBusy = true
        problem = nil
        Task {
            do {
                try await save()
                dismiss()
            } catch {
                problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.")
            }
            isBusy = false
        }
    }
}

extension View {
    /// Keeps the menu's commands from changing the page behind an open sheet.
    func countsAsSheet() -> some View { modifier(CountsAsSheet()) }

    /// Off without a connection, and says so.
    func needsConnection(_ engine: Engine) -> some View { disabled(!engine.isOnline).help(engine.isOnline ? "" : tr("Needs a connection.")) }
}

private struct CountsAsSheet: ViewModifier {
    @Environment(UI.self) private var ui
    func body(content: Content) -> some View { content.onAppear { ui.sheets += 1 }.onDisappear { ui.sheets -= 1 } }
}

struct ConnectionNote: View {
    @Environment(Engine.self) private var engine
    var body: some View { if !engine.isOnline { Label(tr("Needs a connection."), systemImage: "wifi.slash").font(.callout).foregroundStyle(.orange) } }
}

/// A day in India, whatever the computer's time zone.
struct DayField: View {
    let label: String
    @Binding var date: Date
    var body: some View { DatePicker(label, selection: $date, displayedComponents: .date).environment(\.timeZone, Dates.india) }
}

struct OptionalDayField: View {
    let label: String
    @Binding var date: Date?

    var body: some View {
        LabeledContent(label) {
            HStack {
                if let day = date {
                    DayField(label: label, date: Binding(get: { day }, set: { date = $0 })).labelsHidden()
                    Button(tr("Clear"), systemImage: "xmark.circle.fill") { date = nil }.labelStyle(.iconOnly).buttonStyle(.borderless)
                } else {
                    Button(tr("Add")) { date = Date() }.accessibilityLabel("\(tr("Add")) \(label)")
                }
            }
        }
    }
}

/// Opens a searchable list of items.
struct ItemField: View {
    @Environment(Engine.self) private var engine
    let itemId: String?
    let choose: (Item) -> Void
    @State private var isChoosing = false
    @State private var text = ""

    var body: some View {
        Button { text = ""; isChoosing = true } label: {
            Text(itemId.flatMap { engine.item($0)?.name } ?? tr("Choose an item")).lineLimit(1).frame(maxWidth: .infinity, alignment: .leading)
        }
        .popover(isPresented: $isChoosing) {
            VStack {
                TextField(tr("Search item or scan barcode"), text: $text).onSubmit { if let item = engine.scan(text) { pick(item) } }
                let found = engine.findItems(text)
                if found.isEmpty { Text(tr("No items found")).foregroundStyle(.secondary).frame(maxWidth: .infinity, minHeight: 200) }
                else { PickList(rows: found, name: \.name, detail: { $0.sku }, choose: pick) }
            }
            .padding(14).frame(width: 340)
        }
    }

    private func pick(_ item: Item) {
        isChoosing = false
        choose(item)
    }
}

struct PickList<Row: Identifiable>: View {
    let rows: [Row]
    let name: (Row) -> String
    let detail: (Row) -> String?
    let choose: (Row) -> Void

    var body: some View {
        List(rows) { row in
            Button { choose(row) } label: {
                VStack(alignment: .leading) {
                    Text(name(row))
                    if let detail = detail(row) { Text(detail).font(.caption).foregroundStyle(.secondary) }
                }
                .frame(maxWidth: .infinity, alignment: .leading).contentShape(.rect)
            }
            .buttonStyle(.plain)
        }
        .frame(height: 260)
    }
}

struct GodownPicker: View {
    @Environment(Engine.self) private var engine
    let label: String
    @Binding var godownId: String?

    var body: some View {
        Picker(label, selection: $godownId) {
            Text(tr("Choose a godown")).tag(String?.none)
            ForEach(engine.godowns.filter { $0.isActive != false }) { Text($0.name).tag(String?.some($0.id)) }
        }
    }
}

struct BatchPicker: View {
    @Environment(Engine.self) private var engine
    let itemId: String
    @Binding var batchId: String?

    var body: some View {
        Picker(tr("Batch"), selection: $batchId) {
            Text(tr("No batch")).tag(String?.none)
            ForEach(engine.batches.filter { $0.itemId == itemId }) { batch in
                Text(verbatim: batch.expiryDate == nil ? batch.batchNumber : "\(batch.batchNumber) · \(Dates.day(ymd: batch.expiryDate))").tag(String?.some(batch.id))
            }
        }
    }
}

struct BatchSheet: View {
    @Environment(Engine.self) private var engine
    /// nil makes a new one.
    var batch: Batch?
    var saved: (String) -> Void = { _ in }
    /// Chosen by the user when nil at the start.
    @State var itemId: String?
    @State private var number = ""
    @State private var made: Date?
    @State private var expires: Date?
    @State private var purchasePrice = ""
    @State private var sellingPrice = ""

    var body: some View {
        FormSheet(title: batch == nil ? tr("New batch") : tr("Edit batch"), save: save) {
            if let itemId, let item = engine.item(itemId) {
                LabeledContent(tr("Item"), value: item.name)
            } else {
                LabeledContent(tr("Item")) { ItemField(itemId: itemId) { itemId = $0.id } }
            }
            TextField(tr("Batch number"), text: $number)
            OptionalDayField(label: tr("Manufacturing date"), date: $made)
            OptionalDayField(label: tr("Expiry date"), date: $expires)
            TextField(tr("Purchase price"), text: $purchasePrice)
            TextField(tr("Selling price"), text: $sellingPrice)
        }
        .onAppear {
            guard let batch else { return }
            itemId = batch.itemId
            number = batch.batchNumber
            made = Dates.date(ymd: batch.manufacturingDate)
            expires = Dates.date(ymd: batch.expiryDate)
            purchasePrice = batch.purchasePrice == 0 ? "" : Input.text(batch.purchasePrice)
            sellingPrice = batch.sellingPrice == 0 ? "" : Input.text(batch.sellingPrice)
        }
    }

    private func save() async throws {
        saved(try await engine.saveBatch(batch, itemId: itemId, number: number, made: made, expires: expires, purchasePrice: purchasePrice, sellingPrice: sellingPrice))
    }
}

extension String {
    func has(_ text: String) -> Bool { text.isEmpty || localizedCaseInsensitiveContains(text) }
}
