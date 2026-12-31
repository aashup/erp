using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>The list of purchase invoices or orders, or the form while a new one is being entered.</summary>
sealed class PurchasePage : IScreen
{
    readonly ErpSession erp;
    readonly bool isOrder;
    readonly ContentControl content = new() { HorizontalContentAlignment = HorizontalAlignment.Stretch, VerticalContentAlignment = VerticalAlignment.Stretch };
    readonly InfoBar message = new() { Severity = InfoBarSeverity.Success };
    readonly IScreen list;
    PurchaseForm? shown;
    PurchaseEditor? editor;

    public FrameworkElement View { get; }

    public PurchasePage(ErpSession erp, bool isOrder)
    {
        (this.erp, this.isOrder) = (erp, isOrder);
        list = isOrder ? Orders() : Invoices();
        // Without a message the page starts as high as the others
        var page = Ui.Rows("auto *", message, content);
        page.RowSpacing = 0;
        message.Margin = new(0, 0, 0, 8);
        message.Visibility = Visibility.Collapsed;
        message.Closed += (_, _) => message.Visibility = Visibility.Collapsed;
        View = page;
    }

    public void Refresh()
    {
        if (erp.Form is not { } form || form.IsOrder != isOrder)
        {
            (shown, editor) = (null, null);
            if (!ReferenceEquals(content.Content, list.View)) content.Content = list.View;
            list.Refresh();
            return;
        }
        if (shown != form)
        {
            shown = form;
            message.IsOpen = false;
            editor = new PurchaseEditor(erp, form, Saved, Refresh);
            content.Content = editor.View;
        }
        editor!.Refresh();
    }

    void Saved(bool waits)
    {
        message.Message = waits ? Tr("Saved offline. It is sent when the server can be reached.") : Tr("Saved");
        message.Visibility = Visibility.Visible;
        message.IsOpen = true;
        Refresh();
    }

    async Task New()
    {
        // The open form can be of the other kind
        if (erp.Form is { HasInput: true } && !await PurchaseEditor.ConfirmDiscard()) return;
        erp.Form = new PurchaseForm(isOrder);
        Refresh();
    }

    Button? AddButton(string text) => erp.Has("purchase.create") ? Ui.Button(text, New, accent: true) : null;

    string Vendor(string? id) => erp.Catalogue?.Party(id)?.Name ?? "";
    string Item(string id) => erp.Catalogue?.Item(id)?.Name ?? "";
    static bool Has(string text, params string?[] values) => values.Any(v => v?.Contains(text.Trim(), StringComparison.OrdinalIgnoreCase) == true);

    static FrameworkElement Lines<T>(Column<T>[] columns, IEnumerable<T> lines) where T : notnull
    {
        var table = new Table<T>(columns, Tr("Nothing found"));
        table.Show(lines);
        table.View.MaxHeight = 360;
        return table.View;
    }

    // Invoices

    IScreen Invoices()
    {
        var waiting = new Dictionary<string, WaitingDocument>();
        var search = new TextBox { PlaceholderText = Tr("Search number or vendor") };
        var table = new Table<PurchaseInvoice>(
        [
            new(Tr("Number"), "140", p => p.InvoiceNumber),
            new(Tr("Vendor invoice no."), "130", p => p.VendorInvoiceNumber ?? ""),
            new(Tr("Vendor"), "*", p => Vendor(p.PartyId)),
            new(Tr("Date"), "100", p => Format.Date(p.InvoiceDate)),
            new(Tr("Total"), "105", p => Format.Money(p.GrandTotal), true),
            new(Tr("Balance Due"), "105", p => p.Due is { } due ? Format.Money(due) : "", true),
            SalesPages.Status<PurchaseInvoice>(p => waiting.GetValueOrDefault(p.Id), p => Format.Status(p.Status)),
        ], Tr("Nothing found"), invoice => Ui.Run(() => Open(invoice, waiting.ContainsKey(invoice.Id))), invoice => PaymentDialogs.Button(erp, () => erp.PaymentFor(invoice)), 48);
        return new ListPage(Tr("Purchase Invoices"), AddButton(Tr("New purchase invoice")), [search], table.View, () =>
        {
            waiting = erp.Waiting().ToDictionary(w => w.Id);
            table.Show(erp.Purchases().Where(p => Has(search.Text, p.InvoiceNumber, p.VendorInvoiceNumber, Vendor(p.PartyId))));
        });
    }

    Task Open(PurchaseInvoice invoice, bool waits)
    {
        async Task Cancel()
        {
            var question = Tr("Cancel invoice {number}? Its stock is taken out again and its accounting entry is removed.", ("number", invoice.InvoiceNumber));
            if (await Ui.Confirm(Tr("Cancel invoice"), question, Tr("Cancel invoice"), Tr("Keep"))) await erp.CancelPurchase(invoice);
        }
        var lines = Lines<PurchaseLine>(
        [
            new(Tr("Item"), "*", l => Item(l.ItemId)),
            new(Tr("Batch"), "100", l => erp.Catalogue?.Batch(l.BatchId)?.BatchNumber ?? ""),
            new(Tr("Godown"), "110", l => erp.Catalogue?.FindGodown(l.GodownId)?.Name ?? ""),
            new(Tr("Quantity"), "80", l => Format.Quantity(l.Quantity), true),
            new(Tr("Unit"), "60", l => l.Unit ?? ""),
            new(Tr("Rate"), "90", l => Format.Number(l.Rate), true),
            new(Tr("Discount %"), "80", l => Format.Quantity(l.DiscountPercent), true),
            new(Tr("GST %"), "60", l => Format.Quantity(l.GstRate), true),
            new(Tr("Total"), "100", l => Format.Number(l.LineTotal), true),
        ], erp.Lines(invoice));
        var about = $"{Vendor(invoice.PartyId)} · {Format.Date(invoice.InvoiceDate)} · {Format.Status(invoice.Status)}";
        if (invoice.VendorInvoiceNumber != null) about += $"\n{Tr("Vendor invoice no.")}: {invoice.VendorInvoiceNumber}";
        if (invoice.DueDate != null) about += $"\n{Tr("Due date")}: {Format.Date(invoice.DueDate)}";
        if (invoice.Notes != null) about += $"\n{invoice.Notes}";
        var totals = new TotalsView();
        totals.Show(new(invoice.TaxableAmount, invoice.CgstTotal, invoice.SgstTotal, invoice.IgstTotal, invoice.GrandTotal));
        var canCancel = !waits && invoice.Status == "confirmed" && erp.Has("purchase.edit");
        return DetailsDialog.Show(erp, invoice.InvoiceNumber, [Ui.Text(about), lines, totals.View], canCancel ? (Tr("Cancel invoice"), Cancel) : null);
    }

    // Orders

    IScreen Orders()
    {
        var search = new TextBox { PlaceholderText = Tr("Search number or vendor") };
        var table = new Table<PurchaseOrder>(
        [
            new(Tr("Number"), "150", o => o.PoNumber),
            new(Tr("Vendor"), "*", o => Vendor(o.PartyId)),
            new(Tr("Order date"), "110", o => Format.Date(o.PoDate)),
            new(Tr("Expected delivery"), "140", o => Format.Date(o.ExpectedDeliveryDate)),
            new(Tr("Total"), "130", o => Format.Money(o.GrandTotal), true),
            new(Tr("Status"), "150", o => Format.Status(o.Status)),
        ], Tr("Nothing found"), order => Ui.Run(() => Open(order)));
        return new ListPage(Tr("Purchase Orders"), AddButton(Tr("New purchase order")), [search], table.View,
            () => table.Show(erp.Orders().Where(o => Has(search.Text, o.PoNumber, Vendor(o.PartyId)))));
    }

    Task Open(PurchaseOrder order)
    {
        var lines = erp.Lines(order);
        async Task Cancel()
        {
            if (await Ui.Confirm(Tr("Cancel order"), Tr("Cancel order {number}?", ("number", order.PoNumber)), Tr("Cancel order"), Tr("Keep"))) await erp.SetStatus(order, "cancelled");
        }
        var table = Lines<OrderLine>(
        [
            new(Tr("Item"), "*", l => Item(l.ItemId)),
            new(Tr("Ordered"), "90", l => Format.Quantity(l.Quantity), true),
            new(Tr("Received"), "90", l => Format.Quantity(l.ReceivedQuantity), true),
            new(Tr("Unit"), "60", l => erp.Catalogue?.Item(l.ItemId)?.Unit ?? ""),
            new(Tr("Rate"), "90", l => Format.Number(l.Rate), true),
            new(Tr("Discount %"), "80", l => Format.Quantity(l.DiscountPercent), true),
            new(Tr("GST %"), "60", l => Format.Quantity(l.GstRate), true),
            new(Tr("Total"), "110", l => Format.Number(l.LineTotal), true),
        ], lines);
        var about = $"{Vendor(order.PartyId)} · {Format.Date(order.PoDate)} · {Format.Status(order.Status)}";
        if (order.ExpectedDeliveryDate != null) about += $"\n{Tr("Expected delivery")}: {Format.Date(order.ExpectedDeliveryDate)}";
        if (order.Notes != null) about += $"\n{order.Notes}";

        (string, Func<Task>)? next = !erp.Has("purchase.edit") ? null : order.Status switch
        {
            "draft" => (Tr("Confirm order"), () => erp.SetStatus(order, "confirmed")),
            "confirmed" or "partially_received" => (Tr("Receive items"), () => Receive(order, lines)),
            _ => null,
        };
        return DetailsDialog.Show(erp, order.PoNumber, [Ui.Text(about), table, Ui.Text($"{Tr("Total")}: {Format.Money(order.GrandTotal)}", "Subtitle")],
            next, next == null ? null : (Tr("Cancel order"), Cancel));
    }

    async Task Receive(PurchaseOrder order, List<OrderLine> lines)
    {
        var form = new ReceiveForm(lines);
        var fields = Ui.Column(12, Field.Day(Tr("Receipt date"), form.Date, d => form.Date = d));
        foreach (var row in form.Rows)
        {
            var pending = $"{Tr("Pending")}: {Format.Quantity(row.Line.Pending)} {erp.Catalogue?.Item(row.Line.ItemId)?.Unit}";
            fields.Children.Add(Ui.Columns("* 140", Ui.Column(0, Ui.Bold(Item(row.Line.ItemId)), Ui.Text(pending, "Caption", faint: true)), Field.Text(Tr("Quantity"), row.Quantity, t => row.Quantity = t)));
        }
        fields.Children.Add(Field.Text(Tr("Notes"), "", t => form.Notes = t));
        if (await new FormDialog(erp, Tr("Receive items"), fields, () => erp.Receive(order, form), online: true, button: Tr("Receive")).Show())
            await Ui.Say(Tr("Items received. The purchase invoice has been made."));
    }
}

sealed class TotalsView
{
    readonly StackPanel panel = new() { Width = 300, HorizontalAlignment = HorizontalAlignment.Right, Spacing = 2 };

    public FrameworkElement View => panel;

    public void Show(PurchaseTotals t)
    {
        panel.Children.Clear();
        void Add(string name, double amount, string style = "Body") => panel.Children.Add(Ui.Columns("* auto", Ui.Text(name, style), Ui.Text(Format.Money(amount), style)));
        Add(Tr("Taxable"), t.Taxable);
        if (t.Cgst > 0) Add(Tr("CGST"), t.Cgst);
        if (t.Sgst > 0) Add(Tr("SGST"), t.Sgst);
        if (t.Igst > 0) Add(Tr("IGST"), t.Igst);
        Add(Tr("Total"), t.Total, "Subtitle");
    }
}
