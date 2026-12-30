using System.Collections;
using System.Net;
using System.Text;
using System.Text.Json;
using Erp.Core;

namespace Erp.Core.Tests;

/// <summary>A pretend ERP server that saves a bill id only once, like the real one.</summary>
sealed class FakeServer : HttpMessageHandler
{
    public const string Company = "c1";
    public Log Requests { get; } = new();
    public Log Bodies { get; } = new();
    public Dictionary<string, JsonElement> Bills { get; } = [];
    public Queue<string> Pages { get; } = new();
    public string CompanyId { get; set; } = Company;
    public string[] Permissions { get; set; } = ["pos.view", "pos.create", "party.create", "purchase.view", "purchase.create", "purchase.edit", "accounting.view", "accounting.create"];
    public bool Down { get; set; }
    /// <summary>Return an answer to replace the normal one, or throw to lose it after the request was handled.</summary>
    public Func<string, (int Status, string Body)?> Before { get; set; } = _ => null;
    public Action<string> After { get; set; } = _ => { };
    int logins;

    public const string FullPull = """
        {"items":[{"id":"i1","name":"Pen","sku":"P-1","unit":"pcs","igst":"5.00","purchase_price":"500.00","reorder_level":60,"is_batch_tracked":true,"selling_price":"688.45","is_active":true,"item_group_id":"g1"},
                  {"id":"i2","name":"Pencil","sku":"PEN","unit":"pcs","igst":0,"purchase_price":null,"reorder_level":0,"selling_price":10,"is_active":1,"item_group_id":null},
                  {"id":"i3","name":"Old pen","sku":null,"unit":null,"igst":null,"selling_price":null,"is_active":false,"item_group_id":null}],
         "item_groups":[{"id":"g1","name":"Office"}],
         "godowns":[{"id":"w0","name":"Other","is_default":false,"is_active":true},{"id":"w1","name":"Main","is_default":true,"is_active":true}],
         "parties":[{"id":"p1","company_id":"c1","name":"Asha Stores","phone":"9812345670","gstin":null,"type":"customer","is_active":true},
                    {"id":"p2","company_id":"c1","name":"Walk-in Customer","phone":null,"gstin":null,"type":"customer","is_active":true},
                    {"id":"p3","company_id":"c1","name":"Vendor","phone":null,"gstin":null,"type":"vendor","is_active":true},
                    {"id":"p4","company_id":"c1","name":"Far Vendor","phone":null,"gstin":null,"type":"both","state_code":"29","is_active":true}],
         "item_alternate_units":[{"id":"a1","item_id":"i1","unit":"box","conversion_factor":"12.0000","selling_price":null,"is_default_purchase":true,"is_default_sale":false},
                                 {"id":"a2","item_id":"i1","unit":"case","conversion_factor":"144.0000","selling_price":"90.00","is_default_purchase":false,"is_default_sale":true}],
         "units":[{"id":"u1","value":"pcs","label":"Pieces","status":"active"},{"id":"u2","value":"old","label":"Old","status":"inactive"}],
         "batches":[{"id":"b1","item_id":"i1","batch_number":"B-1","manufacturing_date":null,"expiry_date":"2027-03-01T00:00:00.000000Z","purchase_price":"5.00","selling_price":null},
                    {"id":"b2","item_id":"i1","batch_number":"B-0","manufacturing_date":null,"expiry_date":null,"purchase_price":null,"selling_price":null}],
         "purchase_orders":[{"id":"o1","party_id":"p3","po_number":"PO-1","po_date":"2026-12-29T18:30:00.000000Z","expected_delivery_date":null,"status":"confirmed","total_amount":"100.00","gst_amount":"5.00","grand_total":"105.00"}],
         "po_lines":[{"id":"ol1","purchase_order_id":"o1","item_id":"i1","quantity":"10.000","received_quantity":"4.500","rate":"1.00"},
                     {"id":"ol2","purchase_order_id":"o1","item_id":"i2","quantity":"2.000","received_quantity":"2.000","rate":"1.00"}],
         "stock_balances":[{"id":"i1:w1:none","item_id":"i1","godown_id":"w1","batch_id":null,"quantity":5},
                           {"id":"i1:w0:none","item_id":"i1","godown_id":"w0","batch_id":null,"quantity":50},
                           {"id":"i2:w1:none","item_id":"i2","godown_id":"w1","batch_id":null,"quantity":-2}]}
        """;

    public static string Page(string data, string syncedAt = "2026-12-30T10:00:00Z", string? next = null) =>
        $$"""{"data":{{data}},"synced_at":"{{syncedAt}}","has_more":{{(next != null ? "true" : "false")}},"next_cursor":{{(next != null ? $"\"{next}\"" : "null")}}}""";

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancel)
    {
        if (Down) throw new HttpRequestException("down");
        var path = request.RequestUri!.PathAndQuery.Replace("/api/v1/", "");
        var body = request.Content == null ? "" : await request.Content.ReadAsStringAsync(cancel);
        lock (Requests)
        {
            Requests.Add($"{request.Method} {path}");
            Bodies.Add(body);
        }
        if (Before(path) is { } special) return Answer(special.Status, special.Body);
        var answer = path.Split('?')[0] switch
        {
            "/up" => Answer(200, "ok"),
            "login" => Answer(200, $$"""{"data":{"user":{"id":"u1","company_id":"{{CompanyId}}","name":"Admin","email":"a@b.c","role":"admin","company":{"id":"{{CompanyId}}","name":"Shop","gstin":"27A","address":null,"phone":null,"state_code":"27"} },"permissions":{{JsonSerializer.Serialize(Permissions)}},"token":"t{{++logins}}"} }"""),
            "sync/pull" => Answer(200, Pages.Count > 0 ? Pages.Dequeue() : Page("[]")),
            "sync/push" => Answer(200, """{"synced_count":1,"failed":[]}"""),
            "company-settings" => Answer(200, """{"data":{"thermal_printer_paper_size":"3inch"}}"""),
            "pos/checkout" => Checkout(body),
            "purchase-invoices" => Answer(201, $$"""{"data":{"id":"{{JsonSerializer.Deserialize<JsonElement>(body).GetProperty("id").GetString()}}","party_id":"p3","invoice_number":"PI-1","invoice_date":"2026-12-29T18:30:00Z","status":"confirmed","grand_total":"10.00","lines":[]} }"""),
            "vouchers" => Answer(201, """{"data":{"id":"v1","voucher_number":"JOU-00001"}}"""),
            "payment-receipts" => Answer(201, """{"data":{"id":"r1"}}"""),
            "purchase-invoices/bulk-cancel" => Answer(200, """{"message":"0 cancelled, 1 skipped","cancelled":0}"""),
            "pos/quick-party" => Answer(201, """{"data":{"id":"q1","company_id":"c1","name":"New","phone":null,"gstin":null,"type":"customer","is_active":true}}"""),
            "pos/held" => Answer(200, """{"data":[]}"""),
            _ => Answer(200, "{}"),
        };
        After(path);
        return answer;
    }

    HttpResponseMessage Checkout(string body)
    {
        var bill = JsonSerializer.Deserialize<JsonElement>(body);
        var id = bill.GetProperty("id").GetString()!;
        lock (Bills) Bills.TryAdd(id, bill);
        return Answer(201, $$"""{"data":{"id":"{{id}}","invoice_number":"SI-1","invoice_date":"2026-12-30T10:00:00Z","status":"confirmed","grand_total":"723.00","party_id":null,"party":null,"lines":[]} }""");
    }

    static HttpResponseMessage Answer(int status, string body) =>
        new((HttpStatusCode)status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };
}

/// <summary>A list that a test can read while a sync in the background adds to it.</summary>
sealed class Log : IEnumerable<string>
{
    readonly List<string> lines = [];

    public int Count { get { lock (lines) return lines.Count; } }

    public string this[int index] { get { lock (lines) return lines[index]; } }

    public void Add(string line) { lock (lines) lines.Add(line); }

    public void Clear() { lock (lines) lines.Clear(); }

    public IEnumerator<string> GetEnumerator() { lock (lines) return lines.ToList().GetEnumerator(); }

    IEnumerator IEnumerable.GetEnumerator() => GetEnumerator();
}

/// <summary>A signed-in app on an empty database, against the pretend server.</summary>
sealed class TestApp : IDisposable
{
    readonly string path = Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".db");
    public FakeServer Server { get; } = new();
    public Store Store { get; private set; }
    public ErpSession Erp { get; private set; }

    public TestApp()
    {
        Texts.IsHindi = false;
        (Store, Erp) = Open();
    }

    (Store, ErpSession) Open()
    {
        var store = new Store(path);
        return (store, new ErpSession(store, Server, t => "x" + t, t => t[1..]));
    }

    public void Restart()
    {
        Store.Dispose();
        (Store, Erp) = Open();
    }

    public static async Task<TestApp> SignedIn()
    {
        var app = new TestApp();
        app.Server.Pages.Enqueue(FakeServer.Page(FakeServer.FullPull));
        await app.Erp.SignIn("a@b.c", "x");
        await app.Erp.Sync();
        app.Server.Requests.Clear();
        app.Server.Bodies.Clear();
        return app;
    }

    public Item Item(string id) => Erp.Catalogue!.Items.First(i => i.Id == id);

    public Payment Cash => Payment.Cash(Erp.Cart.Totals.Net, Erp.Cart.Totals.Net)!;

    public async Task<SaleResult> Sell(string item = "i1")
    {
        Erp.Cart.Add(Item(item));
        return await Erp.Checkout(Cash);
    }

    public void Dispose()
    {
        Store.Dispose();
        foreach (var file in Directory.GetFiles(Path.GetTempPath(), Path.GetFileName(path) + "*")) File.Delete(file);
    }
}
