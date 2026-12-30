import Foundation

public struct Department: Codable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    /// Only a designation has one.
    public var departmentId: String?
    public var isActive: Bool?
}

/// One more earning or deduction next to the fixed ones.
public struct SalaryComponent: Decodable, Sendable, Hashable, Identifiable {
    public var id: String
    public var name: String
    public var type: String
    public var isActive: Bool?
    public var isEarning: Bool { type == "earning" }
}

public struct Salary: Decodable, Sendable, Hashable {
    /// A component as it was when the salary was saved.
    public struct Extra: Codable, Sendable, Hashable, Identifiable {
        public var definitionId: String
        public var name: String
        public var type: String
        @Loose public var amount: Double
        public var id: String { definitionId }
    }

    public var effectiveFrom: String?
    @Loose public var basic: Double
    @Loose public var hra: Double
    @Loose public var da: Double
    @Loose public var conveyance: Double
    @Loose public var medical: Double
    @Loose public var specialAllowance: Double
    @Loose public var professionalTax: Double
    @Loose public var tdsAmount: Double
    public var customComponents: [Extra]?

    public var gross: Double {
        let fixed = [basic, hra, da, conveyance, medical, specialAllowance]
        return Money.sum(fixed + (customComponents ?? []).filter { $0.type == "earning" }.map(\.amount))
    }
}

public struct Employee: Decodable, Sendable, Hashable, Identifiable {
    public struct Name: Decodable, Sendable, Hashable { public var name: String }

    public var id: String
    public var employeeCode: String?
    public var name: String
    public var gender: String?
    public var dateOfBirth: String?
    public var phone: String?
    public var email: String?
    public var address: String?
    public var city: String?
    public var state: String?
    public var departmentId: String?
    public var designationId: String?
    public var joiningDate: String?
    public var employmentType: String?
    public var bankAccountName: String?
    public var bankAccountNo: String?
    public var bankIfsc: String?
    public var bankName: String?
    public var pan: String?
    public var pfNumber: String?
    public var esiNumber: String?
    public var isPfApplicable: Bool?
    public var isEsiApplicable: Bool?
    public var isActive: Bool?
    public var department: Name?
    public var designation: Name?
    public var salaryStructure: Salary?

    public var joined: Date? { joiningDate.flatMap(Dates.parse) }
}

public struct Advances: Decodable, Sendable {
    public struct Row: Decodable, Sendable, Identifiable {
        public var id: String
        public var voucherNumber: String
        public var voucherDate: String
        public var narration: String?
        @Loose public var amount: Double
        public var date: Date? { Dates.parse(voucherDate) }
    }
    @Loose public var outstanding: Double
    public var vouchers: [Row]
}

public struct PayrollRun: Decodable, Sendable, Identifiable {
    public struct Paper: Decodable, Sendable, Hashable, Identifiable { public var id: String; public var voucherNumber: String }

    public struct Entry: Decodable, Sendable, Identifiable {
        public struct Person: Decodable, Sendable { public var name: String; public var employeeCode: String? }

        public var id: String
        public var employeeId: String
        public var presentDays: Int
        @Loose public var grossSalary: Double
        @Loose public var pfEmployee: Double
        @Loose public var esiEmployee: Double
        @Loose public var professionalTax: Double
        @Loose public var tds: Double
        @Loose public var totalDeductions: Double
        @Loose public var netSalary: Double
        @Loose public var pfEmployer: Double
        @Loose public var esiEmployer: Double
        public var customComponents: [Salary.Extra]?
        public var isPaid: Bool?
        public var employee: Person?
        public var paymentVoucher: Paper?

        public var otherDeductions: Double { Money.sum((customComponents ?? []).filter { $0.type != "earning" }.map(\.amount)) }
        public var canBePaid: Bool { isPaid != true && netSalary >= 0 }
    }

    /// Salaries paid together.
    public struct Payment: Sendable, Identifiable {
        public var voucher: Paper
        public var names: [String?]
        public var total: Double
        public var id: String { voucher.id }
    }

    public var id: String
    public var month: Int
    public var year: Int
    public var workingDays: Int
    public var status: String
    @Loose public var totalGross: Double
    @Loose public var totalDeductions: Double
    @Loose public var totalNet: Double
    @Loose public var totalPfEmployer: Double
    @Loose public var totalEsiEmployer: Double
    public var notes: String?
    public var voucherId: String?
    public var voucher: Paper?
    public var entries: [Entry]?

    public var payments: [Payment] {
        (entries ?? []).reduce(into: []) { payments, entry in
            guard let voucher = entry.paymentVoucher else { return }
            if let index = payments.firstIndex(where: { $0.id == voucher.id }) {
                payments[index].names.append(entry.employee?.name)
                payments[index].total = Money.sum([payments[index].total, entry.netSalary])
            } else {
                payments.append(Payment(voucher: voucher, names: [entry.employee?.name], total: entry.netSalary))
            }
        }
    }
}

extension Money {
    static func sum(_ amounts: [Double]) -> Double { Double(amounts.reduce(0) { $0 + paise($1) }) / 100 }
}

// MARK: Forms

public struct EmployeeForm: Sendable, Equatable {
    /// nil for a new one.
    public var id: String?
    public var name = "", phone = "", email = "", address = "", city = "", state = ""
    public var gender: String?
    public var born: Date?
    public var joined = Date()
    public var departmentId: String?
    public var designationId: String?
    public var employmentType = "permanent"
    public var accountName = "", accountNumber = "", ifsc = "", bankName = "", pan = "", pfNumber = "", esiNumber = ""
    public var hasPF = true, hasESI = true, isActive = true

    public init(_ employee: Employee? = nil) {
        guard let e = employee else { return }
        id = e.id
        (name, phone, email, address, city, state) = (e.name, e.phone ?? "", e.email ?? "", e.address ?? "", e.city ?? "", e.state ?? "")
        (gender, born, joined) = (e.gender, e.dateOfBirth.flatMap(Dates.parse), e.joined ?? Date())
        // One that is gone from the server counts as none
        (departmentId, designationId) = (e.department == nil ? nil : e.departmentId, e.designation == nil ? nil : e.designationId)
        employmentType = e.employmentType ?? "permanent"
        (accountName, accountNumber, ifsc, bankName) = (e.bankAccountName ?? "", e.bankAccountNo ?? "", e.bankIfsc ?? "", e.bankName ?? "")
        (pan, pfNumber, esiNumber) = (e.pan ?? "", e.pfNumber ?? "", e.esiNumber ?? "")
        (hasPF, hasESI, isActive) = (e.isPfApplicable ?? true, e.isEsiApplicable ?? true, e.isActive ?? true)
    }
}

public struct SalaryForm: Sendable, Equatable {
    public static let earnings = ["basic", "hra", "da", "conveyance", "medical", "special_allowance"]
    public static let deductions = ["professional_tax", "tds_amount"]

    /// What is typed, by the names above and the ids of components.
    public var amounts: [String: String] = [:]
    public var from = Date()
    public var components: [SalaryComponent]

    /// The active components, and those the salary already has.
    public init(_ salary: Salary?, components all: [SalaryComponent]) {
        let used = salary?.customComponents ?? []
        components = all.filter { $0.isActive != false || used.map(\.definitionId).contains($0.id) }
        components += used.filter { extra in !all.contains { $0.id == extra.definitionId } }.map { SalaryComponent(id: $0.definitionId, name: $0.name, type: $0.type) }
        guard let salary else { return }
        let fixed = [salary.basic, salary.hra, salary.da, salary.conveyance, salary.medical, salary.specialAllowance, salary.professionalTax, salary.tdsAmount]
        for (key, amount) in Array(zip(Self.earnings + Self.deductions, fixed)) + used.map({ ($0.definitionId, $0.amount) }) where amount != 0 { amounts[key] = Input.text(amount) }
    }

    private func sum(_ keys: [String]) -> Double { Money.sum(keys.map { Input.parse(amounts[$0] ?? "") ?? 0 }) }
    /// While typing, what is not a number counts as 0. Saving refuses it.
    public var gross: Double { sum(Self.earnings + components.filter(\.isEarning).map(\.id)) }
    public var fixedDeductions: Double { sum(Self.deductions + components.filter { !$0.isEarning }.map(\.id)) }

    /// Fills the earnings with their part of the total.
    public mutating func fill(total: String, split: [String: Double]) {
        guard let total = Input.parse(total), total > 0, !split.isEmpty else { return }
        for key in Self.earnings + components.filter(\.isEarning).map(\.id) {
            var share = Decimal(string: "\(total)")! * Decimal(string: "\(split[key] ?? 0)")! / 100, rounded = Decimal()
            NSDecimalRound(&rounded, &share, 2, .plain)
            amounts[key] = rounded == 0 ? "" : "\(rounded)"
        }
    }
}

// MARK: -

extension Engine {
    /// 30 lists of 500 are more than any shop has.
    private func all<Row: Decodable & Sendable>(_ path: String) async throws -> Fetched<[Row]> {
        try allow("payroll.view")
        var rows: [Row] = [], savedAt: Date?
        for page in 1...30 {
            let answer = try await fetchAny(Paged<Row>.self, path, ["per_page": "500", "page": "\(page)"])
            rows += answer.value.data
            savedAt = savedAt ?? answer.savedAt
            if page >= answer.value.lastPage { break }
        }
        return Fetched(value: rows, savedAt: savedAt)
    }

    private struct One<Value: Decodable & Sendable>: Decodable, Sendable { var data: Value }

    // MARK: Departments

    public func departments() async throws -> Fetched<[Department]> { try await all("/departments") }
    public func designations() async throws -> Fetched<[Department]> { try await all("/designations") }

    /// `row` nil makes a new one.
    public func saveDepartment(_ row: Department?, isDesignation: Bool, name: String, departmentId: String?, isActive: Bool) async throws {
        try allow(row == nil ? "payroll.create" : "payroll.edit")
        var fields: [String: Any?] = ["name": try Input.required(name, tr("Name")), "is_active": isActive]
        if isDesignation { fields.updateValue(departmentId, forKey: "department_id") }
        try await write(isDesignation ? "/designations" : "/departments", id: row?.id, Self.json(fields))
    }

    public func deleteDepartment(_ row: Department, isDesignation: Bool) async throws {
        try await remove((isDesignation ? "/designations/" : "/departments/") + row.id)
    }

    private func write(_ path: String, id: String?, _ body: Data) async throws {
        try await online { _ = try await $0.send(id == nil ? "POST" : "PUT", path + (id.map { "/\($0)" } ?? ""), body: body) }
    }

    private func remove(_ path: String) async throws {
        try allow("payroll.delete")
        try await online { _ = try await $0.send("DELETE", path) }
    }

    // MARK: Employees

    /// By name.
    public func employees() async throws -> Fetched<[Employee]> {
        var answer: Fetched<[Employee]> = try await all("/employees")
        answer.value.sort { $0.name.localizedStandardCompare($1.name) == .orderedAscending }
        return answer
    }

    public func save(_ form: EmployeeForm) async throws {
        try allow(form.id == nil ? "payroll.create" : "payroll.edit")
        var fields: [String: Any?] = [
            "name": try Input.required(form.name, tr("Name")), "gender": form.gender, "date_of_birth": form.born.map(Dates.ymd), "joining_date": Dates.ymd(form.joined),
            "phone": Input.optional(form.phone), "email": Input.optional(form.email), "address": Input.optional(form.address), "city": Input.optional(form.city), "state": Input.optional(form.state),
            "department_id": form.departmentId, "designation_id": form.designationId, "employment_type": form.employmentType,
            "bank_account_name": Input.optional(form.accountName), "bank_account_no": Input.optional(form.accountNumber), "bank_ifsc": Input.optional(form.ifsc), "bank_name": Input.optional(form.bankName),
            "pan": Input.optional(form.pan), "pf_number": Input.optional(form.pfNumber), "esi_number": Input.optional(form.esiNumber),
            "is_pf_applicable": form.hasPF, "is_esi_applicable": form.hasESI,
        ]
        if form.id != nil { fields["is_active"] = form.isActive }
        try await write("/employees", id: form.id, Self.json(fields))
    }

    public func delete(_ employee: Employee) async throws { try await remove("/employees/" + employee.id) }

    public static func label(_ salaryField: String) -> String {
        switch salaryField {
        case "basic": tr("Basic")
        case "hra": tr("HRA")
        case "da": tr("DA")
        case "conveyance": tr("Conveyance")
        case "medical": tr("Medical")
        case "special_allowance": tr("Special allowance")
        case "professional_tax": tr("Professional tax")
        case "tds_amount": tr("TDS")
        default: salaryField
        }
    }

    public func save(_ form: SalaryForm, of employee: Employee) async throws {
        try allow("payroll.edit")
        func amount(_ key: String, _ field: String, atMost high: Double = 9_999_999_999.99) throws -> Double {
            let amount = try Input.money(form.amounts[key] ?? "", field, emptyIs: 0)
            guard amount <= high else { throw Problem(text: tr("{field} can be at most {high}.", ["field": field, "high": rupees(high)])) }
            return amount
        }
        // Always numbers, never null
        var fields: [String: Any?] = ["effective_from": Dates.ymd(form.from)]
        for key in SalaryForm.earnings { fields[key] = try amount(key, Self.label(key)) }
        guard fields["basic"] as? Double != 0 else { throw Problem(text: tr("{field} must be above 0.", ["field": tr("Basic")])) }
        fields["professional_tax"] = try amount("professional_tax", tr("Professional tax"), atMost: 999_999.99)
        fields["tds_amount"] = try amount("tds_amount", tr("TDS"), atMost: 99_999_999.99)
        let extras = try form.components.compactMap { component -> [String: Any]? in
            let amount = try amount(component.id, component.name)
            return amount == 0 ? nil : ["definition_id": component.id, "name": component.name, "type": component.type, "amount": amount]
        }
        fields["custom_components"] = extras.isEmpty ? NSNull() : extras
        let body = try Self.json(fields)
        let path = "/employees/\(employee.id)/salary-structure"
        try await online { _ = try await $0.post(path, body) }
        // A salary that is not kept would leave the employee out of payroll without a word
        if let answer = try? await reach({ try await $0.get(path) }), let kept = try? JSONSerialization.jsonObject(with: answer) as? [String: Any], kept["data"] is NSNull {
            throw Problem(text: tr("The server did not keep this salary. Save it again."))
        }
    }

    public func advances(of employee: Employee) async throws -> Fetched<Advances> {
        try allow("payroll.view")
        return try await fetchAny(Advances.self, "/employees/\(employee.id)/advance-balance", [:])
    }

    public func payAdvance(to employee: Employee, from ledgerId: String?, amount: String, date: Date, description: String) async throws {
        try allow("payroll.edit")
        let amount = try Input.money(amount, tr("Amount"))
        guard amount > 0 else { throw Problem(text: tr("{field} must be above 0.", ["field": tr("Amount")])) }
        guard year(covering: date) != nil else { throw Problem(text: tr("No financial year covers this date.")) }
        let body = try Self.json(["payment_ledger_id": cashOrBank(ledgerId), "amount": amount, "advance_date": Dates.midnight(date), "description": Input.optional(description)])
        try await online { _ = try await $0.post("/employees/\(employee.id)/advance", body) }
    }

    private func cashOrBank(_ id: String?) throws -> String {
        guard let id, ledgers.contains(where: { $0.id == id && isCashOrBank($0) }) else { throw Problem(text: tr("Choose a cash or bank ledger.")) }
        return id
    }

    // MARK: Payroll runs

    /// Newest first.
    public func payrollRuns() async throws -> Fetched<[PayrollRun]> { try await all("/payroll-runs") }

    public func payrollRun(_ id: String) async throws -> Fetched<PayrollRun> {
        try allow("payroll.view")
        let answer = try await fetchAny(One<PayrollRun>.self, "/payroll-runs/\(id)", [:])
        var run = answer.value.data
        run.entries?.sort { ($0.employee?.name ?? "~").localizedStandardCompare($1.employee?.name ?? "~") == .orderedAscending }
        return Fetched(value: run, savedAt: answer.savedAt)
    }

    /// Gives the id of the new run.
    public func generatePayroll(month: Int, year: Int, workingDays: String, notes: String) async throws -> String {
        try allow("payroll.create")
        let days = try days(workingDays, tr("Working days"), 1...31)
        guard let first = Dates.date(ymd: String(format: "%04d-%02d-01", year, month)), self.year(covering: first) != nil else { throw Problem(text: tr("No financial year covers this date.")) }
        struct Made: Decodable, Sendable { var id: String }
        let body = try Self.json(["month": month, "year": year, "working_days": days, "notes": Input.optional(notes)])
        return try await online { try JSON.decoder.decode(One<Made>.self, from: try await $0.post("/payroll-runs/generate", body)).data.id }
    }

    private func days(_ text: String, _ field: String, _ range: ClosedRange<Int>) throws -> Int {
        guard let days = Int(try Input.required(text, field)) else { throw Problem(text: tr("{field} must be a whole number.", ["field": field])) }
        guard range.contains(days) else { throw Problem(text: tr("{field} must be between {low} and {high}.", ["field": field, "low": "\(range.lowerBound)", "high": "\(range.upperBound)"])) }
        return days
    }

    /// One after the other: at the same time the server's totals would be wrong.
    public func setPresentDays(_ text: String, for entryIds: Set<String>, in run: PayrollRun) async throws {
        try allow("payroll.edit")
        let days = try days(text, tr("Present days"), 0...run.workingDays)
        let entries = (run.entries ?? []).filter { entryIds.contains($0.id) && $0.employee != nil }
        guard !entries.isEmpty else { throw Problem(text: tr("Choose at least one employee.")) }
        let body = try Self.json(["present_days": days])
        try await online { api in
            for entry in entries where entry.presentDays != days { _ = try await api.send("PATCH", "/payroll-runs/\(run.id)/entries/\(entry.id)", body: body) }
        }
    }

    /// False when the server made no voucher.
    public func approve(_ run: PayrollRun) async throws -> Bool {
        try allow("payroll.edit")
        return try await online { try JSON.decoder.decode(One<PayrollRun>.self, from: try await $0.send("PATCH", "/payroll-runs/\(run.id)/approve")).data.voucherId != nil }
    }

    public func pay(_ entryIds: Set<String>, of run: PayrollRun, from ledgerId: String?) async throws {
        try allow("payroll.edit")
        let entries = (run.entries ?? []).filter { entryIds.contains($0.id) && $0.isPaid != true }
        guard !entries.isEmpty else { throw Problem(text: tr("Choose at least one employee.")) }
        guard entries.allSatisfy(\.canBePaid) else { throw Problem(text: tr("A net salary below 0 cannot be paid.")) }
        let body = try Self.json(["entry_ids": entries.map(\.id), "payment_ledger_id": cashOrBank(ledgerId)])
        try await online { _ = try await $0.send("PATCH", "/payroll-runs/\(run.id)/mark-paid", body: body) }
    }

    public func delete(_ run: PayrollRun) async throws { try await remove("/payroll-runs/" + run.id) }

    /// The PDF, in the temporary folder.
    public func payslip(of entry: PayrollRun.Entry, in run: PayrollRun) async throws -> URL {
        try allow("payroll.view")
        do {
            let pdf = try await reach { try await $0.get("/payroll-runs/\(run.id)/payslip/\(entry.employeeId)") }
            guard pdf.starts(with: API.pdf) else { throw Problem(text: tr("Something went wrong. Please try again.")) }
            let name = (entry.employee?.name ?? entry.employeeId).replacing(/[\/:\\]/, with: "-")
            let file = URL.temporaryDirectory.appending(path: "Payslip \(name.prefix(80)) \(run.year)-\(String(format: "%02d", run.month)).pdf")
            try pdf.write(to: file)
            return file
        } catch let error as APIError {
            throw problem(error)
        }
    }

    // MARK: Salary components

    public func salaryComponents() async throws -> Fetched<[SalaryComponent]> {
        try allow("payroll.view")
        let answer = try await fetchAny(One<[SalaryComponent]>.self, "/salary-component-definitions", [:])
        return Fetched(value: answer.value.data, savedAt: answer.savedAt)
    }

    /// `component` nil makes a new one.
    public func saveComponent(_ component: SalaryComponent?, name: String, isEarning: Bool, isActive: Bool) async throws {
        try allow(component == nil ? "payroll.create" : "payroll.edit")
        let name = try Input.required(name, tr("Name"))
        guard name.count <= 100 else { throw Problem(text: tr("{field} can have at most {count} characters.", ["field": tr("Name"), "count": "100"])) }
        var fields: [String: Any?] = ["name": name, "type": isEarning ? "earning" : "deduction"]
        if component != nil { fields["is_active"] = isActive }
        try await write("/salary-component-definitions", id: component?.id, Self.json(fields))
    }

    public func delete(_ component: SalaryComponent) async throws { try await remove("/salary-component-definitions/" + component.id) }

    /// Percent of the gross salary, by the names of the earnings and the ids of components.
    public func salarySplit() async throws -> Fetched<[String: Double]> {
        struct Settings: Decodable, Sendable {
            var split: String?
            private enum Keys: String, CodingKey { case split = "salaryDistributionPercentages" }
            // With no settings at all PHP sends []
            init(from decoder: Decoder) throws { split = try? decoder.container(keyedBy: Keys.self).decode(String.self, forKey: .split) }
        }
        try allow("payroll.view")
        let answer = try await fetchAny(One<Settings>.self, "/company-settings", [:])
        return Fetched(value: Self.split(answer.value.data.split), savedAt: answer.savedAt)
    }

    static func split(_ text: String?) -> [String: Double] {
        let all = text.flatMap { try? JSONSerialization.jsonObject(with: Data($0.utf8)) as? [String: Any] } ?? [:]
        return all.compactMapValues { ($0 as? NSNumber)?.doubleValue }.filter { $0.value > 0 }
    }

    public func saveSplit(_ percents: [String: String], components: [SalaryComponent]) async throws {
        try allow("payroll.edit")
        var split: [String: Double] = [:]
        for (key, label) in SalaryForm.earnings.map({ ($0, Self.label($0)) }) + components.map({ ($0.id, $0.name) }) {
            _ = try Input.percent(percents[key] ?? "", label)
            let percent = try Input.money(percents[key] ?? "", label, emptyIs: 0)
            if percent > 0 { split[key] = percent }
        }
        guard Money.sum(Array(split.values)) == 100 else { throw Problem(text: tr("The split must add up to 100%.")) }
        let text = String(decoding: try JSONSerialization.data(withJSONObject: split.mapValues { NSDecimalNumber(string: Input.text($0)) }, options: .sortedKeys), as: UTF8.self)
        let body = try Self.json(["settings": ["salary_distribution_percentages": text]])
        try await online { _ = try await $0.send("PUT", "/company-settings", body: body) }
    }

    /// While typing; what is not a number counts as 0.
    public static func total(of percents: [String: String], _ keys: [String]) -> Double { Money.sum(keys.map { Input.parse(percents[$0] ?? "") ?? 0 }) }

    /// 100 in equal parts; the last one takes the rest.
    public static func evenSplit(_ keys: [String]) -> [String: String] {
        guard !keys.isEmpty else { return [:] }
        let part = 10_000 / keys.count
        return Dictionary(uniqueKeysWithValues: keys.enumerated().map { ($1, Input.text(Double($0 == keys.count - 1 ? 10_000 - part * (keys.count - 1) : part) / 100)) })
    }
}
