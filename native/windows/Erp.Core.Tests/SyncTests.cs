using Erp.Core;

namespace Erp.Core.Tests;

public class SyncTests
{
    [Fact]
    public async Task Sends_customers_then_bills_then_downloads()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        app.Erp.Cart.Customer = await app.Erp.AddCustomer("Ravi", "");
        Assert.True((await app.Sell()).Queued);
        Assert.False(app.Erp.IsOnline);
        Assert.Equal(["party", "pos"], app.Erp.Waiting().Select(w => w.Kind));

        app.Server.Down = false;
        await app.Erp.Sync();

        Assert.Equal(["POST sync/push", "POST pos/checkout", "GET sync/pull?last_synced_at=2026-12-30T10%3A00%3A00Z", "GET company-settings"], app.Server.Requests);
        Assert.Empty(app.Erp.Waiting());
        Assert.Contains(app.Erp.Catalogue!.Customers, c => c.Name == "Ravi");
        Assert.True(app.Erp.IsOnline);
        Assert.True(app.Erp.IsWidePaper);
    }

    [Fact]
    public async Task Pages_are_followed_and_the_time_is_saved_after_the_last_one()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Pages.Enqueue(FakeServer.Page("""{"items":[{"id":"i9","name":"Ink","is_active":true}]}""", "2026-12-30T11:00:00Z", "next=="));
        app.Server.Before = path => path.Contains("cursor") ? (503, "") : null;
        await Assert.ThrowsAsync<UnreachableException>(app.Erp.Sync);
        Assert.Equal("2026-12-30T10:00:00Z", app.Store["last_synced_at"]);

        app.Server.Before = _ => null;
        app.Server.Requests.Clear();
        app.Server.Pages.Enqueue(FakeServer.Page("[]", "2026-12-30T12:00:00Z", "next=="));
        app.Server.Pages.Enqueue(FakeServer.Page("""{"items":[{"id":"i1","name":"Pen","deleted_at":"2026-12-30T10:00:00Z"}]}""", "2026-12-30T12:00:00Z"));
        await app.Erp.Sync();

        Assert.Equal("GET sync/pull?cursor=next%3D%3D", app.Server.Requests[1]);
        Assert.Equal("2026-12-30T12:00:00Z", app.Store["last_synced_at"]);
        Assert.Equal(["Ink", "Pencil"], app.Erp.Catalogue!.Items.Select(i => i.Name));
    }

    [Fact]
    public async Task A_lost_answer_does_not_make_a_second_bill()
    {
        using var app = await TestApp.SignedIn();
        app.Server.After = path => { if (path == "pos/checkout") throw new HttpRequestException("lost"); };
        Assert.True((await app.Sell()).Queued);
        Assert.Single(app.Server.Bills);

        app.Server.After = _ => { };
        await app.Erp.Sync();
        Assert.Single(app.Server.Bills);
        Assert.Empty(app.Erp.Waiting());
        Assert.Equal(["SI-1"], app.Erp.Bills().Select(b => b.InvoiceNumber));
    }

    [Fact]
    public async Task A_refused_bill_waits_for_the_user_and_does_not_block_others()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        await app.Sell();
        await app.Sell("i2");
        app.Server.Down = false;
        var first = true;
        app.Server.Before = path =>
        {
            if (path != "pos/checkout" || !first) return null;
            first = false;
            return (422, """{"message":"x","errors":{"a":["No year."],"b":["No stock."]}}""");
        };
        await app.Erp.Sync();
        var refused = Assert.Single(app.Erp.Waiting());
        Assert.Equal("No year.\nNo stock.", refused.Error);

        app.Server.Requests.Clear();
        await app.Erp.Sync();
        Assert.DoesNotContain("POST pos/checkout", app.Server.Requests);

        app.Erp.Retry(refused);
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
    }

    [Theory]
    [InlineData(500, 2)]
    [InlineData(429, 1)]
    public async Task A_server_problem_leaves_bills_waiting_without_an_error(int status, int tried)
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        await app.Sell();
        await app.Sell("i2");
        app.Server.Down = false;
        app.Server.Before = path => path == "pos/checkout" ? (status, "{}") : null;
        await app.Erp.Sync();
        Assert.Equal([null, null], app.Erp.Waiting().Select(w => w.Error));
        Assert.Equal(tried, app.Server.Requests.Count(r => r == "POST pos/checkout"));
        Assert.Contains(app.Server.Requests, r => r.StartsWith("GET sync/pull"));
    }

    [Fact]
    public async Task A_refused_customer_keeps_the_reason_and_holds_back_its_bills()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        var customer = await app.Erp.AddCustomer("Ravi", "98");
        app.Erp.Cart.Customer = customer;
        await app.Sell();
        app.Server.Down = false;
        app.Server.Before = path => path == "sync/push" ? (200, $$"""{"failed":[{"id":"{{customer.Id}}","error":"Missing permission"}]}""") : null;
        await app.Erp.Sync();
        Assert.Equal(["Missing permission", null], app.Erp.Waiting().Select(w => w.Error));
        Assert.Empty(app.Server.Bills);
    }

    [Fact]
    public async Task Calls_during_a_sync_share_it()
    {
        using var app = await TestApp.SignedIn();
        await Task.WhenAll(app.Erp.Sync(), app.Erp.Sync(), app.Erp.Sync());
        Assert.Single(app.Server.Requests, r => r.StartsWith("GET sync/pull"));
    }

    [Fact]
    public async Task A_login_page_of_a_wifi_network_counts_as_offline()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Before = _ => (200, "<html>");
        Assert.True((await app.Sell()).Queued);
        Assert.False(app.Erp.IsOnline);
    }

    [Fact]
    public async Task The_connection_returning_starts_a_sync()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        await app.Sell();
        await app.Erp.Tick();
        Assert.False(app.Erp.IsOnline);
        app.Server.Down = false;
        await app.Erp.Tick();
        await app.Erp.Sync();
        Assert.Empty(app.Erp.Waiting());
    }
}
