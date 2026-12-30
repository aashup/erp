import Foundation
import Testing
@testable import ERPCore

nonisolated(unsafe) private let extra: [String: Any] = [
    "financial_years": [["id": "y26", "label": "2026-27", "start_date": "2026-04-01T00:00:00.000000Z", "end_date": "2027-03-31T00:00:00.000000Z", "is_current": true]],
    "accounting_groups": [["id": "cashg", "name": "Cash-in-hand", "type": "asset", "system_key": "cash_account"], ["id": "exp", "name": "Expenses", "type": "expense"]],
    "ledgers": [["id": "cash", "name": "Cash", "group_id": "cashg"], ["id": "rent", "name": "Rent", "group_id": "exp"]],
]

private func serving(_ permissions: [String] = ["view", "create", "edit", "delete"].map { "payroll.\($0)" }, _ answer: @escaping FakeServer.Answer = { _, _, _ in (200, ["data": ["id": "new"]]) }) -> FakeServer.Answer {
    { method, path, body in
        if path == "/login" { return (200, ["data": ["user": ["id": "u", "company_id": "c1", "name": "A", "email": "a@b.c"], "permissions": permissions, "token": "t"]]) }
        if path.hasPrefix("/sync/pull") { return (200, ["data": path.contains("last_synced_at") ? [:] : extra, "synced_at": "2026-12-30T10:00:00.000000Z", "has_more": false, "next_cursor": NSNull()]) }
        if path == "/company-settings", method == "GET" { return (200, ["data": [:]]) }
        return try answer(method, path, body)
    }
}

@MainActor private func problem(_ work: () async throws -> Void) async -> String? {
    do { try await work(); return nil } catch { return (error as? Problem)?.text ?? "\(error)" }
}

private func decode<T: Decodable>(_ json: Any) throws -> T { try JSON.decoder.decode(T.self, from: JSONSerialization.data(withJSONObject: json)) }

private func entry(_ id: String, net: Double, days: Int = 26, paid: Bool = false) -> [String: Any] {
    ["id": id, "employee_id": "e-\(id)", "present_days": days, "net_salary": "\(net)", "is_paid": paid, "employee": ["name": id]]
}

private func run(_ entries: [[String: Any]], status: String = "draft") throws -> PayrollRun {
    try decode(["id": "r", "month": 12, "year": 2026, "working_days": 26, "status": status, "entries": entries])
}

private let person = #"{"id": "e", "name": "Asha", "joining_date": "2026-04-01T00:00:00.000000Z", "department_id": "gone", "department": null, "is_active": false, "email": null}"#

@Suite @MainActor struct Payroll {
    @Test func anEmployeeIsSentWithoutLosingAnything() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        var form = EmployeeForm(try JSON.decoder.decode(Employee.self, from: Data(person.utf8)))
        #expect(form.departmentId == nil && !form.isActive && Dates.ymd(form.joined) == "2026-04-01")
        form.city = " Agra "
        try await engine.save(form)
        let sent = try #require(server.bodies("PUT /employees/e").first)
        #expect(sent["city"] as? String == "Agra" && sent["email"] is NSNull && sent["department_id"] is NSNull && sent["is_active"] as? Bool == false)
        #expect(sent["employment_type"] as? String == "permanent" && sent["joining_date"] as? String == "2026-04-01" && sent.count == 22)
        form = EmployeeForm()
        #expect(await problem { try await engine.save(form) } == "Name is required.")
        form.name = "B"
        try await engine.save(form)
        #expect(server.bodies("POST /employees").first?["is_active"] == nil)
        try await engine.saveDepartment(nil, isDesignation: true, name: "Clerk", departmentId: nil, isActive: true)
        #expect(server.bodies("POST /designations").first?["department_id"] is NSNull)
    }

    @Test func salaryAmountsAreNeverNull() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        let employee = try JSON.decoder.decode(Employee.self, from: Data(person.utf8))
        let salary: Salary = try decode(["effective_from": "2026-04-01T00:00:00.000000Z", "basic": "10000.00", "hra": "4000.50", "tds_amount": "100.00",
                                         "custom_components": [["definition_id": "food", "name": "Food", "type": "earning", "amount": 1000], ["definition_id": "lost", "name": "Loan", "type": "deduction", "amount": 500]]])
        #expect(salary.gross == 15000.5)
        let components: [SalaryComponent] = try decode([["id": "food", "name": "Food", "type": "earning", "is_active": false], ["id": "old", "name": "Old", "type": "earning", "is_active": false], ["id": "new", "name": "New", "type": "deduction", "is_active": true]])
        var form = SalaryForm(salary, components: components)
        #expect(form.components.map(\.id) == ["food", "new", "lost"] && form.gross == 15000.5 && form.fixedDeductions == 600)
        form.amounts["lost"] = ""
        try await engine.save(form, of: employee)
        let sent = try #require(server.bodies("POST /employees/e/salary-structure").first)
        #expect(sent["hra"] as? Double == 4000.5 && sent["da"] as? Double == 0 && sent["professional_tax"] as? Double == 0 && sent["effective_from"] as? String == Dates.ymd(max(Date(), Dates.date(ymd: "2026-04-02")!)))
        #expect((sent["custom_components"] as? [[String: Any]])?.map { $0["definition_id"] as? String } == ["food"])
        form.amounts = ["basic": "5"]
        try await engine.save(form, of: employee)
        #expect(server.bodies("POST /employees/e/salary-structure").last?["custom_components"] is NSNull)

        for (key, amount, text) in [("basic", "0", "Basic must be above 0."), ("hra", "1.005", "HRA can have at most 2 decimals."), ("food", "x", "Food must be a number."),
                                    ("professional_tax", "1000000", "Professional tax can be at most ₹9,99,999.99.")] {
            var wrong = form
            wrong.amounts[key] = amount
            #expect(await problem { try await engine.save(wrong, of: employee) } == text)
        }
        #expect(server.bodies("POST /employees/e/salary-structure").count == 2)
    }

    @Test func aSalaryTheServerLostIsReported() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server), employee = try JSON.decoder.decode(Employee.self, from: Data(person.utf8))
        server.now(serving { method, _, _ in (200, ["data": method == "GET" ? NSNull() as Any : ["id": "s"]]) })
        var form = SalaryForm(nil, components: [])
        form.amounts["basic"] = "5"
        #expect(await problem { try await engine.save(form, of: employee) }?.hasPrefix("The server did not keep this salary") == true)
    }

    @Test func aTotalIsSplitToThePaisa() throws {
        var form = SalaryForm(nil, components: try decode([["id": "food", "name": "Food", "type": "earning"], ["id": "loan", "name": "Loan", "type": "deduction"]]))
        form.amounts = ["loan": "7", "da": "9"]
        form.fill(total: "100.10", split: ["basic": 50, "hra": 33.35, "food": 16.65])
        #expect(form.amounts == ["basic": "50.05", "hra": "33.38", "food": "16.67", "loan": "7", "da": "", "conveyance": "", "medical": "", "special_allowance": ""])
        #expect(Engine.split(#"{"basic": 50, "hra": 12.5, "x": "a", "da": 0}"#) == ["basic": 50, "hra": 12.5])
        #expect(Engine.split("broken").isEmpty && Engine.split(nil).isEmpty)
        #expect(Engine.evenSplit(["a", "b", "c"]) == ["a": "33.33", "b": "33.33", "c": "33.34"])
    }

    @Test func theSplitIsExactlyOneHundred() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        #expect(await problem { try await engine.saveSplit(["basic": "50", "hra": "49.99"], components: []) } == "The split must add up to 100%.")
        #expect(await problem { try await engine.saveSplit(["basic": "101"], components: []) } == "Basic must be between 0 and 100.")
        try await engine.saveSplit(["basic": "33.3", "hra": "33.3", "da": "33.4", "medical": "0"], components: [])
        let text = (server.bodies("PUT /company-settings").first?["settings"] as? [String: String])?["salary_distribution_percentages"]
        #expect(text == #"{"basic":33.3,"da":33.4,"hra":33.3}"#)
        #expect(try await engine.salarySplit().value.isEmpty)
    }

    @Test func otherDeductionsAreTheComponents() throws {
        let run: PayrollRun = try decode(["id": "r", "month": 12, "year": 2026, "working_days": 26, "status": "draft", "entries": [
            ["id": "a", "employee_id": "a", "present_days": 1, "net_salary": "5", "custom_components": [["definition_id": "l", "name": "Loan", "type": "deduction", "amount": 500], ["definition_id": "f", "name": "Food", "type": "earning", "amount": 1000]]],
            ["id": "b", "employee_id": "b", "present_days": 1, "net_salary": "5", "custom_components": NSNull()]]])
        #expect(run.entries?.map(\.otherDeductions) == [500, 0])
    }

    @Test func daysAreSetOneAfterTheOther() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server), run = try run([entry("a", net: 1), entry("b", net: 1), entry("c", net: 1, days: 20), entry("d", net: 1)])
        for (text, answer) in [("27", "Present days must be between 0 and 26."), ("1.5", "Present days must be a whole number."), ("", "Present days is required.")] {
            #expect(await problem { try await engine.setPresentDays(text, for: ["a"], in: run) } == answer)
        }
        #expect(await problem { try await engine.setPresentDays("1", for: [], in: run) } == "Choose at least one employee.")
        try await engine.setPresentDays("20", for: ["a", "b", "c"], in: run)
        #expect(server.log.filter { $0.hasPrefix("PATCH") } == ["PATCH /payroll-runs/r/entries/a", "PATCH /payroll-runs/r/entries/b"])
        #expect(server.bodies("PATCH /payroll-runs/r/entries/a").first?["present_days"] as? Int == 20)

        // Stops at the first failure, and the pages read again
        let before = engine.changes
        server.now(serving { _, path, _ in if path.hasSuffix("/b") { return (422, ["message": "no"]) }; return (200, ["data": [:]]) })
        #expect(await problem { try await engine.setPresentDays("5", for: ["a", "b", "d"], in: run) } == "no")
        #expect(server.log.filter { $0.hasPrefix("PATCH") }.count == 2 && engine.changes == before + 1)
    }

    @Test func onlyUnpaidSalariesArePaid() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        let run = try run([entry("a", net: 10), entry("b", net: 0), entry("c", net: 5, paid: true), entry("d", net: -1)], status: "approved")
        #expect(run.entries?.filter(\.canBePaid).map(\.id) == ["a", "b"])
        #expect(await problem { try await engine.pay(["a", "d"], of: run, from: "cash") } == "A net salary below 0 cannot be paid.")
        #expect(await problem { try await engine.pay(["c"], of: run, from: "cash") } == "Choose at least one employee.")
        #expect(await problem { try await engine.pay(["a"], of: run, from: "rent") } == "Choose a cash or bank ledger.")
        try await engine.pay(["a", "b", "c"], of: run, from: "cash")
        let sent = server.bodies("PATCH /payroll-runs/r/mark-paid")
        #expect(sent.count == 1 && sent[0]["entry_ids"] as? [String] == ["a", "b"] && sent[0]["payment_ledger_id"] as? String == "cash")
    }

    @Test func approvingSaysWhenThereIsNoVoucher() async throws {
        func answer(_ voucher: Any) -> FakeServer.Answer { serving { _, _, _ in (200, ["data": ["id": "r", "month": 1, "year": 2026, "working_days": 1, "status": "approved", "voucher_id": voucher]]) } }
        let server = FakeServer(answer("v")), engine = try await signedIn(server), run = try run([entry("a", net: 1)])
        #expect(try await engine.approve(run))
        server.now(answer(NSNull()))
        #expect(try await !engine.approve(run))
    }

    @Test func aPayslipIsAPDF() async throws {
        let server = FakeServer(serving { _, _, _ in (200, "%PDF-1.7 x") }), engine = try await signedIn(server), run = try decode(["id": "r", "month": 4, "year": 2026, "working_days": 26, "status": "draft",
            "entries": [["id": "a", "employee_id": "e", "present_days": 1, "net_salary": 1, "employee": ["name": "A/../B"]]]]) as PayrollRun
        let file = try await engine.payslip(of: run.entries![0], in: run)
        #expect(file.lastPathComponent == "Payslip A-..-B 2026-04.pdf" && engine.isOnline)
        try FileManager.default.removeItem(at: file)
        server.now(serving { _, _, _ in (200, "<html>Welcome to our Wi-Fi") })
        #expect(await problem { _ = try await engine.payslip(of: run.entries![0], in: run) } == "Cannot reach the server. You may be offline.")
    }

    @Test func aRunNeedsAFinancialYear() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        #expect(await problem { _ = try await engine.generatePayroll(month: 3, year: 2026, workingDays: "26", notes: "") } == "No financial year covers this date.")
        #expect(await problem { _ = try await engine.generatePayroll(month: 4, year: 2026, workingDays: "32", notes: "") } == "Working days must be between 1 and 31.")
        #expect(try await engine.generatePayroll(month: 4, year: 2026, workingDays: "26", notes: " ") == "new")
        #expect(server.bodies("POST /payroll-runs/generate").first?["notes"] is NSNull)
        let employee = try JSON.decoder.decode(Employee.self, from: Data(person.utf8))
        #expect(await problem { try await engine.payAdvance(to: employee, from: "cash", amount: "5", date: Dates.date(ymd: "2020-01-01")!, description: "") } == "No financial year covers this date.")
        try await engine.payAdvance(to: employee, from: "cash", amount: "5", date: Dates.date(ymd: "2026-12-30")!, description: "")
        #expect(server.bodies("POST /employees/e/advance").first?["advance_date"] as? String == "2026-12-29T18:30:00Z")
    }

    @Test func nothingIsKeptForLater() async throws {
        let server = FakeServer(serving()), engine = try await signedIn(server)
        server.now(offline)
        var form = EmployeeForm()
        form.name = "A"
        #expect(await problem { try await engine.save(form) }?.contains("may already have saved") == true)
        #expect(await problem { try await engine.save(form) } == "Needs a connection.")
        #expect(engine.waiting.isEmpty)
    }

    @Test func allPagesAreReadAndKept() async throws {
        let server = FakeServer(serving { _, path, _ in
            let page = path.contains("page=2&") ? 2 : 1
            return (200, ["data": [["id": "\(page)", "name": page == 1 ? "Z" : "A"]], "current_page": page, "last_page": 2])
        })
        let engine = try await signedIn(server)
        #expect(try await engine.employees().value.map(\.name) == ["A", "Z"])
        server.now(offline)
        let kept = try await engine.employees()
        #expect(kept.savedAt != nil && kept.value.count == 2)
    }

    @Test func eachActionNeedsItsPermission() async throws {
        let engine = try await signedIn(FakeServer(serving(["payroll.view"]))), refused = "You don't have permission for this.", run = try run([entry("a", net: 1)])
        #expect(await problem { try await engine.save(EmployeeForm()) } == refused)
        #expect(await problem { _ = try await engine.approve(run) } == refused)
        #expect(await problem { try await engine.pay(["a"], of: run, from: "cash") } == refused)
        #expect(await problem { try await engine.delete(run) } == refused)
        #expect(await problem { try await engine.saveSplit(["basic": "100"], components: []) } == refused)
        let none = try await signedIn(FakeServer(serving([])))
        #expect(await problem { _ = try await none.employees() } == refused)
    }
}
