using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Media;
using static Erp.Core.Texts;

namespace Erp.App;

/// <summary>The open bill: customer, lines, totals and what can be done with it.</summary>
sealed class CartPanel
{
    readonly ErpSession erp;
    readonly ListView lines = new() { SelectionMode = ListViewSelectionMode.None };
    readonly TextBlock empty = Ui.Text(Tr("Cart is empty") + "\n" + Tr("Search or click a product to add"), faint: true);
    readonly Grid totals = new() { ColumnDefinitions = { new(), new() { Width = GridLength.Auto } }, RowSpacing = 2 };
    readonly TextBox notes = new() { PlaceholderText = Tr("Notes") };
    readonly ToggleSwitch interState = new() { OnContent = Tr("Inter-state"), OffContent = Tr("Inter-state") };
    readonly CustomerPicker customer;
    readonly Button pay, hold, clear;
    readonly List<(CartLine Line, Action Update)> rows = [];

    public FrameworkElement View { get; }

    public CartPanel(ErpSession erp)
    {
        this.erp = erp;
        customer = new CustomerPicker(erp, Refresh);
        pay = Ui.Button(Tr("Payment"), Pay, accent: true);
        hold = Ui.Button(Tr("Hold Bill"), Hold);
        clear = Ui.Button(Tr("Clear"), Clear);
        interState.Toggled += (_, _) =>
        {
            erp.Cart.InterState = interState.IsOn;
            Refresh();
        };
        notes.TextChanged += (_, _) => erp.Cart.Notes = notes.Text;
        empty.HorizontalAlignment = HorizontalAlignment.Center;
        empty.VerticalAlignment = VerticalAlignment.Center;
        empty.TextAlignment = TextAlignment.Center;
        // Room between the lines is needed for the number boxes, not for selection
        lines.ItemContainerStyle = new Style(typeof(ListViewItem)) { Setters = { new Setter(Control.HorizontalContentAlignmentProperty, HorizontalAlignment.Stretch), new Setter(Control.PaddingProperty, new Thickness(0, 6, 0, 6)) } };

        View = Ui.Rows("auto auto * auto auto auto",
            Ui.Columns("* auto", customer.View, interState),
            Ui.Columns("* auto", Ui.Text(Tr("Cart"), "Subtitle"), Ui.Button(Tr("Held Bills"), () => new HeldDialog(erp).Show())),
            new Grid { Children = { lines, empty } },
            notes, totals,
            Ui.Columns("auto auto *", clear, hold, pay));
    }

    public void Refresh()
    {
        var cart = erp.Cart;
        if (!rows.Select(r => r.Line).SequenceEqual(cart.Lines))
        {
            rows.Clear();
            lines.Items.Clear();
            foreach (var line in cart.Lines) AddRow(line);
            if (rows.Count > 0) lines.ScrollIntoView(lines.Items[^1]);
        }
        foreach (var (_, update) in rows) update();

        var any = cart.Lines.Count > 0;
        empty.Visibility = any ? Visibility.Collapsed : Visibility.Visible;
        clear.IsEnabled = any;
        pay.IsEnabled = hold.IsEnabled = any && erp.Has("pos.create");
        if (interState.IsOn != cart.InterState) interState.IsOn = cart.InterState;
        if (notes.Text != cart.Notes) notes.Text = cart.Notes;
        customer.Refresh();
        ShowTotals(cart.Totals);
    }

    void ShowTotals(Totals t)
    {
        totals.Children.Clear();
        totals.RowDefinitions.Clear();
        void Add(string label, double amount, bool large = false)
        {
            var row = totals.RowDefinitions.Count;
            totals.RowDefinitions.Add(new() { Height = GridLength.Auto });
            var (name, value) = (Ui.Text(label, large ? "Subtitle" : "Body", !large), Ui.Text(Format.Money(amount), large ? "Subtitle" : "Body"));
            Grid.SetRow(name, row);
            Grid.SetRow(value, row);
            Grid.SetColumn(value, 1);
            value.HorizontalAlignment = HorizontalAlignment.Right;
            totals.Children.Add(name);
            totals.Children.Add(value);
        }
        Add(Tr("Subtotal"), t.Gross);
        if (t.Gross > t.Taxable) Add(Tr("Discount"), t.Taxable - t.Gross);
        if (t.Cgst > 0) Add(Tr("CGST"), t.Cgst);
        if (t.Sgst > 0) Add(Tr("SGST"), t.Sgst);
        if (t.Igst > 0) Add(Tr("IGST"), t.Igst);
        Add(Tr("Round Off"), t.RoundOff);
        Add(Tr("Net Payable"), t.Net, large: true);
    }

    void AddRow(CartLine line)
    {
        var amount = Ui.Bold("");
        var details = Ui.Text("", "Caption", faint: true);
        var stock = Ui.Text("", "Caption");
        stock.Foreground = Ui.Warning;
        var quantity = new NumberBox { Header = Tr("Quantity"), SpinButtonPlacementMode = NumberBoxSpinButtonPlacementMode.Inline, Minimum = 0 };
        var discount = new NumberBox { Header = Tr("Discount %"), Minimum = 0, Maximum = 100 };

        quantity.ValueChanged += (_, e) => Ui.Run(async () =>
        {
            if (e.NewValue == line.Quantity) return;
            var allowed = e.NewValue > 0 && (e.NewValue < line.Quantity || erp.Catalogue?.Exceeds(line.ItemId, e.NewValue) != true
                || await ConfirmStock(line.Name, line.ItemId, e.NewValue));
            if (allowed) line.Quantity = e.NewValue;
            Refresh();
        });
        discount.ValueChanged += (_, e) =>
        {
            if (e.NewValue == line.Discount) return;
            if (!double.IsNaN(e.NewValue)) line.Discount = e.NewValue;
            Refresh();
        };
        var remove = Ui.IconButton(Symbol.Delete, Tr("Delete"), () =>
        {
            erp.Cart.Lines.Remove(line);
            Refresh();
        });

        rows.Add((line, () =>
        {
            if (quantity.Value != line.Quantity) quantity.Value = line.Quantity;
            if (discount.Value != line.Discount) discount.Value = line.Discount;
            amount.Text = Format.Money(line.Taxable + line.Gst);
            details.Text = $"{Format.Money(line.Rate)} / {line.Unit} · {Tr("GST {rate}%", ("rate", Format.Quantity(line.GstRate)))}";
            var left = erp.Catalogue?.Stock(line.ItemId) ?? 0;
            stock.Text = line.Quantity > left ? Tr("Only {count} in stock", ("count", Format.Quantity(left))) : "";
            stock.Visibility = stock.Text == "" ? Visibility.Collapsed : Visibility.Visible;
        }));
        lines.Items.Add(Ui.Column(4,
            Ui.Columns("* auto auto", Ui.Bold(line.Name), amount, remove), details, stock,
            Ui.Columns("* *", quantity, discount)));
    }

    public Task<bool> ConfirmStock(string name, string itemId, double quantity) => Ui.Confirm(
        Tr("Not enough stock"),
        Tr("{name}: {available} in stock, {requested} asked for. Continue?",
            ("name", name), ("available", Format.Quantity(erp.Catalogue!.Stock(itemId))), ("requested", Format.Quantity(quantity))),
        Tr("Continue"));

    async Task Clear()
    {
        if (!await Ui.Confirm(Tr("Clear the cart?"), "", Tr("Clear"))) return;
        erp.Cart.Clear();
        Refresh();
    }

    public void Hold()
    {
        if (hold.IsEnabled) Ui.Run(async () =>
        {
            hold.IsEnabled = pay.IsEnabled = false;
            try { await erp.Hold(); }
            finally { Refresh(); }
        });
    }

    public void Pay()
    {
        if (pay.IsEnabled) Ui.Run(new PaymentDialog(erp).Show);
    }
}
