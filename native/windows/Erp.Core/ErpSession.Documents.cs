using System.Text.Json;
using static Erp.Core.Texts;

namespace Erp.Core;

/// <summary>Purchase and inventory.</summary>
public sealed partial class ErpSession
{
    // Safe to repeat, because the app makes the id: these also work offline. All tell whether the document waits.

    public async Task<bool> SavePurchase(PurchaseForm form)
    {
        var (companyId, body) = (CompanyId, form.Body());
        var local = form.Local($"OFFLINE-{DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()}");
        var saved = NeedsWaiting(companyId, body) ? null : await SendNow("purchase-invoices", body);
        if (saved is { } answer) store.Save("purchase_invoices", form.Id, answer.GetRawText());
        else store.Queue(companyId, "purchase", form.Id, body, Json.Write(local));
        Form = null;
        Saved();
        return saved == null;
    }

    public async Task<(Party Vendor, bool Waits)> SaveVendor(VendorForm form)
    {
        var vendor = form.Record(CompanyId);
        var body = Json.Write(new { vendor.Id, vendor.Name, vendor.Phone, vendor.Gstin, vendor.StateCode, vendor.Type, vendor.IsActive });
        return (vendor, await SaveRecord("party", vendor.Id, body, Json.Write(vendor)));
    }

    public async Task<(Batch Batch, bool Waits)> SaveBatch(BatchForm form)
    {
        var batch = form.Record();
        return (batch, await SaveRecord("batch", batch.Id, Json.Write(batch), Json.Write(batch)));
    }

    async Task<bool> SaveRecord(string kind, string id, string body, string local)
    {
        var companyId = CompanyId;
        // One that waits already is only replaced: a sync may be sending its older version right now
        var waits = !IsOnline || store.Waiting(companyId).Any(w => w.Id == id);
        if (!waits)
        {
            try
            {
                var failed = await Push([new(id, kind, body, local, null, default)]);
                if (failed.TryGetValue(id, out var error)) throw new RefusedException(422, error);
                store.Save(RecordTables[kind], id, local);
            }
            catch (UnreachableException) { waits = true; }
        }
        if (waits) store.Queue(companyId, kind, id, body, local);
        Saved();
        return waits;
    }

    void Saved()
    {
        Refresh();
        if (IsOnline) _ = SyncAgain();
    }

    // Not safe to repeat: the server makes a new record on every call. Never queued, never sent twice.

    public async Task SaveOrder(PurchaseForm form)
    {
        await Online(() => api.Post("purchase-orders", form.Body()));
        Form = null;
        Changed?.Invoke();
    }

    public Task SetStatus(PurchaseOrder order, string status) => Online(() => api.Patch($"purchase-orders/{order.Id}/status", Json.Write(new { status })));

    public Task Receive(PurchaseOrder order, ReceiveForm form) => Online(() => api.Post($"purchase-orders/{order.Id}/receive", form.Body()));

    public async Task CancelPurchase(PurchaseInvoice invoice)
    {
        var answer = await Online(() => api.Post("purchase-invoices/bulk-cancel", Json.Write(new { ids = new[] { invoice.Id } })));
        if (answer.GetProperty("cancelled").GetInt32() == 0) throw new FormException(answer.GetProperty("message").ToString());
    }

    public Task SaveItem(ItemForm form) => SaveOnline("items", form.Editing?.Id, form.Body);

    public Task SaveGodown(Godown? editing, string name, string code, string address, bool active) => SaveOnline("godowns", editing?.Id, () =>
    {
        var body = new Dictionary<string, object?> { ["name"] = Read.Required(Tr("Name"), name), ["code"] = Read.Text(code), ["address"] = Read.Text(address) };
        if (editing != null) body["is_active"] = active;
        return Json.Write(body);
    });

    public Task SaveGroup(ItemGroup? editing, string name, string? parentId, bool active) => SaveOnline("item-groups", editing?.Id, () =>
    {
        var body = new Dictionary<string, object?> { ["name"] = Read.Required(Tr("Name"), name), ["parent_id"] = parentId };
        if (editing != null) body["is_active"] = active;
        return Json.Write(body);
    });

    Task SaveOnline(string path, string? id, Func<string> body) => Online(() => id == null ? api.Post(path, body()) : api.Put($"{path}/{id}", body()));

    public Task DeleteBatch(Batch batch) => DeleteOnline("batches", "batches", batch.Id);

    async Task DeleteOnline(string path, string table, string id)
    {
        await Online(() => api.Delete($"{path}/{id}"));
        // Not left to the pull, which does not report deleted batches
        store.Delete(table, id);
        Refresh();
        // A sync that asked before the deletion brings it back
        await RunningSync();
        store.Delete(table, id);
        Refresh();
    }

    public Task SaveStock(StockEntryForm form) => Online(() =>
    {
        var (path, body) = form.Request();
        return api.Post(path, body);
    });

    async Task<JsonElement> Online(Func<Task<JsonElement>> call)
    {
        if (!IsOnline) throw new FormException(Tr("Needs a connection."));
        try
        {
            var answer = await call();
            _ = SyncAgain();
            return answer;
        }
        catch (UnreachableException)
        {
            throw new FormException(Tr("The server did not answer. It may already have saved this. Check the list before trying again."));
        }
    }

    // Lists

    /// <summary>The last 500 by day in India. Within a day those that wait come first, then the latest saved.</summary>
    public List<PurchaseInvoice> Purchases()
    {
        var waiting = Waiting().Where(w => w.Kind == "purchase").Select(w => Json.Read<PurchaseInvoice>(w.Local)).Reverse();
        return [.. waiting.Concat(store.LatestPurchases(500)).DistinctBy(p => p.Id).OrderByDescending(p => Format.Day(p.InvoiceDate)).Take(500)];
    }

    public PurchaseLine[] Lines(PurchaseInvoice invoice) => invoice.Lines ?? [.. store.PurchaseLines(invoice.Id)];

    public List<PurchaseOrder> Orders() => store.LatestOrders(500);

    public List<OrderLine> Lines(PurchaseOrder order) => store.OrderLines(order.Id);

    public async Task<Page<Movement>> Movements(int page, string? itemId, string? type)
    {
        if (!IsOnline) throw new FormException(Tr("Needs a connection."));
        var query = $"stock-ledger?per_page=50&page={page}" + (itemId == null ? "" : $"&item_id={itemId}") + (type == null ? "" : $"&type={type}");
        return Json.Read<Page<Movement>>(await api.Get(query));
    }
}
