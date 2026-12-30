using System.Text.Json;
using static Erp.Core.Texts;

namespace Erp.Core;

public record FinancialYear(string Id, string Label, string StartDate, string EndDate, bool IsCurrent)
{
    // Years run on days in India, so these are never moved to another time zone
    public DateOnly Start => Format.Day(StartDate)!.Value;
    public DateOnly End => Format.Day(EndDate)!.Value;
    public bool Has(DateOnly day) => Start <= day && day <= End;
}

public record AccountGroup(string Id, string? ParentId, string? Code, string Name, string Type, string? SystemKey, bool IsSystem, bool IsActive, string? BalanceType);

public record Ledger(
    string Id, string Name, string? Alias, string? GroupId, double OpeningBalance, string? OpeningType, string? OpeningDate, bool IsSystem, string? SystemKey, string? LedgerableId)
{
    /// <summary>The server finds or renames it itself: a system ledger, or one of a party or employee.</summary>
    public bool IsFixed => IsSystem || LedgerableId != null;

    /// <summary>Debit less credit.</summary>
    public double Opening => OpeningType == "cr" ? -OpeningBalance : OpeningBalance;
}

/// <summary>What a report or list covers: a financial year or some days, both ends included.</summary>
public sealed record Period(string? YearId, DateOnly From, DateOnly To)
{
    public string Query => YearId != null ? $"financial_year_id={YearId}" : $"date_from={Format.Midnight(From)}&date_to={Format.LastSecond(To)}";

    /// <summary>For payments: the server compares UTC days, and a day in India begins on the UTC day before.</summary>
    public string PlainQuery => YearId != null ? Query : $"date_from={Format.Plain(From.AddDays(-1))}&date_to={Format.Plain(To)}";

    public bool Has(DateTimeOffset time) => Format.Day(time) is var day && From <= day && day <= To;
}

public sealed class PeriodChoice
{
    public bool ByDates { get; private set; }
    /// <summary>Null until the user chooses one: then the usual year counts.</summary>
    public string? YearId { get; private set; }
    public DateOnly? From { get; set; }
    public DateOnly? To { get; set; }

    public void Choose(FinancialYear year) => (ByDates, YearId) = (false, year.Id);

    /// <summary>Starts with the days that were shown.</summary>
    public void ChooseDates(Accounts accounts)
    {
        var year = Year(accounts);
        (From, To) = (From ?? year?.Start ?? Format.Today, To ?? year?.End ?? Format.Today);
        ByDates = true;
    }

    public FinancialYear? Year(Accounts accounts) => accounts.Years.FirstOrDefault(y => y.Id == YearId) ?? accounts.UsualYear(Format.Today);

    public Period Read(Accounts accounts)
    {
        if (!ByDates) return Year(accounts) is { } year ? new(year.Id, year.Start, year.End) : throw new FormException(Tr("No financial year covers this date."));
        if (From is not { } from) throw new FormException(Tr("{field} is required.", ("field", Tr("From"))));
        if (To is not { } to) throw new FormException(Tr("{field} is required.", ("field", Tr("To"))));
        return from <= to ? new(null, from, to) : throw new FormException(Tr("The first day cannot be after the last day."));
    }
}

/// <summary>Financial years, groups and ledgers from the local database, with the ledgers that wait.</summary>
public sealed class Accounts
{
    /// <summary>Newest first.</summary>
    public IReadOnlyList<FinancialYear> Years { get; }
    public IReadOnlyList<AccountGroup> Groups { get; }
    public IReadOnlyList<Ledger> Ledgers { get; }

    readonly Dictionary<string, AccountGroup> groups;
    readonly Dictionary<string, Ledger> ledgers;

    public Accounts(Store store, string companyId)
    {
        Years = [.. store.All<FinancialYear>("financial_years").OrderByDescending(y => y.Start)];
        Groups = [.. store.All<AccountGroup>("accounting_groups").OrderBy(g => g.Name, StringComparer.CurrentCultureIgnoreCase)];
        groups = Groups.ToDictionary(g => g.Id);
        // What waits comes first: it is newer than the downloaded row
        Ledgers = [.. store.Waiting(companyId).Where(w => w.Kind == "ledger").Select(w => Json.Read<Ledger>(w.Local)).Concat(store.All<Ledger>("ledgers"))
            .DistinctBy(l => l.Id).OrderBy(l => l.Name, StringComparer.CurrentCultureIgnoreCase)];
        ledgers = Ledgers.ToDictionary(l => l.Id);
    }

    public FinancialYear? YearOf(DateOnly day) => Years.FirstOrDefault(y => y.Has(day));

    public FinancialYear? UsualYear(DateOnly today) => YearOf(today) ?? Years.FirstOrDefault(y => y.IsCurrent) ?? Years.FirstOrDefault();

    public AccountGroup? Group(string? id) => id == null ? null : groups.GetValueOrDefault(id);

    public Ledger? Ledger(string? id) => id == null ? null : ledgers.GetValueOrDefault(id);

    public bool IsCashOrBank(Ledger ledger) => Group(ledger.GroupId)?.SystemKey is "cash_account" or "bank_account";

    /// <param name="cashOrBank">Only those, or only the others.</param>
    public IEnumerable<Ledger> Find(string text, string? groupId = null, bool? cashOrBank = null) => Ledgers.Where(l =>
        (groupId == null || l.GroupId == groupId) && (cashOrBank == null || IsCashOrBank(l) == cashOrBank) && (Has(l.Name, text) || Has(l.Alias, text)));

    /// <summary>The server does not check whether something is left in the group.</summary>
    public bool CanDelete(AccountGroup group) => !group.IsSystem && Groups.All(g => g.ParentId != group.Id) && Ledgers.All(l => l.GroupId != group.Id);

    /// <summary>The chart of accounts. A search shows what matches, with the groups above it.</summary>
    public List<Node> Chart(string text)
    {
        var rows = Groups.Select(g => new AccountRow(g.Id, g.Name, g.Type, g.ParentId, true, []))
            .Concat(Ledgers.Select(l => new AccountRow(l.Id, l.Name, Group(l.GroupId)?.Type ?? "asset", l.GroupId, false, [])));
        return Tree.Prune(Tree.ByType(rows, Format.AccountTypes),
            n => text.Trim() == "" || (n.Kind == NodeKind.Group ? Has(n.Name, text) || Has(groups[n.Id].Code, text) : n.Kind == NodeKind.Ledger && (Has(n.Name, text) || Has(ledgers[n.Id].Alias, text))));
    }

    static bool Has(string? value, string text) => value?.Contains(text.Trim(), StringComparison.OrdinalIgnoreCase) == true;
}

// Trees

public enum NodeKind { Type, Group, Ledger, Line }

/// <param name="Amounts">As many for every node of a tree. For a type or group the sums of what is in it.</param>
public record Node(string Id, string Name, NodeKind Kind, double[] Amounts, List<Node> Children);

public record AccountRow(string Id, string Name, string Type, string? ParentId, bool IsGroup, double[] Amounts);

public static class Tree
{
    /// <summary>One root per type, in this order.</summary>
    public static List<Node> ByType(IEnumerable<AccountRow> rows, IEnumerable<string> types)
    {
        var all = rows.ToList();
        var count = all.Count == 0 ? 0 : all[0].Amounts.Length;
        return [.. types.Select(t => Sum(t, Format.AccountType(t), NodeKind.Type, OfType(all, t), count))];
    }

    /// <summary>Groups with their groups and ledgers, by name, groups first.</summary>
    public static List<Node> OfType(IEnumerable<AccountRow> rows, string type)
    {
        var own = rows.Where(r => r.Type == type).ToList();
        var groups = own.Where(r => r.IsGroup).Select(r => r.Id).ToHashSet();
        // A group above can be inactive and so missing: what is in it must still be shown and counted
        var children = own.ToLookup(r => r.ParentId != null && groups.Contains(r.ParentId) ? r.ParentId : "");
        List<Node> In(string parent) => [.. children[parent].OrderByDescending(r => r.IsGroup).ThenBy(r => r.Name, StringComparer.CurrentCultureIgnoreCase)
            .Select(r => r.IsGroup ? Sum(r.Id, r.Name, NodeKind.Group, In(r.Id), r.Amounts.Length) : new Node(r.Id, r.Name, NodeKind.Ledger, r.Amounts, []))];
        return In("");
    }

    static Node Sum(string id, string name, NodeKind kind, List<Node> children, int count) =>
        new(id, name, kind, [.. Enumerable.Range(0, count).Select(i => Money.Sum(children.Select(c => c.Amounts[i])))], children);

    /// <summary>Leaves out what does not match and has nothing in it that does.</summary>
    public static List<Node> Prune(IEnumerable<Node> nodes, Func<Node, bool> matches) =>
        [.. nodes.Select(n => n with { Children = Prune(n.Children, matches) }).Where(n => n.Children.Count > 0 || matches(n))];

    public static List<Node> WithoutZeros(IEnumerable<Node> nodes) => Prune(nodes, n => n.Kind == NodeKind.Line || n.Amounts.Any(a => Money.Paise(a) != 0));

    /// <summary>The visible nodes: the roots, and what is in the open ones.</summary>
    public static IEnumerable<(Node Node, int Depth)> Rows(IEnumerable<Node> nodes, Func<Node, bool> isOpen, int depth = 0) =>
        nodes.SelectMany(n => isOpen(n) ? Rows(n.Children, isOpen, depth + 1).Prepend((n, depth)) : [(n, depth)]);

    public static IEnumerable<Node> All(IEnumerable<Node> nodes) => nodes.SelectMany(n => All(n.Children).Prepend(n));
}

// Answers of the server

/// <param name="SavedAt">Set when the server could not be reached and this is its last answer.</param>
public record Answer<T>(T Value, DateTimeOffset? SavedAt)
{
    public Answer<TNew> Select<TNew>(Func<T, TNew> read) => new(read(Value), SavedAt);
}

public record LedgerName(string Name, ItemName? Group);

public record VoucherLine(LedgerName? Ledger, double Debit, double Credit, string? Narration);

public record Voucher(string Id, string VoucherNumber, DateTimeOffset VoucherDate, string VoucherType, string? Narration, string? Source, VoucherLine[]? Lines)
{
    public double Amount => Money.Sum((Lines ?? []).Select(l => l.Debit));
    public string LedgerNames => string.Join(", ", (Lines ?? []).Select(l => l.Ledger?.Name).OfType<string>().Distinct());
}

public record PaymentReceipt(
    string Id, string? PartyId, ItemName? Party, string Type, string ReceiptNumber, DateTimeOffset ReceiptDate, double Amount, string PaymentMode,
    string? ReferenceNumber, string? BankName, string? Notes, string? SalesInvoiceId, string? PurchaseInvoiceId);

/// <summary>An invoice that can still be paid. Due counts the payments that wait.</summary>
public record UnpaidInvoice(string Id, string Number, DateTimeOffset Date, double Due);

public record BookRow(string VoucherId, string VoucherNumber, string VoucherDate, string VoucherType, string? Narration, double Debit, double Credit, double Balance);

/// <summary>A ledger statement, the cash book or a bank book, oldest first.</summary>
/// <param name="Ledger">Null when there is no such ledger.</param>
public record Book(ItemName? Ledger, double Opening, BookRow[] Rows, double Closing, ItemName[] Banks)
{
    public double Debit => Money.Sum(Rows.Select(r => r.Debit));
    public double Credit => Money.Sum(Rows.Select(r => r.Credit));

    record Head(string Id, string Name, double OpeningDebit, double OpeningCredit);
    record Sent(Head? Ledger, Head? SelectedLedger, BookRow[] Data, double ClosingBalance, ItemName[]? Banks);

    internal static Book Read(JsonElement answer, bool newestFirst)
    {
        var sent = Json.Read<Sent>(answer);
        var head = sent.Ledger ?? sent.SelectedLedger;
        return new(head == null ? null : new(head.Id, head.Name), head == null ? 0 : head.OpeningDebit - head.OpeningCredit,
            newestFirst ? [.. sent.Data.Reverse()] : sent.Data, sent.ClosingBalance, sent.Banks ?? []);
    }
}

public record DayBookLine(string LedgerName, string? Narration, double Debit, double Credit);

public record DayBookVoucher(string VoucherId, string VoucherNumber, string VoucherDate, string VoucherType, string? Narration, DayBookLine[] Lines, double TotalDebit, double TotalCredit);

public record DayBookTotals(double TotalDebit, double TotalCredit);

public record DayBook(DayBookVoucher[] Data, DayBookTotals Summary);

/// <summary>Amounts of the nodes: opening, entries and closing, each debit and credit.</summary>
public record TrialBalance(List<Node> Accounts, double Debit, double Credit, double Difference)
{
    record Totals(double TotalDebit, double TotalCredit, double Difference);

    internal static TrialBalance Read(JsonElement answer)
    {
        var totals = Json.Read<Totals>(answer.GetProperty("summary"));
        var rows = ReportRow.Read(answer, r => [r.OpeningDebit, r.OpeningCredit, r.TxnDebit, r.TxnCredit, r.ClosingDebit, r.ClosingCredit]);
        return new(Tree.ByType(rows, Format.AccountTypes), totals.TotalDebit, totals.TotalCredit, totals.Difference);
    }
}

/// <summary>Two sides with one amount per node; the amount of a side is its total.</summary>
public record ProfitAndLoss(Node Expenses, Node Income, double Net)
{
    record Totals(double TotalIncome, double TotalExpense, double OpeningStock, double ClosingStock, double NetProfitLoss);

    internal static ProfitAndLoss Read(JsonElement answer)
    {
        var t = Json.Read<Totals>(answer.GetProperty("summary"));
        var rows = ReportRow.Read(answer, r => [r.Amount]);
        return new(
            ReportRow.Side("expense", Tr("Expenses"), t.TotalExpense + t.OpeningStock, [ReportRow.Line(Tr("Opening stock"), t.OpeningStock), .. Tree.OfType(rows, "expense")]),
            ReportRow.Side("income", Tr("Income"), t.TotalIncome + t.ClosingStock, [.. Tree.OfType(rows, "income"), ReportRow.Line(Tr("Closing stock"), t.ClosingStock)]),
            t.NetProfitLoss);
    }
}

public record BalanceSheet(Node Liabilities, Node Assets, double Difference)
{
    public bool IsBalanced => Money.Paise(Difference) == 0;

    record Totals(double TotalAssets, double TotalLiabilitiesEquity, double NetProfit, bool IsProfit, double ClosingStock, double Difference);

    internal static BalanceSheet Read(JsonElement answer)
    {
        var t = Json.Read<Totals>(answer.GetProperty("summary"));
        var rows = ReportRow.Read(answer, r => [r.Type == "asset" ? Money.Round(r.ClosingDebit - r.ClosingCredit) : Money.Round(r.ClosingCredit - r.ClosingDebit)]);
        var net = t.IsProfit ? t.NetProfit : -t.NetProfit;
        return new(
            ReportRow.Side("liability", Tr("Liabilities and equity"), t.TotalLiabilitiesEquity + net,
                [.. Tree.OfType(rows, "liability"), .. Tree.OfType(rows, "equity"), ReportRow.Line(t.IsProfit ? Tr("Net profit") : Tr("Net loss"), net)]),
            ReportRow.Side("asset", Tr("Assets"), t.TotalAssets + t.ClosingStock, [.. Tree.OfType(rows, "asset"), ReportRow.Line(Tr("Closing stock"), t.ClosingStock)]),
            t.Difference);
    }
}

record ReportRow(
    string AccountId, string Name, string Type, string? ParentId, bool IsGroup, double Amount,
    double OpeningDebit, double OpeningCredit, double TxnDebit, double TxnCredit, double ClosingDebit, double ClosingCredit)
{
    public static List<AccountRow> Read(JsonElement answer, Func<ReportRow, double[]> amounts) =>
        [.. Json.Read<ReportRow[]>(answer.GetProperty("data")).Select(r => new AccountRow(r.AccountId, r.Name, r.Type, r.ParentId, r.IsGroup, amounts(r)))];

    public static Node Line(string name, double amount) => new(name, name, NodeKind.Line, [amount], []);

    public static Node Side(string id, string name, double total, List<Node> children) => new(id, name, NodeKind.Type, [Money.Round(total)], children);
}

public record AuditModule(string Key, string Label);

public record AuditEntry(DateTimeOffset CreatedAt, string? Event, string? SubjectType, string? SubjectLabel, AuditUser? Causer, JsonElement Properties)
{
    static readonly string[] Unimportant = ["updated_at_local", "synced_at", "sync_status"];

    /// <summary>The fields that differ.</summary>
    public IEnumerable<(string Field, string Before, string After)> Changes()
    {
        // PHP writes an empty map as []
        static JsonElement? Part(JsonElement from, string name) =>
            from.ValueKind == JsonValueKind.Object && from.TryGetProperty(name, out var part) && part.ValueKind == JsonValueKind.Object ? part : null;
        static string Text(JsonElement value) => value.ValueKind is JsonValueKind.String or JsonValueKind.Null ? value.ToString() : value.GetRawText();
        var old = Part(Properties, "old");
        foreach (var field in Part(Properties, "attributes")?.EnumerateObject().ToArray() ?? [])
        {
            var (before, after) = (old?.TryGetProperty(field.Name, out var was) == true ? Text(was) : "", Text(field.Value));
            if (before != after && !Unimportant.Contains(field.Name)) yield return (field.Name, before, after);
        }
    }
}

public record AuditUser(string Name);
