using System.Text.Json;
using System.Text.RegularExpressions;
using Erp.Core;

namespace Erp.Core.Tests;

public class PosTests
{
    record Case(string Name, bool InterState, LineRequest[] Lines, double Taxable, double Cgst, double Sgst, double Igst, double RoundOff, double Net);

    [Fact]
    public void Bills_have_the_totals_shared_with_the_mac_app()
    {
        using var file = typeof(PosTests).Assembly.GetManifestResourceStream("bills.json")!;
        var cases = JsonSerializer.Deserialize<Case[]>(file, Json.Options)!;
        Assert.NotEmpty(cases);
        foreach (var c in cases)
        {
            var t = Totals.Of([.. c.Lines.Select(l => new CartLine("", "", null, l.Rate, l.GstRate) { Quantity = l.Quantity, Discount = l.DiscountPercent })], c.InterState);
            Assert.Equal(c.Taxable, t.Taxable, 5);
            Assert.Equal(c.Cgst, t.Cgst, 5);
            Assert.Equal(c.Sgst, t.Sgst, 5);
            Assert.Equal(c.Igst, t.Igst, 5);
            Assert.Equal((c.Name, c.RoundOff, c.Net), (c.Name, t.RoundOff, t.Net));
        }
    }

    [Theory]
    [InlineData("erp.example.com", "https://erp.example.com")]
    [InlineData(" https://erp.example.com:8443/login?a=1 ", "https://erp.example.com:8443")]
    [InlineData("http://localhost:8000", "http://localhost:8000")]
    [InlineData("http://shop.local", "http://shop.local")]
    [InlineData("http://192.168.1.5:8000/", "http://192.168.1.5:8000")]
    [InlineData("http://172.31.0.1", "http://172.31.0.1")]
    [InlineData("http://[::1]:8000", "http://[::1]:8000")]
    [InlineData("http://erp.example.com", null)]
    [InlineData("http://172.32.0.1", null)]
    [InlineData("http://a.b.local", null)]
    [InlineData("http://192.168.1.5.example.com", null)]
    [InlineData("https://user:pw@erp.example.com", null)]
    [InlineData("ftp://localhost", null)]
    [InlineData("file:///etc", null)]
    [InlineData("", null)]
    public void Server_addresses(string typed, string? expected) => Assert.Equal(expected, ServerAddress.Normalize(typed));

    [Fact]
    public async Task Searching_and_stock()
    {
        using var app = await TestApp.SignedIn();
        var items = app.Erp.Catalogue!;
        Assert.Equal(["Pen", "Pencil"], items.Search("pen").Select(i => i.Name));
        Assert.Equal(["Pen"], items.Search("", "g1").Select(i => i.Name));
        Assert.Equal("Pencil", items.Pick("pen")!.Name); // its SKU is exactly PEN
        Assert.Null(items.Pick("paper"));
        Assert.Equal(["Asha Stores"], items.SearchCustomers("981").Select(c => c.Name));
        Assert.Equal(["Asha Stores", "Far Vendor"], items.SearchCustomers("").Select(c => c.Name));
        Assert.Equal(5, items.Stock("i1"));
        Assert.False(items.Exceeds("i1", 5));
        Assert.True(items.Exceeds("i1", 6));
        Assert.False(items.Exceeds("i2", 6));

        app.Server.Down = true;
        await app.Sell();
        Assert.Equal(4, app.Erp.Catalogue!.Stock("i1"));
    }

    [Fact]
    public void Payments()
    {
        Assert.Null(Payment.Cash(100, 99.99));
        Assert.Equal(50, Payment.Cash(100, 150)!.Change);
        Assert.Null(Payment.Split(100, [new("cash", 60, ""), new("upi", 39, "")]));
        var split = Payment.Split(100, [new("cash", 60, ""), new("upi", 0, ""), new("lend", 40, "")])!;
        Assert.Equal(["cash", "lend"], split.Rows.Select(r => r.Mode));
        Assert.Equal((60, 60), (split.Tendered, split.Paid));
    }

    static readonly Invoice Bill = new("b1", null, null, "w1", "SI-7", DateTimeOffset.Parse("2026-12-31T20:00:00Z"), false, "confirmed",
        688.45, 17.21, 17.21, 0, 0.13, 723, 0, null, "tok", [new("i1", new("i1", "Pen"), 2, "pcs", 344.225, 0, 5, 722.87)]);

    static string Print(Invoice bill) => string.Join("\n", Receipt.Rows(bill, new("c", "Shop", null, null, "22")).Select(r => $"{r.Left}|{r.Right}"));

    [Fact]
    public void Receipts_show_what_there_is_in_english_with_the_indian_date()
    {
        Texts.IsHindi = true;
        var text = Print(Bill);
        Assert.Contains("SI-7|01/01/2027", text);
        Assert.Contains("Round Off|0.13", text);
        Assert.Contains("NET PAYABLE|₹723.00", text);
        Assert.DoesNotContain("IGST", text);
        Assert.DoesNotContain("GSTIN", text);
        Assert.DoesNotContain("Balance Due", text);
        Assert.Contains("Ph: 98", Print(Bill with { Party = new("p", "c", "Asha", "98", null, "customer", true) }));
        Assert.DoesNotContain("Walk-in", Print(Bill with { Party = new("p", "c", Party.WalkIn, null, null, "customer", true) }));
        Texts.IsHindi = false;
    }

    [Fact]
    public void WhatsApp_links()
    {
        var link = Receipt.WhatsApp(Bill with { Party = new("p", "c", "Asha", "98123 45670", null, "customer", true) }, "https://erp.example").AbsoluteUri;
        Assert.StartsWith("https://wa.me/919812345670?text=", link);
        Assert.Contains("invoices%2Ftok", link);
        Assert.StartsWith("https://wa.me/?text=", Receipt.WhatsApp(Bill, "").AbsoluteUri);
    }

    [Fact]
    public void Money_is_grouped_the_indian_way() => Assert.Equal("₹2,71,99,997.00", Format.Money(27199997));

    [Fact]
    public void Every_text_has_hindi()
    {
        var root = new DirectoryInfo(AppContext.BaseDirectory)!;
        while (!Directory.Exists(Path.Combine(root.FullName, "Erp.App"))) root = root.Parent!;
        var texts = new[] { "Erp.App", "Erp.Core" }
            .SelectMany(folder => Directory.GetFiles(Path.Combine(root.FullName, folder), "*.cs", SearchOption.AllDirectories))
            .SelectMany(file => Regex.Matches(File.ReadAllText(file), """Tr\("((?:[^"\\]|\\.)*)["]""").Select(m => m.Groups[1].Value)).Distinct().ToList();
        Assert.True(texts.Count > 80, $"only {texts.Count} texts found");
        Assert.All(texts, t => Assert.True(Texts.HasHindi(t), t));
    }
}
