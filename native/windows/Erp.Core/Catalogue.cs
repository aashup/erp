namespace Erp.Core;

public record StockRow(Item Item, Godown Godown, double Quantity, StockStatus Status);

public enum StockStatus { Ok, Low, Out }

public enum ExpiryStatus { Ok, Soon, Expired, None }

/// <summary>Items, stock and parties from the local database with what waits, held in memory for searching.</summary>
public sealed class Catalogue
{
    /// <summary>Inactive ones too.</summary>
    public IReadOnlyList<Item> AllItems { get; }
    public IReadOnlyList<Item> Items { get; }
    public IReadOnlyList<ItemGroup> Groups { get; }
    public IReadOnlyList<Unit> Units { get; }
    public IReadOnlyList<Party> Customers { get; }
    public IReadOnlyList<Party> Vendors { get; }
    public IReadOnlyList<Godown> Godowns { get; }
    /// <summary>By expiry, those without one last.</summary>
    public IReadOnlyList<Batch> Batches { get; }
    /// <summary>The default godown, which POS sells from.</summary>
    public Godown? Godown { get; }

    readonly Dictionary<string, Item> items;
    readonly Dictionary<string, Party> parties;
    readonly Dictionary<string, Godown> godowns;
    readonly Dictionary<string, Batch> batches;
    readonly ILookup<string, AlternateUnit> units;
    readonly Dictionary<(string Item, string Godown), double> stock = [];
    readonly Dictionary<string, double> itemStock = [], batchStock = [];

    public Catalogue(Store store, string companyId)
    {
        var waiting = store.Waiting(companyId);
        IEnumerable<T> Local<T>(string kind) => waiting.Where(w => w.Kind == kind).Select(w => Json.Read<T>(w.Local));

        AllItems = [.. ByName(store.All<Item>("items"), i => i.Name)];
        Items = [.. AllItems.Where(i => i.IsActive)];
        items = AllItems.ToDictionary(i => i.Id);
        Groups = [.. ByName(store.All<ItemGroup>("item_groups"), g => g.Name)];
        Units = [.. ByName(store.All<Unit>("units").Where(u => u.Status == "active"), u => u.Label)];
        units = store.All<AlternateUnit>("item_alternate_units").ToLookup(u => u.ItemId);
        Godowns = [.. ByName(store.All<Godown>("godowns"), g => g.Name)];
        godowns = Godowns.ToDictionary(g => g.Id);
        Godown = Godowns.FirstOrDefault(g => g.IsDefault) ?? Godowns.FirstOrDefault();

        // What waits comes first: it is newer than the downloaded row
        parties = Local<Party>("party").Concat(store.All<Party>("parties")).DistinctBy(p => p.Id).ToDictionary(p => p.Id);
        Customers = [.. ByName(parties.Values.Where(p => p.Type is "customer" or "both" && p.IsActive && p.Name != Erp.Core.Party.WalkIn), p => p.Name)];
        Vendors = [.. ByName(parties.Values.Where(p => p.Type is "vendor" or "both" && p.IsActive), p => p.Name)];
        Batches = [.. Local<Batch>("batch").Concat(store.All<Batch>("batches")).DistinctBy(b => b.Id)
            .OrderBy(b => Format.Day(b.ExpiryDate) ?? DateOnly.MaxValue).ThenBy(b => b.BatchNumber, StringComparer.Ordinal)];
        batches = Batches.ToDictionary(b => b.Id);

        foreach (var b in store.All<StockBalance>("stock_balances")) Change(b.ItemId, b.GodownId, b.BatchId, b.Quantity);
        foreach (var bill in Local<Invoice>("pos"))
            foreach (var line in bill.Lines ?? []) Change(line.ItemId, bill.GodownId, null, -line.Quantity);
        foreach (var invoice in Local<PurchaseInvoice>("purchase"))
            foreach (var line in invoice.Lines ?? []) Change(line.ItemId, line.GodownId, line.BatchId, line.Quantity * line.ConversionFactor);
    }

    static IEnumerable<T> ByName<T>(IEnumerable<T> rows, Func<T, string> name) => rows.OrderBy(name, StringComparer.CurrentCultureIgnoreCase);

    void Change(string itemId, string? godownId, string? batchId, double quantity)
    {
        void Add<TKey>(Dictionary<TKey, double> sums, TKey key) where TKey : notnull => sums[key] = sums.GetValueOrDefault(key) + quantity;
        if (godownId != null) Add(stock, (itemId, godownId));
        if (batchId != null) Add(batchStock, batchId);
        Add(itemStock, itemId);
    }

    // POS

    public double Stock(string itemId) => Godown == null ? 0 : stock.GetValueOrDefault((itemId, Godown.Id));

    public List<Item> Search(string text, string? groupId = null) =>
        [.. Items.Where(i => (groupId == null || i.ItemGroupId == groupId) && (Has(i.Name, text) || Has(i.Sku, text))).Take(60)];

    /// <summary>What Enter or a barcode scanner adds: the exact SKU, else the first match.</summary>
    public Item? Pick(string text, string? groupId = null)
    {
        text = text.Trim();
        if (text == "") return null;
        return Items.FirstOrDefault(i => string.Equals(i.Sku, text, StringComparison.OrdinalIgnoreCase)) ?? Search(text, groupId).FirstOrDefault();
    }

    public List<Party> SearchCustomers(string text) => Search(Customers, text);

    public List<Party> SearchVendors(string text) => Search(Vendors, text);

    /// <summary>Everyone money can be paid to or received from.</summary>
    public List<Party> SearchParties(string text) => Search(ByName(parties.Values.Where(p => p.IsActive && p.Name != Erp.Core.Party.WalkIn), p => p.Name), text);

    static List<Party> Search(IEnumerable<Party> parties, string text) => [.. parties.Where(p => Has(p.Name, text) || Has(p.Phone, text)).Take(60)];

    /// <summary>True when the user must confirm: more than the stock, unless the stock is already negative.</summary>
    public bool Exceeds(string itemId, double quantity) => Stock(itemId) >= 0 && quantity > Stock(itemId);

    // Purchase and inventory

    public Item? Item(string? id) => id == null ? null : items.GetValueOrDefault(id);
    public Party? Party(string? id) => id == null ? null : parties.GetValueOrDefault(id);
    public Godown? FindGodown(string? id) => id == null ? null : godowns.GetValueOrDefault(id);
    public Batch? Batch(string? id) => id == null ? null : batches.GetValueOrDefault(id);
    public IEnumerable<AlternateUnit> AlternateUnits(Item item) => units[item.Id];
    public IEnumerable<Batch> BatchesOf(Item item) => Batches.Where(b => b.ItemId == item.Id);

    /// <summary>In all godowns.</summary>
    public double TotalStock(Item item) => itemStock.GetValueOrDefault(item.Id);
    public double BatchStock(Batch batch) => batchStock.GetValueOrDefault(batch.Id);

    public StockStatus Status(Item item) => TotalStock(item) switch
    {
        <= 0 => StockStatus.Out,
        var left when left < item.ReorderLevel => StockStatus.Low,
        _ => StockStatus.Ok,
    };

    public static ExpiryStatus Status(Batch batch, DateOnly today)
    {
        if (Format.Day(batch.ExpiryDate) is not { } expiry) return ExpiryStatus.None;
        return expiry < today ? ExpiryStatus.Expired : expiry <= today.AddDays(30) ? ExpiryStatus.Soon : ExpiryStatus.Ok;
    }

    public IEnumerable<Item> FindItems(string text) => AllItems.Where(i => Has(i.Name, text) || Has(i.Sku, text) || Has(i.HsnCode, text));

    public IEnumerable<StockRow> FindStock(string text, string? godownId, bool lowOnly) =>
        from entry in stock
        let item = Item(entry.Key.Item)
        let godown = FindGodown(entry.Key.Godown)
        where item != null && godown != null && (godownId == null || godown.Id == godownId) && (Has(item.Name, text) || Has(item.Sku, text))
        let status = Status(item)
        where !lowOnly || status != StockStatus.Ok
        orderby item.Name, godown.Name
        select new StockRow(item, godown, entry.Value, status);

    public IEnumerable<Batch> FindBatches(string text, ExpiryStatus? status) => Batches.Where(b =>
        (Has(b.BatchNumber, text) || Has(Item(b.ItemId)?.Name, text)) && (status == null || Status(b, Format.Today) == status));

    static bool Has(string? value, string text) => value?.Contains(text.Trim(), StringComparison.OrdinalIgnoreCase) == true;
}
