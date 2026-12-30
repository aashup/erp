using System.Text.Json;
using Erp.Core;

namespace Erp.Core.Tests;

public class PurchaseTests
{
    record CaseLine(double Quantity, double ConversionFactor, double Rate, double DiscountPercent, double GstRate);
    record Case(string Name, bool InterState, CaseLine[] Lines, double Taxable, double Cgst, double Sgst, double Igst, double Total);

    [Fact]
    public void Purchases_have_the_totals_shared_with_the_mac_app()
    {
        using var file = typeof(PurchaseTests).Assembly.GetManifestResourceStream("purchases.json")!;
        var cases = JsonSerializer.Deserialize<Case[]>(file, Json.Options)!;
        Assert.NotEmpty(cases);
        foreach (var c in cases)
        {
            var total = PurchaseTotals.Sum(c.Lines.Select(l => PurchaseTotals.Line(l.Quantity, l.ConversionFactor, l.Rate, l.DiscountPercent, l.GstRate, c.InterState)));
            Assert.Equal((c.Name, new PurchaseTotals(c.Taxable, c.Cgst, c.Sgst, c.Igst, c.Total)), (c.Name, total));
        }
    }

    [Fact]
    public void A_total_is_exactly_two_decimals()
    {
        var line = PurchaseTotals.Line(2, 12, 8.35, 0, 18, true);
        Assert.Equal("[200.4,36.07,236.47]", Json.Write(new[] { line.Taxable, line.Igst, line.Total }));
        Assert.Equal("709.41", Json.Write(PurchaseTotals.Sum([line, line, line]).Total));
    }

    [Fact]
    public async Task Invoices_are_listed_by_indian_day_then_waiting_then_latest_saved()
    {
        using var app = await TestApp.SignedIn();
        // The first two are the same day in India
        app.Server.Pages.Enqueue(FakeServer.Page("""
            {"purchase_invoices":[
              {"id":"a","invoice_number":"A","invoice_date":"2026-12-30T10:00:00.000000Z","created_at":"2026-12-30T10:00:00.000000Z","status":"cancelled","balance_due":"5.00"},
              {"id":"b","invoice_number":"B","invoice_date":"2026-12-29T18:30:00.000000Z","created_at":"2026-12-30T11:00:00.000000Z","status":"confirmed","balance_due":"5.00"},
              {"id":"c","invoice_number":"C","invoice_date":"2026-12-29T18:00:00.000000Z","created_at":"2026-12-30T12:00:00.000000Z","status":"confirmed"}]}
            """));
        await app.Erp.Sync();
        app.Server.Down = true;
        var form = Form(app);
        form.Date = new(2026, 12, 30);
        await app.Erp.SavePurchase(form);
        var listed = app.Erp.Purchases();
        Assert.Equal([form.Id, "b", "a", "c"], listed.Select(p => p.Id));
        Assert.Equal([5d, null], listed.Skip(1).Take(2).Select(p => p.Due));
    }

    static PurchaseForm Form(TestApp app, bool isOrder = false, string item = "i1", string quantity = "2")
    {
        var form = new PurchaseForm(isOrder);
        form.Choose(app.Erp.Catalogue!.Vendors.First(v => v.Id == "p3"), app.Erp.User!.Company);
        form.Lines[0].Choose(app.Item(item), app.Erp.Catalogue, isOrder);
        form.Lines[0].Quantity = quantity;
        if (item == "i2") form.Lines[0].Rate = "3";
        return form;
    }

    static string Problem(Action work) => Assert.Throws<FormException>(work).Message;

    [Fact]
    public async Task Choosing_a_vendor_and_an_item_fills_the_form()
    {
        using var app = await TestApp.SignedIn();
        var form = Form(app);
        Assert.Equal(["Far Vendor", "Vendor"], app.Erp.Catalogue!.Vendors.Select(v => v.Name));
        Assert.False(form.InterState);
        form.Choose(app.Erp.Catalogue.Vendors[0], app.Erp.User!.Company);
        Assert.True(form.InterState);

        var line = form.Lines[0];
        Assert.Equal(["pcs", "box", "case"], line.Units.Select(u => u.Unit));
        Assert.Equal(("box", 12d), line.Unit);
        Assert.Equal(("500", "5", "w1"), (line.Rate, line.Gst, line.Godown!.Id));
        line.Batch = app.Erp.Catalogue.Batch("b1");
        line.Choose(app.Item("i2"), app.Erp.Catalogue, false);
        Assert.Equal(("", "0", ("pcs", 1d)), (line.Rate, line.Gst, line.Unit));
        Assert.Null(line.Batch);

        var order = Form(app, isOrder: true);
        order.Choose(app.Erp.Catalogue.Vendors[0], app.Erp.User.Company);
        Assert.False(order.InterState);
        Assert.Equal(("pcs", 1d), order.Lines[0].Unit);
    }

    [Fact]
    public async Task Mistakes_are_named()
    {
        using var app = await TestApp.SignedIn();
        Assert.Equal("Choose a vendor", Problem(() => new PurchaseForm(false).Body()));
        var form = Form(app);
        var line = form.Lines[0];
        void Expect(string problem) => Assert.Equal("Line 1: " + problem, Problem(() => form.Body()));
        line.Quantity = "";
        Expect("Quantity is required.");
        foreach (var wrong in new[] { "two", "1,5", "1,000", "NaN", "1e3" })
        {
            line.Quantity = wrong;
            Expect("Quantity must be a number.");
        }
        foreach (var wrong in new[] { "0", "-1", "0.0001" })
        {
            line.Quantity = wrong;
            Expect("Quantity must be above 0.");
        }
        line.Quantity = "1";
        line.Rate = "-1";
        Expect("Rate cannot be below 0.");
        line.Rate = "0";
        line.Discount = "101";
        Expect("Discount % must be between 0 and 100.");
        line.Discount = "0";
        line.Godown = null;
        Expect("Choose a godown");
        form.Lines.Add(new());
        line.Godown = app.Erp.Catalogue!.Godown;
        Assert.Equal("Line 2: Choose an item", Problem(() => form.Body()));
        form.Lines.Clear();
        Assert.Equal("Add at least one line.", Problem(() => form.Body()));

        var order = Form(app, isOrder: true);
        order.Due = order.Date!.Value.AddDays(-1);
        Assert.Equal("The expected delivery cannot be before the order date.", Problem(() => order.Body()));
    }

    [Fact]
    public async Task What_is_sent_for_an_invoice_and_an_order()
    {
        using var app = await TestApp.SignedIn();
        var form = Form(app);
        form.Date = new(2026, 12, 30);
        form.Due = new(2027, 1, 5);
        Assert.Equal($$"""{"id":"{{form.Id}}","party_id":"p3","invoice_date":"2026-12-29T18:30:00Z","vendor_invoice_number":null,"due_date":"2027-01-05","is_inter_state":false,"notes":null,"lines":[{"item_id":"i1","batch_id":null,"godown_id":"w1","quantity":2,"unit":"box","conversion_factor":12,"rate":500,"discount_percent":0,"gst_rate":5}]}""", form.Body());
        var order = Form(app, isOrder: true);
        order.Date = new(2026, 12, 30);
        Assert.Equal("""{"party_id":"p3","po_date":"2026-12-29T18:30:00Z","expected_delivery_date":null,"notes":null,"lines":[{"item_id":"i1","quantity":2,"rate":500,"discount_percent":0,"gst_rate":5}]}""", order.Body());
    }

    [Fact]
    public async Task A_lost_answer_sends_the_same_invoice_again()
    {
        using var app = await TestApp.SignedIn();
        var form = app.Erp.Form = Form(app);
        app.Server.After = path => { if (path == "purchase-invoices") throw new HttpRequestException("lost"); };
        Assert.True(await app.Erp.SavePurchase(form));
        Assert.Null(app.Erp.Form);
        var waiting = Assert.Single(app.Erp.Purchases());
        Assert.StartsWith("OFFLINE-", waiting.InvoiceNumber);
        Assert.Equal(12600, waiting.GrandTotal);
        Assert.Equal(5 + 24, app.Erp.Catalogue!.Stock("i1"));

        app.Server.After = _ => { };
        await app.Erp.Sync();
        var sent = app.Server.Requests.Zip(app.Server.Bodies).Where(r => r.First == "POST purchase-invoices").Select(r => r.Second).ToList();
        Assert.Equal(2, sent.Count);
        Assert.Equal(sent[0], sent[1]);
        Assert.Equal("PI-1", Assert.Single(app.Erp.Purchases()).InvoiceNumber);
        Assert.Empty(app.Erp.Waiting());
    }

    [Fact]
    public async Task A_refused_invoice_keeps_the_form_and_its_id()
    {
        using var app = await TestApp.SignedIn();
        var form = app.Erp.Form = Form(app);
        app.Server.Before = path => path == "purchase-invoices" ? (422, """{"message":"No year."}""") : null;
        Assert.Equal("No year.", (await Assert.ThrowsAsync<RefusedException>(() => app.Erp.SavePurchase(form))).Message);
        Assert.Same(form, app.Erp.Form);
        Assert.Empty(app.Erp.Waiting());
        app.Server.Before = _ => null;
        Assert.False(await app.Erp.SavePurchase(form));
        Assert.Contains(form.Id, app.Server.Bodies[0]);
        Assert.Equal(app.Server.Bodies[0], app.Server.Bodies[1]);
    }

    [Fact]
    public async Task An_open_form_survives_an_ended_session_but_not_a_sign_out_or_another_company()
    {
        using var app = await TestApp.SignedIn();
        var form = app.Erp.Form = Form(app);
        async Task End()
        {
            app.Server.Before = _ => (401, "{}");
            await app.Erp.SyncQuietly();
            Assert.Null(app.Erp.User);
            app.Server.Before = _ => null;
        }
        await End();
        await app.Erp.SignIn("a@b.c", "x");
        Assert.Same(form, app.Erp.Form);
        await End();
        app.Server.CompanyId = "c2";
        await app.Erp.SignIn("a@b.c", "x");
        Assert.Null(app.Erp.Form);
        app.Erp.Form = form;
        await app.Erp.SignOut();
        Assert.Null(app.Erp.Form);
    }

    [Fact]
    public async Task Vendor_and_batch_go_before_their_invoice()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        var (batch, _) = await app.Erp.SaveBatch(new(null, app.Item("i1")) { Number = "N1" });
        var (vendor, waits) = await app.Erp.SaveVendor(new() { Name = "New", Gstin = "29ABCDE1234F1Z5" });
        Assert.True(waits);
        var form = Form(app);
        form.Choose(app.Erp.Catalogue!.Party(vendor.Id)!, app.Erp.User!.Company);
        Assert.True(form.InterState);
        form.Lines[0].Batch = batch;
        await app.Erp.SavePurchase(form);
        Assert.Equal(24, app.Erp.Catalogue.BatchStock(batch));
        Assert.DoesNotContain(app.Erp.Catalogue.Customers, c => c.Id == vendor.Id);

        app.Server.Down = false;
        await app.Erp.Sync();
        Assert.Equal(["POST sync/push", "POST purchase-invoices"], app.Server.Requests.Take(2));
        Assert.Equal($$"""{"changes":[{"table":"parties","records":[{"id":"{{vendor.Id}}","name":"New","phone":null,"gstin":"29ABCDE1234F1Z5","state_code":"29","type":"vendor","is_active":true}]},{"table":"batches","records":[{"id":"{{batch.Id}}","item_id":"i1","batch_number":"N1","manufacturing_date":null,"expiry_date":null,"purchase_price":null,"selling_price":null}]}]}""", app.Server.Bodies[0]);
        Assert.Empty(app.Erp.Waiting());
    }

    [Fact]
    public async Task An_invoice_with_a_refused_batch_waits_even_online()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        var (batch, _) = await app.Erp.SaveBatch(new(null, app.Item("i1")) { Number = "N1" });
        app.Server.Down = false;
        app.Server.Before = path => path == "sync/push" ? (200, $$"""{"failed":[{"id":"{{batch.Id}}","error":"Exists"}]}""") : null;
        await app.Erp.Tick();
        await app.Erp.Sync();
        var form = Form(app);
        form.Lines[0].Batch = batch;
        Assert.True(app.Erp.IsOnline);
        Assert.True(await app.Erp.SavePurchase(form));
        await app.Erp.Sync();
        Assert.DoesNotContain("POST purchase-invoices", app.Server.Requests);
        Assert.Equal(["Exists", null], app.Erp.Waiting().Select(w => w.Error));
    }

    [Fact]
    public async Task Editing_a_waiting_batch_replaces_it()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        var (batch, _) = await app.Erp.SaveBatch(new(null, app.Item("i1")) { Number = "N1", Expiry = new(2027, 5, 1) });
        var edited = new BatchForm(batch, null) { Number = "N2", Expiry = null };
        await app.Erp.SaveBatch(edited);
        Assert.Contains("\"batch_number\":\"N2\",\"manufacturing_date\":null,\"expiry_date\":null", Assert.Single(app.Erp.Waiting()).Body);
        Assert.Equal("N2", app.Erp.Catalogue!.Batch(batch.Id)!.BatchNumber);
    }

    [Fact]
    public async Task An_edit_made_while_the_older_version_is_sent_is_not_lost()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        var (batch, _) = await app.Erp.SaveBatch(new(null, app.Item("i1")) { Number = "N1" });
        app.Server.Down = false;
        var asked = new TaskCompletionSource();
        var answer = new ManualResetEventSlim();
        var first = true;
        app.Server.Before = path =>
        {
            if (path != "sync/push" || !first) return null;
            first = false;
            asked.SetResult();
            answer.Wait();
            return null;
        };
        var sync = app.Erp.Sync();
        await asked.Task;
        await app.Erp.SaveBatch(new(batch, null) { Number = "N2" });
        answer.Set();
        await sync;
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
        Assert.Equal("N2", app.Erp.Catalogue!.Batch(batch.Id)!.BatchNumber);
        Assert.Contains("N2", app.Server.Bodies.Last(b => b.Contains("batches")));
    }

    [Fact]
    public async Task A_refused_vendor_is_not_saved()
    {
        using var app = await TestApp.SignedIn();
        Assert.Equal("A GSTIN has 15 characters.", (await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveVendor(new() { Name = "New", Gstin = "29" }))).Message);
        app.Server.Before = path => path == "sync/push"
            ? (200, $$"""{"failed":[{"id":"{{JsonSerializer.Deserialize<JsonElement>(app.Server.Bodies[^1]).GetProperty("changes")[0].GetProperty("records")[0].GetProperty("id")}}","error":"No"}]}""") : null;
        await Assert.ThrowsAsync<RefusedException>(() => app.Erp.SaveVendor(new() { Name = "New" }));
        Assert.Empty(app.Erp.Waiting());
        Assert.Equal(2, app.Erp.Catalogue!.Vendors.Count);
    }

    [Fact]
    public async Task What_the_server_would_save_twice_is_never_queued_or_repeated()
    {
        using var app = await TestApp.SignedIn();
        var item = new ItemForm(app.Item("i2"), app.Erp.Catalogue!);
        var stock = new StockEntryForm { Godown = app.Erp.Catalogue!.Godown, Quantity = "1" };
        stock.Choose(app.Item("i1"));
        var order = Assert.Single(app.Erp.Orders());
        var form = app.Erp.Form = Form(app, isOrder: true);
        Func<Task>[] actions =
        [
            () => app.Erp.SaveOrder(form), () => app.Erp.SetStatus(order, "cancelled"), () => app.Erp.Receive(order, new(app.Erp.Lines(order))),
            () => app.Erp.SaveItem(item), () => app.Erp.SaveStock(stock), () => app.Erp.SaveGodown(null, "G", "", "", true),
            () => app.Erp.SaveGroup(null, "G", null, true), () => app.Erp.DeleteBatch(app.Erp.Catalogue.Batches[0]),
        ];
        foreach (var action in actions)
        {
            app.Server.After = path => { if (path != "/up" && !path.StartsWith("sync") && path != "company-settings") throw new HttpRequestException("lost"); };
            app.Server.Requests.Clear();
            Assert.StartsWith("The server did not answer.", (await Assert.ThrowsAsync<FormException>(action)).Message);
            Assert.False(app.Erp.IsOnline);
            Assert.Equal("Needs a connection.", (await Assert.ThrowsAsync<FormException>(action)).Message);
            Assert.Single(app.Server.Requests);
            await app.Erp.Tick();
            await app.Erp.Sync();
            Assert.Single(app.Server.Requests, r => !r.StartsWith("GET"));
        }
        Assert.Empty(app.Erp.Waiting());
        Assert.Same(form, app.Erp.Form);
        Assert.Equal(2, app.Erp.Catalogue.Batches.Count);

        app.Server.After = _ => { };
        await app.Erp.SaveOrder(form);
        Assert.Null(app.Erp.Form);
        var invoice = new PurchaseInvoice("x", null, "PI", null, default, null, false, "confirmed", 0, 0, 0, 0, 0, 0, null, null);
        Assert.Equal("0 cancelled, 1 skipped", (await Assert.ThrowsAsync<FormException>(() => app.Erp.CancelPurchase(invoice))).Message);
    }

    [Fact]
    public async Task Receiving_takes_what_is_pending()
    {
        using var app = await TestApp.SignedIn();
        var form = new ReceiveForm(app.Erp.Lines(app.Erp.Orders()[0])) { Date = new(2026, 12, 30) };
        var row = Assert.Single(form.Rows);
        Assert.Equal("5.5", row.Quantity);
        Assert.Equal("""{"receipt_date":"2026-12-29T18:30:00Z","notes":null,"lines":[{"po_line_id":"ol1","quantity":5.5}]}""", form.Body());
        row.Quantity = "5.6";
        Assert.Equal("Line 1: Not more than 5.5 is pending.", Problem(() => form.Body()));
        row.Quantity = "0";
        Assert.Equal("Enter at least one quantity to receive.", Problem(() => form.Body()));
    }
}
