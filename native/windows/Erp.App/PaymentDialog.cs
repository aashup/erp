using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

sealed class PaymentDialog
{
    static readonly (string Id, string Name)[] Modes = [("cash", "Cash"), ("upi", "UPI"), ("card", "Card"), ("lend", "Lend")];

    readonly ErpSession erp;
    readonly double net;
    readonly bool hasCustomer;
    readonly ContentDialog dialog;
    readonly StackPanel body = Ui.Column(10);
    readonly InfoBar error = new() { Severity = InfoBarSeverity.Error, IsClosable = false };
    Func<Payment?> payment = () => null;
    bool saving;
    SaleResult? sale;

    public PaymentDialog(ErpSession erp)
    {
        this.erp = erp;
        net = erp.Cart.Totals.Net;
        hasCustomer = erp.Cart.Customer != null;

        var tabs = new SelectorBar();
        foreach (var (id, name) in new[] { ("cash", Tr("Cash")), ("upi", Tr("UPI")), ("card", Tr("Card")), ("split", Tr("Split")), ("post", Tr("Post")) })
            if (id != "post" || hasCustomer) tabs.Items.Add(new SelectorBarItem { Tag = id, Text = name });
        tabs.SelectionChanged += (_, _) =>
        {
            if (tabs.SelectedItem?.Tag is string tab) Open(tab);
        };

        dialog = new ContentDialog
        {
            Title = $"{Tr("Net Payable")}  {Format.Money(net)}",
            Content = new StackPanel { Width = 440, Spacing = 12, Children = { tabs, body, error } },
            PrimaryButtonText = Tr("Confirm Payment"),
            CloseButtonText = Tr("Cancel"),
            DefaultButton = ContentDialogButton.Primary,
        };
        dialog.PrimaryButtonClick += Confirm;
        // Closing now would hide whether the sale was saved
        dialog.Closing += (_, e) => e.Cancel = saving;
        tabs.SelectedItem = tabs.Items[0];
        Open("cash");
    }

    public async Task Show()
    {
        await Ui.Show(dialog);
        if (sale != null) await SaleDialog.Show(erp, sale);
    }

    async void Confirm(ContentDialog _, ContentDialogButtonClickEventArgs click)
    {
        if (saving || payment() is not { } chosen)
        {
            click.Cancel = true;
            return;
        }
        var wait = click.GetDeferral();
        saving = true;
        error.IsOpen = false;
        dialog.IsPrimaryButtonEnabled = false;
        dialog.PrimaryButtonText = Tr("Saving…");
        try { sale = await erp.Checkout(chosen); }
        catch (Exception e)
        {
            if (e is not (UnreachableException or RefusedException)) Program.Log(e);
            // After a 401 the sign-in page is shown; the cart is kept
            if (erp.User != null)
            {
                click.Cancel = true;
                error.Message = e is RefusedException ? e.Message : Tr("Something went wrong. Please try again.");
                error.IsOpen = true;
            }
        }
        finally
        {
            saving = false;
            dialog.PrimaryButtonText = Tr("Confirm Payment");
            Check();
            wait.Complete();
        }
    }

    void Check() => dialog.IsPrimaryButtonEnabled = payment() != null;

    void Open(string tab)
    {
        body.Children.Clear();
        switch (tab)
        {
            case "cash": Cash(); break;
            case "split": Split(); break;
            case "post":
                body.Children.Add(Ui.Text(Tr("Full amount goes to the customer's ledger balance.")));
                payment = () => Payment.Post;
                break;
            default:
                var reference = new TextBox { Header = Tr("Reference (optional)") };
                body.Children.Add(reference);
                payment = () => Payment.Direct(tab, net, reference.Text);
                break;
        }
        Check();
    }

    void Cash()
    {
        var tendered = new NumberBox { Header = Tr("Cash Tendered (₹)"), Value = net, Minimum = 0 };
        var result = Ui.Text("", "Subtitle");
        void Update()
        {
            var given = double.IsNaN(tendered.Value) ? 0 : tendered.Value;
            result.Text = given < net ? Tr("{amount} still remaining", ("amount", Format.Money(net - given))) : $"{Tr("Change to Return")}  {Format.Money(given - net)}";
            Check();
        }
        payment = () => double.IsNaN(tendered.Value) ? null : Payment.Cash(net, tendered.Value);
        tendered.ValueChanged += (_, _) => Update();

        var quick = Ui.Row(8);
        foreach (var amount in new[] { net, Up(10), Up(50), Up(100), Up(500) }.Distinct()) quick.Children.Add(Ui.Button(Format.Money(amount), () => tendered.Value = amount));
        double Up(double step) => Math.Ceiling(net / step) * step;
        body.Children.Add(tendered);
        body.Children.Add(quick);
        body.Children.Add(result);
        Update();
    }

    void Split()
    {
        var rows = new List<(ComboBox Mode, NumberBox Amount, TextBox Reference)>();
        var list = Ui.Column(8);
        var result = Ui.Text("", "Caption");
        var modes = Modes.Where(m => m.Id != "lend" || hasCustomer).ToArray();
        payment = () => Payment.Split(net, rows.Select(r => new PaymentRow(
            modes[r.Mode.SelectedIndex].Id, double.IsNaN(r.Amount.Value) ? 0 : r.Amount.Value, r.Reference.Text == "" ? null : r.Reference.Text)));

        void Update()
        {
            var left = net - rows.Sum(r => double.IsNaN(r.Amount.Value) ? 0 : r.Amount.Value);
            result.Text = Math.Abs(left) < 0.01 ? "" : Tr("{amount} still remaining", ("amount", Format.Money(left)));
            Check();
        }
        void Add(int mode, double amount)
        {
            var row = (Mode: new ComboBox { ItemsSource = modes.Select(m => Tr(m.Name)).ToArray(), SelectedIndex = mode }, Amount: new NumberBox { Value = amount, Minimum = 0 }, Reference: new TextBox { PlaceholderText = Tr("Reference (optional)") });
            row.Mode.SelectionChanged += (_, _) => Update();
            row.Amount.ValueChanged += (_, _) => Update();
            rows.Add(row);
            list.Children.Add(Ui.Columns("110 120 *", row.Mode, row.Amount, row.Reference));
        }
        Add(0, net);
        Add(1, 0);
        body.Children.Add(list);
        body.Children.Add(Ui.Button(Tr("Add row"), () => Add(0, 0)));
        body.Children.Add(result);
        Update();
    }
}

static class SaleDialog
{
    public static async Task Show(ErpSession erp, SaleResult sale)
    {
        var content = Ui.Column(8, Ui.Text(sale.Bill.InvoiceNumber), Ui.Text(Format.Money(sale.Bill.GrandTotal), "Title"));
        if (sale.Queued) content.Children.Add(new InfoBar { IsOpen = true, IsClosable = false, Severity = InfoBarSeverity.Warning, Message = Tr("Offline — sale saved, will sync when connected") });
        var result = await Ui.Show(new ContentDialog
        {
            Title = Tr("Sale Complete"),
            Content = content,
            PrimaryButtonText = Tr("Print"),
            SecondaryButtonText = Tr("WhatsApp"),
            CloseButtonText = Tr("New Sale"),
            DefaultButton = ContentDialogButton.Close,
        });
        if (result == ContentDialogResult.Primary) await ReceiptDialog.Show(erp, sale.Bill);
        if (result == ContentDialogResult.Secondary) await Launcher.Open(erp.WhatsApp(sale.Bill));
    }
}

static class Launcher
{
    public static async Task Open(Uri link) => await Windows.System.Launcher.LaunchUriAsync(link);
}
