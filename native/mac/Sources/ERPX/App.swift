import ERPCore
import SwiftUI

@main
struct ERPXApp: App {
    @NSApplicationDelegateAdaptor private var delegate: AppDelegate
    @State private var engine: Engine
    @State private var ui = UI()
    @State private var look = Look()

    init() {
        if let file = Bundle.main.url(forResource: "hi", withExtension: "json"), let data = try? Data(contentsOf: file) {
            Texts.shared.hindi = (try? JSONDecoder().decode([String: String].self, from: data)) ?? [:]
        }
        let folder = URL.applicationSupportDirectory.appending(path: Bundle.main.bundleIdentifier ?? "com.erp.native")
        do {
            _engine = State(initialValue: Engine(store: try Store(path: folder.appending(path: "erp.sqlite"))))
        } catch {
            // Without its database the app could lose bills, so it must not start
            let alert = NSAlert()
            alert.messageText = "ERP X cannot open its data"
            alert.informativeText = "\(folder.path)\n\(error)"
            alert.runModal()
            exit(1)
        }
    }

    var body: some Scene {
        Window("ERP X", id: "main") {
            RootView()
                .environment(engine)
                .environment(ui)
                .environment(look)
                .tint(look.accent.color)
                .frame(minWidth: 960, minHeight: 600)
        }
        .defaultSize(width: 1280, height: 800)
        .commands { AppCommands(engine: engine, ui: ui) }
    }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
    func applicationShouldTerminateAfterLastWindowClosed(_: NSApplication) -> Bool { true }
}

enum Page: Hashable { case pos, bills, purchases, orders, items, stock, batches, stockEntry, movements, godowns, categories, vouchers, payments, ledgers, accounts, audit,
    statement, cashBook, bankBook, dayBook, trialBalance, profitLoss, balanceSheet,
    employees, payrollRuns, departments, salaryComponents, waiting, settings }

/// What is open on screen.
@MainActor @Observable
final class UI {
    var page = Page.pos
    var isPaying = false
    var isShowingHeld = false
    /// How many other sheets are open.
    var sheets = 0
    /// Whose movements are shown; nil for all.
    var movementsOf: Item?
    /// The ledger whose statement is shown.
    var statementOf: String?
    var problem: String?
    var note: String?
    /// Counts up to put the cursor in the search box.
    var searchRequests = 0

    var hasSheet: Bool { isPaying || isShowingHeld || sheets > 0 }

    func showStatement(of ledgerId: String) {
        statementOf = ledgerId
        page = .statement
    }

    func search() {
        page = .pos
        searchRequests += 1
    }

    /// Runs something that may fail and shows why it did.
    func attempt(_ work: @escaping @MainActor () async throws -> Void) {
        Task {
            do { try await work() } catch { show(error) }
        }
    }

    func show(_ error: any Error) {
        problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.")
    }

    func say(_ text: String) {
        note = text
        Task {
            try? await Task.sleep(for: .seconds(4))
            if note == text { note = nil }
        }
    }
}

struct AppCommands: Commands {
    let engine: Engine
    let ui: UI

    private var canSell: Bool { engine.user != nil && !ui.hasSheet && !engine.cart.lines.isEmpty }

    var body: some Commands {
        CommandGroup(replacing: .newItem) {}
        CommandGroup(replacing: .printItem) {
            Button(tr("Print Last Bill")) { if let bill = engine.lastBill { Printing.print(bill, engine) } }
                .keyboardShortcut("p")
                .disabled(engine.lastBill == nil)
        }
        CommandMenu(tr("POS")) {
            Button(tr("Find Item")) { ui.search() }.keyboardShortcut("f").disabled(engine.user == nil || ui.hasSheet)
            Button(tr("Payment")) { ui.page = .pos; ui.isPaying = true }.keyboardShortcut(.return).disabled(!canSell)
            Button(tr("Hold Bill")) { holdBill(engine, ui) }.keyboardShortcut("d").disabled(!canSell)
            Button(tr("Held Bills")) { ui.page = .pos; ui.isShowingHeld = true }.disabled(engine.user == nil || ui.hasSheet)
            Divider()
            Button(tr("Sync now")) { Task { await engine.sync() } }.keyboardShortcut("r").disabled(engine.user == nil || engine.isSyncing)
        }
    }
}

@MainActor
func holdBill(_ engine: Engine, _ ui: UI) {
    ui.attempt {
        try await engine.hold()
        ui.say(tr("Bill held"))
    }
}

struct RootView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var isOpen = false

    var body: some View {
        @Bindable var ui = ui
        Group {
            if !isOpen { ProgressView() }
            else if engine.user == nil { SignInView() }
            else { MainView() }
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .alert(ui.problem ?? "", isPresented: Binding(get: { ui.problem != nil }, set: { if !$0 { ui.problem = nil } })) {
            Button(tr("OK")) {}
        }
        .onChange(of: engine.user == nil) {
            ui.isPaying = false
            ui.isShowingHeld = false
            ui.movementsOf = nil
            ui.statementOf = nil
            // The next user may not see this page
            if ui.page != .waiting, ui.page != .settings { ui.page = .pos }
        }
        .task {
            do { try await engine.open() } catch { ui.show(error) }
            isOpen = true
            await engine.keepInSync()
        }
        .task {
            // F2 finds an item, as in the web app
            NSEvent.addLocalMonitorForEvents(matching: .keyDown) { event in
                guard event.keyCode == 120, engine.user != nil, !ui.hasSheet else { return event }
                ui.search()
                return nil
            }
        }
    }
}

struct MainView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui

    var body: some View {
        @Bindable var ui = ui
        NavigationSplitView {
            List(selection: Binding(get: { ui.page }, set: { ui.page = $0 ?? ui.page })) {
                Section(tr("Sales")) {
                    Label(tr("POS"), systemImage: "cart").tag(Page.pos)
                    Label(tr("Bills"), systemImage: "doc.text").tag(Page.bills)
                }
                if engine.can("purchase.view") {
                    Section(tr("Purchase")) {
                        Label(tr("Purchase Invoices"), systemImage: "shippingbox").tag(Page.purchases)
                        Label(tr("Purchase Orders"), systemImage: "list.clipboard").tag(Page.orders)
                    }
                }
                if engine.can("inventory.view") {
                    Section(tr("Inventory")) {
                        Label(tr("Items"), systemImage: "tag").tag(Page.items)
                        Label(tr("Stock"), systemImage: "cube.box").tag(Page.stock)
                        Label(tr("Batches"), systemImage: "calendar").tag(Page.batches)
                        if engine.can("inventory.create") { Label(tr("Stock Entry"), systemImage: "square.and.pencil").tag(Page.stockEntry) }
                        Label(tr("Movements"), systemImage: "arrow.left.arrow.right").tag(Page.movements)
                        Label(tr("Godowns"), systemImage: "building.2").tag(Page.godowns)
                        Label(tr("Categories"), systemImage: "folder").tag(Page.categories)
                    }
                }
                if engine.can("accounting.view") || engine.can("audit.view") {
                    Section(tr("Accounting")) {
                        if engine.can("accounting.view") {
                            Label(tr("Vouchers"), systemImage: "book.closed").tag(Page.vouchers)
                            Label(tr("Payments"), systemImage: "indianrupeesign").tag(Page.payments)
                            Label(tr("Ledgers"), systemImage: "books.vertical").tag(Page.ledgers)
                            Label(tr("Chart of Accounts"), systemImage: "list.bullet.indent").tag(Page.accounts)
                        }
                        if engine.can("audit.view") { Label(tr("Audit Trail"), systemImage: "clock").tag(Page.audit) }
                    }
                }
                if engine.can("accounting.view") {
                    Section(tr("Reports")) {
                        Label(tr("Ledger Statement"), systemImage: "doc.plaintext").tag(Page.statement)
                        Label(tr("Cash Book"), systemImage: "banknote").tag(Page.cashBook)
                        Label(tr("Bank Book"), systemImage: "building.columns").tag(Page.bankBook)
                        Label(tr("Day Book"), systemImage: "calendar.day.timeline.left").tag(Page.dayBook)
                        Label(tr("Trial Balance"), systemImage: "scalemass").tag(Page.trialBalance)
                        Label(tr("Profit & Loss"), systemImage: "chart.line.uptrend.xyaxis").tag(Page.profitLoss)
                        Label(tr("Balance Sheet"), systemImage: "equal.square").tag(Page.balanceSheet)
                    }
                }
                if engine.can("payroll.view") {
                    Section(tr("Payroll")) {
                        Label(tr("Employees"), systemImage: "person.2").tag(Page.employees)
                        Label(tr("Payroll Runs"), systemImage: "calendar.badge.checkmark").tag(Page.payrollRuns)
                        Label(tr("Departments"), systemImage: "building.2").tag(Page.departments)
                        Label(tr("Salary Components"), systemImage: "slider.horizontal.3").tag(Page.salaryComponents)
                    }
                }
                Divider()
                Label(tr("Waiting"), systemImage: "tray.and.arrow.up").badge(engine.waiting.count).tag(Page.waiting)
                Label(tr("Settings"), systemImage: "gearshape").tag(Page.settings)
            }
            .navigationSplitViewColumnWidth(min: 170, ideal: 190, max: 260)
            .safeAreaInset(edge: .bottom) { SyncStatus().padding(12) }
        } detail: {
            switch ui.page {
            case .pos: POSView()
            case .bills: BillsView()
            case .purchases: PurchasesView()
            case .orders: OrdersView()
            case .items: ItemsView()
            case .stock: StockView()
            case .batches: BatchesView()
            case .stockEntry: StockEntryView()
            case .movements: MovementsView()
            case .godowns: GodownsView()
            case .categories: CategoriesView()
            case .vouchers: VouchersView()
            case .payments: PaymentsView()
            case .ledgers: LedgersView()
            case .accounts: AccountsView()
            case .audit: AuditView()
            case .statement: StatementView()
            case .cashBook: CashBookView()
            case .bankBook: BankBookView()
            case .dayBook: DayBookView()
            case .trialBalance: TrialBalanceView()
            case .profitLoss: ProfitLossView()
            case .balanceSheet: BalanceSheetView()
            case .employees: EmployeesView()
            case .payrollRuns: PayrollRunsView()
            case .departments: DepartmentsView()
            case .salaryComponents: SalaryComponentsView()
            case .waiting: WaitingView()
            case .settings: SettingsView()
            }
        }
        .navigationSubtitle(engine.user?.company?.name ?? "")
        .overlay(alignment: .bottom) {
            if let note = ui.note {
                Text(note).padding(.horizontal, 16).padding(.vertical, 10).background(.regularMaterial, in: .capsule).shadow(radius: 4).padding(24)
            }
        }
        .animation(.default, value: ui.note)
    }
}

struct SyncStatus: View {
    @Environment(Engine.self) private var engine

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Label(engine.isOnline ? tr("Online") : tr("Offline"), systemImage: engine.isOnline ? "checkmark.circle.fill" : "wifi.slash")
                .foregroundStyle(engine.isOnline ? .green : .orange)
                .font(.callout.weight(.medium))
            Text(engine.isSyncing ? tr("Syncing…") : engine.lastSync.map { tr("Last sync {time}", ["time": $0.formatted(date: .omitted, time: .shortened)]) } ?? tr("Never synced"))
                .font(.caption).foregroundStyle(.secondary)
            Button(tr("Sync now"), systemImage: "arrow.clockwise") { Task { await engine.sync() } }
                .controlSize(.small)
                .disabled(engine.isSyncing)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}
