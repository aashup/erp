using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

static class InventoryPages
{
    static Button? Add(ErpSession erp, string text, Func<Task> work) => erp.Has("inventory.create") ? Ui.Button(text, work, accent: true) : null;

    static UIElement[] EditButton(ErpSession erp, Func<Task> work) => erp.Has("inventory.edit") ? [Ui.IconButton(Symbol.Edit, Tr("Edit"), () => Ui.Run(work))] : [];

    static string Money(double? amount) => amount is { } value ? Format.Number(value) : "";

    static string Active(bool active) => active ? Tr("Active") : Tr("Inactive");

    // Items

    public static IScreen Items(ErpSession erp, Action<Item> showMovements)
    {
        var search = new TextBox { PlaceholderText = Tr("Search name, SKU or HSN") };
        var groups = new Dictionary<string, string>();
        var table = new Table<Item>(
        [
            new(Tr("Name"), "*", i => i.IsActive ? i.Name : $"{i.Name} ({Tr("Inactive")})", false, i => i.IsActive ? null : Ui.Warning),
            new(Tr("SKU"), "110", i => i.Sku ?? ""),
            new(Tr("HSN code"), "80", i => i.HsnCode ?? ""),
            new(Tr("Unit"), "60", i => i.Unit ?? ""),
            new(Tr("Category"), "110", i => groups.GetValueOrDefault(i.ItemGroupId ?? "", "")),
            new(Tr("GST %"), "55", i => Format.Quantity(i.Igst), true),
            new(Tr("Purchase price"), "95", i => Money(i.PurchasePrice), true),
            new(Tr("Selling price"), "95", i => Money(i.SellingPrice), true),
            new(Tr("Stock"), "80", i => Format.Quantity(erp.Catalogue?.TotalStock(i) ?? 0), true),
        ], Tr("No items found"), showMovements, item => EditButton(erp, () => EditItem(erp, item)), 48);
        return new ListPage(Tr("Items"), Add(erp, Tr("New item"), () => EditItem(erp, null)), [search], table.View, () =>
        {
            groups = erp.Catalogue?.Groups.ToDictionary(g => g.Id, g => g.Name) ?? [];
            table.Show(erp.Catalogue?.FindItems(search.Text) ?? []);
        });
    }

    static async Task EditItem(ErpSession erp, Item? item)
    {
        if (erp.Catalogue is not { } catalogue) return;
        var form = new ItemForm(item, catalogue);
        // The present unit of an item can be missing from the active ones
        IEnumerable<(string?, string)> Units(string? present)
        {
            var units = catalogue.Units.Select(u => ((string?)u.Value, u.Label));
            return present == null || catalogue.Units.Any(u => u.Value == present) ? units : units.Prepend((present, present));
        }

        var others = Ui.Column(8);
        void ShowUnits()
        {
            others.Children.Clear();
            foreach (var row in form.Units)
            {
                var remove = Ui.IconButton(Symbol.Delete, Tr("Delete"), () =>
                {
                    form.Units.Remove(row);
                    ShowUnits();
                });
                void Default(bool purchase, bool on)
                {
                    form.SetDefault(row, purchase, on);
                    ShowUnits();
                }
                others.Children.Add(Ui.Columns("* * * auto auto",
                    Field.Choice(Tr("Unit"), Units(row.Unit), row.Unit, u =>
                    {
                        row.Unit = u;
                        ShowUnits();
                    }),
                    Field.Text(row.Unit == null ? Tr("Quantity") : Tr("{unit} contains", ("unit", row.Unit)), row.Factor, t => row.Factor = t),
                    Field.Text(Tr("Selling price"), row.SellingPrice, t => row.SellingPrice = t),
                    Ui.Column(0, Field.Check(Tr("Default for purchase"), row.ForPurchase, on => Default(true, on)), Field.Check(Tr("Default for sale"), row.ForSale, on => Default(false, on))),
                    remove));
            }
        }
        ShowUnits();
        var addUnit = Ui.Button(Tr("Add unit"), () =>
        {
            form.Units.Add(new());
            ShowUnits();
        });
        addUnit.HorizontalAlignment = HorizontalAlignment.Left;

        var fields = Ui.Column(12,
            Field.Text(Tr("Name"), form.Name, t => form.Name = t),
            Ui.Columns("* * *", Field.Text(Tr("SKU"), form.Sku, t => form.Sku = t), Field.Text(Tr("HSN code"), form.Hsn, t => form.Hsn = t), Field.Text(Tr("GST %"), form.Gst, t => form.Gst = t)),
            Ui.Columns("* * *",
                Field.Choice(Tr("Unit"), Units(form.Unit), form.Unit, u => form.Unit = u),
                Field.Choice(Tr("Category"), catalogue.Groups.Select(g => ((string?)g.Id, g.Name)).Prepend((null, Tr("None"))), form.GroupId, g => form.GroupId = g),
                Field.Text(Tr("Reorder level"), form.ReorderLevel, t => form.ReorderLevel = t)),
            Ui.Columns("* * *", Field.Text(Tr("MRP"), form.Mrp, t => form.Mrp = t), Field.Text(Tr("Purchase price"), form.PurchasePrice, t => form.PurchasePrice = t), Field.Text(Tr("Selling price"), form.SellingPrice, t => form.SellingPrice = t)),
            Field.Check(Tr("Track batches and expiry"), form.IsBatchTracked, on => form.IsBatchTracked = on));
        if (item != null) fields.Children.Add(Field.Check(Tr("Active"), form.IsActive, on => form.IsActive = on));
        fields.Children.Add(Ui.Text(Tr("Other units"), "Subtitle"));
        fields.Children.Add(others);
        fields.Children.Add(addUnit);
        await new FormDialog(erp, item == null ? Tr("New item") : Tr("Edit item"), fields, () => erp.SaveItem(form), online: true, width: 860).Show();
    }

    // Stock

    public static IScreen Stock(ErpSession erp)
    {
        string? godown = null;
        var lowOnly = false;
        var search = new TextBox { PlaceholderText = Tr("Search item") };
        var table = new Table<StockRow>(
        [
            new(Tr("Item"), "*", r => r.Item.Name),
            new(Tr("SKU"), "130", r => r.Item.Sku ?? ""),
            new(Tr("Godown"), "160", r => r.Godown.Name),
            new(Tr("Stock"), "100", r => Format.Quantity(r.Quantity), true),
            new(Tr("Unit"), "70", r => r.Item.Unit ?? ""),
            new(Tr("Reorder level"), "110", r => Format.Quantity(r.Item.ReorderLevel), true),
            new(Tr("Status"), "130", r => r.Status switch { StockStatus.Out => Tr("Out of stock"), StockStatus.Low => Tr("Low"), _ => Tr("OK") }, false,
                r => r.Status switch { StockStatus.Out => Ui.Bad, StockStatus.Low => Ui.Warning, _ => Ui.Good }),
        ], Tr("Nothing found"));
        void Show() => table.Show(erp.Catalogue?.FindStock(search.Text, godown, lowOnly) ?? []);
        var godowns = Field.Choice(null, (erp.Catalogue?.Godowns ?? []).Select(g => ((string?)g.Id, g.Name)).Prepend((null, Tr("All godowns"))), godown, g =>
        {
            godown = g;
            Show();
        });
        var low = Field.Check(Tr("Low or out of stock only"), false, on =>
        {
            lowOnly = on;
            Show();
        });
        return new ListPage(Tr("Stock"), null, [search, godowns, low], table.View, Show);
    }

    // Batches

    public static IScreen Batches(ErpSession erp)
    {
        ExpiryStatus? status = null;
        var search = new TextBox { PlaceholderText = Tr("Search item or batch") };
        var offline = Ui.Offline();
        var waiting = new HashSet<string>();

        async Task Delete(Batch batch)
        {
            if (await Ui.Confirm(Tr("Delete"), Tr("Delete batch {name}? This cannot be undone.", ("name", batch.BatchNumber)), Tr("Delete"))) await erp.DeleteBatch(batch);
        }

        static ExpiryStatus Of(Batch batch) => Catalogue.Status(batch, Format.Today);
        var table = new Table<Batch>(
        [
            new(Tr("Item"), "*", b => erp.Catalogue?.Item(b.ItemId)?.Name ?? ""),
            new(Tr("Batch number"), "140", b => b.BatchNumber),
            new(Tr("Manufacturing date"), "110", b => Format.Date(b.ManufacturingDate)),
            new(Tr("Expiry"), "100", b => Format.Date(b.ExpiryDate)),
            new(Tr("Stock"), "80", b => Format.Quantity(erp.Catalogue?.BatchStock(b) ?? 0), true),
            new(Tr("Purchase price"), "100", b => Money(b.PurchasePrice), true),
            new(Tr("Selling price"), "100", b => Money(b.SellingPrice), true),
            new(Tr("Status"), "120", b => Of(b) switch { ExpiryStatus.Expired => Tr("Expired"), ExpiryStatus.Soon => Tr("Expiring soon"), ExpiryStatus.None => Tr("No expiry"), _ => Tr("OK") }, false,
                b => Of(b) switch { ExpiryStatus.Expired => Ui.Bad, ExpiryStatus.Soon => Ui.Warning, ExpiryStatus.None => null, _ => Ui.Good }),
        ], Tr("Nothing found"), null, batch =>
        {
            var edit = EditButton(erp, () => BatchChoice.Edit(erp, batch, null));
            // One that waits can be discarded under Waiting instead
            if (!erp.Has("inventory.delete") || waiting.Contains(batch.Id)) return edit;
            var delete = Ui.IconButton(Symbol.Delete, Tr("Delete"), () => Ui.Run(() => Delete(batch)));
            delete.IsEnabled = erp.IsOnline;
            return [.. edit, delete];
        }, 96);
        void Show()
        {
            offline.Visibility = erp.IsOnline || !erp.Has("inventory.delete") ? Visibility.Collapsed : Visibility.Visible;
            waiting = [.. erp.Waiting().Select(w => w.Id)];
            table.Show(erp.Catalogue?.FindBatches(search.Text, status) ?? []);
        }
        var filter = Field.Choice<ExpiryStatus?>(null, [(null, Tr("All")), (ExpiryStatus.Soon, Tr("Expiring soon")), (ExpiryStatus.Expired, Tr("Expired"))], null, s =>
        {
            status = s;
            Show();
        });
        return new ListPage(Tr("Batches"), Add(erp, Tr("New batch"), () => BatchChoice.Edit(erp, null, null)), [search, filter, offline], table.View, Show);
    }

    // Godowns and categories

    public static IScreen Godowns(ErpSession erp)
    {
        var table = new Table<Godown>(
        [
            new(Tr("Name"), "*", g => g.Name),
            new(Tr("Code"), "120", g => g.Code ?? ""),
            new(Tr("Address"), "2*", g => g.Address ?? ""),
            new(Tr("Default"), "100", g => g.IsDefault ? Tr("Default") : ""),
            new(Tr("Status"), "100", g => Active(g.IsActive)),
        ], Tr("Nothing found"), null, godown => EditButton(erp, () => Edit(godown)), 48);

        async Task Edit(Godown? godown)
        {
            var (name, code, address, active) = (godown?.Name ?? "", godown?.Code ?? "", godown?.Address ?? "", godown?.IsActive ?? true);
            var fields = Ui.Column(12, Field.Text(Tr("Name"), name, t => name = t), Field.Text(Tr("Code"), code, t => code = t), Field.Text(Tr("Address"), address, t => address = t));
            if (godown != null) fields.Children.Add(Field.Check(Tr("Active"), active, on => active = on));
            await new FormDialog(erp, godown == null ? Tr("New godown") : Tr("Edit godown"), fields, () => erp.SaveGodown(godown, name, code, address, active), online: true).Show();
        }
        return new ListPage(Tr("Godowns"), Add(erp, Tr("New godown"), () => Edit(null)), [], table.View, () => table.Show(erp.Catalogue?.Godowns ?? []));
    }

    public static IScreen Categories(ErpSession erp)
    {
        IReadOnlyList<ItemGroup> All() => erp.Catalogue?.Groups ?? [];
        var table = new Table<ItemGroup>(
        [
            new(Tr("Name"), "*", g => g.Name),
            new(Tr("Parent category"), "*", g => All().FirstOrDefault(p => p.Id == g.ParentId)?.Name ?? ""),
            new(Tr("Status"), "100", g => Active(g.IsActive)),
        ], Tr("Nothing found"), null, group => EditButton(erp, () => Edit(group)), 48);

        async Task Edit(ItemGroup? group)
        {
            var (name, parent, active) = (group?.Name ?? "", group?.ParentId, group?.IsActive ?? true);
            var fields = Ui.Column(12, Field.Text(Tr("Name"), name, t => name = t),
                Field.Choice(Tr("Parent category"), All().Where(g => g.Id != group?.Id).Select(g => ((string?)g.Id, g.Name)).Prepend((null, Tr("None"))), parent, p => parent = p));
            if (group != null) fields.Children.Add(Field.Check(Tr("Active"), active, on => active = on));
            await new FormDialog(erp, group == null ? Tr("New category") : Tr("Edit category"), fields, () => erp.SaveGroup(group, name, parent, active), online: true).Show();
        }
        return new ListPage(Tr("Categories"), Add(erp, Tr("New category"), () => Edit(null)), [], table.View, () => table.Show(All()));
    }
}

sealed class StockEntryPage : IScreen
{
    readonly ErpSession erp;
    readonly StockEntryForm form;
    readonly StackPanel fields = Ui.Column(12);
    readonly InfoBar message = new();
    readonly TextBlock offline = Ui.Offline();
    readonly Button save;
    bool saving;

    public FrameworkElement View { get; }

    public StockEntryPage(ErpSession erp)
    {
        this.erp = erp;
        form = new() { Godown = erp.Catalogue?.Godown };
        save = Ui.Button(Tr("Save"), Save, accent: true);
        var page = Ui.Column(16, Ui.Text(Tr("Stock Entry"), "Title"), message, fields, Ui.Row(12, save, offline));
        page.Width = 560;
        page.HorizontalAlignment = HorizontalAlignment.Left;
        View = new ScrollViewer { Content = page };
        Build();
    }

    public void Refresh()
    {
        save.IsEnabled = !saving && erp.IsOnline;
        offline.Visibility = erp.IsOnline ? Visibility.Collapsed : Visibility.Visible;
    }

    void Build()
    {
        if (erp.Catalogue is not { } catalogue) return;
        fields.Children.Clear();
        void Add(FrameworkElement field) => fields.Children.Add(field);
        Add(Field.Choice(Tr("Type"), [(StockEntryKind.Opening, Tr("Opening stock")), (StockEntryKind.Adjustment, Tr("Adjustment")), (StockEntryKind.Transfer, Tr("Transfer"))], form.Kind, kind =>
        {
            form.Kind = kind;
            Build();
        }));
        var item = new Picker<Item>(Tr("Search item"), Tr("No items found"), Tr("Choose an item"), false, text => erp.Catalogue?.Search(text) ?? [], i => (i.Name, i.Sku ?? ""), chosen =>
        {
            form.Choose(chosen!);
            Build();
        });
        item.Show(form.Item);
        Add(item.View);
        if (form.Item is { IsBatchTracked: true } tracked) Add(BatchChoice.Make(erp, tracked, form.Batch, b => form.Batch = b));
        var transfer = form.Kind == StockEntryKind.Transfer;
        Add(Field.Godown(transfer ? Tr("From godown") : Tr("Godown"), catalogue, form.Godown, g => form.Godown = g));
        if (transfer) Add(Field.Godown(Tr("To godown"), catalogue, form.To, g => form.To = g));
        if (form.Kind == StockEntryKind.Adjustment) Add(Field.Choice(Tr("Change"), [(false, Tr("Add")), (true, Tr("Reduce"))], form.Reduce, r => form.Reduce = r));
        var unit = form.Item?.Unit;
        Add(Ui.Columns("* *",
            Field.Text(unit == null ? Tr("Quantity") : $"{Tr("Quantity")} ({unit})", form.Quantity, t => form.Quantity = t),
            Field.Text(unit == null ? Tr("Rate") : Tr("Rate per {unit}", ("unit", unit)), form.Rate, t => form.Rate = t)));
        Add(Field.Text(Tr("Narration"), form.Narration, t => form.Narration = t));
    }

    async Task Save()
    {
        saving = true;
        message.IsOpen = false;
        Refresh();
        try
        {
            await erp.SaveStock(form);
            form.Clear();
            Build();
            (message.Severity, message.Message) = (InfoBarSeverity.Success, Tr("Saved"));
        }
        catch (Exception e) { (message.Severity, message.Message) = (InfoBarSeverity.Error, Ui.Reason(e)); }
        finally
        {
            message.IsOpen = true;
            saving = false;
            Refresh();
        }
    }
}

/// <summary>Every change of stock, straight from the server.</summary>
sealed class MovementsPage : IScreen
{
    readonly ErpSession erp;
    readonly Table<Movement> table;
    readonly InfoBar error = new() { Severity = InfoBarSeverity.Error, IsClosable = false };
    readonly TextBlock offline = Ui.Offline(), position = Ui.Text("");
    readonly Button previous, next;
    string? itemId, type;
    int page = 1, pages = 1, asked;
    bool started;

    public FrameworkElement View { get; }

    public MovementsPage(ErpSession erp, Item? item)
    {
        this.erp = erp;
        itemId = item?.Id;
        table = new(
        [
            new(Tr("Date"), "100", m => Format.Date(m.Date)),
            new(Tr("Item"), "*", m => m.Item?.Name ?? ""),
            new(Tr("Godown"), "130", m => m.Godown?.Name ?? ""),
            new(Tr("Batch"), "120", m => m.Batch?.BatchNumber ?? ""),
            new(Tr("Type"), "140", m => Format.MovementType(m.Type)),
            new(Tr("Quantity"), "90", m => Format.Quantity(m.Quantity), true),
            new(Tr("Rate"), "90", m => Format.Number(m.Rate), true),
            new(Tr("Narration"), "*", m => m.Narration ?? ""),
        ], "");
        var items = new Picker<Item>(Tr("Search item"), Tr("No items found"), Tr("All"), true, text => erp.Catalogue?.FindItems(text) ?? [], i => (i.Name, i.Sku ?? ""), chosen =>
        {
            itemId = chosen?.Id;
            Load(1);
        });
        items.Show(item);
        var types = Field.Choice(null, Format.MovementTypes.Select(t => ((string?)t, Format.MovementType(t))).Prepend((null, Tr("All types"))), null, t =>
        {
            type = t;
            Load(1);
        });
        previous = Ui.Button(Tr("Previous"), () => Load(page - 1));
        next = Ui.Button(Tr("Next"), () => Load(page + 1));
        View = Ui.Rows("auto auto auto * auto", Ui.Text(Tr("Movements"), "Title"), Ui.Columns("* 200 auto", items.View, types, offline), error, table.View, Ui.Row(12, previous, position, next));
    }

    public void Refresh()
    {
        offline.Visibility = erp.IsOnline ? Visibility.Collapsed : Visibility.Visible;
        previous.IsEnabled = erp.IsOnline && page > 1;
        next.IsEnabled = erp.IsOnline && page < pages;
        if (!started && erp.IsOnline) Load(1);
    }

    async void Load(int wanted)
    {
        // Only the answer to the last question counts
        var question = ++asked;
        started = erp.IsOnline;
        if (!started) return;
        error.IsOpen = false;
        try
        {
            var answer = await erp.Movements(wanted, itemId, type);
            if (question != asked) return;
            (page, pages) = (answer.CurrentPage, answer.LastPage);
            position.Text = answer.Data.Length == 0 ? Tr("Nothing found") : Tr("Page {page} of {pages}", ("page", page), ("pages", pages));
            table.Show(answer.Data);
            Refresh();
        }
        catch (Exception e)
        {
            if (question != asked) return;
            // Tried again when the connection returns; a refusal is not repeated
            started = e is not UnreachableException;
            error.Message = Ui.Reason(e);
            error.IsOpen = true;
        }
    }
}
