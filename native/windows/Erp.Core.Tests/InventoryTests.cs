using Erp.Core;

namespace Erp.Core.Tests;

public class InventoryTests
{
    [Fact]
    public async Task Stock_is_per_godown_and_counts_what_waits()
    {
        using var app = await TestApp.SignedIn();
        app.Server.Down = true;
        await app.Sell();
        var form = new PurchaseForm(false);
        form.Choose(app.Erp.Catalogue!.Vendors[0], null);
        var line = form.Lines[0];
        line.Choose(app.Item("i1"), app.Erp.Catalogue, false);
        line.Quantity = "1";
        line.Godown = app.Erp.Catalogue.FindGodown("w0");
        await app.Erp.SavePurchase(form);

        var stock = app.Erp.Catalogue!;
        Assert.Equal([("Pen", "Main", 4d), ("Pen", "Other", 62d), ("Pencil", "Main", -2d)], stock.FindStock("", null, false).Select(r => (r.Item.Name, r.Godown.Name, r.Quantity)));
        Assert.Equal(66, stock.TotalStock(app.Item("i1")));
        Assert.Equal(StockStatus.Ok, stock.Status(app.Item("i1")));
        Assert.Equal(["Pencil"], stock.FindStock("", null, true).Select(r => r.Item.Name));
        Assert.Equal(["Pen"], stock.FindStock("p-1", "w0", false).Select(r => r.Item.Name));
    }

    [Fact]
    public async Task Low_goes_by_the_stock_of_all_godowns()
    {
        using var app = await TestApp.SignedIn();
        var stock = app.Erp.Catalogue!;
        Assert.Equal((55d, StockStatus.Low), (stock.TotalStock(app.Item("i1")), stock.Status(app.Item("i1"))));
        Assert.Equal(StockStatus.Out, stock.Status(app.Item("i2")));
        Assert.Equal(["Old pen"], stock.FindItems("old").Select(i => i.Name));
        Assert.Equal(["B-1", "B-0"], stock.Batches.Select(b => b.BatchNumber));
        Assert.Equal(["Pieces"], stock.Units.Select(u => u.Label));
    }

    [Theory]
    [InlineData("2026-12-29", ExpiryStatus.Expired)]
    [InlineData("2026-12-30T00:00:00.000000Z", ExpiryStatus.Soon)]
    [InlineData("2027-01-29", ExpiryStatus.Soon)]
    [InlineData("2027-01-30", ExpiryStatus.Ok)]
    [InlineData(null, ExpiryStatus.None)]
    public void Expiry(string? day, ExpiryStatus expected) => Assert.Equal(expected, Catalogue.Status(new("b", "i", "B", null, day, null, null), new(2026, 12, 30)));

    [Fact]
    public void Days_are_days_in_india()
    {
        Assert.Equal("2026-03-31T18:30:00Z", Format.Midnight(new(2026, 4, 1)));
        Assert.Equal("01/04/2026", Format.Date(DateTimeOffset.Parse("2026-03-31T18:30:00Z")));
        Assert.Equal("28/02/2026", Format.Date("2026-02-28T00:00:00.000000Z"));
        Assert.Equal("", Format.Date((string?)null));
    }

    [Fact]
    public async Task Items_send_everything()
    {
        using var app = await TestApp.SignedIn();
        var form = new ItemForm(app.Item("i1"), app.Erp.Catalogue!) { Sku = " ", ReorderLevel = "" };
        Assert.Equal("""{"name":"Pen","sku":null,"hsn_code":null,"unit":"pcs","item_group_id":"g1","igst":5,"cgst":2.5,"sgst":2.5,"mrp":null,"purchase_price":500,"selling_price":688.45,"reorder_level":0,"is_batch_tracked":true,"alternate_units":[{"unit":"box","conversion_factor":12,"selling_price":null,"is_default_purchase":true,"is_default_sale":false},{"unit":"case","conversion_factor":144,"selling_price":90,"is_default_purchase":false,"is_default_sale":true}],"is_active":true}""", form.Body());

        form.SetDefault(form.Units[1], purchase: true, on: true);
        Assert.Equal([false, true], form.Units.Select(u => u.ForPurchase));
        form.Units[1].Unit = "box";
        Assert.Equal("A unit can be used only once.", Assert.Throws<FormException>(form.Body).Message);
        form.Units[1].Unit = "pcs";
        Assert.Equal("A unit can be used only once.", Assert.Throws<FormException>(form.Body).Message);
        form.Units.Clear();
        form.ReorderLevel = "1.5";
        Assert.Equal("Reorder level must be a whole number.", Assert.Throws<FormException>(form.Body).Message);

        var fresh = new ItemForm(null, app.Erp.Catalogue!) { Name = "N", Unit = "pcs", Gst = "0" };
        Assert.DoesNotContain("is_active", fresh.Body());
        fresh.Gst = "";
        Assert.Equal("GST % is required.", Assert.Throws<FormException>(fresh.Body).Message);
    }

    [Fact]
    public async Task Stock_entries()
    {
        using var app = await TestApp.SignedIn();
        var form = new StockEntryForm { Godown = app.Erp.Catalogue!.Godown, Quantity = "3" };
        Assert.Equal("Choose an item", Assert.Throws<FormException>(() => form.Request()).Message);
        form.Choose(app.Item("i1"));
        Assert.Equal(("stock-ledger/opening", """{"item_id":"i1","batch_id":null,"quantity":3,"rate":500,"narration":null,"godown_id":"w1"}"""), form.Request());
        form.Kind = StockEntryKind.Adjustment;
        form.Reduce = true;
        form.Narration = "ab";
        Assert.Equal("Give a reason of at least 3 characters.", Assert.Throws<FormException>(() => form.Request()).Message);
        form.Narration = "broken";
        Assert.Contains("\"quantity\":-3,", form.Request().Body);
        form.Kind = StockEntryKind.Transfer;
        form.To = form.Godown;
        Assert.Equal("Choose two different godowns.", Assert.Throws<FormException>(() => form.Request()).Message);
        form.To = app.Erp.Catalogue.FindGodown("w0");
        Assert.Equal("""{"item_id":"i1","batch_id":null,"quantity":3,"rate":500,"narration":"broken","from_godown_id":"w1","to_godown_id":"w0"}""", form.Request().Body);
        form.Clear();
        Assert.Equal((StockEntryKind.Transfer, "w1", ""), (form.Kind, form.Godown!.Id, form.Quantity));
    }

    [Fact]
    public async Task A_batch_cannot_expire_before_it_is_made()
    {
        using var app = await TestApp.SignedIn();
        var form = new BatchForm(null, app.Item("i1")) { Number = "N", Made = new(2027, 1, 2), Expiry = new(2027, 1, 1) };
        await Assert.ThrowsAsync<FormException>(() => app.Erp.SaveBatch(form));
        await app.Erp.DeleteBatch(app.Erp.Catalogue!.Batches[0]);
        Assert.Equal(["B-0"], app.Erp.Catalogue.Batches.Select(b => b.BatchNumber));
    }

    [Fact]
    public async Task A_sync_under_way_does_not_bring_a_deleted_batch_back()
    {
        using var app = await TestApp.SignedIn();
        var batch = app.Erp.Catalogue!.Batches[0];
        using ManualResetEventSlim asked = new(), answer = new();
        app.Server.Pages.Enqueue(FakeServer.Page(FakeServer.FullPull));
        app.Server.Before = path =>
        {
            if (path.StartsWith("sync/pull") && !asked.IsSet)
            {
                asked.Set();
                answer.Wait(TimeSpan.FromSeconds(10));
            }
            return null;
        };
        var sync = app.Erp.Sync();
        Assert.True(asked.Wait(TimeSpan.FromSeconds(10)));
        var delete = app.Erp.DeleteBatch(batch);
        while (app.Erp.Catalogue!.Batch(batch.Id) != null) await Task.Delay(5);
        answer.Set();
        await Task.WhenAll(sync, delete);
        await app.Erp.Sync();
        Assert.Null(app.Erp.Catalogue!.Batch(batch.Id));
    }

    [Fact]
    public void Times_are_those_of_India_with_the_day_first() =>
        Assert.Equal("01/01/2027 00:04", Format.Minute(DateTimeOffset.Parse("2026-12-31T18:34:59Z", System.Globalization.CultureInfo.InvariantCulture)));
}
