using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

static class VoucherDialogs
{
    public static void Open(ErpSession erp, string id) => Ui.Run(async () =>
    {
        var (voucher, savedAt) = await erp.Voucher(id);
        var lines = new Table<VoucherLine>(
        [
            new(Tr("Ledger"), "*", l => l.Ledger?.Name ?? ""),
            new(Tr("Group"), "170", l => l.Ledger?.Group?.Name ?? ""),
            new(Tr("Narration"), "*", l => l.Narration ?? ""),
            new(Tr("Debit"), "120", l => Format.Blank(l.Debit), true),
            new(Tr("Credit"), "120", l => Format.Blank(l.Credit), true),
        ], Tr("Nothing found"));
        lines.Show(voucher.Lines ?? []);
        lines.View.MaxHeight = 420;
        var about = $"{Format.VoucherType(voucher.VoucherType)} · {Format.Date(voucher.VoucherDate)}";
        if (voucher.Source == "auto") about += $" · {Tr("Made automatically")}";
        if (voucher.Narration != null) about += $"\n{voucher.Narration}";
        if (savedAt is { } at) about += $"\n{Tr("Offline: saved {time}", ("time", at.ToLocalTime().ToString("g")))}";
        await DetailsDialog.Show(erp, $"{Tr("Voucher")} {voucher.VoucherNumber}", [Ui.Text(about), lines.View, Ui.Text($"{Tr("Total")}: {Format.Money(voucher.Amount)}", "Subtitle")]);
    });

    public static async Task New(ErpSession erp, string type)
    {
        var form = new VoucherForm(type);
        var lines = Ui.Column(8);
        var sums = Ui.Text("");

        void ShowSums()
        {
            var (debit, credit) = form.Sums;
            sums.Text = form.HasOneSide ? $"{Tr("Total")}: {Format.Money(debit)}"
                : $"{Tr("Total debit")}: {Format.Money(debit)}   {Tr("Total credit")}: {Format.Money(credit)}   {(debit == credit ? Tr("Balanced") : $"{Tr("Difference")}: {Format.Money(Math.Abs(debit - credit))}")}";
        }

        // Cash and bank ledgers are for the one side of a payment or receipt, and for contra
        bool? cashOrBank = form.HasOneSide ? false : type == "contra" ? true : null;
        void ShowLines()
        {
            lines.Children.Clear();
            foreach (var line in form.Lines)
            {
                TextBox Amount(string name, string value, Action<string> changed) => Field.Text(name, value, t =>
                {
                    changed(t);
                    ShowSums();
                });
                var ledger = Choice(erp, line.Ledger, cashOrBank, l => line.Ledger = l);
                var narration = Field.Text(Tr("Narration"), line.Narration, t => line.Narration = t);
                var remove = Ui.IconButton(Symbol.Delete, Tr("Delete"), () =>
                {
                    form.Lines.Remove(line);
                    ShowLines();
                });
                lines.Children.Add(form.HasOneSide
                    ? Ui.Columns("* 130 * auto", ledger, Amount(Tr("Amount"), line.Amount, t => line.Amount = t), narration, remove)
                    : Ui.Columns("* 120 120 * auto", ledger, Amount(Tr("Debit"), line.Debit, t => line.Debit = t), Amount(Tr("Credit"), line.Credit, t => line.Credit = t), narration, remove));
            }
            ShowSums();
        }
        ShowLines();
        var add = Ui.Button(Tr("Add row"), () =>
        {
            form.Lines.Add(new());
            ShowLines();
        });
        add.HorizontalAlignment = HorizontalAlignment.Left;

        var date = Field.Day(Tr("Date"), form.Date, d => form.Date = d);
        var fields = Ui.Column(12, form.HasOneSide
            ? Ui.Columns("200 *", date, Ui.Column(4, Ui.Text(type == "payment" ? Tr("Payment from") : Tr("Received into")), Choice(erp, null, true, l => form.CashOrBank = l)))
            : Ui.Columns("200 *", date));
        fields.Children.Add(lines);
        fields.Children.Add(Ui.Columns("auto *", add, sums));
        fields.Children.Add(Field.Text(Tr("Narration"), "", t => form.Narration = t));

        var title = type switch { "payment" => Tr("New payment"), "receipt" => Tr("New receipt"), "contra" => Tr("New contra"), _ => Tr("New journal") };
        var number = "";
        if (await new FormDialog(erp, title, fields, async () => number = await erp.SaveVoucher(form), online: true, width: 900).Show())
            await Ui.Say(Tr("Voucher {number} saved", ("number", number)));
    }

    /// <summary>A ledger with its balance under it.</summary>
    public static StackPanel Choice(ErpSession erp, Ledger? value, bool? cashOrBank, Action<Ledger> chosen)
    {
        var balance = Ui.Text("", "Caption", faint: true);
        var picker = LedgerPicker(erp, cashOrBank, ledger =>
        {
            chosen(ledger);
            ShowBalance(erp, ledger, balance);
        });
        picker.Show(value);
        if (value != null) ShowBalance(erp, value, balance);
        return Ui.Column(2, picker.View, balance);
    }

    public static Picker<Ledger> LedgerPicker(ErpSession erp, bool? cashOrBank, Action<Ledger> chosen) => new(Tr("Search name or alias"), Tr("Nothing found"), Tr("Choose a ledger"), false,
        text => erp.Accounts?.Find(text, cashOrBank: cashOrBank) ?? [],
        l => (l.Name, string.Join(" · ", new[] { erp.Accounts?.Group(l.GroupId)?.Name, l.Alias, l.IsSystem ? Tr("System") : null }.Where(t => t != null))), l => chosen(l!));

    static async void ShowBalance(ErpSession erp, Ledger ledger, TextBlock text)
    {
        // An answer for a ledger that was chosen before must not stand under this one
        text.Tag = ledger;
        text.Text = "";
        try
        {
            if (await erp.Balance(ledger) is { } balance && ReferenceEquals(text.Tag, ledger)) text.Text = $"{Tr("Balance")}: {(balance == 0 ? Format.Number(0) : Format.Balance(balance))}";
        }
        catch (Exception e) { Program.Log(e); }
    }
}

static class PaymentDialogs
{
    /// <summary>The button on an invoice with something due; none when there is no form for it.</summary>
    /// <param name="form">Makes a new one for every click.</param>
    public static UIElement[] Button(ErpSession erp, Func<PaymentForm?> form) => form() is not { } first ? [] :
        [Ui.IconButton(Symbol.Calculator, first.Type == "receipt" ? Tr("Record receipt") : Tr("Record payment"), () => Ui.Run(() => form() is { } filled ? New(erp, filled) : Task.CompletedTask))];

    public static async Task New(ErpSession erp, PaymentForm form)
    {
        var fields = Ui.Column(12);
        // Not while the field that is replaced still reports its change
        void Rebuild() => fields.DispatcherQueue.TryEnqueue(Build);
        void Build()
        {
            fields.Children.Clear();
            void Add(FrameworkElement field) => fields.Children.Add(field);
            var isReceipt = form.Type == "receipt";
            Add(Ui.Columns("* *",
                Field.Choice(Tr("Type"), new[] { "receipt", "payment" }.Select(t => (t, Format.VoucherType(t))), form.Type, t =>
                {
                    form.Type = t;
                    Rebuild();
                }),
                Field.Day(Tr("Date"), form.Date, d => form.Date = d)));

            var party = new Picker<Party>(Tr("Search name or phone"), Tr("Nothing found"), Tr("Choose a party"), false, text => erp.Catalogue?.SearchParties(text) ?? [], p => (p.Name, p.Phone ?? ""), p =>
            {
                form.Party = p;
                Rebuild();
            });
            party.Show(form.Party);
            Add(Ui.Column(4, Ui.Text(isReceipt ? Tr("Received from") : Tr("Pay to")), party.View));

            var unpaid = form.Party == null ? [] : erp.Unpaid(form.Party, form.Type);
            Add(Field.Choice(Tr("Invoice"), unpaid.Select(i => ((string?)i.Id, $"{i.Number} · {Format.Date(i.Date)} · {Format.Money(i.Due)}")).Prepend((null, Tr("No invoice"))), form.Invoice?.Id, id =>
            {
                form.Choose(unpaid.Find(i => i.Id == id));
                Rebuild();
            }));

            Add(Ui.Columns("* *",
                Field.Text(Tr("Amount"), form.Amount, t => form.Amount = t),
                Field.Choice(Tr("Payment mode"), Format.PaymentModes.Select(m => (m, Format.PaymentMode(m))), form.Mode, m =>
                {
                    form.Mode = m;
                    Rebuild();
                })));
            var reference = Field.Text(Tr("Reference (optional)"), form.Reference, t => form.Reference = t);
            Add(form.Mode == "cash" ? reference : Ui.Columns("* *", reference, Field.Text(Tr("Bank name"), form.BankName, t => form.BankName = t)));
            Add(Field.Text(Tr("Notes"), form.Notes, t => form.Notes = t));
        }
        Build();
        var waits = false;
        if (await new FormDialog(erp, form.Type == "receipt" ? Tr("Record receipt") : Tr("Record payment"), fields, async () => waits = await erp.SavePayment(form), online: false, width: 520).Show() && waits)
            await Ui.Say(Tr("Saved offline. It is sent when the server can be reached."));
    }
}
