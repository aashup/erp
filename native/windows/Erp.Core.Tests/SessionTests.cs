using System.Text.Json;
using Erp.Core;

namespace Erp.Core.Tests;

public class SessionTests
{
    [Fact]
    public async Task Opens_signed_in_without_a_connection()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        app.Restart();
        Assert.Equal("Admin", app.Erp.User!.Name);
        Assert.True(app.Erp.Has("pos.view"));
        Assert.True((await app.Sell()).Queued);
        Assert.Equal("xt1", app.Store["token"]);
    }

    [Fact]
    public async Task An_ended_session_keeps_the_cart_and_waiting_bills()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        await app.Sell();
        app.Erp.Cart.Add(app.Item("i2"));
        var bill = app.Erp.Cart.BillId;
        app.Server.Down = false;
        app.Server.Before = path => path == "pos/checkout" ? (401, """{"message":"Unauthenticated."}""") : null;
        await app.Erp.SyncQuietly();
        Assert.Null(app.Erp.User);
        Assert.True(app.Erp.SessionEnded);

        app.Server.Before = _ => null;
        await app.Erp.SignIn("a@b.c", "x");
        Assert.Equal(bill, app.Erp.Cart.BillId);
        Assert.Single(app.Erp.Cart.Lines);
        Assert.NotEmpty(app.Erp.Catalogue!.Items);
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
    }

    [Fact]
    public async Task A_late_401_for_an_old_token_does_not_end_the_new_session()
    {
        using var app = await TestApp.SignedIn();
        var asked = new TaskCompletionSource();
        var answer = new ManualResetEventSlim();
        app.Server.Before = path =>
        {
            if (path != "pos/held") return null;
            asked.SetResult();
            answer.Wait();
            return (401, "{}");
        };
        var old = Task.Run(app.Erp.HeldBills);
        await asked.Task;
        await app.Erp.SignIn("a@b.c", "x");
        answer.Set();
        await Assert.ThrowsAsync<RefusedException>(() => old);
        Assert.NotNull(app.Erp.User);
    }

    [Fact]
    public async Task Sign_out_removes_downloads_but_keeps_what_waits()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        await app.Sell();
        app.Erp.Cart.Add(app.Item("i2"));
        await app.Erp.SignOut();
        Assert.Null(app.Erp.User);
        Assert.Empty(app.Erp.Cart.Lines);
        Assert.Empty(app.Store.All<Item>("items"));
        Assert.Null(app.Store["last_synced_at"]);
        Assert.Null(app.Store["token"]);

        app.Server.Down = false;
        await app.Erp.SignIn("a@b.c", "x");
        await app.Erp.Sync();
        Assert.Single(app.Server.Bills);
        Assert.Empty(app.Erp.Waiting());
    }

    [Fact]
    public async Task Another_company_never_sees_or_sends_waiting_bills()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        await app.Sell();
        app.Erp.Cart.Add(app.Item("i2"));
        app.Server.Down = false;
        app.Server.Before = _ => (401, "{}");
        await app.Erp.SyncQuietly();
        app.Server.Before = _ => null;
        app.Server.CompanyId = "c2";
        await app.Erp.SignIn("other@b.c", "x");
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
        Assert.Empty(app.Erp.Cart.Lines);
        Assert.Empty(app.Erp.Catalogue!.Items);
        Assert.Empty(app.Server.Bills);
        Assert.Single(app.Store.Waiting("c1"));
    }

    [Fact]
    public async Task Another_server_starts_with_an_empty_copy()
    {
        using var app = await TestApp.SignedIn();
        await app.Erp.SignOut();
        app.Server.Pages.Enqueue(FakeServer.Page(FakeServer.FullPull));
        await app.Erp.SignIn("a@b.c", "x");
        await app.Erp.Sync();
        Assert.Null(await app.Erp.SetServer("http://192.168.1.5:8000/login"));
        Assert.Equal("http://192.168.1.5:8000", app.Erp.Server);
        await app.Erp.SignIn("a@b.c", "x");
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Catalogue!.Items);
    }

    [Fact]
    public async Task A_server_must_answer_before_it_is_saved()
    {
        using var app = new TestApp();
        app.Server.Down = true;
        Assert.NotNull(await app.Erp.SetServer("shop.example"));
        Assert.Equal(ServerAddress.Default, app.Erp.Server);
    }

    [Fact]
    public async Task A_refused_checkout_keeps_the_cart_and_its_id()
    {
        using var app = await TestApp.SignedIn();
        app.Erp.Cart.Add(app.Item("i1"));
        var bill = app.Erp.Cart.BillId;
        app.Server.Before = path => path == "pos/checkout" ? (422, """{"message":"No year."}""") : null;
        var refused = await Assert.ThrowsAsync<RefusedException>(() => app.Erp.Checkout(app.Cash));
        Assert.Equal("No year.", refused.Message);
        Assert.Equal(bill, app.Erp.Cart.BillId);
        Assert.Single(app.Erp.Cart.Lines);
        Assert.Empty(app.Erp.Waiting());

        app.Server.Before = _ => null;
        var sale = await app.Erp.Checkout(app.Cash);
        Assert.False(sale.Queued);
        Assert.Equal(bill, sale.Bill.Id);
        Assert.NotEqual(bill, app.Erp.Cart.BillId);
    }

    [Fact]
    public async Task What_is_sent_to_checkout()
    {
        using var app = await TestApp.SignedIn();
        app.Erp.Cart.Add(app.Item("i1"));
        app.Erp.Cart.Notes = "gift";
        await app.Erp.Checkout(Payment.Cash(723, 800)!);
        var body = JsonSerializer.Deserialize<JsonElement>(app.Server.Bodies[0]);
        Assert.Equal(JsonValueKind.Null, body.GetProperty("party_id").ValueKind);
        Assert.Equal("w1", body.GetProperty("godown_id").GetString());
        Assert.Equal(0.13, body.GetProperty("round_off").GetDouble());
        Assert.Equal(77, body.GetProperty("change_amount").GetDouble());
        Assert.Equal("""[{"mode":"cash","amount":723,"reference":null}]""", body.GetProperty("payments").GetRawText());
        Assert.Equal("""[{"item_id":"i1","batch_id":null,"quantity":1,"unit":"pcs","rate":688.45,"discount_percent":0,"gst_rate":5}]""", body.GetProperty("lines").GetRawText());
        Assert.EndsWith("Z", body.GetProperty("invoice_date").GetString());
    }

    [Fact]
    public async Task A_credit_sale_sends_no_payments_and_stays_due()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        app.Erp.Cart.Add(app.Item("i1"));
        app.Erp.Cart.Customer = app.Erp.Catalogue!.Customers[0];
        var sale = await app.Erp.Checkout(Payment.Post);
        Assert.Equal(723, sale.Bill.BalanceDue);
        var body = JsonSerializer.Deserialize<JsonElement>(app.Erp.Waiting()[0].Body);
        Assert.True(body.GetProperty("post_payment").GetBoolean());
        Assert.False(body.TryGetProperty("payments", out _));
    }

    [Fact]
    public async Task Without_party_create_a_customer_cannot_be_added_offline()
    {
        using var app = new TestApp();
        app.Server.Permissions = ["pos.view", "pos.create"];
        await app.Erp.SignIn("a@b.c", "x");
        await app.Erp.Sync();
        Assert.Equal("q1", (await app.Erp.AddCustomer("New", "")).Id);
        app.Server.Down = true;
        await Assert.ThrowsAsync<UnreachableException>(() => app.Erp.AddCustomer("Ravi", ""));
        Assert.Empty(app.Erp.Waiting());
    }

    [Fact]
    public async Task A_bill_for_a_waiting_customer_waits_too()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        app.Erp.Cart.Customer = await app.Erp.AddCustomer("Ravi", "");
        app.Erp.Cart.Add(app.Item("i1"));
        app.Server.Down = false;
        app.Server.Before = path => path == "sync/push" ? (503, "") : null;
        await app.Erp.Tick();
        await app.Erp.SyncQuietly();
        Assert.True((await app.Erp.Checkout(app.Cash)).Queued);
        Assert.Empty(app.Server.Bills);
        app.Server.Before = _ => null;
        await app.Erp.Sync();
        Assert.Single(app.Server.Bills);
    }

    [Fact]
    public async Task A_bill_held_offline_comes_back_once()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        app.Erp.Cart.Add(app.Item("i1"));
        app.Erp.Cart.Lines[0].Quantity = 2;
        app.Erp.Cart.Lines[0].Discount = 10;
        app.Erp.Cart.Customer = app.Erp.Catalogue!.Customers[0];
        var total = app.Erp.Cart.Totals;
        await app.Erp.Hold();
        Assert.Empty(app.Erp.Cart.Lines);

        var held = Assert.Single(await app.Erp.HeldBills());
        app.Erp.Cart.Add(app.Item("i2"));
        await Assert.ThrowsAsync<RefusedException>(() => app.Erp.Resume(held));
        app.Erp.Cart.Clear();
        await app.Erp.Resume(held);
        Assert.Equal(total, app.Erp.Cart.Totals);
        Assert.Equal("Asha Stores", app.Erp.Cart.Customer!.Name);
        Assert.Empty(await app.Erp.HeldBills());
    }

    [Fact]
    public async Task A_held_bill_that_cannot_be_deleted_is_not_resumed()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Before = path => path == "pos/held"
            ? (200, """{"data":[{"id":"h1","invoice_number":"HOLD-1","invoice_date":"2026-12-30T10:00:00Z","party":{"id":"p2","name":"Walk-in Customer"},"lines":[{"item_id":"i1","item":{"id":"i1","name":"Pen"},"quantity":"2.000","rate":"688.45","discount_percent":"0.00","gst_rate":"5.00"}]}]}""")
            : path == "pos/held/h1" ? (422, """{"message":"Not a held bill"}""") : null;
        var held = Assert.Single(await app.Erp.HeldBills());
        await Assert.ThrowsAsync<RefusedException>(() => app.Erp.Resume(held));
        Assert.Empty(app.Erp.Cart.Lines);
        Assert.Null(held.Bill.Customer);
    }
}
