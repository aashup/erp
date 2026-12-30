import Foundation
import Testing
@testable import ERPCore

/// Can be cut off from the server, or lose its answers.
final class Cable: Transport, @unchecked Sendable {
    enum State { case connected, unplugged, answersLost }
    var state = State.connected
    func send(_ request: URLRequest) async throws -> (Data, Int) {
        if state == .unplugged { throw URLError(.notConnectedToInternet) }
        let answer = try await Network().send(request)
        if state == .answersLost { throw URLError(.networkConnectionLost) }
        return answer
    }
}

/// Makes real bills, so only for a throwaway server with the demo data:
/// ERP_TEST_SERVER=http://127.0.0.1:8000 swift test --filter Live
@Suite(.enabled(if: ProcessInfo.processInfo.environment["ERP_TEST_SERVER"] != nil))
@MainActor struct Live {
    @Test func sellsOnlineOfflineAndWhenTheAnswerIsLost() async throws {
        let environment = ProcessInfo.processInfo.environment
        let cable = Cable()
        let engine = Engine(store: try Store(path: nil), transport: cable)
        try await engine.setServer(environment["ERP_TEST_SERVER"]!)
        try await engine.signIn(email: "admin@demo.com", password: "Aashu@123")
        await engine.sync()
        let item = try #require(engine.items.first { (engine.stock[$0.id] ?? 0) >= 10 })
        let before = engine.stock[item.id]!

        engine.addToCart(item)
        engine.cart.setQuantity(2, of: item.id)
        #expect(try await engine.checkout(.cash(tendered: engine.cart.totals.net)) == .sent)
        #expect(engine.lastBill?.invoiceNumber.hasPrefix("OFFLINE") == false)

        engine.addToCart(item)
        try await engine.hold()
        let held = try #require(try await engine.heldBills().first)
        #expect(!held.isLocal)
        try await engine.resume(held)
        #expect(engine.cart.quantity(of: item.id) == 1)

        // The server saves this one, but nobody hears of it
        cable.state = .answersLost
        let lost = engine.cart.id
        #expect(try await engine.checkout(.upi(reference: "test")) == .waiting)

        cable.state = .unplugged
        engine.addToCart(item)
        engine.cart.customer = try await engine.addCustomer(name: "Live \(UUID().uuidString.prefix(6))", phone: "9800000000")
        let net = engine.cart.totals.net
        #expect(try await engine.checkout(.split([Payment(.cash, 1), Payment(.lend, net - 1)])) == .waiting)
        let credit = engine.lastBill!.id
        #expect(engine.waiting.count == 3 && engine.stock[item.id] == before - 4)

        cable.state = .connected
        await engine.sync()
        #expect(engine.waiting.map(\.error) == [])
        await engine.sync()
        #expect(engine.stock[item.id] == before - 4) // the lost one was not counted twice
        #expect(engine.bills.filter { $0.id == lost }.count == 1)
        let sent = try #require(engine.bills.first { $0.id == credit })
        #expect(sent.grandTotal == net && sent.balanceDue == net - 1 && !sent.invoiceNumber.hasPrefix("OFFLINE"))
        #expect(await engine.complete(sent).lines?.first?.item?.name == item.name)
        try await engine.signOut()
    }

    @Test func buysOfflineReceivesAnOrderAndCancels() async throws {
        let cable = Cable()
        let engine = Engine(store: try Store(path: nil), transport: cable)
        try await engine.setServer(ProcessInfo.processInfo.environment["ERP_TEST_SERVER"]!)
        try await engine.signIn(email: "admin@demo.com", password: "Aashu@123")
        await engine.sync()

        // An item of our own, so that nobody else changes its stock
        var form = ItemForm()
        let tag = UUID().uuidString.prefix(8), unit = engine.measures[0].value, box = engine.measures[1].value
        (form.name, form.unit, form.purchasePrice, form.reorderLevel, form.isBatchTracked) = ("Live \(tag)", unit, "10", "5", true)
        form.units = [.init()]
        (form.units[0].unit, form.units[0].factor, form.units[0].isDefaultPurchase) = (box, "12", true)
        try await engine.saveItem(form)
        let item = try #require(engine.allItems.first { $0.name == form.name })
        #expect(engine.units(of: item.id).map(\.factor) == [1, 12])

        // Everything new, without a connection
        cable.state = .unplugged
        let vendor = try await engine.addVendor(name: "Vendor \(tag)", phone: "", gstin: "")
        let batch = try await engine.saveBatch(itemId: item.id, number: "B-\(tag)", made: nil, expires: Dates.date(ymd: "2028-01-31"), purchasePrice: "", sellingPrice: "")
        func buy(_ quantity: String) {
            engine.newPurchase(.invoice)
            engine.choose(vendor: vendor)
            engine.choose(item: item, line: engine.purchaseForm!.lines[0].id)
            engine.purchaseForm!.lines[0].batchId = batch
            engine.purchaseForm!.lines[0].quantity = quantity
        }
        buy("2")
        let total = engine.purchaseForm!.totals.total, id = engine.purchaseForm!.id
        #expect(try await engine.savePurchase() == .waiting)
        #expect(engine.waiting.count == 3 && engine.itemStock[item.id] == 24 && engine.batchStock[batch] == 24)
        cable.state = .connected
        await engine.sync()
        #expect(engine.waiting.map(\.error) == [])
        await engine.sync()
        let invoice = try #require(engine.purchases.first { $0.id == id })
        #expect(invoice.grandTotal == total && !invoice.invoiceNumber.hasPrefix("OFFLINE") && invoice.date.map(Dates.ymd) == Dates.ymd(Date()))
        #expect(engine.itemStock[item.id] == 24 && engine.batchStock[batch] == 24)

        // Saved by the server, unheard here, sent again: still one
        buy("1")
        cable.state = .answersLost
        #expect(try await engine.savePurchase() == .waiting)
        cable.state = .connected
        await engine.sync()
        await engine.sync()
        #expect(engine.waiting.isEmpty && engine.itemStock[item.id] == 36)

        try await engine.cancel(invoice)
        #expect(engine.itemStock[item.id] == 12 && engine.purchases.first { $0.id == id }?.status == "cancelled")

        engine.newPurchase(.order)
        engine.choose(vendor: vendor)
        engine.choose(item: item, line: engine.purchaseForm!.lines[0].id)
        engine.purchaseForm!.lines[0].quantity = "5"
        #expect(try await engine.savePurchase() == .sent)
        func order() throws -> PurchaseOrder { try #require(engine.orders.first { $0.partyId == vendor.id }) }
        #expect(try order().status == "draft" && order().grandTotal == 59)
        try await engine.setStatus("confirmed", of: order())
        let line = try #require(await engine.lines(of: order()).first)
        try await engine.receive(order(), lines: [line], quantities: [line.id: "2"], on: Date(), notes: "")
        #expect(try order().status == "partially_received" && engine.itemStock[item.id] == 14)
        #expect(try await engine.lines(of: order()).first?.pending == 3)

        var entry = StockEntry()
        (entry.kind, entry.item, entry.batchId, entry.godownId, entry.toGodownId) = (.transfer, item, batch, engine.godown?.id, engine.godowns.first { $0.id != engine.godown?.id }?.id)
        (entry.quantity, entry.rate) = ("4", "10")
        try await engine.save(entry)
        #expect(engine.stock[item.id] == 10 && engine.itemStock[item.id] == 14)
        (entry.kind, entry.isReduction, entry.quantity, entry.narration) = (.adjustment, true, "1", "broken")
        try await engine.save(entry)
        #expect(engine.stock[item.id] == 9)
        let types = Set(try await engine.movements(item: item.id, type: nil, page: 1).data.map(\.type))
        #expect(types == ["purchase", "purchase_reversal", "transfer_in", "transfer_out", "adjustment"])

        // Batches in use stay, unused ones go
        await #expect(throws: Problem.self) { try await engine.deleteBatch(try #require(engine.batch(batch))) }
        let unused = try await engine.saveBatch(itemId: item.id, number: "U-\(tag)", made: nil, expires: nil, purchasePrice: "", sellingPrice: "")
        try await engine.deleteBatch(try #require(engine.batch(unused)))
        await engine.sync()
        #expect(engine.batch(unused) == nil && engine.batch(batch) != nil)

        // An emptied field is emptied on the server too
        form = ItemForm(try #require(engine.item(item.id)), units: engine.alternateUnits[item.id] ?? [])
        (form.purchasePrice, form.isActive, form.units) = ("", false, [])
        try await engine.saveItem(form)
        #expect(engine.item(item.id)?.purchasePrice == 0 && engine.item(item.id)?.isActive == false && !engine.items.contains { $0.id == item.id })
        #expect(engine.units(of: item.id).count == 1)
        try await engine.signOut()
    }

    @Test func keepsTheBooks() async throws {
        let cable = Cable()
        let engine = Engine(store: try Store(path: nil), transport: cable)
        try await engine.setServer(ProcessInfo.processInfo.environment["ERP_TEST_SERVER"]!)
        try await engine.signIn(email: "admin@demo.com", password: "Aashu@123")
        await engine.sync()
        let tag = String(UUID().uuidString.prefix(8))

        // A ledger made offline, then used
        cable.state = .unplugged
        var ledger = LedgerForm()
        (ledger.name, ledger.groupId, ledger.opening) = ("Live \(tag)", engine.accountGroups.first { $0.name == "Investments" }?.id, "100.25")
        try await engine.save(ledger)
        let own = try #require(engine.ledgers.first { $0.name == ledger.name })
        cable.state = .connected
        await engine.sync()
        #expect(engine.waiting.map(\.error) == [])
        let cash = try #require(engine.ledgers.first { $0.systemKey == "cash" })
        var form = VoucherForm(.payment)
        form.mainId = cash.id
        (form.lines[0].ledgerId, form.lines[0].amount) = (own.id, "49.75")
        let number = try await engine.save(form)
        #expect(await engine.balance(of: own.id) == 150)
        let book = try await engine.statement(of: own.id).value
        #expect(book.opening == 100.25 && book.closing == 150 && book.entries.map(\.voucherNumber) == [number])
        #expect(book.entries.first?.date.map(Dates.ymd) == Dates.ymd(Date()))
        let voucher = try await engine.voucher(try #require(book.entries.first?.voucherId)).value
        #expect(voucher.lines?.count == 2 && voucher.amount == 49.75 && voucher.lines?.allSatisfy { $0.ledger?.group != nil } == true)
        #expect(try await engine.vouchers(type: "payment", search: number, page: 1).value.data.map(\.id) == [voucher.id])
        await #expect(throws: Problem.self) { try await engine.delete(own) } // it has entries

        // An edit sent through the push keeps the other fields
        ledger = LedgerForm(engine.ledgers.first { $0.id == own.id }!)
        ledger.alias = "A \(tag)"
        try await engine.save(ledger)
        await engine.sync()
        #expect(engine.ledgers.first { $0.id == own.id }?.alias == ledger.alias && engine.ledgers.first { $0.id == own.id }?.openingBalance == 100.25)

        // Bill and receipt made offline: the receipt goes after the bill, once, though the answer was lost
        cable.state = .unplugged
        let item = try #require(engine.items.first { $0.sellingPrice > 1 })
        engine.addToCart(item)
        engine.cart.customer = try await engine.addCustomer(name: "Buyer \(tag)", phone: "")
        let customer = engine.cart.customer!, net = engine.cart.totals.net, bill = engine.cart.id
        try await engine.checkout(.credit)
        var receipt = PaymentForm(isReceipt: true, party: customer, invoice: await engine.unpaid(by: customer, isReceipt: true).first)
        #expect(receipt.amount == Input.text(net))
        receipt.amount = "1"
        #expect(try await engine.save(receipt) == .waiting)
        cable.state = .connected
        await engine.sync()
        #expect(engine.waiting.map(\.error) == [])
        await engine.sync()
        #expect(engine.bills.first { $0.id == bill }?.balanceDue == net - 1)
        var second = PaymentForm(isReceipt: true, party: customer, invoice: await engine.unpaid(by: customer, isReceipt: true).first)
        (second.amount, second.mode, second.bankName) = ("0.5", "upi", "Test bank")
        cable.state = .answersLost
        #expect(try await engine.save(second) == .waiting)
        cable.state = .connected
        await engine.sync()
        await engine.sync()
        #expect(engine.waiting.isEmpty && engine.bills.first { $0.id == bill }?.balanceDue == net - 1.5)
        engine.period = .days(Date(), Date())
        let paid = try await engine.payments(type: "receipt", search: "", page: 1).value.data.filter { $0.party?.name == customer.name }
        #expect(paid.map(\.amount).sorted() == [0.5, 1])
        try await engine.delete(try #require(paid.first { $0.id == second.id }))
        #expect(engine.bills.first { $0.id == bill }?.balanceDue == net - 1)

        // Every report, for days and for the year
        for period in [Period?.none, .days(Date(), Date())] {
            engine.period = period
            #expect(try await engine.cashBook().value.entries.contains { $0.voucherNumber == number })
            #expect(try await engine.dayBook().value.data.contains { $0.id == voucher.id && $0.lines.count == 2 && $0.totalDebit == 49.75 })
            let trial = try await engine.trialBalance().value, tree = AccountNode.byType(trial.data)
            #expect(trial.data.first { $0.accountId == own.id }?.closingDebit == 150)
            let sums = AccountNode.Sums(of: tree.map(\.sums))
            #expect(abs(sums.closingDebit - trial.summary.totalDebit) < 0.01 && abs(sums.closingCredit - trial.summary.totalCredit) < 0.01)
            let profit = try await engine.profitAndLoss().value
            #expect(abs(AccountNode.Sums(of: AccountNode.tree(profit.data, types: ["income"]).map(\.sums)).amount - profit.summary.totalIncome) < 0.01)
            #expect(abs(AccountNode.Sums(of: AccountNode.tree(profit.data, types: ["expense"]).map(\.sums)).amount - profit.summary.totalExpense) < 0.01)
            let sheet = try await engine.balanceSheet().value
            let assets = AccountNode.Sums(of: AccountNode.tree(sheet.data, types: ["asset"]).map(\.sums)), others = AccountNode.Sums(of: AccountNode.tree(sheet.data, types: ["liability", "equity"]).map(\.sums))
            #expect(abs(assets.closingDebit - assets.closingCredit - sheet.summary.totalAssets) < 0.01)
            #expect(abs(others.closingCredit - others.closingDebit - sheet.summary.totalLiabilitiesEquity) < 0.01)
        }
        let banks = try await engine.bankBook(nil).value
        #expect(try await engine.bankBook(banks.banks.last?.id).value.head?.id == banks.banks.last?.id && banks.banks.count > 1)

        try await engine.saveGroup(nil, name: "Group \(tag)", code: tag, type: "asset", parentId: own.groupId, isCredit: false, isActive: true)
        let group = try #require(engine.accountGroups.first { $0.code == tag })
        #expect(group.type == "asset" && engine.canDelete(group))
        try await engine.saveGroup(group, name: "Renamed \(tag)", code: "", type: "", parentId: nil, isCredit: false, isActive: false)
        #expect(engine.accountGroups.first { $0.id == group.id }?.name == "Renamed \(tag)")
        try await engine.delete(group)
        #expect(!engine.accountGroups.contains { $0.id == group.id })

        engine.period = nil
        #expect(try await engine.auditModules().contains { $0.key == "ledger" })
        let trail = try await engine.auditTrail(module: "ledger", event: "updated", search: tag, page: 1).value.data
        #expect(trail.contains { $0.changes.contains { $0.field == "alias" && $0.after == ledger.alias } })
        cable.state = .unplugged
        #expect(try await engine.trialBalance().savedAt != nil)
        try await engine.signOut()
    }

    @Test func paysSalaries() async throws {
        let engine = Engine(store: try Store(path: nil), transport: Cable())
        try await engine.setServer(ProcessInfo.processInfo.environment["ERP_TEST_SERVER"]!)
        try await engine.signIn(email: "admin@demo.com", password: "Aashu@123")
        await engine.sync()
        let tag = String(UUID().uuidString.prefix(8))

        try await engine.saveDepartment(nil, isDesignation: false, name: "Dep \(tag)", departmentId: nil, isActive: true)
        let department = try #require(try await engine.departments().value.first { $0.name == "Dep \(tag)" })
        try await engine.saveDepartment(nil, isDesignation: true, name: "Des \(tag)", departmentId: department.id, isActive: true)
        #expect(try await engine.designations().value.first { $0.name == "Des \(tag)" }?.departmentId == department.id)
        try await engine.saveComponent(nil, name: "Loan \(tag)", isEarning: false, isActive: true)
        let loan = try #require(try await engine.salaryComponents().value.first { $0.name == "Loan \(tag)" })
        try await engine.saveSplit(["basic": "60", "hra": "40"], components: [])
        let split = try await engine.salarySplit().value
        #expect(split == ["basic": 60, "hra": 40])

        var people: [Employee] = []
        for name in ["A \(tag)", "B \(tag)"] {
            var form = EmployeeForm()
            (form.name, form.departmentId, form.city) = (name, department.id, "Agra")
            form.joined = Dates.date(ymd: "2026-04-01")!
            try await engine.save(form)
            let employee = try #require(try await engine.employees().value.first { $0.name == name })
            #expect(employee.department?.name == department.name && employee.salaryStructure == nil && employee.joined.map(Dates.ymd) == "2026-04-01")
            #expect(engine.ledgers.contains { $0.name == name && $0.isFixed }) // the server makes one
            var salary = SalaryForm(nil, components: [loan])
            salary.fill(total: "15000.50", split: split)
            salary.amounts["professional_tax"] = "200"
            if name.hasPrefix("A") { salary.amounts[loan.id] = "500" }
            try await engine.save(salary, of: employee)
            // The one saved last counts, also when it starts earlier or on the same day
            for days in [-1.0, -1, 1, 0] {
                salary.from = Date().addingTimeInterval(days * 86400)
                try await engine.save(salary, of: employee)
            }
            people.append(try #require(try await engine.employees().value.first { $0.name == name }))
            #expect(people.last?.salaryStructure?.gross == 15000.5)
        }
        var edit = EmployeeForm(people[0])
        edit.phone = "98"
        try await engine.save(edit)
        #expect(try await engine.employees().value.first { $0.id == edit.id }?.city == "Agra")

        let cash = try #require(engine.ledgers.first { $0.systemKey == "cash" }).id
        try await engine.payAdvance(to: people[0], from: cash, amount: "250.50", date: Date(), description: "Test")
        let advances = try await engine.advances(of: people[0]).value
        #expect(advances.outstanding == 250.5 && advances.vouchers.first?.date.map(Dates.ymd) == Dates.ymd(Date()))

        // Runs that are approved stay, so the next free month
        var made: String?
        for (year, month) in (4...12).map({ (2026, $0) }) + (1...3).map({ (2027, $0) }) where made == nil {
            made = try? await engine.generatePayroll(month: month, year: year, workingDays: "26", notes: tag)
        }
        var id = try #require(made, "every month of the test server is used")
        var run = try await engine.payrollRun(id).value
        // A deleted draft can be generated again
        try await engine.delete(run)
        id = try await engine.generatePayroll(month: run.month, year: run.year, workingDays: "26", notes: tag)
        run = try await engine.payrollRun(id).value
        let mine = Set((run.entries ?? []).filter { people.map(\.id).contains($0.employeeId) }.map(\.id))
        #expect(mine.count == 2 && run.status == "draft" && run.notes == tag)
        try await engine.setPresentDays("13", for: mine, in: run)
        run = try await engine.payrollRun(id).value
        #expect(run.entries?.filter { mine.contains($0.id) }.allSatisfy { $0.presentDays == 13 && $0.grossSalary == 7500.25 } == true)
        #expect(run.totalNet == Money.sum((run.entries ?? []).map(\.netSalary)))
        #expect(try await engine.approve(run))
        run = try await engine.payrollRun(id).value
        // Balanced, though there is a deduction component
        let voucher = try await engine.voucher(try #require(run.voucher?.id)).value, lines = voucher.lines ?? []
        #expect(Money.sum([Money.sum(lines.map(\.debit)), -Money.sum(lines.map(\.credit))]) == 0)
        let one = try #require(mine.first)
        try await engine.pay([one], of: run, from: cash)
        run = try await engine.payrollRun(id).value
        #expect(run.status == "approved" && run.payments.count == 1 && run.entries?.first { $0.id == one }?.isPaid == true)
        await #expect(throws: Problem.self) { try await engine.pay([one], of: run, from: cash) }
        try await engine.pay(Set((run.entries ?? []).filter(\.canBePaid).map(\.id)), of: run, from: cash)
        run = try await engine.payrollRun(id).value
        #expect(run.status == "paid" && run.payments.count == 2)
        let slip = try await engine.payslip(of: try #require(run.entries?.first), in: run)
        #expect(try Data(contentsOf: slip).count > 1000)
        try FileManager.default.removeItem(at: slip)
        await #expect(throws: Problem.self) { try await engine.delete(run) }

        // Out of the way of the next test
        for person in people { var form = EmployeeForm(person); form.isActive = false; try await engine.save(form) }
        try await engine.delete(loan)
        try await engine.deleteDepartment(department, isDesignation: false)
        #expect(try await engine.employees().value.first { $0.id == people[0].id }?.department == nil)
        #expect(try await engine.payrollRuns().value.contains { $0.id == id })
        try await engine.signOut()
    }
}
