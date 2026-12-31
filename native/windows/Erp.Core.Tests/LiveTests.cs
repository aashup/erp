using Erp.Core;

namespace Erp.Core.Tests;

/// <summary>Runs only against a test server named in ERP_TEST_SERVER: it makes real bills there.</summary>
public class LiveTests
{
    [Fact]
    public async Task Sells_online_and_offline_on_a_real_server()
    {
        if (Environment.GetEnvironmentVariable("ERP_TEST_SERVER") is not { } server) return;
        Texts.IsHindi = false;
        var path = Path.GetTempFileName();
        using var store = new Store(path);
        var wire = new Wire();
        // Set directly: the name of a container is not an address the sign-in page allows
        store["server"] = server;
        var erp = new ErpSession(store, wire, t => t, t => t);

        var wrong = await Assert.ThrowsAsync<RefusedException>(() => erp.SignIn("admin@demo.com", "wrong"));
        Assert.Equal("The provided credentials are incorrect.", wrong.Message);
        await erp.SignIn("admin@demo.com", "Aashu@123");
        await erp.Sync();
        var item = erp.Catalogue!.Items.First(i => erp.Catalogue.Stock(i.Id) > 5 && i.SellingPrice > 0);
        var stock = erp.Catalogue.Stock(item.Id);

        // Online
        erp.Cart.Add(item);
        var net = erp.Cart.Totals.Net;
        var sale = await erp.Checkout(Payment.Cash(net, net)!);
        Assert.False(sale.Queued);
        Assert.Equal(net, sale.Bill.GrandTotal);
        Assert.Equal(item.Name, sale.Bill.Lines![0].Item!.Name);

        await erp.Sync(); // the one the sale started

        // Offline, with a new customer, partly on credit
        wire.Cut = true;
        var customer = await erp.AddCustomer("Test " + Guid.NewGuid(), "9812345670");
        erp.Cart.Customer = customer;
        erp.Cart.Add(item);
        var rest = erp.Cart.Totals.Net - 1;
        Assert.True((await erp.Checkout(Payment.Split(rest + 1, [new("cash", 1, null), new("lend", rest, null)])!)).Queued);
        Assert.Equal(2, erp.Waiting().Count);

        // The server gets the bill but its answer is lost
        wire.Cut = false;
        wire.LoseAnswer = true;
        await Assert.ThrowsAsync<UnreachableException>(erp.Sync);
        Assert.Single(erp.Waiting());
        wire.LoseAnswer = false;
        await erp.Sync();
        Assert.All(erp.Waiting(), w => Assert.Fail(w.Error));
        var bill = Assert.Single(erp.Bills(), b => b.PartyId == customer.Id);
        Assert.StartsWith("SI", bill.InvoiceNumber);
        Assert.Equal(rest, bill.BalanceDue);
        Assert.Equal(item.Name, Assert.Single(erp.WithLines(bill).Lines!).Item!.Name);
        Assert.Equal(stock - 2, erp.Catalogue!.Stock(item.Id));

        // Hold and resume
        erp.Cart.Add(item);
        await erp.Hold();
        var held = (await erp.HeldBills()).First(h => h.Bill.Lines![0].ItemId == item.Id);
        Assert.False(held.OnlyHere);
        await erp.Resume(held);
        Assert.Equal(net, erp.Cart.Totals.Net);
        Assert.DoesNotContain(await erp.HeldBills(), h => h.Bill.Id == held.Bill.Id);

        await erp.SignOut();
        store.Dispose();
        File.Delete(path);
    }

    [Fact]
    public async Task Buys_online_and_offline_on_a_real_server()
    {
        if (Environment.GetEnvironmentVariable("ERP_TEST_SERVER") is not { } server) return;
        Texts.IsHindi = false;
        var path = Path.GetTempFileName();
        using var store = new Store(path);
        store["server"] = server;
        var wire = new Wire();
        var erp = new ErpSession(store, wire, t => t, t => t);
        await erp.SignIn("admin@demo.com", "Aashu@123");
        await erp.Sync();
        var name = "Win " + Guid.NewGuid().ToString()[..8];

        // An own item, so that nobody else changes its stock
        var unit = erp.Catalogue!.Units[0].Value;
        var box = erp.Catalogue.Units[1].Value;
        var newItem = new ItemForm(null, erp.Catalogue) { Name = name, Unit = unit, Gst = "18", IsBatchTracked = true };
        newItem.Units.Add(new() { Unit = box, Factor = "10", ForPurchase = true });
        await erp.SaveItem(newItem);
        await Settled(erp);
        Item Item() => erp.Catalogue!.AllItems.Single(i => i.Name == name);
        double Stock() => erp.Catalogue!.TotalStock(Item());
        Assert.Null(Item().PurchasePrice);
        await erp.SaveItem(new(Item(), erp.Catalogue) { Hsn = "3004", PurchasePrice = "12.5", SellingPrice = "20" });
        await Settled(erp);
        Assert.Equal(("3004", 12.5), (Item().HsnCode, Item().PurchasePrice));
        Assert.Equal(box, Assert.Single(erp.Catalogue.AlternateUnits(Item())).Unit);

        // Vendor, batch and invoice made offline; the answer to the invoice is lost once
        wire.Cut = true;
        var (vendor, _) = await erp.SaveVendor(new() { Name = name, Gstin = "29ABCDE1234F1Z5" });
        var (batch, _) = await erp.SaveBatch(new(null, Item()) { Number = name, Expiry = Format.Today.AddDays(10) });
        await erp.SaveBatch(new(batch, null) { Number = name + "-B" });
        var form = new PurchaseForm(false);
        form.Choose(vendor, erp.User!.Company);
        form.Lines[0].Choose(Item(), erp.Catalogue!, false);
        (form.Lines[0].Quantity, form.Lines[0].Batch, form.Lines[0].Discount) = ("3", batch, "7.5");
        var totals = form.Totals;
        Assert.True(await erp.SavePurchase(form));
        Assert.Equal(30, Stock());
        Assert.Equal(3, erp.Waiting().Count);
        wire.Cut = false;
        wire.LoseAnswer = true;
        await Assert.ThrowsAsync<UnreachableException>(erp.Sync);
        wire.LoseAnswer = false;
        await erp.Sync();
        Assert.All(erp.Waiting(), w => Assert.Fail(w.Error));
        PurchaseInvoice[] Mine() => [.. erp.Purchases().Where(p => p.PartyId == vendor.Id)];
        var invoice = Assert.Single(Mine());
        Assert.StartsWith("PI", invoice.InvoiceNumber);
        Assert.Equal(totals, new(invoice.TaxableAmount, invoice.CgstTotal, invoice.SgstTotal, invoice.IgstTotal, invoice.GrandTotal));
        Assert.Equal(Format.Date(DateTimeOffset.UtcNow), Format.Date(invoice.InvoiceDate));
        Assert.Equal(batch.Id, Assert.Single(erp.Lines(invoice)).BatchId);
        Assert.Equal(name + "-B", erp.Catalogue!.Batch(batch.Id)!.BatchNumber);
        Assert.Equal((30d, 30d), (Stock(), erp.Catalogue.BatchStock(batch)));

        // Cancelling takes the stock out again, once
        await erp.CancelPurchase(invoice);
        await Settled(erp);
        Assert.Equal("cancelled", Assert.Single(Mine()).Status);
        Assert.Equal(0, Stock());
        await Assert.ThrowsAsync<FormException>(() => erp.CancelPurchase(invoice));

        // An order, confirmed and partly received
        var order = new PurchaseForm(true);
        order.Choose(vendor, erp.User.Company);
        order.Lines[0].Choose(Item(), erp.Catalogue, true);
        order.Lines[0].Quantity = "5";
        await erp.SaveOrder(order);
        await Settled(erp);
        PurchaseOrder Order() => erp.Orders().Single(o => o.PartyId == vendor.Id);
        Assert.Equal(("draft", order.Totals.Total), (Order().Status, Order().GrandTotal));
        await erp.SetStatus(Order(), "confirmed");
        await Settled(erp);
        var receive = new ReceiveForm(erp.Lines(Order()));
        receive.Rows[0].Quantity = "2";
        await erp.Receive(Order(), receive);
        await Settled(erp);
        Assert.Equal("partially_received", Order().Status);
        Assert.Equal(3, erp.Lines(Order())[0].Pending);
        Assert.Equal(2, Mine().Length);
        Assert.Equal(2, Stock());

        // Stock entry, movements, godown, category, deleting a batch
        var entry = new StockEntryForm { Kind = StockEntryKind.Adjustment, Reduce = true, Godown = erp.Catalogue!.Godown, Quantity = "0.5", Narration = "broken" };
        entry.Choose(Item());
        await erp.SaveStock(entry);
        await Settled(erp);
        Assert.Equal(1.5, Stock());
        var movements = await erp.Movements(1, Item().Id, null);
        Assert.Equal(["adjustment", "purchase", "purchase", "purchase_reversal"], movements.Data.Select(m => m.Type).Order());
        Assert.Single((await erp.Movements(1, Item().Id, "adjustment")).Data);
        await erp.SaveGodown(null, name, "", "", true);
        await erp.SaveGroup(null, name, null, true);
        var (unused, waits) = await erp.SaveBatch(new(null, Item()) { Number = "unused" });
        Assert.False(waits);
        await erp.DeleteBatch(unused);
        await Settled(erp);
        Assert.Null(erp.Catalogue!.Batch(unused.Id));
        await erp.SaveGodown(erp.Catalogue.Godowns.Single(g => g.Name == name), name, "W", "", false);
        await erp.SaveGroup(erp.Catalogue.Groups.Single(g => g.Name == name), name, null, false);
        await Settled(erp);
        Assert.Equal(("W", false), (erp.Catalogue!.Godowns.Single(g => g.Name == name).Code, erp.Catalogue.Godowns.Single(g => g.Name == name).IsActive));
        Assert.False(erp.Catalogue.Groups.Single(g => g.Name == name).IsActive);

        await erp.SignOut();
        store.Dispose();
        File.Delete(path);
    }

    [Fact]
    public async Task Keeps_books_on_a_real_server()
    {
        if (Environment.GetEnvironmentVariable("ERP_TEST_SERVER") is not { } server) return;
        Texts.IsHindi = false;
        var path = Path.GetTempFileName();
        using var store = new Store(path);
        store["server"] = server;
        var wire = new Wire();
        var erp = new ErpSession(store, wire, t => t, t => t);
        await erp.SignIn("admin@demo.com", "Aashu@123");
        await erp.Sync();
        var name = "Win " + Guid.NewGuid().ToString()[..8];
        Ledger Mine() => erp.Accounts!.Ledgers.Single(l => l.Name == name);

        // A group, and a ledger made offline and changed online
        await erp.SaveAccountGroup(new(null) { Name = name, Code = name[4..], Parent = erp.Accounts!.Groups.First(g => g.Type == "expense" && g.ParentId == null) });
        await Settled(erp);
        var group = erp.Accounts!.Groups.Single(g => g.Name == name);
        wire.Cut = true;
        Assert.True(await erp.SaveLedger(new(null) { Name = name, GroupId = group.Id, OpeningBalance = "10.50", OpeningDate = Format.Today }));
        wire.Cut = false;
        await erp.Tick();
        await erp.Sync();
        Assert.All(erp.Waiting(), w => Assert.Fail(w.Error));
        Assert.False(await erp.SaveLedger(new(Mine()) { Alias = "Changed", OpeningType = "cr" }));
        await Settled(erp);
        Assert.Equal(("Changed", -10.5, Format.Plain(Format.Today)), (Mine().Alias, Mine().Opening, Format.Plain(Format.Day(Mine().OpeningDate))));
        Assert.Equal(-10.5, await erp.Balance(Mine()));

        // Vouchers
        var cash = erp.Accounts.Ledgers.Single(l => l.SystemKey == "cash");
        var journal = new VoucherForm("journal") { Narration = name };
        (journal.Lines[0].Ledger, journal.Lines[0].Debit) = (Mine(), "500.25");
        (journal.Lines[1].Ledger, journal.Lines[1].Credit, journal.Lines[1].Narration) = (cash, "500.25", "line");
        var number = await erp.SaveVoucher(journal);
        Assert.StartsWith("JOU-", number);
        var payment = new VoucherForm("payment") { CashOrBank = erp.Accounts.Find("", cashOrBank: true).First(l => l.Id != cash.Id) };
        (payment.Lines[0].Ledger, payment.Lines[0].Amount) = (Mine(), "100");
        await erp.SaveVoucher(payment);
        await Settled(erp);
        Assert.Equal(589.75, await erp.Balance(Mine()));

        // Credit sale to a new customer, paid in part offline and then online
        wire.Cut = true;
        var customer = await erp.AddCustomer(name + " buyer", "9812345670");
        erp.Cart.Customer = customer;
        erp.Cart.Add(erp.Catalogue!.Items.First(i => i.SellingPrice > 10));
        var bill = (await erp.Checkout(new([], 0, 0, true))).Bill;
        var form = erp.PaymentFor(bill)!;
        form.Amount = "4.50";
        Assert.True(await erp.SavePayment(form));
        wire.Cut = false;
        await erp.Tick();
        await erp.Sync();
        Assert.All(erp.Waiting(), w => Assert.Fail(w.Error));
        await Settled(erp);
        var due = Assert.Single(erp.Unpaid(customer, "receipt"));
        Assert.Equal(bill.GrandTotal - 4.5, due.Due, 2);
        var rest = erp.PaymentFor(erp.Bills().Single(b => b.Id == bill.Id))!;
        Assert.False(await erp.SavePayment(rest));
        await Settled(erp);
        Assert.Empty(erp.Unpaid(customer, "receipt"));

        // Everything is read back, for the year and for today
        foreach (var period in new[] { erp.Period.Read(erp.Accounts), new Period(null, Format.Today, Format.Today) })
        {
            var receipts = (await erp.Payments(period, 1, "receipt", form.Id[..6].ToUpperInvariant())).Value.Data;
            Assert.Equal((form.Id, 4.5, customer.Name), (Assert.Single(receipts).Id, receipts[0].Amount, receipts[0].Party!.Name));
            var listed = Assert.Single((await erp.Vouchers(period, 1, "journal", number)).Value.Data);
            Assert.Equal((500.25, $"{name}, Cash"), (listed.Amount, string.Join(", ", listed.LedgerNames.Split(", ").OrderDescending())));
            var voucher = (await erp.Voucher(listed.Id)).Value;
            Assert.Equal((name, "manual", 2, name), (voucher.Narration, voucher.Source, voucher.Lines!.Length, voucher.Lines.Single(l => l.Debit > 0).Ledger!.Group!.Name));

            var statement = (await erp.Statement(period, Mine().Id)).Value;
            Assert.Equal((name, -10.5, 600.25, 0d, 589.75), (statement.Ledger!.Name, statement.Opening, statement.Debit, statement.Credit, statement.Closing));
            Assert.Equal(statement.Closing, statement.Rows[^1].Balance);
            Assert.Contains((await erp.CashBook(period)).Value.Rows, r => r.VoucherId == listed.Id);
            var banks = (await erp.BankBook(period, null)).Value.Banks;
            Assert.Equal(payment.CashOrBank.Id, (await erp.BankBook(period, banks.Single(b => b.Id == payment.CashOrBank.Id).Id)).Value.Ledger!.Id);
            Assert.Equal(2, (await erp.DayBook(period)).Value.Data.Single(v => v.VoucherId == listed.Id).Lines.Length);

            var trial = (await erp.TrialBalance(period)).Value;
            var row = Tree.All(trial.Accounts).Single(n => n.Id == Mine().Id);
            Assert.Equal([0, 10.5, 600.25, 0, 589.75, 0], row.Amounts);
            Assert.Equal(row.Amounts, Tree.All(trial.Accounts).Single(n => n.Id == group.Id).Amounts);
            Assert.Equal(trial.Difference, Math.Round(trial.Debit - trial.Credit, 2));

            var result = (await erp.ProfitAndLoss(period)).Value;
            Assert.Contains(Tree.All([result.Expenses]), n => n.Id == Mine().Id);
            Assert.Equal(result.Net, result.Income.Amounts[0] - result.Expenses.Amounts[0], 1);
            Assert.Equal(result.Expenses.Amounts[0], result.Expenses.Children.Sum(c => c.Amounts[0]), 1);
            var sheet = (await erp.BalanceSheet(period)).Value;
            Assert.Equal(sheet.Assets.Amounts[0], sheet.Assets.Children.Sum(c => c.Amounts[0]), 1);
            Assert.Equal(sheet.Liabilities.Amounts[0], sheet.Liabilities.Children.Sum(c => c.Amounts[0]), 1);
            Assert.Equal(sheet.Difference, sheet.Assets.Amounts[0] - sheet.Liabilities.Amounts[0], 1);
        }

        Assert.Contains((await erp.AuditModules()).Value, m => m.Key == "voucher");
        var audit = (await erp.AuditTrail(new(null, Format.Today, Format.Today), 1, null, "created", "")).Value;
        Assert.NotEmpty(audit.Data);
        Assert.Contains(audit.Data, a => a.Changes().Any());

        // Offline the same report comes from this computer
        wire.Cut = true;
        var year = erp.Period.Read(erp.Accounts);
        Assert.NotNull((await erp.Statement(year, Mine().Id)).SavedAt);
        wire.Cut = false;
        await erp.Tick();
        await Settled(erp);

        // Deleting: a payment makes the invoice due again; a ledger with entries stays
        var paid = (await erp.Payments(year, 1, "receipt", form.Id[..6].ToUpperInvariant())).Value.Data[0];
        await erp.DeletePayment(paid);
        await Settled(erp);
        Assert.Equal(4.5, Assert.Single(erp.Unpaid(customer, "receipt")).Due);
        await Assert.ThrowsAsync<RefusedException>(() => erp.DeleteLedger(Mine()));
        await erp.SaveLedger(new(null) { Name = name + " unused", GroupId = group.Id });
        await Settled(erp);
        await erp.DeleteLedger(erp.Accounts.Ledgers.Single(l => l.Name == name + " unused"));
        await Settled(erp);
        Assert.DoesNotContain(erp.Accounts.Ledgers, l => l.Name == name + " unused");

        await erp.SignOut();
        store.Dispose();
        File.Delete(path);
    }

    /// <summary>Uses up one month of 2025 on the server for good.</summary>
    [Fact]
    public async Task Pays_salaries_on_a_real_server()
    {
        if (Environment.GetEnvironmentVariable("ERP_TEST_SERVER") is not { } server) return;
        Texts.IsHindi = false;
        var path = Path.GetTempFileName();
        using var store = new Store(path);
        store["server"] = server;
        var wire = new Wire();
        var erp = new ErpSession(store, wire, t => t, t => t);
        await erp.SignIn("admin@demo.com", "Aashu@123");
        await erp.Sync();
        var name = "Win " + Guid.NewGuid().ToString()[..8];
        async Task<Employee> Find(string who) => (await erp.Staff()).Value.Employees.Single(e => e.Name == who);

        // Department, designation and components
        await erp.SaveDepartment(null, name, true);
        var department = (await erp.Offices()).Value.Departments.Single(d => d.Name == name);
        await erp.SaveDesignation(null, name, department.Id, true);
        var designation = (await erp.Offices()).Value.Designations.Single(d => d.Name == name);
        Assert.Equal(department.Id, designation.Department!.Id);
        await erp.SaveComponent(null, name + " food", "earning", true);
        await erp.SaveComponent(null, name + " loan", "deduction", true);
        var setup = (await erp.SalarySetup()).Value;
        SalaryComponent Component(string part) => setup.Components.Single(c => c.Name == name + part);

        // The split
        var split = new SplitForm(setup);
        foreach (var line in split.Lines) line.Text = line.Key == "basic" ? "50" : line.Key == "hra" ? "33.33" : line.Key == Component(" food").Id ? "16.67" : "";
        await erp.SaveSplit(split);
        setup = (await erp.SalarySetup()).Value;
        Assert.Equal((50, 33.33, 16.67, 3), (setup.Split["basic"], setup.Split["hra"], setup.Split[Component(" food").Id], setup.Split.Count));

        // Two employees with a salary, one without
        foreach (var who in new[] { " a", " b", " c" }) await erp.SaveEmployee(new(null) { Name = name + who, Joined = new(2025, 4, 1), DepartmentId = department.Id, DesignationId = designation.Id });
        var a = await Find(name + " a");
        Assert.StartsWith("EMP-", a.EmployeeCode);
        Assert.Equal(("01/04/2025", name, name, true, true), (Format.Date(a.JoiningDate!.Value), a.Department!.Name, a.Designation!.Name, a.IsPfApplicable, a.IsActive));
        await erp.SaveEmployee(new(a) { Phone = "9812345670", Born = new(1990, 1, 1), Gender = "other", EmploymentType = "part_time" });
        a = await Find(name + " a");
        Assert.Equal(("9812345670", "01/01/1990", "part_time"), (a.Phone, Format.Date(a.DateOfBirth!.Value), a.EmploymentType));
        var salary = new SalaryForm(a, setup);
        Assert.True(salary.Fill("20000"));
        salary.Lines.Single(l => l.Key == "professional_tax").Text = "200";
        salary.Lines.Single(l => l.Key == Component(" loan").Id).Text = "500";
        await erp.SaveSalary(salary);
        // The one saved last counts, also when it starts earlier or on the same day
        salary = new(await Find(name + " b"), setup) { From = new(2025, 6, 1) };
        salary.Lines[0].Text = "9000";
        await erp.SaveSalary(salary);
        salary.Lines[0].Text = "10000";
        salary.Lines[1].Text = "4000.50";
        foreach (var from in new DateOnly[] { new(2025, 6, 1), new(2025, 4, 1), new(2025, 5, 1), new(2025, 5, 1) })
        {
            salary.From = from;
            await erp.SaveSalary(salary);
        }
        var staff = (await erp.Staff()).Value;
        a = staff.Employees.Single(e => e.Name == name + " a");
        Assert.Equal((20000, 500d), (a.SalaryStructure!.Gross, a.SalaryStructure.CustomComponents!.Single(c => c.Type == "deduction").Amount));
        var b = staff.Employees.Single(e => e.Name == name + " b").SalaryStructure!;
        Assert.Equal((10000, 4000.5, "01/05/2025"), (b.Basic, b.Hra, Format.Date(b.EffectiveFrom!.Value)));
        Assert.Contains(staff.WithoutSalary, e => e.Name == name + " c");

        // An advance
        var cash = erp.Accounts!.Ledgers.Single(l => l.SystemKey == "cash");
        await erp.PayAdvance(a, new() { Ledger = cash, Amount = "750.25", Date = new(2025, 4, 1), Description = name });
        var advances = (await erp.Advances(a)).Value;
        Assert.Equal((750.25, 750.25, "01/04/2025"), (advances.Outstanding, Assert.Single(advances.Vouchers).Amount, Format.Date(advances.Vouchers[0].VoucherDate)));
        Assert.Equal(750.25, (await erp.Voucher(advances.Vouchers[0].Id)).Value.Amount);

        // Drafts of earlier runs of this test that failed
        foreach (var old in (await erp.PayrollRuns()).Value.Where(r => r.IsDraft && r.Notes?.StartsWith("Win ") == true))
        {
            await erp.DeletePayroll(old);
            Assert.DoesNotContain((await erp.PayrollRuns()).Value, r => r.Id == old.Id);
        }

        // A month that is free
        var used = (await erp.PayrollRuns()).Value.Where(r => r.Year == 2025).Select(r => r.Month).ToHashSet();
        string? id = null;
        foreach (var month in Enumerable.Range(4, 9).Where(m => !used.Contains(m)))
        {
            try { id = await erp.GeneratePayroll(new() { Month = month, Year = "2025", Notes = name }, staff); }
            catch (RefusedException) { continue; }
            break;
        }
        Assert.True(id != null, "No month of 2025 is free. Reset the test server.");
        async Task<PayrollRun> Run() => (await erp.PayrollRun(id!)).Value;
        PayrollEntry[] Mine(PayrollRun of) => [.. of.Entries!.Where(e => e.Name.StartsWith(name))];
        var run = await Run();
        // A deleted draft can be generated again
        await erp.DeletePayroll(run);
        id = await erp.GeneratePayroll(new() { Month = run.Month, Year = "2025", Notes = name }, staff);
        run = await Run();
        Assert.Equal((true, 26, name, 2), (run.IsDraft, run.WorkingDays, run.Notes, Mine(run).Length));
        Assert.Equal((20000, 500d), (Mine(run)[0].GrossSalary, Mine(run)[0].OtherDeductions));

        // Half a month for both; the totals are those of all entries
        await erp.SetPresentDays(run, Mine(run), "13");
        run = await Run();
        Assert.All(Mine(run), e => Assert.Equal(13, e.PresentDays));
        Assert.Equal((10000, 7000.25), (Mine(run)[0].GrossSalary, Mine(run)[1].GrossSalary));
        Assert.Equal(run.TotalGross, run.Entries!.Sum(e => e.GrossSalary), 2);
        Assert.Equal(run.TotalNet, run.Entries!.Sum(e => e.NetSalary), 2);

        // The voucher balances, though there is a deduction component
        Assert.True(await erp.ApprovePayroll(run));
        run = await Run();
        Assert.Equal("approved", run.Status);
        var lines = (await erp.Voucher(run.Voucher!.Id)).Value.Lines!;
        Assert.Equal(lines.Sum(l => l.Debit), lines.Sum(l => l.Credit), 2);
        await Assert.ThrowsAsync<RefusedException>(() => erp.DeletePayroll(run));

        await erp.PaySalaries(run, [Mine(run)[0]], cash);
        run = await Run();
        Assert.Equal((true, false), (Mine(run)[0].IsPaid, Mine(run)[1].IsPaid));
        Assert.Equal(Mine(run)[0].NetSalary, (await erp.Voucher(Mine(run)[0].PaymentVoucher!.Id)).Value.Amount);
        Assert.True((await erp.Payslip(run, Mine(run)[0])).Length > 1000);
        Assert.True(erp.IsOnline);

        // Offline the run is still there
        wire.Cut = true;
        await Assert.ThrowsAsync<UnreachableException>(() => erp.Payslip(run, Mine(run)[0]));
        Assert.NotNull((await erp.PayrollRun(id!)).SavedAt);
        wire.Cut = false;
        await erp.Tick();
        await Settled(erp);

        // Deleting. The run keeps their names and payslips; the employees are not in the next payrolls
        foreach (var employee in (await erp.Staff()).Value.Employees.Where(e => e.Name.StartsWith(name))) await erp.DeleteEmployee(employee);
        run = await Run();
        Assert.Equal(2, Mine(run).Length);
        Assert.True((await erp.Payslip(run, Mine(run)[0])).Length > 1000);
        Assert.DoesNotContain((await erp.Staff()).Value.Employees, e => e.Name.StartsWith(name));
        await erp.DeleteDesignation(designation);
        await erp.DeleteDepartment(department);
        await erp.DeleteComponent(Component(" food"));
        await erp.DeleteComponent(Component(" loan"));
        Assert.DoesNotContain((await erp.Offices()).Value.Departments, d => d.Name == name);
        await Settled(erp);
        await erp.SignOut();
        store.Dispose();
        File.Delete(path);
    }

    /// <summary>Waits for a sync that began after the last save.</summary>
    static async Task Settled(ErpSession erp)
    {
        await erp.Sync();
        await erp.Sync();
    }

    sealed class Wire() : DelegatingHandler(new HttpClientHandler())
    {
        public bool Cut, LoseAnswer;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
        {
            if (Cut) throw new HttpRequestException("cut");
            var answer = await base.SendAsync(request, cancel);
            if (LoseAnswer && request.Method == HttpMethod.Post && request.RequestUri!.AbsolutePath.Split('/')[^1] is "checkout" or "purchase-invoices") throw new HttpRequestException("lost");
            return answer;
        }
    }
}
