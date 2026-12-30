using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>The form of a new purchase invoice or order. An order has no batch, godown or unit in its lines.</summary>
sealed class PurchaseEditor
{
    readonly ErpSession erp;
    readonly PurchaseForm form;
    readonly Action<bool> saved;
    readonly Action closed;
    readonly StackPanel lines = Ui.Column(8);
    readonly TotalsView totals = new();
    readonly InfoBar error = new() { Severity = InfoBarSeverity.Error };
    readonly TextBlock offline = Ui.Offline();
    readonly ToggleSwitch interState = new() { OnContent = Tr("Inter-state"), OffContent = Tr("Inter-state") };
    readonly Picker<Party> vendor;
    readonly Button save, cancel;
    /// <summary>Shows the total of each line.</summary>
    readonly List<Action> updates = [];
    readonly ScrollViewer fields;
    bool saving;

    public FrameworkElement View { get; }

    /// <param name="saved">Told whether the invoice waits.</param>
    /// <param name="closed">Called when the form was thrown away.</param>
    public PurchaseEditor(ErpSession erp, PurchaseForm form, Action<bool> saved, Action closed)
    {
        (this.erp, this.form, this.saved, this.closed) = (erp, form, saved, closed);
        save = Ui.Button(Tr("Save"), Save, accent: true);
        cancel = Ui.Button(Tr("Cancel"), Cancel);
        vendor = new(Tr("Search name or phone"), Tr("No vendors found"), Tr("Choose a vendor"), false, text => erp.Catalogue?.SearchVendors(text) ?? [], v => (v.Name, v.Phone ?? ""), v => Choose(v!));
        vendor.Show(form.Vendor);
        interState.IsOn = form.InterState;
        interState.Toggled += (_, _) =>
        {
            form.InterState = interState.IsOn;
            ShowTotals();
        };

        var newVendor = Ui.Button(Tr("New vendor"), NewVendor);
        newVendor.Visibility = erp.Has("party.create") ? Visibility.Visible : Visibility.Collapsed;
        var date = Field.Day(form.IsOrder ? Tr("Order date") : Tr("Invoice date"), form.Date, d => form.Date = d);
        var due = Field.Day(form.IsOrder ? Tr("Expected delivery") : Tr("Due date"), form.Due, d => form.Due = d);
        var head = form.IsOrder
            ? Ui.Columns("* * *", date, due)
            : Ui.Columns("* * * auto", date, due, Field.Text(Tr("Vendor invoice no."), form.VendorNumber, t => form.VendorNumber = t), interState);

        foreach (var line in form.Lines) lines.Children.Add(Line(line));
        var add = Ui.Button(Tr("Add line"), () =>
        {
            var line = new PurchaseLineForm();
            form.Lines.Add(line);
            lines.Children.Add(Line(line));
        });
        add.HorizontalAlignment = HorizontalAlignment.Left;

        var body = Ui.Column(16,
            Ui.Columns("* auto", vendor.View, newVendor), head,
            Ui.Text(Tr("Lines"), "Subtitle"), lines, add,
            Ui.Columns("* 320", Field.Text(Tr("Notes"), form.Notes, t => form.Notes = t), totals.View));
        body.Padding = new(0, 0, 16, 16);
        fields = new ScrollViewer { Content = body };
        View = Ui.Rows("auto auto *",
            Ui.Columns("* auto auto auto", Ui.Text(form.IsOrder ? Tr("New purchase order") : Tr("New purchase invoice"), "Title"), offline, cancel, save),
            error, fields);
        ShowTotals();
    }

    public void Refresh()
    {
        var blocked = form.IsOrder && !erp.IsOnline;
        offline.Visibility = blocked ? Visibility.Visible : Visibility.Collapsed;
        save.IsEnabled = !saving && !blocked;
        // What is typed now would not be in the saved document
        fields.IsEnabled = cancel.IsEnabled = !saving;
    }

    void ShowTotals()
    {
        foreach (var update in updates) update();
        totals.Show(form.Totals);
    }

    void Choose(Party chosen)
    {
        form.Choose(chosen, erp.User?.Company);
        vendor.Show(chosen);
        interState.IsOn = form.InterState;
        ShowTotals();
    }

    /// <summary>The controls of one line. They are made again when another item is chosen.</summary>
    Border Line(PurchaseLineForm line)
    {
        var card = new Border { Padding = new(12), CornerRadius = new(8), BorderThickness = new(1), BorderBrush = new SolidColorBrush(Theme.Rgb(0x808080)) { Opacity = 0.4 } };
        TextBlock total = null!;
        void Update() => total.Text = line.Totals(form.InterState) is { } t ? Format.Money(t.Total) : "";
        updates.Add(Update);

        void Build()
        {
            total = Ui.Bold("");
            var item = new Picker<Item>(Tr("Search item"), Tr("No items found"), Tr("Choose an item"), false, text => erp.Catalogue?.Search(text) ?? [], i => (i.Name, i.Sku ?? ""), chosen =>
            {
                line.Choose(chosen!, erp.Catalogue!, form.IsOrder);
                Build();
                ShowTotals();
            });
            item.Show(line.Item);
            var remove = Ui.IconButton(Symbol.Delete, Tr("Delete"), () =>
            {
                form.Lines.Remove(line);
                lines.Children.Remove(card);
                updates.Remove(Update);
                ShowTotals();
            });
            TextBox Number(string name, string value, Action<string> changed) => Field.Text(name, value, text =>
            {
                changed(text);
                ShowTotals();
            });
            var unit = line.Item?.Unit;
            var quantity = Number(Tr("Quantity"), line.Quantity, t => line.Quantity = t);
            var rate = Number(unit == null ? Tr("Rate") : Tr("Rate per {unit}", ("unit", unit)), line.Rate, t => line.Rate = t);
            var discount = Number(Tr("Discount %"), line.Discount, t => line.Discount = t);
            var gst = Number(Tr("GST %"), line.Gst, t => line.Gst = t);
            if (form.IsOrder)
            {
                card.Child = Ui.Column(8, Ui.Columns("* auto", item.View, remove), Ui.Columns("* 60 * * * 130", quantity, Ui.Text(unit ?? ""), rate, discount, gst, total));
                return;
            }

            var units = Field.Choice(Tr("Unit"), line.Units.Select(u => (u, u.Factor == 1 ? u.Unit ?? "" : $"{u.Unit} ({Format.Quantity(u.Factor)} {unit})")), line.Unit, u =>
            {
                line.Unit = u;
                ShowTotals();
            });
            var godown = Field.Godown(Tr("Godown"), erp.Catalogue!, line.Godown, g => line.Godown = g);
            var top = line.Item is { IsBatchTracked: true } tracked
                ? Ui.Columns("* 180 auto 180 auto", item.View, BatchChoice.Make(erp, tracked, line.Batch, b => line.Batch = b), NewBatch(tracked), godown, remove)
                : Ui.Columns("* 180 auto", item.View, godown, remove);
            card.Child = Ui.Column(8, top, Ui.Columns("* * * * * 130", quantity, units, rate, discount, gst, total));
        }

        Button NewBatch(Item item)
        {
            var button = Ui.Button(Tr("New batch"), async () =>
            {
                if (await BatchChoice.Edit(erp, null, item) is not { } batch) return;
                line.Batch = batch;
                Build();
                Update();
            });
            button.Visibility = erp.Has("inventory.create") ? Visibility.Visible : Visibility.Collapsed;
            return button;
        }

        Build();
        return card;
    }

    async Task NewVendor()
    {
        var entered = new VendorForm();
        Party? made = null;
        var fields = Ui.Column(12, Field.Text(Tr("Name"), "", t => entered.Name = t), Field.Text(Tr("Phone"), "", t => entered.Phone = t), Field.Text(Tr("GSTIN"), "", t => entered.Gstin = t));
        await new FormDialog(erp, Tr("New vendor"), fields, async () => made = (await erp.SaveVendor(entered)).Vendor, online: false).Show();
        if (made != null) Choose(made);
    }

    async Task Save()
    {
        saving = true;
        error.IsOpen = false;
        Refresh();
        try
        {
            var waits = false;
            if (form.IsOrder) await erp.SaveOrder(form);
            else waits = await erp.SavePurchase(form);
            saved(waits);
        }
        catch (Exception e)
        {
            error.Message = Ui.Reason(e);
            error.IsOpen = true;
        }
        finally
        {
            saving = false;
            Refresh();
        }
    }

    async Task Cancel()
    {
        if (form.HasInput && !await ConfirmDiscard()) return;
        erp.Form = null;
        closed();
    }

    public static Task<bool> ConfirmDiscard() => Ui.Confirm(Tr("Discard what you entered?"), "", Tr("Discard"), Tr("Keep"));
}

static class BatchChoice
{
    public static ComboBox Make(ErpSession erp, Item item, Batch? value, Action<Batch?> changed) => Field.Choice(Tr("Batch"),
        erp.Catalogue!.BatchesOf(item).Select(b => ((string?)b.Id, b.ExpiryDate == null ? b.BatchNumber : $"{b.BatchNumber} · {Format.Date(b.ExpiryDate)}")).Prepend((null, Tr("No batch"))),
        value?.Id, id => changed(erp.Catalogue?.Batch(id)));

    /// <summary>Null when nothing was saved.</summary>
    /// <param name="item">The item of a new batch, if it is known already.</param>
    public static async Task<Batch?> Edit(ErpSession erp, Batch? batch, Item? item)
    {
        var form = new BatchForm(batch, item ?? erp.Catalogue?.Item(batch?.ItemId));
        Batch? saved = null;
        var fields = Ui.Column(12);
        if (form.Item != null) fields.Children.Add(Ui.Bold(form.Item.Name));
        else fields.Children.Add(new Picker<Item>(Tr("Search item"), Tr("No items found"), Tr("Choose an item"), false,
            text => erp.Catalogue?.FindItems(text).Where(i => i.IsActive && i.IsBatchTracked) ?? [], i => (i.Name, i.Sku ?? ""), i => form.Item = i).View);
        fields.Children.Add(Field.Text(Tr("Batch number"), form.Number, t => form.Number = t));
        fields.Children.Add(Ui.Columns("* *", Field.Day(Tr("Manufacturing date"), form.Made, d => form.Made = d), Field.Day(Tr("Expiry date"), form.Expiry, d => form.Expiry = d)));
        fields.Children.Add(Ui.Columns("* *", Field.Text(Tr("Purchase price"), form.PurchasePrice, t => form.PurchasePrice = t), Field.Text(Tr("Selling price"), form.SellingPrice, t => form.SellingPrice = t)));
        await new FormDialog(erp, batch == null ? Tr("New batch") : Tr("Edit batch"), fields, async () => saved = (await erp.SaveBatch(form)).Batch, online: false).Show();
        return saved;
    }
}
