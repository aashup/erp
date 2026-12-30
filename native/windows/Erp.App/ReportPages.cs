using Erp.Core;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using static Erp.Core.Texts;

namespace Erp.App;

static class ReportPages
{
    static string Day(string time) => Format.Date(Format.Moment(time));

    // Ledger statement, cash book and bank book

    /// <param name="kind">"statement", "cashbook" or "bankbook".</param>
    /// <param name="ledger">Whose statement to open.</param>
    public static IScreen Book(ErpSession erp, string kind, Ledger? ledger)
    {
        string? bankId = null;
        List<ItemName> known = [];
        var opening = Ui.Text("");
        var totals = Ui.Text("", "BodyStrong");
        var banks = new ContentControl { MinWidth = 220 };
        var table = new Table<BookRow>(
        [
            new(Tr("Date"), "100", r => Day(r.VoucherDate)),
            new(Tr("Voucher"), "120", r => r.VoucherNumber),
            new(Tr("Type"), "90", r => Format.VoucherType(r.VoucherType)),
            new(Tr("Narration"), "*", r => r.Narration ?? ""),
            new(Tr("Debit"), "110", r => Format.Blank(r.Debit), true),
            new(Tr("Credit"), "110", r => Format.Blank(r.Credit), true),
            new(Tr("Balance"), "130", r => Format.Balance(r.Balance), true),
        ], Tr("No entries in this period."), r => VoucherDialogs.Open(erp, r.VoucherId));

        Loader<Book> loader = null!;
        void ShowBanks(Book book)
        {
            if (known.SequenceEqual(book.Banks)) return;
            known = [.. book.Banks];
            // Two banks can have the same name
            banks.Content = Field.Choice(null, known.Select(b => (b.Id, b.Name)), bankId ?? book.Ledger?.Id ?? "", id =>
            {
                bankId = id;
                loader.Ask();
            });
        }
        loader = new(erp, () =>
        {
            var period = erp.Period.Read(erp.Accounts!);
            return kind switch
            {
                "cashbook" => erp.CashBook(period),
                "bankbook" => erp.BankBook(period, bankId),
                _ => ledger == null ? null : erp.Statement(period, ledger.Id),
            };
        }, book =>
        {
            if (book != null && kind == "bankbook") ShowBanks(book);
            opening.Text = book == null ? "" : $"{Tr("Opening balance")}: {Shown(book.Opening)}";
            totals.Text = book == null ? "" : $"{Tr("Total debit")}: {Format.Number(book.Debit)}   {Tr("Total credit")}: {Format.Number(book.Credit)}   {Tr("Closing balance")}: {Shown(book.Closing)}";
            if (book == null) table.Clear();
            else table.Show(book.Rows);
        });

        var periods = new PeriodPicker(erp, loader.Ask);
        FrameworkElement[] filters = [periods.View];
        if (kind == "bankbook") filters = [banks, periods.View];
        if (kind == "statement")
        {
            var picker = VoucherDialogs.LedgerPicker(erp, null, chosen =>
            {
                ledger = chosen;
                loader.Ask();
            });
            picker.Show(ledger);
            filters = [picker.View, periods.View];
        }
        var title = kind switch { "cashbook" => Tr("Cash Book"), "bankbook" => Tr("Bank Book"), _ => Tr("Ledger Statement") };
        return new ListPage(title, null, filters, Ui.Rows("auto auto * auto", loader.View, opening, table.View, totals), () =>
        {
            periods.Refresh();
            loader.Refresh();
        });
    }

    static string Shown(double balance) => Format.Balance(balance) is { Length: > 0 } text ? text : Format.Number(0);

    // Day book

    /// <param name="Line">Null for the voucher itself.</param>
    record DayRow(DayBookVoucher Voucher, DayBookLine? Line);

    public static IScreen DayBook(ErpSession erp)
    {
        var totals = Ui.Text("", "BodyStrong");
        var table = new Table<DayRow>(
        [
            new(Tr("Voucher"), "120", r => r.Line == null ? r.Voucher.VoucherNumber : ""),
            new(Tr("Date"), "100", r => r.Line == null ? Day(r.Voucher.VoucherDate) : ""),
            new(Tr("Type"), "100", r => r.Line == null ? Format.VoucherType(r.Voucher.VoucherType) : ""),
            new(Tr("Particulars"), "*", r => r.Line?.LedgerName ?? r.Voucher.Narration ?? ""),
            new(Tr("Narration"), "*", r => r.Line?.Narration ?? ""),
            new(Tr("Debit"), "120", r => Format.Blank(r.Line?.Debit ?? r.Voucher.TotalDebit), true),
            new(Tr("Credit"), "120", r => Format.Blank(r.Line?.Credit ?? r.Voucher.TotalCredit), true),
        ], Tr("No entries in this period."), r => VoucherDialogs.Open(erp, r.Voucher.VoucherId), isBold: r => r.Line == null);
        var loader = new Loader<DayBook>(erp, () => erp.DayBook(erp.Period.Read(erp.Accounts!)), book =>
        {
            totals.Text = book == null ? "" : $"{Tr("Total debit")}: {Format.Number(book.Summary.TotalDebit)}   {Tr("Total credit")}: {Format.Number(book.Summary.TotalCredit)}";
            if (book == null) table.Clear();
            else table.Show(book.Data.SelectMany(v => v.Lines.Select(l => new DayRow(v, l)).Prepend(new(v, null))));
        });
        var periods = new PeriodPicker(erp, loader.Ask);
        return new ListPage(Tr("Day Book"), null, [periods.View], Ui.Rows("auto * auto", loader.View, table.View, totals), () =>
        {
            periods.Refresh();
            loader.Refresh();
        });
    }

    // Reports with a tree

    /// <param name="nodes">The tree of an answer.</param>
    /// <param name="total">What stands below it.</param>
    static IScreen TreePage<T>(ErpSession erp, string title, Column<Node>[] columns, Func<Period, Task<Answer<T>>> ask, Func<T, List<Node>> nodes, Func<T, Period, string> total, Action<Ledger> open) where T : class
    {
        T? shown = null;
        Period? asked = null, period = null;
        var withZeros = false;
        var below = Ui.Text("", "BodyStrong");
        var tree = new TreeTable(columns, Tr("No entries in this period."), n =>
        {
            // It can be newer than the last sync
            if (erp.Accounts?.Ledger(n.Id) is { } ledger) open(ledger);
        });
        void Show()
        {
            below.Text = shown == null ? "" : total(shown, period!);
            if (shown == null) tree.Clear();
            else tree.Show(withZeros ? nodes(shown) : Tree.WithoutZeros(nodes(shown)));
        }
        var loader = new Loader<T>(erp, () => ask(asked = erp.Period.Read(erp.Accounts!)), answer =>
        {
            (shown, period) = (answer, asked);
            Show();
        });
        var periods = new PeriodPicker(erp, loader.Ask);
        var zeros = Field.Check(Tr("Show zero balances"), false, on =>
        {
            withZeros = on;
            Show();
        });
        return new ListPage(title, null, [periods.View, zeros], Ui.Rows("auto * auto", loader.View, tree.View, below), () =>
        {
            periods.Refresh();
            loader.Refresh();
        });
    }

    public static IScreen TrialBalance(ErpSession erp, Action<Ledger> open)
    {
        string[] names = [Tr("Opening balance"), Tr("Entries"), Tr("Closing balance")];
        Column<Node>[] columns = [.. Enumerable.Range(0, 6).Select(i => new Column<Node>($"{names[i / 2]} {(i % 2 == 0 ? Tr("Dr") : Tr("Cr"))}", "105", n => Format.Blank(n.Amounts[i]), true))];
        return TreePage(erp, Tr("Trial Balance"), columns, erp.TrialBalance, t => t.Accounts, (t, _) =>
            $"{Tr("Total debit")}: {Format.Number(t.Debit)}   {Tr("Total credit")}: {Format.Number(t.Credit)}" + (Format.Blank(t.Difference) is { Length: > 0 } difference ? $"   {Tr("Difference")}: {difference}" : ""), open);
    }

    static Column<Node>[] AmountColumn => [new(Tr("Amount"), "160", n => Format.Blank(n.Amounts[0]), true)];

    public static IScreen ProfitAndLoss(ErpSession erp, Action<Ledger> open) =>
        TreePage(erp, Tr("Profit & Loss"), AmountColumn, erp.ProfitAndLoss, r => [r.Expenses, r.Income], (r, _) => $"{(r.Net < 0 ? Tr("Net loss") : Tr("Net profit"))}: {Format.Money(Math.Abs(r.Net))}", open);

    public static IScreen BalanceSheet(ErpSession erp, Action<Ledger> open) =>
        TreePage(erp, Tr("Balance Sheet"), AmountColumn, erp.BalanceSheet, s => [s.Liabilities, s.Assets],
            (s, period) => $"{Tr("Position on {date}", ("date", Format.Date(Format.Plain(period.To))))}   {(s.IsBalanced ? Tr("Balanced") : Tr("Out of balance: {amount}", ("amount", Format.Money(Math.Abs(s.Difference)))))}", open);
}
