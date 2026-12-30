using System.Text.Json;

namespace Erp.Core;

public record SaleResult(Invoice Bill, bool Queued);

public record HeldBill(Invoice Bill, bool OnlyHere);

/// <summary>
/// Everything the screens use: who is signed in, the open cart, saving, and syncing.
/// Methods that change the cart await without ConfigureAwait(false), so it changes only on the screens' thread.
/// </summary>
public sealed partial class ErpSession
{
    readonly Store store;
    readonly Api api;
    readonly Func<string, string> protect;
    readonly Lock gate = new();
    HashSet<string> permissions = [];
    Task? running;
    CancellationTokenSource stop = new();
    DateTimeOffset nextSync;

    /// <param name="protect">Encrypts the token for the database.</param>
    /// <param name="unprotect">Decrypts it; null if it can no longer be read.</param>
    public ErpSession(Store store, HttpMessageHandler handler, Func<string, string> protect, Func<string, string?> unprotect)
    {
        this.store = store;
        this.protect = protect;
        api = new Api(handler);
        api.Reached += SetOnline;
        api.TokenRejected += EndSession;
        if (store["server"] is { } server) api.Server = server;
        if (store["language"] is { } language) Texts.IsHindi = language == "hi";
        if (store["token"] is { } saved && unprotect(saved) is { } token && store["user"] is { } user)
        {
            api.Token = token;
            User = Json.Read<User>(user);
            permissions = [.. Json.Read<string[]>(store["permissions"] ?? "[]")];
            Load(User);
        }
    }

    public User? User { get; private set; }
    public Cart Cart { get; } = new();
    /// <summary>The purchase invoice or order being entered. Kept like the cart.</summary>
    public PurchaseForm? Form { get; set; }
    public Catalogue? Catalogue { get; private set; }
    public Accounts? Accounts { get; private set; }
    /// <summary>The time all accounting pages show, kept while the app is open.</summary>
    public PeriodChoice Period { get; private set; } = new();
    public bool IsOnline { get; private set; } = true;
    public bool IsSyncing { get; private set; }
    /// <summary>The server ended the session, so the sign-in page should say why it is shown.</summary>
    public bool SessionEnded { get; private set; }
    public Invoice? LastBill { get; private set; }

    public string Server => api.Server;
    public DateTimeOffset? LastSync => store["last_synced_at"] == null || store["last_sync"] is not { } at ? null : DateTimeOffset.Parse(at);
    public bool IsWidePaper => store["paper"] == "3inch";
    public bool Has(string permission) => permissions.Contains(permission);

    /// <summary>Settings of the screens, such as the theme.</summary>
    public string? this[string setting] { get => store["ui." + setting]; set => store["ui." + setting] = value; }

    /// <summary>Something the screens show has changed. Can come from any thread.</summary>
    public event Action? Changed;

    string CompanyId => User?.CompanyId ?? throw new InvalidOperationException("Not signed in");

    public void SetLanguage(bool hindi)
    {
        Texts.IsHindi = hindi;
        store["language"] = hindi ? "hi" : "en";
        Changed?.Invoke();
    }

    // Sign-in

    /// <summary>Returns why the address cannot be used, or null once it is saved.</summary>
    public async Task<string?> SetServer(string text)
    {
        if (ServerAddress.Normalize(text) is not { } server)
            return Texts.Tr("Enter an address that starts with https://. Plain http:// works only inside your own network.");
        if (!await api.Answers(server).ConfigureAwait(false)) return Texts.Tr("No ERP server answered at this address.");
        api.Server = server;
        store["server"] = server;
        SetOnline(true);
        return null;
    }

    public async Task SignIn(string email, string password)
    {
        await StopSync();
        var body = JsonSerializer.Serialize(new { email = email.Trim(), password, device_name = "ERP X for Windows" });
        var answer = Json.Read<SignIn>((await api.Post("login", body)).GetProperty("data"));

        // The same company can also exist on another server, with other data
        var owner = $"{api.Server} {answer.User.CompanyId}";
        if (store["owner"] != owner)
        {
            store.ClearDownloaded();
            Cart.Clear();
            Form = null;
            Period = new();
            LastBill = null;
        }
        store["owner"] = owner;
        store["user"] = Json.Write(answer.User);
        store["permissions"] = Json.Write(answer.Permissions);
        store["token"] = protect(answer.Token);
        api.Token = answer.Token;
        permissions = [.. answer.Permissions];
        SessionEnded = false;
        User = answer.User;
        Refresh();
        _ = SyncQuietly();
    }

    public async Task SignOut()
    {
        await StopSync();
        // Goes out with the token it ends; the user does not wait for the answer
        _ = api.Post("logout", "{}").ContinueWith(t => _ = t.Exception, TaskScheduler.Default);
        Forget();
        store.ClearDownloaded();
        Cart.Clear();
        Form = null;
        Period = new();
        LastBill = null;
        Changed?.Invoke();
    }

    /// <summary>The server no longer accepts the token. Data, waiting documents, the cart and an open form stay.</summary>
    void EndSession(string token)
    {
        // The answer to a request from before a new sign-in says nothing about the new session
        if (token != api.Token || User == null) return;
        SessionEnded = true;
        Forget();
        Changed?.Invoke();
    }

    void Forget()
    {
        api.Token = null;
        User = null;
        Catalogue = null;
        Accounts = null;
        permissions = [];
        store["token"] = null;
        store["user"] = null;
        store["permissions"] = null;
    }

    // Sync

    /// <summary>Called every 15 seconds.</summary>
    public async Task Tick()
    {
        if (User == null) return;
        if (!IsOnline)
        {
            if (await api.Answers(api.Server).ConfigureAwait(false)) SetOnline(true);
        }
        else if (DateTimeOffset.UtcNow >= nextSync) await SyncQuietly().ConfigureAwait(false);
    }

    void SetOnline(bool online)
    {
        if (IsOnline == online) return;
        IsOnline = online;
        Changed?.Invoke();
        if (online) _ = SyncQuietly();
    }

    /// <summary>For syncs nobody waits for: the next one tries again.</summary>
    public async Task SyncQuietly()
    {
        try { await Sync().ConfigureAwait(false); }
        catch (Exception e) when (e is UnreachableException or RefusedException or OperationCanceledException) { }
    }

    /// <summary>Sends what waits, then downloads changes. Calls made while one is running share it.</summary>
    public Task Sync()
    {
        lock (gate)
        {
            if (User == null) return Task.CompletedTask;
            if (running is { IsCompleted: false }) return running;
            var (companyId, cancel) = (CompanyId, stop.Token);
            return running = Task.Run(() => SyncNow(companyId, cancel));
        }
    }

    /// <summary>For after a save: a sync that is already running may have passed that table.</summary>
    async Task SyncAgain()
    {
        await RunningSync().ConfigureAwait(false);
        await SyncQuietly().ConfigureAwait(false);
    }

    /// <summary>Waits for the sync that is running now, whatever becomes of it.</summary>
    Task RunningSync()
    {
        lock (gate) return running?.ContinueWith(t => _ = t.Exception, TaskScheduler.Default) ?? Task.CompletedTask;
    }

    async Task StopSync()
    {
        Task? current;
        lock (gate)
        {
            stop.Cancel();
            stop = new();
            current = running;
        }
        if (current != null) await current.ContinueWith(t => _ = t.Exception, TaskScheduler.Default).ConfigureAwait(false);
    }

    async Task SyncNow(string companyId, CancellationToken cancel)
    {
        IsSyncing = true;
        Changed?.Invoke();
        try
        {
            nextSync = DateTimeOffset.UtcNow.AddMinutes(5);
            if (await SendRecords(companyId, cancel).ConfigureAwait(false)) await SendDocuments(companyId, cancel).ConfigureAwait(false);
            await Pull(cancel).ConfigureAwait(false);
            var settings = (await api.Get("company-settings", cancel).ConfigureAwait(false)).GetProperty("data");
            cancel.ThrowIfCancellationRequested();
            store["paper"] = settings.ValueKind == JsonValueKind.Object && settings.TryGetProperty("thermal_printer_paper_size", out var size) ? size.ToString() : null;
        }
        finally
        {
            IsSyncing = false;
            if (!cancel.IsCancellationRequested) Refresh();
        }
    }

    /// <summary>The tables of the documents that go through /sync/push.</summary>
    static readonly Dictionary<string, string> RecordTables = new() { ["party"] = "parties", ["ledger"] = "ledgers", ["batch"] = "batches" };

    /// <summary>Sends customers, vendors, ledgers and batches. False when the server wants no more for now.</summary>
    async Task<bool> SendRecords(string companyId, CancellationToken cancel)
    {
        var waiting = store.Waiting(companyId).Where(w => RecordTables.ContainsKey(w.Kind) && w.Error == null).ToList();
        if (waiting.Count == 0) return true;
        try
        {
            var failed = await Push(waiting, cancel).ConfigureAwait(false);
            foreach (var record in waiting)
                if (failed.TryGetValue(record.Id, out var error)) store.SetError(companyId, record, error);
                else store.MarkSent(companyId, record, RecordTables[record.Kind], record.Local);
        }
        catch (RefusedException e) when (e.Status != 401)
        {
            if (e.Status is 408 or 429) return false;
            if (!e.TryLater) foreach (var record in waiting) store.SetError(companyId, record, e.Message);
        }
        return true;
    }

    /// <summary>Returns the reasons of the refused records by id.</summary>
    async Task<Dictionary<string, string>> Push(List<WaitingDocument> records, CancellationToken cancel = default)
    {
        var changes = records.GroupBy(r => r.Kind).OrderBy(g => g.Key == "batch").ThenBy(g => g.Key == "ledger")
            .Select(g => $$"""{"table":"{{RecordTables[g.Key]}}","records":[{{string.Join(",", g.Select(r => r.Body))}}]}""");
        var answer = await api.Post("sync/push", $$"""{"changes":[{{string.Join(",", changes)}}]}""", cancel).ConfigureAwait(false);
        return answer.GetProperty("failed").EnumerateArray().ToDictionary(f => f.GetProperty("id").GetString()!, f => f.GetProperty("error").ToString());
    }

    async Task SendDocuments(string companyId, CancellationToken cancel)
    {
        var waiting = store.Waiting(companyId);
        var ids = waiting.Select(w => w.Id).ToHashSet();
        foreach (var document in waiting.Where(w => !RecordTables.ContainsKey(w.Kind) && w.Error == null))
        {
            if (Names(document.Body, ids)) continue;
            (string Path, string? Table) target = document.Kind switch
            {
                "purchase" => ("purchase-invoices", "purchase_invoices"),
                "payment" => ("payment-receipts", null), // the pull has no payments
                _ => ("pos/checkout", "sales_invoices"),
            };
            try
            {
                var answer = await api.Post(target.Path, document.Body, cancel).ConfigureAwait(false);
                store.MarkSent(companyId, document, target.Table, answer.GetProperty("data").GetRawText());
                ids.Remove(document.Id);
            }
            catch (RefusedException e) when (!e.TryLater)
            {
                store.SetError(companyId, document, e.Message);
            }
            catch (RefusedException e) when (e.Status is 408 or 429)
            {
                return;
            }
            catch (RefusedException e) when (e.Status != 401)
            {
                // A server fault with this one must not hold back the others
            }
        }
    }

    /// <summary>True when a document names something that the server does not have yet.</summary>
    bool NeedsWaiting(string companyId, string body) => Names(body, [.. store.Waiting(companyId).Select(w => w.Id)]);

    /// <summary>True when a document names a customer, vendor, batch or invoice with one of these ids.</summary>
    static bool Names(string body, HashSet<string> ids)
    {
        if (ids.Count == 0) return false;
        var document = Json.Read<JsonElement>(body);
        bool Has(JsonElement part, string field) => part.TryGetProperty(field, out var id) && ids.Contains(id.GetString() ?? "");
        return Has(document, "party_id") || Has(document, "sales_invoice_id") || Has(document, "purchase_invoice_id")
            || (document.TryGetProperty("lines", out var lines) && lines.EnumerateArray().Any(l => Has(l, "batch_id")));
    }

    async Task Pull(CancellationToken cancel)
    {
        var query = store["last_synced_at"] is { } since ? "?last_synced_at=" + Uri.EscapeDataString(since) : "";
        while (true)
        {
            var page = await api.Get("sync/pull" + query, cancel).ConfigureAwait(false);
            cancel.ThrowIfCancellationRequested();
            store.SavePage(page.GetProperty("data"));
            if (!page.GetProperty("has_more").GetBoolean())
            {
                // Only now: an interrupted pull must start again, not skip the rest
                store["last_synced_at"] = page.GetProperty("synced_at").GetString();
                store["last_sync"] = DateTimeOffset.UtcNow.ToString("O");
                return;
            }
            query = "?cursor=" + Uri.EscapeDataString(page.GetProperty("next_cursor").GetString()!);
        }
    }

    /// <summary>Reads items, stock and customers again after the local data changed.</summary>
    void Refresh()
    {
        if (User is { } user) Load(user);
        Changed?.Invoke();
    }

    void Load(User user)
    {
        Catalogue = new Catalogue(store, user.CompanyId);
        Accounts = new Accounts(store, user.CompanyId);
    }

    // POS

    string GodownId => Catalogue?.Godown?.Id ?? throw new RefusedException(0, Texts.Tr("No godown configured"));

    static string Iso(DateTimeOffset date) => date.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'");

    public async Task<SaleResult> Checkout(Payment payment)
    {
        var (companyId, godownId, now) = (CompanyId, GodownId, DateTimeOffset.UtcNow);
        var body = new Dictionary<string, object?>
        {
            ["id"] = Cart.BillId, ["party_id"] = Cart.Customer?.Id, ["godown_id"] = godownId, ["is_inter_state"] = Cart.InterState,
            ["invoice_date"] = Iso(now), ["notes"] = Cart.Notes, ["round_off"] = Cart.Totals.RoundOff, ["lines"] = Cart.Request(),
        };
        if (payment.IsPost) body["post_payment"] = true;
        else
        {
            body["payments"] = payment.Rows;
            body["amount_tendered"] = payment.Tendered;
            body["change_amount"] = payment.Change;
        }
        var json = Json.Write(body);
        var local = Cart.Local(godownId, $"OFFLINE-{now.ToUnixTimeMilliseconds()}", now, "confirmed", payment.Paid);

        // The server does not know a waiting customer: the sync sends the customer first, then this bill
        var saved = NeedsWaiting(companyId, json) ? null : await SendNow("pos/checkout", json);
        if (saved is { } answer)
        {
            store.Save("sales_invoices", local.Id, answer.GetRawText());
            LastBill = Json.Read<Invoice>(answer);
        }
        else
        {
            store.Queue(companyId, "pos", local.Id, json, Json.Write(local));
            LastBill = local;
        }
        Cart.Clear();
        Saved();
        return new(LastBill, saved == null);
    }

    /// <summary>The "data" of the answer, or null if the server cannot be reached.</summary>
    async Task<JsonElement?> SendNow(string path, string json)
    {
        if (!IsOnline) return null;
        try { return (await api.Post(path, json).ConfigureAwait(false)).GetProperty("data"); }
        catch (UnreachableException) { return null; }
    }

    public async Task<Party> AddCustomer(string name, string phone)
    {
        var companyId = CompanyId;
        var number = phone.Trim() is { Length: > 0 } typed ? typed : null;
        Party customer;
        if (await SendNow("pos/quick-party", Json.Write(new { name = name.Trim(), phone = number })) is { } saved)
        {
            customer = Json.Read<Party>(saved);
            store.Save("parties", customer.Id, saved.GetRawText());
        }
        else
        {
            // Sent later through /sync/push, which needs more than pos.create
            if (!Has("party.create")) throw new UnreachableException();
            customer = new(Guid.NewGuid().ToString(), companyId, name.Trim(), number, null, "customer", true);
            var body = Json.Write(new { customer.Id, customer.Name, customer.Phone, customer.Type, customer.IsActive });
            store.Queue(companyId, "party", customer.Id, body, Json.Write(customer));
        }
        Refresh();
        return customer;
    }

    public async Task Hold()
    {
        var (companyId, godownId, now) = (CompanyId, GodownId, DateTimeOffset.UtcNow);
        var body = Json.Write(new Dictionary<string, object?>
        {
            ["party_id"] = Cart.Customer?.Id, ["godown_id"] = godownId, ["is_inter_state"] = Cart.InterState,
            ["invoice_date"] = Iso(now), ["notes"] = Cart.Notes, ["lines"] = Cart.Request(),
        });
        var local = Cart.Local(godownId, $"HOLD-{now.ToUnixTimeMilliseconds()}", now, "draft", 0);
        if (NeedsWaiting(companyId, body) || await SendNow("pos/hold", body) == null) store.Hold(companyId, local);
        Cart.Clear();
        Changed?.Invoke();
    }

    public async Task<List<HeldBill>> HeldBills()
    {
        List<HeldBill> bills = [.. store.Held(CompanyId).Select(b => new HeldBill(b, true))];
        if (!IsOnline) return bills;
        try
        {
            var answer = await api.Get("pos/held").ConfigureAwait(false);
            bills.AddRange(Json.Read<Invoice[]>(answer.GetProperty("data")).Select(b => new HeldBill(b, false)));
        }
        catch (UnreachableException) { }
        return bills;
    }

    public async Task DeleteHeld(HeldBill held)
    {
        if (held.OnlyHere) store.DeleteHeld(CompanyId, held.Bill.Id);
        else await api.Delete("pos/held/" + held.Bill.Id).ConfigureAwait(false);
    }

    public async Task Resume(HeldBill held)
    {
        if (Cart.Lines.Count > 0) throw new RefusedException(0, Texts.Tr("Finish or hold the current bill first."));
        await DeleteHeld(held);
        Cart.Load(held.Bill);
        Changed?.Invoke();
    }

    // Bills and waiting documents

    /// <summary>The last 100 bills, including those not sent yet.</summary>
    public List<Invoice> Bills()
    {
        var names = store.All<Party>("parties").ToDictionary(p => p.Id);
        var waiting = Waiting().Where(w => w.Kind == "pos").Select(w => Json.Read<Invoice>(w.Local)).ToList();
        var ids = waiting.Select(w => w.Id).ToHashSet();
        return [.. store.LatestInvoices(100).Where(b => !ids.Contains(b.Id))
            .Select(b => b with { Party = b.Party ?? (b.PartyId != null ? names.GetValueOrDefault(b.PartyId) : null) })
            .Concat(waiting).OrderByDescending(b => b.InvoiceDate).Take(100)];
    }

    /// <summary>The bill with its lines, which are downloaded as a separate table.</summary>
    public Invoice WithLines(Invoice bill) => bill.Lines != null ? bill : bill with
    {
        Lines = [.. store.InvoiceLines(bill.Id).Select(l => l with { Item = l.Item ?? store.Find<ItemName>("items", l.ItemId) })],
    };

    public List<WaitingDocument> Waiting() => User is { } user ? store.Waiting(user.CompanyId) : [];

    public void Retry(WaitingDocument document)
    {
        store.SetError(CompanyId, document, null);
        Changed?.Invoke();
        _ = SyncAgain();
    }

    public void Discard(WaitingDocument document)
    {
        store.Discard(CompanyId, document.Id);
        Refresh();
    }

    public Uri WhatsApp(Invoice bill) => Receipt.WhatsApp(bill, Server);
}
