using System.Text.Json;
using Erp.Core;

namespace Erp.Core.Tests;

public class AccountingTests
{
    const string Books = """
        {"financial_years":[{"id":"y25","label":"2025-26","start_date":"2025-04-01T00:00:00.000000Z","end_date":"2026-03-31T00:00:00.000000Z","is_current":false},
                            {"id":"y26","label":"2026-27","start_date":"2026-04-01T00:00:00.000000Z","end_date":"2027-03-31T00:00:00.000000Z","is_current":true}],
         "accounting_groups":[{"id":"g-ca","parent_id":null,"code":"1200","name":"Current Assets","type":"asset","system_key":null,"is_system":true,"is_active":true,"balance_type":"dr"},
                              {"id":"g-bank","parent_id":"g-ca","code":"1210","name":"Bank Accounts","type":"asset","system_key":"bank_account","is_system":true,"is_active":true,"balance_type":"dr"},
                              {"id":"g-cash","parent_id":"g-ca","code":"1220","name":"Cash-in-hand","type":"asset","system_key":"cash_account","is_system":true,"is_active":true,"balance_type":"dr"},
                              {"id":"g-exp","parent_id":null,"code":"5200","name":"Indirect Expenses","type":"expense","system_key":null,"is_system":false,"is_active":true,"balance_type":"dr"},
                              {"id":"g-empty","parent_id":"g-exp","code":"77","name":"Unused","type":"expense","system_key":null,"is_system":false,"is_active":true,"balance_type":"dr"}],
         "ledgers":[{"id":"l-cash","name":"Cash","alias":"Till","group_id":"g-cash","opening_balance":"0.00","opening_type":"dr","opening_date":null,"is_system":true,"system_key":"cash","ledgerable_id":null},
                    {"id":"l-b1","name":"HDFC Bank","alias":null,"group_id":"g-bank","opening_balance":"100.50","opening_type":"cr","opening_date":"2026-04-01T00:00:00.000000Z","is_system":false,"system_key":null,"ledgerable_id":null},
                    {"id":"l-b2","name":"HDFC Bank","alias":null,"group_id":"g-bank","opening_balance":"0.00","opening_type":"dr","opening_date":null,"is_system":true,"system_key":"bank_account","ledgerable_id":null},
                    {"id":"l-rent","name":"Rent","alias":null,"group_id":"g-exp","opening_balance":"0.00","opening_type":"dr","opening_date":null,"is_system":false,"system_key":null,"ledgerable_id":null},
                    {"id":"l-power","name":"Power","alias":null,"group_id":"g-exp","opening_balance":"0.00","opening_type":"dr","opening_date":null,"is_system":false,"system_key":null,"ledgerable_id":null},
                    {"id":"l-party","name":"Asha Stores","alias":null,"group_id":"g-gone","opening_balance":"0.00","opening_type":"dr","opening_date":null,"is_system":false,"system_key":null,"ledgerable_id":"p1"}],
         "sales_invoices":[{"id":"s2","party_id":"p1","invoice_number":"SI-2","invoice_date":"2026-12-20T10:00:00.000000Z","status":"confirmed","grand_total":"300.00","balance_due":"300.00"},
                           {"id":"s1","party_id":"p1","invoice_number":"SI-1","invoice_date":"2026-12-10T10:00:00.000000Z","status":"confirmed","grand_total":"100.00","balance_due":"40.10"},
                           {"id":"s0","party_id":"p1","invoice_number":"SI-0","invoice_date":"2026-12-01T10:00:00.000000Z","status":"confirmed","grand_total":"100.00","balance_due":"0.00"},
                           {"id":"s3","party_id":"p1","invoice_number":"SI-3","invoice_date":"2026-12-01T10:00:00.000000Z","status":"draft","grand_total":"100.00","balance_due":"100.00"},
                           {"id":"s4","party_id":"p1","invoice_number":"SI-4","invoice_date":"2026-12-01T10:00:00.000000Z","status":"cancelled","grand_total":"100.00","balance_due":"100.00"}]}
        """;

    static readonly Period December = new(null, new(2026, 12, 1), new(2026, 12, 31));

    static async Task<TestApp> Open()
    {
        var app = await TestApp.SignedIn();
        app.Server.Pages.Enqueue(FakeServer.Page(Books));
        await app.Erp.Sync();
        app.Server.Requests.Clear();
        app.Server.Bodies.Clear();
        return app;
    }

    static string Problem(Action work) => Assert.Throws<FormException>(work).Message;

    static VoucherForm Journal(Accounts books, params (string Ledger, string Debit, string Credit)[] lines)
    {
        var form = new VoucherForm("journal") { Date = new(2026, 12, 30) };
        form.Lines.Clear();
        form.Lines.AddRange(lines.Select(l => new VoucherLineForm { Ledger = books.Ledger(l.Ledger), Debit = l.Debit, Credit = l.Credit }));
        return form;
    }

    [Fact]
    public async Task Voucher_mistakes_are_named()
    {
        using var app = await Open();
        var books = app.Erp.Accounts!;
        string Of(params (string, string, string)[] lines) => Problem(() => Journal(books, lines).Body(books));
        Assert.Equal("Total debit and total credit must be equal.", Of(("l-rent", "10", ""), ("l-cash", "", "10.01")));
        Assert.Equal("Line 1: Enter a debit or a credit, not both.", Of(("l-rent", "10", "10"), ("l-cash", "", "10")));
        Assert.Equal("Line 2: Enter a debit or a credit, not both.", Of(("l-rent", "10", ""), ("l-cash", "0", "")));
        Assert.Equal("Line 1: Debit can have at most 2 decimals.", Of(("l-rent", "10.005", ""), ("l-cash", "", "10")));
        Assert.Equal("Line 1: Debit must be a number.", Of(("l-rent", "1,000", ""), ("l-cash", "", "1000")));
        Assert.Equal("Line 1: Debit cannot be below 0.", Of(("l-rent", "-1", ""), ("l-cash", "", "1")));
        Assert.Equal("Line 3: A ledger can be used only once.", Of(("l-rent", "10", ""), ("l-cash", "", "5"), ("l-rent", "", "5")));
        Assert.Equal("Line 2: Choose a ledger", Of(("l-rent", "10", ""), ("none", "", "10")));
        Assert.Equal("Add at least two lines.", Of(("l-rent", "10", "")));

        var contra = new VoucherForm("contra") { Date = new(2026, 12, 30) };
        (contra.Lines[0].Ledger, contra.Lines[0].Debit) = (books.Ledger("l-b1"), "5");
        (contra.Lines[1].Ledger, contra.Lines[1].Credit) = (books.Ledger("l-rent"), "5");
        Assert.Equal("Line 2: Choose a cash or bank ledger.", Problem(() => contra.Body(books)));
        contra.Lines[1].Ledger = books.Ledger("l-cash");
        contra.Body(books);

        var payment = new VoucherForm("payment") { Date = new(2026, 12, 30) };
        Assert.Equal("Choose a cash or bank ledger.", Problem(() => payment.Body(books)));
        payment.CashOrBank = books.Ledger("l-b2");
        payment.Lines[0].Ledger = books.Ledger("l-cash");
        Assert.Equal("Line 1: Choose a ledger", Problem(() => payment.Body(books)));
        payment.Lines[0].Ledger = books.Ledger("l-rent");
        Assert.Equal("Line 1: Amount is required.", Problem(() => payment.Body(books)));
        payment.Lines[0].Amount = "0";
        Assert.Equal("Line 1: Amount must be above 0.", Problem(() => payment.Body(books)));
    }

    [Fact]
    public async Task The_year_is_chosen_by_the_day_in_India()
    {
        using var app = await Open();
        var books = app.Erp.Accounts!;
        var form = Journal(books, ("l-rent", "0.1", ""), ("l-power", "0.2", ""), ("l-cash", "", "0.3"));
        (string?, string?) Sent()
        {
            var body = JsonSerializer.Deserialize<JsonElement>(form.Body(books));
            return (body.GetProperty("financial_year_id").GetString(), body.GetProperty("voucher_date").GetString());
        }
        form.Date = new(2026, 3, 31);
        Assert.Equal(("y25", "2026-03-30T18:30:00Z"), Sent());
        form.Date = new(2026, 4, 1);
        Assert.Equal(("y26", "2026-03-31T18:30:00Z"), Sent());
        form.Date = new(2027, 4, 1);
        Assert.Equal("No financial year covers this date.", Problem(() => form.Body(books)));
        form.Date = null;
        Assert.Equal("Date is required.", Problem(() => form.Body(books)));
    }

    [Fact]
    public async Task Sums_show_while_typing_and_the_cash_side_comes_first()
    {
        using var app = await Open();
        var books = app.Erp.Accounts!;
        var form = Journal(books, ("l-rent", "0.1", ""), ("l-power", "0.2", "x"), ("l-cash", "", "0.3"));
        Assert.Equal((0.3, 0.3), form.Sums);
        form.Lines[0].Debit = "99999999999999999999999999999999999999999";
        Assert.True(form.Sums.Debit > 1e40);

        foreach (var (type, expected) in new[]
        {
            ("payment", """[{"ledger_id":"l-b2","debit":0,"credit":0.3,"narration":null},{"ledger_id":"l-rent","debit":0.1,"credit":0,"narration":"May"},{"ledger_id":"l-power","debit":0.2,"credit":0,"narration":null}]"""),
            ("receipt", """[{"ledger_id":"l-b2","debit":0.3,"credit":0,"narration":null},{"ledger_id":"l-rent","debit":0,"credit":0.1,"narration":"May"},{"ledger_id":"l-power","debit":0,"credit":0.2,"narration":null}]"""),
        })
        {
            var voucher = new VoucherForm(type) { Date = new(2026, 12, 30), CashOrBank = books.Ledger("l-b2"), Narration = " Bills " };
            (voucher.Lines[0].Ledger, voucher.Lines[0].Amount, voucher.Lines[0].Narration) = (books.Ledger("l-rent"), "0.10", "May");
            voucher.Lines.Add(new() { Ledger = books.Ledger("l-power"), Amount = "0.2" });
            Assert.Equal($$"""{"financial_year_id":"y26","voucher_date":"2026-12-29T18:30:00Z","voucher_type":"{{type}}","narration":"Bills","lines":{{expected}}}""", voucher.Body(books));
        }
    }

    [Fact]
    public async Task A_voucher_is_never_queued_or_repeated()
    {
        using var app = await Open();
        var form = Journal(app.Erp.Accounts!, ("l-rent", "10", ""), ("l-cash", "", "10"));
        app.Server.After = path => { if (path == "vouchers") throw new HttpRequestException("lost"); };
        Assert.StartsWith("The server did not answer.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveVoucher(form))).Message);
        Assert.Equal("Needs a connection.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveVoucher(form))).Message);
        await app.Erp.Tick();
        await app.Erp.Sync();
        Assert.Single(app.Server.Requests, r => r == "POST vouchers");
        Assert.Empty(app.Erp.Waiting());
        app.Server.After = _ => { };
        Assert.Equal("JOU-00001", await app.Erp.SaveVoucher(form));
    }

    static PaymentForm Receipt(TestApp app, string amount = "25.5") =>
        new("receipt") { Party = app.Erp.Catalogue!.Party("p1"), Date = new(2026, 12, 30), Amount = amount };

    [Fact]
    public async Task A_payment_made_offline_is_sent_with_the_same_id_and_number()
    {
        using var app = await Open();
        var form = Receipt(app);
        (form.Mode, form.BankName, form.Reference) = ("cash", "not for cash", "R1");
        var number = "REC-20261230-" + form.Id[..6].ToUpperInvariant();
        app.Server.After = path => { if (path == "payment-receipts") throw new HttpRequestException("lost"); };
        Assert.True(await app.Erp.SavePayment(form));
        Assert.Equal(number, Assert.Single(app.Erp.WaitingPayments()).ReceiptNumber);
        app.Server.After = _ => { };
        await app.Erp.Tick();
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
        var sent = app.Server.Requests.Zip(app.Server.Bodies).Where(r => r.First == "POST payment-receipts").Select(r => r.Second).ToList();
        Assert.Equal(2, sent.Count);
        Assert.Equal(sent[0], sent[1]);
        Assert.Equal($$"""{"id":"{{form.Id}}","party_id":"p1","type":"receipt","receipt_number":"{{number}}","receipt_date":"2026-12-29T18:30:00Z","amount":25.5,"payment_mode":"cash","reference_number":"R1","bank_name":null,"notes":null,"sales_invoice_id":null,"purchase_invoice_id":null}""", sent[0]);
    }

    [Fact]
    public async Task A_payment_with_other_details_is_refused_and_the_form_stays()
    {
        using var app = await Open();
        app.Server.Before = path => path == "payment-receipts" ? (409, """{"message":"Already saved as REC-1 with different details."}""") : null;
        Assert.Equal(409, (await Assert.ThrowsAsync<RefusedException>(() => app.Erp.SavePayment(Receipt(app)))).Status);
        Assert.Empty(app.Erp.Waiting());
    }

    [Fact]
    public async Task A_payment_for_a_waiting_invoice_goes_after_it_in_the_same_sync()
    {
        using var app = await Open();
        app.Server.Down = true;
        app.Erp.Cart.Customer = app.Erp.Catalogue!.Party("p1");
        app.Erp.Cart.Add(app.Item("i2"));
        var bill = (await app.Erp.Checkout(new([], 0, 0, true))).Bill;
        var form = app.Erp.PaymentFor(bill)!;
        Assert.Equal(("receipt", "p1", bill.Id, "10"), (form.Type, form.Party!.Id, form.Invoice!.Id, form.Amount));
        Assert.True(await app.Erp.SavePayment(form));
        Assert.Null(app.Erp.PaymentFor(bill));

        // While the invoice is refused, the payment waits too
        app.Server.Down = false;
        app.Server.Before = path => path == "pos/checkout" ? (422, """{"message":"No"}""") : null;
        await app.Erp.Tick();
        await app.Erp.Sync();
        Assert.Equal(["No", null], app.Erp.Waiting().Select(w => w.Error));
        Assert.DoesNotContain("POST payment-receipts", app.Server.Requests);

        app.Server.Before = _ => null;
        app.Server.Requests.Clear();
        app.Erp.Retry(app.Erp.Waiting()[0]);
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
        Assert.Equal(["POST pos/checkout", "POST payment-receipts"], app.Server.Requests.Where(r => r.StartsWith("POST")));
    }

    [Fact]
    public async Task What_is_due_counts_the_waiting_payments()
    {
        using var app = await Open();
        var party = app.Erp.Catalogue!.Party("p1")!;
        Assert.Equal([("s1", 40.1), ("s2", 300)], app.Erp.Unpaid(party, "receipt").Select(i => (i.Id, i.Due)));
        Assert.Empty(app.Erp.Unpaid(party, "payment"));

        app.Server.Down = true;
        var form = Receipt(app);
        form.Choose(app.Erp.Unpaid(party, "receipt")[0]);
        Assert.Equal("40.1", form.Amount);
        form.Amount = "40.11";
        Assert.Equal("Not more than ₹40.10 is due.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SavePayment(form))).Message);
        form.Amount = "10.05";
        await app.Erp.SavePayment(form);
        Assert.Equal([("s1", 30.05), ("s2", 300)], app.Erp.Unpaid(party, "receipt").Select(i => (i.Id, i.Due)));

        var rest = Receipt(app);
        rest.Choose(app.Erp.Unpaid(party, "receipt")[0]);
        await app.Erp.SavePayment(rest);
        Assert.Equal(["s2"], app.Erp.Unpaid(party, "receipt").Select(i => i.Id));

        var changed = Receipt(app);
        changed.Choose(app.Erp.Unpaid(party, "receipt")[0]);
        changed.Type = "payment";
        Assert.Null(changed.Invoice);
        changed.Amount = "1.234";
        Assert.Equal("Amount can have at most 2 decimals.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SavePayment(changed))).Message);
        changed.Party = null;
        Assert.Equal("Choose a party", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SavePayment(changed))).Message);
    }

    [Fact]
    public async Task Payments_are_filtered_by_the_day_in_India()
    {
        using var app = await Open();
        app.Server.Before = path => path.StartsWith("payment-receipts") ? (200, """
            {"current_page":1,"last_page":3,"data":[
              {"id":"late","type":"receipt","receipt_number":"4","receipt_date":"2026-12-31T18:30:00.000000Z","amount":"1.00","payment_mode":"cash"},
              {"id":"last","type":"receipt","receipt_number":"3","receipt_date":"2026-12-31T18:29:59.000000Z","amount":"1.00","payment_mode":"cash"},
              {"id":"first","type":"receipt","receipt_number":"2","receipt_date":"2026-11-30T18:30:00.000000Z","amount":"1.00","payment_mode":"cash"},
              {"id":"early","type":"receipt","receipt_number":"1","receipt_date":"2026-11-30T18:29:59.000000Z","amount":"1.00","payment_mode":"cash"}]}
            """) : null;
        var page = (await app.Erp.Payments(December, 1, "receipt", " a&b ")).Value;
        Assert.Equal(["last", "first"], page.Data.Select(p => p.Id));
        Assert.Equal(3, page.LastPage);
        Assert.Equal("GET payment-receipts?per_page=50&page=1&date_from=2026-11-30&date_to=2026-12-31&type=receipt&search=a%26b", Assert.Single(app.Server.Requests));
    }

    [Fact]
    public async Task The_period_is_a_year_or_days_in_India()
    {
        using var app = await Open();
        var books = app.Erp.Accounts!;
        Assert.Equal(["y26", "y25"], books.Years.Select(y => y.Id));
        Assert.Equal("y25", books.UsualYear(new(2026, 3, 31))!.Id);
        Assert.Equal("y26", books.UsualYear(new(2026, 4, 1))!.Id);
        Assert.Equal("y26", books.UsualYear(new(2030, 1, 1))!.Id);

        var choice = new PeriodChoice();
        choice.Choose(books.Years[1]);
        Assert.Equal("financial_year_id=y25", choice.Read(books).Query);
        choice.ChooseDates(books);
        Assert.Equal(new Period(null, new(2025, 4, 1), new(2026, 3, 31)), choice.Read(books));
        Assert.Equal("date_from=2025-03-31T18:30:00Z&date_to=2026-03-31T18:29:59Z", choice.Read(books).Query);
        choice.From = new(2026, 4, 1);
        Assert.Equal("The first day cannot be after the last day.", Problem(() => choice.Read(books)));
        choice.To = null;
        Assert.Equal("To is required.", Problem(() => choice.Read(books)));
    }

    [Fact]
    public async Task A_ledger_made_and_changed_offline_is_sent_once_with_its_maker()
    {
        using var app = await Open();
        app.Server.Down = true;
        var form = new LedgerForm(null) { Name = "Fuel", GroupId = "g-exp", OpeningBalance = "5.25", OpeningType = "cr" };
        Assert.True(await app.Erp.SaveLedger(form));
        var ledger = Assert.Single(app.Erp.Accounts!.Find("fuel"));
        Assert.Equal(-5.25, ledger.Opening);
        Assert.True(await app.Erp.SaveLedger(new(ledger) { Alias = "Petrol", OpeningBalance = "" }));
        Assert.Equal("Fuel", Assert.Single(app.Erp.Accounts.Find("petrol", "g-exp", cashOrBank: false)).Name);

        app.Server.Down = false;
        await app.Erp.Tick();
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
        Assert.Equal(
            $$"""{"changes":[{"table":"ledgers","records":[{"id":"{{ledger.Id}}","name":"Fuel","alias":"Petrol","group_id":"g-exp","opening_balance":0,"opening_type":"cr","opening_date":null,"updated_by":"u1","created_by":"u1"}]}]}""",
            Assert.Single(app.Server.Bodies, b => b.StartsWith("""{"changes""")));
        Assert.Single(app.Erp.Accounts!.Find("petrol"));
    }

    [Fact]
    public async Task Fixed_ledgers_keep_name_and_group()
    {
        using var app = await Open();
        var form = new LedgerForm(app.Erp.Accounts!.Ledger("l-cash")) { Name = "Other", GroupId = "g-exp", OpeningBalance = "10" };
        Assert.False(await app.Erp.SaveLedger(form));
        var ledger = app.Erp.Accounts!.Ledger("l-cash")!;
        Assert.Equal(("Cash", "g-cash", 10d, true, "cash"), (ledger.Name, ledger.GroupId, ledger.Opening, ledger.IsFixed, ledger.SystemKey));
        Assert.Equal("""{"changes":[{"table":"ledgers","records":[{"id":"l-cash","name":"Cash","alias":"Till","group_id":"g-cash","opening_balance":10,"opening_type":"dr","opening_date":null,"updated_by":"u1"}]}]}""", app.Server.Bodies[0]);
        app.Server.Down = true;
        Assert.True(await app.Erp.SaveLedger(new(app.Erp.Accounts.Ledger("l-party")) { Alias = "A" }));
        Assert.Equal(("A", "p1", true), (app.Erp.Accounts.Ledger("l-party")!.Alias, app.Erp.Accounts.Ledger("l-party")!.LedgerableId, app.Erp.Accounts.Ledger("l-party")!.IsFixed));
        Assert.Equal("Choose a group", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveLedger(new(null) { Name = "x" }))).Message);
        Assert.Equal("Opening balance can have at most 2 decimals.",
            (await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveLedger(new(null) { Name = "x", GroupId = "g-exp", OpeningBalance = "1.001" }))).Message);
    }

    const string Statement = """
        {"ledger":{"id":"l-cash","name":"Cash","group_name":"Cash-in-hand","opening_debit":0,"opening_credit":10},
         "data":[{"voucher_id":"v2","voucher_number":"2","voucher_date":"2026-12-29 18:30:00","voucher_type":"payment","narration":null,"debit":0,"credit":20.1,"balance":69.9},
                 {"voucher_id":"v1","voucher_number":"1","voucher_date":"2026-12-29 18:29:59","voucher_type":"receipt","narration":"x","debit":100,"credit":0,"balance":90}],
         "closing_balance":69.9}
        """;

    [Fact]
    public async Task A_ledger_statement_is_turned_round()
    {
        using var app = await Open();
        app.Server.Before = path => path.StartsWith("reports/") ? (200, Statement) : null;
        var book = (await app.Erp.Statement(December, "l-cash")).Value;
        Assert.Equal(["v1", "v2"], book.Rows.Select(r => r.VoucherId));
        Assert.Equal((-10d, 100d, 20.1, 69.9), (book.Opening, book.Debit, book.Credit, book.Closing));
        Assert.Equal(["29/12/2026", "30/12/2026"], book.Rows.Select(r => Format.Date(Format.Moment(r.VoucherDate))));
        // The cash book is in order already
        Assert.Equal(["v2", "v1"], (await app.Erp.CashBook(December)).Value.Rows.Select(r => r.VoucherId));
        Assert.Equal(("10.00 Cr", "69.90 Dr", ""), (Format.Balance(book.Opening), Format.Balance(book.Closing), Format.Balance(0)));

        app.Server.Before = path => path.StartsWith("reports/") ? (200, """{"banks":[],"selected_ledger":null,"data":[],"closing_balance":0}""") : null;
        Assert.Null((await app.Erp.BankBook(December, null)).Value.Ledger);
    }

    [Fact]
    public async Task The_last_answer_shows_while_offline_but_not_for_a_refusal()
    {
        using var app = await Open();
        app.Server.Before = path => path.StartsWith("reports/") ? (200, Statement) : null;
        Assert.Null((await app.Erp.Statement(December, "l-cash")).SavedAt);

        app.Server.Down = true;
        var kept = await app.Erp.Statement(December, "l-cash");
        Assert.InRange(kept.SavedAt!.Value, DateTimeOffset.UtcNow.AddMinutes(-1), DateTimeOffset.UtcNow);
        Assert.Equal(2, kept.Value.Rows.Length);
        // Another ledger was never asked for; now without even trying
        Assert.Equal("Cannot reach the server. You may be offline.", (await Assert.ThrowsAsync<UnreachableException>(() => app.Erp.Statement(December, "l-b1"))).Message);

        app.Server.Down = false;
        await app.Erp.Tick();
        app.Server.Before = path => path.StartsWith("reports/") ? (403, """{"message":"Not allowed"}""") : null;
        Assert.Equal("Not allowed", (await Assert.ThrowsAsync<RefusedException>(() => app.Erp.Statement(December, "l-cash"))).Message);

        await app.Erp.SignOut();
        Assert.Empty(app.Store.All<SavedAnswer>("saved"));
    }

    [Fact]
    public async Task Only_the_60_latest_answers_are_kept()
    {
        using var app = await Open();
        for (var i = 0; i < 65; i++)
        {
            app.Store.Keep("path" + i, "{}");
            await Task.Delay(1);
        }
        Assert.Equal(60, app.Store.All<SavedAnswer>("saved").Count);
        Assert.Null(app.Store.Kept("path4"));
        Assert.NotNull(app.Store.Kept("path5"));
        // The pull never touches them
        Assert.Equal(6, app.Store.All<Ledger>("ledgers").Count);
    }

    static string Row(string id, string type, string? parent, bool group, string amounts) =>
        $$"""{"account_id":"{{id}}","name":"{{id}}","code":"","type":"{{type}}","parent_id":{{(parent == null ? "null" : $"\"{parent}\"")}},"is_group":{{(group ? "true" : "false")}},{{amounts}}}""";

    static string Six(double openingDebit, double openingCredit, double debit, double credit, double closingDebit, double closingCredit) => FormattableString.Invariant(
        $"\"opening_debit\":{openingDebit},\"opening_credit\":{openingCredit},\"txn_debit\":{debit},\"txn_credit\":{credit},\"closing_debit\":{closingDebit},\"closing_credit\":{closingCredit}");

    [Fact]
    public async Task Groups_add_up_all_ledgers_under_them()
    {
        using var app = await Open();
        var zero = Six(0, 0, 0, 0, 0, 0);
        app.Server.Before = path => path.StartsWith("reports/trial-balance") ? (200, $$"""
            {"data":[{{string.Join(",",
                Row("Top", "asset", null, true, zero), Row("A bank", "asset", "Top", false, Six(0, 5, 0, 0, 0, 5)), Row("Sub", "asset", "Top", true, zero),
                Row("Till", "asset", "Sub", false, Six(0.1, 0, 10, 3, 7.1, 0)), Row("Box", "asset", "Sub", false, Six(0.2, 0, 0, 0, 0.2, 0)), Row("Idle", "asset", "Sub", false, zero),
                Row("Empty", "asset", "Top", true, zero), Row("Lost", "asset", "inactive", false, Six(0, 0, 1, 0, 1, 0)), Row("Rent", "expense", null, true, zero))}}],
             "summary":{"total_debit":8.3,"total_credit":5,"difference":3.3} }
            """) : null;
        var report = (await app.Erp.TrialBalance(December)).Value;
        Assert.Equal((8.3, 5d, 3.3), (report.Debit, report.Credit, report.Difference));
        Assert.Equal(["Assets", "Liabilities", "Equity", "Income", "Expenses"], report.Accounts.Select(a => a.Name));
        var assets = report.Accounts[0];
        Assert.Equal([0.3, 5, 11, 3, 8.3, 5], assets.Amounts);
        Assert.Equal(["Top", "Lost"], assets.Children.Select(c => c.Name));
        Assert.Equal(["Empty", "Sub", "A bank"], assets.Children[0].Children.Select(c => c.Name));
        Assert.Equal([0.3, 0, 10, 3, 7.3, 0], assets.Children[0].Children[1].Amounts);

        Assert.All(Tree.All(report.Accounts), n => Assert.Equal(6, n.Amounts.Length));

        var shown = Tree.WithoutZeros(report.Accounts);
        Assert.Equal(["Assets", "Top", "Sub", "Box", "Till", "A bank", "Lost"], Tree.Rows(shown, _ => true).Select(r => r.Node.Name));
        Assert.Equal([("Assets", 0), ("Top", 1), ("Lost", 1)], Tree.Rows(shown, n => n.Kind == NodeKind.Type).Select(r => (r.Node.Name, r.Depth)));
    }

    [Fact]
    public async Task Profit_and_loss_and_balance_sheet_add_stock_and_result()
    {
        using var app = await Open();
        app.Server.Before = path => path.StartsWith("reports/profit") ? (200, $$"""
            {"data":[{{Row("Direct", "expense", null, true, "\"amount\":0")}},{{Row("Purchase", "expense", "Direct", false, "\"amount\":70.5")}},{{Row("Sales", "income", null, false, "\"amount\":100")}}],
             "summary":{"total_income":100,"total_expense":70.5,"opening_stock":10,"closing_stock":5.25,"net_profit_loss":24.75,"is_profit":true} }
            """) : path.StartsWith("reports/balance") ? (200, $$"""
            {"data":[{{Row("Till", "asset", null, false, Six(0, 0, 0, 0, 0, 2))}},{{Row("Debtors", "asset", null, false, Six(0, 0, 0, 0, 52, 0))}},{{Row("Loan", "liability", null, false, Six(0, 0, 0, 0, 0, 40))}},{{Row("Capital", "equity", null, false, Six(0, 0, 0, 0, 0, 40))}}],
             "summary":{"total_assets":50,"total_liabilities_equity":80,"net_profit":24.75,"is_profit":false,"closing_stock":5.25,"difference":0.01} }
            """) : null;
        var result = (await app.Erp.ProfitAndLoss(December)).Value;
        Assert.Equal((80.5, 105.25, 24.75), (result.Expenses.Amounts[0], result.Income.Amounts[0], result.Net));
        Assert.Equal([("Opening stock", 10), ("Direct", 70.5)], result.Expenses.Children.Select(c => (c.Name, c.Amounts[0])));
        Assert.Equal(["Sales", "Closing stock"], result.Income.Children.Select(c => c.Name));

        var sheet = (await app.Erp.BalanceSheet(December)).Value;
        Assert.Equal((55.25, 55.25, false), (sheet.Liabilities.Amounts[0], sheet.Assets.Amounts[0], sheet.IsBalanced));
        Assert.Equal([("Loan", 40), ("Capital", 40), ("Net loss", -24.75)], sheet.Liabilities.Children.Select(c => (c.Name, c.Amounts[0])));
        Assert.Equal([("Debtors", 52), ("Till", -2), ("Closing stock", 5.25)], sheet.Assets.Children.Select(c => (c.Name, c.Amounts[0])));
    }

    [Fact]
    public async Task The_chart_shows_matches_with_the_groups_above_them()
    {
        using var app = await Open();
        var books = app.Erp.Accounts!;
        string[] Names(string text) => [.. Tree.Rows(books.Chart(text), _ => true).Select(r => r.Node.Name)];
        Assert.Equal(["Assets", "Current Assets", "Bank Accounts", "HDFC Bank", "HDFC Bank", "Cash-in-hand", "Cash", "Asha Stores", "Liabilities", "Equity", "Income", "Expenses", "Indirect Expenses", "Unused", "Power", "Rent"], Names(""));
        Assert.Equal(["Assets", "Current Assets", "Cash-in-hand", "Cash"], Names("till"));
        Assert.Equal(["Expenses", "Indirect Expenses", "Unused"], Names("77"));
        Assert.Equal((false, false, true), (books.CanDelete(books.Group("g-bank")!), books.CanDelete(books.Group("g-exp")!), books.CanDelete(books.Group("g-empty")!)));

        var form = new AccountGroupForm(null) { Name = "Fuel", Code = "5210", Type = "asset", Parent = books.Group("g-exp") };
        Assert.Equal("""{"name":"Fuel","code":"5210","type":"expense","parent_id":"g-exp","balance_type":"dr"}""", form.Body());
        form.Code = new('1', 21);
        Assert.Equal("Code can have at most 20 characters.", Problem(() => form.Body()));
        Assert.Equal("""{"name":"Bank Accounts","balance_type":"dr","is_active":false}""", new AccountGroupForm(books.Group("g-bank")) { Name = "x", BalanceType = "cr", IsActive = false }.Body());
    }

    [Fact]
    public async Task The_audit_trail_lists_only_fields_that_differ()
    {
        using var app = await Open();
        app.Server.Before = path => path.StartsWith("reports/audit-trail") ? (200, """
            {"data":[{"id":7,"created_at":"2026-12-30T10:00:00+00:00","event":"updated","subject_type":"item","subject_label":"Pen","causer":{"id":"u1","name":"Admin","email":"a@b.c"},
                      "properties":{"attributes":{"name":"Pen","mrp":"5.00","is_active":true,"synced_at":"x"},"old":{"name":"Pen","mrp":null,"is_active":false,"synced_at":"y"}}},
                     {"id":8,"created_at":"2026-12-30T10:00:00+00:00","event":"deleted","subject_type":null,"subject_label":null,"causer":null,"properties":[]}],
             "meta":{"current_page":1,"last_page":2,"per_page":50,"total":52}}
            """) : null;
        var page = (await app.Erp.AuditTrail(December, 1, "item", "updated", "")).Value;
        Assert.Equal(2, page.LastPage);
        Assert.Equal([("mrp", "", "5.00"), ("is_active", "false", "true")], page.Data[0].Changes());
        Assert.Empty(page.Data[1].Changes());
        Assert.EndsWith("&subject_type=item&event=updated", Assert.Single(app.Server.Requests));
    }
}
