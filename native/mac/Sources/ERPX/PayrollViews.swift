import AppKit
import ERPCore
import SwiftUI

@MainActor
enum Pay {
    static func status(_ status: String) -> (String, Color) {
        switch status {
        case "draft": (tr("Draft"), .orange)
        case "approved": (tr("Approved"), .blue)
        case "paid": (tr("Paid"), .green)
        default: (status, .primary)
        }
    }

    static var months: [String] {
        let names = DateFormatter()
        names.locale = Locale(identifier: Texts.shared.language == .hi ? "hi_IN" : "en_IN")
        return names.standaloneMonthSymbols
    }

    static func month(_ run: PayrollRun) -> String { "\(1...12 ~= run.month ? months[run.month - 1] : "\(run.month)") \(run.year)" }
    static func employment(_ type: String) -> String { ["permanent": tr("Permanent"), "contract": tr("Contract"), "part_time": tr("Part time")][type] ?? type }
}

/// Loads something for a form once it is open; nil until then.
extension View {
    func loads<Value: Sendable>(_ work: @escaping @MainActor () async throws -> Value, into value: Binding<Value?>, problem: Binding<String?>) -> some View {
        task {
            do { value.wrappedValue = try await work() }
            catch { if !Task.isCancelled { problem.wrappedValue = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.") } }
        }
    }
}

struct PayrollButton: View {
    @Environment(Engine.self) private var engine
    let title: String
    let action: () -> Void
    var body: some View {
        Button(title, systemImage: "plus", action: action).labelStyle(.titleAndIcon).disabled(!engine.can("payroll.create") || !engine.isOnline).help(engine.isOnline ? title : tr("Needs a connection."))
    }
}

// MARK: Employees

struct EmployeesView: View {
    private enum Shown: CaseIterable { case active, inactive, all }

    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var text = ""
    @State private var shown = Shown.active
    @State private var department: String?
    @State private var editing: Editing<Employee?>?
    @State private var paying: Employee?
    @State private var advancing: Employee?
    @State private var deleting: Employee?

    var body: some View {
        Remote(key: 0, load: { try await engine.employees() }) { employees in
            FilterBar {
                Picker(tr("Status"), selection: $shown) {
                    Text(tr("Active employees")).tag(Shown.active)
                    Text(tr("Inactive employees")).tag(Shown.inactive)
                    Text(tr("All employees")).tag(Shown.all)
                }
                .labelsHidden().frame(width: 180)
                Picker(tr("Department"), selection: $department) {
                    Text(tr("All departments")).tag(String?.none)
                    ForEach(Set((employees ?? []).compactMap(\.department?.name)).sorted(), id: \.self) { Text($0).tag(String?.some($0)) }
                }
                .labelsHidden().frame(width: 180)
            }
        } content: { employees in
            let found = employees.filter {
                (shown == .all || ($0.isActive != false) == (shown == .active)) && (department == nil || $0.department?.name == department)
                    && ($0.name.has(text) || $0.employeeCode?.has(text) == true || $0.phone?.has(text) == true)
            }
            Table(found) {
                TableColumn(tr("Code")) { Text($0.employeeCode ?? "").monospacedDigit() }.width(85)
                TableColumn(tr("Name")) { Text($0.name).lineLimit(1) }.width(min: 130)
                TableColumn(tr("Department")) { Text($0.department?.name ?? "").lineLimit(1) }
                TableColumn(tr("Designation")) { Text($0.designation?.name ?? "").lineLimit(1) }
                TableColumn(tr("Phone")) { Text($0.phone ?? "") }.width(100)
                TableColumn(tr("Joining date")) { Text($0.joined.map(Dates.day) ?? "") }.width(85)
                TableColumn(tr("Gross salary")) { employee in
                    if let salary = employee.salaryStructure { Money(salary.gross) } else { Text(tr("No salary")).foregroundStyle(.orange).frame(maxWidth: .infinity, alignment: .trailing) }
                }
                .width(110)
                TableColumn(tr("Status")) { ActiveText(isActive: $0.isActive) }.width(70)
                TableColumn("") { employee in
                    HStack {
                        if engine.can("payroll.edit") {
                            Button(tr("Salary"), systemImage: "indianrupeesign") { paying = employee }.help(tr("Salary"))
                        }
                        Button(tr("Advances"), systemImage: "banknote") { advancing = employee }.help(tr("Advances"))
                        if engine.can("payroll.edit") { Button(tr("Edit"), systemImage: "pencil") { editing = Editing(employee) }.help(tr("Edit")) }
                        if engine.can("payroll.delete") { Button(tr("Delete"), systemImage: "trash", role: .destructive) { deleting = employee }.needsConnection(engine) }
                    }
                    .labelStyle(.iconOnly).buttonStyle(.borderless)
                }
                .width(110)
            }
            .overlay { if found.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "person.2") } }
        }
        .searchable(text: $text, prompt: tr("Search name, code or phone"))
        .navigationTitle(tr("Employees"))
        .toolbar { PayrollButton(title: tr("New employee")) { editing = Editing(nil) } }
        .sheet(item: $editing) { EmployeeSheet(employee: $0.value, form: EmployeeForm($0.value)) }
        .sheet(item: $paying) { SalarySheet(employee: $0) }
        .sheet(item: $advancing) { AdvancesSheet(employee: $0) }
        .confirmationDialog(tr("Delete employee {name}? Old payroll runs and payslips stay.", ["name": deleting?.name ?? ""]),
                            isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { employee in
            Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.delete(employee) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }
}

struct EmployeeSheet: View {
    @Environment(Engine.self) private var engine
    let employee: Employee?
    @State var form: EmployeeForm
    @State private var departments: [Department]?
    @State private var designations: [Department]?
    @State private var problem: String?

    var body: some View {
        FormSheet(title: employee == nil ? tr("New employee") : tr("Edit employee"), width: 560) { try await engine.save(form) } fields: {
            Section(tr("Work")) {
                ConnectionNote()
                if let problem { Text(problem).foregroundStyle(.red) }
                TextField(tr("Name"), text: $form.name)
                DayField(label: tr("Joining date"), date: $form.joined)
                Picker(tr("Employment type"), selection: $form.employmentType) { ForEach(["permanent", "contract", "part_time"], id: \.self) { Text(Pay.employment($0)).tag($0) } }
                picker(tr("Department"), departments, own: employee?.departmentId, ownName: employee?.department?.name, $form.departmentId)
                picker(tr("Designation"), designations, own: employee?.designationId, ownName: employee?.designation?.name, $form.designationId)
                if employee != nil { Toggle(tr("Active"), isOn: $form.isActive) }
            }
            Section(tr("Personal details")) {
                TextField(tr("Phone"), text: $form.phone)
                TextField(tr("Email"), text: $form.email)
                Picker(tr("Gender"), selection: $form.gender) {
                    Text(tr("None")).tag(String?.none)
                    Text(tr("Male")).tag(String?.some("male"))
                    Text(tr("Female")).tag(String?.some("female"))
                    Text(tr("Other")).tag(String?.some("other"))
                }
                OptionalDayField(label: tr("Date of birth"), date: $form.born)
                TextField(tr("Address"), text: $form.address)
                TextField(tr("City"), text: $form.city)
                TextField(tr("State"), text: $form.state)
            }
            Section(tr("Bank account")) {
                TextField(tr("Account holder"), text: $form.accountName)
                TextField(tr("Account number"), text: $form.accountNumber)
                TextField(tr("IFSC"), text: $form.ifsc)
                TextField(tr("Bank name"), text: $form.bankName)
            }
            Section(tr("Tax and insurance")) {
                TextField(tr("PAN"), text: $form.pan)
                Toggle(tr("PF applies"), isOn: $form.hasPF)
                TextField(tr("PF number"), text: $form.pfNumber)
                Toggle(tr("ESI applies"), isOn: $form.hasESI)
                TextField(tr("ESI number"), text: $form.esiNumber)
            }
        }
        .loads({ try await engine.departments().value }, into: $departments, problem: $problem)
        .loads({ try await engine.designations().value }, into: $designations, problem: $problem)
    }

    /// The employee's own stays in the list while the others load, or when it is inactive.
    private func picker(_ label: String, _ rows: [Department]?, own: String?, ownName: String?, _ choice: Binding<String?>) -> some View {
        let offered = (rows ?? []).filter { $0.isActive != false || $0.id == own }
        return Picker(label, selection: choice) {
            Text(tr("None")).tag(String?.none)
            if let own, let ownName, !offered.contains(where: { $0.id == own }) { Text(ownName).tag(String?.some(own)) }
            ForEach(offered) { Text($0.name).tag(String?.some($0.id)) }
        }
    }
}

struct SalarySheet: View {
    @Environment(Engine.self) private var engine
    let employee: Employee
    @State private var form: SalaryForm?
    @State private var split: [String: Double]?
    @State private var total = ""
    @State private var problem: String?

    var body: some View {
        FormSheet(title: "\(tr("Salary")): \(employee.name)") {
            guard let form else { throw Problem(loading: problem) }
            try await engine.save(form, of: employee)
        } fields: {
            ConnectionNote()
            if let problem { Text(problem).foregroundStyle(.red) }
            if let form {
                DayField(label: tr("Effective from"), date: Binding(get: { form.from }, set: { self.form?.from = $0 }))
                if let split, !split.isEmpty {
                    Section {
                        TextField(tr("Total gross"), text: $total).onChange(of: total) { self.form?.fill(total: total, split: split) }
                    } footer: { Text(tr("Fills the earnings by the salary split.")).font(.callout).foregroundStyle(.secondary) }
                }
                Section(tr("Earnings")) {
                    ForEach(SalaryForm.earnings, id: \.self) { TextField(Engine.label($0), text: amount($0)) }
                    ForEach(form.components.filter(\.isEarning)) { TextField($0.name, text: amount($0.id)) }
                }
                Section(tr("Deductions")) {
                    ForEach(SalaryForm.deductions, id: \.self) { TextField(Engine.label($0), text: amount($0)) }
                    ForEach(form.components.filter { !$0.isEarning }) { TextField($0.name, text: amount($0.id)) }
                }
                Section {
                    LabeledContent(tr("Gross salary"), value: rupees(form.gross)).monospacedDigit().fontWeight(.semibold)
                    LabeledContent(tr("Fixed deductions"), value: rupees(form.fixedDeductions)).monospacedDigit()
                }
            } else if problem == nil {
                ProgressView().frame(maxWidth: .infinity)
            }
        }
        .task {
            do {
                split = try await engine.salarySplit().value
                form = SalaryForm(employee.salaryStructure, components: try await engine.salaryComponents().value)
            } catch { problem = (error as? Problem)?.text ?? tr("Something went wrong. Please try again.") }
        }
    }

    private func amount(_ key: String) -> Binding<String> { Binding(get: { form?.amounts[key] ?? "" }, set: { form?.amounts[key] = $0 }) }
}

struct AdvancesSheet: View {
    @Environment(Engine.self) private var engine
    @Environment(\.dismiss) private var dismiss
    let employee: Employee
    @State private var isPaying = false
    @State private var shown: VoucherId?

    var body: some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(verbatim: "\(tr("Advances")): \(employee.name)").font(.title3.bold()).padding(20)
            Remote(key: employee.id, load: { try await engine.advances(of: employee) }) { advances in
                Table(advances.vouchers) {
                    TableColumn(tr("Voucher")) { row in VoucherLink(number: row.voucherNumber, opens: engine.can("accounting.view")) { shown = VoucherId(id: row.id) } }.width(100)
                    TableColumn(tr("Date")) { Text($0.date.map(Dates.day) ?? "") }.width(85)
                    TableColumn(tr("Narration")) { Text($0.narration ?? "").lineLimit(1) }
                    TableColumn(tr("Amount")) { Money($0.amount) }.width(110)
                }
                .overlay { if advances.vouchers.isEmpty { ContentUnavailableView(tr("No advances yet"), systemImage: "banknote") } }
                Totals {
                    Text(tr("Advances are not taken off the salary automatically.")).font(.callout).foregroundStyle(.secondary)
                    Amount(label: tr("Outstanding advance"), value: advances.outstanding, isStrong: true)
                }
            }
            HStack {
                if engine.can("payroll.edit") { Button(tr("Pay advance"), systemImage: "plus") { isPaying = true }.needsConnection(engine) }
                Spacer()
                Button(tr("Close")) { dismiss() }.keyboardShortcut(.cancelAction)
            }
            .padding(20)
        }
        .frame(width: 640, height: 440)
        .sheet(isPresented: $isPaying) { AdvanceSheet(employee: employee) }
        .sheet(item: $shown) { VoucherDetail(voucherId: $0.id) }
        .countsAsSheet()
    }
}

struct VoucherLink: View {
    let number: String
    let opens: Bool
    let show: () -> Void
    var body: some View { if opens { Button(number, action: show).buttonStyle(.link).monospacedDigit() } else { Text(number).monospacedDigit() } }
}

struct AdvanceSheet: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    let employee: Employee
    @State private var ledgerId: String?
    @State private var amount = ""
    @State private var date = Date()
    @State private var description = ""

    var body: some View {
        FormSheet(title: "\(tr("Pay advance")): \(employee.name)") {
            try await engine.payAdvance(to: employee, from: ledgerId, amount: amount, date: date, description: description)
            ui.say(tr("Advance paid"))
        } fields: {
            ConnectionNote()
            LabeledContent(tr("Payment from")) { LedgerField(ledgers: engine.ledgers.filter(engine.isCashOrBank), ledgerId: $ledgerId, showsBalance: engine.can("accounting.view")) }
            TextField(tr("Amount"), text: $amount)
            DayField(label: tr("Date"), date: $date)
            TextField(tr("Description"), text: $description)
        }
    }
}

// MARK: Payroll runs

struct PayrollRunsView: View {
    @Environment(Engine.self) private var engine
    @State private var openId: String?
    @State private var isGenerating = false

    var body: some View {
        if let id = openId {
            PayrollRunView(runId: id) { openId = nil }
        } else {
            Remote(key: 0, load: { try await engine.payrollRuns() }) { runs in
                Table(runs) {
                    TableColumn(tr("Month")) { run in Button(Pay.month(run)) { openId = run.id }.buttonStyle(.link) }.width(min: 120)
                    TableColumn(tr("Status")) { run in Text(Pay.status(run.status).0).foregroundStyle(Pay.status(run.status).1) }
                    TableColumn(tr("Working days")) { Text("\($0.workingDays)").monospacedDigit() }.width(90)
                    TableColumn(tr("Gross")) { Money($0.totalGross) }
                    TableColumn(tr("Deductions")) { Money($0.totalDeductions) }
                    TableColumn(tr("Net")) { Money($0.totalNet).fontWeight(.medium) }
                }
                .overlay { if runs.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "calendar") } }
            }
            .navigationTitle(tr("Payroll Runs"))
            .toolbar { PayrollButton(title: tr("Generate payroll")) { isGenerating = true } }
            .sheet(isPresented: $isGenerating) { GenerateSheet { openId = $0 } }
        }
    }
}

struct GenerateSheet: View {
    @Environment(Engine.self) private var engine
    let made: (String) -> Void
    @State private var month = Int(Dates.ymd(Date()).dropFirst(5).prefix(2))!
    @State private var year = Int(Dates.ymd(Date()).prefix(4))!
    @State private var days = "26"
    @State private var notes = ""
    @State private var employees: [Employee]?
    @State private var problem: String?

    var body: some View {
        FormSheet(title: tr("Generate payroll"), action: tr("Generate")) {
            guard employees?.contains(where: { $0.isActive != false && $0.salaryStructure != nil }) != false else { throw Problem(loading: tr("No employee has a salary yet.")) }
            made(try await engine.generatePayroll(month: month, year: year, workingDays: days, notes: notes))
        } fields: {
            ConnectionNote()
            if let problem { Text(problem).foregroundStyle(.red) }
            Picker(tr("Month"), selection: $month) { ForEach(1...12, id: \.self) { Text(Pay.months[$0 - 1]).tag($0) } }
            Picker(tr("Year"), selection: $year) { ForEach(Array(Set(engine.years.flatMap { [$0.startDate, $0.endDate] }.compactMap { Int($0.prefix(4)) } + [year])).sorted(by: >), id: \.self) { Text(verbatim: "\($0)").tag($0) } }
            TextField(tr("Working days"), text: $days)
            TextField(tr("Notes"), text: $notes)
            if let active = employees?.filter({ $0.isActive != false }) {
                let without = active.filter { $0.salaryStructure == nil }
                if without.count == active.count { Text(tr("No employee has a salary yet.")).foregroundStyle(.orange) }
                else if !without.isEmpty { Text(tr("Left out, because they have no salary: {names}", ["names": without.map(\.name).joined(separator: ", ")])).foregroundStyle(.orange) }
            }
        }
        .loads({ try await engine.employees().value }, into: $employees, problem: $problem)
    }
}

struct PayrollRunView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    let runId: String
    let back: () -> Void
    @State private var chosen: Set<String> = []
    @State private var setting: Editing<(PayrollRun, Set<String>)>?
    @State private var paying: Editing<(PayrollRun, Set<String>)>?
    @State private var shown: VoucherId?
    @State private var isApproving = false
    @State private var isDeleting = false
    @State private var isOpening = false

    var body: some View {
        Remote(key: runId, load: { try await engine.payrollRun(runId) }) { run in
            FilterBar {
                Button(tr("Back"), systemImage: "chevron.left", action: back)
                if let run {
                    Text(Pay.month(run)).font(.headline)
                    Text(Pay.status(run.status).0).foregroundStyle(Pay.status(run.status).1)
                    Text(verbatim: "\(tr("Working days")): \(run.workingDays)").foregroundStyle(.secondary)
                    if let notes = run.notes { Text(notes).foregroundStyle(.secondary).lineLimit(1) }
                }
            }
        } content: { run in
            let entries = run.entries ?? [], canEdit = engine.can("payroll.edit"), selected = chosen.intersection(entries.filter { run.status != "draft" || $0.employee != nil }.map(\.id))
            if canEdit, run.status != "paid" {
                HStack {
                    Button(tr("Select all")) { chosen = Set(entries.filter { run.status == "draft" || $0.canBePaid }.filter { run.status != "draft" || $0.employee != nil }.map(\.id)) }
                    if run.status == "draft" {
                        Button(tr("Set present days")) { setting = Editing((run, selected)) }.disabled(selected.isEmpty || !engine.isOnline)
                    } else {
                        Button(tr("Pay salaries")) { paying = Editing((run, selected)) }.disabled(selected.isEmpty || !engine.isOnline)
                    }
                    Text(tr("{count} selected", ["count": "\(selected.count)"])).foregroundStyle(.secondary)
                    Spacer()
                    if run.status == "draft" {
                        if engine.can("payroll.delete") { Button(tr("Delete"), role: .destructive) { isDeleting = true }.needsConnection(engine) }
                        Button(tr("Approve")) { isApproving = true }.buttonStyle(.borderedProminent).disabled(entries.isEmpty || !engine.isOnline)
                    }
                }
                .padding(.horizontal, 16).padding(.vertical, 8)
            }
            Table(entries, selection: $chosen) {
                TableColumn(tr("Employee")) { Text($0.employee?.name ?? tr("Deleted employee")).lineLimit(1) }.width(min: 100, ideal: 130)
                TableColumn("") { entry in
                    HStack {
                        if entry.isPaid == true { Image(systemName: "checkmark.circle.fill").foregroundStyle(.green).help(tr("Paid")).accessibilityLabel(tr("Paid")) }
                        else if run.status == "approved" { Image(systemName: "circle").foregroundStyle(.secondary).help(tr("Unpaid")).accessibilityLabel(tr("Unpaid")) }
                        if entry.employee != nil { Button(tr("Payslip"), systemImage: "doc.text") { openPayslip(entry, run) }.labelStyle(.iconOnly).buttonStyle(.borderless).disabled(isOpening || !engine.isOnline).help(tr("Payslip")) }
                    }
                }
                .width(50)
                TableColumn(tr("Present days")) { entry in
                    if canEdit, run.status == "draft", entry.employee != nil {
                        Button("\(entry.presentDays) / \(run.workingDays)") { setting = Editing((run, [entry.id])) }.buttonStyle(.link).disabled(!engine.isOnline)
                    } else { Text(verbatim: "\(entry.presentDays) / \(run.workingDays)") }
                }
                .width(80)
                TableColumn(tr("Gross")) { Money($0.grossSalary) }.width(min: 76, ideal: 84)
                TableColumn(tr("PF")) { Money($0.pfEmployee) }.width(min: 56, ideal: 72)
                TableColumn(tr("ESI")) { Money($0.esiEmployee) }.width(min: 56, ideal: 72)
                TableColumn(tr("Professional tax")) { Money($0.professionalTax) }.width(min: 56, ideal: 72)
                TableColumn(tr("TDS")) { Money($0.tds) }.width(min: 56, ideal: 72)
                TableColumn(tr("Other deductions")) { Money($0.otherDeductions) }.width(min: 56, ideal: 72)
                TableColumn(tr("Net salary")) { Text(rupees($0.netSalary)).monospacedDigit().fontWeight(.medium).foregroundStyle($0.netSalary < 0 ? .red : .primary).frame(maxWidth: .infinity, alignment: .trailing) }.width(min: 82, ideal: 90)
            }
            .overlay { if entries.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "person.2") } }
            if run.voucher != nil || !run.payments.isEmpty { vouchers(run) }
            Totals {
                Amount(label: tr("Employer PF"), value: run.totalPfEmployer)
                Amount(label: tr("Employer ESI"), value: run.totalEsiEmployer)
                Amount(label: tr("Gross"), value: run.totalGross)
                Amount(label: tr("Deductions"), value: run.totalDeductions)
                Amount(label: tr("Net salary"), value: run.totalNet, isStrong: true)
            }
            .confirmationDialog(tr("Approve payroll for {month}? Net salary: {amount}. The voucher is dated the first of the month.", ["month": Pay.month(run), "amount": rupees(run.totalNet)]), isPresented: $isApproving) {
                Button(tr("Approve")) { ui.attempt { ui.say(try await engine.approve(run) ? tr("Payroll approved") : tr("Approved, but the server made no voucher. Check the salary ledgers.")) } }
                Button(tr("Cancel"), role: .cancel) {}
            }
            .confirmationDialog(tr("Delete the payroll run for {month}? You can generate it again.", ["month": Pay.month(run)]), isPresented: $isDeleting) {
                Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.delete(run); back() } }
                Button(tr("Cancel"), role: .cancel) {}
            }
        }
        .navigationTitle(tr("Payroll Runs"))
        .sheet(item: $setting) { DaysSheet(run: $0.value.0, entryIds: $0.value.1) }
        .sheet(item: $paying) { PaySheet(run: $0.value.0, entryIds: $0.value.1) }
        .sheet(item: $shown) { VoucherDetail(voucherId: $0.id) }
    }

    private func vouchers(_ run: PayrollRun) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                if let voucher = run.voucher {
                    HStack { Text(tr("Payroll voucher")).foregroundStyle(.secondary); link(voucher) }
                }
                ForEach(run.payments) { payment in
                    HStack {
                        Text(tr("Payment vouchers")).foregroundStyle(.secondary)
                        link(payment.voucher)
                        Text(payment.names.map { $0 ?? tr("Deleted employee") }.joined(separator: ", ")).lineLimit(1)
                        Spacer()
                        Text(rupees(payment.total)).monospacedDigit()
                    }
                }
            }
            .padding(.horizontal, 20).padding(.vertical, 8)
        }
        .frame(maxHeight: 90).fixedSize(horizontal: false, vertical: true)
    }

    private func link(_ voucher: PayrollRun.Paper) -> some View { VoucherLink(number: voucher.voucherNumber, opens: engine.can("accounting.view")) { shown = VoucherId(id: voucher.id) } }

    private func openPayslip(_ entry: PayrollRun.Entry, _ run: PayrollRun) {
        isOpening = true
        ui.attempt {
            defer { isOpening = false }
            NSWorkspace.shared.open(try await engine.payslip(of: entry, in: run))
        }
    }
}

struct DaysSheet: View {
    @Environment(Engine.self) private var engine
    let run: PayrollRun
    let entryIds: Set<String>
    @State private var days = ""

    var body: some View {
        FormSheet(title: tr("Set present days")) { try await engine.setPresentDays(days, for: entryIds, in: run) } fields: {
            ConnectionNote()
            LabeledContent(tr("Employees"), value: entries.count == 1 ? entries[0].employee?.name ?? tr("Deleted employee") : "\(entries.count)")
            LabeledContent(tr("Working days"), value: "\(run.workingDays)")
            TextField(tr("Present days"), text: $days)
        }
        .onAppear { days = entries.count == 1 ? "\(entries[0].presentDays)" : "" }
    }

    private var entries: [PayrollRun.Entry] { (run.entries ?? []).filter { entryIds.contains($0.id) } }
}

struct PaySheet: View {
    @Environment(Engine.self) private var engine
    let run: PayrollRun
    let entryIds: Set<String>
    @State private var ledgerId: String?

    var body: some View {
        let entries = (run.entries ?? []).filter { entryIds.contains($0.id) && $0.isPaid != true }
        FormSheet(title: "\(tr("Pay salaries")): \(Pay.month(run))", action: tr("Mark as paid")) { try await engine.pay(entryIds, of: run, from: ledgerId) } fields: {
            ConnectionNote()
            LabeledContent(tr("Payment from")) { LedgerField(ledgers: engine.ledgers.filter(engine.isCashOrBank), ledgerId: $ledgerId, showsBalance: engine.can("accounting.view")) }
            Text(tr("Mark {count} salaries as paid? Total: {amount}. The voucher is dated today.", ["count": "\(entries.count)", "amount": rupees(entries.reduce(0) { $0 + $1.netSalary })]))
        }
    }
}

// MARK: Departments

struct DepartmentsView: View {
    private struct Row: Identifiable { var value: Department; var isDesignation: Bool; var id: String { value.id } }

    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var editing: Editing<(Department?, Bool)>?
    @State private var deleting: Row?

    var body: some View {
        HSplitView {
            list(isDesignation: false).frame(minWidth: 300, maxWidth: .infinity, maxHeight: .infinity)
            list(isDesignation: true).frame(minWidth: 340, maxWidth: .infinity, maxHeight: .infinity)
        }
        .navigationTitle(tr("Departments"))
        .toolbar {
            PayrollButton(title: tr("New department")) { editing = Editing((nil, false)) }
            PayrollButton(title: tr("New designation")) { editing = Editing((nil, true)) }
        }
        .sheet(item: $editing) { DepartmentSheet(row: $0.value.0, isDesignation: $0.value.1) }
        .confirmationDialog(tr("Delete {name}?", ["name": deleting?.value.name ?? ""]), isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { row in
            Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.deleteDepartment(row.value, isDesignation: row.isDesignation) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }

    private struct Lists: Sendable { var rows: [Department]; var names: [String: String] }

    private func load(_ isDesignation: Bool) async throws -> Fetched<Lists> {
        let departments = try await engine.departments()
        let names = Dictionary(departments.value.map { ($0.id, $0.name) }, uniquingKeysWith: { first, _ in first })
        return isDesignation ? try await engine.designations().map { Lists(rows: $0, names: names) } : departments.map { Lists(rows: $0, names: names) }
    }

    private func buttons(_ row: Department, _ isDesignation: Bool) -> some View {
        RowButtons(engine: engine, edit: { editing = Editing((row, isDesignation)) }, delete: { deleting = Row(value: row, isDesignation: isDesignation) })
    }

    private func list(isDesignation: Bool) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            Text(isDesignation ? tr("Designations") : tr("Departments")).font(.headline).padding(.horizontal, 16).padding(.vertical, 10)
            Remote(key: isDesignation, load: { try await load(isDesignation) }) { lists in
                Group {
                    if isDesignation {
                        Table(lists.rows) {
                            TableColumn(tr("Name")) { Text($0.name).lineLimit(1) }
                            TableColumn(tr("Department")) { Text($0.departmentId.flatMap { lists.names[$0] } ?? "").lineLimit(1) }
                            TableColumn(tr("Status")) { ActiveText(isActive: $0.isActive) }.width(70)
                            TableColumn("") { buttons($0, true) }.width(56)
                        }
                    } else {
                        Table(lists.rows) {
                            TableColumn(tr("Name")) { Text($0.name).lineLimit(1) }
                            TableColumn(tr("Status")) { ActiveText(isActive: $0.isActive) }.width(70)
                            TableColumn("") { buttons($0, false) }.width(56)
                        }
                    }
                }
                .overlay { if lists.rows.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "building.2") } }
            }
        }
    }
}

struct ActiveText: View {
    let isActive: Bool?
    var body: some View { Text(isActive == false ? tr("Inactive") : tr("Active")).foregroundStyle(isActive == false ? .secondary : .primary) }
}

/// Edit and delete, as far as they are allowed. Table cells do not get the environment, so the engine is given.
struct RowButtons: View {
    let engine: Engine
    let edit: () -> Void
    let delete: () -> Void

    var body: some View {
        HStack {
            if engine.can("payroll.edit") { Button(tr("Edit"), systemImage: "pencil", action: edit).help(tr("Edit")) }
            if engine.can("payroll.delete") { Button(tr("Delete"), systemImage: "trash", role: .destructive, action: delete).needsConnection(engine) }
        }
        .labelStyle(.iconOnly).buttonStyle(.borderless)
    }
}

struct DepartmentSheet: View {
    @Environment(Engine.self) private var engine
    let row: Department?
    let isDesignation: Bool
    @State private var name = ""
    @State private var departmentId: String?
    @State private var isActive = true
    @State private var departments: [Department]?
    @State private var problem: String?

    var body: some View {
        FormSheet(title: isDesignation ? (row == nil ? tr("New designation") : tr("Edit designation")) : (row == nil ? tr("New department") : tr("Edit department"))) {
            // One that is gone counts as none
            let known = departments == nil ? departmentId : departments?.first { $0.id == departmentId }?.id
            try await engine.saveDepartment(row, isDesignation: isDesignation, name: name, departmentId: known, isActive: isActive)
        } fields: {
            ConnectionNote()
            if let problem { Text(problem).foregroundStyle(.red) }
            TextField(tr("Name"), text: $name)
            if isDesignation {
                Picker(tr("Department"), selection: $departmentId) {
                    Text(tr("None")).tag(String?.none)
                    ForEach((departments ?? []).filter { $0.isActive != false || $0.id == row?.departmentId }) { Text($0.name).tag(String?.some($0.id)) }
                }
                .disabled(departments == nil)
            }
            Toggle(tr("Active"), isOn: $isActive)
        }
        .loads({ isDesignation ? try await engine.departments().value : [] }, into: $departments, problem: $problem)
        .onAppear {
            guard let row else { return }
            (name, departmentId, isActive) = (row.name, row.departmentId, row.isActive ?? true)
        }
    }
}

// MARK: Salary components

struct SalaryComponentsView: View {
    @Environment(Engine.self) private var engine
    @Environment(UI.self) private var ui
    @State private var editing: Editing<SalaryComponent?>?
    @State private var deleting: SalaryComponent?
    @State private var splitting: Editing<[SalaryComponent]>?

    var body: some View {
        Remote(key: 0, load: { try await engine.salaryComponents() }) { components in
            Table(components) {
                TableColumn(tr("Name")) { Text($0.name).lineLimit(1) }
                TableColumn(tr("Type")) { Text($0.isEarning ? tr("Earning") : tr("Deduction")) }.width(120)
                TableColumn(tr("Status")) { ActiveText(isActive: $0.isActive) }.width(80)
                TableColumn("") { row in RowButtons(engine: engine, edit: { editing = Editing(row) }, delete: { deleting = row }) }.width(56)
            }
            .overlay { if components.isEmpty { ContentUnavailableView(tr("Nothing found"), systemImage: "slider.horizontal.3") } }
            Divider()
            HStack {
                VStack(alignment: .leading) {
                    Text(tr("Salary split")).font(.headline)
                    Text(tr("Used when a total gross salary is entered for an employee.")).foregroundStyle(.secondary)
                }
                Spacer()
                if engine.can("payroll.edit") { Button(tr("Edit")) { splitting = Editing(components.filter { $0.isEarning && $0.isActive != false }) }.needsConnection(engine) }
            }
            .padding(16)
        }
        .navigationTitle(tr("Salary Components"))
        .toolbar { PayrollButton(title: tr("New component")) { editing = Editing(nil) } }
        .sheet(item: $editing) { ComponentSheet(component: $0.value) }
        .sheet(item: $splitting) { SplitSheet(components: $0.value) }
        .confirmationDialog(tr("Delete {name}?", ["name": deleting?.name ?? ""]), isPresented: Binding(get: { deleting != nil }, set: { if !$0 { deleting = nil } }), presenting: deleting) { component in
            Button(tr("Delete"), role: .destructive) { ui.attempt { try await engine.delete(component) } }
            Button(tr("Cancel"), role: .cancel) {}
        }
    }
}

struct ComponentSheet: View {
    @Environment(Engine.self) private var engine
    let component: SalaryComponent?
    @State private var name = ""
    @State private var isEarning = true
    @State private var isActive = true

    var body: some View {
        FormSheet(title: component == nil ? tr("New component") : tr("Edit component")) {
            try await engine.saveComponent(component, name: name, isEarning: isEarning, isActive: isActive)
        } fields: {
            ConnectionNote()
            TextField(tr("Name"), text: $name)
            Picker(tr("Type"), selection: $isEarning) {
                Text(tr("Earning")).tag(true)
                Text(tr("Deduction")).tag(false)
            }
            .pickerStyle(.segmented)
            if component != nil { Toggle(tr("Active"), isOn: $isActive) }
        }
        .onAppear {
            guard let component else { return }
            (name, isEarning, isActive) = (component.name, component.isEarning, component.isActive ?? true)
        }
    }
}

struct SplitSheet: View {
    @Environment(Engine.self) private var engine
    /// The active earning ones.
    let components: [SalaryComponent]
    @State private var percents: [String: String]?
    @State private var problem: String?

    var body: some View {
        let keys = SalaryForm.earnings + components.map(\.id)
        FormSheet(title: tr("Salary split")) {
            guard let percents else { throw Problem(loading: problem) }
            try await engine.saveSplit(percents, components: components)
        } fields: {
            ConnectionNote()
            if let problem { Text(problem).foregroundStyle(.red) }
            if percents != nil {
                Section {
                    ForEach(keys, id: \.self) { key in
                        TextField("\(components.first { $0.id == key }?.name ?? Engine.label(key)) %", text: Binding(get: { percents?[key] ?? "" }, set: { percents?[key] = $0 }))
                    }
                }
                Section {
                    LabeledContent(tr("Total"), value: "\(Input.text(Engine.total(of: percents ?? [:], keys)))%").monospacedDigit()
                    Button(tr("Split evenly")) { percents = Engine.evenSplit(keys) }
                }
            } else if problem == nil { ProgressView().frame(maxWidth: .infinity) }
        }
        .loads({ try await engine.salarySplit().value.mapValues(Input.text) }, into: $percents, problem: $problem)
    }
}
